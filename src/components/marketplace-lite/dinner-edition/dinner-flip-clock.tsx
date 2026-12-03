import { useState, useEffect, useRef, type CSSProperties } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, ChevronRight } from "lucide-react";
import { formatPrice, type Listing } from "@/lib/marketplace/catalog";
import {
  getVietnamCurrentMinutes,
  type ConfirmedNextOpeningSchedule,
} from "@/lib/marketplace/pickup-window";
import {
  buildPublicScheduleDirectory,
  type PublicScheduleStoreGroup,
  type PublicScheduleWindowItem,
} from "@/lib/marketplace/public-schedule";
import { useScrollRevealOnce } from "@/lib/marketplace/scroll-motion";
import { trackEvent } from "@/lib/marketplace/events";
import { trackAnalyticsEvent } from "@/lib/analytics/posthog";
import "./orange-dinner-clock.css";

interface FlipDigitProps {
  digit: string;
  label?: string;
}

export function FlipDigit({ digit, label }: FlipDigitProps) {
  const [curr, setCurr] = useState(digit);
  const [prev, setPrev] = useState(digit);
  const [flipping, setFlipping] = useState(false);
  const timeoutRef = useRef<number | null>(null);

  useEffect(() => {
    if (digit !== curr) {
      setPrev(curr);
      setCurr(digit);
      setFlipping(true);
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      timeoutRef.current = window.setTimeout(() => {
        setFlipping(false);
        setPrev(digit);
      }, 360);
    }
  }, [digit, curr]);

  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, []);

  return (
    <div
      className={`cbt-flip-card ${flipping ? "is-flipping" : ""}`}
      aria-hidden="true"
      data-label={label}
    >
      <div className="cbt-flip-half cbt-flip-top-back">
        <div className="cbt-digit-glyph">{curr}</div>
      </div>

      <div className="cbt-flip-half cbt-flip-bottom-back">
        <div className="cbt-digit-glyph">{prev}</div>
      </div>

      <div className="cbt-flip-half cbt-flip-top-front">
        <div className="cbt-digit-glyph">{prev}</div>
      </div>

      <div className="cbt-flip-half cbt-flip-bottom-front">
        <div className="cbt-digit-glyph">{curr}</div>
      </div>

      <div className="cbt-flip-hinge-left" />
      <div className="cbt-flip-hinge-right" />
      <div className="cbt-flip-split-line" />
    </div>
  );
}

const CATEGORY_SHORT_LABELS: Record<string, string> = {
  dinner: "Cơm & Món mặn",
  bakery: "Bánh mì & Bánh ngọt",
  vegetarian: "Món chay",
  cafe: "Trà & Cà phê",
};

function formatCompactVndK(price: number): string {
  if (!Number.isFinite(price) || price <= 0) return "";
  if (price >= 1000) {
    const k = Math.round(price / 1000);
    return `Từ ${k}k`;
  }
  return formatPrice(price);
}

function getVietnamSecondsOfMinute(ms: number): number {
  const sec = Math.floor(ms / 1000) % 60;
  return sec >= 0 ? sec : 0;
}

export interface DinnerFlipClockProps {
  listings: readonly Listing[];
  variant?: "champagne" | "forest";
  originRoute?: string;
  simulatedMinutes?: number;
  nowMs?: number;
  confirmedNextOpening?: ConfirmedNextOpeningSchedule;
  isStaleCache?: boolean;
}

const MAX_INITIAL_STORES = 3;
const MAX_INITIAL_STORE_ROWS = 4;

