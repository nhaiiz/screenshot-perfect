import { z } from "zod";
import type {
  AdminAnalyticsOverviewResponse as Overview,
  AnalyticsDateRange,
  AnalyticsEnvironmentFilter,
  FunnelStepMetric,
} from "../../lib/marketplace/admin-analytics-api";
import { sanitizeUtmValue } from "../../lib/analytics/utm";
import type { ApiConfig } from "./config";
import { ApiError, jsonResponse } from "./errors";
import { readJson, upstream, type Transport } from "./transport";

const projectId = "760712";
const timezone = "Asia/Ho_Chi_Minh";
const ttl = 300;
const staleLimit = 1800;
const rangeDays = { today: 1, "7d": 7, "14d": 14, "30d": 30, "90d": 90 };
const rangeSchema = z.enum(["today", "7d", "14d", "30d", "90d"]);
const envSchema = z.enum(["all", "staging", "production"]);
const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
// The Query API can serialize aggregate integers as decimal strings.
const wireCount = z.preprocess(
  (value) => (typeof value === "string" && /^\d{1,16}$/.test(value) ? Number(value) : value),
  count,
);
const key = z.string().uuid();
const number = z.number().finite().nonnegative();
const safeLabel = z.string().max(64).nullable();
const grouped = <T extends z.ZodTypeAny>(row: T, max: number) => z.array(row).max(max);
const dayMs = 86_400_000;
const vietnamDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: timezone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function filters(params: URLSearchParams) {
  const values = new Map<string, string>();
  for (const [field, value] of params) {
    if (values.has(field) || (field !== "range" && field !== "env")) {
      throw new ApiError(400, "BAD_REQUEST");
    }
    values.set(field, value);
  }
  const range = rangeSchema.safeParse(values.get("range") ?? "30d");
  const environment = envSchema.safeParse(values.get("env") ?? "all");
  if (!range.success || !environment.success) throw new ApiError(400, "BAD_REQUEST");
  return { range: range.data, environment: environment.data };
}

function queryWindow(
  now: number,
  range: AnalyticsDateRange,
  environment: AnalyticsEnvironmentFilter,
) {
  const day = vietnamDay.format(new Date(now));
  const midnight = Date.parse(`${day}T00:00:00+07:00`);
  const first = midnight - (rangeDays[range] - 1) * dayMs;
  const start = `toDateTime(${first / 1000}, 'UTC')`;
  const end = `timestamp < toDateTime(${(midnight + dayMs) / 1000}, 'UTC')`;
  const environments = environment === "all" ? "'staging', 'production'" : `'${environment}'`;
  const history = `properties.environment IN (${environments}) AND ${end}`;
  return {
    day,
    first,
    days: rangeDays[range],
    start,
    history,
    selected: `${history} AND timestamp >= ${start}`,
  };
}

type Window = ReturnType<typeof queryWindow>;
const visitor = "tuple(properties.environment, distinct_id)";
const page = "event = '$pageview'";
const session = "nullIf(toString(properties.$session_id), '')";
const idPattern = "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$";
const productEvents = "'bag_view', 'bag_card_click', 'reserve_click'";
const device =
  "if(properties.device_type IN ('mobile','tablet','desktop'), properties.device_type, 'unknown')";
const featureEvents = [
  "roulette_spin",
  "reminder_click",
  "filter_applied",
  "bag_section_toggle",
] as const;
const customerSteps = [
  ["$pageview", "Trang chủ", "event = '$pageview' AND properties.page_path = '/'"],
  ["explore_open", "Mở Khám phá"],
  ["bag_view", "Xem túi"],
  ["reserve_click", "Bấm đặt túi"],
  ["reservation_confirmed", "Đặt túi thành công"],
] as const;
const engagementSteps = [
  ["explore_cta_click", "Bấm Khám phá"],
  ["explore_open", "Mở Khám phá"],
  ["bag_card_click", "Bấm thẻ túi"],
  ["bag_view", "Xem túi"],
] as const;
type Steps = readonly (readonly [string, string, string?])[];

