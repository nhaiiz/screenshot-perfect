import { z } from "zod";
import type { Listing } from "./catalog";
import { clearFailedImagesCache } from "./bag-image-resolver";
import {
  browseBagSchema,
  buildCheckoutBagRecord,
  catalogItem,
  storeSchema,
  type CheckoutBag,
  type PublicCatalogSnapshot,
  type PublicPartnerStore,
} from "./checkout";

const uuidSchema = z.string().uuid();

const PREFETCH_COOLDOWN_MS = 3000;
const LISTINGS_CACHE_TTL_MS = 120_000;
const MAX_CONCURRENT_PREFETCHES = 2;

interface CachedListingsEntry {
  items: Listing[];
  updatedAt: number;
}

interface CachedStoresEntry {
  items: PublicPartnerStore[];
  updatedAt: number;
}

const cachedListingsByKey = new Map<string, CachedListingsEntry>();
let cachedPublicStores: CachedStoresEntry | null = null;
const inflightListingsByKey = new Map<string, Promise<Listing[]>>();
const inflightCatalogByKey = new Map<string, Promise<PublicCatalogSnapshot>>();

const previewBagsById = new Map<string, { bag: CheckoutBag; updatedAt: number }>();
const lastPrefetchStartedAtById = new Map<string, number>();
const inflightDetailsById = new Map<string, Promise<CheckoutBag | null>>();
const decodedImageUrls = new Set<string>();
let activePrefetchCount = 0;

function normalizeStoreCacheKey(storeId?: string): string {
  const normalized = storeId?.trim().toLowerCase();
  if (!normalized) return "all";
  return uuidSchema.safeParse(normalized).success ? `store:${normalized}` : `invalid:${normalized}`;
}

function isBrowserEnv(): boolean {
  return typeof window !== "undefined";
}

function withAbortSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(new DOMException("Aborted", "AbortError"));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (val) => {
        signal.removeEventListener("abort", onAbort);
        resolve(val);
      },
      (err) => {
        signal.removeEventListener("abort", onAbort);
        reject(err);
      }
    );
  });
}

/**
 * Checks Data Saver / ultra-slow cellular hints so background prefetches never starve user bandwidth.
 */
export function isNetworkConstrainedForPrefetch(): boolean {
  if (typeof navigator === "undefined") return true;
  const conn = (
    navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    }
  ).connection;
  if (!conn) return false;
  if (conn.saveData) return true;
  return conn.effectiveType === "slow-2g" || conn.effectiveType === "2g";
}

/**
 * Converts a catalog Listing into a display-only CheckoutBag preview for immediate shell rendering.
 * Preview bags are NEVER treated as reservation authorization on ProductDetail.
 */
export function listingToPreviewBag(listing: Listing): CheckoutBag {
  return {
    id: listing.id,
    storeId: listing.storeId,
    storeName: listing.store,
    storeAddress: listing.district,
    title: listing.title,
    description: listing.description,
    category: listing.category,
    originalPrice: listing.originalPrice,
    rescuePrice: listing.price,
    stock: listing.stock,
    activeDate: listing.schedule?.serviceDate ?? "",
    availability: listing.schedule?.availability ?? "not_scheduled",
    opensAt: listing.schedule?.reservationOpensAt ?? null,
    closesAt: listing.schedule?.reservationClosesAt ?? null,
    pickupStartsAt: listing.schedule?.pickupStartsAt ?? null,
    pickupEndsAt: listing.schedule?.pickupEndsAt ?? null,
    pickupWindow: listing.pickup,
    imageUrl: listing.image,
  };
}

export function seedPublicBagPreview(listing: Listing): CheckoutBag {
  const preview = listingToPreviewBag(listing);
  if (isBrowserEnv()) {
    previewBagsById.set(listing.id.toLowerCase(), { bag: preview, updatedAt: Date.now() });
  }
  return preview;
}

export function getPublicBagPreview(bagId: string): CheckoutBag | null {
  if (!isBrowserEnv()) return null;
  const key = bagId.trim().toLowerCase();
  return previewBagsById.get(key)?.bag ?? null;
}

export function evictPublicBagFromCache(bagId: string): void {
  const normalizedId = bagId.trim().toLowerCase();
  if (!normalizedId) return;
  previewBagsById.delete(normalizedId);
  lastPrefetchStartedAtById.delete(normalizedId);
  for (const [key, entry] of cachedListingsByKey.entries()) {
    const next = entry.items.filter((item) => item.id.toLowerCase() !== normalizedId);
    if (next.length !== entry.items.length) {
      cachedListingsByKey.set(key, { items: next, updatedAt: entry.updatedAt });
    }
  }
}

