import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  Banknote,
  Check,
  ChevronDown,
  Clock3,
  Heart,
  Leaf,
  RefreshCw,
  Share2,
  Ticket,
  UtensilsCrossed,
} from "lucide-react";
import { toast } from "sonner";
import gsap from "gsap";

import { categories, formatPrice } from "@/lib/marketplace/catalog";
import type { DailyRescueBagItem } from "@/lib/marketplace/contracts";
import { trackEvent } from "@/lib/marketplace/events";
import { trackAnalyticsEvent } from "@/lib/analytics/posthog";
import { transitionBridge } from "@/lib/marketplace/transition-bridge";
import { getCategoryFallbackImage, markImageUrlFailed } from "@/lib/marketplace/bag-image-resolver";
import {
  availabilityMessage,
  formatVietnamDate,
  formatVietnamTime,
  formatVietnamTimeRange,
  isBagReservable,
  resolveBagEffectiveAvailability,
  type CheckoutBag,
} from "@/lib/marketplace/checkout";
import {
  fetchAuthoritativeBagDetail,
  getPublicBagPreview,
} from "@/lib/marketplace/public-catalog-cache";
import { useLiveClock } from "@/lib/marketplace/use-live-clock";
import { BagScheduleTimeline } from "./bag-schedule-timeline";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

interface ProductDetailProps {
  bagId: string;
}

function minimalDetailCtaLabel(bag: CheckoutBag, nowMs: number): string {
  const effectiveAvailability = resolveBagEffectiveAvailability(bag, nowMs);
  if (effectiveAvailability === "open" && bag.stock > 0) return "Giữ túi ngay";
  if (effectiveAvailability === "sold_out" || (effectiveAvailability === "open" && bag.stock <= 0)) {
    return "Đã hết túi";
  }
  if (effectiveAvailability === "opens_later") {
    const time = formatVietnamTime(bag.opensAt);
    return time ? `Mở lúc ${time}` : "Chưa đến giờ giữ túi";
  }
  if (effectiveAvailability === "paused") return "Tạm ngừng nhận đặt";
  if (effectiveAvailability === "closed") return "Đã kết thúc nhận đặt";
  return "Chưa công bố lịch nhận";
}

