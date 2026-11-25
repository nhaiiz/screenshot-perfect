import { afterEach, describe, expect, it, vi } from "vitest";
import {
  loadCheckoutBag,
  loadMarketplaceListings,
  availabilityMessage,
  detailActionLabel,
  evaluateListingStatus,
  isBagReservable,
  resolveBagEffectiveAvailability,
} from "./checkout";
import type { Listing } from "./catalog";

const bagId = "20000000-0000-4000-8000-000000000003";
const storeId = "10000000-0000-4000-8000-000000000001";
const bag = {
  id: bagId, store_id: storeId, title: "Túi thử", original_price: 60000,
  rescue_price: 30000, stock: 2, active_date: "2026-11-25", availability: "open",
  reservationOpensAt: "2026-11-25T10:00:00Z", reservationClosesAt: "2026-11-25T12:00:00Z",
  pickupStartsAt: "2026-11-25T12:15:00Z", pickupEndsAt: "2026-11-25T13:00:00Z",
};
const result = (...items: unknown[]) => new Response(JSON.stringify({ items }));
afterEach(() => vi.unstubAllGlobals());

describe("authoritative checkout", () => {
  it("looks up the exact bag and store and formats pickup in Vietnam", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(result(bag)).mockResolvedValueOnce(result({
      id: storeId, category: "rice", name: "Bếp thử", address: "Quận 1",
    }));
    vi.stubGlobal("fetch", fetcher);
    const checkout = await loadCheckoutBag(bagId);
    expect(fetcher.mock.calls.map(call => call[0])).toEqual([
      `/api/v2/catalog/bags?id=${bagId}&limit=1`, `/api/v2/catalog/stores?id=${storeId}&limit=1`,
    ]);
    expect(checkout).toMatchObject({ id: bagId, storeId, rescuePrice: 30000, stock: 2, availability: "open" });
    expect(checkout?.pickupWindow).toContain("19:15");
  });

  it("rejects a different bag and does no network lookup for a legacy demo slug", async () => {
    const fetcher = vi.fn().mockResolvedValue(result({ ...bag, id: storeId }));
    vi.stubGlobal("fetch", fetcher);
    await expect(loadCheckoutBag("demo-slug")).resolves.toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
    await expect(loadCheckoutBag(bagId)).rejects.toThrow("BAG_ID_MISMATCH");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("does not allow reservations without server availability", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(result({ ...bag, availability: undefined,
      pickupStartsAt: undefined, pickupEndsAt: undefined,
      reservationOpensAt: undefined, reservationClosesAt: undefined,
    })).mockResolvedValueOnce(result({ id: storeId, category: "rice", name: "Bếp thử", address: "Quận 1" }));
    vi.stubGlobal("fetch", fetcher);
    await expect(loadCheckoutBag(bagId)).resolves.toMatchObject({ availability: "not_scheduled", opensAt: null });
  });
});
describe("consistent published discovery", () => {
  const store = { id: storeId, category: "rice", name: "Bếp thử", address: "Quận 1" };
  const fetchFromCatalog = (rows: unknown[]) => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url.includes("/stores") ? result(store) : result(...rows)));
  };

  it.each(["opens_later", "open", "paused", "closed", "sold_out"] as const)(
    "preserves the same UUID, store, price and authoritative %s state", async (availability) => {
      fetchFromCatalog([{ ...bag, availability, stock: availability === "sold_out" ? 0 : 2 }]);
      const [listing] = await loadMarketplaceListings(new AbortController().signal);
      const detail = await loadCheckoutBag(bagId);
      expect(listing).toMatchObject({
        id: detail?.id, storeId: detail?.storeId, price: detail?.rescuePrice, stock: detail?.stock,
        pickup: detail?.pickupWindow, schedule: { availability, pickupStartsAt: bag.pickupStartsAt },
      });
      expect(availabilityMessage(detail!)).not.toBe("");
    },
  );

  it("does not list unpublished or legacy rows without a verified schedule", async () => {
    fetchFromCatalog([{ ...bag, availability: "not_scheduled" }, { ...bag, availability: undefined }]);
    await expect(loadMarketplaceListings(new AbortController().signal)).resolves.toEqual([]);
  });

  it("distinguishes authoritative absence from a malformed relation or API error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(result()).mockResolvedValueOnce(result(bag))
      .mockResolvedValueOnce(result()).mockResolvedValueOnce(new Response(null, { status: 503 })));
    await expect(loadCheckoutBag(bagId)).resolves.toBeNull();
    await expect(loadCheckoutBag(bagId)).rejects.toThrow("STORE_UNAVAILABLE");
    await expect(loadCheckoutBag(bagId)).rejects.toThrow("CATALOG_UNAVAILABLE");
  });
});

describe("cutoff & stale snapshot eligibility consistency", () => {
  const sampleListing: Listing = {
    id: bagId,
    storeId,
    category: "dinner",
    title: "Túi thử",
    store: "Bếp thử",
    district: "Quận 1",
    price: 30000,
    originalPrice: 60000,
    stock: 4,
    pickup: "18:00 – 20:00",
    image: "/dinner.jpg",
    description: "Mô tả",
    schedule: {
      availability: "open", // stale open snapshot
      serviceDate: "2026-11-25",
      pickupStartsAt: "2026-11-25T18:00:00+07:00",
      pickupEndsAt: "2026-11-25T20:00:00+07:00",
      reservationOpensAt: "2026-11-25T09:00:00+07:00",
      reservationClosesAt: "2026-11-25T19:45:00+07:00",
    },
  };

  const sampleDetailBag = {
    availability: "open" as const,
    opensAt: "2026-11-25T09:00:00+07:00",
    closesAt: "2026-11-25T19:45:00+07:00",
    pickupStartsAt: "2026-11-25T18:00:00+07:00",
    pickupEndsAt: "2026-11-25T20:00:00+07:00",
    stock: 4,
  };

  it("allows reservation at 17:44 ICT and blocks stale open snapshots at 17:45 and 18:15 ICT", () => {
    const at1744 = Date.parse("2026-11-25T17:44:00+07:00");
    const at1745 = Date.parse("2026-11-25T17:45:00+07:00");
    const at1815 = Date.parse("2026-11-25T18:15:00+07:00");

    expect(evaluateListingStatus(sampleListing, at1744).isReservable).toBe(true);
    expect(isBagReservable(sampleDetailBag, at1744)).toBe(true);
    expect(detailActionLabel(sampleDetailBag, at1744)).toBe("Giữ túi ngay");

    for (const ts of [at1745, at1815]) {
      const card = evaluateListingStatus(sampleListing, ts);
      expect(card.isReservable).toBe(false);
      expect(card.label).toBe("Đã kết thúc nhận đặt");
      expect(resolveBagEffectiveAvailability(sampleDetailBag, ts)).toBe("closed");
      expect(isBagReservable(sampleDetailBag, ts)).toBe(false);
      expect(detailActionLabel(sampleDetailBag, ts)).toBe("Đã kết thúc nhận đặt");
      expect(availabilityMessage(sampleDetailBag, ts)).toBe("Đã kết thúc nhận đặt.");
    }
  });

  it("keeps ADMIN paused and closed respected regardless of clock progression", () => {
    const at1700 = Date.parse("2026-11-25T17:00:00+07:00");
    for (const status of ["paused", "closed"] as const) {
      const card = evaluateListingStatus(
        { ...sampleListing, schedule: { ...sampleListing.schedule!, availability: status } },
        at1700,
      );
      expect(card.isReservable).toBe(false);
      expect(isBagReservable({ ...sampleDetailBag, availability: status }, at1700)).toBe(false);
    }
  });
});
