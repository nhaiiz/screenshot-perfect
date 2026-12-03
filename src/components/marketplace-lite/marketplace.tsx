import {
  evaluateListingStatus,
  findNextConfirmedOpening,
  formatVietnamDate,
  formatVietnamTime,
  formatVietnamTimeRange,
  isListingVisibleInShoppingDiscovery,
  loadPublicCatalogSnapshot,
  type PublicPartnerStore,
} from "@/lib/marketplace/checkout";
import { useLiveClock } from "@/lib/marketplace/use-live-clock";
import { useCatalogRevalidation } from "@/lib/marketplace/use-catalog-revalidation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import {
  ArrowRight,
  ChevronDown,
  Clock3,
  Dices,
  Leaf,
  List,
  MapPin,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Ticket,
  UtensilsCrossed,
  X,
} from "lucide-react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { BrandLogo } from "./brand-logo";

import bakeryImage from "@/assets/bakery.jpg";
import cafeImage from "@/assets/cafe.jpg";
import dinnerImage from "@/assets/dinner.jpg";
import heroImage from "@/assets/marketplace-hero.webp";
import vegetarianImage from "@/assets/vegetarian.jpg";

import { getCategoryFallbackImage, markImageUrlFailed } from "@/lib/marketplace/bag-image-resolver";
import {
  categories,
  filterCatalog,
  formatPrice,
  type CatalogSort,
  type Category,
  type Listing,
} from "@/lib/marketplace/catalog";
import {
  getCachedPublicListings,
  getCachedPublicStores,
  isNetworkConstrainedForPrefetch,
  loadPublicCatalogCached,
  prefetchPublicBagDetail,
  preloadAndDecodeImage,
  seedPublicBagPreview,
} from "@/lib/marketplace/public-catalog-cache";
import { trackEvent } from "@/lib/marketplace/events";
import { trackAnalyticsEvent } from "@/lib/analytics/posthog";
import { CinematicStage } from "./cinematic-stage";
import { DinnerEdition } from "./dinner-edition/dinner-edition";
import { EditorialMobileHero } from "./editorial-mobile-hero";
import { ExploreFilterSheet, type FilterSheetOption } from "./explore-filter-sheet";
import { transitionBridge } from "@/lib/marketplace/transition-bridge";

import "./marketplace.css";
import "./m04-mobile-landing.css";
import "./m04-scroll-motion.css";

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

const categoryChipImages: Record<Category | "all", string> = {
  all: heroImage,
  dinner: dinnerImage,
  bakery: bakeryImage,
  vegetarian: vegetarianImage,
  cafe: cafeImage,
};

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

type OptionalRouter = ReturnType<typeof useRouter> | undefined;

function triggerBagIntentPrefetch(
  router: OptionalRouter,
  listing: Listing,
  originRoute: string = "/explore",
  activeStoreId?: string
) {
  seedPublicBagPreview(listing);
  preloadAndDecodeImage(listing.image);
  prefetchPublicBagDetail(listing.id, listing.storeId);
  if (router && typeof router.preloadRoute === "function") {
    void router
      .preloadRoute({
        to: "/bags/$id",
        params: { id: listing.id },
        search: {
          from: originRoute,
          ...(activeStoreId ? { store_id: activeStoreId } : {}),
        },
      })
      .catch(() => {});
  }
}

interface TableDishProps {
  listing: Listing;
  index: number;
  isSpotlight: boolean;
  onHover: (id: string | null) => void;
  nowMs: number;
  router: OptionalRouter;
  activeStoreId?: string | undefined;
}

/**
 * Editorial Product Card (Single Navigation Region)
 * Entire card navigates cleanly to /bags/$id with immediate bidirectional shared-element support.
 */
