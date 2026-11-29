import { describe, expect, it, vi } from "vitest";
import type { AdminAnalyticsOverviewResponse } from "../../lib/marketplace/admin-analytics-api";
import { createAuthAdapter } from "./auth";
import { PRODUCTION_PROJECT_REF } from "./config";
import { handleApiRequest } from "./handler";
import { setCustomerSession, setSession } from "./session";
import type { Transport } from "./transport";

const id = "10000000-0000-4000-8000-000000000001";
const ref = "abcdefghijklmnopqrst";
const supabaseUrl = `https://${ref}.supabase.co`;
const secret = "phx_synthetic_test_key";
const path = "/api/v2/admin/analytics/overview";
const baseline = Date.parse("2026-11-29T16:28:00Z");
let nextOrigin = 0;
const rows: Record<string, unknown[][]> = {
  traffic: [[12, 5]],
  trends: [["29", "12", 5]],
  sessions: [[8, 10.5]],
  sources: [
    ["direct", "direct", "direct", null, 3, 5],
    ["email@example.test", "tracking", "invalid", null, 1, 1],
  ],
  devices: [
    ["mobile", 3],
    ["desktop", 2],
  ],
  "customer-funnel": [[6, 4, 4, 3, 1]],
  "engagement-funnel": [[6, 5, 4, 4]],
  products: [[id, id, 8, 6, 3]],
  stores: [[id, 4, 3]],
  retention: [[2, 3]],
  features: [[4, 3, 2, 1]],
};

async function runtime(options: { credential?: string | null; reservations?: boolean } = {}) {
  const origin = `https://analytics-${++nextOrigin}.example.test`;
  const config = {
    environment: "development" as const,
    appOrigin: origin,
    supabaseUrl,
    publicKey: "sb_publishable_synthetic_fixture_only",
    sessionKey: Buffer.alloc(32, 5).toString("base64url"),
  };
  let time = baseline;
  let hasGrant = true;
  const queries: { name: string; sql: string }[] = [];
  const session = new Response();
  await setSession(
    session,
    config,
    {
      accessToken: "synthetic-admin-session",
      expiresAt: baseline / 1000 + 3600,
      user: { id },
    },
    baseline / 1000,
  );
  const cookie = session.headers.getSetCookie()[0]!.split(";")[0]!;
  const customerSession = new Response();
  const customer = await createAuthAdapter(
    config,
    async () => Response.json({ id, is_anonymous: false }),
    () => baseline / 1000,
  ).user("synthetic-customer-session");
  await setCustomerSession(
    customerSession,
    config,
    {
      accessToken: "synthetic-customer-session",
      refreshToken: "synthetic-refresh",
      expiresAt: baseline / 1000 + 3600,
      user: customer,
    },
    baseline / 1000,
  );
  const customerCookie = customerSession.headers.getSetCookie()[0]!.split(";")[0]!;
  let posthog = (name: string, _signal: AbortSignal) =>
    Promise.resolve(
      Response.json({
        results:
          name === "customer-funnel" && options.reservations === false
            ? [[6, 4, 4, 3]]
            : rows[name],
        raw: "private@example.test",
      }),
    );
  const transport: Transport = async (url, init) => {
    if (url === `${supabaseUrl}/auth/v1/user`) return Response.json({ id, is_anonymous: false });
    if (url === `${supabaseUrl}/rest/v1/rpc/get_my_access_v1`)
      return Response.json({
        version: 1,
        subject: id,
        stores: [],
        system: hasGrant ? [{ capability: "admin.operations", status: "active" }] : [],
      });
    if (url.startsWith(`${supabaseUrl}/rest/v1/catalog_`)) {
      expect(new Headers(init.headers).has("Authorization")).toBe(false);
      expect(new URL(url).searchParams.get("id")).toBe(`in.(${id})`);
      return Response.json([{ id, title: "Túi cơm", name: "Quán A" }]);
    }
    expect(url).toBe("https://us.posthog.com/api/projects/760712/query/");
    expect(new Headers(init.headers).get("authorization")).toBe(`Bearer ${secret}`);
    expect(init.redirect).toBe("manual");
    const { query } = JSON.parse(String(init.body));
    expect(query.kind).toBe("HogQLQuery");
    const name = query.name.replace("VNVH A03 ", "");
    queries.push({ name, sql: query.query });
    return posthog(name, init.signal!);
  };
  return {
    queries,
    updateTime: (offset: number) => {
      time = baseline + offset * 1000;
    },
    setGrant: (granted: boolean) => {
      hasGrant = granted;
    },
    mockPosthog: (handler: typeof posthog) => {
      posthog = handler;
    },
    read: (query = "", authenticated: boolean | "customer" = true) =>
      handleApiRequest(
        new Request(origin + path + query, {
          headers: authenticated
            ? { Cookie: authenticated === "customer" ? customerCookie : cookie }
            : {},
        }),
        {
          transport,
          now: () => time / 1000,
          environment: {
            BFF_APP_ENV: config.environment,
            BFF_APP_ORIGIN: origin,
            BFF_SUPABASE_URL: supabaseUrl,
            BFF_SUPABASE_PROJECT_REF: ref,
            BFF_SUPABASE_PUBLISHABLE_KEY: config.publicKey,
            BFF_SESSION_KEY: config.sessionKey,
            BFF_CUSTOMER_AUTH_ENABLED: "true",
            BFF_RESERVATIONS_ENABLED: String(options.reservations ?? true),
            BFF_TARGET_POLICY: JSON.stringify({
              productionProjectRefs: [PRODUCTION_PROJECT_REF],
              approvedTargets: [
                { environment: "development", origin: supabaseUrl, projectRef: ref },
              ],
            }),
            POSTHOG_PERSONAL_API_KEY:
              options.credential === null ? undefined : (options.credential ?? secret),
          },
        },
      ),
  };
}

