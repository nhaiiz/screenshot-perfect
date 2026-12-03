import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import type { Listing } from "@/lib/marketplace/catalog";

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    params,
    search,
    children,
    ...rest
  }: {
    to: string;
    params?: Record<string, string>;
    search?: Record<string, string>;
    children?: ReactNode;
    [key: string]: unknown;
  }) => {
    let href = to;
    if (params) {
      for (const [key, val] of Object.entries(params)) {
        href = href.replace(`$${key}`, val);
      }
    }
    if (search && Object.keys(search).length > 0) {
      const qs = new URLSearchParams(search).toString();
      href = `${href}?${qs}`;
    }
    return (
      <a href={href} {...rest}>
        {children}
      </a>
    );
  },
}));
import { buildPublicScheduleDirectory } from "@/lib/marketplace/public-schedule";
import { DinnerFlipClock } from "@/components/marketplace-lite/dinner-edition/dinner-flip-clock";
import { InteractiveDinnerTimeline } from "@/components/marketplace-lite/interactive-dinner-timeline";

function makeListing(overrides: Partial<Listing> = {}): Listing {
  return {
    id: "bag-1",
    storeId: "store-1",
    store: "Bếp Cô Ba",
    district: "Quận 1",
    category: "dinner",
    title: "Túi Cơm Tối",
    description: "Phần ăn tối bất ngờ",
    price: 39000,
    originalPrice: 78000,
    stock: 3,
    pickup: "19:00 – 21:00",
    image: "/placeholder.jpg",
    schedule: {
      serviceDate: "2026-12-03",
      availability: "open",
      reservationOpensAt: "2026-12-03T16:00:00+07:00",
      reservationClosesAt: "2026-12-03T18:55:00+07:00",
      pickupStartsAt: "2026-12-03T19:00:00+07:00",
      pickupEndsAt: "2026-12-03T21:00:00+07:00",
    },
    ...overrides,
  };
}

