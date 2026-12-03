import { useEffect, useRef, type CSSProperties } from "react";
import { Link } from "@tanstack/react-router";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { trackAnalyticsEvent } from "@/lib/analytics/posthog";
import { ArrowRight, RefreshCw } from "lucide-react";
import type { Category, Listing } from "@/lib/marketplace/catalog";
import { formatVietnamTimeRange, type PublicPartnerStore } from "@/lib/marketplace/checkout";
import { prefersReducedMotion, useScrollRevealOnce } from "@/lib/marketplace/scroll-motion";

if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger);
}

export interface BehindTheDinnerProps {
  stores?: readonly PublicPartnerStore[] | undefined;
  listings?: readonly Listing[] | undefined;
  catalogStatus?: "loading" | "ready" | "error" | undefined;
  onRetry?: (() => void) | undefined;
}

const KITCHEN_CATEGORY_COPY: Record<Category, { label: string; note: string }> = {
  dinner: {
    label: "Cơm & Món mặn buổi tối",
    note: "Bữa tối chuẩn bị trong ngày tại bếp đối tác, đóng gói gọn gàng trước giờ đóng quầy.",
  },
  bakery: {
    label: "Bánh mì & Pastry thủ công",
    note: "Mẻ bánh nướng trong ngày tại tiệm đối tác, dành cho khung giờ chiều tối.",
  },
  vegetarian: {
    label: "Thực đơn chay thanh đạm",
    note: "Món chay chế biến tươi trong ngày từ gian bếp đối tác.",
  },
  cafe: {
    label: "Cà phê & Bánh chiều",
    note: "Thức uống và bánh dùng kèm chuẩn bị trong ngày tại quầy đối tác.",
  },
};