export function evictPublicStoreFromCache(storeId: string): void {
  const normalizedStoreId = storeId.trim().toLowerCase();
  if (!normalizedStoreId) return;
  if (cachedPublicStores) {
    cachedPublicStores = {
      items: cachedPublicStores.items.filter((s) => s.id.toLowerCase() !== normalizedStoreId),
      updatedAt: cachedPublicStores.updatedAt,
    };
  }
  for (const [bagId, entry] of previewBagsById.entries()) {
    if (entry.bag.storeId.toLowerCase() === normalizedStoreId) {
      previewBagsById.delete(bagId);
      lastPrefetchStartedAtById.delete(bagId);
    }
  }
  cachedListingsByKey.delete(`store:${normalizedStoreId}`);
  for (const [key, entry] of cachedListingsByKey.entries()) {
    const next = entry.items.filter((item) => item.storeId.toLowerCase() !== normalizedStoreId);
    if (next.length !== entry.items.length) {
      cachedListingsByKey.set(key, { items: next, updatedAt: entry.updatedAt });
    }
  }
}

export function primePublicStores(stores: readonly PublicPartnerStore[]): void {
  if (!isBrowserEnv()) return;
  const copy = [...stores];
  cachedPublicStores = { items: copy, updatedAt: Date.now() };
  const activeStoreIds = new Set(copy.map((s) => s.id.toLowerCase()));
  for (const [bagId, entry] of previewBagsById.entries()) {
    if (!activeStoreIds.has(entry.bag.storeId.toLowerCase())) {
      previewBagsById.delete(bagId);
      lastPrefetchStartedAtById.delete(bagId);
    }
  }
  for (const [key, entry] of cachedListingsByKey.entries()) {
    if (key.startsWith("store:")) {
      const scopedId = key.slice("store:".length);
      if (!activeStoreIds.has(scopedId)) {
        cachedListingsByKey.delete(key);
        continue;
      }
    }
    const next = entry.items.filter((item) => activeStoreIds.has(item.storeId.toLowerCase()));
    if (next.length !== entry.items.length) {
      cachedListingsByKey.set(key, { items: next, updatedAt: entry.updatedAt });
    }
  }
}

export function getCachedPublicStores(
  maxAgeMs: number = LISTINGS_CACHE_TTL_MS,
): PublicPartnerStore[] | null {
  if (!isBrowserEnv() || !cachedPublicStores) return null;
  if (Date.now() - cachedPublicStores.updatedAt > maxAgeMs) return null;
  return [...cachedPublicStores.items];
}

export function primePublicListings(items: readonly Listing[], storeId?: string): void {
  if (!isBrowserEnv()) return;
  const cacheKey = normalizeStoreCacheKey(storeId);
  const copy = [...items];
  cachedListingsByKey.set(cacheKey, { items: copy, updatedAt: Date.now() });

  const nextIds = new Set(copy.map((item) => item.id.toLowerCase()));
  if (cacheKey === "all") {
    for (const bagId of previewBagsById.keys()) {
      if (!nextIds.has(bagId)) {
        previewBagsById.delete(bagId);
        lastPrefetchStartedAtById.delete(bagId);
      }
    }
  } else if (cacheKey.startsWith("store:")) {
    const scopedStoreId = cacheKey.slice("store:".length);
    for (const [bagId, entry] of previewBagsById.entries()) {
      if (entry.bag.storeId.toLowerCase() === scopedStoreId && !nextIds.has(bagId)) {
        previewBagsById.delete(bagId);
        lastPrefetchStartedAtById.delete(bagId);
      }
    }
  }

  for (const item of copy) {
    seedPublicBagPreview(item);
  }
}

export function getCachedPublicListings(
  maxAgeMs: number = LISTINGS_CACHE_TTL_MS,
  storeId?: string,
): Listing[] | null {
  if (!isBrowserEnv()) return null;
  const entry = cachedListingsByKey.get(normalizeStoreCacheKey(storeId));
  if (!entry) return null;
  if (Date.now() - entry.updatedAt > maxAgeMs) return null;
  return [...entry.items];
}

