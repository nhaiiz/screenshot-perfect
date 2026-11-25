import { useState, useCallback, useEffect } from "react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import type { Listing } from "@/lib/marketplace/catalog";
import { loadMarketplaceListings } from "@/lib/marketplace/checkout";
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

type CatalogStatus = "loading" | "ready" | "error";

export function DinnerEdition(props: DinnerEditionProps & {
  listings?: readonly Listing[];
  catalogStatus?: CatalogStatus;
  onRetry?: () => void;
} = {}) {
  return props.listings
    ? <DinnerEditionContent {...props} listings={props.listings} catalogStatus={props.catalogStatus ?? "ready"} />
    : <StandaloneDinnerEdition {...props} />;
}

function StandaloneDinnerEdition(props: DinnerEditionProps) {
  const [listings, setListings] = useState<Listing[]>([]);
  const [status, setStatus] = useState<CatalogStatus>("loading");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setStatus("loading");
    void loadMarketplaceListings(controller.signal).then(items => {
      if (controller.signal.aborted) return;
      setListings(items);
      setStatus("ready");
    }).catch(() => {
      if (!controller.signal.aborted) setStatus("error");
    });
    return () => controller.abort();
  }, [attempt]);
  return <DinnerEditionContent {...props} listings={listings} catalogStatus={status} onRetry={() => retry(n => n + 1)} />;
}

function DinnerEditionContent({
  embedded = false,
  originRoute,
  listings,
  catalogStatus,
  onRetry,
}: DinnerEditionProps & { listings: readonly Listing[]; catalogStatus: CatalogStatus; onRetry?: (() => void) | undefined }) {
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
    if (targetBagId) {
      const idx = listings.findIndex((item) => item.id === targetBagId);
      if (idx !== -1 && idx !== selectedIndex) {
        setSelectedIndex(idx);
      }
    } else if (selectedIndex !== 0) {
      setSelectedIndex(0);
    }
  }, [targetBagId, listings, selectedIndex]);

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

  const gallery = catalogStatus === "ready" && listings.length > 0 ? (
    <DinnerGallery
      listings={listings}
      selectedIndex={Math.max(0, targetBagId ? listings.findIndex(item => item.id === targetBagId) : selectedIndex)}
      onSelectIndex={handleSelectIndex}
      onNext={handleNext}
      onPrev={handlePrev}
      originRoute={effectiveOrigin}
    />
  ) : (
    <section className="px-6 py-16 text-center" aria-live="polite">
      <p>{catalogStatus === "loading" ? "Đang tải thực đơn…" :
        catalogStatus === "error" ? "Không tải được thực đơn." : "Chưa có túi đã công bố lịch để hiển thị."}</p>
      {catalogStatus === "error" && <button type="button" className="underline" onClick={onRetry}>Thử lại</button>}
      {effectiveOrigin !== "/explore" && <Link to="/explore" className="ml-3 underline">Khám phá danh mục</Link>}
    </section>
  );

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
              aria-label="Khám phá các túi khác trên sàn Vừa Ngon Vừa Hời"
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
              aria-label="Về trang chủ Vừa Ngon Vừa Hời"
            >
              <span>Vừa Ngon Vừa Hời</span>
              <span className="v6-brand-sub">· The Dinner Edition</span>
            </Link>

            <div className="v6-nav-actions">
              {listings.length > 0 && <DinnerRoulette
                listings={listings}
                currentIndex={selectedIndex}
                onSelectIndex={handleSelectIndex}
              />}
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
          {gallery}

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
          {gallery}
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
