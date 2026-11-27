import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("@tanstack/react-router");
  return {
    ...actual,
    Link: ({
      to,
      params,
      search: _search,
      hash: _hash,
      resetScroll: _resetScroll,
      children,
      className,
      onClick,
      ...props
    }: any) => {
      const resolvedHref =
        typeof to === "string" && params?.id
          ? to.replace("$id", params.id)
          : typeof to === "string"
            ? to
            : "#";
      return (
        <a href={resolvedHref} className={className} onClick={onClick} {...props}>
          {children}
        </a>
      );
    },
    useNavigate: () => vi.fn(),
    useLocation: () => ({ pathname: "/bags/bag-1", search: { from: "/explore" } }),
  };
});

vi.mock("@/lib/analytics/posthog", () => ({
  trackAnalyticsEvent: vi.fn(),
}));

import { trackAnalyticsEvent } from "@/lib/analytics/posthog";
import { catalog } from "@/lib/marketplace/catalog";
import type { CheckoutBag } from "@/lib/marketplace/checkout";
import * as cacheModule from "@/lib/marketplace/public-catalog-cache";
import { seedPublicBagPreview } from "@/lib/marketplace/public-catalog-cache";
import { transitionBridge } from "@/lib/marketplace/transition-bridge";
import { ProductDetail } from "./product-detail";

const bag1 = catalog[0]!;
const bag2 = catalog[1]!;
const OPEN_WINDOW_NOW_MS = new Date("2026-11-26T05:00:00Z").getTime(); // 12:00 ICT — before 17:45 ICT cutoff

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeAuthoritativeBag(bag = bag1, overrides: Partial<CheckoutBag> = {}): CheckoutBag {
  return {
    id: bag.id,
    storeId: bag.storeId,
    storeName: bag.store,
    storeAddress: bag.district,
    title: bag.title,
    description: bag.description,
    category: bag.category,
    originalPrice: bag.originalPrice,
    rescuePrice: bag.price,
    stock: bag.stock,
    activeDate: "2026-11-26",
    availability: "open",
    opensAt: "2026-11-26T09:00:00+07:00",
    closesAt: "2026-11-26T23:59:00+07:00",
    pickupStartsAt: "2026-11-26T18:00:00+07:00",
    pickupEndsAt: "2026-11-26T23:59:00+07:00",
    pickupWindow: "18:00 – 23:59",
    imageUrl: bag.image,
    ...overrides,
  };
}

