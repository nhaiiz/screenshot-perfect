import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import gsap from "gsap";
import type { Listing } from "@/lib/marketplace/catalog";
import { formatPrice } from "@/lib/marketplace/catalog";
import { transitionBridge } from "@/lib/marketplace/transition-bridge";
import { DinnerRoulette } from "./dinner-roulette";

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
  const currentDish = listings[selectedIndex] ?? listings[0]!;

  const [activeDish, setActiveDish] = useState<Listing>(currentDish);
  const photoWrapRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const narrativeRef = useRef<HTMLDivElement>(null);

  const savings = activeDish.originalPrice - activeDish.price;
  const discountPercent = activeDish.originalPrice > 0 ? Math.round((savings / activeDish.originalPrice) * 100) : 0;

  const availability = activeDish.schedule?.availability;
  const isWindowOpen = availability === "open" && activeDish.stock > 0;
  const availabilityLabel = {
    opens_later: "Chưa đến giờ đặt", open: "Đang nhận đặt", paused: "Tạm dừng nhận đặt",
    closed: "Đã đóng nhận đặt", sold_out: "Đã hết phần",
  }[availability ?? "closed"];

  // Check and register reverse transition if returning from Product Detail V6
  useEffect(() => {
    if (imageRef.current && transitionBridge.isReverseActive(activeDish.id)) {
      transitionBridge.registerReverseDestination(activeDish.id, imageRef.current);
    }
  }, [activeDish.id]);

  // Smooth cross-fade when switching dishes in the gallery
  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prefersReducedMotion) {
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

  // Keyboard navigation: Arrow keys & 1-9
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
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

  // Signature Experience 03: The Dinner Reveal (Shared-element transition)
  const handleExploreBag = (e: React.MouseEvent) => {
    e.preventDefault();
    const currentOrigin =
      originRoute ||
      (typeof window !== "undefined" ? window.location.pathname : "/");
    const currentScrollY =
      typeof window !== "undefined" ? window.scrollY : 0;

    if (imageRef.current) {
      // Start shared element transition bridge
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
        { originRoute: currentOrigin, originScrollY: currentScrollY }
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
    <div className="cbt-dinner-gallery-root" aria-label="Triển lãm các phần ăn The Dinner Edition">
      {/* ===================================================================
          1. TWO-ZONE INTERACTIVE DINNER GALLERY (Desktop)
          Left: Arched Food Protagonist (~52%) | Right: Concise Discovery Info (~48%)
          =================================================================== */}
      <section className="cbt-gallery-stage" aria-label={`Món ăn: ${activeDish.title}`}>
        <div className="cbt-gallery-two-zone-grid">
          {/* -------------------------------------------------------------
              ZONE 1 (LEFT ~52%): LARGE ARCHED FOOD PROTAGONIST
              Visible immediately without scrolling on desktop at scrollY = 0.
              ------------------------------------------------------------- */}
          <div className="cbt-gallery-left-visual">
            {/* Ambient Lighting & Atmosphere */}
            <div className="cbt-visual-backdrop" aria-hidden="true">
              <div className="cbt-visual-glow" />
            </div>

            {/* Arched Sculptural Product Frame */}
            <div ref={photoWrapRef} className="cbt-gallery-photo-card group">
              <div className="cbt-gallery-photo-inner">
                <img
                  ref={imageRef}
                  id="gallery-hero-image"
                  src={activeDish.image}
                  alt={activeDish.title}
                  className="cbt-gallery-hero-img"
                  loading="eager"
                />

                {/* Tactical cycling controls */}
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
              </div>
            </div>
          </div>

          {/* -------------------------------------------------------------
              ZONE 2 (RIGHT ~48%): CONCISE ESSENTIAL DISCOVERY INFO
              Focused on core purchase decisions without duplicating V6 lists.
              ------------------------------------------------------------- */}
          <div ref={narrativeRef} className="cbt-gallery-right-info">
            {/* Store & District Badge */}
            <div className="cbt-info-merchant-tag">
              <span className="cbt-merchant-district">{activeDish.district}</span>
              <span className="cbt-merchant-sep">·</span>
              <span className="cbt-merchant-name">{activeDish.store}</span>
            </div>

            {/* Product Name */}
            <h1 className="cbt-info-dish-title">{activeDish.title}</h1>

            {/* Short Dish Description */}
            <p className="cbt-info-dish-desc">"{activeDish.description}"</p>

            {/* Rescue Price & Original Price with Savings Badge */}
            <div className="cbt-gallery-price-block">
              <div className="cbt-price-main-row">
                <span className="cbt-price-val">{formatPrice(activeDish.price)}</span>
                <span className="cbt-original-price">{formatPrice(activeDish.originalPrice)}</span>
                <span className="cbt-savings-badge">
                  Tiết kiệm {formatPrice(savings)} (-{discountPercent}%)
                </span>
              </div>
            </div>

            {/* Logistics & Stock Status */}
            <div className="cbt-gallery-logistics-bar">
              <div className="cbt-logistics-item">
                <span className="cbt-logistics-label">Khung giờ nhận:</span>
                <div className="cbt-logistics-value-wrap">
                  <span className="cbt-pickup-time">{activeDish.pickup}</span>
                  <span
                    className={`cbt-status-chip ${
                      isWindowOpen ? "status-open" : "status-waiting"
                    }`}
                  >
                    {availabilityLabel}
                  </span>
                </div>
              </div>

              <div className="cbt-logistics-sep" aria-hidden="true">·</div>

              <div className="cbt-logistics-item">
                <span className="cbt-logistics-label">Tình trạng:</span>
                <span className="cbt-stock-val">
                  Còn <strong>{activeDish.stock} phần</strong> hôm nay
                </span>
              </div>
            </div>

            {/* Primary Action Button: Triggers Shared-Element Reveal */}
            <div className="cbt-cta-group">
              <button
                type="button"
                onClick={handleExploreBag}
                className="cbt-primary-explore-btn"
                aria-label={`Khám phá túi ${activeDish.title} giá ${formatPrice(activeDish.price)}`}
              >
                <span>Khám phá túi này →</span>
              </button>

              <p className="cbt-cta-reassurance">
                Thanh toán trực tiếp tại quán khi nhận túi
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ===================================================================
          2. PHOTOGRAPHY-LED FILMSTRIP CAROUSEL
          =================================================================== */}
      <section className="cbt-filmstrip-section" aria-label="Thanh phim ảnh duyệt các phần ăn">
        <div className="cbt-filmstrip-header">
          <div className="cbt-filmstrip-title-group">
            <span className="cbt-filmstrip-kicker">THỰC ĐƠN HÔM NAY</span>
            <span className="cbt-filmstrip-sep">·</span>
            <span className="cbt-filmstrip-count">{listings.length} phần ăn đã lên quầy</span>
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
            const isSoldOut = item.stock <= 0;
            const itemSavings = item.originalPrice - item.price;
            const itemDiscount = Math.round((itemSavings / item.originalPrice) * 100);

            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                disabled={isSoldOut}
                onClick={() => onSelectIndex(index)}
                className={`cbt-filmstrip-item ${isSelected ? "is-selected" : ""} ${
                  isSoldOut ? "is-sold-out" : ""
                }`}
              >
                {/* Arched Miniature Preview */}
                <div className="cbt-thumb-frame">
                  <img
                    src={item.image}
                    alt=""
                    aria-hidden="true"
                    className="cbt-thumb-img"
                    loading="lazy"
                  />
                  <span className="cbt-thumb-badge">0{index + 1}</span>
                  {isSelected && <span className="cbt-thumb-indicator">✦ Đang chọn</span>}
                </div>

                {/* Thumbnail Metadata */}
                <div className="cbt-thumb-meta">
                  <div className="cbt-thumb-top-line">
                    <span className="cbt-thumb-title">{item.title}</span>
                    <span className="cbt-thumb-discount">-{itemDiscount}%</span>
                  </div>
                  <div className="cbt-thumb-store-line">
                    <span className="cbt-thumb-store">{item.store}</span>
                    <span className="cbt-thumb-district">({item.district})</span>
                  </div>
                  <div className="cbt-thumb-price-line">
                    <span className="cbt-thumb-price">{formatPrice(item.price)}</span>
                    <span className="cbt-thumb-stock">Còn {item.stock}</span>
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
