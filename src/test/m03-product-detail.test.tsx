import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckoutBag } from "@/lib/marketplace/checkout";
import * as catalogCache from "@/lib/marketplace/public-catalog-cache";
import { BagScheduleTimeline, resolveTimelineStage } from "@/components/marketplace-lite/bag-schedule-timeline";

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
    useLocation: () => ({ pathname: "/bags/bag-1", search: mockSearch, hash: "" }),
  };
});

import { ProductDetail } from "@/components/marketplace-lite/product-detail";

function makeCheckoutBag(overrides: Partial<CheckoutBag> = {}): CheckoutBag {
  return {
    id: "731dea10-0412-4481-a000-000000000001",
    storeId: "3a732110-0412-4481-a000-000000000001",
    storeName: "Bếp Mâm Nhỏ",
    storeAddress: "132 Nguyễn Tri Phương, Quận 10, TP. Hồ Chí Minh",
    category: "dinner",
    title: "Túi cơm nhà chiều muộn",
    description: "Cơm nhà nóng hổi chuẩn bị trong ngày.",
    rescuePrice: 45000,
    originalPrice: 90000,
    stock: 3,
    activeDate: "2026-12-02",
    pickupWindow: "18:00–20:00",
    imageUrl: "/img.jpg",
    availability: "open",
    opensAt: "2026-12-02T09:00:00+07:00",
    closesAt: "2026-12-02T17:45:00+07:00",
    pickupStartsAt: "2026-12-02T18:00:00+07:00",
    pickupEndsAt: "2026-12-02T20:00:00+07:00",
    ...overrides,
  };
}

