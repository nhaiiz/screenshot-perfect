import { z } from "zod";
import type { ApiConfig } from "./config";
import { ApiError } from "./errors";
import { readJson, upstream, type Transport } from "./transport";

const id = z.string().uuid();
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
    state: z.enum(["available", "held"]),
    maxListedPriceVnd: z.literal(39_000),
  }).nullable(),
  updatedAt: z.string().datetime({ offset: true }).nullable(),
}).strict().refine((card) => {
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
