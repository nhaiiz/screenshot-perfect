import { z } from "zod";
import type { ApiConfig } from "./config";
import { ApiError, type ErrorCode } from "./errors";
import { readJson, upstream, type Transport } from "./transport";
import { ticketUrl } from "./ticket-qr";

export const reservationId = z.string().uuid();
export const reservationRequest = z
  .object({
    bagId: reservationId,
    quantity: z.number().int().min(1).max(3),
  })
  .strict();

const timestamp = z.string().datetime({ offset: true });
const vnd = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const rewardPricing = z.object({
  grossVnd: vnd,
  discountVnd: vnd,
  customerPayableVnd: z.literal(0),
  fundingSource: z.literal("VNVH"),
  partnerSettlementVnd: vnd.nullable(),
}).strict();
const row = z
  .object({
    id: reservationId,
    customer_id: reservationId,
    bag_id: reservationId,
    store_id: reservationId,
    bag_title: z.string(),
    store_name: z.string(),
    customer_display_name: z.string().min(1).max(120),
    pickup_address: z.string(),
    quantity: z.number().int().min(1).max(3),
    unit_price_vnd: vnd,
    total_price_vnd: vnd,
    pickup_code: z.string().regex(/^CBT-[0-9A-F]{12}$/),
    qr_nonce: reservationId,
    pickup_starts_at: timestamp,
    pickup_ends_at: timestamp,
    pickup_day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    status: z.enum(["confirmed", "cancelled", "expired"]),
    created_at: timestamp,
    cancelled_at: timestamp.nullable(),
    reward_pricing: rewardPricing.optional(),
  })
  .refine(
    (value) =>
      value.total_price_vnd === value.quantity * value.unit_price_vnd &&
      (!value.reward_pricing || (value.quantity === 1 &&
        value.reward_pricing.grossVnd === value.total_price_vnd &&
        value.reward_pricing.discountVnd === value.total_price_vnd &&
        value.total_price_vnd > 0 && value.total_price_vnd <= 39_000)) &&
      Date.parse(value.pickup_ends_at) > Date.parse(value.pickup_starts_at) &&
      (value.cancelled_at !== null) === (value.status === "cancelled"),
  );

const createResult = z.object({ reservation: row, replayed: z.boolean() });
const listResult = z.array(row).max(50);
const rpcError = z.object({ code: z.string(), message: z.string() });
const businessErrors: ReadonlyMap<string, readonly [number, ErrorCode]> = new Map([
  ["REWARD_UNAVAILABLE", [409, "REWARD_UNAVAILABLE"]],
  ["REWARD_PRICE_INELIGIBLE", [409, "REWARD_PRICE_INELIGIBLE"]],
  ["REWARD_SETTLEMENT_UNAVAILABLE", [409, "REWARD_SETTLEMENT_UNAVAILABLE"]],
  ["REDEMPTION_DISABLED", [409, "REDEMPTION_DISABLED"]],
  ["PROFILE_REQUIRED", [409, "PROFILE_REQUIRED"]],
  ["RESERVATION_NOT_FOUND", [404, "RESERVATION_NOT_FOUND"]],
  ["INTAKE_UNAVAILABLE", [409, "INTAKE_UNAVAILABLE"]],
  ["STOCK_UNAVAILABLE", [409, "STOCK_UNAVAILABLE"]],
  ["BAG_UNAVAILABLE", [409, "BAG_UNAVAILABLE"]],
  ["DAILY_QUOTA_EXCEEDED", [409, "DAILY_QUOTA_EXCEEDED"]],
  ["IDEMPOTENCY_CONFLICT", [409, "IDEMPOTENCY_CONFLICT"]],
  ["CANCEL_WINDOW_CLOSED", [409, "CANCEL_WINDOW_CLOSED"]],
]);

type ReservationRequest =
  | { action: "create"; bagId: string; quantity: number; key: string }
  | { action: "redeem"; rewardId: string; bagId: string; quantity: 1; key: string }
  | { action: "list"; id?: string }
  | { action: "cancel"; id: string };

function normalizeRpcError(data: unknown): ApiError {
  const error = rpcError.safeParse(data);
  if (error.success) {
    const { code, message } = error.data;
    const business = code === "P0001" ? businessErrors.get(message) : undefined;
    if (business) return new ApiError(...business);
    if (code === "22023") return new ApiError(400, "BAD_REQUEST");
    if (code === "28000" || code === "42501") return new ApiError(403, "FORBIDDEN");
  }
  return new ApiError(502, "RESERVATION_UNAVAILABLE");
}

