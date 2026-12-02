import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Listing } from "@/lib/marketplace/catalog";
import * as checkout from "@/lib/marketplace/checkout";
import { clearPublicCatalogCache } from "@/lib/marketplace/public-catalog-cache";
import { transitionBridge } from "@/lib/marketplace/transition-bridge";
import { DinnerTicketCard } from "@/components/marketplace-lite/dinner-ticket-card";

const mockNavigate = vi.fn().mockResolvedValue(undefined);
let mockSearch: Record<string, string> = {};

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("@tanstack/react-router");
  return {
    ...actual,
    Link: ({ to, params, search, children, className, onClick, ...props }: any) => {
      const baseHref =
        typeof to === "string" && params?.id ? to.replace("$id", params.id) : typeof to === "string" ? to : "#";
      const qs =
        search && typeof search === "object"
          ? new URLSearchParams(
              Object.entries(search).filter(([, v]) => v !== undefined) as [string, string][],
            ).toString()
          : "";
      return (
        <a href={qs ? `${baseHref}?${qs}` : baseHref} className={className} onClick={onClick} {...props}>
          {children}
        </a>
      );
    },
    useNavigate: () => mockNavigate,
    useLocation: () => ({ pathname: "/", search: mockSearch, hash: "" }),
    useRouter: () => ({ preloadRoute: vi.fn().mockResolvedValue(undefined), navigate: mockNavigate }),
  };
});

import { Marketplace } from "@/components/marketplace-lite/marketplace";
import { DinnerEdition } from "@/components/marketplace-lite/dinner-edition/dinner-edition";

const futureDate = new Date(Date.now() + 31 * 60 * 60 * 1000).toISOString().slice(0, 10);

function makeUiListing(id: string, title: string, overrides: Partial<Listing> = {}): Listing {
  return {
    id,
    storeId: "3a732110-0412-4481-a000-000000000001",
    category: "dinner",
    title,
    store: "Bếp Mâm Nhỏ",
    district: "Quận 1",
    price: 39000,
    originalPrice: 78000,
    stock: 2,
    pickup: "18:00 – 19:30",
    image: "/img.jpg",
    description: "Mô tả",
    schedule: {
      availability: "open",
      serviceDate: futureDate,
      reservationOpensAt: `${futureDate}T00:00:00+07:00`,
      reservationClosesAt: `${futureDate}T17:45:00+07:00`,
      pickupStartsAt: `${futureDate}T18:00:00+07:00`,
      pickupEndsAt: `${futureDate}T19:30:00+07:00`,
    },
    ...overrides,
  };
}

const sampleStores: checkout.PublicPartnerStore[] = [
  {
    id: "3a732110-0412-4481-a000-000000000001",
    slug: "bep-mam-nho",
    name: "Bếp Mâm Nhỏ",
    address: "Quận 1",
    rawCategory: "rice",
    category: "dinner",
    publicEligible: true,
  },
];

