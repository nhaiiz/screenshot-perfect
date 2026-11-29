import { z } from "zod";
import { bagImageReference, catalogImagePaths } from "./bag-image";
import type { ApiConfig } from "./config";
import { ApiError } from "./errors";
import { readJson, upstream, type Transport } from "./transport";

const time = z.string().datetime({ offset: true });
const text = z.string().max(4000);
const amount = z.number().int().nonnegative().max(2_147_483_647);
// These lists mirror the approved PR01 projections. Unknown upstream fields are stripped.
const store = z.object({
  id: z.string().uuid(),
  slug: text,
  name: text,
  category: text,
  distance_km: z.number().nonnegative(),
  address: text,
  emoji: text,
  allergens: text,
  trust_badge: text,
  rating: z.number().min(0).max(5),
  review_count: amount,
  created_at: time.nullable(),
});
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    if (value.startsWith("0000-")) return false;
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
  });
const bag = z.object({
  id: z.string().uuid(),
  store_id: z.string().uuid(),
  title: text,
  original_price: amount,
  min_value: amount,
  rescue_price: amount,
  stock: amount,
  pickup_window: text,
  opens_at: time,
  closes_at: time,
  active_date: date,
  created_at: time.nullable(),
});
const reservationBag = bag.extend({
  availability: z.enum(["not_scheduled", "opens_later", "open", "paused", "closed", "sold_out"]),
  reservationOpensAt: time.nullable(),
  reservationClosesAt: time.nullable(),
  pickupStartsAt: time.nullable(),
  pickupEndsAt: time.nullable(),
});
export const STORE_COLUMNS = Object.keys(store.shape).join(",");
export const BAG_COLUMNS = Object.keys(bag.shape).join(",");

const pagination = {
  limit: z
    .string()
    .regex(/^[1-9]\d?$/)
    .transform(Number)
    .refine((n) => n <= 50)
    .default("20"),
  offset: z
    .string()
    .regex(/^(0|[1-9]\d{0,3})$/)
    .transform(Number)
    .default("0"),
};
const storeQuery = z
  .object({
    ...pagination,
    id: z.string().uuid().optional(),
    category: z.enum(["bakery", "rice", "fresh"]).optional(),
    slug: z
      .string()
      .max(100)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .optional(),
  })
  .strict();
const bagQuery = z
  .object({ ...pagination, id: z.string().uuid().optional(), store_id: z.string().uuid().optional(), active_date: date.optional() })
  .strict();

export async function getCatalog(
  kind: "stores" | "bags",
  search: URLSearchParams,
  config: ApiConfig,
  transport: Transport,
  signal: AbortSignal,
  reservationAvailability = false,
  bagImagesEnabled = false,
) {
  const input: Record<string, string> = {};
  for (const [key, value] of search) {
    if (Object.hasOwn(input, key)) throw new ApiError(400, "BAD_REQUEST");
    Object.defineProperty(input, key, { value, enumerable: true });
  }
  const parsed = (kind === "stores" ? storeQuery : bagQuery).safeParse(input);
  if (!parsed.success) throw new ApiError(400, "BAD_REQUEST");
  const bagSchema = reservationAvailability ? reservationBag : bag;
  const params = new URLSearchParams({
    select: kind === "stores" ? STORE_COLUMNS : Object.keys(bagSchema.shape).join(","),
    order: "created_at.asc,id.asc",
    limit: String(parsed.data.limit),
    offset: String(parsed.data.offset),
  });
  for (const [name, value] of Object.entries(parsed.data)) {
    if (name !== "limit" && name !== "offset" && value !== undefined)
      params.set(name, `eq.${value}`);
  }
  const bagView = reservationAvailability ? "catalog_reservation_bags_v1" : "catalog_rescue_bags";
  const view = kind === "stores" ? "catalog_stores" : bagView;
  const result = await upstream(
    transport,
    `${config.supabaseUrl}/rest/v1/${view}?${params}`,
    {
      method: "GET",
      headers: { apikey: config.publicKey, Accept: "application/json", "Accept-Profile": "public" },
      signal,
    },
    "CATALOG_UNAVAILABLE",
    async (response, upstreamSignal) => {
      if (!response.ok) throw new ApiError(502, "CATALOG_UNAVAILABLE");
      const data = await readJson(response, 1_048_576, upstreamSignal);
      const items =
        kind === "stores"
          ? z.array(store).max(parsed.data.limit).parse(data)
          : z.array(bagSchema).max(parsed.data.limit).parse(data);
      return {
        items: kind === "stores" ? items.map((item) => ({ ...item, publicEligible: true })) : items,
        pagination: {
          limit: parsed.data.limit,
          offset: parsed.data.offset,
          returned: items.length,
        },
      };
    },
  );
  if (!bagImagesEnabled || kind !== "bags") return result;
  const paths = await catalogImagePaths(config, transport, result.items.map(({ id }) => id), signal)
    .catch(() => new Map<string, string>());
  return {
    ...result,
    items: result.items.map((item) => ({ ...item, image_url: bagImageReference(item.id, paths.get(item.id)).image_url })),
  };
}
