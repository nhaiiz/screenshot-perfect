import { z } from "zod";
import bakery from "@/assets/bakery.jpg";
import cafe from "@/assets/cafe.jpg";
import dinner from "@/assets/dinner.jpg";
import vegetarian from "@/assets/vegetarian.jpg";
import {
  isValidCatalogImageUrl,
  resolveBagImageUrl,
  getCategoryFallbackImage,
} from "./bag-image-resolver";
import type { Category, Listing } from "./catalog";
import { resolveEffectiveAvailability, type EffectiveAvailabilityState } from "./pickup-window";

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
  image_url: z.string().nullable().optional(),
});
export const browseBagSchema = bagSchema.extend({
  availability: bagSchema.shape.availability.default("not_scheduled"),
  reservationOpensAt: stamp.default(null),
  reservationClosesAt: stamp.default(null),
  pickupStartsAt: stamp.default(null),
  pickupEndsAt: stamp.default(null),
});
export const storeSchema = z.object({
  id: uuid,
  slug: z.string().min(1).optional(),
  name: z.string().min(1),
  category: z.string(),
  address: z.string(),
  publicEligible: z.boolean().optional(),
});
export type BrowseBagRecord = z.infer<typeof browseBagSchema>;
export type StoreRecord = z.infer<typeof storeSchema>;
export type BagAvailability = z.infer<typeof bagSchema>["availability"];

export interface PublicPartnerStore {
  id: string;
  slug?: string;
  name: string;
  address: string;
  rawCategory: string;
  category: Category;
  publicEligible: boolean;
}

export interface PublicCatalogSnapshot {
  stores: PublicPartnerStore[];
  listings: Listing[];
}

export const vietnamDateTime = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  dateStyle: "short",
  timeStyle: "short",
});

export const vietnamTimeOnly = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export const vietnamDateOnly = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

export function formatVietnamTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "";
  return vietnamTimeOnly.format(parsed);
}

export function formatVietnamTimeRange(startsAt: string | null | undefined, endsAt: string | null | undefined): string {
  const start = formatVietnamTime(startsAt);
  const end = formatVietnamTime(endsAt);
  if (start && end) return `${start} – ${end}`;
  return "";
}

export function formatVietnamDate(dateOrIso: string | null | undefined): string {
  if (!dateOrIso) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateOrIso)) {
    const [y, m, d] = dateOrIso.split("-");
    return `${d}/${m}/${y}`;
  }
  const parsed = new Date(dateOrIso);
  if (Number.isNaN(parsed.getTime())) return dateOrIso;
  return vietnamDateOnly.format(parsed);
}

export function editorialDescriptionForCategory(category: Category): string {
  switch (category) {
    case "bakery":
      return "Các loại bánh nướng trong ngày từ tiệm đối tác, gói sẵn cho khung giờ nhận chiều tối.";
    case "vegetarian":
      return "Phần ăn chay thanh đạm chuẩn bị tươi trong ngày từ gian bếp đối tác.";
    case "cafe":
      return "Thức uống và bánh dùng kèm chuẩn bị trong ngày tại quầy đối tác.";
    case "dinner":
    default:
      return "Phần ăn trong ngày từ bếp đối tác, chuẩn bị gọn gàng trước giờ đóng quầy.";
  }
}

export async function catalogItem<T>(path: "bags" | "stores", id: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>, signal?: AbortSignal) {
  const response = await fetch(`/api/v2/catalog/${path}?id=${encodeURIComponent(id)}&limit=1`, {
    credentials: "same-origin",
    cache: "no-store",
    ...(signal ? { signal } : {}),
  });
  if (!response.ok) throw new Error("CATALOG_UNAVAILABLE");
  return z.object({ items: z.array(schema).max(1) }).parse(await response.json()).items[0];
}

export function buildCheckoutBagRecord(bag: BrowseBagRecord, store: StoreRecord) {
  if (
    bag.availability !== "not_scheduled" &&
    (!bag.pickupStartsAt || !bag.pickupEndsAt || !bag.reservationOpensAt || !bag.reservationClosesAt)
  ) {
    throw new Error("SCHEDULE_UNAVAILABLE");
  }
  const resolvedCategory = categoryFor(store.category, bag.title, store.name);
  return {
    id: bag.id,
    storeId: store.id,
    storeName: store.name,
    storeAddress: store.address,
    title: bag.title,
    description: editorialDescriptionForCategory(resolvedCategory),
    category: resolvedCategory,
    originalPrice: bag.original_price,
    rescuePrice: bag.rescue_price,
    stock: bag.stock,
    activeDate: bag.active_date,
    availability: bag.availability,
    opensAt: bag.reservationOpensAt,
    closesAt: bag.reservationClosesAt,
    pickupStartsAt: bag.pickupStartsAt,
    pickupEndsAt: bag.pickupEndsAt,
    pickupWindow:
      bag.pickupStartsAt && bag.pickupEndsAt
        ? `${vietnamDateTime.format(new Date(bag.pickupStartsAt))} – ${vietnamDateTime.format(new Date(bag.pickupEndsAt))}`
        : "Chưa có lịch nhận",
    imageUrl: resolveBagImageUrl(bag.image_url, resolvedCategory, bag.id),
  };
}

