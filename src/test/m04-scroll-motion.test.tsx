import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import fs from "node:fs";
import path from "node:path";
import { useScrollRevealOnce } from "@/lib/marketplace/scroll-motion";
import { InteractiveDinnerTimeline } from "@/components/marketplace-lite/interactive-dinner-timeline";
import type { Listing } from "@/lib/marketplace/catalog";

function TestRevealBox({ bypass = false }: { bypass?: boolean }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const { phase, motionClassName } = useScrollRevealOnce(ref, { bypass });
  return (
    <div ref={ref} data-testid="reveal-box" data-phase={phase} className={motionClassName}>
      <button type="button">Focus Target</button>
    </div>
  );
}

function makeListing(id: string): Listing {
  return {
    id,
    storeId: "store-1",
    store: "Bếp Cô Ba",
    district: "Quận 1",
    category: "dinner",
    title: "Túi Cơm Tối",
    description: "Phần ăn tối",
    price: 39000,
    originalPrice: 78000,
    stock: 3,
    pickup: "19:00 – 21:00",
    image: "/placeholder.jpg",
    schedule: {
      serviceDate: "2026-12-03",
      availability: "open",
      reservationOpensAt: "2026-12-03T16:00:00+07:00",
      reservationClosesAt: "2026-12-03T18:45:00+07:00",
      pickupStartsAt: "2026-12-03T19:00:00+07:00",
      pickupEndsAt: "2026-12-03T21:00:00+07:00",
    },
  };
}

describe("M04.4 Shared Scroll Motion System", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("arms below-fold elements, reveals once on focusin, and cleans up observers on unmount", () => {
    const disconnectSpy = vi.fn();
    vi.stubGlobal(
      "IntersectionObserver",
      class MockIO {
        observe() {}
        disconnect = disconnectSpy;
        unobserve() {}
        takeRecords() {
          return [];
        }
      }
    );
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      top: 2000,
      bottom: 2200,
      left: 0,
      right: 390,
      width: 390,
      height: 200,
      x: 0,
      y: 2000,
      toJSON: () => ({}),
    });

    const { unmount } = render(<TestRevealBox />);
    const box = screen.getByTestId("reveal-box");
    expect(box.getAttribute("data-phase")).toBe("armed");
    expect(box.className).toContain("vnvh-motion-armed");

    // Keyboard focus reveals immediately without stagger delay
    act(() => {
      fireEvent.focusIn(screen.getByRole("button", { name: "Focus Target" }));
    });
    expect(box.getAttribute("data-phase")).toBe("revealed");
    expect(box.className).toContain("vnvh-motion-revealed");
    expect(box.className).toContain("vnvh-motion-focus-immediate");

    unmount();
    expect(disconnectSpy).toHaveBeenCalled();
  });

  it("reveals immediately under prefers-reduced-motion: reduce", () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockImplementation((q: string) => ({
        matches: q.includes("prefers-reduced-motion"),
        media: q,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }))
    );

    render(<TestRevealBox />);
    const box = screen.getByTestId("reveal-box");
    expect(box.getAttribute("data-phase")).toBe("revealed");
  });

  it("does not reset timeline revealed state when live listings refresh", () => {
    let ioCb: IntersectionObserverCallback | null = null;
    vi.stubGlobal(
      "IntersectionObserver",
      class MockIO {
        constructor(cb: IntersectionObserverCallback) {
          ioCb = cb;
        }
        observe() {}
        disconnect() {}
        unobserve() {}
        takeRecords() {
          return [];
        }
      }
    );
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      top: 1500,
      bottom: 1800,
      left: 0,
      right: 390,
      width: 390,
      height: 300,
      x: 0,
      y: 1500,
      toJSON: () => ({}),
    });

    const nowMs = Date.parse("2026-12-03T18:00:00+07:00");
    const { rerender } = render(
      <InteractiveDinnerTimeline listings={[makeListing("b1")]} nowMs={nowMs} />
    );

    act(() => {
      ioCb?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
    });

    const timeline = screen.getByTestId("m04-dinner-timeline");
    expect(timeline.className).toContain("vnvh-motion-revealed");

    // Inventory refresh
    rerender(
      <InteractiveDinnerTimeline
        listings={[makeListing("b1"), makeListing("b2")]}
        nowMs={nowMs + 10000}
      />
    );
    expect(timeline.className).toContain("vnvh-motion-revealed");
    expect(timeline.className).not.toContain("vnvh-motion-armed");
  });

  it("scopes all scroll motion CSS under .marketplace-shell--m04-landing", () => {
    const css = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/marketplace-lite/m04-scroll-motion.css"),
      "utf8"
    );
    expect(css).toContain(".marketplace-shell--m04-landing");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
  });
});