async function customerReservation(
  reservation: z.infer<typeof row>,
  customerId: string,
  includeQr: boolean,
  config: ApiConfig,
) {
  if (reservation.customer_id !== customerId) throw new ApiError(502, "RESERVATION_UNAVAILABLE");
  // The existing printed QR is usable by the future store reporting flow during its grace period.
  const qrExpiresAt = new Date(Date.parse(reservation.pickup_ends_at) + 30 * 60_000).toISOString();
  return {
    id: reservation.id,
    bag_id: reservation.bag_id,
    bag_title: reservation.bag_title,
    store_id: reservation.store_id,
    store_name: reservation.store_name,
    store_address: reservation.pickup_address,
    customer_display_name: reservation.customer_display_name,
    quantity: reservation.quantity,
    unit_price: reservation.unit_price_vnd,
    total_price: reservation.total_price_vnd,
    ...(reservation.reward_pricing ? { reward_pricing: reservation.reward_pricing } : {}),
    pickup_starts_at: reservation.pickup_starts_at,
    pickup_ends_at: reservation.pickup_ends_at,
    active_date: reservation.pickup_day,
    status: reservation.status,
    created_at: reservation.created_at,
    cancelled_at: reservation.cancelled_at,
    pickup_code: reservation.status === "confirmed" ? reservation.pickup_code : null,
    qr_url:
      includeQr && reservation.status === "confirmed"
        ? await ticketUrl(config, reservation.qr_nonce)
        : null,
    qr_expires_at: reservation.status === "cancelled" ? null : qrExpiresAt,
  };
}

export async function runReservation(
  config: ApiConfig,
  transport: Transport,
  customer: { id: string; token: string },
  request: ReservationRequest,
  signal: AbortSignal,
) {
  const rpc = {
    create: "create_reservation_v1",
    redeem: "redeem_my_loyalty_v1",
    list: "get_my_reservations_v1",
    cancel: "cancel_reservation_v1",
  }[request.action];
  const body =
    request.action === "create"
      ? { p_bag_id: request.bagId, p_quantity: request.quantity, p_idempotency_key: request.key }
      : request.action === "redeem"
        ? { p_reward_id: request.rewardId, p_bag_id: request.bagId, p_key: request.key }
        : { p_reservation_id: request.id ?? null };

  return upstream(
    transport,
    `${config.supabaseUrl}/rest/v1/rpc/${rpc}`,
    {
      method: "POST",
      signal,
      headers: {
        apikey: config.publicKey,
        Authorization: `Bearer ${customer.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    },
    "RESERVATION_UNAVAILABLE",
    async (response, upstreamSignal) => {
      const data = await readJson(response, 128 * 1024, upstreamSignal);
      if (!response.ok) throw normalizeRpcError(data);
      if (request.action === "create" || request.action === "redeem") {
        const result = createResult.parse(data);
        const reservation = await customerReservation(
          result.reservation,
          customer.id,
          true,
          config,
        );
                if (reservation.bag_id !== request.bagId || reservation.quantity !== request.quantity ||
            (request.action === "redeem" && !reservation.reward_pricing)) {
          throw new ApiError(502, "RESERVATION_UNAVAILABLE");
        }
        return {
          status: result.replayed ? 200 : 201,
          body: { ok: true, reservation, replayed: result.replayed },
        };
      }
      if (request.action === "cancel") {
        const reservation = await customerReservation(row.parse(data), customer.id, false, config);
        if (reservation.id !== request.id || reservation.status !== "cancelled") {
          throw new ApiError(502, "RESERVATION_UNAVAILABLE");
        }
        return { status: 200, body: { ok: true, reservation } };
      }
      const rows = listResult.parse(data);
      if (request.id) {
        if (!rows.length) throw new ApiError(404, "RESERVATION_NOT_FOUND");
        const [item] = rows;
        if (!item || rows.length !== 1 || item.id !== request.id) {
          throw new ApiError(502, "RESERVATION_UNAVAILABLE");
        }
        const reservation = await customerReservation(item, customer.id, true, config);
        return { status: 200, body: { ok: true, reservation } };
      }
      const reservations = await Promise.all(
        rows.map((item) => customerReservation(item, customer.id, false, config)),
      );
      return { status: 200, body: { ok: true, reservations } };
    },
  );
}