function funnelQuery(window: Window, steps: Steps) {
  const checks = steps.map(([event, , condition]) =>
    condition ? `coalesce(${condition}, false)` : `event = '${event}'`,
  );
  return `SELECT ${steps.map((_, i) => `countIf(progress >= ${i + 1})`).join(", ")}
    FROM (SELECT windowFunnel(604800000, 'strict_increase')(_toUInt64(toUnixTimestamp64Milli(timestamp)),
      ${checks.join(", ")}) AS progress
      FROM events WHERE ${window.selected} AND distinct_id != ''
      AND event IN (${steps.map(([event]) => `'${event}'`).join(", ")})
      GROUP BY properties.environment, distinct_id)`;
}

function funnel(rows: number[][] | null, steps: Steps): Overview["conversion"]["customerFunnel"] {
  const counts = rows?.[0];
  if (
    !counts ||
    counts.length !== steps.length ||
    counts.some((value, index) => index > 0 && value > counts[index - 1]!)
  ) {
    return { status: "error", steps: [] };
  }
  const first = counts[0]!;
  const metrics: FunnelStepMetric[] = steps.map(([event, label], index) => ({
    event,
    label,
    count: counts[index]!,
    conversionPct: first ? (counts[index]! / first) * 100 : null,
  }));
  return { status: first ? "ready" : "empty", steps: metrics };
}

const dataStatus = (hasData: boolean, available: boolean): Overview["trafficOverview"]["status"] =>
  hasData ? "ready" : available ? "empty" : "error";

type RunQuery = <Schema extends z.ZodTypeAny>(
  name: string,
  sql: string,
  schema: Schema,
) => Promise<z.output<Schema> | null>;

async function traffic(window: Window, run: RunQuery) {
  const [overview, trends, sessions] = await Promise.all([
    run(
      "traffic",
      `SELECT count(), uniqExactIf(${visitor}, distinct_id != '')
      FROM events WHERE ${window.selected} AND ${page}`,
      z.array(z.tuple([count, count])).length(1),
    ),
    run(
      "trends",
      `SELECT intDiv(toUnixTimestamp(timestamp) - ${window.first / 1000}, 86400) AS day_index,
      count(), uniqExactIf(${visitor}, distinct_id != '') FROM events
      WHERE ${window.selected} AND ${page} GROUP BY day_index ORDER BY day_index`,
      grouped(z.tuple([wireCount, wireCount, wireCount]), window.days).superRefine(
        (rows, context) => {
          const days = new Set<number>();
          for (const [index, pageviews, visitors] of rows) {
            if (index >= window.days || days.has(index) || visitors > pageviews) {
              context.addIssue({ code: "custom", message: "Invalid daily aggregate" });
              return;
            }
            days.add(index);
          }
        },
      ),
    ),
    run(
      "sessions",
      `SELECT count(), if(count() = 0, NULL, avg(duration))
      FROM (SELECT dateDiff('second', min(timestamp), max(timestamp)) AS duration
        FROM events WHERE ${window.selected} AND ${page} AND ${session} IS NOT NULL
        GROUP BY properties.environment, ${session})`,
      z.array(z.tuple([count, number.nullable()])).length(1),
    ),
  ]);
  const points =
    trends === null
      ? []
      : Array.from({ length: window.days }, (_, index) => ({
          date: vietnamDay.format(new Date(window.first + index * dayMs)),
          pageviews: 0,
          visitors: 0,
        }));
  for (const [index, pageviews, visitors] of trends ?? []) {
    Object.assign(points[index]!, { pageviews, visitors });
  }
  const [pageviews, visitors] = overview?.[0] ?? [null, null];
  const [totalSessions, duration] = sessions?.[0] ?? [null, null];
  return {
    trafficOverview: {
      status: dataStatus(Boolean(pageviews || totalSessions), pageviews !== null),
      totalPageviews: pageviews,
      uniqueVisitors: visitors,
      totalSessions: totalSessions || (pageviews === 0 && totalSessions === 0 ? 0 : null),
      avgSessionDurationSeconds: duration,
    },
    trafficTrends: {
      status: dataStatus(
        points.some(({ pageviews }) => pageviews > 0),
        trends !== null,
      ),
      points,
    },
  };
}