describe("M02.1 — Focused UI regression coverage", () => {
  beforeEach(() => {
    clearPublicCatalogCache();
    vi.restoreAllMocks();
    mockNavigate.mockClear();
    mockSearch = {};
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("hides paused and sold-out bags, restores them on resume/restock, and renders editorial empty state when all unavailable", async () => {
    let snapshotListings: Listing[] = [
      makeUiListing("bag-paused", "Túi tạm ngưng", {
        schedule: {
          ...makeUiListing("x", "x").schedule!,
          availability: "paused",
        },
      }),
      makeUiListing("bag-soldout", "Túi hết hàng", { stock: 0, schedule: { ...makeUiListing("x", "x").schedule!, availability: "sold_out" } }),
    ];

    vi.spyOn(checkout, "loadPublicCatalogSnapshot").mockImplementation(async () => ({
      stores: sampleStores,
      listings: snapshotListings,
    }));

    const { rerender } = render(<Marketplace initialView="catalog" />);
    await waitFor(() =>
      expect(screen.getByText("Chưa có túi phần ăn nào được công bố lịch")).toBeInTheDocument(),
    );
    expect(screen.queryByText("Túi tạm ngưng")).toBeNull();
    expect(screen.queryByText("Túi hết hàng")).toBeNull();

    // Resume paused bag and restock sold-out bag
    clearPublicCatalogCache();
    snapshotListings = [
      makeUiListing("bag-paused", "Túi tạm ngưng"),
      makeUiListing("bag-soldout", "Túi hết hàng", { stock: 3 }),
    ];
    window.dispatchEvent(new Event("focus"));
    rerender(<Marketplace initialView="catalog" />);

    await waitFor(() => {
      expect(screen.getByText("Túi tạm ngưng")).toBeInTheDocument();
      expect(screen.getByText("Túi hết hàng")).toBeInTheDocument();
    });
  });

  it("switches selected bag and syncs URL when the selected bag hits cutoff, while keeping Dinner Clock operational during pickup", async () => {
    mockSearch = { bag: "bag-early" };
    const earlyBag = makeUiListing("bag-early", "Túi đóng sớm", {
      schedule: {
        availability: "open",
        serviceDate: "2026-12-02",
        reservationOpensAt: "2026-12-02T09:00:00+07:00",
        reservationClosesAt: "2026-12-02T17:45:00+07:00",
        pickupStartsAt: "2026-12-02T18:00:00+07:00",
        pickupEndsAt: "2026-12-02T20:00:00+07:00",
      },
    });
    const lateBag = makeUiListing("bag-late", "Túi còn mở", {
      schedule: {
        availability: "open",
        serviceDate: "2026-12-02",
        reservationOpensAt: "2026-12-02T09:00:00+07:00",
        reservationClosesAt: "2026-12-02T19:45:00+07:00",
        pickupStartsAt: "2026-12-02T20:00:00+07:00",
        pickupEndsAt: "2026-12-02T21:30:00+07:00",
      },
    });

    const afterEarlyCutoff = Date.parse("2026-12-02T18:15:00+07:00");

    // 1. bag-early disappears at cutoff, DinnerEdition falls back to bag-late and syncs URL
    const { rerender } = render(
      <DinnerEdition
        embedded
        originRoute="/"
        stores={sampleStores}
        listings={[earlyBag, lateBag]}
        operationalListings={[earlyBag, lateBag]}
        nowMs={afterEarlyCutoff}
        catalogStatus="ready"
      />,
    );

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith(
        expect.objectContaining({
          to: "/",
          search: { bag: "bag-late" },
          replace: true,
        }),
      );
    });

    // 2. Even when ALL shopping listings are past cutoff, DinnerFlipClock keeps active pickup window operational
    rerender(
      <DinnerEdition
        embedded
        originRoute="/"
        stores={sampleStores}
        listings={[earlyBag]}
        operationalListings={[earlyBag]}
        nowMs={afterEarlyCutoff}
        catalogStatus="ready"
      />,
    );

    expect(screen.getByText("Chưa có túi phần ăn nào được công bố lịch")).toBeInTheDocument();
    expect(screen.getAllByText(/Bếp Mâm Nhỏ/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/18:00/).length).toBeGreaterThan(0);
  });

  it("keeps existing confirmed reservation tickets accessible even when public catalog is empty", () => {
    render(
      <DinnerTicketCard
        reservation={{
          id: "80000000-0000-4000-8000-000000000001",
          bag_id: "731dea10-0412-4481-a000-000000000001",
          bag_title: "Túi cơm nhà chiều muộn",
          store_id: "3a732110-0412-4481-a000-000000000001",
          store_name: "Bếp Mâm Nhỏ",
          store_address: "Quận 1",
          quantity: 1,
          unit_price: 49000,
          total_price: 49000,
          pickup_code: "VNVH-1234",
          pickup_starts_at: "2026-12-02T18:00:00+07:00",
          pickup_ends_at: "2026-12-02T20:00:00+07:00",
          created_at: "2026-12-02T10:00:00+07:00",
          cancelled_at: null,
          status: "confirmed",
          active_date: "2026-12-02",
          customer_display_name: "Khách thử nghiệm",
          qr_url: "https://staging.vuangonvuahoi.id.vn/qr/test",
          qr_expires_at: "2026-12-02T20:00:00+07:00",
        }}
      />,
    );

    expect(screen.getByText(/Túi cơm nhà chiều muộn/)).toBeInTheDocument();
    expect(screen.getByText("VNVH-1234")).toBeInTheDocument();
    expect(screen.getByText("Đã giữ túi")).toBeInTheDocument();
  });

  it("prevents overlapping revalidation requests even when an in-flight request exceeds 2 seconds", async () => {
    vi.useFakeTimers();
    let resolveSlow!: (value: checkout.PublicCatalogSnapshot) => void;
    const loadSpy = vi.spyOn(checkout, "loadPublicCatalogSnapshot").mockImplementation(
      () =>
        new Promise<checkout.PublicCatalogSnapshot>((resolve) => {
          resolveSlow = resolve;
        }),
    );

    render(<Marketplace initialView="catalog" />);
    expect(loadSpy).toHaveBeenCalledTimes(1);

    // Advance well past the 2-second throttle and trigger focus + 60s interval while still in flight
    await act(async () => {
      vi.advanceTimersByTime(5_000);
      window.dispatchEvent(new Event("focus"));
      vi.advanceTimersByTime(60_000);
    });
    expect(loadSpy).toHaveBeenCalledTimes(1);

    // Complete initial load, advance > 2s, and verify focus triggers a clean new refresh
    await act(async () => {
      resolveSlow({ stores: sampleStores, listings: [makeUiListing("bag-1", "Túi chậm")] });
      await Promise.resolve();
    });
    await act(async () => {
      vi.advanceTimersByTime(3_000);
      window.dispatchEvent(new Event("focus"));
    });
    expect(loadSpy).toHaveBeenCalledTimes(2);
  });

  it("preserves deep-link URL and transition bridge during loading/error, updating only on ready snapshot", async () => {
    mockSearch = { bag: "bag-deep" };
    const cleanupSpy = vi.spyOn(transitionBridge, "cleanup");
    const readyBag = makeUiListing("bag-ready", "Túi sẵn sàng");

    const { rerender } = render(
      <DinnerEdition
        embedded
        originRoute="/"
        stores={sampleStores}
        listings={[]}
        operationalListings={[]}
        catalogStatus="loading"
      />,
    );
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(cleanupSpy).not.toHaveBeenCalled();

    rerender(
      <DinnerEdition
        embedded
        originRoute="/"
        stores={sampleStores}
        listings={[]}
        operationalListings={[]}
        catalogStatus="error"
      />,
    );
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(cleanupSpy).not.toHaveBeenCalled();

    rerender(
      <DinnerEdition
        embedded
        originRoute="/"
        stores={sampleStores}
        listings={[readyBag]}
        operationalListings={[readyBag]}
        catalogStatus="ready"
      />,
    );
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith(
        expect.objectContaining({
          to: "/",
          search: { bag: "bag-ready" },
          replace: true,
        }),
      );
    });
  });

  it("preserves the last valid catalog on failed refresh and recovers on a subsequent refresh", async () => {
    vi.useFakeTimers();
    let callCount = 0;
    vi.spyOn(checkout, "loadPublicCatalogSnapshot").mockImplementation(async () => {
      callCount += 1;
      if (callCount === 1) {
        return { stores: sampleStores, listings: [makeUiListing("bag-1", "Túi ban đầu")] };
      }
      if (callCount === 2) {
        throw new Error("TRANSIENT_NETWORK_ERROR");
      }
      return { stores: sampleStores, listings: [makeUiListing("bag-2", "Túi phục hồi")] };
    });

    render(<Marketplace initialView="catalog" />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByText("Túi ban đầu")).toBeInTheDocument();

    // Failed refresh keeps last valid catalog visible
    await act(async () => {
      vi.advanceTimersByTime(3_000);
      window.dispatchEvent(new Event("focus"));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(callCount).toBe(2);
    expect(screen.getByText("Túi ban đầu")).toBeInTheDocument();
    expect(screen.queryByText("Chưa thể tải danh mục phần ăn")).toBeNull();

    // Subsequent refresh recovers cleanly
    await act(async () => {
      vi.advanceTimersByTime(3_000);
      window.dispatchEvent(new Event("focus"));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(callCount).toBe(3);
    expect(screen.getByText("Túi phục hồi")).toBeInTheDocument();
  });
});
