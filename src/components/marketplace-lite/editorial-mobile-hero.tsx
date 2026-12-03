import { useEffect, useRef } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, MapPin } from "lucide-react";
import heroImage from "@/assets/marketplace-hero.webp";
import { trackAnalyticsEvent } from "@/lib/analytics/posthog";
import type { Listing } from "@/lib/marketplace/catalog";
import {
  findNextConfirmedOpening,
  formatVietnamTime,
  isListingVisibleInShoppingDiscovery,
} from "@/lib/marketplace/checkout";
import { resolveEffectiveAvailability } from "@/lib/marketplace/pickup-window";
import { SignaturePillCta } from "./signature-pill-cta";

export interface EditorialMobileHeroProps {
  listings: readonly Listing[];
  operationalListings: readonly Listing[];
  nowMs: number;
  catalogStatus: "loading" | "ready" | "error";
  onRetry?: () => void;
  onExploreClick: () => void;
}

export type HeroLandingState =
  | "loading"
  | "error"
  | "open"
  | "upcoming"
  | "pickup_only"
  | "completed_next_day"
  | "empty";

export function deriveMobileHeroState(
  listings: readonly Listing[],
  operationalListings: readonly Listing[],
  nowMs: number,
  catalogStatus: "loading" | "ready" | "error"
): {
  state: HeroLandingState;
  openBagsCount: number;
  totalOpenPortions: number;
  upcomingCount: number;
  nextOpeningLabel: string | null;
} {
  if (catalogStatus === "loading" && listings.length === 0 && operationalListings.length === 0) {
    return {
      state: "loading",
      openBagsCount: 0,
      totalOpenPortions: 0,
      upcomingCount: 0,
      nextOpeningLabel: null,
    };
  }

  if (catalogStatus === "error" && listings.length === 0 && operationalListings.length === 0) {
    return {
      state: "error",
      openBagsCount: 0,
      totalOpenPortions: 0,
      upcomingCount: 0,
      nextOpeningLabel: null,
    };
  }

  const visible = listings.filter((item) => isListingVisibleInShoppingDiscovery(item, nowMs));
  let openBagsCount = 0;
  let totalOpenPortions = 0;
  let upcomingCount = 0;

  for (const item of visible) {
    const schedule = item.schedule;
    const eff = resolveEffectiveAvailability({
      availability: schedule?.availability,
      stock: item.stock,
      nowMs,
      reservationOpensTimestamp: schedule?.reservationOpensAt
        ? Date.parse(schedule.reservationOpensAt)
        : undefined,
      reservationClosesTimestamp: schedule?.reservationClosesAt
        ? Date.parse(schedule.reservationClosesAt)
        : undefined,
      openingTimestamp: schedule?.pickupStartsAt ? Date.parse(schedule.pickupStartsAt) : undefined,
      closingTimestamp: schedule?.pickupEndsAt ? Date.parse(schedule.pickupEndsAt) : undefined,
    });
    if (eff === "open") {
      openBagsCount += 1;
      totalOpenPortions += Math.max(0, item.stock);
    } else if (eff === "opens_later") {
      upcomingCount += 1;
    }
  }

  const nextConfirmed = findNextConfirmedOpening(operationalListings, nowMs);
  const nextOpeningLabel = nextConfirmed
    ? formatVietnamTime(nextConfirmed.openAtIso)
    : null;

  if (openBagsCount > 0) {
    return {
      state: "open",
      openBagsCount,
      totalOpenPortions,
      upcomingCount,
      nextOpeningLabel,
    };
  }

  if (upcomingCount > 0) {
    return {
      state: "upcoming",
      openBagsCount: 0,
      totalOpenPortions: 0,
      upcomingCount,
      nextOpeningLabel,
    };
  }

  const hasActivePickup = operationalListings.some((item) => {
    const s = item.schedule;
    if (!s || s.availability === "paused" || s.availability === "closed") return false;
    const startMs = Date.parse(s.pickupStartsAt);
    const endMs = Date.parse(s.pickupEndsAt);
    return Number.isFinite(startMs) && Number.isFinite(endMs) && nowMs >= startMs && nowMs < endMs;
  });

  if (hasActivePickup) {
    return {
      state: "pickup_only",
      openBagsCount: 0,
      totalOpenPortions: 0,
      upcomingCount: 0,
      nextOpeningLabel,
    };
  }

  if (nextConfirmed) {
    return {
      state: "completed_next_day",
      openBagsCount: 0,
      totalOpenPortions: 0,
      upcomingCount: 0,
      nextOpeningLabel,
    };
  }

  return {
    state: "empty",
    openBagsCount: 0,
    totalOpenPortions: 0,
    upcomingCount: 0,
    nextOpeningLabel: null,
  };
}