/**
 * Deduplicates public catalog list loading while allowing callers to abort independently
 * without cancelling a shared network request needed by concurrent mounts.
 */
export function loadPublicListingsCached(
  loader: (signal: AbortSignal) => Promise<readonly Listing[]>,
  signal: AbortSignal,
  options?: { force?: boolean | undefined; storeId?: string | undefined }
): Promise<Listing[]> {
  if (!isBrowserEnv()) {
    return loader(signal).then((items) => [...items]);
  }

  const cacheKey = normalizeStoreCacheKey(options?.storeId);
  const existing = inflightListingsByKey.get(cacheKey);
  if (!options?.force && existing) {
    return withAbortSignal(existing, signal);
  }

  const sharedController = new AbortController();
  const promise = loader(sharedController.signal)
    .then((items) => {
      const next = [...items];
      primePublicListings(next, options?.storeId);
      return next;
    })
    .finally(() => {
      if (inflightListingsByKey.get(cacheKey) === promise) {
        inflightListingsByKey.delete(cacheKey);
      }
    });

  inflightListingsByKey.set(cacheKey, promise);
  return withAbortSignal(promise, signal);
}

/**
 * Loads both ACTIVE public stores and bags together, updating store-scoped caches and evicting
 * any previously cached items from deactivated partners.
 */
export function loadPublicCatalogCached(
  loader: (signal: AbortSignal) => Promise<PublicCatalogSnapshot>,
  signal: AbortSignal,
  options?: { force?: boolean | undefined; storeId?: string | undefined },
): Promise<PublicCatalogSnapshot> {
  if (!isBrowserEnv()) {
    return loader(signal).then((snapshot) => ({
      stores: [...snapshot.stores],
      listings: [...snapshot.listings],
    }));
  }

  const cacheKey = normalizeStoreCacheKey(options?.storeId);
  const existing = inflightCatalogByKey.get(cacheKey);
  if (!options?.force && existing) {
    return withAbortSignal(existing, signal);
  }

  const sharedController = new AbortController();
  const promise = loader(sharedController.signal)
    .then((snapshot) => {
      const stores = [...snapshot.stores];
      const listings = [...snapshot.listings];
      primePublicStores(stores);
      primePublicListings(listings, options?.storeId);
      return { stores, listings };
    })
    .finally(() => {
      if (inflightCatalogByKey.get(cacheKey) === promise) {
        inflightCatalogByKey.delete(cacheKey);
      }
    });

  inflightCatalogByKey.set(cacheKey, promise);
  return withAbortSignal(promise, signal);
}

async function fetchAuthoritativeBagAndStoreParallel(
  requestedId: string,
  knownStoreId?: string
): Promise<CheckoutBag | null> {
  const validKnownStoreId =
    knownStoreId && uuidSchema.safeParse(knownStoreId).success
      ? knownStoreId.toLowerCase()
      : undefined;

  if (validKnownStoreId) {
    const [bag, storeResult] = await Promise.all([
      catalogItem("bags", requestedId, browseBagSchema),
      catalogItem("stores", validKnownStoreId, storeSchema).then(
        (store) => ({ ok: true as const, store }),
        () => ({ ok: false as const }),
      ),
    ]);
    if (!bag) {
      if (storeResult.ok && (!storeResult.store || storeResult.store.publicEligible === false)) {
        evictPublicStoreFromCache(validKnownStoreId);
      } else {
        evictPublicBagFromCache(requestedId);
      }
      return null;
    }
    if (bag.id !== requestedId) throw new Error("BAG_ID_MISMATCH");

    const store =
      storeResult.ok && storeResult.store && storeResult.store.id === bag.store_id
        ? storeResult.store
        : await catalogItem("stores", bag.store_id, storeSchema);
    if (!store || store.publicEligible === false) {
      evictPublicStoreFromCache(bag.store_id);
      evictPublicBagFromCache(requestedId);
      return null;
    }
    if (store.id !== bag.store_id) throw new Error("STORE_UNAVAILABLE");

    return buildCheckoutBagRecord(bag, store);
  }

  const bag = await catalogItem("bags", requestedId, browseBagSchema);
  if (!bag) {
    evictPublicBagFromCache(requestedId);
    return null;
  }
  if (bag.id !== requestedId) throw new Error("BAG_ID_MISMATCH");
  const store = await catalogItem("stores", bag.store_id, storeSchema);
  if (!store || store.publicEligible === false) {
    evictPublicStoreFromCache(bag.store_id);
    evictPublicBagFromCache(requestedId);
    return null;
  }
  if (store.id !== bag.store_id) throw new Error("STORE_UNAVAILABLE");
  return buildCheckoutBagRecord(bag, store);
}