describe("M05.1–M05.3 Smart Public Schedule & Orange Dinner Clock", () => {
  afterEach(() => {
    cleanup();
  });

  it("1-3: keeps window visible 1s before end, hides at exact endMs and after endMs", () => {
    const endMs = Date.parse("2026-12-03T21:00:00+07:00");
    const listings = [makeListing()];

    const oneSecBefore = buildPublicScheduleDirectory(listings, endMs - 1000);
    expect(oneSecBefore.windows).toHaveLength(1);
    expect(oneSecBefore.hasActivePickup).toBe(true);

    const exactEnd = buildPublicScheduleDirectory(listings, endMs);
    expect(exactEnd.windows).toHaveLength(0);
    expect(exactEnd.hasActivePickup).toBe(false);

    const afterEnd = buildPublicScheduleDirectory(listings, endMs + 1000);
    expect(afterEnd.windows).toHaveLength(0);
  });

  it("4-7: handles cutoff before pickup start, closed active pickup, zero-stock pickup, and paused intake until endMs", () => {
    const nowPickupMs = Date.parse("2026-12-03T19:30:00+07:00");
    const listings = [
      makeListing({
        id: "bag-closed-pickup",
        storeId: "store-a",
        store: "Quán A",
        stock: 2,
        schedule: {
          serviceDate: "2026-12-03",
          availability: "closed",
          reservationOpensAt: "2026-12-03T16:00:00+07:00",
          reservationClosesAt: "2026-12-03T18:30:00+07:00",
          pickupStartsAt: "2026-12-03T19:00:00+07:00",
          pickupEndsAt: "2026-12-03T21:00:00+07:00",
        },
      }),
      makeListing({
        id: "bag-zero-stock",
        storeId: "store-b",
        store: "Quán B",
        stock: 0,
        schedule: {
          serviceDate: "2026-12-03",
          availability: "sold_out",
          reservationOpensAt: "2026-12-03T16:00:00+07:00",
          reservationClosesAt: "2026-12-03T18:45:00+07:00",
          pickupStartsAt: "2026-12-03T19:00:00+07:00",
          pickupEndsAt: "2026-12-03T21:00:00+07:00",
        },
      }),
      makeListing({
        id: "bag-paused",
        storeId: "store-c",
        store: "Quán C",
        stock: 4,
        schedule: {
          serviceDate: "2026-12-03",
          availability: "paused",
          reservationOpensAt: "2026-12-03T16:00:00+07:00",
          reservationClosesAt: "2026-12-03T18:45:00+07:00",
          pickupStartsAt: "2026-12-03T19:00:00+07:00",
          pickupEndsAt: "2026-12-03T21:00:00+07:00",
        },
      }),
    ];

    const summary = buildPublicScheduleDirectory(listings, nowPickupMs);
    expect(summary.windows).toHaveLength(3);
    expect(summary.reservableQuantity).toBe(0);
    expect(summary.hasActivePickup).toBe(true);

    const endMs = Date.parse("2026-12-03T21:00:00+07:00");
    expect(buildPublicScheduleDirectory(listings, endMs).windows).toHaveLength(0);
  });

  it("8: excludes not_scheduled, archived, invalid timestamps, and reversed start/end schedules", () => {
    const nowMs = Date.parse("2026-12-03T17:00:00+07:00");
    const listings = [
      makeListing({
        id: "invalid-1",
        schedule: {
          serviceDate: "2026-12-03",
          availability: "not_scheduled" as unknown as "open",
          pickupStartsAt: "2026-12-03T19:00:00+07:00",
          pickupEndsAt: "2026-12-03T21:00:00+07:00",
        },
      }),
      makeListing({
        id: "invalid-2",
        schedule: {
          serviceDate: "2026-12-03",
          availability: "archived" as unknown as "open",
          pickupStartsAt: "2026-12-03T19:00:00+07:00",
          pickupEndsAt: "2026-12-03T21:00:00+07:00",
        },
      }),
      makeListing({
        id: "invalid-3",
        schedule: {
          serviceDate: "2026-12-03",
          availability: "open",
          pickupStartsAt: "not-a-date",
          pickupEndsAt: "2026-12-03T21:00:00+07:00",
        },
      }),
      makeListing({
        id: "invalid-4",
        schedule: {
          serviceDate: "2026-12-03",
          availability: "open",
          pickupStartsAt: "2026-12-03T21:00:00+07:00",
          pickupEndsAt: "2026-12-03T19:00:00+07:00",
        },
      }),
    ];

    const summary = buildPublicScheduleDirectory(listings, nowMs);
    expect(summary.windows).toHaveLength(0);
  });

  it("9: preserves overnight pickup windows across Vietnam midnight until actual endMs", () => {
    const overnight = makeListing({
      id: "overnight-bag",
      pickup: "22:30 – 01:30",
      schedule: {
        serviceDate: "2026-12-03",
        availability: "open",
        reservationOpensAt: "2026-12-03T18:00:00+07:00",
        reservationClosesAt: "2026-12-03T22:15:00+07:00",
        pickupStartsAt: "2026-12-03T22:30:00+07:00",
        pickupEndsAt: "2026-12-04T01:30:00+07:00",
      },
    });

    const afterMidnightMs = Date.parse("2026-12-04T00:45:00+07:00");
    const summaryActive = buildPublicScheduleDirectory([overnight], afterMidnightMs);
    expect(summaryActive.windows).toHaveLength(1);
    expect(summaryActive.windows[0]?.isActivePickup).toBe(true);

    const endMs = Date.parse("2026-12-04T01:30:00+07:00");
    const summaryEnded = buildPublicScheduleDirectory([overnight], endMs);
    expect(summaryEnded.windows).toHaveLength(0);
  });

  it("10-11: hides ended today windows when tomorrow is confirmed, and shows truthful empty state when no future schedule exists", () => {
    const afterTodayEndedMs = Date.parse("2026-12-03T22:00:00+07:00");
    const todayEnded = makeListing({ id: "today-ended" });
    const tomorrowConfirmed = makeListing({
      id: "tomorrow-open",
      storeId: "store-tomorrow",
      store: "Tiệm Ngày Mai",
      schedule: {
        serviceDate: "2026-12-04",
        availability: "open",
        reservationOpensAt: "2026-12-04T16:00:00+07:00",
        reservationClosesAt: "2026-12-04T18:45:00+07:00",
        pickupStartsAt: "2026-12-04T19:00:00+07:00",
        pickupEndsAt: "2026-12-04T21:00:00+07:00",
      },
    });

    const { rerender } = render(
      <DinnerFlipClock listings={[todayEnded, tomorrowConfirmed]} nowMs={afterTodayEndedMs} />
    );

    expect(screen.getAllByText("Tiệm Ngày Mai").length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText("Bếp Cô Ba")).toBeNull();

    rerender(<DinnerFlipClock listings={[todayEnded]} nowMs={afterTodayEndedMs} />);
    expect(screen.getByText(/Chưa có khung giờ nhận túi nào đang mở/i)).toBeTruthy();
    expect(screen.queryByText(/ngày mai/i)).toBeNull();
  });

  it("12: shows unobtrusive stale-cache warning when isStaleCache is true", () => {
    const nowMs = Date.parse("2026-12-03T17:30:00+07:00");
    render(
      <DinnerFlipClock
        listings={[makeListing()]}
        nowMs={nowMs}
        isStaleCache={true}
      />
    );

    expect(screen.getByText(/lịch lưu tạm/i)).toBeTruthy();
  });

  it("13: resets selected row automatically when the selected window expires", () => {
    const beforeEndMs = Date.parse("2026-12-03T20:59:50+07:00");
    const afterFirstEndMs = Date.parse("2026-12-03T21:00:05+07:00");

    const endingBag = makeListing({
      id: "ending-bag",
      storeId: "store-ending",
      store: "Quán Sắp Hết Giờ",
      schedule: {
        serviceDate: "2026-12-03",
        availability: "open",
        reservationOpensAt: "2026-12-03T16:00:00+07:00",
        reservationClosesAt: "2026-12-03T18:55:00+07:00",
        pickupStartsAt: "2026-12-03T19:00:00+07:00",
        pickupEndsAt: "2026-12-03T21:00:00+07:00",
      },
    });

    const laterBag = makeListing({
      id: "later-bag",
      storeId: "store-later",
      store: "Quán Ca Muộn",
      pickup: "21:30 – 23:00",
      schedule: {
        serviceDate: "2026-12-03",
        availability: "open",
        reservationOpensAt: "2026-12-03T16:00:00+07:00",
        reservationClosesAt: "2026-12-03T21:15:00+07:00",
        pickupStartsAt: "2026-12-03T21:30:00+07:00",
        pickupEndsAt: "2026-12-03T23:00:00+07:00",
      },
    });

    const { rerender } = render(
      <DinnerFlipClock listings={[endingBag, laterBag]} nowMs={beforeEndMs} />
    );

    const featuredCtaBefore = screen.getByRole("link", {
      name: /Khám phá túi|Xem trước túi|Xem chi tiết/i,
    });
    expect(featuredCtaBefore.getAttribute("href")).toContain("ending-bag");

    rerender(<DinnerFlipClock listings={[endingBag, laterBag]} nowMs={afterFirstEndMs} />);
    const featuredCtaAfter = screen.getByRole("link", {
      name: /Khám phá túi|Xem trước túi|Xem chi tiết/i,
    });
    expect(featuredCtaAfter.getAttribute("href")).toContain("later-bag");
  });

  it("14: groups strictly by storeId even when two stores share the exact same display name", () => {
    const nowMs = Date.parse("2026-12-03T17:30:00+07:00");
    const listings = [
      makeListing({ id: "b1", storeId: "store-q1", store: "Bếp Chung Tên", district: "Quận 1" }),
      makeListing({ id: "b2", storeId: "store-q3", store: "Bếp Chung Tên", district: "Quận 3" }),
    ];

    const summary = buildPublicScheduleDirectory(listings, nowMs);
    expect(summary.distinctStoreCount).toBe(2);
    expect(summary.storeGroups).toHaveLength(2);
    expect(summary.storeGroups.map((g) => g.storeId)).toEqual(["store-q1", "store-q3"]);
  });

  it("15: collapses 20+ bags in one store to 4 sub-rows and reveals all on Xem thêm", () => {
    const nowMs = Date.parse("2026-12-03T17:30:00+07:00");
    const manyBags = Array.from({ length: 22 }, (_, i) =>
      makeListing({
        id: `many-bag-${i + 1}`,
        title: `Túi Số ${i + 1}`,
        storeId: "store-mega",
        store: "Quán Nhiều Túi",
      })
    );

    render(<DinnerFlipClock listings={manyBags} nowMs={nowMs} />);

    // Expand the store card first
    const storeToggle = screen.getByRole("button", { name: /Quán Nhiều Túi/i });
    fireEvent.click(storeToggle);

    expect(screen.getAllByText(/Túi Số \d+/)).toHaveLength(4);

    const showMoreRowsBtn = screen.getByRole("button", { name: /Xem thêm/i });
    fireEvent.click(showMoreRowsBtn);

    expect(screen.getAllByText(/Túi Số \d+/)).toHaveLength(22);
  });

  it("16-17: shows top 3 stores initially, toggles Show All, and preserves expanded card across catalog refresh", () => {
    const nowMs = Date.parse("2026-12-03T17:30:00+07:00");
    const fiveStores: Listing[] = [
      makeListing({
        id: "s-1-b1",
        storeId: "store-1",
        store: "Cửa hàng 1",
        title: "Túi của cửa hàng 1A",
      }),
      makeListing({
        id: "s-1-b2",
        storeId: "store-1",
        store: "Cửa hàng 1",
        title: "Túi của cửa hàng 1B",
      }),
      ...Array.from({ length: 4 }, (_, i) =>
        makeListing({
          id: `s-${i + 2}-b1`,
          storeId: `store-${i + 2}`,
          store: `Cửa hàng ${i + 2}`,
          title: `Túi của cửa hàng ${i + 2}`,
        })
      ),
    ];

    const { rerender } = render(<DinnerFlipClock listings={fiveStores} nowMs={nowMs} />);

    expect(screen.getByRole("button", { name: /Cửa hàng 1/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Cửa hàng 3/i })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Cửa hàng 4/i })).toBeNull();

    // Expand store 1
    fireEvent.click(screen.getByRole("button", { name: /Cửa hàng 1/i }));
    expect(screen.getByText("Túi của cửa hàng 1A")).toBeTruthy();
    expect(screen.getByText("Túi của cửa hàng 1B")).toBeTruthy();

    // Periodic refresh with updated stock preserves expanded card
    const refreshed = fiveStores.map((item, idx) =>
      idx === 0 ? { ...item, stock: 5 } : item
    );
    rerender(<DinnerFlipClock listings={refreshed} nowMs={nowMs + 5000} />);
    expect(screen.getByText("Túi của cửa hàng 1A")).toBeTruthy();
    expect(screen.getByText("Túi của cửa hàng 1B")).toBeTruthy();

    // Expand all stores
    fireEvent.click(screen.getByRole("button", { name: /Xem tất cả lịch nhận/i }));
    expect(screen.getByRole("button", { name: /Cửa hàng 5/i })).toBeTruthy();
  });

  it("18: featured ticket CTA targets the active/upcoming bag synced with the clock", () => {
    const nowMs = Date.parse("2026-12-03T17:30:00+07:00");
    const listings = [
      makeListing({
        id: "target-bag-123",
        storeId: "store-target",
        store: "Quán Mục Tiêu",
        title: "Túi Mục Tiêu",
      }),
    ];

    render(<DinnerFlipClock listings={listings} nowMs={nowMs} />);

    const ctaLink = screen.getByRole("link", {
      name: /Khám phá túi|Xem trước túi|Xem chi tiết/i,
    });
    expect(ctaLink.getAttribute("href")).toContain("target-bag-123");
    expect(screen.getAllByText("Quán Mục Tiêu").length).toBeGreaterThanOrEqual(1);
  });

  it("M05.2.1: separates reservableQuantity vs futureScheduledQuantity, preserves selected store/window on collapse, and renders image fallback", () => {
    const nowMs = Date.parse("2026-12-03T15:00:00+07:00");
    const opensLaterBag = makeListing({
      id: "future-bag",
      storeId: "store-future",
      store: "Quán Mở Sau",
      image: "",
      stock: 6,
      schedule: {
        serviceDate: "2026-12-03",
        availability: "opens_later",
        reservationOpensAt: "2026-12-03T16:00:00+07:00",
        reservationClosesAt: "2026-12-03T18:45:00+07:00",
        pickupStartsAt: "2026-12-03T19:00:00+07:00",
        pickupEndsAt: "2026-12-03T21:00:00+07:00",
      },
    });

    const summary = buildPublicScheduleDirectory([opensLaterBag], nowMs);
    expect(summary.reservableQuantity).toBe(0);
    expect(summary.futureScheduledQuantity).toBe(6);

    render(<DinnerFlipClock listings={[opensLaterBag]} nowMs={nowMs} />);
    expect(screen.getByTestId("ticket-thumb-fallback")).toBeTruthy();
    expect(screen.queryByText(/sẵn sàng giữ trước/i)).toBeNull();
  });

  it("M05.2.1: keeps selected 4th store visible when collapsed to 3 stores", () => {
    const nowMs = Date.parse("2026-12-03T17:30:00+07:00");
    const stores = Array.from({ length: 5 }, (_, i) =>
      makeListing({
        id: `sel-b-${i + 1}`,
        storeId: `sel-store-${i + 1}`,
        store: `Quán Thứ ${i + 1}`,
      })
    );

    render(<DinnerFlipClock listings={stores} nowMs={nowMs} />);

    // Expand all, select 5th store, then collapse back to 3 stores
    fireEvent.click(screen.getByTestId("orange-show-all-btn"));
    fireEvent.click(screen.getByRole("button", { name: /Quán Thứ 5/i }));
    fireEvent.click(screen.getByTestId("orange-show-all-btn"));

    expect(screen.getByRole("button", { name: /Quán Thứ 5/i })).toBeTruthy();
  });

  it("InteractiveDinnerTimeline excludes expired windows by default per M05.1", () => {
    const nowMs = Date.parse("2026-12-03T21:15:00+07:00");
    const expired = makeListing({
      id: "tl-expired",
      store: "Quán Đã Kết Thúc",
      schedule: {
        serviceDate: "2026-12-03",
        availability: "open",
        reservationOpensAt: "2026-12-03T16:00:00+07:00",
        reservationClosesAt: "2026-12-03T18:45:00+07:00",
        pickupStartsAt: "2026-12-03T19:00:00+07:00",
        pickupEndsAt: "2026-12-03T21:00:00+07:00",
      },
    });
    const active = makeListing({
      id: "tl-active",
      storeId: "store-active",
      store: "Quán Đang Nhận",
      pickup: "20:00 – 22:00",
      schedule: {
        serviceDate: "2026-12-03",
        availability: "open",
        reservationOpensAt: "2026-12-03T16:00:00+07:00",
        reservationClosesAt: "2026-12-03T19:45:00+07:00",
        pickupStartsAt: "2026-12-03T20:00:00+07:00",
        pickupEndsAt: "2026-12-03T22:00:00+07:00",
      },
    });

    render(<InteractiveDinnerTimeline listings={[expired, active]} nowMs={nowMs} />);
    expect(screen.queryByText("Quán Đã Kết Thúc")).toBeNull();
    expect(screen.getByText("Quán Đang Nhận")).toBeTruthy();
  });
});
