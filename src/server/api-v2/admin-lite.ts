import { z } from "zod";
import { rewardPricing } from "./reservations";
import type { ApiConfig } from "./config";
import { ApiError, type ErrorCode, jsonResponse } from "./errors";
import { readJson, upstream, type Transport } from "./transport";

const uuid = z.string().uuid();
const time = z.string().datetime({ offset: true });
const date = z.string().date();
const vnd = z.number().int().nonnegative().max(2_147_483_647);
const total = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const reason = z.string().trim().min(1).max(240);
const smallText = z.string().trim().min(1).max(120);

const pagination = z
  .string()
  .regex(/^(0|[1-9]\d{0,3})$/)
  .transform(Number);
const boardQuery = z
  .object({
    pickupDate: date.optional(),
    storeId: uuid.optional(),
    status: z.enum(["confirmed", "cancelled", "expired"]).optional(),
    reconciliationState: z.enum(["pending", "partial", "completed"]).optional(),
    pendingReports: z
      .enum(["true", "false"])
      .transform((value) => value === "true")
      .optional(),
    limit: pagination.refine((n) => n >= 1 && n <= 50).default("20"),
    offset: pagination.refine((n) => n <= 5000).default("0"),
  })
  .strict();
const detailQuery = z
  .object({
    historyOffset: pagination.refine((n) => n <= 5000).default("0"),
  })
  .strict();
const search = z
  .object({
    pickupCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^CBT-[A-F0-9]{12}$/),
  })
  .strict();

const state = z.enum(["pending", "confirmed", "reconciled"]);
const reconciliationState = z.enum(["pending", "partial", "completed"]);
const revision = z.number().int().min(0).max(2_147_483_646);
const pickup = z.object({
  state: z.enum(["pending", "confirmed"]),
  revision,
  recordedAt: time.nullable(),
});
const payment = z.object({
  state: z.enum(["pending", "reconciled"]),
  revision,
  recordedAt: time.nullable(),
  collectedAmountVnd: vnd.nullable(),
});
const item = z.object({
  id: uuid,
  bagId: uuid,
  bagTitle: z.string(),
  storeId: uuid,
  storeName: z.string(),
  pickupCode: z.string().regex(/^CBT-[A-F0-9]{12}$/),
  pickupDate: date,
  pickupStartsAt: time,
  pickupEndsAt: time,
  createdAt: time,
  cancelledAt: time.nullable(),
  quantity: z.number().int().min(1).max(3),
  committedAmountVnd: total,
  reportedAt: time.nullable(),
  status: z.enum(["confirmed", "cancelled", "expired"]),
  reconciliationState,
  pickup,
  payment,
});
const evidence = z.enum(["report", "manual"]);
const history = z.object({
  kind: z.enum(["pickup", "payment"]),
  revision,
  actorId: uuid,
  recordedAt: time,
  reason,
  evidence,
  state,
  collectedAmountVnd: vnd.nullable(),
  committedAmountVnd: total,
  previousState: state,
  previousCollectedAmountVnd: vnd.nullable(),
});
const board = z.object({
  items: z.array(item).max(50),
  summary: z.object({
    confirmedReservations: total,
    reservedQuantity: total,
    pendingPickupReports: total,
    officialPickupQuantity: total,
    cancelledReservations: total,
    expiredReservations: total,
    reconciledCollectedVnd: total,
  }),
});
const detail = z.object({ reservation: item, history: z.array(history).max(50) });
const writeResult = z.object({
  kind: z.enum(["pickup", "payment"]),
  state,
  revision,
  replayed: z.boolean(),
  recordedAt: time,
  committedAmountVnd: total,
  collectedAmountVnd: vnd.nullable(),
});
const adjustment = { expectedRevision: revision, reason, evidence };
const pickupInput = z.object({
  ...adjustment,
  state: z.enum(["pending", "confirmed"]),
  fulfilledQuantity: z.number().int().min(0).max(3).optional(),
}).strict().refine((input) => input.fulfilledQuantity === undefined || input.state === "confirmed");
const noShowInput = z.object({ expectedRevision: revision, reason }).strict();
const reviewAction = z.enum(["keep_dispute", "clear_dispute"]);
const reviewInput = z.object({ expectedCardRevision: revision, action: reviewAction, reason }).strict();
const adminRewardPricing = rewardPricing.extend({
  agreementRef: z.string().max(240),
  settlementBasis: z.string().max(240),
  settlementState: z.enum(["pending_fulfillment", "released", "recognized"]),
  vnvhFundingObligationVnd: vnd.nullable(),
});
const paymentInput = z.discriminatedUnion("state", [
  z.object({ ...adjustment, state: z.literal("reconciled"), collectedAmountVnd: vnd }).strict(),
  z.object({ ...adjustment, state: z.literal("pending"), collectedAmountVnd: z.null() }).strict(),
]);
const storeInput = z
  .object({
    name: smallText,
    address: z.string().trim().min(1).max(240),
    category: z.enum(["bakery", "rice", "fresh"]),
  })
  .strict();
