import { afterEach, describe, expect, it, vi } from "vitest";
import { loadCheckoutBag } from "./checkout";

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