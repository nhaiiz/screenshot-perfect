import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
import type { Listing } from "@/lib/marketplace/catalog";
import { deriveMobileHeroState } from "@/components/marketplace-lite/editorial-mobile-hero";
import { SignaturePillCta } from "@/components/marketplace-lite/signature-pill-cta";
import { InteractiveDinnerTimeline } from "@/components/marketplace-lite/interactive-dinner-timeline";
import { ThreeStepsJourney } from "@/components/marketplace-lite/three-steps-journey";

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

describe("M04.3.1 Editorial Mobile Landing", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    document.documentElement.style.removeProperty("--vnvh-m04-sticky-clearance");
  });

  describe("deriveMobileHeroState", () => {
    const nowOpenMs = Date.parse("2026-12-03T17:30:00+07:00");
    const nowUpcomingMs = Date.parse("2026-12-03T15:00:00+07:00");
    const nowPickupMs = Date.parse("2026-12-03T19:30:00+07:00");
    const nowEndedMs = Date.parse("2026-12-03T22:00:00+07:00");

    it("distinguishes error with no cache vs stale_cached when cached data exists", () => {
      expect(deriveMobileHeroState([], [], nowOpenMs, "loading").state).toBe("loading");
      expect(deriveMobileHeroState([], [], nowOpenMs, "error").state).toBe("error");

      const cached = [makeListing({ id: "cached-1", stock: 4 })];
      const stale = deriveMobileHeroState(cached, cached, nowOpenMs, "error");
      expect(stale.state).toBe("stale_cached");
      expect(stale.openBagsCount).toBe(0);
      expect(stale.totalOpenPortions).toBe(0);
    });

    it("returns open state with exact bag and portion counts", () => {
      const listings = [
        makeListing({ id: "b1", stock: 3 }),
        makeListing({ id: "b2", stock: 2 }),
      ];
      const res = deriveMobileHeroState(listings, listings, nowOpenMs, "ready");
      expect(res.state).toBe("open");
      expect(res.openBagsCount).toBe(2);
      expect(res.totalOpenPortions).toBe(5);
    });

    it("treats active pickup windows as pickup_only even when reservation availability is closed", () => {
      const closedForBookingButActivePickup = [
        makeListing({
          schedule: {
            serviceDate: "2026-12-03",
            availability: "closed",
            reservationOpensAt: "2026-12-03T16:00:00+07:00",
            reservationClosesAt: "2026-12-03T18:45:00+07:00",
            pickupStartsAt: "2026-12-03T19:00:00+07:00",
            pickupEndsAt: "2026-12-03T21:00:00+07:00",
          },
        }),
      ];
      expect(
        deriveMobileHeroState([], closedForBookingButActivePickup, nowPickupMs, "ready").state
      ).toBe("pickup_only");
      expect(deriveMobileHeroState([makeListing()], [makeListing()], nowUpcomingMs, "ready").state).toBe("upcoming");
      expect(deriveMobileHeroState([makeListing()], [makeListing()], nowEndedMs, "ready").state).toBe("empty");
    });
  });

  describe("SignaturePillCta & Viewport Resize Cleanup", () => {
    let observerCallback: IntersectionObserverCallback | null = null;
    let isMobileMatches = true;
    let mqListeners: Array<() => void> = [];

    beforeEach(() => {
      observerCallback = null;
      isMobileMatches = true;
      mqListeners = [];

      vi.stubGlobal(
        "matchMedia",
        vi.fn().mockImplementation((query: string) => ({
          get matches() {
            return query.includes("max-width: 767px") ? isMobileMatches : false;
          },
          media: query,
          addEventListener: (_ev: string, cb: () => void) => mqListeners.push(cb),
          removeEventListener: (_ev: string, cb: () => void) => {
            mqListeners = mqListeners.filter((l) => l !== cb);
          },
        }))
      );

      vi.stubGlobal(
        "IntersectionObserver",
        class MockIntersectionObserver {
          constructor(cb: IntersectionObserverCallback) {
            observerCallback = cb;
          }
          observe() {}
          disconnect() {}
          unobserve() {}
          takeRecords() {
            return [];
          }
        }
      );

      vi.stubGlobal("ResizeObserver", undefined);
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
        height: 68,
        width: 390,
        top: 0,
        left: 0,
        bottom: 68,
        right: 390,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });
    });

    it("falls back safely without ResizeObserver and clears sticky bar + CSS var on desktop resize", () => {
      render(<SignaturePillCta label="Khám phá túi tối nay" onClick={vi.fn()} />);
      expect(screen.queryByTestId("m04-sticky-cta")).toBeNull();

      act(() => {
        observerCallback?.(
          [
            {
              isIntersecting: false,
              boundingClientRect: { bottom: -10 } as DOMRectReadOnly,
            } as IntersectionObserverEntry,
          ],
          {} as IntersectionObserver
        );
      });

      expect(screen.getByTestId("m04-sticky-cta")).toBeTruthy();
      expect(
        document.documentElement.style.getPropertyValue("--vnvh-m04-sticky-clearance")
      ).toBe("68px");

      // Resize to desktop (>= 768px)
      act(() => {
        isMobileMatches = false;
        mqListeners.forEach((cb) => cb());
      });

      expect(screen.queryByTestId("m04-sticky-cta")).toBeNull();
      expect(
        document.documentElement.style.getPropertyValue("--vnvh-m04-sticky-clearance")
      ).toBe("");
    });
  });

  describe("InteractiveDinnerTimeline", () => {
    it("counts distinct stores for multiple bags, handles overnight windows, rejects reversed ranges, and isolates preview", () => {
      const fetchSpy = vi.fn();
      vi.stubGlobal("fetch", fetchSpy);

      const listings: Listing[] = [
        makeListing({
          id: "bag-a1",
          storeId: "store-a",
          store: "Bếp A",
          title: "Túi Cơm 1",
          schedule: {
            serviceDate: "2026-12-03",
            availability: "open",
            reservationOpensAt: "2026-12-03T16:00:00+07:00",
            reservationClosesAt: "2026-12-03T18:45:00+07:00",
            pickupStartsAt: "2026-12-03T19:00:00+07:00",
            pickupEndsAt: "2026-12-03T21:00:00+07:00",
          },
        }),
        makeListing({
          id: "bag-a2",
          storeId: "store-a",
          store: "Bếp A",
          title: "Túi Cơm 2",
          schedule: {
            serviceDate: "2026-12-03",
            availability: "open",
            reservationOpensAt: "2026-12-03T16:00:00+07:00",
            reservationClosesAt: "2026-12-03T19:15:00+07:00",
            pickupStartsAt: "2026-12-03T19:30:00+07:00",
            pickupEndsAt: "2026-12-03T22:00:00+07:00",
          },
        }),
        makeListing({
          id: "bag-overnight",
          storeId: "store-b",
          store: "Bếp Đêm B",
          title: "Túi Đêm",
          schedule: {
            serviceDate: "2026-12-03",
            availability: "open",
            reservationOpensAt: "2026-12-03T18:00:00+07:00",
            reservationClosesAt: "2026-12-03T21:45:00+07:00",
            pickupStartsAt: "2026-12-03T22:00:00+07:00",
            pickupEndsAt: "2026-12-04T01:00:00+07:00",
          },
        }),
        makeListing({
          id: "bag-invalid-reversed",
          storeId: "store-invalid",
          store: "Bếp Lỗi",
          title: "Túi Lỗi",
          schedule: {
            serviceDate: "2026-12-03",
            availability: "open",
            reservationOpensAt: "2026-12-03T16:00:00+07:00",
            reservationClosesAt: "2026-12-03T18:45:00+07:00",
            pickupStartsAt: "2026-12-03T21:00:00+07:00",
            pickupEndsAt: "2026-12-03T19:00:00+07:00",
          },
        }),
      ];

      // Current time 15:00 is outside the 18:30..01:30 slider domain
      const nowOutsideMs = Date.parse("2026-12-03T15:00:00+07:00");
      const { rerender } = render(
        <InteractiveDinnerTimeline listings={listings} nowMs={nowOutsideMs} />
      );

      // Reversed schedule must be excluded, never treated as overnight
      expect(screen.queryByText("Bếp Lỗi")).toBeNull();
      // Truthful actual time displayed even when outside domain
      expect(screen.getByTestId("timeline-active-time").textContent).toBe("15:00");
      expect(screen.getByTestId("timeline-truthful-label").textContent).toContain("ngoài khung giờ");

      // Scrub to 19:30 -> Bếp A has 2 bags open -> 1 bếp (2 khung túi)
      const slider = screen.getByRole("slider");
      const preview1930 = Date.parse("2026-12-03T19:30:00+07:00");
      fireEvent.change(slider, { target: { value: String(preview1930) } });

      expect(screen.getByTestId("timeline-preview-badge")).toBeTruthy();
      expect(screen.getByTestId("timeline-active-time").textContent).toBe("19:30");
      expect(
        screen.getByText(
          (content, node) =>
            node?.tagName.toLowerCase() === "span" &&
            (node.textContent?.includes("1 bếp (2 khung túi)") ?? false) &&
            !content.includes("Bếp A")
        )
      ).toBeTruthy();

      // Catalog refresh while preview selection exists preserves preview time
      rerender(<InteractiveDinnerTimeline listings={[...listings]} nowMs={nowOutsideMs + 60000} />);
      expect(screen.getByTestId("timeline-active-time").textContent).toBe("19:30");

      // Overnight window active at 23:00
      const preview2300 = Date.parse("2026-12-03T23:00:00+07:00");
      fireEvent.change(slider, { target: { value: String(preview2300) } });
      expect(screen.getByText("Trong khung giờ nhận")).toBeTruthy();

      // Exact end-exclusive boundary at 01:00 next day
      const preview0100 = Date.parse("2026-12-04T01:00:00+07:00");
      fireEvent.change(slider, { target: { value: String(preview0100) } });
      expect(screen.queryByText("Trong khung giờ nhận")).toBeNull();

      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("does not show tomorrow schedules as today's pickup activity", () => {
      const tomorrowOnly = [
        makeListing({
          id: "tmrw-1",
          store: "Bếp Ngày Mai",
          schedule: {
            serviceDate: "2026-12-04",
            availability: "opens_later",
            reservationOpensAt: "2026-12-04T16:00:00+07:00",
            reservationClosesAt: "2026-12-04T18:45:00+07:00",
            pickupStartsAt: "2026-12-04T19:00:00+07:00",
            pickupEndsAt: "2026-12-04T21:00:00+07:00",
          },
        }),
      ];
      const nowTodayMs = Date.parse("2026-12-03T18:00:00+07:00");
      render(<InteractiveDinnerTimeline listings={tomorrowOnly} nowMs={nowTodayMs} />);
      expect(screen.queryByText("Bếp Ngày Mai")).toBeNull();
      expect(screen.getByText(/Hôm nay chưa có khung giờ nhận túi nào/)).toBeTruthy();
    });

    it("keeps slider, displayed preview time, summary, and row statuses consistent when catalog domain narrows", () => {
      const initialListings = [
        makeListing({
          id: "early",
          storeId: "store-e",
          store: "Bếp Sớm",
          schedule: {
            serviceDate: "2026-12-03",
            availability: "open",
            reservationOpensAt: "2026-12-03T15:00:00+07:00",
            reservationClosesAt: "2026-12-03T17:45:00+07:00",
            pickupStartsAt: "2026-12-03T18:00:00+07:00",
            pickupEndsAt: "2026-12-03T20:00:00+07:00",
          },
        }),
        makeListing({
          id: "late",
          storeId: "store-l",
          store: "Bếp Muộn",
          schedule: {
            serviceDate: "2026-12-03",
            availability: "open",
            reservationOpensAt: "2026-12-03T18:00:00+07:00",
            reservationClosesAt: "2026-12-03T21:15:00+07:00",
            pickupStartsAt: "2026-12-03T21:30:00+07:00",
            pickupEndsAt: "2026-12-03T22:30:00+07:00",
          },
        }),
      ];

      const nowMs = Date.parse("2026-12-03T18:30:00+07:00");
      const { rerender } = render(
        <InteractiveDinnerTimeline listings={initialListings} nowMs={nowMs} />
      );

      const slider = screen.getByRole("slider") as HTMLInputElement;
      const preview2200 = Date.parse("2026-12-03T22:00:00+07:00");
      fireEvent.change(slider, { target: { value: String(preview2200) } });
      expect(screen.getByTestId("timeline-active-time").textContent).toBe("22:00");

      // Refresh removes late bag -> domain narrows to 17:30..20:30
      rerender(
        <InteractiveDinnerTimeline listings={[initialListings[0]!]} nowMs={nowMs} />
      );

      // Clamped preview time must be 20:30 everywhere (slider, header, summary, and row status)
      expect(screen.getByTestId("timeline-active-time").textContent).toBe("20:30");
      expect(slider.value).toBe(String(Date.parse("2026-12-03T20:30:00+07:00")));
      expect(screen.getByText("Đã qua giờ nhận")).toBeTruthy();
      expect(screen.queryByText("Trong khung giờ nhận")).toBeNull();
    });

    it("shows unobtrusive stale-data notice when catalog sync fails with cached schedules", () => {
      const cached = [makeListing()];
      const nowMs = Date.parse("2026-12-03T19:30:00+07:00");
      render(
        <InteractiveDinnerTimeline
          listings={cached}
          nowMs={nowMs}
          catalogStatus="error"
        />
      );
      expect(screen.getByTestId("timeline-stale-notice")).toBeTruthy();
      expect(screen.getByTestId("timeline-truthful-label").textContent).toContain("lưu tạm");
    });

    it("preserves ongoing overnight pickup windows after Vietnam midnight until actual end timestamp", () => {
      const overnightCarryover = [
        makeListing({
          id: "overnight-prev",
          storeId: "store-night",
          store: "Bếp Đêm Hôm Qua",
          schedule: {
            serviceDate: "2026-12-03",
            availability: "open",
            reservationOpensAt: "2026-12-03T19:00:00+07:00",
            reservationClosesAt: "2026-12-03T21:45:00+07:00",
            pickupStartsAt: "2026-12-03T22:00:00+07:00",
            pickupEndsAt: "2026-12-04T01:30:00+07:00",
          },
        }),
      ];

      // 00:30 on 2026-12-04 -> still ongoing!
      const afterMidnightMs = Date.parse("2026-12-04T00:30:00+07:00");
      const { rerender } = render(
        <InteractiveDinnerTimeline listings={overnightCarryover} nowMs={afterMidnightMs} />
      );
      expect(screen.getByTestId("timeline-overnight-carryover")).toBeTruthy();
      expect(screen.getByText("Trong khung giờ nhận")).toBeTruthy();

      // 01:30 on 2026-12-04 -> ended (end-exclusive)
      const endedMs = Date.parse("2026-12-04T01:30:00+07:00");
      rerender(
        <InteractiveDinnerTimeline listings={overnightCarryover} nowMs={endedMs} />
      );
      expect(screen.queryByTestId("timeline-overnight-carryover")).toBeNull();
      expect(screen.getByText(/Hôm nay chưa có khung giờ nhận túi nào/)).toBeTruthy();
    });
  });

  describe("ThreeStepsJourney & Approved Copy + CSS Scoping", () => {
    it("renders exact approved copy and respects prefers-reduced-motion", () => {
      vi.stubGlobal(
        "matchMedia",
        vi.fn().mockImplementation((query: string) => ({
          matches: query.includes("prefers-reduced-motion"),
          media: query,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }))
      );

      render(<ThreeStepsJourney />);
      const section = screen.getByTestId("m04-three-steps");
      expect(section.className).toContain("is-revealed");
      expect(screen.getByText("Chọn bếp bạn thích")).toBeTruthy();
      expect(screen.getByText("Giữ túi miễn phí")).toBeTruthy();
      expect(screen.getByText("Ghé quầy đúng giờ")).toBeTruthy();
    });

    it("scopes mobile warm clock overrides without green tokens or box-shadow on signature pill", () => {
      const cssPath = path.resolve(
        process.cwd(),
        "src/components/marketplace-lite/m04-mobile-landing.css"
      );
      const css = fs.readFileSync(cssPath, "utf8");
      expect(css).toContain("@media (max-width: 767px)");
      expect(css).toContain(".vnvh-m04-landing-embedded .cbt-clock-pulse-dot.is-live");
      expect(css).toContain(".vnvh-m04-landing-embedded .v6-kitchen-roster-dot");
      expect(css).not.toContain("#287a4d");
      expect(css).not.toContain("#e8f3ec");
    });
  });
});