const createStore = storeInput.extend({
  slug: z
    .string()
    .max(100)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
});
const createBag = z
  .object({
    id: uuid,
    storeId: uuid,
    title: smallText,
    minimumValueVnd: vnd,
    unitPriceVnd: vnd,
    stock: vnd,
    pickupDate: date,
  })
  .strict()
  .refine((bag) => bag.unitPriceVnd <= bag.minimumValueVnd);
const schedule = z
  .object({ pickupStartsAt: time, pickupEndsAt: time })
  .strict()
  .refine((value) => Date.parse(value.pickupEndsAt) > Date.parse(value.pickupStartsAt));
const intake = z.object({ state: z.enum(["open", "paused", "closed"]) }).strict();
const stock = z
  .object({
    delta: z
      .number()
      .int()
      .min(-2_147_483_647)
      .max(2_147_483_647)
      .refine((n) => n !== 0),
    reason,
  })
  .strict();
const scheduleResult = z
  .object({
    bag_id: uuid,
    published_at: time,
    pickup_starts_at: time,
    pickup_ends_at: time,
    intake_state: intake.shape.state,
  })
  .transform((result) => ({
    bagId: result.bag_id,
    publishedAt: result.published_at,
    pickupStartsAt: result.pickup_starts_at,
    pickupEndsAt: result.pickup_ends_at,
    state: result.intake_state,
  }));

const publicationState = z.enum(["DRAFT", "ACTIVE", "INACTIVE"]);
const publicationInput = z.object({
  expectedState: publicationState,
  state: z.enum(["ACTIVE", "INACTIVE"]),
  reason: z.string().trim().min(1).max(240),
}).strict();
const publicationResult = z.object({ id: uuid, publicationState });
const catalogQuery = z.object({
  store_id: uuid.optional(),
  limit: pagination.refine((n) => n >= 1 && n <= 50).default("20"),
  offset: pagination.refine((n) => n <= 5000).default("0"),
}).strict();
const privateStore = publicationResult.extend({
  slug: z.string(), name: z.string(), address: z.string(), category: z.string(),
});
const privateBag = publicationResult.extend({
  store_id: uuid, title: z.string(), min_value: vnd, rescue_price: vnd, stock: total,
  active_date: date,
  availability: z.enum(["not_scheduled", "opens_later", "open", "paused", "closed", "sold_out"]),
  pickupStartsAt: time.nullable(), pickupEndsAt: time.nullable(),
  reservationOpensAt: time.nullable(), reservationClosesAt: time.nullable(),
});
const privateStores = z.array(privateStore).max(50);
const privateBags = z.array(privateBag).max(50);

type Route =
  | { action: "board" | "search" | "create-store" | "create-bag" | "list-stores" | "list-bags"; method: "GET" | "POST" }
  | {
      action: "detail" | "pickup" | "payment" | "reward-no-show" | "reward-review" | "edit-store" | "publication" | "publish" | "intake" | "stock";
      method: "GET" | "PUT" | "POST";
      id: string;
    };

