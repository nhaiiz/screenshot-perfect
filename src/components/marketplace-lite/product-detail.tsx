import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ChevronDown, Clock, Heart, MapPin, Share2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import gsap from "gsap";

import { catalog, formatPrice } from "@/lib/marketplace/catalog";
import type { DailyRescueBagItem } from "@/lib/marketplace/contracts";
import { trackEvent } from "@/lib/marketplace/events";
import { trackAnalyticsEvent } from "@/lib/analytics/posthog";
import { mockMarketplace } from "@/lib/marketplace/mock-service";
import { transitionBridge } from "@/lib/marketplace/transition-bridge";
import { findCatalogItemByBagId } from "@/lib/marketplace/interest-api";

interface ProductDetailProps {
  bagId: string;
}

export function ProductDetail({ bagId }: ProductDetailProps) {
  const navigate = useNavigate();
  const [liked, setLiked] = useState(false);
  const [openSection, setOpenSection] = useState<string | null>("story");

  // DOM Refs for subtle GSAP micro-motion
  const containerRef = useRef<HTMLDivElement>(null);
  const heroImageRef = useRef<HTMLDivElement>(null);
  const leftNarrativeRef = useRef<HTMLDivElement>(null);
  const rightPurchasingRef = useRef<HTMLDivElement>(null);

  // Lookup bag from mockMarketplace first, then fallback to catalog
  const mockBags = mockMarketplace.getBags();
  const catalogItem = catalog.find((c) => c.id === bagId) || findCatalogItemByBagId(bagId);
  const isValidBagId = Boolean(
    mockMarketplace.getBagById(bagId) || catalogItem
  );
  let bag: DailyRescueBagItem | undefined = mockMarketplace.getBagById(bagId);

  if (!bag) {
    if (catalogItem) {
      bag = {
        id: bagId,
        storeId: catalogItem.storeId,
        storeName: catalogItem.store,
        storeAddress: `${catalogItem.district}, TP. Hồ Chí Minh`,
        storeDistrict: catalogItem.district,
        title: catalogItem.title,
        description: catalogItem.description,
        category: catalogItem.category === "rice" ? "dinner" : catalogItem.category,
        originalPrice: catalogItem.originalPrice,
        rescuePrice: catalogItem.price,
        stock: catalogItem.stock ?? 1,
        initialStock: (catalogItem.stock ?? 1) + 2,
        pickupWindow: catalogItem.pickup,
        activeDate: new Date().toISOString().slice(0, 10),
        status: (catalogItem.stock ?? 1) > 0 ? "published" : "sold_out",
        allergens: ["Thông tin chi tiết tại quán"],
        imageUrl: ("image" in catalogItem && catalogItem.image) ? catalogItem.image : catalog[0]!.image,
      };
    } else {
      bag = mockBags[0];
    }
  }

  // Deduplicated PostHog bag_view tracking:
  // Strictly trigger only when displaying a valid rescue bag corresponding to the route.
  // Never count demo fallback bags from invalid product IDs.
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
  }, [isValidBagId, bag?.id, bag?.storeId, bag?.category, bag?.stock]);

  // Legacy local tracking event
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

  // Throttled reserve_click handler (prevents duplicate capture on rapid double clicks)
  const lastReserveClickTimeRef = useRef<number>(0);
  const handleReserveClick = (placement: "detail_primary" | "detail_sticky") => {
    if (!bag || bag.stock <= 0) return;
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

  // Restrained GSAP entrance motion
  useEffect(() => {
    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion || !containerRef.current) return;

    const isTransitionActive = bag?.id ? transitionBridge.isActive(bag.id) : false;

    if (heroImageRef.current && bag?.id && isTransitionActive) {
      // Independent transition bridge handles overlay animation and destination reveal
      transitionBridge.registerDestination(bag.id, heroImageRef.current, () => {
        // Trigger subtle entrance for narrative and purchasing blocks upon handoff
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
      // Normal entrance motion when navigating directly without transition overlay
      if (!isTransitionActive) {
        if (heroImageRef.current) {
          gsap.fromTo(
            heroImageRef.current,
            { opacity: 0, scale: 0.97, y: 16 },
            { opacity: 1, scale: 1, y: 0, duration: 0.85, ease: "power2.out", delay: 0.1 }
          );
        }

        // Left narrative stagger
        if (leftNarrativeRef.current) {
          gsap.fromTo(
            leftNarrativeRef.current.children,
            { opacity: 0, y: 12 },
            { opacity: 1, y: 0, duration: 0.6, stagger: 0.08, ease: "power2.out", delay: 0.2 }
          );
        }

        // Right purchasing stagger
        if (rightPurchasingRef.current) {
          gsap.fromTo(
            rightPurchasingRef.current.children,
            { opacity: 0, y: 12 },
            { opacity: 1, y: 0, duration: 0.6, stagger: 0.08, ease: "power2.out", delay: 0.25 }
          );
        }
      }
    }, containerRef);

    return () => {
      ctx.revert();
    };
  }, [bag?.id]);

  if (!bag) {
    return (
      <div className="min-h-screen bg-[#F7F1E5] flex items-center justify-center p-6 text-[#173F35]">
        <div className="text-center max-w-sm space-y-4">
          <h1 className="font-serif text-2xl font-normal text-[#173F35]">Không tìm thấy túi</h1>
          <p className="text-stone-600 text-sm">
            Túi này có thể đã hết hạn hoặc đã được khách hàng khác giải cứu.
          </p>
          <Link
            to="/explore"
            className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#173F35] hover:text-[#F26A3D] transition-colors border-b border-[#173F35]/30 pb-0.5"
          >
            ← Khám phá túi khác
          </Link>
        </div>
      </div>
    );
  }

  const savings = bag.originalPrice - bag.rescuePrice;
  const isSoldOut = bag.stock <= 0 || bag.status === "sold_out";

  const location = useLocation();
  const searchFrom = (location.search as { from?: string })?.from;
  const originatingRoute =
    searchFrom || transitionBridge.getOriginRoute() || "/";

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
    if (navigator.share) {
      void navigator.share({
        title: `${bag.title} — Cứu Bữa Tối`,
        text: `Cùng mình cứu túi ${bag.title} tại ${bag.storeName} với giá chỉ ${formatPrice(bag.rescuePrice)} nhé!`,
        url: window.location.href,
      });
    } else {
      void navigator.clipboard.writeText(window.location.href);
      toast.success("Đã sao chép liên kết túi đồ ăn vào bộ nhớ tạm");
    }
  };

  const toggleSection = (id: string) => {
    setOpenSection(openSection === id ? null : id);
  };

  return (
    <div
      ref={containerRef}
      className="min-h-screen bg-[#F7F1E5] text-[#173F35] selection:bg-[#173F35] selection:text-[#F7F1E5] font-sans antialiased"
    >
      {/* ===================================================================
          1. MINIMAL EDITORIAL HEADER
          =================================================================== */}
      <header className="sticky top-0 z-30 bg-[#F7F1E5]/85 backdrop-blur-md border-b border-[#173F35]/10 transition-colors">
        <div className="max-w-7xl mx-auto px-6 lg:px-12 h-16 flex items-center justify-between">
          <Link
            to={originatingRoute}
            search={{ bag: bag.id }}
            {...(originatingRoute === "/" ? { hash: "dinner-edition" } : {})}
            onClick={handleBack}
            className="inline-flex items-center gap-2 text-xs uppercase tracking-widest text-[#173F35]/75 hover:text-[#173F35] font-medium transition-colors"
          >
            <ArrowLeft size={15} />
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
            className="font-serif text-lg tracking-tight font-normal text-[#173F35] hover:opacity-90 transition-opacity"
            aria-label="Cứu Bữa Tối Trang chủ"
          >
            Cứu Bữa Tối
          </Link>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleShare}
              className="w-9 h-9 rounded-full flex items-center justify-center text-[#173F35]/70 hover:text-[#173F35] hover:bg-[#173F35]/5 transition-colors"
              aria-label="Chia sẻ túi này"
            >
              <Share2 size={16} />
            </button>
            <button
              type="button"
              onClick={() => {
                setLiked(!liked);
                toast.success(!liked ? "Đã lưu vào danh sách yêu thích" : "Đã bỏ lưu");
              }}
              className="w-9 h-9 rounded-full flex items-center justify-center text-[#173F35]/70 hover:text-[#F26A3D] hover:bg-[#173F35]/5 transition-colors"
              aria-label={liked ? "Bỏ yêu thích" : "Lưu yêu thích"}
            >
              <Heart size={16} className={liked ? "fill-[#F26A3D] text-[#F26A3D]" : ""} />
            </button>
          </div>
        </div>
      </header>

      {/* ===================================================================
          2. THREE-ZONE DESKTOP COMPOSITION / REFINED EDITORIAL STAGE
          =================================================================== */}
      <main className="max-w-7xl mx-auto px-6 lg:px-12 pt-8 pb-24 lg:pt-14 lg:pb-28">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-14 items-center">
          {/* -------------------------------------------------------------
              ZONE 1 (LEFT ~27%): PRODUCT NARRATIVE & CONTEXT
              ------------------------------------------------------------- */}
          <div
            ref={leftNarrativeRef}
            className="lg:col-span-3 space-y-6 order-2 lg:order-1 text-left"
          >
            {/* Merchant Identity & Region */}
            <div className="space-y-1">
              <div className="text-[11px] uppercase tracking-widest text-[#173F35]/60 font-semibold flex items-center gap-1.5">
                <span>{bag.storeDistrict}</span>
                <span>·</span>
                <span>TP. Hồ Chí Minh</span>
              </div>
              <h2 className="text-sm font-semibold tracking-wide text-[#173F35]/90">
                {bag.storeName}
              </h2>
            </div>

            {/* Product Title */}
            <h1 className="font-serif text-3xl sm:text-4xl lg:text-[42px] font-normal leading-[1.12] text-[#173F35] tracking-tight">
              {bag.title}
            </h1>

            {/* Short Natural Description */}
            <p className="text-sm leading-relaxed text-[#173F35]/75 font-normal">
              {bag.description}
            </p>

            {/* Editorial Context Notes */}
            <div className="pt-4 border-t border-[#173F35]/15 space-y-2.5 text-xs text-[#173F35]/70">
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-[#173F35]/40" />
                <span>Chế biến và chuẩn bị tươi trong ngày</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-[#173F35]/40" />
                <span>Đóng gói cẩn thận, bảo quản sạch sẽ</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-[#173F35]/40" />
                <span>Cùng quán giảm thiểu lãng phí thực phẩm ngon</span>
              </div>
            </div>

            {/* Partner Merchant Commitment */}
            <div className="pt-2 text-[11px] text-[#173F35]/60 leading-normal italic">
              Quán đối tác tự công bố và cam kết chất lượng theo tiêu chuẩn an toàn thực phẩm.
            </div>
          </div>

          {/* -------------------------------------------------------------
              ZONE 2 (CENTER ~46%): PRODUCT ART DIRECTION & ISOLATION
              ------------------------------------------------------------- */}
          <div className="lg:col-span-6 order-1 lg:order-2 flex flex-col items-center justify-center relative py-4 lg:py-6">
            {/* Ambient Lighting & Atmospheric Watermark */}
            <div
              className="absolute inset-0 flex items-center justify-center pointer-events-none select-none overflow-hidden"
              aria-hidden="true"
            >
              {/* Soft Photographic Vignette / Radial Glow */}
              <div className="w-[360px] h-[360px] sm:w-[500px] sm:h-[500px] rounded-full bg-radial from-white/70 via-white/20 to-transparent blur-2xl" />

              {/* Faint Editorial Typography in Backdrop */}
              <span className="absolute font-serif text-[110px] sm:text-[160px] lg:text-[190px] font-normal tracking-widest text-[#173F35]/4 leading-none uppercase">
                {bag.category}
              </span>
            </div>

            {/* Arched Sculptural Product Photography Display */}
            <div
              ref={heroImageRef}
              className="relative z-10 w-full max-w-[380px] sm:max-w-[440px] aspect-4/5 flex items-center justify-center p-2 group"
            >
              <div className="relative w-full h-full flex items-center justify-center">
                <img
                  src={bag.imageUrl}
                  alt={bag.title}
                  className="w-full h-full object-cover rounded-t-[72px] sm:rounded-t-[96px] rounded-b-[28px] sm:rounded-b-[36px] shadow-[0_28px_56px_-16px_rgba(23,63,53,0.16)] transition-transform duration-700 ease-out group-hover:scale-[1.015]"
                />

                {/* Status Indicator for Sold Out */}
                {isSoldOut && (
                  <div className="absolute inset-0 bg-[#F7F1E5]/80 backdrop-blur-xs rounded-t-[72px] sm:rounded-t-[96px] rounded-b-[28px] sm:rounded-b-[36px] flex items-center justify-center">
                    <span className="text-xs uppercase tracking-widest font-semibold px-4 py-2 rounded-full bg-[#173F35] text-[#F7F1E5]">
                      Đã hết túi hôm nay
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Honest Photography Disclosure */}
            <div className="relative z-10 mt-4 text-[11px] text-[#173F35]/50 tracking-wider text-center">
              Hình ảnh minh họa phần ăn · Thành phần cụ thể được tuyển chọn theo ngày tại quán
            </div>
          </div>

          {/* -------------------------------------------------------------
              ZONE 3 (RIGHT ~27%): RESERVATION & PURCHASING CONTROLS
              Restrained Ivory Commercial Surface (#FFFCF6) with Soft Neutral Border (#DED2BE)
              ------------------------------------------------------------- */}
          <div
            ref={rightPurchasingRef}
            className="lg:col-span-3 order-3 text-left"
          >
            <div className="bg-[#FFFCF6] border border-[#DED2BE] rounded-2xl p-6 shadow-[0_4px_24px_-6px_rgba(23,63,53,0.06)] space-y-5">
              {/* Price Presentation */}
              <div className="space-y-1">
                <div className="text-[11px] uppercase tracking-widest text-[#173F35]/60 font-semibold">
                  Giá cứu bữa hôm nay
                </div>
                <div className="flex items-baseline gap-3">
                  <span className="font-serif text-3xl sm:text-4xl font-normal text-[#173F35] tracking-tight">
                    {formatPrice(bag.rescuePrice)}
                  </span>
                  <span className="text-sm text-stone-400 line-through font-normal">
                    {formatPrice(bag.originalPrice)}
                  </span>
                </div>
                <div className="text-xs text-[#F26A3D] font-medium pt-0.5">
                  Tiết kiệm {formatPrice(savings)} so với giá gốc
                </div>
              </div>

              {/* Pickup Window & Stock Info */}
              <div className="py-4 border-y border-[#DED2BE] space-y-3 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[#173F35]/65">Khung giờ nhận:</span>
                  <span className="font-semibold text-[#173F35] text-right">{bag.pickupWindow}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#173F35]/65">Ngày áp dụng:</span>
                  <span className="font-medium text-[#173F35]">Hôm nay</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#173F35]/65">Tình trạng túi:</span>
                  {isSoldOut ? (
                    <span className="text-stone-500 font-semibold">Đã hết hàng</span>
                  ) : (
                    <span className="text-emerald-800 font-semibold">
                      Còn {bag.stock} phần sẵn sàng
                    </span>
                  )}
                </div>
              </div>

              {/* Primary Action Button */}
              <div className="space-y-2.5">
                {isSoldOut ? (
                  <button
                    type="button"
                    onClick={() => {
                      toast.info("Đã ghi nhận nhận thông báo khi có túi mới tại quán này");
                    }}
                    className="w-full py-3.5 px-6 rounded-xl border border-[#173F35]/30 text-[#173F35] font-semibold text-xs uppercase tracking-wider hover:bg-[#173F35]/5 transition-colors cursor-pointer"
                  >
                    Nhận tin khi có túi mới
                  </button>
                ) : (
                  <Link
                    to="/reserve/$id"
                    params={{ id: bag.id }}
                    onClick={() => handleReserveClick("detail_primary")}
                    className="w-full py-4 px-6 rounded-xl bg-[#173F35] hover:bg-[#123129] active:scale-[0.99] text-[#F7F1E5] font-medium text-sm tracking-wide transition-all shadow-xs flex items-center justify-center gap-2 text-center"
                  >
                    <span>Giữ túi ngay</span>
                  </Link>
                )}

                {/* Reassuring Microcopy */}
                <p className="text-center text-xs text-[#173F35]/70">
                  Thanh toán tại quán khi nhận túi.
                </p>
                <p className="text-center text-[11px] text-stone-500">
                  Không thu tiền trước · Miễn phí hủy nếu có việc đột xuất
                </p>
              </div>

              {/* Merchant Location Preview */}
              <div className="pt-2 border-t border-[#DED2BE] flex items-start gap-2.5 text-xs text-[#173F35]/75">
                <MapPin size={15} className="text-[#173F35]/60 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{bag.storeAddress}</span>
              </div>
            </div>
          </div>
        </div>

        {/* ===================================================================
            3. ACCESSIBLE EDITORIAL DISCLOSURES & PRODUCT NOTES (BELOW HERO)
            =================================================================== */}
        <div className="mt-16 lg:mt-24 pt-12 border-t border-[#DED2BE] max-w-4xl mx-auto">
          <div className="mb-8 text-center space-y-1">
            <h3 className="font-serif text-2xl font-normal text-[#173F35]">
              Thông tin chi tiết & Hướng dẫn
            </h3>
            <p className="text-xs uppercase tracking-widest text-[#173F35]/60">
              Quy chuẩn hoạt động văn minh tại Cứu Bữa Tối
            </p>
          </div>

          <div className="space-y-4">
            {/* Section 1: Concept & Freshness */}
            <div className="border-b border-[#DED2BE]/60 pb-4">
              <button
                type="button"
                onClick={() => toggleSection("story")}
                className="w-full py-3 flex items-center justify-between text-left text-sm font-semibold text-[#173F35] hover:opacity-80 transition-opacity cursor-pointer"
                aria-expanded={openSection === "story"}
              >
                <span>Về túi cứu bữa & Cam kết chất lượng</span>
                <ChevronDown
                  size={16}
                  className={`text-[#173F35]/60 transition-transform duration-200 ${
                    openSection === "story" ? "rotate-180" : ""
                  }`}
                />
              </button>
              {openSection === "story" && (
                <div className="pt-2 pb-3 text-xs leading-relaxed text-[#173F35]/80 space-y-2">
                  <p>
                    Túi cứu bữa là phần ăn ngẫu nhiên gồm các món tươi ngon được chế biến trong ngày
                    của quán. Thay vì lãng phí vào cuối giờ, quán gói ghém cẩn thận để chia sẻ đến
                    khách hàng với mức giá ưu đãi.
                  </p>
                  <p>
                    Quán đối tác tự công bố và cam kết tiêu chuẩn chất lượng an toàn vệ sinh thực
                    phẩm; Cứu Bữa Tối hỗ trợ kết nối và điều phối. Phần ăn hoàn toàn không phải là
                    đồ thừa của khách.
                  </p>
                </div>
              )}
            </div>

            {/* Section 2: Pickup Instructions */}
            <div className="border-b border-[#DED2BE]/60 pb-4">
              <button
                type="button"
                onClick={() => toggleSection("pickup")}
                className="w-full py-3 flex items-center justify-between text-left text-sm font-semibold text-[#173F35] hover:opacity-80 transition-opacity cursor-pointer"
                aria-expanded={openSection === "pickup"}
              >
                <span>Hướng dẫn nhận túi tại quầy</span>
                <ChevronDown
                  size={16}
                  className={`text-[#173F35]/60 transition-transform duration-200 ${
                    openSection === "pickup" ? "rotate-180" : ""
                  }`}
                />
              </button>
              {openSection === "pickup" && (
                <div className="pt-2 pb-3 text-xs leading-relaxed text-[#173F35]/80 space-y-2">
                  <p>
                    1. Đến đúng khung giờ <b>{bag.pickupWindow}</b> tại địa chỉ:{" "}
                    <b>{bag.storeAddress}</b>.
                  </p>
                  <p>
                    2. Đưa mã xác nhận nhận túi (dạng CBT-XXXX nhận được sau khi bấm giữ túi) cho
                    nhân viên quầy.
                  </p>
                  <p>
                    3. Thanh toán số tiền <b>{formatPrice(bag.rescuePrice)}</b> trực tiếp cho quán
                    (tiền mặt hoặc chuyển khoản ngân hàng).
                  </p>
                </div>
              )}
            </div>

            {/* Section 3: Allergens */}
            {bag.allergens && bag.allergens.length > 0 && (
              <div className="border-b border-[#DED2BE]/60 pb-4">
                <button
                  type="button"
                  onClick={() => toggleSection("allergens")}
                  className="w-full py-3 flex items-center justify-between text-left text-sm font-semibold text-[#173F35] hover:opacity-80 transition-opacity cursor-pointer"
                  aria-expanded={openSection === "allergens"}
                >
                  <span>Lưu ý thành phần & Dị ứng thực phẩm</span>
                  <ChevronDown
                    size={16}
                    className={`text-[#173F35]/60 transition-transform duration-200 ${
                      openSection === "allergens" ? "rotate-180" : ""
                    }`}
                  />
                </button>
                {openSection === "allergens" && (
                  <div className="pt-2 pb-3 text-xs leading-relaxed text-[#173F35]/80 space-y-2">
                    <p>
                      Món ăn có thể chứa hoặc chế biến cùng dây chuyền với các thành phần:{" "}
                      <b>{bag.allergens.join(", ")}</b>.
                    </p>
                    <p>
                      Nếu bạn có tiền sử dị ứng nghiêm trọng với bất kỳ thành phần nào, vui lòng hỏi
                      kỹ nhân viên quán khi nhận món để được tư vấn chính xác nhất.
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Section 4: Cancellation Policy */}
            <div className="border-b border-[#DED2BE]/60 pb-4">
              <button
                type="button"
                onClick={() => toggleSection("policy")}
                className="w-full py-3 flex items-center justify-between text-left text-sm font-semibold text-[#173F35] hover:opacity-80 transition-opacity cursor-pointer"
                aria-expanded={openSection === "policy"}
              >
                <span>Chính sách giữ chỗ văn minh</span>
                <ChevronDown
                  size={16}
                  className={`text-[#173F35]/60 transition-transform duration-200 ${
                    openSection === "policy" ? "rotate-180" : ""
                  }`}
                />
              </button>
              {openSection === "policy" && (
                <div className="pt-2 pb-3 text-xs leading-relaxed text-[#173F35]/80 space-y-2">
                  <p>
                    Mỗi túi cứu bữa được chuẩn bị có hạn. Nếu có việc bận đột xuất và không thể đến
                    lấy, vui lòng bấm hủy giữ túi sớm để nhường cơ hội cứu bữa cho người khác, cùng
                    chung tay không để món ăn bị lãng phí.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* ===================================================================
          4. MOBILE STICKY BOTTOM RESERVATION BAR
          =================================================================== */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#F7F1E5]/95 backdrop-blur-md border-t border-[#DED2BE] py-3 px-5 flex items-center justify-between gap-4 shadow-sm">
        <div>
          <div className="text-[10px] uppercase tracking-wider text-[#173F35]/60">Giá cứu bữa</div>
          <div className="flex items-baseline gap-2">
            <span className="font-serif text-xl font-normal text-[#173F35]">
              {formatPrice(bag.rescuePrice)}
            </span>
            <span className="text-xs text-stone-400 line-through">
              {formatPrice(bag.originalPrice)}
            </span>
          </div>
        </div>

        {isSoldOut ? (
          <span className="text-xs font-medium text-stone-500 bg-[#173F35]/5 px-4 py-2.5 rounded-xl">
            Đã hết túi
          </span>
        ) : (
          <Link
            to="/reserve/$id"
            params={{ id: bag.id }}
            onClick={() => handleReserveClick("detail_sticky")}
            className="py-3 px-6 rounded-xl bg-[#173F35] active:scale-[0.98] text-[#F7F1E5] font-medium text-xs uppercase tracking-wider text-center shadow-xs transition-transform"
          >
            Giữ túi ngay
          </Link>
        )}
      </div>
    </div>
  );
}