describe("M03 — Minimal Editorial Product Detail & 4-Milestone Timeline", () => {
  beforeEach(() => {
    catalogCache.clearPublicCatalogCache();
    vi.restoreAllMocks();
    mockNavigate.mockClear();
    mockSearch = {};
  });

  it("renders all 4 schedule milestones in Vietnam timezone, validates chronology, and advances continuous progress", () => {
    const props = {
      reservationOpensAt: "2026-12-02T09:00:00+07:00",
      reservationClosesAt: "2026-12-02T17:00:00+07:00",
      pickupStartsAt: "2026-12-02T18:00:00+07:00",
      pickupEndsAt: "2026-12-02T20:00:00+07:00",
    };

    expect(
      resolveTimelineStage({
        ...props,
        effectiveAvailability: "opens_later",
        nowMs: Date.parse("2026-12-02T08:30:00+07:00"),
      }),
    ).toMatchObject({ completedCount: 0, currentIndex: 0, fillPercent: 0 });

    // Midpoint of reservation window (13:00 is halfway between 09:00 and 17:00 -> 16.67%)
    expect(
      resolveTimelineStage({
        ...props,
        effectiveAvailability: "open",
        nowMs: Date.parse("2026-12-02T13:00:00+07:00"),
      }),
    ).toMatchObject({ completedCount: 1, currentIndex: 1, fillPercent: 16.67, isOperationalHold: false });

    // Early closure or paused sets operational hold without misleading active pulse
    expect(
      resolveTimelineStage({
        ...props,
        effectiveAvailability: "closed",
        nowMs: Date.parse("2026-12-02T13:00:00+07:00"),
      }),
    ).toMatchObject({ isOperationalHold: true });

    // Midpoint of pickup window (19:00 is halfway between 18:00 and 20:00 -> 83.33%)
    expect(
      resolveTimelineStage({
        ...props,
        effectiveAvailability: "closed",
        nowMs: Date.parse("2026-12-02T19:00:00+07:00"),
      }),
    ).toMatchObject({ completedCount: 3, currentIndex: 3, fillPercent: 83.33, isOperationalHold: false });

    // Non-chronological timestamps fail gracefully
    expect(
      resolveTimelineStage({
        ...props,
        reservationClosesAt: "2026-12-02T08:00:00+07:00",
        effectiveAvailability: "open",
        nowMs: Date.parse("2026-12-02T13:00:00+07:00"),
      }),
    ).toMatchObject({ completedCount: 0, currentIndex: null, fillPercent: 0, isOperationalHold: true });

    const { container } = render(
      <BagScheduleTimeline
        {...props}
        effectiveAvailability="open"
        nowMs={Date.parse("2026-12-02T13:00:00+07:00")}
      />,
    );

    expect(screen.getByText("Mở giữ")).toBeInTheDocument();
    expect(screen.getByText("09:00")).toBeInTheDocument();
    expect(screen.getByText("Đóng giữ")).toBeInTheDocument();
    expect(screen.getByText("17:00")).toBeInTheDocument();
    expect(screen.getByText("Nhận từ")).toBeInTheDocument();
    expect(screen.getByText("18:00")).toBeInTheDocument();
    expect(screen.getByText("Kết thúc")).toBeInTheDocument();
    expect(screen.getByText("20:00")).toBeInTheDocument();
    expect(container.querySelector(".motion-reduce\\:transition-none")).not.toBeNull();
  });

  it("renders minimal editorial price, plain orange savings text, and sticky bar without duplicated original price", async () => {
    const bag = makeCheckoutBag({
      opensAt: "2026-12-02T00:00:00+07:00",
      closesAt: "2099-12-02T17:45:00+07:00",
      pickupStartsAt: "2099-12-02T18:00:00+07:00",
      pickupEndsAt: "2099-12-02T20:00:00+07:00",
    });

    vi.spyOn(catalogCache, "fetchAuthoritativeBagDetail").mockResolvedValue(bag);

    const { container } = render(<ProductDetail bagId={bag.id} />);
    await waitFor(() => expect(screen.getAllByText("Giữ túi ngay").length).toBeGreaterThanOrEqual(2));

    expect(screen.getByTestId("detail-savings-text")).toHaveTextContent("Tiết kiệm 45.000 ₫");
    const stickyBar = container.querySelector('[data-sticky-cta-bar="true"]');
    expect(stickyBar).not.toBeNull();
    expect(stickyBar?.querySelector("del")).toBeNull();
    expect(stickyBar?.textContent).toContain("Trả tại quán");
    expect(stickyBar?.textContent).toMatch(/45\.000\s*₫/);
    expect(stickyBar?.textContent).toContain("Giữ túi ngay");
    const main = container.querySelector("main");
    expect(main?.className).toContain("lg:pb-24");
    expect(main?.getAttribute("style")).toContain("--m03-sticky-clearance");
  });

  it.each([
    {
      name: "upcoming",
      overrides: {
        availability: "opens_later" as const,
        opensAt: "2099-12-02T14:30:00+07:00",
        closesAt: "2099-12-02T17:45:00+07:00",
        pickupStartsAt: "2099-12-02T18:00:00+07:00",
        pickupEndsAt: "2099-12-02T20:00:00+07:00",
      },
      expectedCta: "Mở lúc 14:30",
    },
    {
      name: "paused",
      overrides: {
        availability: "paused" as const,
        closesAt: "2099-12-02T17:45:00+07:00",
      },
      expectedCta: "Tạm ngừng nhận đặt",
    },
    {
      name: "sold_out",
      overrides: {
        availability: "sold_out" as const,
        stock: 0,
        closesAt: "2099-12-02T17:45:00+07:00",
      },
      expectedCta: "Đã hết túi",
    },
    {
      name: "closed",
      overrides: {
        availability: "closed" as const,
        closesAt: "2020-12-02T17:45:00+07:00",
      },
      expectedCta: "Đã kết thúc nhận đặt",
    },
  ])("renders concise state-specific CTA for $name state", async ({ overrides, expectedCta }) => {
    const bag = makeCheckoutBag(overrides);
    vi.spyOn(catalogCache, "fetchAuthoritativeBagDetail").mockResolvedValue(bag);

    render(<ProductDetail bagId={bag.id} />);
    await waitFor(() => expect(screen.getAllByText(expectedCta).length).toBeGreaterThanOrEqual(1));
  });

  it("renders loading shell and error recovery state cleanly", async () => {
    vi.spyOn(catalogCache, "fetchAuthoritativeBagDetail").mockRejectedValueOnce(new Error("NETWORK"));

    render(<ProductDetail bagId="731dea10-0412-4481-a000-000000000001" />);
    expect(screen.getByText("Đang tải thông tin phần ăn…")).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText("Chưa thể tải thông tin phần ăn")).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: "Thử lại" })).toBeInTheDocument();
  });
});