export function matchAdminLite(path: string, method: string): Route | undefined {
  if (path === "/api/v2/admin/reservations") return { action: "board", method: "GET" };
  if (path === "/api/v2/admin/reservations/search") return { action: "search", method: "POST" };
  if (path === "/api/v2/admin/stores") return method === "GET"
    ? { action: "list-stores", method: "GET" } : { action: "create-store", method: "POST" };
  if (path === "/api/v2/admin/bags") return method === "GET"
    ? { action: "list-bags", method: "GET" } : { action: "create-bag", method: "POST" };
  const review = /^\/api\/v2\/admin\/loyalty\/rewards\/([^/]+)\/review$/.exec(path);
  if (review?.[1]) return { action: "reward-review", method: "POST", id: review[1] };
  const reservation = /^\/api\/v2\/admin\/reservations\/([^/]+)(?:\/(pickup|payment|reward-no-show))?$/.exec(path);
  if (reservation?.[1]) {
    const suffix = reservation[2];
    if (suffix === "pickup" || suffix === "payment" || suffix === "reward-no-show")
      return { action: suffix, method: "POST", id: reservation[1] };
    return { action: "detail", method: "GET", id: reservation[1] };
  }
  const publication = /^\/api\/v2\/admin\/stores\/([^/]+)\/publication$/.exec(path);
  if (publication?.[1]) return { action: "publication", method: "PUT", id: publication[1] };
  const store = /^\/api\/v2\/admin\/stores\/([^/]+)$/.exec(path);
  if (store?.[1]) return { action: "edit-store", method: "PUT", id: store[1] };
  const bag = /^\/api\/v2\/admin\/bags\/([^/]+)\/(publish|intake|stock)$/.exec(path);
  const operation = bag?.[2];
  if (bag?.[1] && (operation === "publish" || operation === "intake" || operation === "stock")) {
    return { action: operation, method: "POST", id: bag[1] };
  }
  return undefined;
}

function parse<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new ApiError(400, "BAD_REQUEST");
  return result.data;
}

function queryInput(url: URL) {
  const input = Object.create(null) as Record<string, string>;
  for (const [name, value] of url.searchParams) {
    if (Object.hasOwn(input, name)) throw new ApiError(400, "BAD_REQUEST");
    input[name] = value;
  }
  return input;
}

const conflicts: ReadonlyMap<string, ErrorCode> = new Map([
  ["PARTNER_PUBLICATION_CONFLICT", "PARTNER_PUBLICATION_CONFLICT"],
  ["REWARD_PAYMENT_MUST_BE_ZERO", "REWARD_PAYMENT_MUST_BE_ZERO"],
  ["RECONCILIATION_CONFLICT", "RECONCILIATION_CONFLICT"],
  ["RECONCILIATION_UNAVAILABLE", "RECONCILIATION_UNAVAILABLE"],
  ["RECONCILIATION_UNCHANGED", "RECONCILIATION_UNCHANGED"],
  ["PICKUP_REPORT_REQUIRED", "PICKUP_REPORT_REQUIRED"],
  ["IDEMPOTENCY_CONFLICT", "IDEMPOTENCY_CONFLICT"],
  ["STORE_SLUG_CONFLICT", "STORE_SLUG_CONFLICT"],
  ["BAG_ALREADY_PUBLISHED", "BAG_ALREADY_PUBLISHED"],
  ["STOCK_UNAVAILABLE", "STOCK_UNAVAILABLE"],
  ["INTAKE_UNAVAILABLE", "INTAKE_UNAVAILABLE"],
]);

