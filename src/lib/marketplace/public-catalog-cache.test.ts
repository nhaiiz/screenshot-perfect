import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { catalog } from "./catalog";
import {
  clearPublicCatalogCache,
  fetchAuthoritativeBagDetail,
  getCachedPublicListings,
  getCachedPublicStores,
  getPublicBagPreview,
  loadPublicCatalogCached,
  loadPublicListingsCached,
  prefetchPublicBagDetail,
  preloadAndDecodeImage,
  primePublicListings,
  primePublicStores,
  seedPublicBagPreview,
} from "./public-catalog-cache";
import type { PublicPartnerStore } from "./checkout";

const bagId = "731dea10-0412-4481-a000-000000000001";
const storeId = "3a732110-0412-4481-a000-000000000001";
const altStoreId = "3a732110-0412-4481-a000-000000000099";

const sampleBagRow = {
  id: bagId,
  store_id: storeId,
  title: "Túi cơm nhà chiều muộn",
  original_price: 90000,
  rescue_price: 49000,
  stock: 4,
  active_date: "2026-11-26",
  availability: "open",
  reservationOpensAt: "2026-11-26T09:00:00+07:00",
  reservationClosesAt: "2026-11-26T21:45:00+07:00",
  pickupStartsAt: "2026-11-26T20:00:00+07:00",
  pickupEndsAt: "2026-11-26T22:00:00+07:00",
};

const sampleStoreRow = {
  id: storeId,
  name: "Bếp Mâm Nhỏ",
  category: "rice",
  address: "Nguyễn Thị Minh Khai, Quận 1",
};

const jsonRes = (...items: unknown[]) => new Response(JSON.stringify({ items }));

