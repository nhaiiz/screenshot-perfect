import { useEffect, useRef } from "react";
import type { Listing } from "@/lib/marketplace/catalog";
import { formatPrice } from "@/lib/marketplace/catalog";
import { getCategoryFallbackImage, markImageUrlFailed } from "@/lib/marketplace/bag-image-resolver";
import { isPickupWindowActive, getVietnamCurrentMinutes } from "@/lib/marketplace/pickup-window";

interface EditorialMenuProps {
  listings: readonly Listing[];
  selectedIndex: number;
  onSelectIndex: (index: number) => void;
}

export function EditorialMenu({
  listings,
  selectedIndex,
  onSelectIndex,
}: EditorialMenuProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const currentMinutes = getVietnamCurrentMinutes().totalMinutes;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (listings.length === 0) return;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        onSelectIndex((selectedIndex + 1) % listings.length);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        onSelectIndex((selectedIndex - 1 + listings.length) % listings.length);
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
  }, [listings, selectedIndex, onSelectIndex]);

  if (listings.length === 0) {
    return (
      <div className="v6-tray-empty" role="status">
        <p>Hôm nay tất cả túi cứu bữa đã được đặt trước. Hẹn gặp lại bạn vào buổi chiều mai!</p>
      </div>
    );
  }

  return (
    <nav
      className="v6-dish-tray-nav"
      aria-label="Thanh lựa chọn nhanh các phần ăn cứu bữa tối nay"
      ref={containerRef}
    >
      <div className="v6-dish-tray-header">
        <div className="v6-tray-caption">
          <span className="v6-tray-kicker">CHỌN PHẦN ĂN ĐỂ KHÁM PHÁ</span>
          <span className="v6-tray-sep">·</span>
          <span className="v6-tray-count">{listings.length} món sẵn có</span>
        </div>
        <span className="v6-tray-keyboard-hint">Dùng phím mũi tên hoặc 1–4 để chuyển món</span>
      </div>

      <div className="v6-dish-tray-grid" role="tablist">
        {listings.map((item, index) => {
          const isActive = index === selectedIndex;
          const isSoldOut = item.stock <= 0;
          const savings = item.originalPrice - item.price;
          const discountPercent = Math.round((savings / item.originalPrice) * 100);
          const isWindowActive = isPickupWindowActive(item.pickup, currentMinutes);

          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-disabled={isSoldOut}
              disabled={isSoldOut}
              onClick={() => onSelectIndex(index)}
              className={`v6-tray-card ${isActive ? "is-selected" : ""} ${
                isSoldOut ? "is-sold-out" : ""
              }`}
            >
              {/* Arched Mini Thumbnail matching V6 shape */}
              <div className="v6-tray-thumb-wrap">
                <img
                  src={item.image}
                  alt=""
                  aria-hidden="true"
                  className="v6-tray-thumb-img"
                  loading="lazy"
                  onError={(e) => {
                    markImageUrlFailed(item.image);
                    e.currentTarget.src = getCategoryFallbackImage(item.category);
                  }}
                />
                <span className="v6-tray-index">0{index + 1}</span>
              </div>

              {/* Dish Meta */}
              <div className="v6-tray-meta-col">
                <div className="v6-tray-title-row">
                  <h4 className="v6-tray-dish-name">{item.title}</h4>
                  <span className="v6-tray-discount-tag">-{discountPercent}%</span>
                </div>

                <div className="v6-tray-store-row">
                  <span className="v6-tray-store-name">{item.store}</span>
                  <span className="v6-tray-district">{item.district}</span>
                </div>

                <div className="v6-tray-pricing-row">
                  <span className="v6-tray-price">{formatPrice(item.price)}</span>
                  <span
                    className={`v6-tray-stock-status ${
                      isSoldOut ? "is-out" : isWindowActive ? "is-live" : "is-waiting"
                    }`}
                  >
                    {isSoldOut ? "Hết túi" : `Còn ${item.stock} túi`}
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
