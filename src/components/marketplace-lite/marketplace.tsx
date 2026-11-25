import { loadMarketplaceListings } from "@/lib/marketplace/checkout";
import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  Clock3,
  Dices,
  Leaf,
  List,
  MapPin,
  Search,
  ShoppingBag,
  Sparkles,
  UtensilsCrossed,
  X,
} from "lucide-react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  categories,
  filterCatalog,
  formatPrice,
  type CatalogSort,
  type Category,
  type Listing,
} from "@/lib/marketplace/catalog";
import { mockMarketplace } from "@/lib/marketplace/mock-service";
import { trackEvent } from "@/lib/marketplace/events";
import { trackAnalyticsEvent } from "@/lib/analytics/posthog";
import { CinematicStage } from "./cinematic-stage";
import { DinnerEdition } from "./dinner-edition/dinner-edition";
import { transitionBridge } from "@/lib/marketplace/transition-bridge";

import "./marketplace.css";

if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger);
}

const categoryOptions = Object.keys(categories) as Category[];

const categoryLabels: Record<Category, string> = {
  dinner: "Bữa tối",
  bakery: "Bánh",
  vegetarian: "Món chay",
  cafe: "Cà phê",
};

interface TableDishProps {
  listing: Listing;
  index: number;
  isSpotlight: boolean;
  onHover: (id: string | null) => void;
}

/**
 * Ceramic Table Platter (Bàn Ăn Tương Tác V8)
 * Presents each rescued meal as a sculptural dish on a communal dining table.
 */