function adminError(input: unknown) {
  const error = z.object({ code: z.string(), message: z.string() }).safeParse(input);
  if (error.success) {
    const { code, message } = error.data;
    if (code === "42501" || code === "28000") return new ApiError(403, "FORBIDDEN");
    if (code === "22023" || code === "22007" || code === "23514")
      return new ApiError(400, "BAD_REQUEST");
    if (code === "P0001") {
      if (message === "REWARD_UNAVAILABLE") return new ApiError(404, "NOT_FOUND");
      if (message === "RESERVATION_NOT_FOUND") return new ApiError(404, "RESERVATION_NOT_FOUND");
      if (message === "ADMIN_OBJECT_NOT_FOUND" || message === "BAG_UNAVAILABLE")
        return new ApiError(404, "NOT_FOUND");
      const conflict = conflicts.get(message);
      if (conflict) return new ApiError(409, conflict);
    }
  }
  return new ApiError(502, "ADMIN_UNAVAILABLE");
}

export async function adminLite(
  route: Route,
  url: URL,
  request: Request,
  config: ApiConfig,
  transport: Transport,
  token: string,
  readBody: <T>(request: Request, schema: z.ZodType<T>) => Promise<T>,
): Promise<Response> {
  const id = "id" in route ? parse(uuid, route.id) : null;
  const signal = request.signal;
  const call = <T>(name: string, params: object, schema: z.ZodType<T, z.ZodTypeDef, unknown>) =>
    upstream(
      transport,
      config.supabaseUrl + "/rest/v1/rpc/" + name,
      {
        method: "POST",
        signal,
        headers: {
          apikey: config.publicKey,
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(params),
      },
      "ADMIN_UNAVAILABLE",
      async (response, upstreamSignal) => {
        const data = await readJson(response, 128 * 1024, upstreamSignal);
        if (!response.ok) throw adminError(data);
        return schema.parse(data);
      },
    );
  switch (route.action) {
    case "list-stores":
    case "list-bags": {
      const input = parse(catalogQuery, queryInput(url));
      const stores = route.action === "list-stores";
      const args = { p_kind: stores ? "stores" : "bags", p_store: input.store_id ?? null, p_limit: input.limit, p_offset: input.offset };
      const items = stores
        ? await call("admin_list_partner_catalog_v1", args, privateStores)
        : await call("admin_list_partner_catalog_v1", args, privateBags);
      return jsonResponse({ items, pagination: { limit: input.limit, offset: input.offset, returned: items.length } });
    }
    case "publication": {
      const input = await readBody(request, publicationInput);
      const item = await call("admin_set_partner_publication_v1", {
        p_store: parse(uuid, route.id), p_expected: input.expectedState, p_state: input.state, p_reason: input.reason,
      }, publicationResult);
      return jsonResponse(item);
    }
    case "board": {
      const input = parse(boardQuery, queryInput(url));
      const result = await call(
        "admin_reservation_board_v2",
        {
          p_day: input.pickupDate ?? null,
          p_store: input.storeId ?? null,
          p_status: input.status ?? null,
          p_state: input.reconciliationState ?? null,
          p_pending_reports: input.pendingReports ?? false,
          p_code: null,
          p_limit: input.limit,
          p_offset: input.offset,
        },
        board,
      );
      return jsonResponse({ ...result, pagination: { limit: input.limit, offset: input.offset } });
    }
    case "search": {
      const input = await readBody(request, search);
      const result = await call(
        "admin_reservation_board_v2",
        {
          p_day: null,
          p_store: null,
          p_status: null,
          p_state: null,
          p_pending_reports: false,
          p_code: input.pickupCode,
          p_limit: 1,
          p_offset: 0,
        },
        board,
      );
      return jsonResponse({ reservation: result.items[0] ?? null });
    }
    case "detail": {
      const query = parse(detailQuery, queryInput(url));
      const result = await call(
        "admin_reservation_detail_v1",
        { p_id: id, p_history_offset: query.historyOffset },
        detail,
      );
      const pricing = await call("admin_reward_pricing_v1", { p_id: id }, adminRewardPricing.nullable());
      return jsonResponse(pricing === null ? result : { ...result, rewardPricing: pricing });
    }
    case "reward-review": {
      const key = parse(uuid, request.headers.get("Idempotency-Key"));
      const input = await readBody(request, reviewInput);
      const outcome = await call(
        "admin_review_loyalty_reward_v1",
        { p_card: id, p_expected_revision: input.expectedCardRevision,
          p_action: input.action, p_reason: input.reason, p_key: key },
        z.object({ cardId: uuid, cardRevision: revision, action: reviewAction,
          recordedAt: time, replayed: z.boolean() }),
      );
      return jsonResponse(outcome, outcome.replayed ? 200 : 201);
    }
    case "reward-no-show": {
      const input = await readBody(request, noShowInput);
      const outcome = await call(
        "admin_confirm_reward_no_show_v1",
        { p_id: id, p_revision: input.expectedRevision, p_reason: input.reason },
        z.object({ state: z.literal("no_show"), releasedAt: time, replayed: z.boolean() }),
      );
      return jsonResponse(outcome, outcome.replayed ? 200 : 201);
    }
    case "pickup":
    case "payment": {
      const key = parse(uuid, request.headers.get("Idempotency-Key"));
      const input =
        route.action === "pickup"
          ? await readBody(request, pickupInput)
          : await readBody(request, paymentInput);
      const quantity = "fulfilledQuantity" in input ? input.fulfilledQuantity : undefined;
      const receipt = await call(
        quantity === undefined ? "admin_reconcile_v1" : "admin_reconcile_quantity_v1",
        {
          p_id: id,
          p_kind: route.action,
          p_state: input.state,
          p_evidence: input.evidence,
          p_reason: input.reason,
          p_amount: "collectedAmountVnd" in input ? input.collectedAmountVnd : null,
          ...(quantity === undefined ? {} : { p_fulfilled_quantity: quantity }),
          p_expected_revision: input.expectedRevision,
          p_key: key,
        },
        writeResult,
      );
      return jsonResponse(receipt, receipt.replayed ? 200 : 201);
    }
    case "create-store":
    case "edit-store": {
      const input =
        route.action === "create-store"
          ? await readBody(request, createStore)
          : await readBody(request, storeInput);
      const storeId = await call(
        "admin_upsert_partner_store_v1",
        {
          p_id: id,
          p_slug: "slug" in input ? input.slug : null,
          p_name: input.name,
          p_address: input.address,
          p_category: input.category,
        },
        uuid,
      );
      return jsonResponse({ id: storeId }, route.action === "create-store" ? 201 : 200);
    }
    case "create-bag": {
      const input = await readBody(request, createBag);
      const bagId = await call(
        "admin_create_draft_bag_v1",
        {
          p_id: input.id,
          p_store: input.storeId,
          p_title: input.title,
          p_value: input.minimumValueVnd,
          p_price: input.unitPriceVnd,
          p_stock: input.stock,
          p_day: input.pickupDate,
        },
        uuid,
      );
      return jsonResponse({ id: bagId }, 200);
    }
    case "publish": {
      const input = await readBody(request, schedule);
      return jsonResponse(
        await call(
          "publish_reservation_bag_v1",
          {
            p_bag_id: id,
            p_pickup_starts_at: input.pickupStartsAt,
            p_pickup_ends_at: input.pickupEndsAt,
          },
          scheduleResult,
        ),
      );
    }
    case "intake": {
      const input = await readBody(request, intake);
      return jsonResponse(
        await call(
          "set_reservation_intake_v1",
          { p_bag_id: id, p_state: input.state },
          scheduleResult,
        ),
      );
    }
    case "stock": {
      const key = parse(uuid, request.headers.get("Idempotency-Key"));
      const input = await readBody(request, stock);
      return jsonResponse(
        await call(
          "adjust_reservation_stock_v1",
          {
            p_bag_id: id,
            p_delta: input.delta,
            p_reason: input.reason,
            p_key: key,
          },
          z.object({ stock: vnd, replayed: z.boolean() }),
        ),
      );
    }
  }
}
