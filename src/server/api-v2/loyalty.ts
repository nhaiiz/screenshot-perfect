import { z } from "zod";
import type { ApiConfig } from "./config";
import { ApiError } from "./errors";
import { readJson, upstream, type Transport } from "./transport";

const id = z.string().uuid();
const count = z.number().int().min(0).max(3);
const loyaltyRecord = z.object({
  customerId: id,
  campaignId: id.nullable(),
  cardId: id.nullable(),
  cycle: z.number().int().positive().nullable(),
  stamps: z.number().int().min(0).max(3),
  stampsRequired: z.literal(3),
  state: z.enum(["inactive", "earning", "complete"]),
  reward: z.object({
    id,
    state: z.enum(["available", "held", "review_required"]),
    maxListedPriceVnd: z.literal(39_000),
  }).nullable(),
  confirmedStamps: count.optional(),
  pendingStamps: count.optional(),
  displayedStamps: count.optional(),
  cardRevision: z.number().int().nonnegative().nullable().optional(),
  pendingSources: z.array(z.object({ sourceId: id, slots: z.number().int().min(1).max(3) })).max(3).optional(),
  lastProvisionalRevocationAt: z.string().datetime({ offset: true }).nullable().optional(),
  earningOpen: z.boolean().optional(),
  confirmationPending: z.boolean().optional(),
  updatedAt: z.string().datetime({ offset: true }).nullable(),
}).strict().refine((card) => {
  const pending = card.pendingStamps ?? 0;
  if ((card.confirmedStamps ?? card.stamps) !== card.stamps ||
      (card.displayedStamps ?? card.stamps) !== card.stamps + pending ||
      (card.pendingSources ?? []).reduce((sum, item) => sum + item.slots, 0) !== pending ||
      card.stamps + pending > 3 || (pending > 0 && card.cardId === null) ||
      (card.confirmationPending ?? false) !== (pending > 0 && card.stamps + pending === 3)) return false;
  if (card.state === "inactive") {
    return card.campaignId === null && card.cardId === null && card.cycle === null &&
      card.updatedAt === null && card.stamps === 0 && card.reward === null;
  }
  if (card.campaignId === null || card.cycle === null ||
      (card.cardId === null) !== (card.updatedAt === null)) return false;
  if (card.state === "complete") return card.stamps === 3 && card.cardId === card.reward?.id;
  return card.stamps < 3 && card.reward === null && (card.stamps === 0 || card.cardId !== null);
});

export async function ownLoyalty(
  config: ApiConfig,
  transport: Transport,
  customer: { id: string; token: string },
  signal: AbortSignal,
) {
  return upstream(
    transport,
    `${config.supabaseUrl}/rest/v1/rpc/get_my_loyalty_v1`,
    {
      method: "POST",
      headers: {
        apikey: config.publicKey,
        Authorization: "Bearer " + customer.token,
        "Content-Type": "application/json",
      },
      body: "{}",
      signal,
    },
    "LOYALTY_UNAVAILABLE",
    async (response, upstreamSignal) => {
      if ([401, 403].includes(response.status)) throw new ApiError(403, "FORBIDDEN");
      if (response.status !== 200) throw new ApiError(502, "LOYALTY_UNAVAILABLE");
      const parsed = loyaltyRecord.safeParse(await readJson(response, 2_048, upstreamSignal));
      if (!parsed.success || parsed.data.customerId !== customer.id) {
        throw new ApiError(502, "LOYALTY_UNAVAILABLE");
      }
      const { customerId: _customerId, ...card } = parsed.data;
      return card;
    },
  );
}

const eligibleBag = z.object({
  bagId: id, storeId: id, title: z.string(), storeName: z.string(),
  listedPriceVnd: z.number().int().min(1).max(39_000),
  stock: z.number().int().positive(),
  reservationClosesAt: z.string().datetime({ offset: true }),
  pickupDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
}).strict();

export const rewardRedemption = z.object({ rewardId: id, bagId: id }).strict();

export async function ownEligibleBags(
  config: ApiConfig,
  transport: Transport,
  token: string,
  after: string | null,
  signal: AbortSignal,
) {
  return upstream(
    transport,
    `${config.supabaseUrl}/rest/v1/rpc/get_my_loyalty_eligible_bags_v1`,
    {
      method: "POST",
      headers: {
        apikey: config.publicKey,
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ p_after: after }),
      signal,
    },
    "LOYALTY_UNAVAILABLE",
    async (response, upstreamSignal) => {
      if ([401, 403].includes(response.status)) throw new ApiError(403, "FORBIDDEN");
      if (!response.ok) throw new ApiError(502, "LOYALTY_UNAVAILABLE");
      const items = z.array(eligibleBag).max(50).parse(await readJson(response, 64 * 1024, upstreamSignal));
      return { items, nextCursor: items.length === 50 ? items.at(-1)?.bagId ?? null : null };
    },
  );
}