async function acquisition(window: Window, run: RunQuery): Promise<Overview["acquisition"]> {
  const [sources, devices] = await Promise.all([
    run(
      "sources",
      `SELECT properties.utm_source AS source, properties.utm_medium AS medium,
      properties.utm_campaign AS campaign, properties.utm_content AS content,
      uniqExactIf(${visitor}, distinct_id != '') AS visitors, count() AS pageviews
      FROM events WHERE ${window.selected} AND ${page}
      GROUP BY source, medium, campaign, content ORDER BY visitors DESC, source, medium, campaign, content LIMIT 20`,
      grouped(z.tuple([safeLabel, safeLabel, safeLabel, safeLabel, count, count]), 20),
    ),
    run(
      "devices",
      `SELECT ${device} AS device, uniqExactIf(${visitor}, distinct_id != '') AS visitors
      FROM events WHERE ${window.selected} AND ${page} GROUP BY device ORDER BY visitors DESC, device`,
      grouped(z.tuple([z.enum(["mobile", "tablet", "desktop", "unknown"]), count]), 4),
    ),
  ]);
  const sourceRows = (sources ?? []).flatMap(
    ([source, medium, campaign, content, visitors, pageviews]) => {
      const labels = [source, medium, campaign, content].map(sanitizeUtmValue);
      if ([source, medium, campaign, content].some((raw, index) => raw && !labels[index]))
        return [];
      return [
        {
          source: labels[0] ?? "unknown",
          medium: labels[1] ?? "unknown",
          campaign: labels[2] ?? "unknown",
          content: labels[3] ?? null,
          visitors,
          pageviews,
        },
      ];
    },
  );
  const total = devices?.reduce((sum, [, visitors]) => sum + visitors, 0) ?? 0;
  return {
    status: dataStatus(
      Boolean(sourceRows.length || devices?.length),
      sources !== null && devices !== null,
    ),
    sources: sourceRows,
    devices: (devices ?? []).map(([deviceType, visitors]) => ({
      deviceType,
      visitors,
      sharePct: total ? (visitors / total) * 100 : null,
    })),
  };
}

async function conversion(
  window: Window,
  run: RunQuery,
  enabled: boolean,
): Promise<Overview["conversion"]> {
  const measuredSteps = enabled ? customerSteps : customerSteps.slice(0, -1);
  const [customer, engagement] = await Promise.all([
    run(
      "customer-funnel",
      funnelQuery(window, measuredSteps),
      z.array(z.array(wireCount).length(measuredSteps.length)).length(1),
    ),
    run(
      "engagement-funnel",
      funnelQuery(window, engagementSteps),
      z.array(z.array(wireCount).length(engagementSteps.length)).length(1),
    ),
  ]);
  const customerFunnel = funnel(customer, measuredSteps);
  if (!enabled && customerFunnel.status !== "error") {
    const [event, label] = customerSteps[4];
    customerFunnel.steps.push({ event, label, count: null, conversionPct: null });
  }
  const engagementFunnel = funnel(engagement, engagementSteps);
  const states = [customerFunnel.status, engagementFunnel.status];
  return {
    status: dataStatus(states.includes("ready"), states.includes("empty")),
    customerFunnel,
    engagementFunnel,
  };
}

