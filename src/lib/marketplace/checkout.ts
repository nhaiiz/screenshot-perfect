import { z } from "zod";
import bakery from "@/assets/bakery.jpg";
import dinner from "@/assets/dinner.jpg";
import vegetarian from "@/assets/vegetarian.jpg";
import type { Category, Listing } from "./catalog";

const stamp = z.string().datetime({ offset: true }).nullable();
const uuid = z.string().uuid();
const amount = z.number().int().nonnegative();
const bagSchema = z.object({
  id: uuid,
  store_id: uuid,
  title: z.string().min(1),
  original_price: amount,
  rescue_price: amount,
  stock: amount,
  active_date: z.string(),
  availability: z.enum(["not_scheduled", "opens_later", "open", "paused", "closed", "sold_out"]),
  reservationOpensAt: stamp,
  reservationClosesAt: stamp,
  pickupStartsAt: stamp,
  pickupEndsAt: stamp,
});
const browseBagSchema = bagSchema.extend({
  availability: bagSchema.shape.availability.default("not_scheduled"),
  reservationOpensAt: stamp.default(null),
  reservationClosesAt: stamp.default(null),
  pickupStartsAt: stamp.default(null),
  pickupEndsAt: stamp.default(null),
});
const storeSchema = z.object({ id: uuid, name: z.string().min(1), category: z.string(), address: z.string() });
type Availability = z.infer<typeof bagSchema>["availability"];

export const vietnamDateTime = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short",
});

async function catalogItem<T>(path: "bags" | "stores", id: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>, signal?: AbortSignal) {
  const response = await fetch(`/api/v2/catalog/${path}?id=${encodeURIComponent(id)}&limit=1`, {
    credentials: "same-origin", cache: "no-store", ...(signal ? { signal } : {}),
  });
  if (!response.ok) throw new Error("CATALOG_UNAVAILABLE");
  return z.object({ items: z.array(schema).max(1) }).parse(await response.json()).items[0];
}

export async function loadCheckoutBag(bagId: string, signal?: AbortSignal) {
  if (!uuid.safeParse(bagId).success) return null;
  const requestedId = bagId.toLowerCase();
  const bag = await catalogItem("bags", requestedId, browseBagSchema, signal);
  if (!bag) return null;
  if (bag.id !== requestedId) throw new Error("BAG_ID_MISMATCH");
  const store = await catalogItem("stores", bag.store_id, storeSchema, signal);
  if (!store || store.id !== bag.store_id) throw new Error("STORE_UNAVAILABLE");
  if (bag.availability !== "not_scheduled" && (!bag.pickupStartsAt || !bag.pickupEndsAt ||
    !bag.reservationOpensAt || !bag.reservationClosesAt)) throw new Error("SCHEDULE_UNAVAILABLE");
  return {
    id: bag.id, storeId: store.id, storeName: store.name, storeAddress: store.address,
    title: bag.title, category: categoryFor(store.category), originalPrice: bag.original_price,
    rescuePrice: bag.rescue_price, stock: bag.stock, activeDate: bag.active_date,
    availability: bag.availability,
    opensAt: bag.reservationOpensAt, closesAt: bag.reservationClosesAt,
    pickupWindow: bag.pickupStartsAt && bag.pickupEndsAt
      ? `${vietnamDateTime.format(new Date(bag.pickupStartsAt))} – ${vietnamDateTime.format(new Date(bag.pickupEndsAt))}`
      : "Chưa có lịch nhận",
    imageUrl: imageFor(store.category),
  };
}

export type CheckoutBag = NonNullable<Awaited<ReturnType<typeof loadCheckoutBag>>>;

export function availabilityMessage(bag: Pick<CheckoutBag, "availability" | "opensAt" | "closesAt">) {
  const format = (time: string | null) => time ? vietnamDateTime.format(new Date(time)) : "";
  const messages: Record<Availability, string> = {
    not_scheduled: "Cửa hàng chưa công bố lịch nhận.",
    opens_later: `Mở đặt lúc ${format(bag.opensAt)} (giờ Việt Nam).`,
    open: `Đang nhận đặt đến ${format(bag.closesAt)} (giờ Việt Nam).`,
    paused: "Cửa hàng đang tạm dừng nhận đặt.",
    closed: "Túi đã đóng nhận đặt.",
    sold_out: "Túi đã hết phần khả dụng.",
  };
  return messages[bag.availability];
}

function categoryFor(category: string): Category {
  if (category === "bakery") return "bakery";
  if (category === "fresh") return "vegetarian";
  return "dinner";
}

function imageFor(category: string) {
  return category === "bakery" ? bakery : category === "fresh" ? vegetarian : dinner;
}

async function catalogPages<T>(path: "bags" | "stores", schema: z.ZodType<T, z.ZodTypeDef, unknown>, signal: AbortSignal) {
  const result: T[] = [];
  const responseSchema = z.object({ items: z.array(schema).max(50) });
  for (let offset = 0; offset < 10000; offset += 50) {
    const response = await fetch(`/api/v2/catalog/${path}?limit=50&offset=${offset}`, {
      cache: "no-store", credentials: "same-origin", signal,
    });
    if (!response.ok) throw new Error("CATALOG_UNAVAILABLE");
    const { items } = responseSchema.parse(await response.json());
    result.push(...items);
    if (items.length < 50) return result;
  }
  throw new Error("CATALOG_LIMIT");
}

export async function loadMarketplaceListings(signal: AbortSignal): Promise<Listing[]> {
  const [bags, stores] = await Promise.all([
    catalogPages("bags", browseBagSchema, signal), catalogPages("stores", storeSchema, signal),
  ]);
  const byId = new Map(stores.map(store => [store.id, store]));
  return bags.flatMap(bag => {
    const store = byId.get(bag.store_id);
    if (bag.availability === "not_scheduled") return [];
    if (!store || !bag.pickupStartsAt || !bag.pickupEndsAt || !bag.reservationOpensAt || !bag.reservationClosesAt) {
      throw new Error("CATALOG_INCOMPLETE");
    }
    return [{
      id: bag.id, storeId: store.id, category: categoryFor(store.category), title: bag.title,
      store: store.name, district: store.address, price: bag.rescue_price, originalPrice: bag.original_price,
      stock: bag.stock,
      pickup: bag.pickupStartsAt && bag.pickupEndsAt
        ? `${vietnamDateTime.format(new Date(bag.pickupStartsAt))} – ${vietnamDateTime.format(new Date(bag.pickupEndsAt))}`
        : "Chưa có lịch nhận",
      image: imageFor(store.category), description: bag.title,
      schedule: { availability: bag.availability, serviceDate: bag.active_date, pickupStartsAt: bag.pickupStartsAt, pickupEndsAt: bag.pickupEndsAt },
    }];
  });
}