async function overview(response: Response): Promise<AdminAnalyticsOverviewResponse> {
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const json = await response.text();
  expect(json).not.toMatch(/phx_|@example\.test|synthetic-admin-session/);
  return JSON.parse(json);
}

describe("Admin analytics BFF", () => {
  it("authorizes every request including cache hits", async () => {
    const app = await runtime();
    expect((await app.read("", false)).status).toBe(401);
    expect((await app.read("", "customer")).status).toBe(401);
    app.setGrant(false);
    expect((await app.read()).status).toBe(403);
    expect(app.queries).toHaveLength(0);
    app.setGrant(true);
    await overview(await app.read());
    app.setGrant(false);
    expect((await app.read()).status).toBe(403);
    expect(app.queries).toHaveLength(11);
  });

  it("uses the existing frontend defaults and normalizes server-side aggregates", async () => {
    const app = await runtime();
    const result = await overview(await app.read());
    expect(result.meta).toMatchObject({
      range: "30d",
      environment: "all",
      timezone: "Asia/Ho_Chi_Minh",
      stale: false,
      cacheTtlSeconds: 300,
      posthogProjectId: "760712",
      reservationsEnabled: true,
    });
    expect(result.trafficOverview).toEqual({
      status: "ready",
      totalPageviews: 12,
      uniqueVisitors: 5,
      totalSessions: 8,
      avgSessionDurationSeconds: 10.5,
    });
    expect(result.trafficTrends.points).toHaveLength(30);
    expect(result.trafficTrends.points[0]).toEqual({
      date: "2026-10-31",
      pageviews: 0,
      visitors: 0,
    });
    expect(result.trafficTrends.points[29]).toEqual({
      date: "2026-11-29",
      pageviews: 12,
      visitors: 5,
    });
    expect(app.queries.find(({ name }) => name === "trends")?.sql).toContain(
      "intDiv(toUnixTimestamp(timestamp)",
    );
    expect(app.queries.find(({ name }) => name === "engagement-funnel")?.sql).toContain(
      "windowFunnel(604800000, 'strict_increase')(_toUInt64(toUnixTimestamp64Milli(timestamp))",
    );
    expect(result.acquisition.sources).toHaveLength(1);
    expect(result.acquisition.devices[0]?.sharePct).toBe(60);
    expect(result.conversion.customerFunnel.steps.map(({ count }) => count)).toEqual([
      6, 4, 4, 3, 1,
    ]);
    expect(result.conversion.customerFunnel.steps[4]?.conversionPct).toBeCloseTo(100 / 6);
    expect(result.performance.topProducts[0]).toMatchObject({
      bagTitle: "Túi cơm",
      storeName: "Quán A",
      views: 8,
      clicks: 6,
    });
    expect(result.performance.topStores[0]).toMatchObject({ selects: 4, reserveClicks: 3 });
    expect(result.retention).toMatchObject({ newVisitors: 2, returningVisitors: 3 });
    expect(result.featureEngagement).toMatchObject({ rouletteSpins: 4, sectionToggles: 1 });
    expect(
      app.queries.every(({ sql }) =>
        sql.includes("properties.environment IN ('staging', 'production')"),
      ),
    ).toBe(true);
    expect(app.queries.find(({ name }) => name === "customer-funnel")?.sql).toContain(
      "windowFunnel",
    );
    expect(app.queries.find(({ name }) => name === "retention")?.sql).not.toContain(
      "AND timestamp >=",
    );
  });

  it("validates range, environment and duplicate or unknown parameters before upstream work", async () => {
    const app = await runtime();
    for (const params of [
      "?range=5d",
      "?env=development",
      "?env=all&env=staging",
      "?sql=select+1",
      "?range=",
    ]) {
      expect((await app.read(params)).status).toBe(400);
    }
    expect(app.queries).toHaveLength(0);
  });

  it("reports missing or unsuitable credentials as not configured", async () => {
    for (const credential of [null, "phc_synthetic"]) {
      const app = await runtime({ credential });
      const response = await app.read();
      expect(response.status).toBe(501);
      expect(await response.json()).toEqual({ error: { code: "ANALYTICS_NOT_CONFIGURED" } });
      expect(app.queries).toHaveLength(0);
    }
  });

  it("separates selections and rolls today at 17:00 UTC even within the TTL", async () => {
    const app = await runtime({ reservations: false });
    app.mockPosthog(async (name) =>
      Response.json({
        results:
          name === "trends"
            ? [[0, "12", "5"]]
            : name === "customer-funnel"
              ? [[6, 4, 4, 3]]
              : rows[name],
      }),
    );
    const beforeMidnight = await overview(await app.read("?range=today&env=staging"));
    expect(beforeMidnight.trafficTrends.points).toEqual([
      { date: "2026-11-29", pageviews: 12, visitors: 5 },
    ]);
    const timestamp = (text: string) => Date.parse(text) / 1000;
    expect(app.queries[0]?.sql).toContain(
      `timestamp >= toDateTime(${timestamp("2026-11-28T17:00:00Z")}, 'UTC')`,
    );
    expect(
      app.queries.every(({ sql }) => sql.includes("properties.environment IN ('staging')")),
    ).toBe(true);
    const cached = await overview(await app.read("?env=staging&range=today"));
    expect(cached.conversion.customerFunnel.status).toBe("ready");
    expect(cached.conversion.customerFunnel.steps.map(({ count }) => count)).toEqual([
      6,
      4,
      4,
      3,
      null,
    ]);
    expect(cached.conversion.customerFunnel.steps[4]).toMatchObject({
      event: "reservation_confirmed",
      count: null,
      conversionPct: null,
    });
    expect(app.queries.find(({ name }) => name === "customer-funnel")?.sql).not.toContain(
      "reservation_confirmed",
    );
    expect(app.queries).toHaveLength(11);
    app.updateTime(1920);
    const afterMidnight = await overview(await app.read("?env=staging&range=today"));
    expect(afterMidnight.trafficTrends.points).toEqual([
      { date: "2026-11-30", pageviews: 12, visitors: 5 },
    ]);
    expect(app.queries[11]?.sql).toContain(
      `timestamp >= toDateTime(${timestamp("2026-11-29T17:00:00Z")}, 'UTC')`,
    );
    const prod = await overview(await app.read("?env=production&range=7d"));
    expect(app.queries[22]?.sql).toContain("properties.environment IN ('production')");
    expect(prod.performance.topProducts[0]?.bagTitle).toBeNull();
  });

  it("uses null or section error on malformed or failed upstream data", async () => {
    const app = await runtime();
    app.mockPosthog(async (name) => {
      if (name === "traffic") return Response.json({ results: [["foreign@example.test", 5]] });
      if (name === "sessions" || name === "retention")
        return new Response("private@example.test", { status: 502 });
      if (name === "engagement-funnel") return Response.json({ results: [[0, 3, 1, 0]] });
      return Response.json({ results: rows[name] });
    });
    const result = await overview(await app.read());
    expect(result.trafficOverview.status).toBe("error");
    expect(result.trafficOverview.totalPageviews).toBeNull();
    expect(result.trafficOverview.totalSessions).toBeNull();
    expect(result.trafficTrends.status).toBe("ready");
    expect(result.conversion.engagementFunnel.status).toBe("error");
    expect(result.retention.returningVisitors).toBeNull();
  });

  it("rejects duplicate buckets and failed 200 envelopes without returning zero points or raw errors", async () => {
    const app = await runtime();
    const warn = vi.spyOn(console, "warn");
    app.mockPosthog(async (name) => {
      if (name === "trends")
        return Response.json({
          results: [
            [0, 4, 2],
            [0, 4, 2],
          ],
        });
      if (name === "engagement-funnel")
        return Response.json({ results: [[0, 0, 0, 0]], error: "private@example.test" });
      return Response.json({ results: rows[name] });
    });
    const result = await overview(await app.read());
    expect(result.trafficTrends).toEqual({ status: "error", points: [] });
    expect(result.conversion.engagementFunnel).toEqual({ status: "error", steps: [] });
    expect(result.trafficOverview.totalPageviews).toBe(12);
    expect(warn).toHaveBeenCalledWith("[Admin analytics] Query failed", {
      name: "trends",
      category: "invalid_result",
    });
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/phx_|@example\.test/);
    warn.mockRestore();
  });

  it("distinguishes a successful empty report from a failed upstream query", async () => {
    const app = await runtime();
    app.mockPosthog(async (name) =>
      Response.json({
        results:
          (
            {
              traffic: [[0, 0]],
              sessions: [[0, null]],
              features: [[0, 0, 0, 0]],
              retention: [[0, 0]],
              "customer-funnel": [[0, 0, 0, 0, 0]],
              "engagement-funnel": [[0, 0, 0, 0]],
            } as Record<string, unknown>
          )[name] ?? [],
      }),
    );
    const result = await overview(await app.read());
    expect(result.trafficOverview).toMatchObject({
      status: "empty",
      totalPageviews: 0,
      totalSessions: 0,
    });
    expect(result.trafficTrends.status).toBe("empty");
    expect(result.trafficTrends.points).toHaveLength(30);
    expect(
      result.trafficTrends.points.every(
        ({ pageviews, visitors }) => pageviews === 0 && visitors === 0,
      ),
    ).toBe(true);
    expect(result.featureEngagement).toMatchObject({ status: "empty", rouletteSpins: 0 });
    expect(result.conversion.customerFunnel.steps[0]?.conversionPct).toBeNull();
  });

  it("preserves the original timestamp on stale fallback and backs off after 429", async () => {
    const app = await runtime();
    const original = await overview(await app.read());
    app.updateTime(299);
    expect((await overview(await app.read())).meta).toEqual(original.meta);
    expect(app.queries).toHaveLength(11);
    app.updateTime(300);
    app.mockPosthog(
      async () =>
        new Response("private@example.test", {
          status: 429,
          headers: { "Retry-After": "120" },
        }),
    );
    const stale = await overview(await app.read());
    expect(stale.meta).toEqual({ ...original.meta, stale: true });
    const calls = app.queries.length;
    expect(calls - 11).toBeLessThanOrEqual(4);
    expect((await app.read("?env=production")).status).toBe(503);
    expect(app.queries).toHaveLength(calls);
    app.updateTime(1800);
    expect((await app.read()).status).toBe(503);
  });

  it("times out hung transport and sanitizes the error without inline retries", async () => {
    const app = await runtime();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      let aborted = 0;
      app.mockPosthog(
        (_name, signal) =>
          new Promise(() => {
            signal.addEventListener(
              "abort",
              () => {
                aborted += 1;
              },
              { once: true },
            );
          }),
      );
      const pending = app.read();
      await vi.waitFor(() => expect(app.queries).toHaveLength(4));
      await vi.advanceTimersByTimeAsync(24_000);
      const response = await pending;
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: { code: "ANALYTICS_UNAVAILABLE" } });
      expect(aborted).toBe(11);
    } finally {
      vi.useRealTimers();
    }
  });
});