describe("ProductDetail instant transition & authoritative reservation safety", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(Date, "now").mockReturnValue(OPEN_WINDOW_NOW_MS);
    transitionBridge.cleanup();
    vi.mocked(trackAnalyticsEvent).mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    transitionBridge.cleanup();
  });

  it("renders destination hero immediately and registers transition before slow API responds, while keeping reservation locked", async () => {
    const deferred = createDeferred<CheckoutBag | null>();
    vi.spyOn(cacheModule, "fetchAuthoritativeBagDetail").mockReturnValue(deferred.promise);

    const preview = seedPublicBagPreview(bag1);
    const sourceEl = document.createElement("div");
    sourceEl.getBoundingClientRect = () => ({
      top: 100,
      left: 50,
      width: 300,
      height: 240,
      bottom: 340,
      right: 350,
      x: 50,
      y: 100,
      toJSON: () => {},
    });
    document.body.appendChild(sourceEl);

    transitionBridge.start(bag1.id, bag1.image, sourceEl, () => {}, {
      originRoute: "/explore",
      seedBag: preview,
    });
    const regSpy = vi.spyOn(transitionBridge, "registerDestination");

    render(<ProductDetail bagId={bag1.id} />);

    // Frame-0 destination image and layout rendered immediately without waiting for network
    expect(regSpy).toHaveBeenCalledTimes(1);
    expect(regSpy.mock.calls[0]?.[0]).toBe(bag1.id);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(bag1.title);
    expect(screen.queryByText(/Đang tải thông tin phần ăn/i)).toBeNull();

    // INVARIANT: reservation CTAs must stay strictly disabled until authoritative server resolves
    const disabledBtns = screen.getAllByRole("button", { name: /Đang xác nhận suất thực tế/i });
    expect(disabledBtns.length).toBe(2); // desktop primary + mobile bottom bar
    for (const btn of disabledBtns) expect(btn).toBeDisabled();
    expect(document.querySelector("a[href^='/reserve/']")).toBeNull();
    expect(trackAnalyticsEvent).not.toHaveBeenCalled();

    // Authoritative response arrives with updated stock -> unlocks CTA & tracks view once
    deferred.resolve(makeAuthoritativeBag(bag1, { stock: 2 }));

    await waitFor(() => {
      expect(document.querySelectorAll("a[href^='/reserve/']").length).toBe(2);
    });
    expect(screen.getByText("Còn 2 phần")).toBeInTheDocument();
    expect(trackAnalyticsEvent).toHaveBeenCalledWith(
      "bag_view",
      expect.objectContaining({ bag_id: bag1.id, availability: "in_stock" })
    );
  });

  it("handles authoritative API failure cleanly without zombie overlays and unlocks upon retry", async () => {
    const fetchSpy = vi
      .spyOn(cacheModule, "fetchAuthoritativeBagDetail")
      .mockRejectedValueOnce(new Error("CATALOG_UNAVAILABLE"))
      .mockResolvedValueOnce(makeAuthoritativeBag(bag1, { stock: 3 }));

    seedPublicBagPreview(bag1);
    render(<ProductDetail bagId={bag1.id} />);

    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(transitionBridge.getOverlayCount()).toBe(0);
    expect(document.querySelector("a[href^='/reserve/']")).toBeNull();

    const blockedBtns = screen.getAllByRole("button", {
      name: /Chưa xác nhận được trạng thái/i,
    });
    for (const btn of blockedBtns) expect(btn).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /Thử lại/i }));
    await waitFor(() => {
      expect(document.querySelectorAll("a[href^='/reserve/']").length).toBe(2);
    });
    expect(fetchSpy).toHaveBeenLastCalledWith(
      bag1.id,
      expect.objectContaining({ preferPrefetched: false })
    );
  });

  it("rejects stale responses and cleans up mismatched bridge state during rapid product switching", async () => {
    const slowBag1 = createDeferred<CheckoutBag | null>();
    const fastBag2 = createDeferred<CheckoutBag | null>();

    vi.spyOn(cacheModule, "fetchAuthoritativeBagDetail")
      .mockReturnValueOnce(slowBag1.promise)
      .mockReturnValueOnce(fastBag2.promise);

    seedPublicBagPreview(bag1);
    seedPublicBagPreview(bag2);

    const { rerender } = render(<ProductDetail bagId={bag1.id} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(bag1.title);

    // Switch rapidly to bag 2
    rerender(<ProductDetail bagId={bag2.id} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(bag2.title);
    expect(transitionBridge.getOverlayCount()).toBe(0);

    fastBag2.resolve(makeAuthoritativeBag(bag2, { stock: 1 }));
    await waitFor(() => expect(screen.getByText("Còn 1 phần")).toBeInTheDocument());

    // Resolve stale bag 1 late -> must NOT overwrite bag 2
    slowBag1.resolve(makeAuthoritativeBag(bag1, { stock: 9 }));
    await Promise.resolve();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(bag2.title);
    expect(screen.queryByText("Còn 9 phần")).toBeNull();
  });

  it("renders a predictable direct-entry loading shell and recoverable 503 error state when no preview exists", async () => {
    const deferred = createDeferred<CheckoutBag | null>();
    vi.spyOn(cacheModule, "fetchAuthoritativeBagDetail").mockReturnValueOnce(deferred.promise);

    render(<ProductDetail bagId={bag1.id} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Đang tải thông tin phần ăn…");
    expect(screen.getByRole("button", { name: /Đang xác nhận suất thực tế/i })).toBeDisabled();

    deferred.reject(new Error("CATALOG_UNAVAILABLE"));
    await waitFor(() => {
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
        "Chưa thể tải thông tin phần ăn"
      );
    });
    expect(screen.getByRole("button", { name: /Thử lại/i })).toBeEnabled();
  });

  it("locks and evicts open cached detail view when tab refocus revalidation discovers deactivated partner", async () => {
    const t0 = OPEN_WINDOW_NOW_MS;
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(t0);

    const fetchSpy = vi
      .spyOn(cacheModule, "fetchAuthoritativeBagDetail")
      .mockResolvedValueOnce(makeAuthoritativeBag(bag1, { stock: 3 }))
      .mockResolvedValueOnce(null);

    seedPublicBagPreview(bag1);
    render(<ProductDetail bagId={bag1.id} />);

    await waitFor(() => {
      expect(document.querySelectorAll("a[href^='/reserve/']").length).toBe(2);
    });

    // Advance Date.now beyond 5s throttle and trigger focus -> server returns null (partner INACTIVE)
    nowSpy.mockReturnValue(t0 + 6000);
    fireEvent(window, new Event("focus"));

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: /Túi phần ăn này hiện không còn mở công khai/i }),
      ).toBeInTheDocument();
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(document.querySelector("a[href^='/reserve/']")).toBeNull();
  });
});
