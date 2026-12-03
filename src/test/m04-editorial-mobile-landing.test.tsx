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

describe("M04.3 Editorial Mobile Landing", () => {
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

    it("returns loading and error states when catalog is empty", () => {
      expect(deriveMobileHeroState([], [], nowOpenMs, "loading").state).toBe("loading");
      expect(deriveMobileHeroState([], [], nowOpenMs, "error").state).toBe("error");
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

    it("returns upcoming, pickup_only, and empty states based on Vietnam time", () => {
      const listings = [makeListing()];
      expect(deriveMobileHeroState(listings, listings, nowUpcomingMs, "ready").state).toBe("upcoming");
      expect(deriveMobileHeroState(listings, listings, nowPickupMs, "ready").state).toBe("pickup_only");
      expect(deriveMobileHeroState(listings, listings, nowEndedMs, "ready").state).toBe("empty");
    });
  });

  describe("SignaturePillCta & Contextual Sticky Bar", () => {
    let observerCallback: IntersectionObserverCallback | null = null;

    beforeEach(() => {
      observerCallback = null;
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
      vi.stubGlobal(
        "ResizeObserver",
        class MockResizeObserver {
          private cb: ResizeObserverCallback;
          constructor(cb: ResizeObserverCallback) {
            this.cb = cb;
          }
          observe(target: Element) {
            vi.spyOn(target, "getBoundingClientRect").mockReturnValue({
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
            this.cb([], this as unknown as ResizeObserver);
          }
          disconnect() {}
          unobserve() {}
        }
      );
    });

    it("shows sticky CTA only after primary CTA scrolls above viewport and hides when visible again", () => {
      const onClick = vi.fn();
      render(<SignaturePillCta label="Khám phá túi tối nay" onClick={onClick} />);

      expect(screen.queryByTestId("m04-sticky-cta")).toBeNull();

      act(() => {
        observerCallback?.(
          [
            {
              isIntersecting: false,
              boundingClientRect: { bottom: -12 } as DOMRectReadOnly,
            } as IntersectionObserverEntry,
          ],
          {} as IntersectionObserver
        );
      });

      expect(screen.getByTestId("m04-sticky-cta")).toBeTruthy();
      expect(
        document.documentElement.style.getPropertyValue("--vnvh-m04-sticky-clearance")
      ).toBe("68px");

      act(() => {
        observerCallback?.(
          [
            {
              isIntersecting: true,
              boundingClientRect: { bottom: 420 } as DOMRectReadOnly,
            } as IntersectionObserverEntry,
          ],
          {} as IntersectionObserver
        );
      });

      expect(screen.queryByTestId("m04-sticky-cta")).toBeNull();
    });
  });

  describe("InteractiveDinnerTimeline", () => {
    it("previews schedule in Vietnam time with start-inclusive/end-exclusive boundaries without network fetches", () => {
      const fetchSpy = vi.fn();
      vi.stubGlobal("fetch", fetchSpy);

      const listings = [
        makeListing({
          id: "b1",
          store: "Bếp A",
          schedule: {
            serviceDate: "2026-12-03",
            availability: "open",
            reservationOpensAt: "2026-12-03T16:00:00+07:00",
            reservationClosesAt: "2026-12-03T18:45:00+07:00",
            pickupStartsAt: "2026-12-03T19:00:00+07:00",
            pickupEndsAt: "2026-12-03T20:00:00+07:00",
          },
        }),
      ];

      const nowMs = Date.parse("2026-12-03T17:30:00+07:00");
      render(<InteractiveDinnerTimeline listings={listings} nowMs={nowMs} />);

      expect(screen.queryByTestId("timeline-preview-badge")).toBeNull();

      const slider = screen.getByRole("slider");
      // 19:00 -> start-inclusive -> active
      fireEvent.change(slider, { target: { value: String(19 * 60) } });
      expect(screen.getByTestId("timeline-preview-badge")).toBeTruthy();
      expect(screen.getByTestId("timeline-active-time").textContent).toBe("19:00");
      expect(screen.getByText("Đang nhận túi")).toBeTruthy();

      // 20:00 -> end-exclusive -> ended
      fireEvent.change(slider, { target: { value: String(20 * 60) } });
      expect(screen.getByText("Đã qua giờ nhận")).toBeTruthy();

      // Reset returns to live time and clears preview badge
      fireEvent.click(screen.getByTestId("timeline-reset-btn"));
      expect(screen.queryByTestId("timeline-preview-badge")).toBeNull();
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });

  describe("ThreeStepsJourney & Warm Clock CSS Scoping", () => {
    it("renders immediately revealed under prefers-reduced-motion: reduce", () => {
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
      expect(screen.getByText("Chọn bếp gần")).toBeTruthy();
      expect(screen.getByText("Giữ túi 1 chạm")).toBeTruthy();
      expect(screen.getByText("Ghé quầy đúng giờ")).toBeTruthy();
    });

    it("scopes mobile warm clock overrides without green tokens", () => {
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