export function DinnerFlipClock({
  listings,
  variant = "forest",
  originRoute = "/",
  simulatedMinutes,
  nowMs: externalNowMs,
  confirmedNextOpening: propConfirmedNextOpening,
  isStaleCache = false,
}: DinnerFlipClockProps) {
  const [hasMounted, setHasMounted] = useState(false);
  const [liveNowMs, setLiveNowMs] = useState<number>(() => externalNowMs ?? 0);
  const [selectedWindowId, setSelectedWindowId] = useState<string | null>(null);
  const [expandedStoreIds, setExpandedStoreIds] = useState<Record<string, boolean>>({});
  const [showAllStores, setShowAllStores] = useState(false);
  const [expandedRowShowAll, setExpandedRowShowAll] = useState<Record<string, boolean>>({});
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setHasMounted(true);
    if (externalNowMs === undefined) {
      setLiveNowMs(Date.now());
    }
  }, [externalNowMs]);

  // Live 1-second timer + focus/visibility reevaluation (never restarted on scroll/refresh)
  useEffect(() => {
    if (externalNowMs !== undefined) return;
    const handleUpdate = () => setLiveNowMs(Date.now());
    const timer = window.setInterval(handleUpdate, 1000);
    const handleVisibility = () => {
      if (document.visibilityState === "visible") handleUpdate();
    };
    const handleFocus = () => handleUpdate();

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("focus", handleFocus);

    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("focus", handleFocus);
    };
  }, [externalNowMs]);

  const effectiveNowMs = hasMounted ? (externalNowMs ?? liveNowMs) : 0;
  const isReady = hasMounted && effectiveNowMs > 0;
  const vnTime = getVietnamCurrentMinutes(new Date(isReady ? effectiveNowMs : 0));
  const summary = isReady
    ? buildPublicScheduleDirectory(listings, effectiveNowMs)
    : {
        windows: [],
        storeGroups: [],
        distinctStoreCount: 0,
        visibleScheduleCount: 0,
        reservableQuantity: 0,
        futureScheduledQuantity: 0,
        hasActivePickup: false,
        hasUpcomingPickup: false,
      };

  // Selection consistency (M05.1 §3.3): automatically clear stale/expired selection
  const selectedWindow: PublicScheduleWindowItem | undefined =
    (selectedWindowId
      ? summary.windows.find((w) => w.id === selectedWindowId)
      : undefined) ?? summary.windows[0];

  useEffect(() => {
    if (!isReady) return;
    if (selectedWindowId && !summary.windows.some((w) => w.id === selectedWindowId)) {
      setSelectedWindowId(summary.windows[0]?.id ?? null);
    }
  }, [isReady, selectedWindowId, summary.windows]);

  // Countdown target & FlipDigit derivation (preserves existing FlipDigit engine)
  let displayHoursStr = "00";
  let displayMinsStr = "00";
  let displaySecsStr = "00";

  const validConfirmedFallback =
    isReady && propConfirmedNextOpening && propConfirmedNextOpening.timestamp > effectiveNowMs
      ? propConfirmedNextOpening
      : undefined;

  if (simulatedMinutes !== undefined) {
    displayHoursStr = String(Math.floor(simulatedMinutes / 60)).padStart(2, "0");
    displayMinsStr = String(simulatedMinutes % 60).padStart(2, "0");
    displaySecsStr = "00";
  } else if (isReady) {
    if (selectedWindow) {
      if (selectedWindow.startMs > effectiveNowMs) {
        const remSec = Math.max(0, Math.floor((selectedWindow.startMs - effectiveNowMs) / 1000));
        displayHoursStr = String(Math.min(99, Math.floor(remSec / 3600))).padStart(2, "0");
        displayMinsStr = String(Math.floor((remSec % 3600) / 60)).padStart(2, "0");
        displaySecsStr = String(remSec % 60).padStart(2, "0");
      } else if (selectedWindow.endMs > effectiveNowMs) {
        const remSec = Math.max(0, Math.floor((selectedWindow.endMs - effectiveNowMs) / 1000));
        displayHoursStr = String(Math.min(99, Math.floor(remSec / 3600))).padStart(2, "0");
        displayMinsStr = String(Math.floor((remSec % 3600) / 60)).padStart(2, "0");
        displaySecsStr = String(remSec % 60).padStart(2, "0");
      }
    } else if (validConfirmedFallback) {
      const remSec = Math.max(
        0,
        Math.floor((validConfirmedFallback.timestamp - effectiveNowMs) / 1000)
      );
      displayHoursStr = String(Math.min(99, Math.floor(remSec / 3600))).padStart(2, "0");
      displayMinsStr = String(Math.floor((remSec % 3600) / 60)).padStart(2, "0");
      displaySecsStr = String(remSec % 60).padStart(2, "0");
    } else {
      displayHoursStr = String(vnTime.hour).padStart(2, "0");
      displayMinsStr = String(vnTime.minute).padStart(2, "0");
      displaySecsStr = String(getVietnamSecondsOfMinute(effectiveNowMs)).padStart(2, "0");
    }
  }

  const h1 = displayHoursStr[0] ?? "0";
  const h2 = displayHoursStr[1] ?? "0";
  const m1 = displayMinsStr[0] ?? "0";
  const m2 = displayMinsStr[1] ?? "0";
  const s1 = displaySecsStr[0] ?? "0";
  const s2 = displaySecsStr[1] ?? "0";

  // Contextual header & copy (distinguishes currently reservable vs future scheduled stock)
  let headlineLine1 = "Các gian bếp";
  let headlineLine2 = "đang cập nhật lịch.";
  let subheadText =
    "Hiện chưa có khung giờ nhận túi nào được công bố. Bạn có thể quay lại sau ít phút.";
  let featuredLabel = "01 / GIAN BẾP TIẾP THEO";

  if (selectedWindow) {
    const isCustomSelection = Boolean(selectedWindowId && summary.windows[0]?.id !== selectedWindow.id);
    if (selectedWindow.isActivePickup) {
      featuredLabel = isCustomSelection ? "01 / ĐANG CHỌN TẠI QUÁN" : "01 / ĐANG NHẬN TẠI QUÁN";
      headlineLine1 = "Đã đến giờ";
      headlineLine2 = "nhận túi tại quán.";
      if (summary.reservableQuantity > 0 && summary.futureScheduledQuantity > 0) {
        subheadText = `${summary.distinctStoreCount} quán · ${summary.reservableQuantity} phần đang mở giữ · ${summary.futureScheduledQuantity} phần sắp mở theo lịch.`;
      } else if (summary.reservableQuantity > 0) {
        subheadText = `${summary.distinctStoreCount} quán đang trong khung giờ nhận · ${summary.reservableQuantity} phần đang mở giữ.`;
      } else {
        subheadText = `${summary.distinctStoreCount} quán đang mở quầy đón khách đến nhận túi đã đặt.`;
      }
    } else {
      featuredLabel = isCustomSelection ? "01 / KHUNG GIỜ ĐANG CHỌN" : "01 / GIAN BẾP TIẾP THEO";
      headlineLine1 = "Một bữa tối nữa";
      headlineLine2 = "đang đến.";
      if (
        selectedWindow.effectiveAvailability === "opens_later" &&
        selectedWindow.reservationOpensFormatted
      ) {
        subheadText = `Mở giữ đặt lúc ${selectedWindow.reservationOpensFormatted} · Nhận túi ${selectedWindow.startFormatted} – ${selectedWindow.endFormatted} (${selectedWindow.relativeDayLabel}).`;
      } else if (summary.reservableQuantity > 0 && summary.futureScheduledQuantity > 0) {
        subheadText = `${summary.distinctStoreCount} quán · ${summary.reservableQuantity} phần đang mở giữ · ${summary.futureScheduledQuantity} phần sắp mở.`;
      } else if (summary.reservableQuantity > 0) {
        subheadText = `${summary.distinctStoreCount} quán sắp mở nhận · ${summary.reservableQuantity} phần đang mở giữ trước.`;
      } else if (summary.futureScheduledQuantity > 0) {
        subheadText = `${summary.distinctStoreCount} quán sắp mở nhận · ${summary.futureScheduledQuantity} phần sẽ mở giữ theo lịch.`;
      } else {
        subheadText = `${summary.distinctStoreCount} quán đã công bố khung giờ nhận sắp tới.`;
      }
    }
  } else if (validConfirmedFallback) {
    headlineLine1 = "Hẹn bạn ở";
    headlineLine2 = "bữa tối tiếp theo.";
    subheadText = validConfirmedFallback.formattedTime
      ? `Lịch mở giữ kế tiếp lúc ${validConfirmedFallback.formattedTime} ${validConfirmedFallback.formattedDate ?? ""}.`.trim()
      : "Các gian bếp đã hoàn tất ca tối nay và sẽ mở lại ở khung giờ kế tiếp.";
  } else if (isReady && listings.length > 0) {
    headlineLine1 = "Các gian bếp";
    headlineLine2 = "đã khép ca tối nay.";
    subheadText =
      "Tất cả khung giờ nhận hôm nay đã kết thúc. Chưa có lịch mở mới tiếp theo được công bố.";
  }

  if (isStaleCache) {
    subheadText = "Đang hiển thị lịch lưu tạm do kết nối gián đoạn — thông tin có thể đã thay đổi.";
  }

  // Featured CTA behavior strictly follows availability
  let featuredCtaLabel = "Xem chi tiết";
  if (selectedWindow) {
    if (selectedWindow.canReserve) {
      featuredCtaLabel = "Khám phá túi";
    } else if (selectedWindow.effectiveAvailability === "opens_later") {
      featuredCtaLabel = "Xem trước túi";
    } else {
      featuredCtaLabel = "Xem chi tiết";
    }
  }

  // Preserve selected store visibility when collapsing to 3 stores (Section 8)
  let visibleGroups: PublicScheduleStoreGroup[] = summary.storeGroups;
  if (!showAllStores && summary.storeGroups.length > MAX_INITIAL_STORES) {
    const initialSlice = summary.storeGroups.slice(0, MAX_INITIAL_STORES);
    if (
      selectedWindow &&
      !initialSlice.some((g) => g.storeId === selectedWindow.storeId)
    ) {
      const selectedGroup = summary.storeGroups.find(
        (g) => g.storeId === selectedWindow.storeId
      );
      visibleGroups = selectedGroup
        ? [...summary.storeGroups.slice(0, MAX_INITIAL_STORES - 1), selectedGroup]
        : initialSlice;
    } else {
      visibleGroups = initialSlice;
    }
  }

  const hasMoreStores = summary.storeGroups.length > MAX_INITIAL_STORES;

  const sectionRef = useRef<HTMLElement | null>(null);
  const { motionClassName } = useScrollRevealOnce(sectionRef, { threshold: 0.12 });

  const toggleStoreExpand = (storeId: string) => {
    setExpandedStoreIds((prev) => ({ ...prev, [storeId]: !prev[storeId] }));
  };

  const featuredImageSrc =
    selectedWindow?.image &&
    selectedWindow.image.trim() !== "" &&
    !failedImages[selectedWindow.id]
      ? selectedWindow.image
      : null;

  return (
    <section
      ref={sectionRef}
      className={`vnvh-orange-dinner-section is-variant-${variant} ${motionClassName}`.trim()}
      aria-label="Lịch nhận túi và đồng hồ đếm ngược Vừa Ngon Vừa Hời"
      data-testid="orange-dinner-clock"
    >
      {/* Coarse-grained accessible status (never announces per-second ticks) */}
      <div className="sr-only" aria-live="polite">
        {`${headlineLine1} ${headlineLine2} ${selectedWindow ? selectedWindow.storeName : ""}`.trim()}
      </div>

      <div className="vnvh-ticket-layout">
        {/* ORANGE SURFACE: Editorial Header & Signature Flip Clock */}
        <div className="vnvh-ticket-orange-col">
          <div className="vnvh-ticket-eyebrow-row">
            <span className="vnvh-ticket-eyebrow">THE DINNER EDITION</span>
            <span className="vnvh-ticket-timezone">Giờ Việt Nam · GMT+7</span>
          </div>

          <h3 className="vnvh-orange-headline cbt-next-dinner-headline vnvh-m04-reveal-heading">
            <span className="vnvh-headline-line">{headlineLine1}</span>
            <em className="vnvh-headline-italic">{headlineLine2}</em>
          </h3>

          <p className="vnvh-orange-subhead vnvh-m04-reveal-lead">{subheadText}</p>

          {/* Signature Flip Clock directly on Burnt Orange surface */}
          <div className="vnvh-orange-clock-wrap vnvh-ticket-clock-reveal">
            <div className="cbt-split-flap-display">
              <div className="cbt-flap-unit vnvh-flap-unit--cream">
                <div className="cbt-flap-group" aria-label={`Giờ: ${displayHoursStr}`}>
                  <FlipDigit digit={h1} label="Giờ chục" />
                  <FlipDigit digit={h2} label="Giờ đơn vị" />
                </div>
                <span className="cbt-flap-unit-label">GIỜ</span>
              </div>

              <div className="cbt-flap-separator" aria-hidden="true">
                <span className="cbt-colon-dot" />
                <span className="cbt-colon-dot" />
              </div>

              <div className="cbt-flap-unit vnvh-flap-unit--cream">
                <div className="cbt-flap-group" aria-label={`Phút: ${displayMinsStr}`}>
                  <FlipDigit digit={m1} label="Phút chục" />
                  <FlipDigit digit={m2} label="Phút đơn vị" />
                </div>
                <span className="cbt-flap-unit-label">PHÚT</span>
              </div>

              <div className="cbt-flap-separator" aria-hidden="true">
                <span className="cbt-colon-dot" />
                <span className="cbt-colon-dot" />
              </div>

              <div className="cbt-flap-unit vnvh-flap-unit--champagne">
                <div className="cbt-flap-group" aria-label={`Giây: ${displaySecsStr}`}>
                  <FlipDigit digit={s1} label="Giây chục" />
                  <FlipDigit digit={s2} label="Giây đơn vị" />
                </div>
                <span className="cbt-flap-unit-label">GIÂY</span>
              </div>
            </div>
          </div>

          <p className="vnvh-ticket-brand-sign vnvh-ticket-brand-sign--desktop" aria-hidden="true">
            Giữ lại những điều tốt đẹp.
          </p>
        </div>

        {/* CONTINUOUS PAPER-CREAM SURFACE: Featured Store + Price/CTA + Integrated Directory */}
        <div
          className="vnvh-ticket-paper-surface vnvh-ticket-paper-reveal"
          data-testid="dinner-ticket-paper"
        >
          {selectedWindow ? (
            <>
              <div className="vnvh-ticket-featured" data-testid="orange-featured-store">
                <span className="vnvh-ticket-section-label">{featuredLabel}</span>

                <div className="vnvh-ticket-featured-body">
                  {/* LEFT: Authoritative Bag Image (4:5 portrait, or warm brand fallback) */}
                  <div className="vnvh-ticket-thumb-wrap">
                    {featuredImageSrc ? (
                      <img
                        src={featuredImageSrc}
                        alt={selectedWindow.title}
                        className="vnvh-ticket-thumb-img"
                        loading="lazy"
                        onError={() =>
                          setFailedImages((prev) => ({ ...prev, [selectedWindow.id]: true }))
                        }
                      />
                    ) : (
                      <div
                        className="vnvh-ticket-thumb-fallback"
                        data-testid="ticket-thumb-fallback"
                        aria-hidden="true"
                      >
                        <span className="vnvh-ticket-fallback-mark">VNVH</span>
                        <span className="vnvh-ticket-fallback-cat">
                          {CATEGORY_SHORT_LABELS[selectedWindow.category] ?? "Túi tối"}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* RIGHT: Store info, large orange pickup time, availability */}
                  <div className="vnvh-ticket-featured-info">
                    <h4 className="vnvh-ticket-store-title">{selectedWindow.storeName}</h4>
                    <p className="vnvh-ticket-store-meta">
                      {CATEGORY_SHORT_LABELS[selectedWindow.category] ?? "Túi cứu bữa"} ·{" "}
                      {selectedWindow.district}
                    </p>
                    <p className="vnvh-ticket-pickup-time">
                      {selectedWindow.startFormatted} – {selectedWindow.endFormatted}
                    </p>
                    <p className="vnvh-ticket-availability">
                      {selectedWindow.relativeDayLabel} · {selectedWindow.statusLabel}
                    </p>
                  </div>
                </div>

                {/* Perforated Ticket Divider */}
                <div className="vnvh-ticket-perforation" aria-hidden="true" />

                {/* Price on left + Solid Burnt-Orange Pill CTA on right */}
                <div className="vnvh-ticket-price-row">
                  <div className="vnvh-ticket-price-block">
                    <span className="vnvh-ticket-price-value">
                      {formatPrice(selectedWindow.price)}
                    </span>
                    <span className="vnvh-ticket-price-note">Trả tại quán</span>
                  </div>

                  <Link
                    to="/bags/$id"
                    params={{ id: selectedWindow.id }}
                    search={{ from: originRoute }}
                    onClick={() => {
                      trackEvent("hold_bag_click", {
                        bagId: selectedWindow.id,
                        storeName: selectedWindow.storeName,
                      });
                      trackAnalyticsEvent("bag_card_click", {
                        bag_id: selectedWindow.id,
                        store_id: selectedWindow.storeId,
                        entry_point: "dinner_edition",
                      });
                    }}
                    className="vnvh-ticket-cta"
                  >
                    <span>{featuredCtaLabel}</span>
                    <ArrowRight size={16} strokeWidth={2.2} aria-hidden="true" />
                  </Link>
                </div>
              </div>

              <div className="vnvh-ticket-solid-divider" aria-hidden="true" />
            </>
          ) : null}

          {/* Integrated Store Directory inside the same Paper-Cream Surface */}
          <div
            className="vnvh-ticket-directory"
            role="region"
            aria-label="Lịch các gian bếp đối tác"
          >
            <div className="vnvh-ticket-dir-head">
              <h4 className="vnvh-ticket-dir-title">Lịch các gian bếp</h4>
              {summary.distinctStoreCount > 0 && (
                <span className="vnvh-ticket-dir-count" data-testid="orange-dir-summary">
                  {summary.distinctStoreCount} quán · {summary.visibleScheduleCount} khung giờ
                </span>
              )}
            </div>

            {summary.storeGroups.length === 0 ? (
              <div className="vnvh-ticket-empty" data-testid="orange-empty-state">
                <p className="vnvh-ticket-empty-title">
                  {validConfirmedFallback
                    ? `Mở giữ tiếp theo lúc ${validConfirmedFallback.formattedTime ?? ""} ${validConfirmedFallback.formattedDate ?? ""}`.trim()
                    : "Chưa có khung giờ nhận túi nào đang mở"}
                </p>
                <p className="vnvh-ticket-empty-desc">
                  {validConfirmedFallback
                    ? "Các khung giờ trước đó đã kết thúc. Bạn có thể quay lại đúng giờ mở giữ để đặt túi."
                    : "Các gian bếp đối tác chưa công bố lịch mới tiếp theo."}
                </p>
              </div>
            ) : (
              <>
                <div className="vnvh-ticket-store-list" role="list">
                  {visibleGroups.map((group, groupIdx) => {
                    const rep = group.representative;
                    const isMulti = group.windowCount > 1;
                    const isExpanded = Boolean(expandedStoreIds[group.storeId]);
                    const isGroupSelected = group.windows.some((w) => w.id === selectedWindow?.id);
                    const showAllRows = Boolean(expandedRowShowAll[group.storeId]);

                    // Preserve selected pickup-window visibility when collapsing to 4 rows (Section 8)
                    let displayedRows = group.windows;
                    if (!showAllRows && group.windows.length > MAX_INITIAL_STORE_ROWS) {
                      const initialRows = group.windows.slice(0, MAX_INITIAL_STORE_ROWS);
                      if (
                        selectedWindow &&
                        group.windows.some((w) => w.id === selectedWindow.id) &&
                        !initialRows.some((w) => w.id === selectedWindow.id)
                      ) {
                        displayedRows = [
                          ...group.windows.slice(0, MAX_INITIAL_STORE_ROWS - 1),
                          selectedWindow,
                        ];
                      } else {
                        displayedRows = initialRows;
                      }
                    }

                    return (
                      <div
                        key={group.storeId}
                        role="listitem"
                        className={`vnvh-ticket-store-row ${isGroupSelected ? "is-selected" : ""}`}
                        style={{ "--vnvh-stagger-index": Math.min(groupIdx, 5) } as CSSProperties}
                        data-store-id={group.storeId}
                      >
                        <button
                          type="button"
                          className="vnvh-ticket-store-trigger"
                          aria-expanded={isMulti ? isExpanded : undefined}
                          aria-pressed={!isMulti ? isGroupSelected : undefined}
                          onClick={() => {
                            if (isMulti) {
                              toggleStoreExpand(group.storeId);
                            } else {
                              setSelectedWindowId(rep.id);
                            }
                          }}
                        >
                          <div className="vnvh-ticket-time-col">
                            <span className="vnvh-ticket-time-start">{rep.startFormatted}</span>
                            <span className="vnvh-ticket-time-end">– {rep.endFormatted}</span>
                          </div>

                          <div className="vnvh-ticket-v-sep" aria-hidden="true" />

                          <div className="vnvh-ticket-info-col">
                            <div className="vnvh-ticket-name-row">
                              <span className="vnvh-ticket-store-name">{group.storeName}</span>
                              {isMulti && (
                                <span className="vnvh-ticket-window-pill">
                                  {group.windowCount} khung giờ
                                </span>
                              )}
                            </div>
                            <span className="vnvh-ticket-store-sub">
                              {group.district} · {formatCompactVndK(group.minRelevantPriceVnd)} ·{" "}
                              {rep.statusLabel}
                            </span>
                          </div>

                          <ChevronRight
                            size={18}
                            aria-hidden="true"
                            className={`vnvh-ticket-chevron ${isExpanded ? "is-expanded" : ""}`}
                          />
                        </button>

                        {isMulti && isExpanded && (
                          <div
                            className="vnvh-ticket-expanded-panel"
                            data-testid={`store-expanded-${group.storeId}`}
                          >
                            {displayedRows.map((win) => {
                              const isWinSelected = selectedWindow?.id === win.id;
                              return (
                                <button
                                  key={win.id}
                                  type="button"
                                  className={`vnvh-ticket-subrow ${isWinSelected ? "is-selected" : ""}`}
                                  aria-pressed={isWinSelected}
                                  onClick={() => setSelectedWindowId(win.id)}
                                >
                                  <div className="vnvh-ticket-subrow-main">
                                    <span className="vnvh-ticket-subrow-title">{win.title}</span>
                                    <span className="vnvh-ticket-subrow-meta">
                                      {win.startFormatted} – {win.endFormatted} · {win.relativeDayLabel}{" "}
                                      · {win.statusLabel}
                                    </span>
                                  </div>
                                  <span className="vnvh-ticket-subrow-price">
                                    {formatPrice(win.price)}
                                  </span>
                                </button>
                              );
                            })}

                            {group.windows.length > MAX_INITIAL_STORE_ROWS && (
                              <button
                                type="button"
                                className="vnvh-ticket-show-more-rows"
                                onClick={() =>
                                  setExpandedRowShowAll((prev) => ({
                                    ...prev,
                                    [group.storeId]: !prev[group.storeId],
                                  }))
                                }
                              >
                                {showAllRows
                                  ? "Thu gọn danh sách túi"
                                  : `Xem thêm ${group.windows.length - MAX_INITIAL_STORE_ROWS} khung giờ`}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {hasMoreStores && (
                  <button
                    type="button"
                    className="vnvh-ticket-show-all-btn"
                    data-testid="orange-show-all-btn"
                    onClick={() => setShowAllStores((v) => !v)}
                  >
                    {showAllStores
                      ? "Thu gọn danh sách quán"
                      : `Xem tất cả lịch nhận (${summary.storeGroups.length} quán)`}
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        <p className="vnvh-ticket-brand-sign vnvh-ticket-brand-sign--mobile" aria-hidden="true">
          Giữ lại những điều tốt đẹp.
        </p>
      </div>
    </section>
  );
}