async function performance(window: Window, run: RunQuery): Promise<Overview["performance"]> {
  const [products, stores] = await Promise.all([
    run(
      "products",
      `SELECT properties.bag_id AS bag, anyIf(properties.store_id,
      match(toString(properties.store_id), '${idPattern}')), countIf(event = 'bag_view') AS views,
      countIf(event = 'bag_card_click') AS clicks, countIf(event = 'reserve_click') AS reserve_clicks
      FROM events WHERE ${window.selected} AND event IN (${productEvents})
      AND match(toString(properties.bag_id), '${idPattern}') GROUP BY bag
      ORDER BY views DESC, clicks DESC, reserve_clicks DESC, bag LIMIT 20`,
      grouped(z.tuple([key, z.union([key, z.literal(""), z.null()]), count, count, count]), 20),
    ),
    run(
      "stores",
      `SELECT properties.store_id AS store, countIf(event = 'store_select') AS selects,
      countIf(event = 'reserve_click') AS reserve_clicks FROM events WHERE ${window.selected}
      AND event IN ('store_select', 'reserve_click') AND match(toString(properties.store_id), '${idPattern}')
      GROUP BY store ORDER BY selects DESC, reserve_clicks DESC, store LIMIT 20`,
      grouped(z.tuple([key, count, count]), 20),
    ),
  ]);
  return {
    status: dataStatus(
      Boolean(products?.length || stores?.length),
      products !== null && stores !== null,
    ),
    topProducts: (products ?? []).map(([bagId, storeId, views, clicks, reserveClicks]) => ({
      bagId,
      bagTitle: null,
      storeId: storeId || null,
      storeName: null,
      views,
      clicks,
      reserveClicks,
    })),
    topStores: (stores ?? []).map(([storeId, selects, reserveClicks]) => ({
      storeId,
      storeName: null,
      selects,
      reserveClicks,
    })),
  };
}

async function enrichPerformance(
  section: Overview["performance"],
  config: ApiConfig,
  transport: Transport,
): Promise<void> {
  const bags = section.topProducts;
  const stores = section.topStores;
  const bagIds = bags.map(({ bagId }) => bagId);
  const storeIds = stores
    .map(({ storeId }) => storeId)
    .concat(bags.flatMap(({ storeId }) => (storeId ? [storeId] : [])));

  async function names(
    ids: string[],
    view: "catalog_rescue_bags" | "catalog_stores",
    column: "title" | "name",
  ) {
    const labels = new Map<string, string>();
    if (ids.length === 0) return labels;
    const params = new URLSearchParams({
      select: `id,${column}`,
      id: `in.(${[...new Set(ids)].join(",")})`,
      limit: String(ids.length),
    });
    try {
      const rows = await upstream(
        transport,
        `${config.supabaseUrl}/rest/v1/${view}?${params}`,
        {
          method: "GET",
          headers: {
            apikey: config.publicKey,
            Accept: "application/json",
            "Accept-Profile": "public",
          },
        },
        "CATALOG_UNAVAILABLE",
        async (response, signal) => {
          if (!response.ok) return [];
          const row = z.object({
            id: key,
            title: z.string().max(120).optional(),
            name: z.string().max(120).optional(),
          });
          return grouped(row, ids.length).parse(await readJson(response, 32_768, signal));
        },
      );
      const allowed = new Set(ids);
      for (const row of rows) {
        const label = row[column];
        if (allowed.has(row.id) && label) labels.set(row.id, label);
      }
    } catch {
      // Rankings remain useful if the public catalog is unavailable.
    }
    return labels;
  }

  const [bagNames, storeNames] = await Promise.all([
    names(bagIds, "catalog_rescue_bags", "title"),
    names(storeIds, "catalog_stores", "name"),
  ]);
  for (const bag of bags) {
    bag.bagTitle = bagNames.get(bag.bagId) ?? null;
    bag.storeName = bag.storeId ? (storeNames.get(bag.storeId) ?? null) : null;
  }
  for (const store of stores) store.storeName = storeNames.get(store.storeId) ?? null;
}

