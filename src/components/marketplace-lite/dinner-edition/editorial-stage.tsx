import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { trackAnalyticsEvent } from "@/lib/analytics/posthog";
import gsap from "gsap";
import type { Listing } from "@/lib/marketplace/catalog";
import { formatPrice } from "@/lib/marketplace/catalog";
import { getCategoryFallbackImage, markImageUrlFailed } from "@/lib/marketplace/bag-image-resolver";
import { isPickupWindowActive, getVietnamCurrentMinutes } from "@/lib/marketplace/pickup-window";

interface EditorialStageProps {
  dish: Listing;
  dishIndex: number;
  totalDishes: number;
  onNext: () => void;
  onPrev: () => void;
}

export function EditorialStage({
  dish,
  dishIndex,
  totalDishes,
  onNext,
  onPrev,
}: EditorialStageProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const heroImageRef = useRef<HTMLDivElement>(null);
  const leftNarrativeRef = useRef<HTMLDivElement>(null);
  const rightPurchasingRef = useRef<HTMLDivElement>(null);
  const [currentDish, setCurrentDish] = useState<Listing>(dish);

  const savings = currentDish.originalPrice - currentDish.price;
  const discountPercent = Math.round((savings / currentDish.originalPrice) * 100);

  const currentMinutes = getVietnamCurrentMinutes().totalMinutes;
  const isWindowOpen = isPickupWindowActive(currentDish.pickup, currentMinutes);

  // Coordinated GSAP transition matching V6 ease and timing
  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prefersReducedMotion) {
      setCurrentDish(dish);
      return;
    }

    const tl = gsap.timeline();

    tl.to(heroImageRef.current, {
      opacity: 0.45,
      scale: 0.98,
      duration: 0.18,
      ease: "power2.in",
      onComplete: () => {
        setCurrentDish(dish);
      },
    });

    tl.fromTo(
      heroImageRef.current,
      { opacity: 0.45, scale: 0.98 },
      { opacity: 1, scale: 1, duration: 0.38, ease: "power2.out" }
    );

    if (leftNarrativeRef.current) {
      tl.fromTo(
        leftNarrativeRef.current.children,
        { opacity: 0, y: 8 },
        { opacity: 1, y: 0, duration: 0.3, stagger: 0.04, ease: "power2.out" },
        "-=0.25"
      );
    }

    if (rightPurchasingRef.current) {
      tl.fromTo(
        rightPurchasingRef.current.children,
        { opacity: 0, y: 8 },
        { opacity: 1, y: 0, duration: 0.3, stagger: 0.04, ease: "power2.out" },
        "-=0.25"
      );
    }

    return () => {
      tl.kill();
    };
  }, [dish]);

  return (
    <article
      ref={containerRef}
      className="v6-unified-hero-stage"
      aria-label={`Trưng bày món: ${currentDish.title} tại ${currentDish.store}`}
    >
      <div className="v6-three-zone-grid">
        {/* -------------------------------------------------------------
            ZONE 1 (LEFT ~30%): NARRATIVE & STORE CONTEXT
            ------------------------------------------------------------- */}
        <div ref={leftNarrativeRef} className="v6-zone-narrative">
          <div className="v6-narrative-header">
            <div className="v6-campaign-kicker-line">
              <span className="v6-kicker-dot" />
              <span>THE DINNER EDITION · SÀI GÒN</span>
            </div>
            <div className="v6-store-region-line">
              <span>{currentDish.district}</span>
              <span>·</span>
              <span>TP. Hồ Chí Minh</span>
            </div>
            <h3 className="v6-store-name">{currentDish.store}</h3>
          </div>

          <h1 className="v6-dish-title">{currentDish.title}</h1>

          <p className="v6-dish-description">"{currentDish.description}"</p>

          <div className="v6-context-bullets">
            <div className="v6-bullet-item">
              <span className="v6-bullet-dot" />
              <span>Chế biến và chuẩn bị tươi ngon trong ngày</span>
            </div>
            <div className="v6-bullet-item">
              <span className="v6-bullet-dot" />
              <span>Đóng gói cẩn thận trước giờ đóng cửa quán</span>
            </div>
            <div className="v6-bullet-item">
              <span className="v6-bullet-dot" />
              <span>Cùng quán chung tay giảm thiểu lãng phí thực phẩm</span>
            </div>
          </div>

          <div className="v6-dish-order-indicator">
            <span className="v6-order-tag">Phần ăn 0{dishIndex + 1} / 0{totalDishes}</span>
            <span className="v6-verified-tag">✓ Quán đối tác tin cậy</span>
          </div>
        </div>

        {/* -------------------------------------------------------------
            ZONE 2 (CENTER ~42%): SCULPTURAL PRODUCT ART DIRECTION
            (Identical signature arched silhouette to Product Detail V6)
            ------------------------------------------------------------- */}
        <div className="v6-zone-sculptural">
          {/* Ambient Lighting & Atmospheric Watermark */}
          <div className="v6-sculptural-glow-backdrop" aria-hidden="true">
            <div className="v6-radial-glow" />
            <span className="v6-category-watermark">{currentDish.category}</span>
          </div>

          {/* Arched Sculptural Product Photography */}
          <div ref={heroImageRef} className="v6-arched-photo-wrap group">
            <div className="v6-arched-frame">
              <img
                src={currentDish.image}
                alt={currentDish.title}
                className="v6-arched-img"
                loading="eager"
                onError={(e) => {
                  markImageUrlFailed(currentDish.image);
                  e.currentTarget.src = getCategoryFallbackImage(currentDish.category);
                }}
              />

              {/* Quick Tactile Cycle Controls */}
              <div className="v6-cycle-arrows">
                <button
                  type="button"
                  onClick={onPrev}
                  className="v6-cycle-arrow-btn"
                  aria-label="Xem món trước đó"
                  title="Món trước đó"
                >
                  ‹
                </button>
                <button
                  type="button"
                  onClick={onNext}
                  className="v6-cycle-arrow-btn"
                  aria-label="Xem món tiếp theo"
                  title="Món tiếp theo"
                >
                  ›
                </button>
              </div>
            </div>

            {/* Honest Photography Disclosure matching V6 */}
            <div className="v6-photo-disclosure">
              Hình ảnh minh họa phần ăn · Thành phần cụ thể được tuyển chọn theo ngày tại quán
            </div>
          </div>
        </div>

        {/* -------------------------------------------------------------
            ZONE 3 (RIGHT ~28%): RESERVATION & PURCHASING CONTROLS
            ------------------------------------------------------------- */}
        <div ref={rightPurchasingRef} className="v6-zone-purchasing">
          {/* Price Presentation matching V6 */}
          <div className="v6-price-block">
            <div className="v6-price-label">Giá cứu bữa hôm nay</div>
            <div className="v6-price-figures">
              <span className="v6-price-rescue">{formatPrice(currentDish.price)}</span>
              <span className="v6-price-original">
                {formatPrice(currentDish.originalPrice)}
              </span>
            </div>
            <div className="v6-price-savings">
              Tiết kiệm {formatPrice(savings)} so với giá gốc (-{discountPercent}%)
            </div>
          </div>

          {/* Logistics & Inventory Roster */}
          <div className="v6-logistics-roster">
            <div className="v6-roster-row">
              <span className="v6-roster-key">Khung giờ nhận:</span>
              <div className="v6-roster-val-group">
                <span className="v6-roster-time">{currentDish.pickup}</span>
                <span
                  className={`v6-roster-status-pill ${
                    isWindowOpen ? "is-open" : "is-upcoming"
                  }`}
                >
                  {isWindowOpen ? "Đang mở nhận" : "Chưa đến giờ"}
                </span>
              </div>
            </div>

            <div className="v6-roster-row">
              <span className="v6-roster-key">Ngày áp dụng:</span>
              <span className="v6-roster-day">Hôm nay</span>
            </div>

            <div className="v6-roster-row">
              <span className="v6-roster-key">Tình trạng túi:</span>
              <span className="v6-roster-stock">
                Còn <strong>{currentDish.stock} phần</strong> sẵn sàng
              </span>
            </div>
          </div>

          {/* Primary Action Button (Accurately describes navigating to V6 detail) */}
          <div className="v6-cta-container">
            <Link
              to="/bags/$id"
              params={{ id: currentDish.id }}
              onClick={() =>
                trackAnalyticsEvent("bag_card_click", {
                  bag_id: currentDish.id,
                  store_id: currentDish.storeId,
                  category: currentDish.category,
                  entry_point: "dinner_edition",
                })
              }
              className="v6-primary-reserve-btn"
              aria-label={`Xem chi tiết và giữ phần ăn ${currentDish.title} giá ${formatPrice(currentDish.price)}`}
            >
              <span>Xem chi tiết & giữ túi — {formatPrice(currentDish.price)}</span>
              <span aria-hidden="true">→</span>
            </Link>

            <p className="v6-cta-microcopy">
              Thanh toán trực tiếp tại quán khi nhận túi.
            </p>
            <p className="v6-cta-subnote">
              Không thu tiền trước · Miễn phí hủy nếu có việc đột xuất
            </p>
          </div>
        </div>
      </div>
    </article>
  );
}