describe("publicCatalogCache", () => {
  beforeEach(() => {
    clearPublicCatalogCache();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("deduplicates concurrent list fetches without cancelling active callers when one aborts", async () => {
    let resolveLoader!: (items: readonly (typeof catalog)[number][]) => void;
    const loader = vi.fn(
      () =>
        new Promise<readonly (typeof catalog)[number][]>((resolve) => {
          resolveLoader = resolve;
        })
    );

    const ac1 = new AbortController();
    const ac2 = new AbortController();

    const p1 = loadPublicListingsCached(loader, ac1.signal);
    const p2 = loadPublicListingsCached(loader, ac2.signal);
    expect(loader).toHaveBeenCalledTimes(1);

    ac1.abort();
    await expect(p1).rejects.toThrow(/Abort/i);

    resolveLoader(catalog);
    await expect(p2).resolves.toEqual(catalog);
    expect(getCachedPublicListings()).toHaveLength(catalog.length);
  });

  it("seeds preview bags and fetches bag + store in parallel (1 RTT) when knownStoreId matches", async () => {
    seedPublicBagPreview(catalog[0]!);
    expect(getPublicBagPreview(catalog[0]!.id)?.title).toBe(catalog[0]!.title);

    const fetchOrder: string[] = [];
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      fetchOrder.push(url);
      expect(init?.cache).toBe("no-store");
      if (url.includes("/bags?")) return jsonRes(sampleBagRow);
      return jsonRes(sampleStoreRow);
    });
    vi.stubGlobal("fetch", fetcher);

    const resolved = await fetchAuthoritativeBagDetail(bagId, { knownStoreId: storeId });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetchOrder).toEqual([
      `/api/v2/catalog/bags?id=${bagId}&limit=1`,
      `/api/v2/catalog/stores?id=${storeId}&limit=1`,
    ]);
    expect(resolved).toMatchObject({
      id: bagId,
      storeId,
      rescuePrice: 49000,
      stock: 4,
      availability: "open",
    });
  });

  it("falls back cleanly to authoritative store_id if knownStoreId differs from server bag.store_id", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(jsonRes({ ...sampleBagRow, store_id: altStoreId }))
      .mockResolvedValueOnce(jsonRes(sampleStoreRow))
      .mockResolvedValueOnce(jsonRes({ ...sampleStoreRow, id: altStoreId, name: "Bếp Chính Xác" }));
    vi.stubGlobal("fetch", fetcher);

    const resolved = await fetchAuthoritativeBagDetail(bagId, { knownStoreId: storeId });
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(resolved?.storeId).toBe(altStoreId);
    expect(resolved?.storeName).toBe("Bếp Chính Xác");
  });

  it("skips speculative prefetch and image decoding when saveData or slow-2g is active", () => {
    vi.stubGlobal("fetch", vi.fn());
    Object.defineProperty(navigator, "connection", {
      configurable: true,
      value: { saveData: true, effectiveType: "4g" },
    });

    prefetchPublicBagDetail(bagId, storeId);
    preloadAndDecodeImage("/test.jpg");
    expect(fetch).not.toHaveBeenCalled();

    Object.defineProperty(navigator, "connection", {
      configurable: true,
      value: undefined,
    });
  });

  it("warms preview on hover prefetch but always revalidates completed responses against the server", async () => {
    let storeActive = true;
    const fetcher = vi.fn(async (url: string) => {
      if (url.includes("/bags?")) {
        return storeActive ? jsonRes(sampleBagRow) : new Response(JSON.stringify({ items: [] }));
      }
      return storeActive ? jsonRes(sampleStoreRow) : new Response(JSON.stringify({ items: [] }));
    });
    vi.stubGlobal("fetch", fetcher);

    prefetchPublicBagDetail(bagId, storeId);
    await vi.waitFor(() => {
      expect(fetcher).toHaveBeenCalledTimes(2);
      expect(getPublicBagPreview(bagId)?.stock).toBe(4);
    });

    // Completed prefetch NEVER bypasses authoritative server revalidation (prevents stale INACTIVE access)
    const freshCheck = await fetchAuthoritativeBagDetail(bagId, {
      knownStoreId: storeId,
      preferPrefetched: true,
    });
    expect(freshCheck?.stock).toBe(4);
    expect(fetcher).toHaveBeenCalledTimes(4);

    // Partner switches ACTIVE -> INACTIVE -> next detail fetch returns null and evicts preview
    storeActive = false;
    const afterDeactivation = await fetchAuthoritativeBagDetail(bagId, {
      knownStoreId: storeId,
      preferPrefetched: true,
    });
    expect(afterDeactivation).toBeNull();
    expect(getPublicBagPreview(bagId)).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(6);
  });

  it("evicts deactivated partner stores and bags across store-keyed catalog caches", async () => {
    const storeA: PublicPartnerStore = {
      id: storeId,
      name: "Bếp Mâm Nhỏ",
      address: "Quận 1",
      rawCategory: "rice",
      category: "dinner",
      publicEligible: true,
    };
    const storeB: PublicPartnerStore = {
      id: altStoreId,
      name: "Bếp Phụ",
      address: "Quận 3",
      rawCategory: "bakery",
      category: "bakery",
      publicEligible: true,
    };

    const listingA = { ...catalog[0]!, id: bagId, storeId };
    const listingB = { ...catalog[1]!, storeId: altStoreId };

    await loadPublicCatalogCached(
      async () => ({ stores: [storeA, storeB], listings: [listingA, listingB] }),
      new AbortController().signal,
    );
    await loadPublicCatalogCached(
      async () => ({ stores: [storeA, storeB], listings: [listingA] }),
      new AbortController().signal,
      { storeId },
    );

    expect(getCachedPublicStores()).toHaveLength(2);
    expect(getCachedPublicListings(undefined, storeId)).toHaveLength(1);
    expect(getPublicBagPreview(bagId)).not.toBeNull();

    // Admin deactivates storeA -> storeB remains public, storeA caches & previews evicted
    primePublicStores([storeB]);
    expect(getCachedPublicStores()).toHaveLength(1);
    expect(getCachedPublicListings(undefined, storeId)).toBeNull();
    expect(getPublicBagPreview(bagId)).toBeNull();
    expect(getCachedPublicListings()).toEqual([listingB]);
  });

  it("updates preview cache via primePublicListings without throwing on invalid UUID detail lookups", async () => {
    primePublicListings(catalog);
    expect(getPublicBagPreview(catalog[1]!.id)?.title).toBe(catalog[1]!.title);
    await expect(fetchAuthoritativeBagDetail("not-a-uuid")).resolves.toBeNull();
  });
});