async function retention(window: Window, run: RunQuery): Promise<Overview["retention"]> {
  const rows = await run(
    "retention",
    `SELECT countIf(first_seen >= ${window.start}),
    countIf(first_seen < ${window.start}) FROM (SELECT min(timestamp) AS first_seen
      FROM events WHERE ${window.history} AND ${page} AND distinct_id != ''
      GROUP BY properties.environment, distinct_id HAVING countIf(timestamp >= ${window.start}) > 0)`,
    z.array(z.tuple([count, count])).length(1),
  );
  const [newVisitors, returningVisitors] = rows?.[0] ?? [null, null];
  return {
    status: dataStatus(Boolean(newVisitors || returningVisitors), newVisitors !== null),
    newVisitors,
    returningVisitors,
    summaryNote:
      "Trình duyệt ẩn danh đã đồng ý đo lường. Lần truy cập đầu tiên dựa trên lịch sử còn lưu.",
  };
}

async function engagement(window: Window, run: RunQuery): Promise<Overview["featureEngagement"]> {
  const rows = await run(
    "features",
    `SELECT ${featureEvents.map((event) => `countIf(event = '${event}')`).join(", ")}
    FROM events WHERE ${window.selected} AND event IN (${featureEvents.map((event) => `'${event}'`).join(", ")})`,
    z.array(z.tuple([count, count, count, count])).length(1),
  );
  const [rouletteSpins, reminderClicks, filterApplied, sectionToggles] = rows?.[0] ?? [
    null,
    null,
    null,
    null,
  ];
  return {
    status: dataStatus(
      Boolean(rouletteSpins || reminderClicks || filterApplied || sectionToggles),
      Boolean(rows?.[0]),
    ),
    rouletteSpins,
    reminderClicks,
    filterApplied,
    sectionToggles,
  };
}

type Entry = { value: Overview; time: number; successfulQueries: number };
type Scope = {
  cache: Map<string, Entry>;
  pending: Set<string>;
  retryAfter: Map<string, number>;
  rateLimitedUntil: number;
};
const scopes = new Map<string, Scope>();

function scopeFor(origin: string): Scope {
  let scope = scopes.get(origin);
  if (!scope) {
    scope = { cache: new Map(), pending: new Set(), retryAfter: new Map(), rateLimitedUntil: 0 };
    scopes.set(origin, scope);
  }
  return scope;
}