function TableDishPlatter({
  listing,
  index,
  isSpotlight,
  onHover,
  nowMs,
  router,
  activeStoreId,
}: TableDishProps) {
  const navigate = useNavigate();
  const articleRef = useRef<HTMLElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const hasViewportPrefetchedRef = useRef(false);
  const savings = Math.max(0, listing.originalPrice - listing.price);
  const statusInfo = evaluateListingStatus(listing, nowMs);
  const cleanPickup =
    formatVietnamTimeRange(
      listing.schedule?.pickupStartsAt,
      listing.schedule?.pickupEndsAt
    ) || listing.pickup;
  const cleanDate = formatVietnamDate(listing.schedule?.serviceDate);

  useIsomorphicLayoutEffect(() => {
    if (imgRef.current && transitionBridge.isReverseActive(listing.id)) {
      transitionBridge.registerReverseDestination(listing.id, imgRef.current);
    }
  }, [listing.id]);

  // Bounded viewport-based prefetch for the first 3 mobile cards entering view
  useEffect(() => {
    if (
      index >= 3 ||
      typeof window === "undefined" ||
      typeof IntersectionObserver === "undefined" ||
      !articleRef.current ||
      isNetworkConstrainedForPrefetch()
    ) {
      return;
    }
    const isTouchPrimary = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    if (!isTouchPrimary) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting) && !hasViewportPrefetchedRef.current) {
          hasViewportPrefetchedRef.current = true;
          triggerBagIntentPrefetch(router, listing, "/explore", activeStoreId);
          observer.disconnect();
        }
      },
      { rootMargin: "120px 0px" }
    );
    observer.observe(articleRef.current);
    return () => observer.disconnect();
  }, [index, listing, router, activeStoreId]);

  const handleIntent = () => {
    triggerBagIntentPrefetch(router, listing, "/explore", activeStoreId);
  };

  const handleNavigate = (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    trackAnalyticsEvent("bag_card_click", {
      bag_id: listing.id,
      store_id: listing.storeId,
      category: listing.category,
      entry_point: "explore_grid",
    });
    const seedBag = seedPublicBagPreview(listing);
    if (imgRef.current) {
      e.preventDefault();
      const currentOrigin =
        typeof window !== "undefined" ? window.location.pathname || "/explore" : "/explore";
      const bridgeOrigin = activeStoreId
        ? `${currentOrigin}?store_id=${encodeURIComponent(activeStoreId)}`
        : currentOrigin;
      const currentScrollY = typeof window !== "undefined" ? window.scrollY : 0;

      transitionBridge.start(
        listing.id,
        listing.image,
        imgRef.current,
        () => {
          void navigate({
            to: "/bags/$id",
            params: { id: listing.id },
            search: {
              from: currentOrigin,
              ...(activeStoreId ? { store_id: activeStoreId } : {}),
            },
          });
        },
        { originRoute: bridgeOrigin, originScrollY: currentScrollY, seedBag }
      );
    }
  };

  return (
    <article
      ref={articleRef}
      data-dish-id={listing.id}
      className={`table-dish-article group ${isSpotlight ? "is-spotlight" : ""} ${
        !statusInfo.isReservable ? "is-unavailable-card" : ""
      }`}
      onMouseEnter={() => {
        onHover(listing.id);
        handleIntent();
      }}
      onMouseLeave={() => onHover(null)}
    >
      <Link
        to="/bags/$id"
        params={{ id: listing.id }}
        search={{
          from: "/explore",
          ...(activeStoreId ? { store_id: activeStoreId } : {}),
        }}
        onPointerEnter={handleIntent}
        onFocus={handleIntent}
        onTouchStart={handleIntent}
        onClick={handleNavigate}
        className="table-dish-card-link"
        aria-label={`${listing.title} tại ${listing.store}, giá ${formatPrice(listing.price)}, ${statusInfo.label}`}
      >
        {/* Sculptural Ceramic Platter */}
        <div className="dish-platter-wrapper">
          <div className="dish-platter-ceramic">
            <img
              ref={imgRef}
              src={listing.image}
              width={1024}
              height={768}
              alt={listing.title}
              loading={index < 2 ? "eager" : "lazy"}
              decoding="async"
              fetchPriority={index === 0 ? "high" : undefined}
              className="dish-platter-img"
              onError={(e) => {
                markImageUrlFailed(listing.image);
                e.currentTarget.src = getCategoryFallbackImage(listing.category);
              }}
            />
            <div className="dish-platter-lighting" aria-hidden="true" />

            {/* Top Overlay: Semantic Stock/Availability Pill + Single VND Savings Sticker */}
            <div className="dish-platter-tags">
              <span className={`dish-status-pill is-tone-${statusInfo.tone}`}>
                <span className="dish-status-dot" aria-hidden="true" />
                <span>{statusInfo.label}</span>
              </span>

              {savings > 0 && (
                <span className="dish-savings-sticker">Tiết kiệm {formatPrice(savings)}</span>
              )}
            </div>

            <div className="dish-platter-spotlight-ring" aria-hidden="true" />
          </div>

          <div className="dish-table-contact-shadow" aria-hidden="true" />
        </div>

        {/* Editorial Menu Card */}
        <div className="dish-menu-card">
          <div className="dish-origin-row">
            <span className="dish-store-name">{listing.store}</span>
            <span className="dish-dot-sep" aria-hidden="true">
              ·
            </span>
            <span className="dish-district">{listing.district}</span>
          </div>

          <h3 className="dish-title">{listing.title}</h3>

          <p className="dish-description">{listing.description}</p>

          <div className="dish-meta-row">
            <div className="dish-pickup-badge">
              <Clock3 size={14} aria-hidden="true" />
              <span>
                Nhận {cleanPickup}
                {cleanDate ? ` · ${cleanDate}` : ""}
              </span>
            </div>
          </div>

          {/* Price & Subtle Directional Cue */}
          <div className="dish-action-row">
            <div className="dish-pricing">
              <span className="dish-price-rescue tabular-nums">{formatPrice(listing.price)}</span>
              {savings > 0 && (
                <del className="dish-price-original tabular-nums">
                  <span className="sr-only">Giá gốc </span>
                  {formatPrice(listing.originalPrice)}
                </del>
              )}
            </div>

            <span className="dish-card-cue" aria-hidden="true">
              <span>{statusInfo.isReservable ? "Giữ túi" : "Chi tiết"}</span>
              <ArrowRight size={15} className="dish-card-cue-arrow" />
            </span>
          </div>
        </div>
      </Link>
    </article>
  );
}

/**
 * Editorial Index Row (Chế độ Mục lục — Single Navigation Link)
 */
