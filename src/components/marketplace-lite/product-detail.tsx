import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  ChevronDown,
  Heart,
  Leaf,
  MapPin,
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
import {
  availabilityMessage,
  detailActionLabel,
  formatVietnamDate,
  formatVietnamTimeRange,
  isBagReservable,
  loadCheckoutBag,
  resolveBagEffectiveAvailability,
  type CheckoutBag,
} from "@/lib/marketplace/checkout";
import { useLiveClock } from "@/lib/marketplace/use-live-clock";

interface ProductDetailProps {
  bagId: string;
}

export function ProductDetail({ bagId }: ProductDetailProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const [liked, setLiked] = useState(false);
  const [openSection, setOpenSection] = useState<string | null>("story");
  const [attempt, setAttempt] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const heroImageRef = useRef<HTMLDivElement>(null);
  const leftNarrativeRef = useRef<HTMLDivElement>(null);
  const rightPurchasingRef = useRef<HTMLDivElement>(null);

  const [live, setLive] = useState<{ id: string; data: CheckoutBag | null; error?: boolean }>();
  useEffect(() => {
    const controller = new AbortController();
    setLive(undefined);
    void loadCheckoutBag(bagId, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setLive({ id: bagId, data });
      })
      .catch(() => {
        if (!controller.signal.aborted) setLive({ id: bagId, data: null, error: true });
      });
    return () => controller.abort();
  }, [bagId, attempt]);

  const details = live?.id === bagId ? live.data : null;
  const bag = useMemo<DailyRescueBagItem | undefined>(
    () =>
      details
        ? {
            ...details,
            description: details.description,
            storeDistrict: details.storeAddress,
            initialStock: details.stock,
            status: details.stock === 0 ? "sold_out" : "published",
            allergens: ["Thông tin thành phần chi tiết được xác nhận trực tiếp tại cửa hàng"],
          }
        : undefined,
    [details]
  );
  const isValidBagId = Boolean(bag);
  const nowMs = useLiveClock();
  const canReserve = Boolean(details && isBagReservable(details, nowMs));

  // Deduplicated PostHog bag_view tracking (strictly only valid backend bags)
  const hasTrackedBagViewRef = useRef<string | null>(null);
  useEffect(() => {
    if (isValidBagId && bag && hasTrackedBagViewRef.current !== bag.id) {
      hasTrackedBagViewRef.current = bag.id;
      trackAnalyticsEvent("bag_view", {
        bag_id: bag.id,
        store_id: bag.storeId,
        category: bag.category,
        availability: bag.stock > 0 ? "in_stock" : "sold_out",
      });
    }
  }, [isValidBagId, bag]);

  useEffect(() => {
    if (bag) {
      trackEvent("view_item", {
        bagId: bag.id,
        bagTitle: bag.title,
        price: bag.rescuePrice,
        storeId: bag.storeId,
      });
    }
  }, [bag]);

  const lastReserveClickTimeRef = useRef<number>(0);
  const handleReserveClick = (placement: "detail_primary" | "detail_sticky") => {
    if (!bag || !canReserve) return;
    const now = Date.now();
    if (now - lastReserveClickTimeRef.current < 600) {
      return;
    }
    lastReserveClickTimeRef.current = now;

    trackAnalyticsEvent("reserve_click", {
      bag_id: bag.id,
      store_id: bag.storeId,
      placement,
      category: bag.category,
    });
  };

  // Restrained GSAP entrance motion + Bidirectional Transition Bridge handoff
  useEffect(() => {
    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion || !containerRef.current) return;

    const isTransitionActive = bag?.id ? transitionBridge.isActive(bag.id) : false;

    if (heroImageRef.current && bag?.id && isTransitionActive) {
      transitionBridge.registerDestination(bag.id, heroImageRef.current, () => {
        if (leftNarrativeRef.current) {
          gsap.fromTo(
            leftNarrativeRef.current.children,
            { opacity: 0, y: 12 },
            { opacity: 1, y: 0, duration: 0.5, stagger: 0.06, ease: "power2.out" }
          );
        }
        if (rightPurchasingRef.current) {
          gsap.fromTo(
            rightPurchasingRef.current.children,
            { opacity: 0, y: 12 },
            { opacity: 1, y: 0, duration: 0.5, stagger: 0.06, ease: "power2.out" }
          );
        }
      });
    }

    const ctx = gsap.context(() => {
      if (!isTransitionActive) {
        if (heroImageRef.current) {
          gsap.fromTo(
            heroImageRef.current,
            { opacity: 0, scale: 0.97, y: 16 },
            { opacity: 1, scale: 1, y: 0, duration: 0.8, ease: "power2.out", delay: 0.08 }
          );
        }
        if (leftNarrativeRef.current) {
          gsap.fromTo(
            leftNarrativeRef.current.children,
            { opacity: 0, y: 12 },
            { opacity: 1, y: 0, duration: 0.55, stagger: 0.07, ease: "power2.out", delay: 0.16 }
          );
        }
        if (rightPurchasingRef.current) {
          gsap.fromTo(
            rightPurchasingRef.current.children,
            { opacity: 0, y: 12 },
            { opacity: 1, y: 0, duration: 0.55, stagger: 0.07, ease: "power2.out", delay: 0.2 }
          );
        }
      }
    }, containerRef);

    return () => {
      ctx.revert();
    };
  }, [bag?.id]);

  // Editorial Loading / Network Error / Product Not Found State
  if (!bag || !details) {
    const isLoading = live?.id !== bagId;
    const isNetworkError = live?.id === bagId && Boolean(live.error);

    return (
      <div className="min-h-screen bg-[#F7F1E5] font-sans text-[#173F35]">
        <header className="border-b border-[#173F35]/10 bg-[#F7F1E5]/95 backdrop-blur-md">
          <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-12">
            <Link
              to="/explore"
              className="inline-flex items-center gap-2 text-xs font-semibold tracking-wider text-[#173F35] uppercase hover:text-[#F26A3D]"
            >
              <ArrowLeft size={15} aria-hidden="true" />
              <span>Khám phá túi</span>
            </Link>
            <Link to="/" className="font-serif text-lg font-semibold text-[#173F35]">
              Vừa Ngon Vừa Hời
            </Link>
            <Link
              to="/my-reservations"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#173F35] hover:text-[#F26A3D]"
            >
              <Ticket size={14} aria-hidden="true" />
              <span>Vé của tôi</span>
            </Link>
          </div>
        </header>

        <main className="mx-auto flex max-w-lg flex-col items-center px-6 py-20 text-center">
          <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-full border border-[#DED2BE] bg-[#FFFCF6] text-[#173F35]">
            {isLoading ? (
              <RefreshCw size={22} className="animate-spin" aria-hidden="true" />
            ) : isNetworkError ? (
              <Leaf size={22} aria-hidden="true" />
            ) : (
              <UtensilsCrossed size={22} aria-hidden="true" />
            )}
          </div>

          <h1 className="font-serif text-3xl font-normal text-[#173F35]">
            {isLoading
              ? "Đang tải thông tin phần ăn…"
              : isNetworkError
                ? "Chưa thể tải thông tin phần ăn"
                : "Không tìm thấy túi phần ăn này"}
          </h1>

          <p className="mt-3 max-w-md text-sm leading-relaxed text-[#4E645B]">
            {isLoading
              ? "Đang đồng bộ khung giờ nhận và số lượng khả dụng từ cửa hàng đối tác."
              : isNetworkError
                ? "Kết nối đến máy chủ tạm thời bị gián đoạn. Vui lòng thử tải lại trang hoặc xem các phần ăn khác."
                : "Liên kết có thể không chính xác hoặc phần ăn chưa được công bố trên thực đơn hôm nay."}
          </p>

          {!isLoading && (
            <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
              {isNetworkError && (
                <button
                  type="button"
                  onClick={() => setAttempt((n) => n + 1)}
                  className="inline-flex min-h-[46px] cursor-pointer items-center gap-2 rounded-full bg-[#173F35] px-6 py-2.5 text-sm font-semibold text-[#F7F1E5] hover:bg-[#123129]"
                >
                  <RefreshCw size={15} aria-hidden="true" />
                  <span>Thử lại</span>
                </button>
              )}
              <Link
                to="/explore"
                className="inline-flex min-h-[46px] items-center gap-2 rounded-full bg-[#173F35] px-6 py-2.5 text-sm font-semibold text-[#F7F1E5] hover:bg-[#123129]"
              >
                <span>Khám phá các túi hôm nay</span>
              </Link>
              <Link
                to="/"
                className="inline-flex min-h-[46px] items-center rounded-full border border-[#173F35]/25 bg-[#FFFCF6] px-5 py-2.5 text-sm font-semibold text-[#173F35] hover:bg-white"
              >
                Về trang chủ
              </Link>
            </div>
          )}
        </main>
      </div>
    );
  }

  const savings = Math.max(0, bag.originalPrice - bag.rescuePrice);
  const effectiveAvailability = resolveBagEffectiveAvailability(details, nowMs);
  const isSoldOut = bag.stock <= 0 || effectiveAvailability === "sold_out";
  const ctaLabel = detailActionLabel(details, nowMs);
  const cleanPickupTimeRange =
    formatVietnamTimeRange(details.pickupStartsAt, details.pickupEndsAt) || bag.pickupWindow;
  const cleanActiveDate = formatVietnamDate(bag.activeDate) || "Hôm nay";
  const categoryNameVi = categories[bag.category] ?? "Bữa tối";

  const searchFrom = (location.search as { from?: string })?.from;
  const originatingRoute = searchFrom || transitionBridge.getOriginRoute() || "/";

  const handleBack = (e: React.MouseEvent) => {
    if (heroImageRef.current && bag) {
      e.preventDefault();
      const targetRoute = originatingRoute;
      transitionBridge.startReverse(
        bag.id,
        bag.imageUrl,
        heroImageRef.current,
        () => {
          if (targetRoute === "/") {
            void navigate({
              to: targetRoute,
              search: { bag: bag.id },
              hash: "dinner-edition",
            });
          } else {
            void navigate({
              to: targetRoute,
              search: { bag: bag.id },
            });
          }
        },
        { originRoute: targetRoute }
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

  const toggleSection = (id: string) => {
    setOpenSection(openSection === id ? null : id);
  };

  return (
    <div
      ref={containerRef}
      className="min-h-screen bg-[#F7F1E5] font-sans text-[#173F35] antialiased selection:bg-[#173F35] selection:text-[#F7F1E5]"
    >
      {/* 1. MINIMAL EDITORIAL HEADER */}
      <header className="sticky top-0 z-30 border-b border-[#173F35]/10 bg-[#F7F1E5]/92 backdrop-blur-md transition-colors">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-12">
          <Link
            to={originatingRoute}
            search={{ bag: bag.id }}
            {...(originatingRoute === "/" ? { hash: "dinner-edition" } : {})}
            onClick={handleBack}
            className="inline-flex min-h-[44px] items-center gap-2 text-xs font-semibold tracking-wider text-[#173F35]/85 uppercase transition-colors hover:text-[#173F35]"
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
            className="font-serif text-lg font-semibold tracking-tight text-[#173F35] transition-opacity hover:opacity-90"
            aria-label="Vừa Ngon Vừa Hời Trang chủ"
          >
            Vừa Ngon Vừa Hời
          </Link>

          <div className="flex items-center gap-1.5">
            <Link
              to="/my-reservations"
              className="hidden min-h-[40px] items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-[#173F35]/85 transition-colors hover:bg-[#173F35]/6 hover:text-[#173F35] sm:inline-flex"
            >
              <Ticket size={14} aria-hidden="true" />
              <span>Vé của tôi</span>
            </Link>
            <button
              type="button"
              onClick={handleShare}
              className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full text-[#173F35]/80 transition-colors hover:bg-[#173F35]/6 hover:text-[#173F35]"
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
              className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full text-[#173F35]/80 transition-colors hover:bg-[#173F35]/6 hover:text-[#F26A3D]"
              aria-label={liked ? "Bỏ lưu túi này" : "Lưu túi này"}
            >
              <Heart
                size={16}
                className={liked ? "fill-[#F26A3D] text-[#F26A3D]" : ""}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>
      </header>

      {/* 2. THREE-ZONE DESKTOP COMPOSITION / REFINED EDITORIAL STAGE */}
      <main className="mx-auto max-w-7xl px-4 pt-8 pb-28 sm:px-6 lg:px-12 lg:pt-14 lg:pb-28">
        <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-12">
          {/* ZONE 1 (LEFT ~27%): PRODUCT NARRATIVE & CONTEXT */}
          <div
            ref={leftNarrativeRef}
            className="order-2 space-y-5 text-left lg:order-1 lg:col-span-3"
          >
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-1.5 text-[13px] font-semibold text-[#4E645B]">
                <span>{categoryNameVi}</span>
                <span>·</span>
                <span>TP. Hồ Chí Minh</span>
              </div>
              <h2 className="text-[15px] font-bold tracking-wide text-[#173F35]">
                {bag.storeName}
              </h2>
            </div>

            <h1 className="font-serif text-3xl leading-[1.12] font-normal tracking-tight text-[#173F35] sm:text-4xl lg:text-[42px]">
              {bag.title}
            </h1>

            <p className="text-[15px] leading-relaxed font-normal text-[#173F35]/88">
              {bag.description}
            </p>

            <div className="space-y-2.5 border-t border-[#DED2BE] pt-4 text-[13.5px] text-[#173F35]/85">
              <div className="flex items-center gap-2.5">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#173F35]" />
                <span>Chế biến và chuẩn bị tươi trong ngày tại bếp đối tác</span>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#173F35]" />
                <span>Đóng gói sạch sẽ trước khung giờ nhận chiều tối</span>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#173F35]" />
                <span>Đặt giữ trực tuyến miễn phí, thanh toán trực tiếp tại quán</span>
              </div>
            </div>

            <p className="pt-1 text-[13px] leading-relaxed text-[#4E645B]">
              Quán đối tác tự công bố và cam kết tiêu chuẩn an toàn vệ sinh thực phẩm.
            </p>
          </div>

          {/* ZONE 2 (CENTER ~46%): ARCHED PRODUCT ART DIRECTION */}
          <div className="relative order-1 flex flex-col items-center justify-center py-2 lg:order-2 lg:col-span-6 lg:py-6">
            <div
              className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden select-none"
              aria-hidden="true"
            >
              <div className="h-[340px] w-[340px] rounded-full bg-radial from-white/75 via-white/25 to-transparent blur-2xl sm:h-[480px] sm:w-[480px]" />
            </div>

            <div
              ref={heroImageRef}
              className="group relative z-10 flex aspect-4/5 w-full max-w-[380px] items-center justify-center p-2 sm:max-w-[440px]"
            >
              <div className="relative flex h-full w-full items-center justify-center">
                <img
                  src={bag.imageUrl}
                  alt={bag.title}
                  fetchPriority="high"
                  className={`h-full w-full rounded-t-[72px] rounded-b-[28px] object-cover shadow-[0_28px_56px_-16px_rgba(23,63,53,0.16)] transition-transform duration-700 ease-out group-hover:scale-[1.015] sm:rounded-t-[96px] sm:rounded-b-[36px] ${
                    !canReserve ? "saturate-[0.75]" : ""
                  }`}
                />

                {!canReserve && (
                  <div className="absolute inset-x-4 bottom-4 flex justify-center">
                    <span className="rounded-full bg-[#173F35]/92 px-4 py-2 text-[13px] font-semibold text-[#F7F1E5] shadow-md backdrop-blur-xs">
                      {availabilityMessage(details, nowMs)}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="relative z-10 mt-3 text-center text-[13px] text-[#4E645B]">
              Hình ảnh minh họa đại diện nhóm món · Thành phần cụ thể thay đổi theo thực đơn ngày
            </div>
          </div>

          {/* ZONE 3 (RIGHT ~27%): RESERVATION & PURCHASING CONTROLS */}
          <div ref={rightPurchasingRef} className="order-3 text-left lg:col-span-3">
            <div className="space-y-5 rounded-2xl border border-[#DED2BE] bg-[#FFFCF6] p-6 shadow-[0_4px_24px_-6px_rgba(23,63,53,0.06)]">
              <div className="space-y-1">
                <div className="text-[13px] font-semibold text-[#4E645B]">
                  Giá ưu đãi tại cửa hàng
                </div>
                <div className="flex flex-wrap items-baseline gap-3">
                  <span className="font-serif text-3xl font-normal tracking-tight text-[#173F35] tabular-nums sm:text-4xl">
                    {formatPrice(bag.rescuePrice)}
                  </span>
                  {savings > 0 && (
                    <del className="text-[15px] font-normal text-[#4E645B] tabular-nums">
                      <span className="sr-only">Giá gốc </span>
                      {formatPrice(bag.originalPrice)}
                    </del>
                  )}
                </div>
                {savings > 0 && (
                  <div className="pt-0.5 text-[13.5px] font-semibold text-[#F26A3D]">
                    Tiết kiệm {formatPrice(savings)}
                  </div>
                )}
              </div>

              <div className="space-y-3 border-y border-[#DED2BE] py-4 text-[13.5px]">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[#4E645B]">Khung giờ nhận:</span>
                  <span className="text-right font-semibold text-[#173F35] tabular-nums">
                    {cleanPickupTimeRange}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#4E645B]">Ngày nhận:</span>
                  <span className="font-medium text-[#173F35]">{cleanActiveDate}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#4E645B]">Tình trạng:</span>
                  {isSoldOut ? (
                    <span className="font-semibold text-stone-600">Đã hết túi</span>
                  ) : (
                    <span className="font-semibold text-[#173F35]">
                      {canReserve ? `Còn ${bag.stock} phần` : availabilityMessage(details, nowMs)}
                    </span>
                  )}
                </div>
              </div>

              <div className="space-y-2.5">
                {!canReserve ? (
                  <button
                    disabled
                    type="button"
                    className="min-h-[48px] w-full cursor-not-allowed rounded-xl border border-[#DED2BE] bg-[#F7F1E5] px-5 py-3.5 text-[13.5px] font-semibold text-[#4E645B]"
                  >
                    {ctaLabel}
                  </button>
                ) : (
                  <Link
                    to="/reserve/$id"
                    params={{ id: bag.id }}
                    onClick={() => handleReserveClick("detail_primary")}
                    className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-[#173F35] px-6 py-4 text-center text-[15px] font-semibold tracking-wide text-[#F7F1E5] shadow-xs transition-all hover:bg-[#123129] active:scale-[0.99]"
                  >
                    <span>{ctaLabel}</span>
                  </Link>
                )}

                <p className="text-center text-[13px] font-medium text-[#173F35]">
                  Thanh toán tại cửa hàng khi nhận túi.
                </p>
                <p className="text-center text-[13px] text-[#4E645B]">
                  Bạn không cần thanh toán trước · Hủy miễn phí trước giờ nhận
                </p>
              </div>

              <div className="flex items-start gap-2.5 border-t border-[#DED2BE] pt-3 text-[13.5px] text-[#173F35]/90">
                <MapPin size={15} className="mt-0.5 shrink-0 text-[#4E645B]" aria-hidden="true" />
                <span className="leading-relaxed">{bag.storeAddress}</span>
              </div>
            </div>
          </div>
        </div>

        {/* 3. ACCESSIBLE EDITORIAL DISCLOSURES & PRODUCT NOTES */}
        <div className="mx-auto mt-16 max-w-4xl border-t border-[#DED2BE] pt-12 lg:mt-24">
          <div className="mb-8 space-y-1 text-center">
            <h3 className="font-serif text-2xl font-normal text-[#173F35]">
              Thông tin chi tiết & Hướng dẫn nhận túi
            </h3>
            <p className="text-[13px] text-[#4E645B]">
              Quy trình đặt giữ minh bạch tại Vừa Ngon Vừa Hời
            </p>
          </div>

          <div className="space-y-3">
            <div className="border-b border-[#DED2BE]/80 pb-3">
              <button
                type="button"
                onClick={() => toggleSection("story")}
                className="flex min-h-[44px] w-full cursor-pointer items-center justify-between py-2.5 text-left text-[15px] font-semibold text-[#173F35] transition-opacity hover:opacity-80"
                aria-expanded={openSection === "story"}
              >
                <span>Về phần ăn cuối ngày & Cam kết chất lượng</span>
                <ChevronDown
                  size={16}
                  className={`text-[#4E645B] transition-transform duration-200 ${
                    openSection === "story" ? "rotate-180" : ""
                  }`}
                  aria-hidden="true"
                />
              </button>
              {openSection === "story" && (
                <div className="space-y-2 pt-1 pb-3 text-[14px] leading-relaxed text-[#173F35]/85">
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

            <div className="border-b border-[#DED2BE]/80 pb-3">
              <button
                type="button"
                onClick={() => toggleSection("pickup")}
                className="flex min-h-[44px] w-full cursor-pointer items-center justify-between py-2.5 text-left text-[15px] font-semibold text-[#173F35] transition-opacity hover:opacity-80"
                aria-expanded={openSection === "pickup"}
              >
                <span>Hướng dẫn nhận túi và thanh toán tại cửa hàng</span>
                <ChevronDown
                  size={16}
                  className={`text-[#4E645B] transition-transform duration-200 ${
                    openSection === "pickup" ? "rotate-180" : ""
                  }`}
                  aria-hidden="true"
                />
              </button>
              {openSection === "pickup" && (
                <div className="space-y-2 pt-1 pb-3 text-[14px] leading-relaxed text-[#173F35]/85">
                  <p>
                    1. Đến cửa hàng trong khung giờ <strong>{cleanPickupTimeRange}</strong> ngày{" "}
                    <strong>{cleanActiveDate}</strong> tại địa chỉ:{" "}
                    <strong>{bag.storeAddress}</strong>.
                  </p>
                  <p>
                    2. Mở <strong>Dinner Ticket</strong> để nhân viên quán quét mã QR hoặc đọc mã
                    nhận túi trên phiếu.
                  </p>
                  <p>
                    3. Thanh toán trực tiếp <strong>{formatPrice(bag.rescuePrice)}</strong> cho quán
                    bằng tiền mặt hoặc chuyển khoản.
                  </p>
                </div>
              )}
            </div>

            {bag.allergens && bag.allergens.length > 0 && (
              <div className="border-b border-[#DED2BE]/80 pb-3">
                <button
                  type="button"
                  onClick={() => toggleSection("allergens")}
                  className="flex min-h-[44px] w-full cursor-pointer items-center justify-between py-2.5 text-left text-[15px] font-semibold text-[#173F35] transition-opacity hover:opacity-80"
                  aria-expanded={openSection === "allergens"}
                >
                  <span>Lưu ý thành phần & Dị ứng thực phẩm</span>
                  <ChevronDown
                    size={16}
                    className={`text-[#4E645B] transition-transform duration-200 ${
                      openSection === "allergens" ? "rotate-180" : ""
                    }`}
                    aria-hidden="true"
                  />
                </button>
                {openSection === "allergens" && (
                  <div className="space-y-2 pt-1 pb-3 text-[14px] leading-relaxed text-[#173F35]/85">
                    <p>{bag.allergens.join(". ")}.</p>
                    <p>
                      Nếu bạn có cơ địa dị ứng với thành phần đặc biệt, vui lòng trao đổi trực tiếp
                      với nhân viên quán trước khi nhận túi.
                    </p>
                  </div>
                )}
              </div>
            )}

            <div className="border-b border-[#DED2BE]/80 pb-3">
              <button
                type="button"
                onClick={() => toggleSection("policy")}
                className="flex min-h-[44px] w-full cursor-pointer items-center justify-between py-2.5 text-left text-[15px] font-semibold text-[#173F35] transition-opacity hover:opacity-80"
                aria-expanded={openSection === "policy"}
              >
                <span>Chính sách hủy giữ túi trước giờ nhận</span>
                <ChevronDown
                  size={16}
                  className={`text-[#4E645B] transition-transform duration-200 ${
                    openSection === "policy" ? "rotate-180" : ""
                  }`}
                  aria-hidden="true"
                />
              </button>
              {openSection === "policy" && (
                <div className="space-y-2 pt-1 pb-3 text-[14px] leading-relaxed text-[#173F35]/85">
                  <p>
                    Bạn có thể hủy giữ túi trực tuyến miễn phí bất kỳ lúc nào{" "}
                    <strong>trước khi khung giờ nhận bắt đầu</strong> tại mục{" "}
                    <Link to="/my-reservations" className="font-semibold underline">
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
      <div className="fixed right-0 bottom-0 left-0 z-40 flex items-center justify-between gap-3 border-t border-[#DED2BE] bg-[#FFFCF6]/96 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-sm backdrop-blur-md lg:hidden">
        <div className="min-w-0">
          <div className="text-[12px] font-medium text-[#4E645B]">Thanh toán tại quán</div>
          <div className="flex items-baseline gap-2">
            <span className="font-serif text-xl font-normal text-[#173F35] tabular-nums">
              {formatPrice(bag.rescuePrice)}
            </span>
            {savings > 0 && (
              <del className="text-[13px] text-[#4E645B] tabular-nums">
                {formatPrice(bag.originalPrice)}
              </del>
            )}
          </div>
        </div>

        {!canReserve ? (
          <span className="shrink-0 rounded-xl border border-[#DED2BE] bg-[#F7F1E5] px-3.5 py-2.5 text-[12.5px] font-semibold text-[#4E645B]">
            {ctaLabel}
          </span>
        ) : (
          <Link
            to="/reserve/$id"
            params={{ id: bag.id }}
            onClick={() => handleReserveClick("detail_sticky")}
            className="inline-flex min-h-[46px] shrink-0 items-center justify-center rounded-xl bg-[#173F35] px-5 py-3 text-center text-[13.5px] font-semibold text-[#F7F1E5] shadow-xs transition-transform active:scale-[0.98]"
          >
            {ctaLabel}
          </Link>
        )}
      </div>
    </div>
  );
}
