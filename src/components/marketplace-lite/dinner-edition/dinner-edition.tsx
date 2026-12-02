import { useState, useCallback, useEffect, useRef } from "react";
import { Link, useLocation, useNavigate, useRouter } from "@tanstack/react-router";
import { ArrowLeft, Leaf, RefreshCw, UtensilsCrossed } from "lucide-react";
import { BrandLogo } from "../brand-logo";
import type { Listing } from "@/lib/marketplace/catalog";
import { loadPublicCatalogSnapshot, type PublicPartnerStore } from "@/lib/marketplace/checkout";
import {
  getCachedPublicListings,
  getCachedPublicStores,
  isNetworkConstrainedForPrefetch,
  loadPublicCatalogCached,
  preloadAndDecodeImage,
} from "@/lib/marketplace/public-catalog-cache";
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

export function DinnerEdition(
  props: DinnerEditionProps & {
    stores?: readonly PublicPartnerStore[];
    listings?: readonly Listing[];
    catalogStatus?: CatalogStatus;
    onRetry?: () => void;
  } = {}
) {
  return props.listings !== undefined ? (
    <DinnerEditionContent
      {...props}
      stores={props.stores ?? []}
      listings={props.listings}
      catalogStatus={props.catalogStatus ?? "ready"}
    />
  ) : (
    <StandaloneDinnerEdition {...props} />
  );
}

function StandaloneDinnerEdition(props: DinnerEditionProps) {
  const [stores, setStores] = useState<PublicPartnerStore[]>(() => getCachedPublicStores() ?? []);
  const [listings, setListings] = useState<Listing[]>(() => getCachedPublicListings() ?? []);
  const [status, setStatus] = useState<CatalogStatus>(() =>
    getCachedPublicListings() && getCachedPublicStores() ? "ready" : "loading"
  );
  const [attempt, retry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const hasWarmCache = Boolean(getCachedPublicListings() && getCachedPublicStores());
    if (!hasWarmCache || attempt > 0) {
      if (!hasWarmCache) setStatus("loading");
    }
    void loadPublicCatalogCached(loadPublicCatalogSnapshot, controller.signal, {
      force: attempt > 0,
    })
      .then((snapshot) => {
        if (controller.signal.aborted) return;
        setStores(snapshot.stores);
        setListings(snapshot.listings);
        setStatus("ready");
      })
      .catch(() => {
        if (!controller.signal.aborted && !(getCachedPublicListings() && getCachedPublicStores())) {
          setStatus("error");
        }
      });
    return () => controller.abort();
  }, [attempt]);

  return (
    <DinnerEditionContent
      {...props}
      stores={stores}
      listings={listings}
      catalogStatus={status}
      onRetry={() => retry((n) => n + 1)}
    />
  );
}