async function refresh(
  scope: Scope,
  cacheKey: string,
  previous: Entry | undefined,
  selection: ReturnType<typeof filters>,
  window: Window,
  enabled: boolean,
  config: ApiConfig,
  secret: string,
  transport: Transport,
  clock: () => number,
): Promise<Overview> {
  const started = clock();
  let successfulQueries = 0;
  let active = 0;
  const waiting: (() => void)[] = [];
  const run: RunQuery = async (name, sql, schema) => {
    // Cap simultaneous connections within a refresh. Queued work skips after a 429.
    if (active >= 4) await new Promise<void>((resolve) => waiting.push(resolve));
    else active += 1;
    try {
      if (scope.rateLimitedUntil > clock()) return null;
      const result = await upstream(
        transport,
        "https://us.posthog.com/api/projects/760712/query/",
        {
          method: "POST",
          headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            query: { kind: "HogQLQuery", name: `VNVH A03 ${name}`, query: sql },
          }),
        },
        "ANALYTICS_UNAVAILABLE",
        async (response, signal) => {
          if (response.status === 429) {
            const retry = response.headers.get("Retry-After");
            const seconds =
              retry && /^\d+$/.test(retry)
                ? Number(retry)
                : retry
                  ? (Date.parse(retry) - clock()) / 1000
                  : NaN;
            const cooldown = Number.isFinite(seconds) ? Math.max(60, Math.min(seconds, 3600)) : 60;
            scope.rateLimitedUntil = Math.max(scope.rateLimitedUntil, clock() + cooldown * 1000);
          }
          if (!response.ok) {
            console.warn("[Admin analytics] Query failed", {
              name,
              category: "upstream_http",
              status: response.status,
            });
            return null;
          }
          const envelope = z
            .object({
              results: schema,
              error: z.unknown().optional(),
              query_status: z
                .object({ error: z.boolean().optional(), complete: z.boolean().optional() })
                .nullable()
                .optional(),
            })
            .safeParse(await readJson(response, 65_536, signal));
          if (
            !envelope.success ||
            envelope.data.error ||
            envelope.data.query_status?.error ||
            envelope.data.query_status?.complete === false
          ) {
            console.warn("[Admin analytics] Query failed", { name, category: "invalid_result" });
            return null;
          }
          return envelope.data.results as z.output<typeof schema>;
        },
      );
      if (result !== null) successfulQueries += 1;
      return result;
    } catch {
      console.warn("[Admin analytics] Query failed", { name, category: "transport_or_body" });
      return null;
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active -= 1;
    }
  };
  const [
    trafficSections,
    acquisitionSection,
    conversionSection,
    performanceSection,
    retentionSection,
    engagementSection,
  ] = await Promise.all([
    traffic(window, run),
    acquisition(window, run),
    conversion(window, run, enabled),
    performance(window, run),
    retention(window, run),
    engagement(window, run),
  ]);
  const finished = clock();
  if (successfulQueries < 11) scope.retryAfter.set(cacheKey, finished + 30_000);
  if (
    previous &&
    successfulQueries < previous.successfulQueries &&
    finished - previous.time < staleLimit * 1000
  ) {
    return stale(previous);
  }
  if (!successfulQueries) throw new ApiError(503, "ANALYTICS_UNAVAILABLE");
  const value: Overview = {
    meta: {
      ...selection,
      timezone,
      generatedAt: new Date(started).toISOString(),
      stale: false,
      cacheTtlSeconds: ttl,
      posthogProjectId: projectId,
      posthogDashboardUrl: "https://us.posthog.com/project/760712",
      reservationsEnabled: enabled,
    },
    ...trafficSections,
    acquisition: acquisitionSection,
    conversion: conversionSection,
    performance: performanceSection,
    retention: retentionSection,
    featureEngagement: engagementSection,
  };
  if (selection.environment !== "production")
    await enrichPerformance(value.performance, config, transport);
  scope.cache.set(cacheKey, { value, time: clock(), successfulQueries });
  return value;
}

function stale(entry: Entry): Overview {
  return { ...entry.value, meta: { ...entry.value.meta, stale: true } };
}

export async function adminAnalytics(
  url: URL,
  config: ApiConfig,
  rawSecret: unknown,
  transport: Transport,
  reservationsEnabled: boolean,
  clock = Date.now,
): Promise<Response> {
  const selection = filters(url.searchParams);
  if (typeof rawSecret !== "string" || !/^phx_[A-Za-z0-9_-]+$/.test(rawSecret)) {
    throw new ApiError(501, "ANALYTICS_NOT_CONFIGURED");
  }
  const now = clock();
  const window = queryWindow(now, selection.range, selection.environment);
  const cacheKey = JSON.stringify([
    window.day,
    selection.range,
    selection.environment,
    reservationsEnabled,
  ]);
  const scope = scopeFor(config.appOrigin);
  for (const [key, entry] of scope.cache) {
    if (now - entry.time >= staleLimit * 1000) scope.cache.delete(key);
  }
  for (const [key, until] of scope.retryAfter) {
    if (now >= until) scope.retryAfter.delete(key);
  }
  const previous = scope.cache.get(cacheKey);
  if (previous && now - previous.time < ttl * 1000) return jsonResponse(previous.value);
  if (
    scope.pending.has(cacheKey) ||
    scope.rateLimitedUntil > now ||
    scope.retryAfter.has(cacheKey) ||
    scope.pending.size >= 2
  ) {
    if (previous) return jsonResponse(stale(previous));
    throw new ApiError(503, "ANALYTICS_UNAVAILABLE");
  }
  scope.pending.add(cacheKey);
  try {
    return jsonResponse(
      await refresh(
        scope,
        cacheKey,
        previous,
        selection,
        window,
        reservationsEnabled,
        config,
        rawSecret,
        transport,
        clock,
      ),
    );
  } finally {
    scope.pending.delete(cacheKey);
  }
}