function TableIndexRow({
  listing,
  index,
  nowMs,
  router,
  activeStoreId,
}: {
  listing: Listing;
  index: number;
  nowMs: number;
  router: OptionalRouter;
  activeStoreId?: string | undefined;
}) {
  const navigate = useNavigate();
  const imgRef = useRef<HTMLImageElement>(null);
  const savings = Math.max(0, listing.originalPrice - listing.price);
  const statusInfo = evaluateListingStatus(listing, nowMs);
  const cleanPickup =
    formatVietnamTimeRange(
      listing.schedule?.pickupStartsAt,
      listing.schedule?.pickupEndsAt
    ) || listing.pickup;
  const rowIndex = String(index + 1).padStart(2, "0");

  useIsomorphicLayoutEffect(() => {
    if (imgRef.current && transitionBridge.isReverseActive(listing.id)) {
      transitionBridge.registerReverseDestination(listing.id, imgRef.current);
    }
  }, [listing.id]);

  const handleIntent = () => {
    triggerBagIntentPrefetch(router, listing, "/explore", activeStoreId);
  };

  const handleNavigate = (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    trackAnalyticsEvent("bag_card_click", {
      bag_id: listing.id,
      store_id: listing.storeId,
      category: listing.category,
      entry_point: "explore_index",
    });
    const seedBag = seedPublicBagPreview(listing);
    if (imgRef.current) {
      e.preventDefault();
      const currentOrigin =
        typeof window !== "undefined" ? window.location.pathname || "/explore" : "/explore";
      const bridgeOrigin = activeStoreId
        ? `${currentOrigin}?store_id=${encodeURIComponent(activeStoreId)}`
        : currentOrigin;
      const currentScrollY = typeof window !== "undefined" ? window.scrollY : 0;

      transitionBridge.start(
        listing.id,
        listing.image,
        imgRef.current,
        () => {
          void navigate({
            to: "/bags/$id",
            params: { id: listing.id },
            search: {
              from: currentOrigin,
              ...(activeStoreId ? { store_id: activeStoreId } : {}),
            },
          });
        },
        { originRoute: bridgeOrigin, originScrollY: currentScrollY, seedBag }
      );
    }
  };

  return (
    <article className="table-index-article">
      <Link
        to="/bags/$id"
        params={{ id: listing.id }}
        search={{
          from: "/explore",
          ...(activeStoreId ? { store_id: activeStoreId } : {}),
        }}
        onPointerEnter={handleIntent}
        onFocus={handleIntent}
        onTouchStart={handleIntent}
        onClick={handleNavigate}
        className="table-index-row group"
        aria-label={`${listing.title} tại ${listing.store}, giá ${formatPrice(listing.price)}`}
      >
        <span className="index-course-num" aria-hidden="true">
          {rowIndex}
        </span>

        <div className="index-thumb-wrap">
          <img
            ref={imgRef}
            src={listing.image}
            alt=""
            aria-hidden="true"
            className="index-thumb-img"
            onError={(e) => {
              markImageUrlFailed(listing.image);
              e.currentTarget.src = getCategoryFallbackImage(listing.category);
            }}
          />
        </div>

        <div className="index-info-col">
          <h3 className="index-dish-title">{listing.title}</h3>
          <span className="index-store-sub">
            {listing.store} · {listing.district}
          </span>
        </div>

        <div className="index-meta-col">
          <span className="index-pickup-time">
            <Clock3 size={13} aria-hidden="true" /> {cleanPickup}
          </span>
          <span className={`index-stock-text is-tone-${statusInfo.tone}`}>{statusInfo.label}</span>
        </div>

        <div className="index-price-col">
          <span className="index-price-current tabular-nums">{formatPrice(listing.price)}</span>
          {savings > 0 && (
            <del className="index-price-original tabular-nums">
              {formatPrice(listing.originalPrice)}
            </del>
          )}
        </div>

        <div className="index-action-col" aria-hidden="true">
          <span className="index-arrow-cue">
            <ArrowRight size={16} />
          </span>
        </div>
      </Link>
    </article>
  );
}

export interface MarketplaceProps {
  initialView?: "full" | "catalog";
  embeddedDinnerEdition?: boolean;
  initialStoreId?: string | undefined;
}

