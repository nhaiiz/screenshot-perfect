import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { useNavigate, useRouter } from "@tanstack/react-router";
import gsap from "gsap";
import type { Listing } from "@/lib/marketplace/catalog";
import { useScrollRevealOnce } from "@/lib/marketplace/scroll-motion";
import { formatPrice } from "@/lib/marketplace/catalog";
import {
  evaluateListingStatus,
  formatVietnamDate,
  formatVietnamTimeRange,
} from "@/lib/marketplace/checkout";
import {
  prefetchPublicBagDetail,
  preloadAndDecodeImage,
  seedPublicBagPreview,
} from "@/lib/marketplace/public-catalog-cache";
import { useLiveClock } from "@/lib/marketplace/use-live-clock";
import { transitionBridge } from "@/lib/marketplace/transition-bridge";
import { getCategoryFallbackImage, markImageUrlFailed } from "@/lib/marketplace/bag-image-resolver";
import { DinnerRoulette } from "./dinner-roulette";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

interface DinnerGalleryProps {
  listings: readonly Listing[];
  selectedIndex: number;
  onSelectIndex: (index: number) => void;
  onNext: () => void;
  onPrev: () => void;
  originRoute?: string;
}

export function DinnerGallery({
  listings,
  selectedIndex,
  onSelectIndex,
  onNext,
  onPrev,
  originRoute,
}: DinnerGalleryProps) {
  const navigate = useNavigate();
  const router = useRouter({ warn: false });
  const currentDish = listings[selectedIndex] ?? listings[0]!;

  const [activeDish, setActiveDish] = useState<Listing>(currentDish);
  const photoWrapRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const narrativeRef = useRef<HTMLDivElement>(null);
  const galleryStageRef = useRef<HTMLElement>(null);
  const filmstripRef = useRef<HTMLElement>(null);
  const nowMs = useLiveClock();

  const isReverseTransition = transitionBridge.isReverseActive(activeDish.id);
  const { motionClassName: stageMotionClass } = useScrollRevealOnce(galleryStageRef, {
    threshold: 0.14,
    bypass: isReverseTransition,
  });
  const { motionClassName: filmstripMotionClass } = useScrollRevealOnce(filmstripRef, {
    threshold: 0.12,
    bypass: isReverseTransition,
  });

  const savings = Math.max(0, activeDish.originalPrice - activeDish.price);
  const statusInfo = evaluateListingStatus(activeDish, nowMs);
  const cleanPickupWindow =
    formatVietnamTimeRange(
      activeDish.schedule?.pickupStartsAt,
      activeDish.schedule?.pickupEndsAt
    ) || activeDish.pickup;
  const cleanServiceDate = formatVietnamDate(activeDish.schedule?.serviceDate);

  // Check and register reverse transition synchronously before paint when returning from ProductDetail
  useIsomorphicLayoutEffect(() => {
    if (imageRef.current && transitionBridge.isReverseActive(activeDish.id)) {
      transitionBridge.registerReverseDestination(activeDish.id, imageRef.current);
    }
  }, [activeDish.id]);

  // Smooth cross-fade when switching dishes in the gallery (bypassed during reverse handoff)
  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prefersReducedMotion || transitionBridge.isReverseActive(currentDish.id)) {
      setActiveDish(currentDish);
      return;
    }

    const tl = gsap.timeline();

    if (imageRef.current) {
      tl.to(imageRef.current, {
        opacity: 0.35,
        scale: 0.98,
        duration: 0.16,
        ease: "power2.in",
        onComplete: () => {
          setActiveDish(currentDish);
        },
      });

      tl.fromTo(
        imageRef.current,
        { opacity: 0.35, scale: 0.98 },
        { opacity: 1, scale: 1, duration: 0.36, ease: "power2.out" }
      );
    } else {
      setActiveDish(currentDish);
    }

    if (narrativeRef.current) {
      tl.fromTo(
        narrativeRef.current.children,
        { opacity: 0, y: 10 },
        { opacity: 1, y: 0, duration: 0.32, stagger: 0.04, ease: "power2.out" },
        "-=0.25"
      );
    }

    return () => {
      tl.kill();
    };
  }, [currentDish]);

  // Keyboard navigation: Arrow keys & 1-9 (only when user is not typing in an input)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (listings.length === 0) return;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        onNext();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        onPrev();
      } else if (e.key >= "1" && e.key <= "9") {
        const num = parseInt(e.key, 10) - 1;
        if (num < listings.length) {
          e.preventDefault();
          onSelectIndex(num);
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [listings.length, onNext, onPrev, onSelectIndex]);

  const handleExploreIntent = () => {
    const currentOrigin =
      originRoute || (typeof window !== "undefined" ? window.location.pathname : "/");
    seedPublicBagPreview(activeDish);
    preloadAndDecodeImage(activeDish.image);
    prefetchPublicBagDetail(activeDish.id, activeDish.storeId);
    if (router && typeof router.preloadRoute === "function") {
      void router
        .preloadRoute({
          to: "/bags/$id",
          params: { id: activeDish.id },
          search: { from: currentOrigin },
        })
        .catch(() => {});
    }
  };

  // Signature Experience 03: The Dinner Reveal (Immediate shared-element transition with seeded preview)
  const handleExploreBag = (e: React.MouseEvent) => {
    e.preventDefault();
    const currentOrigin =
      originRoute || (typeof window !== "undefined" ? window.location.pathname : "/");
    const currentScrollY = typeof window !== "undefined" ? window.scrollY : 0;
    const seedBag = seedPublicBagPreview(activeDish);

    if (imageRef.current) {
      transitionBridge.start(
        activeDish.id,
        activeDish.image,
        imageRef.current,
        () => {
          void navigate({
            to: "/bags/$id",
            params: { id: activeDish.id },
            search: { from: currentOrigin },
          });
        },
        { originRoute: currentOrigin, originScrollY: currentScrollY, seedBag }
      );
    } else {
      void navigate({
        to: "/bags/$id",
        params: { id: activeDish.id },
        search: { from: currentOrigin },
      });
    }
  };

  return (
    <div className="cbt-dinner-gallery-root" aria-label="Thực đơn các phần ăn hôm nay">
      {/* 1. TWO-ZONE INTERACTIVE DINNER GALLERY */}
      <section
        ref={galleryStageRef}
        className={`cbt-gallery-stage ${stageMotionClass}`.trim()}
        aria-label={`Món ăn: ${activeDish.title}`}
      >
        <div className="cbt-gallery-two-zone-grid">
          {/* ZONE 1 (LEFT ~52%): LARGE ARCHED FOOD PROTAGONIST */}
          <div className="cbt-gallery-left-visual">
            <div className="cbt-visual-backdrop" aria-hidden="true">
              <div className="cbt-visual-glow" />
            </div>

            <div ref={photoWrapRef} className="cbt-gallery-photo-card group">
              <div className="cbt-gallery-photo-inner">
                <img
                  ref={imageRef}
                  id="gallery-hero-image"
                  src={activeDish.image}
                  alt={activeDish.title}
                  className="cbt-gallery-hero-img"
                  loading="eager"
                  fetchPriority="high"
                  onError={(e) => {
                    markImageUrlFailed(activeDish.image);
                    e.currentTarget.src = getCategoryFallbackImage(activeDish.category);
                  }}
                />

                {listings.length > 1 && (
                  <div className="cbt-gallery-cycle-nav">
                    <button
                      type="button"
                      onClick={onPrev}
                      className="cbt-cycle-btn"
                      aria-label="Xem món trước đó"
                      title="Món trước đó (←)"
                    >
                      ‹
                    </button>
                    <button
                      type="button"
                      onClick={onNext}
                      className="cbt-cycle-btn"
                      aria-label="Xem món tiếp theo"
                      title="Món tiếp theo (→)"
                    >
                      ›
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* ZONE 2 (RIGHT ~48%): CONCISE ESSENTIAL DISCOVERY INFO */}
          <div ref={narrativeRef} className="cbt-gallery-right-info">
            <div className="cbt-info-merchant-tag">
              <span className="cbt-merchant-name">{activeDish.store}</span>
              <span className="cbt-merchant-sep">·</span>
              <span className="cbt-merchant-district">{activeDish.district}</span>
            </div>

            <h2 className="cbt-info-dish-title vnvh-m04-reveal-heading">{activeDish.title}</h2>

            <p className="cbt-info-dish-desc vnvh-m04-reveal-lead">{activeDish.description}</p>

            {/* Rescue Price & Original Price with Single VND Savings Badge */}
            <div className="cbt-gallery-price-block">
              <div className="cbt-price-main-row">
                <span className="cbt-price-val">{formatPrice(activeDish.price)}</span>
                {savings > 0 && (
                  <>
                    <del className="cbt-original-price">
                      <span className="sr-only">Giá gốc </span>
                      {formatPrice(activeDish.originalPrice)}
                    </del>
                    <span className="cbt-savings-badge">Tiết kiệm {formatPrice(savings)}</span>
                  </>
                )}
              </div>
            </div>

            {/* Logistics & Authoritative Stock Status */}
            <div className="cbt-gallery-logistics-bar">
              <div className="cbt-logistics-item">
                <span className="cbt-logistics-label">Giờ nhận tại quán:</span>
                <div className="cbt-logistics-value-wrap">
                  <span className="cbt-pickup-time">
                    {cleanPickupWindow}
                    {cleanServiceDate ? ` (${cleanServiceDate})` : ""}
                  </span>
                </div>
              </div>

              <div className="cbt-logistics-sep" aria-hidden="true">
                ·
              </div>

              <div className="cbt-logistics-item">
                <span
                  className={`cbt-status-chip ${
                    statusInfo.isReservable ? "status-open" : "status-waiting"
                  }`}
                >
                  {statusInfo.label}
                </span>
              </div>
            </div>

            <div className="cbt-cta-group">
              <button
                type="button"
                onClick={handleExploreBag}
                onPointerEnter={handleExploreIntent}
                onFocus={handleExploreIntent}
                onTouchStart={handleExploreIntent}
                className="cbt-primary-explore-btn"
                aria-label={`Xem chi tiết túi ${activeDish.title} giá ${formatPrice(activeDish.price)}`}
              >
                <span>
                  {statusInfo.isReservable ? "Xem chi tiết & Giữ túi →" : "Xem chi tiết phần ăn →"}
                </span>
              </button>

              <p className="cbt-cta-reassurance">
                Đặt giữ miễn phí trực tuyến · Thanh toán trực tiếp tại cửa hàng khi nhận túi
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 2. PHOTOGRAPHY-LED FILMSTRIP CAROUSEL */}
      <section
        ref={filmstripRef}
        className={`cbt-filmstrip-section ${filmstripMotionClass}`.trim()}
        aria-label="Thực đơn hôm nay"
      >
        <div className="cbt-filmstrip-header">
          <div className="cbt-filmstrip-title-group">
            <span className="cbt-filmstrip-kicker">THỰC ĐƠN HÔM NAY</span>
            <span className="cbt-filmstrip-sep">·</span>
            <span className="cbt-filmstrip-count">{listings.length} túi công bố lịch</span>
          </div>

          <div className="cbt-filmstrip-actions">
            <DinnerRoulette
              listings={listings}
              currentIndex={selectedIndex}
              onSelectIndex={onSelectIndex}
            />
          </div>
        </div>

        <div className="cbt-filmstrip-track" role="tablist">
          {listings.map((item, index) => {
            const isSelected = index === selectedIndex;
            const itemStatus = evaluateListingStatus(item);
            const itemSavings = Math.max(0, item.originalPrice - item.price);

            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => onSelectIndex(index)}
                style={{ "--vnvh-stagger-index": Math.min(index, 6) } as CSSProperties}
                className={`cbt-filmstrip-item ${isSelected ? "is-selected" : ""} ${
                  !itemStatus.isReservable ? "is-muted-availability" : ""
                }`}
              >
                <div className="cbt-thumb-frame">
                  <img
                    src={item.image}
                    alt=""
                    aria-hidden="true"
                    className="cbt-thumb-img"
                    loading="lazy"
                    onError={(e) => {
                      markImageUrlFailed(item.image);
                      e.currentTarget.src = getCategoryFallbackImage(item.category);
                    }}
                  />
                  {isSelected && <span className="cbt-thumb-indicator">Đang xem</span>}
                </div>

                <div className="cbt-thumb-meta">
                  <span className="cbt-thumb-title">{item.title}</span>
                  <span className="cbt-thumb-store">{item.store}</span>
                  <div className="cbt-thumb-price-line">
                    <span className="cbt-thumb-price">{formatPrice(item.price)}</span>
                    <span className="cbt-thumb-stock">
                      {itemStatus.isReservable && itemSavings > 0
                        ? `-${formatPrice(itemSavings)}`
                        : itemStatus.label}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
