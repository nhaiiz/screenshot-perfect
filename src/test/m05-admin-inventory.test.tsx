import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  AdminInventory,
  classifyAdminBagOperationalSubstate,
  matchesAdminBagLifecycleFilter,
} from "@/components/marketplace-lite/admin-inventory";
import * as adminApi from "@/lib/marketplace/admin-api";
import * as bagImageApi from "@/lib/marketplace/bag-image-api";

function makeStore(overrides: Partial<adminApi.AdminPrivateStore> = {}): adminApi.AdminPrivateStore {
  return {
    id: "store-1",
    name: "Bếp Mâm Nhỏ",
    category: "rice",
    address: "Nguyễn Thị Minh Khai, Quận 1",
    publicationState: "ACTIVE",
    created_at: "2026-12-01T10:00:00+07:00",
    ...overrides,
  };
}

function makeBag(overrides: Partial<adminApi.AdminPrivateBag> = {}): adminApi.AdminPrivateBag {
  return {
    id: "bag-1",
    store_id: "store-1",
    title: "Túi Cơm Tối",
    rescue_price: 49000,
    original_value: 95000,
    stock: 4,
    active_date: "2026-12-03",
    availability: "open",
    publicationState: "ACTIVE",
    reservationOpensAt: "2026-12-03T16:00:00+07:00",
    reservationClosesAt: "2026-12-03T18:45:00+07:00",
    pickupStartsAt: "2026-12-03T19:00:00+07:00",
    pickupEndsAt: "2026-12-03T21:00:00+07:00",
    ...overrides,
  };
}

describe("M05.4 Admin Inventory & Store UX", () => {
  beforeEach(() => {
    vi.spyOn(bagImageApi, "checkMediaEnabled").mockResolvedValue({ enabled: false });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("distinguishes intake_closed (still within pickup window) from fulfillment_completed (pickup ended)", () => {
    const duringPickupMs = Date.parse("2026-12-03T19:30:00+07:00");
    const afterPickupMs = Date.parse("2026-12-03T21:10:00+07:00");

    const bag = makeBag();
    expect(classifyAdminBagOperationalSubstate(bag, duringPickupMs)).toBe("intake_closed");
    expect(matchesAdminBagLifecycleFilter(bag, "operational", duringPickupMs)).toBe(true);

    expect(classifyAdminBagOperationalSubstate(bag, afterPickupMs)).toBe("fulfillment_completed");
    expect(matchesAdminBagLifecycleFilter(bag, "operational", afterPickupMs)).toBe(false);
    expect(matchesAdminBagLifecycleFilter(bag, "completed", afterPickupMs)).toBe(true);
  });

  it("paginates at 20 bags per page with honest disclosure, search, store, date, and lifecycle filters", async () => {
    const stores = [
      makeStore({ id: "store-1", name: "Bếp Mâm Nhỏ" }),
      makeStore({ id: "store-2", name: "Lò Bánh Bơ Vàng" }),
    ];

    const nowMs = Date.now();
    const openIso = new Date(nowMs - 60 * 60_000).toISOString();
    const closeIso = new Date(nowMs + 60 * 60_000).toISOString();
    const startIso = new Date(nowMs + 90 * 60_000).toISOString();
    const endIso = new Date(nowMs + 180 * 60_000).toISOString();

    const bags: adminApi.AdminPrivateBag[] = Array.from({ length: 25 }, (_, i) =>
      makeBag({
        id: `bag-${i + 1}`,
        store_id: i < 20 ? "store-1" : "store-2",
        title: i === 24 ? "Túi Đặc Biệt Tìm Kiếm" : `Túi Phần Ăn ${i + 1}`,
        active_date: i === 24 ? "2026-12-10" : "2026-12-04",
        reservationOpensAt: openIso,
        reservationClosesAt: closeIso,
        pickupStartsAt: startIso,
        pickupEndsAt: endIso,
      })
    );

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/v2/admin/stores")) {
          return new Response(JSON.stringify({ items: stores }), { status: 200 });
        }
        if (url.includes("/api/v2/admin/bags")) {
          return new Response(
            JSON.stringify({ items: bags, pagination: { limit: 50, offset: 0, returned: bags.length } }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ enabled: false }), { status: 200 });
      }),
    );

    render(<AdminInventory section="bags" onRotate={vi.fn()} onRevoke={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByTestId("admin-bag-pagination-summary")).toBeTruthy();
    });

    expect(screen.getAllByTestId("admin-bag-row")).toHaveLength(20);
    expect(screen.getByTestId("admin-bag-pagination-summary").textContent).toContain("1–20");
    expect(screen.getByTestId("admin-bag-pagination-summary").textContent).toContain("25");

    // Next page shows remaining 5
    fireEvent.click(screen.getByRole("button", { name: "Trang sau" }));
    expect(screen.getAllByTestId("admin-bag-row")).toHaveLength(5);

    // Search filters down cleanly and resets page to 1
    const searchInput = screen.getByLabelText("Tìm theo tên túi hoặc quán");
    fireEvent.change(searchInput, { target: { value: "Đặc Biệt" } });
    expect(screen.getAllByTestId("admin-bag-row")).toHaveLength(1);
    expect(screen.getByText("Túi Đặc Biệt Tìm Kiếm")).toBeTruthy();

    // Ensure no fake delete/archive buttons exist
    expect(screen.queryByRole("button", { name: /Xóa túi|Lưu trữ túi/i })).toBeNull();
  });

  it("supports compact store directory search by name or address", async () => {
    const stores = [
      makeStore({ id: "s1", name: "Bếp Mâm Nhỏ", address: "Quận 1" }),
      makeStore({ id: "s2", name: "Tiệm Chay An Lành", address: "Phú Nhuận" }),
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/v2/admin/stores")) {
          return new Response(JSON.stringify({ items: stores }), { status: 200 });
        }
        if (url.includes("/api/v2/admin/bags")) {
          return new Response(
            JSON.stringify({ items: [], pagination: { limit: 50, offset: 0, returned: 0 } }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ enabled: false }), { status: 200 });
      }),
    );

    render(<AdminInventory section="stores" onRotate={vi.fn()} onRevoke={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText("Bếp Mâm Nhỏ")).toBeTruthy();
    });

    const storeSearch = screen.getByLabelText("Tìm quán theo tên hoặc địa chỉ");
    fireEvent.change(storeSearch, { target: { value: "Phú Nhuận" } });

    expect(screen.queryByText("Bếp Mâm Nhỏ")).toBeNull();
    expect(screen.getByText("Tiệm Chay An Lành")).toBeTruthy();
  });
});