export function BehindTheDinner({
  stores = [],
  listings = [],
  catalogStatus = "ready",
  onRetry,
}: BehindTheDinnerProps = {}) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const asideRef = useRef<HTMLElement | null>(null);
  const { motionClassName } = useScrollRevealOnce(sectionRef, { threshold: 0.12 });

  useEffect(() => {
    if (typeof window === "undefined" || prefersReducedMotion()) return;
    if (!sectionRef.current || !asideRef.current) return;

    const ctx = gsap.context(() => {
      const mm = gsap.matchMedia();
      mm.add("(min-width: 768px)", () => {
        gsap.to(asideRef.current, {
          y: -14,
          ease: "none",
          scrollTrigger: {
            trigger: sectionRef.current,
            start: "top bottom",
            end: "bottom top",
            scrub: true,
            invalidateOnRefresh: true,
          },
        });
      });
      mm.add("(max-width: 767px)", () => {
        gsap.to(asideRef.current, {
          y: -6,
          ease: "none",
          scrollTrigger: {
            trigger: sectionRef.current,
            start: "top bottom",
            end: "bottom top",
            scrub: true,
            invalidateOnRefresh: true,
          },
        });
      });
    }, sectionRef);

    return () => ctx.revert();
  }, []);

  const totalKitchens = stores.length;
  const showLoadingState = catalogStatus === "loading" && stores.length === 0;
  const showErrorState = catalogStatus === "error" && stores.length === 0;
  const showEmptyState = catalogStatus === "ready" && stores.length === 0;

  return (
    <section
      ref={sectionRef}
      className={`v6-kitchen-section ${motionClassName}`.trim()}
      aria-label="Những gian bếp đối tác sau bữa ăn"
    >
      <div className="v6-kitchen-split-container">
        {/* ===================================================================
            LEFT COLUMN (~35%): Editorial Introduction
            =================================================================== */}
        <aside ref={asideRef} className="v6-kitchen-editorial-aside">
          <div className="v6-kitchen-sticky-intro">
            <span className="v6-kitchen-eyebrow">CHUYỆN GIAN BẾP SÀI GÒN</span>

            <h3 className="v6-kitchen-display-title vnvh-m04-reveal-heading">
              Những bếp nấu<br className="hidden lg:inline" /> giữ ấm hoàng hôn.
            </h3>

            <div className="v6-kitchen-champagne-sep" aria-hidden="true" />

            <p className="v6-kitchen-narrative-lead vnvh-m04-reveal-lead">
              Mỗi buổi chiều, các đầu bếp và thợ bánh tại TP.HCM cùng chung tay đưa những phần ăn tươi ngon còn lại trong ngày đến đúng người cần trước giờ đóng quầy.
            </p>

            <div className="v6-kitchen-roster-pill vnvh-m04-reveal-block">
              <span className="v6-kitchen-roster-dot" aria-hidden="true" />
              {showLoadingState ? (
                <span className="v6-kitchen-roster-label">Đang đồng bộ danh sách đối tác…</span>
              ) : showErrorState ? (
                <span className="v6-kitchen-roster-label">Chưa thể đồng bộ đối tác</span>
              ) : (
                <>
                  <span className="v6-kitchen-roster-count">{totalKitchens}</span>
                  <span className="v6-kitchen-roster-label">gian bếp đang mở công khai</span>
                </>
              )}
            </div>
          </div>
        </aside>

        {/* ===================================================================
            RIGHT COLUMN (~65%): Authoritative Partner Store Directory
            =================================================================== */}
        {showLoadingState ? (
          <div className="v6-kitchen-status-panel" role="status">
            <RefreshCw size={20} className="animate-spin text-[#E55A2B]" aria-hidden="true" />
            <h4 className="v6-kitchen-status-title">Đang tải danh sách gian bếp đối tác…</h4>
            <p className="v6-kitchen-status-desc">
              Hệ thống đang lấy danh sách cửa hàng đối tác đang hoạt động công khai từ máy chủ.
            </p>
          </div>
        ) : showErrorState ? (
          <div className="v6-kitchen-status-panel" role="alert">
            <h4 className="v6-kitchen-status-title">Chưa thể tải danh sách cửa hàng đối tác</h4>
            <p className="v6-kitchen-status-desc">
              Kết nối đến danh mục đối tác đang gián đoạn. Vui lòng thử lại sau ít phút.
            </p>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="v6-kitchen-retry-btn"
              >
                <RefreshCw size={14} aria-hidden="true" />
                <span>Thử lại</span>
              </button>
            )}
          </div>
        ) : showEmptyState ? (
          <div className="v6-kitchen-status-panel" role="status">
            <h4 className="v6-kitchen-status-title">
              Chưa có gian bếp đối tác nào đang mở công khai hôm nay.
            </h4>
            <p className="v6-kitchen-status-desc">
              Các cửa hàng đối tác sẽ xuất hiện tại đây ngay khi chuyển sang trạng thái công khai.
            </p>
          </div>
        ) : (
          <div className="v6-kitchen-editorial-directory" role="list">
            {stores.map((store, storeIdx) => {
              const categoryCopy = KITCHEN_CATEGORY_COPY[store.category];
              const storeListings = listings.filter(
                (item) => item.storeId.toLowerCase() === store.id.toLowerCase(),
              );
              const primaryBag = storeListings[0];
              const totalStock = storeListings.reduce((sum, item) => sum + item.stock, 0);
              const pickupWindowText = primaryBag
                ? formatVietnamTimeRange(
                    primaryBag.schedule?.pickupStartsAt,
                    primaryBag.schedule?.pickupEndsAt,
                  ) || primaryBag.pickup
                : "Chưa có túi hôm nay";

              const bagSummary = primaryBag
                ? storeListings.length === 1
                  ? `${primaryBag.title} · Còn ${totalStock} phần`
                  : `${primaryBag.title} (+${storeListings.length - 1} túi khác) · ${totalStock} phần`
                : "Hôm nay chưa có túi mở đặt";

              return (
                <article
                  key={store.id}
                  className="v6-kitchen-entry"
                  role="listitem"
                  data-partner-store-id={store.id}
                  style={{ "--vnvh-stagger-index": Math.min(storeIdx, 6) } as CSSProperties}
                >
                  {/* Entry Header: Address & Pickup Window */}
                  <div className="v6-kitchen-entry-meta">
                    <div className="v6-kitchen-index-district">
                      <span className="v6-kitchen-district">{store.address}</span>
                    </div>

                    <span className="v6-kitchen-pickup-badge">
                      <span className="v6-kitchen-clock-icon" aria-hidden="true">⏱</span>
                      {pickupWindowText}
                    </span>
                  </div>

                  {/* Partner Name & Culinary Category */}
                  <div className="v6-kitchen-name-group">
                    <h4 className="v6-kitchen-store-name">{store.name}</h4>
                    <span className="v6-kitchen-category">{categoryCopy.label}</span>
                  </div>

                  {/* Store Category Guidance */}
                  <p className="v6-kitchen-note">{categoryCopy.note}</p>

                  {/* Authoritative Current Menu State */}
                  <div className="v6-kitchen-signature-box">
                    <span className="v6-kitchen-signature-label">
                      {primaryBag ? "Phần ăn đang niêm yết" : "Trạng thái thực đơn"}
                    </span>
                    <p className="v6-kitchen-signature-text">{bagSummary}</p>
                  </div>

                  <Link
                    to="/explore"
                    search={{ store_id: store.id }}
                    onClick={() =>
                      trackAnalyticsEvent("store_select", {
                        store_id: store.id,
                        entry_point: "behind_the_dinner",
                      })
                    }
                    className="v6-kitchen-cta-link"
                    aria-label={`Xem túi của ${store.name}`}
                  >
                    <span>Xem túi của quán</span>
                    <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