export function EditorialMobileHero({
  listings,
  operationalListings,
  nowMs,
  catalogStatus,
  onRetry,
  onExploreClick,
}: EditorialMobileHeroProps) {
  const heroBgRef = useRef<HTMLImageElement | null>(null);
  const heroWrapRef = useRef<HTMLElement | null>(null);

  const summary = deriveMobileHeroState(listings, operationalListings, nowMs, catalogStatus);

  // Restrained compositor-only scroll parallax inside clipped hero container
  useEffect(() => {
    if (typeof window === "undefined") return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    if (reduced) return;

    let rafId = 0;
    const updateParallax = () => {
      rafId = 0;
      const img = heroBgRef.current;
      const wrap = heroWrapRef.current;
      if (!img || !wrap) return;
      const rect = wrap.getBoundingClientRect();
      if (rect.bottom < 0) return;
      const progress = Math.min(1, Math.max(0, -rect.top / Math.max(1, rect.height)));
      const offsetY = Math.round(progress * 26 * 10) / 10;
      img.style.setProperty("--vnvh-hero-parallax-y", `${offsetY}px`);
    };

    const onScroll = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(updateParallax);
      }
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  let contextLine =
    "Túi đồ ăn tươi cuối ngày từ các bếp quen tại Sài Gòn — đặt giữ miễn phí, trả tại quán.";
  let statusBadge = "Sài Gòn · Bữa tối cuối ngày";
  let ctaLabel = "Khám phá túi tối nay";

  switch (summary.state) {
    case "loading":
      statusBadge = "Sài Gòn · Đang đồng bộ thực đơn";
      contextLine = "Đang cập nhật số phần ăn thực tế từ các gian bếp đối tác tối nay.";
      break;
    case "error":
      statusBadge = "Sài Gòn · Kết nối gián đoạn";
      contextLine = "Không thể tải thực đơn trực tuyến lúc này. Bạn có thể thử đồng bộ lại.";
      ctaLabel = "Xem lịch bên dưới";
      break;
    case "open":
      statusBadge = `${summary.openBagsCount} túi đang mở giữ · ${summary.totalOpenPortions} phần`;
      contextLine =
        "Túi đồ ăn tươi cuối ngày từ các bếp quen tại Sài Gòn — đặt giữ miễn phí trực tuyến, trả tiền tại quầy.";
      break;
    case "upcoming":
      statusBadge = summary.nextOpeningLabel
        ? `Sắp mở giữ lúc ${summary.nextOpeningLabel}`
        : `${summary.upcomingCount} túi sắp mở giữ`;
      contextLine =
        "Các gian bếp đang chuẩn bị mở lượt giữ tối nay. Xem trước thực đơn và giờ nhận bên dưới.";
      ctaLabel = "Xem túi sắp mở";
      break;
    case "pickup_only":
      statusBadge = "Đang trong khung giờ nhận túi";
      contextLine =
        "Lượt đặt giữ tối nay đã khép, các quầy đối tác đang đón khách đến nhận túi đã đặt.";
      ctaLabel = "Xem lịch các bếp";
      break;
    case "completed_next_day":
      statusBadge = summary.nextOpeningLabel
        ? `Hẹn gặp lúc ${summary.nextOpeningLabel}`
        : "Đã khép lượt tối nay";
      contextLine =
        "Lượt giữ tối nay đã hoàn tất. Bạn có thể xem lịch mở nhận kế tiếp của các bếp đối tác.";
      ctaLabel = "Xem lịch kế tiếp";
      break;
    case "empty":
      statusBadge = "Sài Gòn · Bữa tối cuối ngày";
      contextLine =
        "Các gian bếp đối tác sẽ công bố phần ăn mới trước khung giờ đóng quầy chiều tối.";
      ctaLabel = "Xem lịch các bếp";
      break;
  }

  return (
    <section
      ref={heroWrapRef}
      className="vnvh-m04-hero"
      aria-label="Giới thiệu Vừa Ngon Vừa Hời"
      data-hero-state={summary.state}
    >
      <div className="vnvh-m04-hero-media" aria-hidden="true">
        <img
          ref={heroBgRef}
          src={heroImage}
          alt=""
          className="vnvh-m04-hero-img"
          fetchPriority="high"
        />
        <div className="vnvh-m04-hero-scrim" />
      </div>

      <div className="vnvh-m04-hero-content">
        <div className="vnvh-m04-hero-eyebrow vnvh-m04-stagger-1">
          <MapPin size={13} aria-hidden="true" />
          <span>{statusBadge}</span>
        </div>

        <h1 className="vnvh-m04-hero-title vnvh-m04-stagger-2">
          Thành phố vẫn còn một bữa tối ấm.
        </h1>

        <p className="vnvh-m04-hero-lead vnvh-m04-stagger-3">{contextLine}</p>

        <div className="vnvh-m04-hero-actions vnvh-m04-stagger-4">
          <SignaturePillCta
            label={ctaLabel}
            onClick={onExploreClick}
            ariaLabel="Khám phá túi tối nay trên Vừa Ngon Vừa Hời"
          />

          {summary.state === "error" && onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="vnvh-m04-hero-retry"
            >
              Thử đồng bộ lại
            </button>
          )}
        </div>

        <div className="vnvh-m04-hero-meta vnvh-m04-stagger-4">
          <span>Đặt giữ 0đ online · Trả trực tiếp tại quán</span>
          <Link
            to="/explore"
            search={() => ({})}
            hash=""
            onClick={() =>
              trackAnalyticsEvent("explore_cta_click", { entry_point: "mobile_hero" })
            }
            className="vnvh-m04-hero-secondary-link"
          >
            <span>Xem toàn bộ sàn</span>
            <ArrowRight size={13} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}