/**
 * Fetches authoritative public catalog bag & store state directly from the server.
 * When `knownStoreId` is available from the catalog preview, dispatches bag + store in 1 parallel RTT.
 * Coalesces concurrent in-flight requests (`preferPrefetched !== false`) without serving stale completed
 * responses as authoritative authorization (partner ACTIVE -> INACTIVE transitions take effect immediately).
 */
export function fetchAuthoritativeBagDetail(
  bagId: string,
  options?: {
    knownStoreId?: string | undefined;
    signal?: AbortSignal | undefined;
    preferPrefetched?: boolean | undefined;
  }
): Promise<CheckoutBag | null> {
  if (!uuidSchema.safeParse(bagId).success) {
    return Promise.resolve(null);
  }

  const requestedId = bagId.toLowerCase();
  const preferPrefetched = options?.preferPrefetched !== false;
  const knownStoreId = options?.knownStoreId ?? getPublicBagPreview(requestedId)?.storeId;

  if (!isBrowserEnv()) {
    return fetchAuthoritativeBagAndStoreParallel(requestedId, knownStoreId);
  }

  if (preferPrefetched) {
    const existing = inflightDetailsById.get(requestedId);
    if (existing) {
      return withAbortSignal(existing, options?.signal);
    }
  }

  const request = fetchAuthoritativeBagAndStoreParallel(requestedId, knownStoreId)
    .then((resolved) => {
      if (resolved) {
        previewBagsById.set(requestedId, { bag: resolved, updatedAt: Date.now() });
      }
      return resolved;
    })
    .finally(() => {
      if (inflightDetailsById.get(requestedId) === request) {
        inflightDetailsById.delete(requestedId);
      }
    });

  inflightDetailsById.set(requestedId, request);
  return withAbortSignal(request, options?.signal);
}

/**
 * Speculatively prefetches detail data on pointer hover / focus / viewport entry so image decoding
 * and preview metadata are warm and concurrent navigation can join an active in-flight request.
 * Cooldown prevents duplicate background spam while never bypassing server revalidation on open.
 */
export function prefetchPublicBagDetail(bagId: string, knownStoreId?: string): void {
  if (!isBrowserEnv() || isNetworkConstrainedForPrefetch()) return;
  if (!uuidSchema.safeParse(bagId).success) return;

  const requestedId = bagId.toLowerCase();
  const lastStartedAt = lastPrefetchStartedAtById.get(requestedId);
  if (lastStartedAt !== undefined && Date.now() - lastStartedAt <= PREFETCH_COOLDOWN_MS) {
    return;
  }
  if (inflightDetailsById.has(requestedId) || activePrefetchCount >= MAX_CONCURRENT_PREFETCHES) {
    return;
  }

  lastPrefetchStartedAtById.set(requestedId, Date.now());
  activePrefetchCount += 1;
  void fetchAuthoritativeBagDetail(requestedId, {
    knownStoreId,
    preferPrefetched: false,
  })
    .catch(() => {
      // Speculative prefetch failures never surface to the user.
    })
    .finally(() => {
      activePrefetchCount = Math.max(0, activePrefetchCount - 1);
    });
}

/**
 * Preloads and decodes an image off the main frame so shared-element overlay paints instantaneously.
 */
export function preloadAndDecodeImage(src: string): void {
  if (!isBrowserEnv() || !src || isNetworkConstrainedForPrefetch() || decodedImageUrls.has(src)) {
    return;
  }
  decodedImageUrls.add(src);
  if (typeof Image === "undefined") return;
  const img = new Image();
  img.decoding = "async";
  img.src = src;
  if (typeof img.decode === "function") {
    void img.decode().catch(() => {
      decodedImageUrls.delete(src);
    });
  }
}

export function clearPublicCatalogCache(): void {
  clearFailedImagesCache();
  cachedListingsByKey.clear();
  cachedPublicStores = null;
  inflightListingsByKey.clear();
  inflightCatalogByKey.clear();
  previewBagsById.clear();
  lastPrefetchStartedAtById.clear();
  inflightDetailsById.clear();
  decodedImageUrls.clear();
  activePrefetchCount = 0;
}