function DetailHeaderSkeleton({
  originPath,
  originStoreId,
}: {
  originPath: string;
  originStoreId?: string | undefined;
}) {
  return (
    <header className="sticky top-0 z-30 border-b border-[#E8E8E8] bg-[#FFFFFF]/96 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-3 sm:px-6 lg:px-12">
        <Link
          to={originPath}
          {...(originPath === "/explore" && originStoreId
            ? { search: { store_id: originStoreId } }
            : {})}
          onClick={() => {
            if (originPath === "/explore") {
              trackAnalyticsEvent("explore_cta_click", { entry_point: "detail_back" });
            }
          }}
          className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 text-xs font-semibold text-[#182420] hover:text-[#C3441B]"
        >
          <ArrowLeft size={15} aria-hidden="true" />
          <span className="hidden sm:inline">Khám phá túi</span>
          <span className="sm:hidden">Quay lại</span>
        </Link>
        <Link
          to="/"
          className="truncate font-display text-base font-bold tracking-[-0.02em] text-[#182420] sm:text-lg"
        >
          Vừa Ngon Vừa Hời
        </Link>
        <Link
          to="/my-reservations"
          className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-[10px] border border-[#E8E8E8] px-2.5 py-1.5 text-xs font-semibold text-[#182420] hover:border-[#FF884D] hover:text-[#C3441B]"
        >
          <Ticket size={14} aria-hidden="true" />
          <span>Vé của tôi</span>
        </Link>
      </div>
    </header>
  );
}

export function ProductDetail({ bagId }: ProductDetailProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const [liked, setLiked] = useState(false);
  const [openSection, setOpenSection] = useState<string | null>("story");
  const [attempt, setAttempt] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const heroImageRef = useRef<HTMLImageElement | null>(null);
  const heroContainerRef = useRef<HTMLDivElement>(null);
  const leftNarrativeRef = useRef<HTMLDivElement>(null);
  const rightPurchasingRef = useRef<HTMLDivElement>(null);
  const stickyBarRef = useRef<HTMLDivElement>(null);
  const [stickyBarHeight, setStickyBarHeight] = useState(0);
  const requestSeqRef = useRef(0);
  const lastRevalidateAtRef = useRef(0);
  const knownStoreIdRef = useRef<string | undefined>(undefined);

  const previewBag = useMemo<CheckoutBag | null>(() => {
    return transitionBridge.getSeedBag(bagId) ?? getPublicBagPreview(bagId);
  }, [bagId]);

  const activeBridgeImage = transitionBridge.getActiveImageUrl(bagId);

  const [live, setLive] = useState<{
    id: string;
    data: CheckoutBag | null;
    error?: boolean;
  }>();

  knownStoreIdRef.current = live?.data?.storeId ?? previewBag?.storeId;

  useEffect(() => {
    const controller = new AbortController();
    const seq = ++requestSeqRef.current;
    setLive(undefined);

    void fetchAuthoritativeBagDetail(bagId, {
      knownStoreId: previewBag?.storeId,
      signal: controller.signal,
      preferPrefetched: attempt === 0,
    })
      .then((data) => {
        if (!controller.signal.aborted && requestSeqRef.current === seq) {
          lastRevalidateAtRef.current = Date.now();
          setLive({ id: bagId, data });
        }
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (!controller.signal.aborted && requestSeqRef.current === seq) {
          setLive({ id: bagId, data: null, error: true });
        }
      });

    return () => controller.abort();
  }, [bagId, attempt, previewBag?.storeId]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    let activeController: AbortController | null = null;

    const triggerRevalidate = () => {
      if (document.visibilityState === "hidden") return;
      const now = Date.now();
      if (now - lastRevalidateAtRef.current < 5000) return;
      lastRevalidateAtRef.current = now;

      activeController?.abort();
      const controller = new AbortController();
      activeController = controller;
      const seq = ++requestSeqRef.current;

      void fetchAuthoritativeBagDetail(bagId, {
        knownStoreId: knownStoreIdRef.current,
        signal: controller.signal,
        preferPrefetched: false,
      })
        .then((data) => {
          if (!controller.signal.aborted && requestSeqRef.current === seq) {
            lastRevalidateAtRef.current = Date.now();
            setLive({ id: bagId, data });
          }
        })
        .catch((err) => {
          if (err instanceof DOMException && err.name === "AbortError") return;
          if (!controller.signal.aborted && requestSeqRef.current === seq) {
            setLive({ id: bagId, data: null, error: true });
          }
        });
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        triggerRevalidate();
      }
    };

    window.addEventListener("focus", triggerRevalidate);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("focus", triggerRevalidate);
      document.removeEventListener("visibilitychange", handleVisibility);
      activeController?.abort();
    };
  }, [bagId]);

  const isAuthoritativeResolved = live?.id === bagId;
  const authoritativeDetails =
    isAuthoritativeResolved && !live.error ? live.data : null;
  const isNotFound = isAuthoritativeResolved && !live.error && live.data === null;
  const isAuthoritativeError = isAuthoritativeResolved && Boolean(live.error);

  // Authoritative server details replace display-only preview as soon as resolved.
  // While loading or errored on a preview-seeded visit, preserve layout stability without allowing reservations.
  const displayDetails = authoritativeDetails ?? (isNotFound ? null : previewBag);

  const bag = useMemo<DailyRescueBagItem | undefined>(() => {
    if (!displayDetails) return undefined;
    return {
      ...displayDetails,
      description: displayDetails.description,
      storeDistrict: displayDetails.storeAddress,
      initialStock: displayDetails.stock,
      status: displayDetails.stock === 0 ? "sold_out" : "published",
      allergens: ["Thông tin thành phần chi tiết được xác nhận trực tiếp tại cửa hàng"],
    };
  }, [displayDetails]);

  const hasHeroDestination = Boolean(bag || activeBridgeImage);
  const nowMs = useLiveClock();

  // INVARIANT (Mục #5): Only authoritative server responses unlock reservation actions.
  const canReserve = Boolean(
    authoritativeDetails && isBagReservable(authoritativeDetails, nowMs)
  );

  // Deduplicated PostHog & internal tracking strictly after authoritative resolution
  const hasTrackedBagViewRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      authoritativeDetails &&
      hasTrackedBagViewRef.current !== authoritativeDetails.id
    ) {
      hasTrackedBagViewRef.current = authoritativeDetails.id;
      trackAnalyticsEvent("bag_view", {
        bag_id: authoritativeDetails.id,
        store_id: authoritativeDetails.storeId,
        category: authoritativeDetails.category,
        availability: authoritativeDetails.stock > 0 ? "in_stock" : "sold_out",
      });
      trackEvent("view_item", {
        bagId: authoritativeDetails.id,
        bagTitle: authoritativeDetails.title,
        price: authoritativeDetails.rescuePrice,
        storeId: authoritativeDetails.storeId,
      });
    }
  }, [authoritativeDetails]);

  const lastReserveClickTimeRef = useRef<number>(0);
  const handleReserveClick = (placement: "detail_primary" | "detail_sticky") => {
    if (!authoritativeDetails || !canReserve) return;
    const now = Date.now();
    if (now - lastReserveClickTimeRef.current < 600) {
      return;
    }
    lastReserveClickTimeRef.current = now;

    trackAnalyticsEvent("reserve_click", {
      bag_id: authoritativeDetails.id,
      store_id: authoritativeDetails.storeId,
      placement,
      category: authoritativeDetails.category,
    });
  };

  // Synchronous pre-paint transition registration using immediately mounted hero destination geometry
  useIsomorphicLayoutEffect(() => {
    if (typeof window === "undefined") return;

    const activeBagId = transitionBridge.getActiveBagId();
    if (activeBagId && activeBagId.toLowerCase() !== bagId.toLowerCase()) {
      transitionBridge.cleanup();
    }

    const destEl = heroContainerRef.current ?? heroImageRef.current;
    if (!destEl || !hasHeroDestination) return;

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (prefersReducedMotion) {
      if (transitionBridge.isActive(bagId)) {
        transitionBridge.cleanup();
      }
      destEl.style.visibility = "visible";
      destEl.style.opacity = "1";
      return;
    }

    if (transitionBridge.isActive(bagId)) {
      transitionBridge.registerDestination(bagId, destEl);
    }
  }, [bagId, hasHeroDestination]);

  // Clean up dangling overlay if detail lookup proves 404/error before any preview mounted
  useEffect(() => {
    if ((isNotFound || (isAuthoritativeError && !hasHeroDestination)) && transitionBridge.isActive(bagId)) {
      transitionBridge.cleanup();
    }
  }, [bagId, isNotFound, isAuthoritativeError, hasHeroDestination]);

  useEffect(() => {
    const el = stickyBarRef.current;
    if (!el || typeof window === "undefined") return;
    const updateHeight = () => {
      setStickyBarHeight(el.offsetHeight || 0);
    };
    updateHeight();
    if (typeof ResizeObserver === "function") {
      const observer = new ResizeObserver(updateHeight);
      observer.observe(el);
      return () => observer.disconnect();
    }
    window.addEventListener("resize", updateHeight);
    return () => window.removeEventListener("resize", updateHeight);
  }, [bagId, isAuthoritativeResolved, isAuthoritativeError, hasHeroDestination]);

  // Subtle non-blocking entrance choreography for left/right context columns (never delays photo transition)
  useEffect(() => {
    if (typeof window === "undefined" || !containerRef.current || !hasHeroDestination) {
      return;
    }
    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (prefersReducedMotion) return;

    const isSharedActive = transitionBridge.isActive(bagId);
    const ctx = gsap.context(() => {
      if (!isSharedActive && heroContainerRef.current) {
        gsap.fromTo(
          heroContainerRef.current,
          { opacity: 0.72, scale: 0.98 },
          { opacity: 1, scale: 1, duration: 0.36, ease: "power2.out" }
        );
      }
      if (leftNarrativeRef.current) {
        gsap.fromTo(
          leftNarrativeRef.current.children,
          { opacity: 0.65, y: 10 },
          { opacity: 1, y: 0, duration: 0.34, stagger: 0.04, ease: "power2.out" }
        );
      }
      if (rightPurchasingRef.current) {
        gsap.fromTo(
          rightPurchasingRef.current.children,
          { opacity: 0.65, y: 10 },
          { opacity: 1, y: 0, duration: 0.34, stagger: 0.04, ease: "power2.out" }
        );
      }
    }, containerRef);

    return () => {
      ctx.revert();
    };
  }, [bagId, hasHeroDestination]);

  const searchObj = (location.search as { from?: string; store_id?: string } | undefined) ?? {};
  const rawOrigin = searchObj.from || transitionBridge.getOriginRoute() || "/";
  const [rawOriginPath, rawOriginQuery = ""] = rawOrigin.split("?");
  const originPath = rawOriginPath || "/";
  const originStoreId =
    searchObj.store_id || new URLSearchParams(rawOriginQuery).get("store_id") || undefined;

  // Not found OR direct cold error without preview data
  if (isNotFound || (isAuthoritativeError && !displayDetails && !activeBridgeImage)) {
    return (
      <div className="min-h-screen bg-[#FFFFFF] font-sans text-[#182420]">
        <DetailHeaderSkeleton originPath={originPath} originStoreId={originStoreId} />

        <main className="mx-auto flex max-w-lg flex-col items-center px-6 py-20 text-center">
          <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-[16px] border border-[#FFD9C2] bg-[#FFF0E6] text-[#C3441B]">
            {isAuthoritativeError ? (
              <Leaf size={22} aria-hidden="true" />
            ) : (
              <UtensilsCrossed size={22} aria-hidden="true" />
            )}
          </div>

          <h1 className="font-display text-3xl font-bold tracking-[-0.02em] text-[#182420]">
            {isAuthoritativeError
              ? "Chưa thể tải thông tin phần ăn"
              : "Túi phần ăn này hiện không còn mở công khai"}
          </h1>

          <p className="mt-3 max-w-md text-sm leading-relaxed text-[#54625E]">
            {isAuthoritativeError
              ? "Kết nối đến máy chủ tạm thời bị gián đoạn. Vui lòng thử tải lại trang hoặc xem các phần ăn khác."
              : "Liên kết có thể không đúng, suất ăn đã đóng hoặc cửa hàng đối tác đang tạm ngừng hiển thị công khai."}
          </p>

          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            {isAuthoritativeError && (
              <button
                type="button"
                onClick={() => setAttempt((n) => n + 1)}
                className="inline-flex min-h-[46px] cursor-pointer items-center gap-2 rounded-[12px] bg-[#C3441B] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#A63612]"
              >
                <RefreshCw size={15} aria-hidden="true" />
                <span>Thử lại</span>
              </button>
            )}
            <Link
              to="/explore"
              {...(originStoreId ? { search: { store_id: originStoreId } } : {})}
              className="inline-flex min-h-[46px] items-center gap-2 rounded-[12px] bg-[#C3441B] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#A63612]"
            >
              <span>Khám phá các túi hôm nay</span>
            </Link>
            <Link
              to="/"
              className="inline-flex min-h-[46px] items-center rounded-[12px] border border-[#D4D8D6] bg-white px-5 py-2.5 text-sm font-semibold text-[#182420] hover:bg-[#FFF0E6]"
            >
              Về trang chủ
            </Link>
          </div>
        </main>
      </div>
    );
  }

  // Stable direct-entry loading shell preserving exact destination geometry (rounded-[20px])
  if (!bag || !displayDetails) {
    return (
      <div
        ref={containerRef}
        className="min-h-screen bg-[#FFFFFF] font-sans text-[#182420] antialiased"
      >
        <DetailHeaderSkeleton originPath={originPath} originStoreId={originStoreId} />

        <main className="mx-auto max-w-7xl px-4 pt-8 pb-28 sm:px-6 lg:px-12 lg:pt-12 lg:pb-24">
          <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-10">
            <div className="order-2 space-y-4 text-left lg:order-1 lg:col-span-3">
              <div className="h-4 w-32 rounded bg-[#E8E8E8]" aria-hidden="true" />
              <h1 className="font-display text-3xl leading-[1.12] font-bold tracking-[-0.02em] text-[#182420]">
                Đang tải thông tin phần ăn…
              </h1>
              <p className="text-[14.5px] leading-relaxed text-[#54625E]">
                Đang đồng bộ khung giờ nhận và số lượng khả dụng từ cửa hàng đối tác.
              </p>
            </div>

            <div className="relative order-1 flex flex-col items-center justify-center py-2 lg:order-2 lg:col-span-5 lg:py-4">
              <div
                ref={heroContainerRef}
                className="relative z-10 flex aspect-[4/3] w-full max-w-[460px] items-center justify-center overflow-hidden rounded-[20px] border border-[#E8E8E8] bg-[#F7F8F7]"
              >
                {activeBridgeImage ? (
                  <img
                    ref={heroImageRef}
                    src={activeBridgeImage}
                    alt="Phần ăn đang tải"
                    fetchPriority="high"
                    className="h-full w-full rounded-[20px] object-cover"
                    onError={(e) => {
                      markImageUrlFailed(activeBridgeImage);
                      if (displayDetails) {
                        e.currentTarget.src = getCategoryFallbackImage(displayDetails.category);
                      }
                    }}
                  />
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center rounded-[20px] text-[#54625E]">
                    <RefreshCw size={24} className="animate-spin text-[#E55A2B]" aria-hidden="true" />
                  </div>
                )}
              </div>
            </div>

            <div className="order-3 text-left lg:col-span-4">
              <div className="space-y-5 rounded-[20px] border border-[#E8E8E8] bg-[#F7F8F7] p-6">
                <div className="space-y-2">
                  <div className="h-3.5 w-28 rounded bg-[#E8E8E8]" aria-hidden="true" />
                  <div className="h-9 w-36 rounded bg-[#E8E8E8]" aria-hidden="true" />
                </div>
                <div className="space-y-3 border-y border-[#E8E8E8] py-4">
                  <div className="h-4 w-full rounded bg-[#E8E8E8]" aria-hidden="true" />
                  <div className="h-4 w-4/5 rounded bg-[#E8E8E8]" aria-hidden="true" />
                </div>
                <button
                  disabled
                  type="button"
                  className="min-h-[48px] w-full cursor-not-allowed rounded-[12px] border border-[#E8E8E8] bg-[#FFFFFF] px-5 py-3.5 text-[13.5px] font-semibold text-[#54625E]"
                >
                  Đang xác nhận suất thực tế…
                </button>
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const savings = Math.max(0, bag.originalPrice - bag.rescuePrice);
  const effectiveAvailability = resolveBagEffectiveAvailability(displayDetails, nowMs);
  const isSoldOut = bag.stock <= 0 || effectiveAvailability === "sold_out";
  const ctaLabel = isAuthoritativeError
    ? "Chưa xác nhận được trạng thái"
    : !isAuthoritativeResolved
      ? "Đang xác nhận suất thực tế…"
      : minimalDetailCtaLabel(displayDetails, nowMs);
  const cleanPickupTimeRange =
    formatVietnamTimeRange(displayDetails.pickupStartsAt, displayDetails.pickupEndsAt) ||
    bag.pickupWindow;
  const cleanActiveDate = formatVietnamDate(bag.activeDate) || "Hôm nay";
  const categoryNameVi = categories[bag.category] ?? "Bữa tối";

  const handleBack = (e: React.MouseEvent) => {
    const heroEl = heroContainerRef.current ?? heroImageRef.current;
    if (heroEl && bag) {
      e.preventDefault();
      transitionBridge.startReverse(
        bag.id,
        bag.imageUrl,
        heroEl,
        () => {
          if (originPath === "/") {
            void navigate({
              to: originPath,
              search: { bag: bag.id },
              hash: "dinner-edition",
              resetScroll: false,
            });
          } else if (originPath === "/explore" && originStoreId) {
            void navigate({
              to: "/explore",
              search: { bag: bag.id, store_id: originStoreId },
              resetScroll: false,
            });
          } else {
            void navigate({
              to: originPath,
              search: { bag: bag.id },
              resetScroll: false,
            });
          }
        },
        { originRoute: rawOrigin, seedBag: displayDetails }
      );
    }
  };

  const handleShare = () => {
    if (typeof navigator !== "undefined" && navigator.share) {
      void navigator.share({
        title: `${bag.title} — Vừa Ngon Vừa Hời`,
        text: `Khám phá ${bag.title} tại ${bag.storeName} với giá ${formatPrice(bag.rescuePrice)} trên Vừa Ngon Vừa Hời.`,
        url: window.location.href,
      });
    } else if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(window.location.href);
      toast.success("Đã sao chép liên kết túi phần ăn");
    }
  };

  const toggleSection = (id: "story" | "pickup" | "allergens" | "policy") => {
    const isOpening = openSection !== id;
    setOpenSection(isOpening ? id : null);
    if (isOpening && bag) {
      trackAnalyticsEvent("bag_section_toggle", {
        bag_id: bag.id,
        store_id: bag.storeId,
        section_name: id,
      });
    }
  };

  const statusText = !isAuthoritativeResolved
    ? "Đang kiểm tra…"
    : isAuthoritativeError
      ? "Chưa đồng bộ máy chủ"
      : isSoldOut
        ? "Đã hết túi"
        : canReserve
          ? `Còn ${bag.stock} phần`
          : availabilityMessage(displayDetails, nowMs);

  const mobileMainBottomPadding =
    stickyBarHeight > 0
      ? `calc(${stickyBarHeight + 28}px + env(safe-area-inset-bottom, 0px))`
      : "calc(132px + env(safe-area-inset-bottom, 0px))";

  return (
    <div
      ref={containerRef}
      className="min-h-screen overflow-x-clip bg-[#FFFFFF] font-sans text-[#182420] antialiased selection:bg-[#E55A2B] selection:text-white"
    >
      {/* 1. MINIMAL PURE WHITE HEADER */}
      <header className="sticky top-0 z-30 border-b border-[#E8E8E8] bg-[#FFFFFF]/96 pt-[env(safe-area-inset-top,0px)] backdrop-blur-md transition-colors">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-3 sm:px-6 lg:px-12">
          <Link
            to={originPath}
            search={{
              bag: bag.id,
              ...(originPath === "/explore" && originStoreId
                ? { store_id: originStoreId }
                : {}),
            }}
            {...(originPath === "/" ? { hash: "dinner-edition" } : {})}
            resetScroll={false}
            onClick={handleBack}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 text-xs font-semibold text-[#182420] transition-colors hover:text-[#C3441B]"
          >
            <ArrowLeft size={15} aria-hidden="true" />
            <span className="hidden sm:inline">Khám phá các túi khác</span>
            <span className="sm:hidden">Quay lại</span>
          </Link>

          <Link
            to="/"
            search={() => ({})}
            hash=""
            onClick={() => {
              transitionBridge.cleanup();
              window.scrollTo({ top: 0, behavior: "instant" });
            }}
            className="truncate font-display text-base font-bold tracking-[-0.02em] text-[#182420] transition-opacity hover:opacity-85 sm:text-lg"
            aria-label="Vừa Ngon Vừa Hời Trang chủ"
          >
            Vừa Ngon Vừa Hời
          </Link>

          <div className="flex shrink-0 items-center gap-1">
            <Link
              to="/my-reservations"
              className="hidden min-h-[38px] items-center gap-1.5 rounded-[10px] border border-[#E8E8E8] px-3 text-xs font-semibold text-[#182420] transition-colors hover:border-[#FF884D] hover:text-[#C3441B] sm:inline-flex"
            >
              <Ticket size={14} aria-hidden="true" />
              <span>Vé của tôi</span>
            </Link>
            <button
              type="button"
              onClick={handleShare}
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-[10px] text-[#54625E] transition-colors hover:bg-[#FFF0E6] hover:text-[#C3441B] sm:h-10 sm:w-10"
              aria-label="Chia sẻ túi này"
            >
              <Share2 size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => {
                setLiked(!liked);
                toast.success(!liked ? "Đã lưu vào danh sách quan tâm" : "Đã bỏ lưu");
              }}
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-[10px] text-[#54625E] transition-colors hover:bg-[#FFF0E6] hover:text-[#C3441B] sm:h-10 sm:w-10"
              aria-label={liked ? "Bỏ lưu túi này" : "Lưu túi này"}
            >
              <Heart
                size={16}
                className={liked ? "fill-[#E55A2B] text-[#E55A2B]" : ""}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>
      </header>

      {/* 2. THREE-ZONE DESKTOP COMPOSITION / MINIMAL EDITORIAL STAGE */}
      <main
        className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 lg:px-12 lg:pt-12 lg:pb-24"
        style={{ paddingBottom: mobileMainBottomPadding }}
      >
        <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12 lg:gap-10">
          {/* ZONE 1 (LEFT ~25%): PRODUCT NARRATIVE & CONTEXT */}
          <div
            ref={leftNarrativeRef}
            className="order-2 min-w-0 space-y-4 text-left lg:order-1 lg:col-span-3"
          >
            <div className="space-y-1">
              <p className="text-[13px] font-medium text-[#54625E]">
                {categoryNameVi} · TP. Hồ Chí Minh
              </p>
              <h2 className="text-[15px] font-semibold text-[#182420]">
                {bag.storeName}
              </h2>
            </div>

            <h1 className="font-display text-3xl leading-[1.12] font-bold tracking-[-0.025em] text-[#182420] sm:text-4xl lg:text-[38px]">
              {bag.title}
            </h1>

            <p className="text-[15px] leading-relaxed font-normal text-[#54625E]">
              {bag.description}
            </p>

            <p className="border-t border-[#E8E8E8] pt-3.5 text-[12.5px] leading-relaxed text-[#54625E]">
              Quán đối tác tự công bố và cam kết tiêu chuẩn an toàn vệ sinh thực phẩm.
            </p>
          </div>

          {/* ZONE 2 (CENTER ~42%): EQUAL-RADIUS 20px SHARED-ELEMENT PHOTO FRAME */}
          <div className="relative order-1 flex flex-col items-center justify-center py-1 lg:order-2 lg:col-span-5 lg:py-4">
            <div
              ref={heroContainerRef}
              className="group relative z-10 aspect-[4/3] w-full max-w-[480px] overflow-hidden rounded-[20px] border border-[#E8E8E8] bg-[#F7F8F7] shadow-[0_18px_40px_-16px_rgba(24,36,32,0.14)]"
            >
              <img
                ref={heroImageRef}
                src={bag.imageUrl}
                alt={bag.title}
                fetchPriority="high"
                decoding="sync"
                onError={(e) => {
                  markImageUrlFailed(bag.imageUrl);
                  e.currentTarget.src = getCategoryFallbackImage(bag.category);
                }}
                className={`h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.02] ${
                  isAuthoritativeResolved && !isAuthoritativeError && !canReserve
                    ? "saturate-[0.75]"
                    : ""
                }`}
              />

              {isAuthoritativeResolved && !isAuthoritativeError && !canReserve && (
                <div className="absolute inset-x-4 bottom-4 flex justify-center">
                  <span className="rounded-full bg-[#182420]/90 px-4 py-2 text-[12.5px] font-semibold text-white backdrop-blur-xs">
                    {availabilityMessage(displayDetails, nowMs)}
                  </span>
                </div>
              )}
            </div>

            <div className="relative z-10 mt-2.5 text-center text-[12.5px] text-[#54625E]">
              Hình ảnh minh họa đại diện nhóm món · Thành phần cụ thể thay đổi theo thực đơn ngày
            </div>
          </div>

          {/* ZONE 3 (RIGHT ~33%): MINIMAL EDITORIAL PURCHASING & TIMELINE */}
          <div ref={rightPurchasingRef} className="order-3 min-w-0 text-left lg:col-span-4">
            <div className="space-y-6 lg:border-l lg:border-[#E8E8E8] lg:pl-8">
              <div className="space-y-1">
                <p className="text-[13.5px] font-normal text-[#54625E]">
                  Giá tại cửa hàng
                </p>
                <div className="flex flex-wrap items-baseline gap-3">
                  <strong className="font-display text-[40px] leading-none font-extrabold tracking-[-0.03em] text-[#182420] tabular-nums sm:text-[46px]">
                    {formatPrice(bag.rescuePrice)}
                  </strong>
                  {savings > 0 && (
                    <del className="text-[16px] font-normal text-[#54625E] tabular-nums">
                      <span className="sr-only">Giá gốc </span>
                      {formatPrice(bag.originalPrice)}
                    </del>
                  )}
                </div>
                {savings > 0 && (
                  <p className="pt-0.5 text-[15px] font-semibold text-[#C3441B]" data-testid="detail-savings-text">
                    Tiết kiệm {formatPrice(savings)}
                  </p>
                )}
              </div>

              <BagScheduleTimeline
                reservationOpensAt={displayDetails.opensAt}
                reservationClosesAt={displayDetails.closesAt}
                pickupStartsAt={displayDetails.pickupStartsAt}
                pickupEndsAt={displayDetails.pickupEndsAt}
                effectiveAvailability={effectiveAvailability}
                nowMs={nowMs}
              />

              <div className="border-t border-[#E8E8E8] text-[14px]">
                <div className="flex items-center justify-between gap-4 border-b border-[#E8E8E8] py-3.5">
                  <span className="shrink-0 text-[#54625E]">Ngày nhận</span>
                  <strong className="min-w-0 text-right font-semibold text-[#182420]">{cleanActiveDate}</strong>
                </div>
                <div className="flex items-center justify-between gap-4 border-b border-[#E8E8E8] py-3.5">
                  <span className="shrink-0 text-[#54625E]">Khung giờ nhận</span>
                  <strong className="min-w-0 text-right font-semibold text-[#182420] tabular-nums">
                    {cleanPickupTimeRange}
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-4 border-b border-[#E8E8E8] py-3.5">
                  <span className="shrink-0 text-[#54625E]">Tình trạng</span>
                  <strong
                    className={`min-w-0 text-right font-semibold ${
                      isAuthoritativeError
                        ? "text-[#7C4A05]"
                        : isSoldOut || effectiveAvailability === "closed"
                          ? "text-[#54625E]"
                          : canReserve
                            ? "text-[#287A4D]"
                            : "text-[#C3441B]"
                    }`}
                  >
                    {statusText}
                  </strong>
                </div>
                <div className="flex items-start justify-between gap-4 border-b border-[#E8E8E8] py-3.5">
                  <span className="shrink-0 text-[#54625E]">Địa chỉ</span>
                  <strong className="min-w-0 text-right font-semibold break-words text-[#182420]">
                    {bag.storeAddress}
                  </strong>
                </div>
              </div>

              {isAuthoritativeError && (
                <div
                  role="alert"
                  className="space-y-2 border-l-2 border-[#C3441B] pl-3.5 text-[13px] text-[#182420]"
                >
                  <p className="leading-relaxed">
                    Chưa đồng bộ được trạng thái mới nhất từ máy chủ nên tạm khóa nút đặt giữ.
                  </p>
                  <button
                    type="button"
                    onClick={() => setAttempt((n) => n + 1)}
                    className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-[10px] bg-[#C3441B] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#A63612]"
                  >
                    <RefreshCw size={13} aria-hidden="true" />
                    <span>Thử lại</span>
                  </button>
                </div>
              )}

              <div className="hidden lg:block">
                {!canReserve ? (
                  <button
                    disabled
                    type="button"
                    className="inline-flex min-h-[52px] w-full cursor-not-allowed items-center justify-center gap-2 rounded-[14px] bg-[#F4F1EE] px-5 py-3 text-[15px] font-bold text-[#54625E]"
                  >
                    {effectiveAvailability === "opens_later" && (
                      <Clock3 size={17} aria-hidden="true" />
                    )}
                    <span>{ctaLabel}</span>
                  </button>
                ) : (
                  <Link
                    to="/reserve/$id"
                    params={{ id: bag.id }}
                    onClick={() => handleReserveClick("detail_primary")}
                    className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-[14px] bg-[#C3441B] px-6 py-3.5 text-center font-display text-[16px] font-bold text-white transition-colors hover:bg-[#A63612] active:scale-[0.99]"
                  >
                    <span>{ctaLabel}</span>
                  </Link>
                )}
              </div>

              <ul className="space-y-2.5 text-[13.5px] text-[#54625E]">
                <li className="flex items-start gap-2.5">
                  <Banknote size={17} className="mt-0.5 shrink-0 text-[#182420]" aria-hidden="true" />
                  <span>Thanh toán tại cửa hàng khi nhận túi, không thu tiền trước.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check size={17} className="mt-0.5 shrink-0 text-[#182420]" aria-hidden="true" />
                  <span>Hủy giữ túi miễn phí trực tuyến trước giờ nhận.</span>
                </li>
              </ul>
            </div>
          </div>
        </div>

        {/* 3. ACCESSIBLE EDITORIAL DISCLOSURES & PRODUCT NOTES */}
        <div className="mx-auto mt-14 max-w-4xl border-t border-[#E8E8E8] pt-10 lg:mt-20">
          <div className="mb-6 space-y-1 text-center">
            <h3 className="font-display text-2xl font-bold tracking-[-0.02em] text-[#182420]">
              Thông tin chi tiết & Hướng dẫn nhận túi
            </h3>
            <p className="text-[13px] text-[#54625E]">
              Quy trình đặt giữ minh bạch tại Vừa Ngon Vừa Hời
            </p>
          </div>

          <div className="space-y-3">
            <div className="border-b border-[#E8E8E8] pb-3">
              <button
                type="button"
                onClick={() => toggleSection("story")}
                className="flex min-h-[44px] w-full cursor-pointer items-center justify-between py-2.5 text-left text-[15px] font-semibold text-[#182420] transition-colors hover:text-[#C3441B]"
                aria-expanded={openSection === "story"}
              >
                <span>Về phần ăn cuối ngày & Cam kết chất lượng</span>
                <ChevronDown
                  size={16}
                  className={`text-[#54625E] transition-transform duration-200 ${
                    openSection === "story" ? "rotate-180 text-[#C3441B]" : ""
                  }`}
                  aria-hidden="true"
                />
              </button>
              {openSection === "story" && (
                <div className="space-y-2 pt-1 pb-3 text-[14px] leading-relaxed text-[#54625E]">
                  <p>
                    Túi phần ăn gồm các món tươi ngon được bếp chuẩn bị trong ngày. Thay vì bỏ phí
                    khi đóng quầy, quán đóng gói chỉn chu để phục vụ bữa tối với mức giá ưu đãi.
                  </p>
                  <p>
                    Cửa hàng đối tác trực tiếp đảm bảo chất lượng an toàn vệ sinh thực phẩm; phần ăn
                    tuyệt đối không phải thức ăn thừa đã qua phục vụ.
                  </p>
                </div>
              )}
            </div>

            <div className="border-b border-[#E8E8E8] pb-3">
              <button
                type="button"
                onClick={() => toggleSection("pickup")}
                className="flex min-h-[44px] w-full cursor-pointer items-center justify-between py-2.5 text-left text-[15px] font-semibold text-[#182420] transition-colors hover:text-[#C3441B]"
                aria-expanded={openSection === "pickup"}
              >
                <span>Hướng dẫn nhận túi và thanh toán tại cửa hàng</span>
                <ChevronDown
                  size={16}
                  className={`text-[#54625E] transition-transform duration-200 ${
                    openSection === "pickup" ? "rotate-180 text-[#C3441B]" : ""
                  }`}
                  aria-hidden="true"
                />
              </button>
              {openSection === "pickup" && (
                <div className="space-y-2 pt-1 pb-3 text-[14px] leading-relaxed text-[#54625E]">
                  <p>
                    1. Đến cửa hàng trong khung giờ <strong className="text-[#182420]">{cleanPickupTimeRange}</strong> ngày{" "}
                    <strong className="text-[#182420]">{cleanActiveDate}</strong> tại địa chỉ:{" "}
                    <strong className="text-[#182420]">{bag.storeAddress}</strong>.
                  </p>
                  <p>
                    2. Mở <strong className="text-[#182420]">Dinner Ticket</strong> để nhân viên quán quét mã QR hoặc đọc mã
                    nhận túi trên phiếu.
                  </p>
                  <p>
                    3. Thanh toán trực tiếp <strong className="text-[#E55A2B]">{formatPrice(bag.rescuePrice)}</strong> cho quán
                    bằng tiền mặt hoặc chuyển khoản.
                  </p>
                </div>
              )}
            </div>

            {bag.allergens && bag.allergens.length > 0 && (
              <div className="border-b border-[#E8E8E8] pb-3">
                <button
                  type="button"
                  onClick={() => toggleSection("allergens")}
                  className="flex min-h-[44px] w-full cursor-pointer items-center justify-between py-2.5 text-left text-[15px] font-semibold text-[#182420] transition-colors hover:text-[#C3441B]"
                  aria-expanded={openSection === "allergens"}
                >
                  <span>Lưu ý thành phần & Dị ứng thực phẩm</span>
                  <ChevronDown
                    size={16}
                    className={`text-[#54625E] transition-transform duration-200 ${
                      openSection === "allergens" ? "rotate-180 text-[#C3441B]" : ""
                    }`}
                    aria-hidden="true"
                  />
                </button>
                {openSection === "allergens" && (
                  <div className="space-y-2 pt-1 pb-3 text-[14px] leading-relaxed text-[#54625E]">
                    <p>{bag.allergens.join(". ")}.</p>
                    <p>
                      Nếu bạn có cơ địa dị ứng với thành phần đặc biệt, vui lòng trao đổi trực tiếp
                      với nhân viên quán trước khi nhận túi.
                    </p>
                  </div>
                )}
              </div>
            )}

            <div className="border-b border-[#E8E8E8] pb-3">
              <button
                type="button"
                onClick={() => toggleSection("policy")}
                className="flex min-h-[44px] w-full cursor-pointer items-center justify-between py-2.5 text-left text-[15px] font-semibold text-[#182420] transition-colors hover:text-[#C3441B]"
                aria-expanded={openSection === "policy"}
              >
                <span>Chính sách hủy giữ túi trước giờ nhận</span>
                <ChevronDown
                  size={16}
                  className={`text-[#54625E] transition-transform duration-200 ${
                    openSection === "policy" ? "rotate-180 text-[#C3441B]" : ""
                  }`}
                  aria-hidden="true"
                />
              </button>
              {openSection === "policy" && (
                <div className="space-y-2 pt-1 pb-3 text-[14px] leading-relaxed text-[#54625E]">
                  <p>
                    Bạn có thể hủy giữ túi trực tuyến miễn phí bất kỳ lúc nào{" "}
                    <strong className="text-[#182420]">trước khi khung giờ nhận bắt đầu</strong> tại mục{" "}
                    <Link to="/my-reservations" className="font-semibold text-[#C3441B] underline">
                      Vé của tôi
                    </Link>{" "}
                    để quán kịp phục vụ khách hàng khác.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* 4. MOBILE STICKY BOTTOM RESERVATION BAR */}
      <div
        ref={stickyBarRef}
        data-sticky-cta-bar="true"
        className="fixed right-0 bottom-0 left-0 z-40 border-t border-[#E8E8E8] bg-[#FFFFFF]/96 backdrop-blur-md lg:hidden"
      >
        <div className="mx-auto flex max-w-[440px] items-center gap-3 px-4 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom,0px))]">
          <div className="shrink-0 leading-tight">
            <div className="text-[11.5px] font-medium text-[#54625E]">Thanh toán tại quán</div>
            <div className="font-display text-[22px] font-extrabold tracking-[-0.02em] text-[#182420] tabular-nums">
              {formatPrice(bag.rescuePrice)}
            </div>
          </div>

          {!canReserve ? (
            <button
              disabled
              type="button"
              className="flex min-h-[48px] min-w-0 flex-1 cursor-not-allowed items-center justify-center gap-1.5 rounded-[14px] bg-[#F4F1EE] px-3 py-2 text-center font-display text-[13.5px] leading-tight font-bold text-[#54625E]"
            >
              {effectiveAvailability === "opens_later" && (
                <Clock3 size={15} className="shrink-0" aria-hidden="true" />
              )}
              <span className="break-words">{ctaLabel}</span>
            </button>
          ) : (
            <Link
              to="/reserve/$id"
              params={{ id: bag.id }}
              onClick={() => handleReserveClick("detail_sticky")}
              className="flex min-h-[48px] min-w-0 flex-1 items-center justify-center rounded-[14px] bg-[#C3441B] px-4 py-2 text-center font-display text-[15px] leading-tight font-bold text-white transition-colors hover:bg-[#A63612] active:scale-[0.98]"
            >
              <span className="break-words">{ctaLabel}</span>
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
