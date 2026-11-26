import { z } from "zod";
import type { Listing } from "./catalog";
import {
  browseBagSchema,
  buildCheckoutBagRecord,
  catalogItem,
  storeSchema,
  type CheckoutBag,
} from "./checkout";

const uuidSchema = z.string().uuid();

const PREFETCH_AUTHORITATIVE_TTL_MS = 3000;
const LISTINGS_CACHE_TTL_MS = 120_000;
const MAX_CONCURRENT_PREFETCHES = 2;

interface CachedListingsEntry {
  items: Listing[];
  updatedAt: number;
}

interface CachedDetailEntry {
  bag: CheckoutBag | null;
  updatedAt: number;
}

let cachedListings: CachedListingsEntry | null = null;
let inflightListingsPromise: Promise<Listing[]> | null = null;

const previewBagsById = new Map<string, { bag: CheckoutBag; updatedAt: number }>();
const recentPrefetchedDetails = new Map<string, CachedDetailEntry>();
const inflightDetailsById = new Map<string, Promise<CheckoutBag | null>>();
const decodedImageUrls = new Set<string>();
let activePrefetchCount = 0;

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

export function primePublicListings(items: readonly Listing[]): void {
  if (!isBrowserEnv()) return;
  const copy = [...items];
  cachedListings = { items: copy, updatedAt: Date.now() };
  for (const item of copy) {
    seedPublicBagPreview(item);
  }
}

export function getCachedPublicListings(maxAgeMs: number = LISTINGS_CACHE_TTL_MS): Listing[] | null {
  if (!isBrowserEnv() || !cachedListings) return null;
  if (Date.now() - cachedListings.updatedAt > maxAgeMs) return null;
  return [...cachedListings.items];
}

/**
 * Deduplicates public catalog list loading while allowing callers to abort independently
 * without cancelling a shared network request needed by concurrent mounts.
 */
export function loadPublicListingsCached(
  loader: (signal: AbortSignal) => Promise<readonly Listing[]>,
  signal: AbortSignal,
  options?: { force?: boolean }
): Promise<Listing[]> {
  if (!isBrowserEnv()) {
    return loader(signal).then((items) => [...items]);
  }

  if (!options?.force && inflightListingsPromise) {
    return withAbortSignal(inflightListingsPromise, signal);
  }

  const sharedController = new AbortController();
  const promise = loader(sharedController.signal)
    .then((items) => {
      const next = [...items];
      primePublicListings(next);
      return next;
    })
    .finally(() => {
      if (inflightListingsPromise === promise) {
        inflightListingsPromise = null;
      }
    });

  inflightListingsPromise = promise;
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
    const [bag, prefetchedStore] = await Promise.all([
      catalogItem("bags", requestedId, browseBagSchema),
      catalogItem("stores", validKnownStoreId, storeSchema).catch(() => undefined),
    ]);
    if (!bag) return null;
    if (bag.id !== requestedId) throw new Error("BAG_ID_MISMATCH");

    const store =
      prefetchedStore && prefetchedStore.id === bag.store_id
        ? prefetchedStore
        : await catalogItem("stores", bag.store_id, storeSchema);
    if (!store || store.id !== bag.store_id) throw new Error("STORE_UNAVAILABLE");

    return buildCheckoutBagRecord(bag, store);
  }

  const bag = await catalogItem("bags", requestedId, browseBagSchema);
  if (!bag) return null;
  if (bag.id !== requestedId) throw new Error("BAG_ID_MISMATCH");
  const store = await catalogItem("stores", bag.store_id, storeSchema);
  if (!store || store.id !== bag.store_id) throw new Error("STORE_UNAVAILABLE");
  return buildCheckoutBagRecord(bag, store);
}

/**
 * Fetches authoritative public catalog bag & store state from the server.
 * When `knownStoreId` is available from the catalog preview, dispatches bag + store in 1 parallel RTT.
 * Deduplicates in-flight detail requests and optionally consumes a fresh (<3s) hover/viewport prefetch.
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

  if (isBrowserEnv() && preferPrefetched) {
    const prefetched = recentPrefetchedDetails.get(requestedId);
    if (prefetched && Date.now() - prefetched.updatedAt <= PREFETCH_AUTHORITATIVE_TTL_MS) {
      recentPrefetchedDetails.delete(requestedId);
      return withAbortSignal(Promise.resolve(prefetched.bag), options?.signal);
    }
  }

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
 * Speculatively prefetches authoritative detail data on pointer hover / focus / bounded viewport entry
 * and stores the fresh response briefly (<3s) so click arrival completes in 0 extra RTTs.
 */
export function prefetchPublicBagDetail(bagId: string, knownStoreId?: string): void {
  if (!isBrowserEnv() || isNetworkConstrainedForPrefetch()) return;
  if (!uuidSchema.safeParse(bagId).success) return;

  const requestedId = bagId.toLowerCase();
  const cached = recentPrefetchedDetails.get(requestedId);
  if (cached && Date.now() - cached.updatedAt <= PREFETCH_AUTHORITATIVE_TTL_MS) {
    return;
  }
  if (inflightDetailsById.has(requestedId) || activePrefetchCount >= MAX_CONCURRENT_PREFETCHES) {
    return;
  }

  activePrefetchCount += 1;
  void fetchAuthoritativeBagDetail(requestedId, {
    knownStoreId,
    preferPrefetched: false,
  })
    .then((bag) => {
      recentPrefetchedDetails.set(requestedId, { bag, updatedAt: Date.now() });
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
  cachedListings = null;
  inflightListingsPromise = null;
  previewBagsById.clear();
  recentPrefetchedDetails.clear();
  inflightDetailsById.clear();
  decodedImageUrls.clear();
  activePrefetchCount = 0;
}