export function Marketplace({
  initialView = "full",
  embeddedDinnerEdition = false,
  initialStoreId,
}: MarketplaceProps) {
  const router = useRouter({ warn: false });
  const normalizedInitialStoreId = initialStoreId?.trim() || "";
  const [selectedStoreId, setSelectedStoreId] = useState<string>(normalizedInitialStoreId);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<Category | "all">("all");
  const [sort, setSort] = useState<CatalogSort>("featured");
  const [viewMode, setViewMode] = useState<"table" | "index">("table");
  const [spotlightDishId, setSpotlightDishId] = useState<string | null>(null);
  const [roulettePick, setRoulettePick] = useState<Listing | null>(null);
  const [activeSheet, setActiveSheet] = useState<"store" | "sort" | null>(null);
  const [mobileFiltersReady, setMobileFiltersReady] = useState(false);
  const storeChipRef = useRef<HTMLButtonElement>(null);
  const sortChipRef = useRef<HTMLButtonElement>(null);

  // SSR renders the chips before React attaches their dialog handlers.
  useEffect(() => {
    setMobileFiltersReady(true);
  }, []);

  useEffect(() => {
    setSelectedStoreId(normalizedInitialStoreId);
  }, [normalizedInitialStoreId]);

  const activeStoreFilter = selectedStoreId || undefined;
  const [liveStores, setLiveStores] = useState<PublicPartnerStore[]>(
    () => getCachedPublicStores() ?? []
  );
  const [liveCatalog, setLiveCatalog] = useState<Listing[]>(
    () => getCachedPublicListings(undefined, activeStoreFilter) ?? []
  );
  const [catalogStatus, setCatalogStatus] = useState<"loading" | "ready" | "error">(() =>
    getCachedPublicListings(undefined, activeStoreFilter) && getCachedPublicStores()
      ? "ready"
      : "loading"
  );
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  const nowMs = useLiveClock();
  const hasPreloadedBagRouteRef = useRef(false);
  const isCatalogInFlightRef = useRef(false);
  const hasValidCatalogRef = useRef(
    Boolean(getCachedPublicListings(undefined, activeStoreFilter) && getCachedPublicStores()),
  );

  useEffect(() => {
    if (
      hasPreloadedBagRouteRef.current ||
      liveCatalog.length === 0 ||
      isNetworkConstrainedForPrefetch() ||
      !router ||
      typeof router.preloadRoute !== "function"
    ) {
      return;
    }
    hasPreloadedBagRouteRef.current = true;
    const origin =
      typeof window !== "undefined" ? window.location.pathname || "/explore" : "/explore";
    void router
      .preloadRoute({
        to: "/bags/$id",
        params: { id: liveCatalog[0]!.id },
        search: {
          from: origin,
          ...(activeStoreFilter ? { store_id: activeStoreFilter } : {}),
        },
      })
      .catch(() => {});
  }, [liveCatalog, router, activeStoreFilter]);

  useEffect(() => {
    const controller = new AbortController();
    const warmListings = getCachedPublicListings(undefined, activeStoreFilter);
    const warmStores = getCachedPublicStores();
    const hasWarmCache = Boolean(warmListings && warmStores);
    if (!hasWarmCache && catalogAttempt === 0) {
      setLiveCatalog([]);
      setCatalogStatus("loading");
    } else if (warmListings && warmStores) {
      setLiveStores(warmStores);
      setLiveCatalog(warmListings);
    }

    isCatalogInFlightRef.current = true;
    void loadPublicCatalogCached(
      (signal) => loadPublicCatalogSnapshot(signal, { storeId: activeStoreFilter }),
      controller.signal,
      { force: catalogAttempt > 0, storeId: activeStoreFilter }
    )
      .then((snapshot) => {
        if (!controller.signal.aborted) {
          hasValidCatalogRef.current = true;
          setLiveStores(snapshot.stores);
          setLiveCatalog(snapshot.listings);
          setCatalogStatus("ready");
        }
      })
      .catch(() => {
        if (
          !controller.signal.aborted &&
          !hasValidCatalogRef.current &&
          !(getCachedPublicListings(undefined, activeStoreFilter) && getCachedPublicStores())
        ) {
          setCatalogStatus("error");
        }
      })
      .finally(() => {
        isCatalogInFlightRef.current = false;
      });
    return () => controller.abort();
  }, [catalogAttempt, activeStoreFilter]);

  const matchedActiveStore = activeStoreFilter
    ? liveStores.find((s) => s.id.toLowerCase() === activeStoreFilter.toLowerCase()) ?? null
    : null;
  const isStoreFilterUnavailable = Boolean(
    activeStoreFilter && catalogStatus === "ready" && !matchedActiveStore
  );
  const visibleCatalog = liveCatalog.filter((item) => isListingVisibleInShoppingDiscovery(item, nowMs));
  const storeScopedCatalog = activeStoreFilter
    ? visibleCatalog.filter((item) => item.storeId.toLowerCase() === activeStoreFilter.toLowerCase())
    : visibleCatalog;
  const listings = filterCatalog(query, category, sort, storeScopedCatalog);
  const reservableListings = listings.filter((item) => evaluateListingStatus(item, nowMs).isReservable);
  const totalOpenPortions = reservableListings.reduce((sum, item) => sum + item.stock, 0);
  const nextConfirmedOpening = findNextConfirmedOpening(storeScopedCatalog, nowMs);
  const hasActiveFilters =
    Boolean(query.trim()) || category !== "all" || sort !== "featured" || Boolean(activeStoreFilter);

  useEffect(() => {
    if (spotlightDishId && !visibleCatalog.some((item) => item.id === spotlightDishId)) {
      setSpotlightDishId(null);
    }
    if (roulettePick && !visibleCatalog.some((item) => item.id === roulettePick.id)) {
      setRoulettePick(null);
    }
  }, [visibleCatalog, spotlightDishId, roulettePick]);

  useCatalogRevalidation(() => setCatalogAttempt((n) => n + 1), {
    isInFlight: () => isCatalogInFlightRef.current,
  });

  const tableStageRef = useRef<HTMLElement>(null);
  const tableSurfaceRef = useRef<HTMLDivElement>(null);

  function handleStoreChange(nextStoreId: string) {
    const trimmed = nextStoreId.trim();
    if (trimmed === selectedStoreId) return;
    setSelectedStoreId(trimmed);
    if (trimmed) {
      trackAnalyticsEvent("store_select", {
        store_id: trimmed,
        entry_point: "explore_filter",
      });
    }
    setSpotlightDishId(null);
    setRoulettePick(null);
    if (initialView === "catalog" && router && typeof router.navigate === "function") {
      void router
        .navigate({
          to: "/explore",
          search: trimmed ? { store_id: trimmed } : {},
          replace: true,
        })
        .catch(() => {});
    }
  }

  function resetFilters() {
    setQuery("");
    setCategory("all");
    setSort("featured");
    handleStoreChange("");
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

  function handleRoulette() {
    if (!reservableListings.length) return;
    const randomIndex = Math.floor(Math.random() * reservableListings.length);
    const chosen = reservableListings[randomIndex];
    if (!chosen) return;

    setSpotlightDishId(chosen.id);
    setRoulettePick(chosen);

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dishEl = document.querySelector(`[data-dish-id="${chosen.id}"]`);
    if (dishEl && typeof dishEl.scrollIntoView === "function") {
      dishEl.scrollIntoView({
        behavior: prefersReducedMotion ? "auto" : "smooth",
        block: "center",
      });
    }

    trackAnalyticsEvent("roulette_spin", {
      bag_id: chosen.id,
      store_id: chosen.storeId,
      category: chosen.category,
    });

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
    }
  }, []);

  // Deterministic sticky header contrast transition over light editorial surfaces
  useEffect(() => {
    if (!showStorytelling) {
      setInCatalog(true);
      return;
    }

    if (typeof window === "undefined") return;

    const targetId = embeddedDinnerEdition ? "dinner-edition" : "danh-muc";
    const updateHeaderSurface = () => {
      const targetEl = document.getElementById(targetId);
      if (!targetEl) return;
      const rect = targetEl.getBoundingClientRect();
      setInCatalog(rect.top <= 84);
    };

    updateHeaderSurface();
    window.addEventListener("scroll", updateHeaderSurface, { passive: true });
    window.addEventListener("resize", updateHeaderSurface, { passive: true });
    return () => {
      window.removeEventListener("scroll", updateHeaderSurface);
      window.removeEventListener("resize", updateHeaderSurface);
    };
  }, [showStorytelling, embeddedDinnerEdition]);

  // GSAP animation for tabletop dish entrance (skipped during reverse shared-element handoff so destination geometry never shifts)
  useEffect(() => {
    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (
      prefersReducedMotion ||
      transitionBridge.getState() !== "IDLE" ||
      !tableStageRef.current ||
      !tableSurfaceRef.current
    ) {
      return;
    }

    const ctx = gsap.context(() => {
      const dishes = tableSurfaceRef.current?.querySelectorAll(".table-dish-article");
      if (dishes && dishes.length > 0) {
        if (showStorytelling) {
          gsap.fromTo(
            dishes,
            { opacity: 0, y: 28, scale: 0.97 },
            {
              opacity: 1,
              y: 0,
              scale: 1,
              duration: 0.55,
              stagger: 0.07,
              ease: "power2.out",
              scrollTrigger: {
                trigger: tableStageRef.current,
                start: "top 85%",
                toggleActions: "play none none none",
              },
            }
          );
        } else {
          gsap.fromTo(
            dishes,
            { opacity: 0, y: 18, scale: 0.985 },
            {
              opacity: 1,
              y: 0,
              scale: 1,
              duration: 0.4,
              stagger: 0.05,
              ease: "power2.out",
            }
          );
        }
      }
    }, tableStageRef);

    return () => ctx.revert();
  }, [category, query, sort, showStorytelling, viewMode, listings.length]);

  return (
    <div
      className={`marketplace-page ${embeddedDinnerEdition ? "marketplace-shell--m04-landing" : ""}`}
      data-type="product"
      id="dau-trang"
    >
      <a
        className="marketplace-skip"
        href={embeddedDinnerEdition ? "#dinner-edition" : "#danh-muc"}
      >
        {embeddedDinnerEdition ? "Đến thực đơn hôm nay" : "Đến danh sách phần ăn hôm nay"}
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
            <BrandLogo variant="header" />
            <span className="marketplace-brand-text">Vừa Ngon Vừa Hời</span>
          </Link>

          <div className="marketplace-nav-actions">
            <span className="marketplace-location">
              <MapPin size={14} aria-hidden="true" />
              <span>TP. Hồ Chí Minh</span>
            </span>

            <Link
              to="/my-reservations"
              className="marketplace-tickets-link"
              aria-label="Xem danh sách Vé của tôi"
            >
              <Ticket size={15} aria-hidden="true" />
              <span className="marketplace-tickets-label">Vé của tôi</span>
            </Link>

            <Link
              to="/explore"
              search={() => ({})}
              hash=""
              onClick={() =>
                trackAnalyticsEvent("explore_cta_click", { entry_point: "header" })
              }
              className={`marketplace-shortcut-btn ${
                inCatalog ? "marketplace-shortcut-btn--catalog" : ""
              }`}
              aria-label="Khám phá tất cả túi phần ăn hôm nay"
            >
              <UtensilsCrossed size={14} aria-hidden="true" />
              <span>Khám phá túi</span>
            </Link>
          </div>
        </div>
      </header>

      <main>
        {showStorytelling && (
          <>
            <div className="vnvh-m04-desktop-only">
              <CinematicStage />
            </div>
            <div className="vnvh-m04-mobile-only">
              <EditorialMobileHero
                listings={visibleCatalog}
                operationalListings={liveCatalog}
                nowMs={nowMs}
                catalogStatus={catalogStatus}
                onRetry={() => setCatalogAttempt((n) => n + 1)}
                onExploreClick={() => {
                  const target = document.getElementById("dinner-edition");
                  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
                  target?.scrollIntoView({
                    behavior: reduced ? "auto" : "smooth",
                    block: "start",
                  });
                }}
              />
            </div>
          </>
        )}

        {embeddedDinnerEdition ? (
          <DinnerEdition
            embedded
            originRoute="/"
            stores={liveStores}
            listings={visibleCatalog}
            operationalListings={liveCatalog}
            nowMs={nowMs}
            catalogStatus={catalogStatus}
            onRetry={() => setCatalogAttempt((n) => n + 1)}
          />
        ) : (
          <section
            ref={tableStageRef}
            className="marketplace-catalog dinner-table-stage"
            id="danh-muc"
            tabIndex={-1}
            aria-labelledby="catalog-heading"
          >
            <div className="marketplace-wrap dinner-table-container">
              {/* Editorial Header */}
              <div className="dinner-table-header">
                <div className="dinner-table-header-intro">
                  <div className="dinner-table-eyebrow">
                    <span>THE DINNER EDITION</span>
                    <span className="dinner-table-eyebrow-loc">SAIGON, VN</span>
                  </div>
                  <h1 id="catalog-heading" className="dinner-table-headline">
                    <span className="block text-[#182420]">Ngon đúng gu.</span>
                    <span className="block text-[#C3441B]">Hời đúng lúc.</span>
                  </h1>
                  <p className="dinner-table-lead">
                    Một bữa ngon, một lựa chọn tử tế.
                  </p>
                </div>

                {/* Authoritative Live Summary & Roulette Trigger */}
                <div className="dinner-table-meta-group">
                  <span className="table-live-refresh">
                    {catalogStatus === "loading"
                      ? "Đang đồng bộ danh mục…"
                      : reservableListings.length > 0
                        ? `${reservableListings.length} túi đang mở giữ · ${totalOpenPortions} phần còn lại`
                        : visibleCatalog.length > 0
                          ? nextConfirmedOpening
                            ? `Mở giữ tiếp theo lúc ${formatVietnamTime(nextConfirmedOpening.openAtIso)}`
                            : "Xem lịch mở nhận của từng quán"
                          : "Chưa có lịch công bố"}
                  </span>

                  {reservableListings.length > 0 && (
                    <button
                      type="button"
                      onClick={handleRoulette}
                      className="table-roulette-pill-btn"
                      aria-label="Chọn ngẫu nhiên một túi đang mở giữ"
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
                    <Sparkles size={18} className="shrink-0 text-[#E55A2B]" aria-hidden="true" />
                    <div className="table-roulette-banner-text">
                      <strong>Gợi ý cho bạn:</strong> {roulettePick.title} tại {roulettePick.store}{" "}
                      ({roulettePick.district}) · {formatPrice(roulettePick.price)}
                    </div>
                    <Link
                      to="/bags/$id"
                      params={{ id: roulettePick.id }}
                      search={{
                        from: "/explore",
                        ...(activeStoreFilter ? { store_id: activeStoreFilter } : {}),
                      }}
                      className="table-roulette-banner-link"
                    >
                      Xem chi tiết →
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

              {/* Premium Editorial Minimalist Filter Area */}
              <div className="explore-filter-area">
                {/* 1. Independent Full-Width Search Bar */}
                <div className="explore-search-bar">
                  <label htmlFor="marketplace-search" className="sr-only">
                    Tìm món hoặc tên quán
                  </label>
                  <Search size={16} aria-hidden="true" className="explore-search-icon" />
                  <input
                    id="marketplace-search"
                    type="search"
                    aria-label="Tìm món hoặc tên quán"
                    value={query}
                    maxLength={120}
                    placeholder="Tìm món, quán hoặc khu vực…"
                    onChange={(event) => setQuery(event.target.value)}
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery("")}
                      className="explore-search-clear"
                      aria-label="Xóa từ khóa tìm kiếm"
                    >
                      <X size={13} aria-hidden="true" />
                    </button>
                  )}
                </div>

                {/* 2. Text-Only Horizontal Category Navigation */}
                <div className="explore-category-strip" role="group" aria-label="Lọc theo loại món">
                  <button
                    type="button"
                    className={`explore-cat-pill ${category === "all" ? "is-active" : ""}`}
                    aria-pressed={category === "all"}
                    onClick={() => handleCategoryChange("all")}
                  >
                    Tất cả
                  </button>
                  {categoryOptions.map((option) => (
                    <button
                      key={option}
                      type="button"
                      className={`explore-cat-pill ${category === option ? "is-active" : ""}`}
                      aria-pressed={category === option}
                      onClick={() => handleCategoryChange(option)}
                    >
                      {categoryLabels[option]}
                    </button>
                  ))}
                </div>

                {/* 3. Compact Filter Toolbar: Mobile Sheet Chips + Desktop Selects + View Switch */}
                <div className="explore-toolbar">
                  {/* Mobile Bottom-Sheet Trigger Chips */}
                  <div className="explore-mobile-chips">
                    <button
                      ref={storeChipRef}
                      type="button"
                      disabled={!mobileFiltersReady}
                      onClick={() => setActiveSheet("store")}
                      aria-haspopup="dialog"
                      aria-expanded={activeSheet === "store"}
                      className={`explore-filter-chip ${
                        matchedActiveStore || activeStoreFilter ? "is-active" : ""
                      }`}
                    >
                      <span className="truncate">
                        {matchedActiveStore
                          ? matchedActiveStore.name
                          : activeStoreFilter
                            ? "Cửa hàng khác"
                            : "Cửa hàng"}
                      </span>
                      <ChevronDown size={14} className="shrink-0" aria-hidden="true" />
                    </button>

                    <button
                      ref={sortChipRef}
                      type="button"
                      disabled={!mobileFiltersReady}
                      onClick={() => setActiveSheet("sort")}
                      aria-haspopup="dialog"
                      aria-expanded={activeSheet === "sort"}
                      className={`explore-filter-chip ${sort !== "featured" ? "is-active" : ""}`}
                    >
                      <span className="truncate">
                        {sort === "price-asc"
                          ? "Giá thấp trước"
                          : sort === "price-desc"
                            ? "Giá cao trước"
                            : "Sắp xếp"}
                      </span>
                      <ChevronDown size={14} className="shrink-0" aria-hidden="true" />
                    </button>
                  </div>

                  {/* Desktop Inline Selects (preserved for desktop UX & combobox accessibility) */}
                  <div className="explore-desktop-selects">
                    <div className="marketplace-sort table-sort-box">
                      <label htmlFor="marketplace-store-filter" className="sr-only">
                        Cửa hàng
                      </label>
                      <div className="table-sort-select-wrap">
                        <select
                          id="marketplace-store-filter"
                          aria-label="Lọc theo cửa hàng"
                          value={
                            matchedActiveStore
                              ? matchedActiveStore.id
                              : activeStoreFilter
                                ? "__unavailable__"
                                : ""
                          }
                          onChange={(event) => handleStoreChange(event.target.value)}
                          className="max-w-[200px] truncate"
                        >
                          <option value="">Tất cả cửa hàng</option>
                          {liveStores.map((store) => (
                            <option key={store.id} value={store.id}>
                              {store.name}
                            </option>
                          ))}
                          {activeStoreFilter && !matchedActiveStore && (
                            <option value="__unavailable__" disabled>
                              Cửa hàng không khả dụng
                            </option>
                          )}
                        </select>
                        <ChevronDown size={14} aria-hidden="true" />
                      </div>
                    </div>

                    <div className="marketplace-sort table-sort-box">
                      <label htmlFor="marketplace-sort" className="sr-only">
                        Sắp xếp
                      </label>
                      <div className="table-sort-select-wrap">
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
                    </div>
                  </div>

                  {/* Compact Two-Icon View Switch (Bàn ăn / Mục lục) */}
                  <div
                    className="explore-view-switch"
                    role="radiogroup"
                    aria-label="Chế độ hiển thị bàn ăn"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={viewMode === "table"}
                      className={`explore-view-icon-btn ${viewMode === "table" ? "is-active" : ""}`}
                      onClick={() => setViewMode("table")}
                      aria-label="Chế độ Bàn ăn"
                      title="Bàn ăn"
                    >
                      <UtensilsCrossed size={16} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={viewMode === "index"}
                      className={`explore-view-icon-btn ${viewMode === "index" ? "is-active" : ""}`}
                      onClick={() => setViewMode("index")}
                      aria-label="Chế độ Mục lục"
                      title="Mục lục"
                    >
                      <List size={16} aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {/* 4. Single Result Count + Conditional Clear Action */}
                <div className="explore-result-bar">
                  <span className="explore-result-count" role="status">
                    {listings.length} túi đồ ăn
                  </span>
                  {hasActiveFilters && listings.length > 0 && (
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="explore-result-clear"
                    >
                      <RotateCcw size={13} aria-hidden="true" />
                      <span>Xóa bộ lọc</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Mobile Filter Bottom Sheets */}
              <ExploreFilterSheet
                open={activeSheet === "store"}
                title="Cửa hàng"
                triggerRef={storeChipRef}
                selectedValue={
                  matchedActiveStore
                    ? matchedActiveStore.id
                    : activeStoreFilter
                      ? "__unavailable__"
                      : ""
                }
                options={
                  [
                    { value: "", label: "Tất cả cửa hàng" },
                    ...liveStores.map((s) => ({ value: s.id, label: s.name })),
                    ...(activeStoreFilter && !matchedActiveStore
                      ? [{ value: "__unavailable__", label: "Cửa hàng không khả dụng", disabled: true }]
                      : []),
                  ] satisfies FilterSheetOption[]
                }
                onSelect={(value) => handleStoreChange(value)}
                onClose={() => setActiveSheet(null)}
              />

              <ExploreFilterSheet
                open={activeSheet === "sort"}
                title="Sắp xếp"
                triggerRef={sortChipRef}
                selectedValue={sort}
                options={[
                  { value: "featured", label: "Nổi bật" },
                  { value: "price-asc", label: "Giá thấp trước" },
                  { value: "price-desc", label: "Giá cao trước" },
                ]}
                onSelect={(value) => handleSortChange(value as CatalogSort)}
                onClose={() => setActiveSheet(null)}
              />

              {/* THE DINNER TABLE CANVAS SURFACE */}
              {catalogStatus === "loading" ? (
                <div className="table-empty-spread" role="status">
                  <div className="table-empty-icon">
                    <RefreshCw size={26} className="animate-spin" aria-hidden="true" />
                  </div>
                  <h2 className="table-empty-title">Đang tải thực đơn các bếp đối tác…</h2>
                  <p className="table-empty-lead">
                    Hệ thống đang kiểm tra số lượng phần ăn và lịch nhận thực tế hôm nay.
                  </p>
                </div>
              ) : catalogStatus === "error" ? (
                <div className="table-empty-spread" role="alert">
                  <div className="table-empty-icon">
                    <Leaf size={28} aria-hidden="true" />
                  </div>
                  <h2 className="table-empty-title">Chưa thể tải danh mục phần ăn</h2>
                  <p className="table-empty-lead">
                    Kết nối đến máy chủ tạm thời bị gián đoạn. Vui lòng thử tải lại để xem các túi
                    khả dụng.
                  </p>
                  <button
                    type="button"
                    onClick={() => setCatalogAttempt((n) => n + 1)}
                    className="table-empty-reset-btn"
                  >
                    Thử lại
                  </button>
                </div>
              ) : listings.length ? (
                <div ref={tableSurfaceRef} className="table-canvas-surface">
                  {viewMode === "table" ? (
                    <div className="table-banquet-spread">
                      {listings.map((listing, index) => (
                        <TableDishPlatter
                          key={listing.id}
                          listing={listing}
                          index={index}
                          isSpotlight={spotlightDishId === listing.id}
                          onHover={setSpotlightDishId}
                          nowMs={nowMs}
                          router={router}
                          activeStoreId={activeStoreFilter}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="table-index-spread">
                      {listings.map((listing, index) => (
                        <TableIndexRow
                          key={listing.id}
                          listing={listing}
                          index={index}
                          nowMs={nowMs}
                          router={router}
                          activeStoreId={activeStoreFilter}
                        />
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="table-empty-spread">
                  <div className="table-empty-icon">
                    <UtensilsCrossed size={30} aria-hidden="true" />
                  </div>
                  <h2 className="table-empty-title">
                    {isStoreFilterUnavailable
                      ? "Cửa hàng này hiện không còn mở công khai hoặc không tồn tại"
                      : matchedActiveStore && storeScopedCatalog.length === 0
                        ? `Quán ${matchedActiveStore.name} hôm nay chưa có túi mở đặt`
                        : storeScopedCatalog.length
                          ? "Chưa có phần ăn phù hợp bộ lọc hiện tại"
                          : "Chưa có túi phần ăn nào được công bố lịch"}
                  </h2>
                  <p className="table-empty-lead">
                    {isStoreFilterUnavailable
                      ? "Đối tác có thể đã tạm ngừng hiển thị hoặc liên kết cửa hàng không hợp lệ. Bạn có thể quay lại xem toàn bộ thực đơn từ các gian bếp đang mở."
                      : matchedActiveStore && storeScopedCatalog.length === 0
                        ? "Gian bếp đối tác này chưa công bố phần ăn khả dụng cho tối nay. Bạn có thể xem các cửa hàng khác."
                        : storeScopedCatalog.length
                          ? "Hãy thử từ khóa khác hoặc xóa bộ lọc để xem toàn bộ các phần ăn trên bàn tối nay."
                          : "Các gian bếp đối tác sẽ cập nhật phần ăn mới trước khung giờ đóng quầy chiều tối."}
                  </p>
                  {(storeScopedCatalog.length > 0 || activeStoreFilter) && (
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="table-empty-reset-btn"
                    >
                      {activeStoreFilter ? "Xem tất cả cửa hàng" : "Xóa bộ lọc"}
                    </button>
                  )}
                </div>
              )}
            </div>
          </section>
        )}
      </main>

      {/* Culinary Editorial Footer */}
      <footer className="marketplace-footer">
        <div className="marketplace-wrap marketplace-footer-inner">
          <div className="marketplace-footer-left">
            <span className="marketplace-footer-brand">
              <BrandLogo variant="footer" />
              <span>Vừa Ngon Vừa Hời</span>
            </span>
            <span className="marketplace-footer-note">
              Đặt giữ trực tuyến miễn phí · Thanh toán trực tiếp tại cửa hàng · TP. Hồ Chí Minh
            </span>
          </div>

          <nav className="marketplace-footer-links" aria-label="Liên kết chân trang">
            <Link to="/explore" className="marketplace-footer-top-link">
              Khám phá túi
            </Link>
            <Link to="/my-reservations" className="marketplace-footer-top-link">
              Vé của tôi
            </Link>
            <a href="#dau-trang" className="marketplace-footer-top-link">
              Về đầu trang ↑
            </a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
