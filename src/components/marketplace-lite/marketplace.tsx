import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowUpRight,
  ChevronDown,
  Clock3,
  Leaf,
  MapPin,
  Search,
  ShoppingBag,
  X,
} from "lucide-react";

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
import { CinematicStage } from "./cinematic-stage";

import "./marketplace.css";

const categoryOptions = Object.keys(categories) as Category[];

function ListingCard({ listing }: { listing: Listing }) {
  const discountPercent =
    listing.originalPrice > listing.price
      ? Math.round(((listing.originalPrice - listing.price) / listing.originalPrice) * 100)
      : 0;

  return (
    <Dialog>
      <article className="marketplace-card">
        <div className="marketplace-card-photo">
          <img src={listing.image} width={1024} height={768} alt="" loading="lazy" />
          <span className="marketplace-card-category">{categories[listing.category]}</span>
          {discountPercent > 0 && (
            <span className="marketplace-card-discount">-{discountPercent}%</span>
          )}
        </div>
        <div className="marketplace-card-copy">
          <p className="marketplace-card-store">{listing.store}</p>
          <h3>
            <DialogTrigger className="marketplace-card-trigger">
              {listing.title}
              <ArrowUpRight size={17} aria-hidden="true" />
            </DialogTrigger>
          </h3>
          <p className="marketplace-card-pickup">
            <Clock3 size={15} aria-hidden="true" />
            {listing.pickup} · {listing.district}
          </p>
          <div className="marketplace-card-bottom">
            <div className="marketplace-prices">
              <strong>{formatPrice(listing.price)}</strong>
              <del>
                <span className="sr-only">Giá gốc </span>
                {formatPrice(listing.originalPrice)}
              </del>
            </div>
            <span
              className={`marketplace-stock ${listing.stock <= 2 ? "marketplace-stock-urgent" : ""}`}
            >
              {listing.stock <= 2 ? `Chỉ còn ${listing.stock} túi` : `Còn ${listing.stock} túi`}
            </span>
          </div>
        </div>
      </article>
      <DialogContent className="marketplace-detail" showCloseButton={false}>
        <img src={listing.image} width={1024} height={768} alt="" />
        <DialogClose className="marketplace-detail-close" aria-label="Đóng chi tiết">
          <X size={20} aria-hidden="true" />
        </DialogClose>
        <div className="marketplace-detail-copy">
          <p>{listing.store}</p>
          <DialogTitle>{listing.title}</DialogTitle>
          <DialogDescription>{listing.description}</DialogDescription>
          <dl>
            <div>
              <dt>Giờ nhận</dt>
              <dd>{listing.pickup}</dd>
            </div>
            <div>
              <dt>Khu vực</dt>
              <dd>{listing.district}</dd>
            </div>
            <div>
              <dt>Giá túi</dt>
              <dd>{formatPrice(listing.price)}</dd>
            </div>
            <div>
              <dt>Số túi</dt>
              <dd>{listing.stock}</dd>
            </div>
          </dl>
          <p className="marketplace-demo-note">Túi minh họa, chưa mở đặt chỗ.</p>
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
}

export function Marketplace({ initialView = "full" }: MarketplaceProps) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<Category | "all">("all");
  const [sort, setSort] = useState<CatalogSort>("featured");
  const listings = filterCatalog(query, category, sort);

  function resetFilters() {
    setQuery("");
    setCategory("all");
    setSort("featured");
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

  return (
    <div className="marketplace-page" data-type="product" id="dau-trang">
      <a className="marketplace-skip" href="#danh-muc">
        Đến danh mục túi đồ ăn
      </a>

      {/* Global Navigation Header */}
      <header
        className={`marketplace-header ${!inCatalog ? "marketplace-header--cinematic" : "marketplace-header--catalog"}`}
      >
        <div className="marketplace-wrap marketplace-nav">
          <a className="marketplace-brand" href="#dau-trang" aria-label="Cứu Bữa Tối Trang chủ">
            <span className="marketplace-mark">
              <Leaf size={18} aria-hidden="true" />
            </span>
            <span className="marketplace-brand-text">Cứu Bữa Tối</span>
          </a>

          <div className="marketplace-nav-actions">
            <span className="marketplace-location">
              <MapPin size={14} aria-hidden="true" />
              <span>TP. Hồ Chí Minh</span>
            </span>
            <a className="marketplace-shortcut-btn" href="#danh-muc">
              <ShoppingBag size={14} aria-hidden="true" />
              <span>Khám phá túi ngon</span>
            </a>
          </div>
        </div>
      </header>

      <main>
        {showStorytelling && <CinematicStage />}

        {/* ===================================================================
           CATALOG SECTION (A01 Marketplace)
           =================================================================== */}
        <section
          className="marketplace-catalog"
          id="danh-muc"
          tabIndex={-1}
          aria-labelledby="catalog-heading"
        >
          <div className="marketplace-wrap">
            <div className="marketplace-catalog-heading">
              <div>
                <h2 id="catalog-heading">Danh mục túi ngon</h2>
                <p>Dữ liệu minh họa, chưa mở đặt chỗ.</p>
              </div>
              <div className="marketplace-search">
                <label htmlFor="marketplace-search">Tìm món hoặc tên quán</label>
                <Search size={18} aria-hidden="true" />
                <input
                  id="marketplace-search"
                  type="search"
                  value={query}
                  maxLength={120}
                  placeholder="Món, quán hoặc khu vực"
                  onChange={(event) => setQuery(event.target.value)}
                />
              </div>
            </div>

            <div className="marketplace-filters">
              <div className="marketplace-categories" role="group" aria-label="Lọc theo loại món">
                <button
                  type="button"
                  aria-pressed={category === "all"}
                  onClick={() => setCategory("all")}
                >
                  Tất cả
                </button>
                {categoryOptions.map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={category === option}
                    onClick={() => setCategory(option)}
                  >
                    {categories[option]}
                  </button>
                ))}
              </div>
              <div className="marketplace-sort">
                <label htmlFor="marketplace-sort">Sắp xếp</label>
                <select
                  id="marketplace-sort"
                  value={sort}
                  onChange={(event) => setSort(event.target.value as CatalogSort)}
                >
                  <option value="featured">Nổi bật</option>
                  <option value="price-asc">Giá thấp trước</option>
                  <option value="price-desc">Giá cao trước</option>
                </select>
                <ChevronDown size={16} aria-hidden="true" />
              </div>
            </div>

            <p className="marketplace-result-count" role="status">
              {listings.length} túi đồ ăn
            </p>
            {listings.length ? (
              <ul className="marketplace-grid">
                {listings.map((listing) => (
                  <li key={listing.id}>
                    <ListingCard listing={listing} />
                  </li>
                ))}
              </ul>
            ) : (
              <div className="marketplace-empty">
                <Search size={24} aria-hidden="true" />
                <h3>Không tìm thấy túi phù hợp</h3>
                <p>Thử từ khóa khác hoặc bỏ bộ lọc.</p>
                <button type="button" onClick={resetFilters}>
                  Xóa bộ lọc
                </button>
              </div>
            )}
          </div>
        </section>
      </main>

      <footer className="marketplace-wrap marketplace-footer">
        <span>
          <Leaf size={18} aria-hidden="true" /> Cứu Bữa Tối · Thêm ngon, bớt lãng phí
        </span>
        <a href="#dau-trang">Về đầu trang ↑</a>
      </footer>
    </div>
  );
}