function TableDishPlatter({ listing, index, isSpotlight, onHover }: TableDishProps) {
  const savings = listing.originalPrice - listing.price;
  const discountPercent =
    listing.originalPrice > listing.price ? Math.round((savings / listing.originalPrice) * 100) : 0;

  const courseNumber = String(index + 1).padStart(2, "0");

  return (
    <Dialog>
      <article
        className={`table-dish-article group ${isSpotlight ? "is-spotlight" : ""}`}
        role="article"
        onMouseEnter={() => onHover(listing.id)}
        onMouseLeave={() => onHover(null)}
      >
        {/* Sculptural Ceramic Platter */}
        <div className="dish-platter-wrapper">
          <div className="dish-platter-ceramic">
            <img
              src={listing.image}
              width={1024}
              height={768}
              alt={listing.title}
              loading="lazy"
              className="dish-platter-img"
            />
            {/* Ambient concentric lighting vignette */}
            <div className="dish-platter-lighting" aria-hidden="true" />

            {/* Course Tag & Discount Pill */}
            <div className="dish-platter-tags">
              <span className="dish-course-pill">MÓN SỐ {courseNumber}</span>
              {discountPercent > 0 && (
                <span className="dish-savings-pill">Tiết kiệm {discountPercent}%</span>
              )}
            </div>

            {/* Spotlight Accent Ring */}
            <div className="dish-platter-spotlight-ring" aria-hidden="true" />
          </div>

          {/* Ceramic Dish Contact Shadow on Tablecloth */}
          <div className="dish-table-contact-shadow" aria-hidden="true" />
        </div>

        {/* Table Menu Card (Nhãn thực đơn bàn ăn) */}
        <div className="dish-menu-card">
          {/* Origin & Kitchen */}
          <div className="dish-origin-row">
            <span className="dish-store-name">{listing.store}</span>
            <span className="dish-dot-sep">·</span>
            <span className="dish-district">{listing.district}</span>
          </div>

          {/* Dish Title (Dialog Trigger) */}
          <h3 className="dish-title">
            <DialogTrigger className="dish-title-trigger">
              <span>{listing.title}</span>
              <ArrowUpRight size={15} className="dish-title-arrow" aria-hidden="true" />
            </DialogTrigger>
          </h3>

          {/* Culinary Note */}
          <p className="dish-description">{listing.description}</p>

          {/* Schedule & Quantity on Table */}
          <div className="dish-meta-row">
            <div className="dish-pickup-badge">
              <Clock3 size={13} aria-hidden="true" />
              <span>{listing.pickup}</span>
            </div>
            <div className={`dish-stock-badge ${listing.stock <= 2 ? "dish-stock--urgent" : ""}`}>
              {listing.stock <= 2 ? `Chỉ còn ${listing.stock} túi` : `Còn ${listing.stock} túi`}
            </div>
          </div>

          {/* Price & Direct Reservation Action */}
          <div className="dish-action-row">
            <div className="dish-pricing">
              <span className="dish-price-rescue">{formatPrice(listing.price)}</span>
              {listing.originalPrice > listing.price && (
                <del className="dish-price-original">
                  <span className="sr-only">Giá gốc </span>
                  {formatPrice(listing.originalPrice)}
                </del>
              )}
            </div>

            <a
              href={`/bags/${listing.id}`}
              className="dish-reserve-cta"
              aria-label={`Đặt món ${listing.title}`}
            >
              <span>Xem & Đặt</span>
              <ArrowRight size={14} aria-hidden="true" />
            </a>
          </div>
        </div>
      </article>

      {/* Quick Preview Dialog */}
      <DialogContent className="marketplace-detail" showCloseButton={false}>
        <div className="marketplace-detail-hero-wrap">
          <img
            src={listing.image}
            width={1024}
            height={768}
            alt={listing.title}
            className="marketplace-detail-img"
          />
          <div className="marketplace-detail-vignette" />
        </div>

        <DialogClose className="marketplace-detail-close" aria-label="Đóng chi tiết">
          <X size={18} aria-hidden="true" />
        </DialogClose>

        <div className="marketplace-detail-copy">
          <div className="dish-origin-row">
            <span className="dish-store-name">{listing.store}</span>
            <span className="dish-dot-sep">·</span>
            <span className="dish-district">{listing.district}</span>
          </div>

          <DialogTitle className="marketplace-detail-title">{listing.title}</DialogTitle>
          <DialogDescription className="marketplace-detail-desc">
            {listing.description}
          </DialogDescription>

          <dl className="marketplace-detail-grid">
            <div className="marketplace-detail-spec">
              <dt>Khung giờ nhận</dt>
              <dd>{listing.pickup}</dd>
            </div>
            <div className="marketplace-detail-spec">
              <dt>Khu vực quán</dt>
              <dd>{listing.district}</dd>
            </div>
            <div className="marketplace-detail-spec">
              <dt>Giá cứu bữa</dt>
              <dd className="text-[#173F35] font-bold">{formatPrice(listing.price)}</dd>
            </div>
            <div className="marketplace-detail-spec">
              <dt>Số lượng còn</dt>
              <dd>{listing.stock} phần</dd>
            </div>
          </dl>

          <p className="marketplace-demo-note">
            Túi cứu bữa minh họa · Thanh toán trực tiếp tại quán khi nhận món.
          </p>

          <div className="marketplace-detail-nav-actions">
            <a href={`/bags/${listing.id}`} className="marketplace-reserve-action-link">
              Xem trang chi tiết & Đặt túi →
            </a>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Editorial Index Row (Chế độ Mục Lục)
 * Streamlined horizontal layout for high-density culinary scanning.
 */
function TableIndexRow({ listing, index }: { listing: Listing; index: number }) {
  const savings = listing.originalPrice - listing.price;
  const discountPercent =
    listing.originalPrice > listing.price ? Math.round((savings / listing.originalPrice) * 100) : 0;
  const courseNumber = String(index + 1).padStart(2, "0");

  return (
    <Dialog>
      <article className="table-index-row group" role="article">
        <span className="index-course-num">{courseNumber}</span>

        {/* Thumbnail ceramic avatar */}
        <div className="index-thumb-wrap">
          <img src={listing.image} alt={listing.title} className="index-thumb-img" />
        </div>

        {/* Main Info */}
        <div className="index-info-col">
          <h3 className="index-dish-title">
            <DialogTrigger className="dish-title-trigger">
              <span>{listing.title}</span>
              <ArrowUpRight size={14} className="dish-title-arrow" aria-hidden="true" />
            </DialogTrigger>
          </h3>
          <span className="index-store-sub">
            {listing.store} · {listing.district}
          </span>
        </div>

        {/* Pickup & Stock */}
        <div className="index-meta-col">
          <span className="index-pickup-time">
            <Clock3 size={12} aria-hidden="true" /> {listing.pickup}
          </span>
          <span className="index-stock-text">Còn {listing.stock} phần</span>
        </div>

        {/* Pricing */}
        <div className="index-price-col">
          <span className="index-price-current">{formatPrice(listing.price)}</span>
          {discountPercent > 0 && <span className="index-discount-tag">-{discountPercent}%</span>}
        </div>

        {/* Direct Action */}
        <div className="index-action-col">
          <a
            href={`/bags/${listing.id}`}
            className="index-reserve-btn"
            aria-label={`Đặt món ${listing.title}`}
          >
            <span>Đặt túi</span>
            <ArrowRight size={13} aria-hidden="true" />
          </a>
        </div>
      </article>

      {/* Quick Preview Dialog */}
      <DialogContent className="marketplace-detail" showCloseButton={false}>
        <div className="marketplace-detail-hero-wrap">
          <img
            src={listing.image}
            width={1024}
            height={768}
            alt={listing.title}
            className="marketplace-detail-img"
          />
        </div>

        <DialogClose className="marketplace-detail-close" aria-label="Đóng chi tiết">
          <X size={18} aria-hidden="true" />
        </DialogClose>

        <div className="marketplace-detail-copy">
          <div className="dish-origin-row">
            <span className="dish-store-name">{listing.store}</span>
            <span className="dish-dot-sep">·</span>
            <span className="dish-district">{listing.district}</span>
          </div>

          <DialogTitle className="marketplace-detail-title">{listing.title}</DialogTitle>
          <DialogDescription className="marketplace-detail-desc">
            {listing.description}
          </DialogDescription>

          <dl className="marketplace-detail-grid">
            <div className="marketplace-detail-spec">
              <dt>Khung giờ nhận</dt>
              <dd>{listing.pickup}</dd>
            </div>
            <div className="marketplace-detail-spec">
              <dt>Khu vực quán</dt>
              <dd>{listing.district}</dd>
            </div>
            <div className="marketplace-detail-spec">
              <dt>Giá cứu bữa</dt>
              <dd className="text-[#173F35] font-bold">{formatPrice(listing.price)}</dd>
            </div>
            <div className="marketplace-detail-spec">
              <dt>Số lượng còn</dt>
              <dd>{listing.stock} phần</dd>
            </div>
          </dl>

          <div className="marketplace-detail-nav-actions">
            <a href={`/bags/${listing.id}`} className="marketplace-reserve-action-link">
              Xem trang chi tiết & Đặt túi →
            </a>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export interface MarketplaceProps {
  initialView?: "full" | "catalog";
  embeddedDinnerEdition?: boolean;
}

export function Marketplace({
  initialView = "full",
  embeddedDinnerEdition = false,
}: MarketplaceProps) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<Category | "all">("all");
  const [sort, setSort] = useState<CatalogSort>("featured");
  const [viewMode, setViewMode] = useState<"table" | "index">("table");
  const [spotlightDishId, setSpotlightDishId] = useState<string | null>(null);
  const [roulettePick, setRoulettePick] = useState<Listing | null>(null);

  const [liveCatalog, setLiveCatalog] = useState<Listing[]>([]);
  const [catalogStatus, setCatalogStatus] = useState<"loading" | "ready" | "error">("loading");
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setCatalogStatus("loading");
    void loadMarketplaceListings(controller.signal).then(items => {
      if (!controller.signal.aborted) { setLiveCatalog(items); setCatalogStatus("ready"); }
    }).catch(() => {
      if (!controller.signal.aborted) setCatalogStatus("error");
    });
    return () => controller.abort();
  }, [catalogAttempt]);
  const listings = filterCatalog(query, category, sort, liveCatalog);

  const tableStageRef = useRef<HTMLElement>(null);
  const tableSurfaceRef = useRef<HTMLDivElement>(null);

  function resetFilters() {
    setQuery("");
    setCategory("all");
    setSort("featured");
    setSpotlightDishId(null);
    setRoulettePick(null);
  }

  function handleCategoryChange(newCat: Category | "all") {
    if (newCat !== category) {
      setCategory(newCat);
      trackAnalyticsEvent("filter_applied", {
        filter_type: "category",
        filter_value: newCat,
      });
    }
  }

  function handleSortChange(newSort: CatalogSort) {
    if (newSort !== sort) {
      setSort(newSort);
      trackAnalyticsEvent("filter_applied", {
        filter_type: "sort",
        filter_value: newSort,
      });
    }
  }

  // Interactive "Hôm nay ăn gì?" - Random Dish Roulette
  function handleRoulette() {
    if (!listings.length) return;
    const randomIndex = Math.floor(Math.random() * listings.length);
    const chosen = listings[randomIndex];
    if (!chosen) return;

    setSpotlightDishId(chosen.id);
    setRoulettePick(chosen);

    // Scroll to the selected dish smoothly
    const dishEl = document.querySelector(`[data-dish-id="${chosen.id}"]`);
    if (dishEl) {
      dishEl.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    trackEvent("click_explore", {
      dishId: chosen.id,
      dishTitle: chosen.title,
    });
  }

  const showStorytelling = initialView === "full";
  const [inCatalog, setInCatalog] = useState(!showStorytelling);

  // Campaign attribution tracking
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const utmCampaign = params.get("utm_campaign");
    const utmSource = params.get("utm_source");
    const refCode = params.get("ref");

    if (utmCampaign || utmSource || refCode) {
      trackEvent("campaign_touch", {
        utmCampaign,
        utmSource,
        refCode,
        url: window.location.href,
      });
      if (utmCampaign) {
        mockMarketplace.recordCampaignScan(utmCampaign);
      }
    }
  }, []);

  // Intersection observer for sticky header styling
  useEffect(() => {
    if (!showStorytelling) {
      setInCatalog(true);
      return;
    }

    if (typeof window === "undefined" || !("IntersectionObserver" in window)) {
      return;
    }

    const catalogEl = document.getElementById("danh-muc");
    if (!catalogEl) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          setInCatalog(entry.isIntersecting);
        }
      },
      { threshold: 0.05, rootMargin: "-70px 0px 0px 0px" },
    );

    observer.observe(catalogEl);
    return () => observer.disconnect();
  }, [showStorytelling]);

  // GSAP animation for tabletop dish entrance
  useEffect(() => {
    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion || !tableStageRef.current || !tableSurfaceRef.current) return;

    const ctx = gsap.context(() => {
      const dishes = tableSurfaceRef.current?.querySelectorAll(".table-dish-article");
      if (dishes && dishes.length > 0) {
        if (showStorytelling) {
          gsap.fromTo(
            dishes,
            { opacity: 0, y: 32, scale: 0.96 },
            {
              opacity: 1,
              y: 0,
              scale: 1,
              duration: 0.6,
              stagger: 0.08,
              ease: "power2.out",
              scrollTrigger: {
                trigger: tableStageRef.current,
                start: "top 85%",
                toggleActions: "play none none none",
              },
            },
          );
        } else {
          gsap.fromTo(
            dishes,
            { opacity: 0, y: 20, scale: 0.98 },
            {
              opacity: 1,
              y: 0,
              scale: 1,
              duration: 0.45,
              stagger: 0.06,
              ease: "power2.out",
            },
          );
        }
      }
    }, tableStageRef);

    return () => ctx.revert();
  }, [category, query, sort, showStorytelling, viewMode]);

  return (
    <div className="marketplace-page" data-type="product" id="dau-trang">
      <a
        className="marketplace-skip"
        href={embeddedDinnerEdition ? "#dinner-edition" : "#danh-muc"}
      >
        {embeddedDinnerEdition
          ? "Đến The Dinner Edition hôm nay"
          : "Đến bàn ăn ẩm thực hôm nay"}
      </a>

      {/* Global Navigation Header */}
      <header
        className={`marketplace-header ${
          !inCatalog ? "marketplace-header--cinematic" : "marketplace-header--catalog"
        }`}
      >
        <div className="marketplace-wrap marketplace-nav">
          <Link
            to="/"
            search={() => ({})}
            hash=""
            onClick={() => {
              transitionBridge.cleanup();
              window.scrollTo({ top: 0, behavior: "instant" });
            }}
            className="marketplace-brand"
            aria-label="Vừa Ngon Vừa Hời Trang chủ"
          >
            <span className="marketplace-mark">
              <Leaf size={18} aria-hidden="true" />
            </span>
            <span className="marketplace-brand-text">Vừa Ngon Vừa Hời</span>
          </Link>

          <div className="marketplace-nav-actions">
            <span className="marketplace-location">
              <MapPin size={14} aria-hidden="true" />
              <span>TP. Hồ Chí Minh</span>
            </span>
            <Link
              to="/explore"
              search={() => ({})}
              hash=""
              className="marketplace-shortcut-btn"
              aria-label="Khám phá các túi cứu bữa trên sàn"
            >
              <UtensilsCrossed size={14} aria-hidden="true" />
              <span>The Dinner Edition</span>
            </Link>
          </div>
        </div>
      </header>

      <main>
        {showStorytelling && <CinematicStage />}

        {embeddedDinnerEdition ? (
          /* ===================================================================
             THE DINNER EDITION V10 (EMBEDDED DIRECTLY ON HOMEPAGE)
             =================================================================== */
          <DinnerEdition embedded originRoute="/" listings={liveCatalog} catalogStatus={catalogStatus} onRetry={() => setCatalogAttempt(n => n + 1)} />
        ) : (
          /* ===================================================================
             THE DINNER TABLE × FOOD UNIVERSE V8 (Bàn Ăn Chưa Khép Lại)
             =================================================================== */
          <section
            ref={tableStageRef}
            className="marketplace-catalog dinner-table-stage"
            id="danh-muc"
            tabIndex={-1}
            aria-labelledby="catalog-heading"
          >
            {/* Spatial Atmospheric Watermark in Depth Layer */}
            <div className="table-spatial-watermark" aria-hidden="true">
              BÀN ĂN CHƯA KHÉP LẠI
            </div>

            <div className="marketplace-wrap dinner-table-container">
              {/* Table Atmosphere Curatorial Header */}
              <div className="dinner-table-header">
                <div className="dinner-table-header-intro">
                  <div className="dinner-table-eyebrow">
                    <span className="table-eyebrow-pulsar" aria-hidden="true" />
                    <span>THE DINNER TABLE × FOOD UNIVERSE · SÀI GÒN 2026</span>
                  </div>
                  <h2 id="catalog-heading" className="dinner-table-headline">
                    Bàn ăn chưa khép lại.
                  </h2>
                  <p className="dinner-table-lead">
                    Mỗi đĩa ăn trên chiếc bàn này là một phần ăn tươi ngon từ các bếp đối tác, sẵn
                    sàng để bạn ghé lấy trước giờ đóng quầy tối nay.
                  </p>
                </div>

                {/* Table Live Status & Roulette Trigger */}
                <div className="dinner-table-meta-group">
                  <div className="table-live-indicator">
                    <span className="table-live-count" role="status">
                      {listings.length} túi đồ ăn
                    </span>
                    <span className="table-live-refresh">Đang mở phục vụ</span>
                  </div>

                  {/* "Hôm Nay Ăn Gì?" Interactive Selector */}
                  {listings.length > 0 && (
                    <button
                      type="button"
                      onClick={handleRoulette}
                      className="table-roulette-pill-btn"
                      aria-label="Chọn ngẫu nhiên một món ngon trên bàn ăn"
                    >
                      <Dices size={15} aria-hidden="true" className="roulette-icon-spin" />
                      <span>Hôm nay ăn gì?</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Roulette Recommendation Banner */}
              {roulettePick && (
                <aside
                  className="table-roulette-banner"
                  aria-label="Gợi ý món ăn ngẫu nhiên"
                  aria-live="polite"
                >
                  <div className="table-roulette-banner-inner">
                    <Sparkles size={18} className="text-[#F26A3D] shrink-0" aria-hidden="true" />
                    <div className="table-roulette-banner-text">
                      <strong>Gợi ý cho bạn:</strong> {roulettePick.title} tại {roulettePick.store} (
                      {roulettePick.district}) · Chỉ {formatPrice(roulettePick.price)}
                    </div>
                    <Link to="/bags/$id" params={{ id: roulettePick.id }} search={{ from: "/explore" }} className="table-roulette-banner-link">
                      Xem ngay →
                    </Link>
                    <button
                      type="button"
                      onClick={() => setRoulettePick(null)}
                      className="table-roulette-banner-close"
                      aria-label="Đóng gợi ý"
                    >
                      <X size={14} />
                    </button>
                  </div>
                </aside>
              )}

              {/* Table Control Horizon (Categories, Search, Sort & View Mode) */}
              <div className="table-control-horizon">
                {/* Category Filter Horizon */}
                <div className="table-category-group" role="group" aria-label="Lọc theo loại món">
                  <button
                    type="button"
                    className={`table-filter-chip ${category === "all" ? "is-active" : ""}`}
                    aria-pressed={category === "all"}
                    onClick={() => handleCategoryChange("all")}
                  >
                    Tất cả
                  </button>
                  {categoryOptions.map((option) => (
                    <button
                      key={option}
                      type="button"
                      className={`table-filter-chip ${category === option ? "is-active" : ""}`}
                      aria-pressed={category === option}
                      onClick={() => handleCategoryChange(option)}
                    >
                      {categoryLabels[option]}
                    </button>
                  ))}
                </div>

                {/* Utility Tools: Search, Sort & Dual-View Switch */}
                <div className="table-utilities-group">
                  {/* Search Box */}
                  <div className="marketplace-search table-search-box">
                    <label htmlFor="marketplace-search">Tìm món hoặc tên quán</label>
                    <Search size={15} aria-hidden="true" className="table-search-icon" />
                    <input
                      id="marketplace-search"
                      type="search"
                      aria-label="Tìm món hoặc tên quán"
                      value={query}
                      maxLength={120}
                      placeholder="Tìm món, quán hoặc khu vực..."
                      onChange={(event) => setQuery(event.target.value)}
                    />
                    {query && (
                      <button
                        type="button"
                        onClick={() => setQuery("")}
                        className="table-search-clear"
                        aria-label="Xóa tìm kiếm"
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>

                  {/* Sort Selector */}
                  <div className="marketplace-sort table-sort-box">
                    <label htmlFor="marketplace-sort">Sắp xếp</label>
                    <select
                      id="marketplace-sort"
                      aria-label="Sắp xếp"
                      value={sort}
                      onChange={(event) => handleSortChange(event.target.value as CatalogSort)}
                    >
                      <option value="featured">Nổi bật</option>
                      <option value="price-asc">Giá thấp trước</option>
                      <option value="price-desc">Giá cao trước</option>
                    </select>
                    <ChevronDown size={14} aria-hidden="true" />
                  </div>

                  {/* View Mode Switcher */}
                  <div
                    className="table-view-toggle"
                    role="radiogroup"
                    aria-label="Chế độ hiển thị bàn ăn"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={viewMode === "table"}
                      className={`table-view-btn ${viewMode === "table" ? "is-active" : ""}`}
                      onClick={() => setViewMode("table")}
                      aria-label="Chế độ Bàn ăn tương tác"
                      title="Bàn ăn tương tác"
                    >
                      <UtensilsCrossed size={15} />
                      <span className="hidden sm:inline">Bàn ăn</span>
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={viewMode === "index"}
                      className={`table-view-btn ${viewMode === "index" ? "is-active" : ""}`}
                      onClick={() => setViewMode("index")}
                      aria-label="Chế độ Mục lục chi tiết"
                      title="Mục lục chi tiết"
                    >
                      <List size={15} />
                      <span className="hidden sm:inline">Mục lục</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* ===============================================================
                 THE DINNER TABLE CANVAS SURFACE
                 =============================================================== */}
              {catalogStatus === "loading" ? <p role="status">Đang tải các túi khả dụng…</p> :
                catalogStatus === "error" ? <p role="alert">Không tải được danh mục. <button type="button" className="underline" onClick={() => setCatalogAttempt(n => n + 1)}>Thử lại</button></p> :
                listings.length ? (
                <div ref={tableSurfaceRef} className="table-canvas-surface">
                  {viewMode === "table" ? (
                    /* Spatial Banquet Tabletop Layout */
                    <div className="table-banquet-spread">
                      {listings.map((listing, index) => (
                        <TableDishPlatter
                          key={listing.id}
                          listing={listing}
                          index={index}
                          isSpotlight={spotlightDishId === listing.id}
                          onHover={setSpotlightDishId}
                        />
                      ))}
                    </div>
                  ) : (
                    /* Editorial Table Index View */
                    <div className="table-index-spread">
                      {listings.map((listing, index) => (
                        <TableIndexRow key={listing.id} listing={listing} index={index} />
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                /* Empty Dinner Table State */
                <div className="table-empty-spread">
                  <div className="table-empty-icon">
                    <UtensilsCrossed size={32} aria-hidden="true" />
                  </div>
                  <h3 className="table-empty-title">{liveCatalog.length ? "Bàn ăn hiện chưa có món phù hợp bộ lọc" : "Chưa có túi đã công bố lịch để hiển thị"}</h3>
                  <p className="table-empty-lead">
                    Thử tìm kiếm với từ khóa khác hoặc xóa bộ lọc để xem toàn bộ các phần ăn có sẵn
                    trên bàn tiệc tối nay.
                  </p>
                  {liveCatalog.length > 0 && <button type="button" onClick={resetFilters} className="table-empty-reset-btn">
                    Xóa bộ lọc
                  </button> }
                </div>
              )}
            </div>
          </section>
        )}
      </main>

      {/* Culinary Table Footer */}
      <footer className="marketplace-wrap marketplace-footer">
        <div className="marketplace-footer-inner">
          <span className="marketplace-footer-brand">
            <Leaf size={16} aria-hidden="true" /> Vừa Ngon Vừa Hời ·{" "}
            {embeddedDinnerEdition ? "The Dinner Edition" : "Bàn ăn chưa khép lại"}
          </span>
          <span className="marketplace-footer-note">
            Bản quyền © 2026 Vừa Ngon Vừa Hời · Ẩm thực cứu bữa bền vững TP.HCM
          </span>
          <Link to="/my-reservations" className="marketplace-footer-top-link">Vé của tôi</Link>
          <a href="#dau-trang" className="marketplace-footer-top-link">
            Về đầu trang ↑
          </a>
        </div>
      </footer>
    </div>
  );
}