function DinnerEditionContent({
  embedded = false,
  originRoute,
  stores,
  listings,
  catalogStatus,
  onRetry,
}: DinnerEditionProps & {
  stores: readonly PublicPartnerStore[];
  listings: readonly Listing[];
  catalogStatus: CatalogStatus;
  onRetry?: (() => void) | undefined;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const router = useRouter({ warn: false });
  const preloadedBagRouteRef = useRef(false);

  const effectiveOrigin = originRoute ?? (embedded ? "/" : "/v10");

  const searchBag = (location.search as { bag?: string })?.bag;
  const targetBagId = searchBag || transitionBridge.getActiveBagId();

  const [selectedIndex, setSelectedIndex] = useState<number>(() => {
    if (targetBagId) {
      const idx = listings.findIndex((item) => item.id === targetBagId);
      if (idx !== -1) return idx;
    }
    return 0;
  });

  useEffect(() => {
    if (listings.length > 0 && listings[selectedIndex]) {
      preloadAndDecodeImage(listings[selectedIndex]!.image);
    }
    if (
      !preloadedBagRouteRef.current &&
      listings.length > 0 &&
      !isNetworkConstrainedForPrefetch() &&
      router &&
      typeof router.preloadRoute === "function"
    ) {
      preloadedBagRouteRef.current = true;
      const target = listings[selectedIndex] ?? listings[0];
      if (target) {
        void router
          .preloadRoute({
            to: "/bags/$id",
            params: { id: target.id },
            search: { from: effectiveOrigin },
          })
          .catch(() => {});
      }
    }
  }, [listings, selectedIndex, router, effectiveOrigin]);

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
          edition: "DINNER_EDITION",
        });
      }
    },
    [listings, navigate, effectiveOrigin, location.search]
  );

  const handleNext = useCallback(() => {
    if (listings.length === 0) return;
    const nextIdx = (selectedIndex + 1) % listings.length;
    handleSelectIndex(nextIdx);
  }, [selectedIndex, listings.length, handleSelectIndex]);

  const handlePrev = useCallback(() => {
    if (listings.length === 0) return;
    const prevIdx = (selectedIndex - 1 + listings.length) % listings.length;
    handleSelectIndex(prevIdx);
  }, [selectedIndex, listings.length, handleSelectIndex]);

  const resolvedSelectedIndex = Math.max(
    0,
    targetBagId ? listings.findIndex((item) => item.id === targetBagId) : selectedIndex
  );

  const gallery =
    catalogStatus === "ready" && listings.length > 0 ? (
      <DinnerGallery
        listings={listings}
        selectedIndex={resolvedSelectedIndex >= 0 ? resolvedSelectedIndex : 0}
        onSelectIndex={handleSelectIndex}
        onNext={handleNext}
        onPrev={handlePrev}
        originRoute={effectiveOrigin}
      />
    ) : (
      <section
        className="mx-auto max-w-xl rounded-[20px] border border-[#E8E8E8] bg-[#F7F8F7] px-6 py-12 text-center"
        aria-live="polite"
      >
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-[12px] bg-[#FFF0E6] text-[#C3441B]">
          {catalogStatus === "loading" ? (
            <RefreshCw size={20} className="animate-spin" aria-hidden="true" />
          ) : catalogStatus === "error" ? (
            <Leaf size={20} aria-hidden="true" />
          ) : (
            <UtensilsCrossed size={20} aria-hidden="true" />
          )}
        </div>
        <h2 className="font-display text-2xl font-bold tracking-[-0.02em] text-[#182420]">
          {catalogStatus === "loading"
            ? "Đang tải thực đơn hôm nay…"
            : catalogStatus === "error"
              ? "Chưa thể tải thực đơn hôm nay"
              : "Chưa có túi phần ăn nào được công bố lịch"}
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[#54625E]">
          {catalogStatus === "loading"
            ? "Hệ thống đang đồng bộ danh mục phần ăn và khung giờ nhận từ các bếp đối tác."
            : catalogStatus === "error"
              ? "Kết nối tạm thời bị gián đoạn. Vui lòng thử tải lại để xem danh sách phần ăn mới nhất."
              : "Các gian bếp đối tác đang chuẩn bị thực đơn chiều tối. Bạn có thể quay lại kiểm tra trước khung giờ đóng quầy."}
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          {catalogStatus === "error" && onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-[12px] bg-[#C3441B] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#A63612]"
            >
              <RefreshCw size={15} aria-hidden="true" />
              <span>Thử lại</span>
            </button>
          )}
          {effectiveOrigin !== "/explore" && (
            <Link
              to="/explore"
              className="inline-flex min-h-[44px] items-center rounded-[12px] border border-[#D4D8D6] bg-white px-5 py-2.5 text-sm font-semibold text-[#182420] hover:bg-[#FFF0E6]"
            >
              Xem trang Khám phá
            </Link>
          )}
          <Link
            to="/my-reservations"
            className="inline-flex min-h-[44px] items-center px-3 py-2 text-sm font-semibold text-[#C3441B] underline underline-offset-4 hover:text-[#A63612]"
          >
            Vé của tôi
          </Link>
        </div>
      </section>
    );

  return (
    <div
      id="dinner-edition"
      className={`v6-unified-page-root ${embedded ? "cbt-dinner-edition-embedded" : ""}`}
    >
      <span id="danh-muc" className="sr-only" aria-hidden="true" />

      {/* 1. MAIN NAVIGATION (Rendered only on standalone /v10) */}
      {!embedded && (
        <header className="v6-unified-header">
          <div className="v6-header-inner">
            <Link
              to="/explore"
              className="v6-nav-back-link"
              aria-label="Khám phá các túi khác trên sàn Vừa Ngon Vừa Hời"
            >
              <ArrowLeft size={15} aria-hidden="true" />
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
              <BrandLogo variant="header" />
              <span>Vừa Ngon Vừa Hời</span>
            </Link>

            <div className="v6-nav-actions">
              {listings.length > 0 && (
                <DinnerRoulette
                  listings={listings}
                  currentIndex={selectedIndex}
                  onSelectIndex={handleSelectIndex}
                />
              )}
            </div>
          </div>
        </header>
      )}

      {/* STANDALONE COMPOSITION (/v10) */}
      {!embedded && <DinnerFlipClock listings={listings} variant="forest" />}

      {!embedded ? (
        <main className="v6-unified-main">
          {gallery}
          <BehindTheDinner
            stores={stores}
            listings={listings}
            catalogStatus={catalogStatus}
            onRetry={onRetry}
          />
        </main>
      ) : (
        /* HOMEPAGE EMBEDDED COMPOSITION (/):
           Gallery -> Full-Bleed Forest Dinner Clock -> Behind the Dinner */
        <div className="cbt-embedded-flow">
          <div className="v6-unified-main cbt-embedded-gallery-wrap">{gallery}</div>

          {/* Signature Full-Bleed Forest Green Dinner Clock with Ticket Perforation */}
          <DinnerFlipClock listings={listings} variant="forest" />

          <div className="v6-unified-main cbt-embedded-kitchen-wrap">
            <BehindTheDinner
              stores={stores}
              listings={listings}
              catalogStatus={catalogStatus}
              onRetry={onRetry}
            />
          </div>
        </div>
      )}

      {/* 4. UNIFIED EDITORIAL FOOTER (Rendered only on standalone /v10) */}
      {!embedded && (
        <footer className="v6-unified-footer">
          <div className="v6-footer-inner">
            <div className="v6-footer-col-left">
              <span className="v6-footer-brand-title">VỪA NGON VỪA HỜI</span>
              <p className="v6-footer-statement">
                Nền tảng kết nối bữa tối cuối ngày tại TP. Hồ Chí Minh. Đặt giữ trực tuyến miễn phí,
                thanh toán trực tiếp tại cửa hàng.
              </p>
            </div>

            <div className="v6-footer-col-right">
              <div className="flex flex-wrap items-center gap-4">
                <Link to="/my-reservations" className="v6-footer-catalog-link">
                  Vé của tôi
                </Link>
                <Link
                  to="/explore"
                  className="v6-footer-catalog-link"
                  aria-label="Khám phá toàn bộ danh mục trên sàn"
                >
                  <span>Xem toàn bộ túi hôm nay →</span>
                </Link>
              </div>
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
