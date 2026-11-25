import { useState, useCallback, useEffect } from "react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { catalog, type Listing } from "@/lib/marketplace/catalog";
import { trackEvent } from "@/lib/marketplace/events";
import { transitionBridge } from "@/lib/marketplace/transition-bridge";
import { DinnerFlipClock } from "./dinner-flip-clock";
import { DinnerGallery } from "./dinner-gallery";
import { BehindTheDinner } from "./behind-the-dinner";
import { DinnerRoulette } from "./dinner-roulette";
import "./dinner-edition.css";

export interface DinnerEditionProps {
  embedded?: boolean;
  originRoute?: string;
}

export function DinnerEdition({
  embedded = false,
  originRoute,
}: DinnerEditionProps = {}) {
  const listings: readonly Listing[] = catalog;
  const location = useLocation();
  const navigate = useNavigate();

  const effectiveOrigin = originRoute ?? (embedded ? "/" : "/v10");

  // Read bag ID from router search or active reverse transition payload
  const searchBag = (location.search as { bag?: string })?.bag;
  const targetBagId = searchBag || transitionBridge.getActiveBagId();

  const [selectedIndex, setSelectedIndex] = useState<number>(() => {
    if (targetBagId) {
      const idx = listings.findIndex((item) => item.id === targetBagId);
      if (idx !== -1) return idx;
    }
    return 0;
  });

  // Keep state in sync if searchBag changes (e.g. browser back/forward, deep link, or logo click)
  useEffect(() => {
    if (searchBag) {
      const idx = listings.findIndex((item) => item.id === searchBag);
      if (idx !== -1 && idx !== selectedIndex) {
        setSelectedIndex(idx);
      }
    } else if (!searchBag && selectedIndex !== 0) {
      setSelectedIndex(0);
    }
  }, [searchBag, listings, selectedIndex]);

  const handleSelectIndex = useCallback(
    (index: number) => {
      setSelectedIndex(index);
      const dish = listings[index];
      if (dish) {
        const currentSearchBag = (location.search as { bag?: string })?.bag;
        if (currentSearchBag !== dish.id) {
          // Update URL search query cleanly without reload on the active route
          // resetScroll: false prevents TanStack Router from resetting scroll position to top (0, 0)
          void navigate({
            to: effectiveOrigin,
            search: { bag: dish.id },
            replace: true,
            resetScroll: false,
          });
        }

        trackEvent("view_item", {
          dishId: dish.id,
          dishTitle: dish.title,
          storeName: dish.store,
          edition: "V10_SIGNATURE_EXPERIENCE",
        });
      }
    },
    [listings, navigate, effectiveOrigin, location.search]
  );

  const handleNext = useCallback(() => {
    const nextIdx = (selectedIndex + 1) % listings.length;
    handleSelectIndex(nextIdx);
  }, [selectedIndex, listings.length, handleSelectIndex]);

  const handlePrev = useCallback(() => {
    const prevIdx = (selectedIndex - 1 + listings.length) % listings.length;
    handleSelectIndex(prevIdx);
  }, [selectedIndex, listings.length, handleSelectIndex]);

  return (
    <div
      id="dinner-edition"
      className={`v6-unified-page-root ${embedded ? "cbt-dinner-edition-embedded" : ""}`}
    >
      {/* Target anchor for backward compatibility with existing #danh-muc links */}
      <span id="danh-muc" className="sr-only" aria-hidden="true" />

      {/* ===================================================================
          1. MAIN NAVIGATION (Rendered only on standalone /v10)
          =================================================================== */}
      {!embedded && (
        <header className="v6-unified-header">
          <div className="v6-header-inner">
            <Link
              to="/explore"
              className="v6-nav-back-link"
              aria-label="Khám phá các túi khác trên sàn Cứu Bữa Tối"
            >
              <ArrowLeft size={15} />
              <span className="hidden sm:inline">Khám phá túi khác</span>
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
              className="v6-brand-logo"
              aria-label="Về trang chủ Cứu Bữa Tối"
            >
              <span>Cứu Bữa Tối</span>
              <span className="v6-brand-sub">· The Dinner Edition</span>
            </Link>

            <div className="v6-nav-actions">
              <DinnerRoulette
                listings={listings}
                currentIndex={selectedIndex}
                onSelectIndex={handleSelectIndex}
              />
            </div>
          </div>
        </header>
      )}

      {/* ===================================================================
          STANDALONE COMPOSITION (/v10): Flip Clock at top, then Main & Footer
          =================================================================== */}
      {!embedded && <DinnerFlipClock listings={listings} variant="forest" />}

      {!embedded ? (
        <main className="v6-unified-main">
          <DinnerGallery
            listings={listings}
            selectedIndex={selectedIndex}
            onSelectIndex={handleSelectIndex}
            onNext={handleNext}
            onPrev={handlePrev}
            originRoute={effectiveOrigin}
          />

          {/* Stories from Partner Kitchens */}
          <BehindTheDinner />
        </main>
      ) : (
        /* ===================================================================
           HOMEPAGE EMBEDDED COMPOSITION (/):
           Gallery -> Filmstrip -> The Dinner Flip Clock (Champagne) -> Behind the Dinner
           =================================================================== */
        <div className="cbt-embedded-flow">
          {/* 1. Dinner Gallery & Food Filmstrip / Today's Menu */}
          <div className="v6-unified-main cbt-embedded-gallery-wrap">
            <DinnerGallery
              listings={listings}
              selectedIndex={selectedIndex}
              onSelectIndex={handleSelectIndex}
              onNext={handleNext}
              onPrev={handlePrev}
              originRoute={effectiveOrigin}
            />
          </div>

          {/* 2. The Dinner Flip Clock (Champagne Edition: Warm Cream Canvas & Champagne Progress) */}
          <DinnerFlipClock listings={listings} variant="champagne" />

          {/* Subtle Editorial Hairline Divider between Clock and Kitchen Stories */}
          <div className="cbt-section-editorial-divider" aria-hidden="true">
            <div className="cbt-editorial-divider-line" />
          </div>

          {/* 3. Behind the Dinner / Chuyện gian bếp */}
          <div className="v6-unified-main cbt-embedded-kitchen-wrap">
            <BehindTheDinner />
          </div>
        </div>
      )}

      {/* ===================================================================
          4. UNIFIED EDITORIAL FOOTER (Rendered only on standalone /v10)
          =================================================================== */}
      {!embedded && (
        <footer className="v6-unified-footer">
          <div className="v6-footer-inner">
            <div className="v6-footer-col-left">
              <span className="v6-footer-brand-title">VỪA NGON VỪA HỜI</span>
              <p className="v6-footer-statement">
                Nền tảng kết nối ẩm thực bền vững tại TP.HCM. Mỗi phần ăn được trao đi trong chiều tà là một ngọn lửa ấm được giữ lại trong lòng thành phố.
              </p>
            </div>

            <div className="v6-footer-col-right">
              <Link
                to="/explore"
                className="v6-footer-catalog-link"
                aria-label="Khám phá toàn bộ danh mục trên sàn"
              >
                <span>Xem toàn bộ túi trên sàn →</span>
              </Link>
              <span className="v6-footer-copyright">
                Vừa Ngon Vừa Hời · TP. Hồ Chí Minh, Việt Nam · © 2026
              </span>
            </div>
          </div>
        </footer>
      )}
    </div>
  );
}