export async function loadCheckoutBag(bagId: string, signal?: AbortSignal) {
  if (!uuid.safeParse(bagId).success) return null;
  const requestedId = bagId.toLowerCase();
  const bag = await catalogItem("bags", requestedId, browseBagSchema, signal);
  if (!bag) return null;
  if (bag.id !== requestedId) throw new Error("BAG_ID_MISMATCH");
  const store = await catalogItem("stores", bag.store_id, storeSchema, signal);
  if (!store || store.id !== bag.store_id) throw new Error("STORE_UNAVAILABLE");
  if (store.publicEligible === false) return null;
  return buildCheckoutBagRecord(bag, store);
}

export type CheckoutBag = NonNullable<Awaited<ReturnType<typeof loadCheckoutBag>>>;

function toEpochMs(iso: string | null | undefined): number | undefined {
  if (!iso) return undefined;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function resolveBagEffectiveAvailability(
  bag: Pick<CheckoutBag, "availability" | "opensAt" | "closesAt"> &
    Partial<Pick<CheckoutBag, "stock" | "pickupStartsAt" | "pickupEndsAt">>,
  nowMs: number = Date.now(),
): EffectiveAvailabilityState {
  return resolveEffectiveAvailability({
    availability: bag.availability,
    stock: bag.stock ?? 1,
    nowMs,
    reservationOpensTimestamp: toEpochMs(bag.opensAt),
    reservationClosesTimestamp: toEpochMs(bag.closesAt),
    openingTimestamp: toEpochMs(bag.pickupStartsAt),
    closingTimestamp: toEpochMs(bag.pickupEndsAt),
  });
}

export function isBagReservable(
  bag: Pick<CheckoutBag, "availability" | "opensAt" | "closesAt" | "stock" | "pickupStartsAt" | "pickupEndsAt">,
  nowMs: number = Date.now(),
): boolean {
  return resolveBagEffectiveAvailability(bag, nowMs) === "open" && bag.stock > 0;
}

export function isListingVisibleInShoppingDiscovery(
  listing: Listing,
  nowMs: number = Date.now(),
): boolean {
  if (listing.stock <= 0) return false;
  const schedule = listing.schedule;
  const availability = schedule?.availability;
  if (!schedule || !availability) return false;

  const opensAt = toEpochMs(schedule.reservationOpensAt);
  const closesAt = toEpochMs(schedule.reservationClosesAt);
  const pickupStartsAt = toEpochMs(schedule.pickupStartsAt);
  const pickupEndsAt = toEpochMs(schedule.pickupEndsAt);
  if (
    opensAt === undefined ||
    closesAt === undefined ||
    pickupStartsAt === undefined ||
    pickupEndsAt === undefined ||
    closesAt <= opensAt ||
    pickupEndsAt <= pickupStartsAt
  ) {
    return false;
  }

  const effectiveAvailability = resolveEffectiveAvailability({
    availability,
    stock: listing.stock,
    nowMs,
    reservationOpensTimestamp: opensAt,
    reservationClosesTimestamp: closesAt,
    openingTimestamp: pickupStartsAt,
    closingTimestamp: pickupEndsAt,
  });

  return effectiveAvailability === "open" || effectiveAvailability === "opens_later";
}

export function findNextConfirmedOpening(
  listings: readonly Listing[],
  nowMs: number = Date.now(),
): { openAtIso: string; listing: Listing } | null {
  let best: { openAtIso: string; openMs: number; listing: Listing } | null = null;
  for (const listing of listings) {
    if (listing.stock <= 0) continue;
    const openAtIso = listing.schedule?.reservationOpensAt;
    const availability = listing.schedule?.availability;
    if (!openAtIso || !availability) continue;
    const effective = resolveEffectiveAvailability({
      availability,
      stock: listing.stock,
      nowMs,
      reservationOpensTimestamp: toEpochMs(openAtIso),
      reservationClosesTimestamp: toEpochMs(listing.schedule?.reservationClosesAt),
      openingTimestamp: toEpochMs(listing.schedule?.pickupStartsAt),
      closingTimestamp: toEpochMs(listing.schedule?.pickupEndsAt),
    });
    if (effective !== "opens_later") continue;
    const openMs = toEpochMs(openAtIso);
    if (openMs === undefined || openMs <= nowMs) continue;
    if (!best || openMs < best.openMs) {
      best = { openAtIso, openMs, listing };
    }
  }
  return best ? { openAtIso: best.openAtIso, listing: best.listing } : null;
}

export function availabilityMessage(
  bag: Pick<CheckoutBag, "availability" | "opensAt" | "closesAt"> &
    Partial<Pick<CheckoutBag, "stock" | "pickupStartsAt" | "pickupEndsAt">>,
  nowMs: number = Date.now(),
) {
  const effectiveAvailability = resolveBagEffectiveAvailability(bag, nowMs);
  const format = (time: string | null) => (time ? vietnamDateTime.format(new Date(time)) : "");
  const messages: Record<BagAvailability, string> = {
    not_scheduled: "Cửa hàng chưa công bố lịch nhận.",
    opens_later: bag.opensAt ? `Mở giữ lúc ${format(bag.opensAt)} (giờ Việt Nam).` : "Chưa đến giờ giữ túi.",
    open: bag.closesAt ? `Đang nhận đặt đến ${format(bag.closesAt)} (giờ Việt Nam).` : "Đang mở giữ túi.",
    paused: "Tạm ngưng nhận đặt.",
    closed: "Đã kết thúc nhận đặt.",
    sold_out: "Đã hết túi.",
  };
  return messages[effectiveAvailability];
}

export function detailActionLabel(
  bag: Pick<CheckoutBag, "availability" | "opensAt" | "stock"> &
    Partial<Pick<CheckoutBag, "closesAt" | "pickupStartsAt" | "pickupEndsAt">>,
  nowMs: number = Date.now(),
): string {
  const effectiveAvailability = resolveEffectiveAvailability({
    availability: bag.availability,
    stock: bag.stock,
    nowMs,
    reservationOpensTimestamp: toEpochMs(bag.opensAt),
    reservationClosesTimestamp: toEpochMs(bag.closesAt),
    openingTimestamp: toEpochMs(bag.pickupStartsAt),
    closingTimestamp: toEpochMs(bag.pickupEndsAt),
  });
  if (effectiveAvailability === "open" && bag.stock > 0) return "Giữ túi ngay";
  if (effectiveAvailability === "sold_out" || (effectiveAvailability === "open" && bag.stock <= 0)) {
    return "Đã hết túi";
  }
  if (effectiveAvailability === "opens_later") {
    const time = formatVietnamTime(bag.opensAt);
    return time ? `Chưa đến giờ giữ túi · Mở lúc ${time}` : "Chưa đến giờ giữ túi";
  }
  if (effectiveAvailability === "paused") return "Tạm ngưng nhận đặt";
  if (effectiveAvailability === "closed") return "Đã kết thúc nhận đặt";
  return "Chưa công bố lịch nhận";
}

export interface CardAvailabilityStatus {
  readonly label: string;
  readonly tone: "available" | "low" | "upcoming" | "unavailable";
  readonly isReservable: boolean;
}

export function evaluateListingStatus(
  listing: Listing,
  nowMs: number = Date.now(),
): CardAvailabilityStatus {
  const availability = listing.schedule?.availability;
  if (!availability) {
    if (listing.stock <= 0) return { label: "Đã hết túi", tone: "unavailable", isReservable: false };
    if (listing.stock <= 2) return { label: `Chỉ còn ${listing.stock} túi`, tone: "low", isReservable: true };
    return { label: `Còn ${listing.stock} túi`, tone: "available", isReservable: true };
  }

  const effectiveAvailability = resolveEffectiveAvailability({
    availability,
    stock: listing.stock,
    nowMs,
    reservationOpensTimestamp: toEpochMs(listing.schedule?.reservationOpensAt),
    reservationClosesTimestamp: toEpochMs(listing.schedule?.reservationClosesAt),
    openingTimestamp: toEpochMs(listing.schedule?.pickupStartsAt),
    closingTimestamp: toEpochMs(listing.schedule?.pickupEndsAt),
  });

  switch (effectiveAvailability) {
    case "open":
      if (listing.stock <= 0) return { label: "Đã hết túi", tone: "unavailable", isReservable: false };
      if (listing.stock <= 2) return { label: `Chỉ còn ${listing.stock} túi`, tone: "low", isReservable: true };
      return { label: `Còn ${listing.stock} túi`, tone: "available", isReservable: true };
    case "opens_later": {
      const openTime = formatVietnamTime(listing.schedule?.reservationOpensAt);
      return {
        label: openTime ? `Mở giữ lúc ${openTime}` : "Chưa đến giờ giữ",
        tone: "upcoming",
        isReservable: false,
      };
    }
    case "paused":
      return { label: "Tạm ngưng giữ túi", tone: "unavailable", isReservable: false };
    case "closed":
      return { label: "Đã kết thúc nhận đặt", tone: "unavailable", isReservable: false };
    case "sold_out":
      return { label: "Đã hết túi", tone: "unavailable", isReservable: false };
    default:
      return { label: "Chưa mở lịch nhận", tone: "unavailable", isReservable: false };
  }
}

function categoryFor(category: string, bagTitle = "", storeName = ""): Category {
  if (category === "cafe") return "cafe";
  if (/cà\s*phê|ca\s*phe|coffee|cold\s*brew/i.test(`${bagTitle} ${storeName}`)) return "cafe";
  if (category === "bakery") return "bakery";
  if (category === "fresh") return "vegetarian";
  return "dinner";
}

function imageFor(category: Category) {
  if (category === "bakery") return bakery;
  if (category === "vegetarian") return vegetarian;
  if (category === "cafe") return cafe;
  return dinner;
}

async function catalogPages<T>(
  path: "bags" | "stores",
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  signal: AbortSignal,
  extraParams?: Record<string, string>,
) {
  const result: T[] = [];
  const responseSchema = z.object({ items: z.array(schema).max(50) });
  for (let offset = 0; offset < 10000; offset += 50) {
    const search = new URLSearchParams({
      limit: "50",
      offset: String(offset),
      ...(extraParams ?? {}),
    });
    const response = await fetch(`/api/v2/catalog/${path}?${search.toString()}`, {
      cache: "no-store",
      credentials: "same-origin",
      signal,
    });
    if (!response.ok) throw new Error("CATALOG_UNAVAILABLE");
    const { items } = responseSchema.parse(await response.json());
    result.push(...items);
    if (items.length < 50) return result;
  }
  throw new Error("CATALOG_LIMIT");
}

export async function loadPublicCatalogSnapshot(
  signal: AbortSignal,
  options?: { storeId?: string | undefined },
): Promise<PublicCatalogSnapshot> {
  const rawStoreId = options?.storeId?.trim();
  const hasFilter = Boolean(rawStoreId);
  const validStoreId = rawStoreId && uuid.safeParse(rawStoreId).success ? rawStoreId.toLowerCase() : null;

  const [stores, bags] = await Promise.all([
    catalogPages("stores", storeSchema, signal),
    hasFilter && !validStoreId
      ? Promise.resolve<BrowseBagRecord[]>([])
      : catalogPages(
          "bags",
          browseBagSchema,
          signal,
          validStoreId ? { store_id: validStoreId } : undefined,
        ),
  ]);

  const eligibleStores = stores.filter((store) => store.publicEligible !== false);
  const byId = new Map(eligibleStores.map((store) => [store.id, store]));

  const mappedStores: PublicPartnerStore[] = eligibleStores.map((store) => ({
    id: store.id,
    ...(store.slug ? { slug: store.slug } : {}),
    name: store.name,
    address: store.address,
    rawCategory: store.category,
    category: categoryFor(store.category, "", store.name),
    publicEligible: store.publicEligible ?? true,
  }));

  const listings: Listing[] = bags.flatMap((bag) => {
    const store = byId.get(bag.store_id);
    if (!store) return [];
    if (bag.availability === "not_scheduled") return [];
    if (!bag.pickupStartsAt || !bag.pickupEndsAt || !bag.reservationOpensAt || !bag.reservationClosesAt) {
      throw new Error("CATALOG_INCOMPLETE");
    }
    const resolvedCategory = categoryFor(store.category, bag.title, store.name);
    return [
      {
        id: bag.id,
        storeId: store.id,
        category: resolvedCategory,
        title: bag.title,
        store: store.name,
        district: store.address,
        price: bag.rescue_price,
        originalPrice: bag.original_price,
        stock: bag.stock,
        pickup:
          bag.pickupStartsAt && bag.pickupEndsAt
            ? `${vietnamDateTime.format(new Date(bag.pickupStartsAt))} – ${vietnamDateTime.format(new Date(bag.pickupEndsAt))}`
            : "Chưa có lịch nhận",
        image: resolveBagImageUrl(bag.image_url, resolvedCategory, bag.id),
        description: editorialDescriptionForCategory(resolvedCategory),
        schedule: {
          availability: bag.availability,
          serviceDate: bag.active_date,
          pickupStartsAt: bag.pickupStartsAt,
          pickupEndsAt: bag.pickupEndsAt,
          reservationOpensAt: bag.reservationOpensAt,
          reservationClosesAt: bag.reservationClosesAt,
        },
      },
    ];
  });

  return {
    stores: mappedStores,
    listings,
  };
}

export async function loadMarketplaceListings(
  signal: AbortSignal,
  options?: { storeId?: string | undefined },
): Promise<Listing[]> {
  const snapshot = await loadPublicCatalogSnapshot(signal, options);
  return snapshot.listings;
}
