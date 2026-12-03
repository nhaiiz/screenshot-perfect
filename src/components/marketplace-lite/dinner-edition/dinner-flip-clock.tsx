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
      }, 420);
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
        <div className="cbt-digit-glyph" suppressHydrationWarning>
          {curr}
        </div>
      </div>

      <div className="cbt-flip-half cbt-flip-bottom-back">
        <div className="cbt-digit-glyph" suppressHydrationWarning>
          {prev}
        </div>
      </div>

      <div className="cbt-flip-half cbt-flip-top-front">
        <div className="cbt-digit-glyph" suppressHydrationWarning>
          {prev}
        </div>
      </div>

      <div className="cbt-flip-half cbt-flip-bottom-front">
        <div className="cbt-digit-glyph" suppressHydrationWarning>
          {curr}
        </div>
      </div>

      <div className="cbt-flip-hinge-left" />
      <div className="cbt-flip-hinge-right" />
      <div className="cbt-flip-split-line" />
    </div>
  );
}

const CATEGORY_SHORT_LABELS: Record<string, string> = {
  dinner: "Cơm & Món mặn",
  rice: "Cơm nhà",
  bakery: "Bánh nướng",
  vegetarian: "Món chay",
  fresh: "Món chay",
  cafe: "Cà phê & Bánh",
};

function formatCompactVndK(price: number): string {
  if (!Number.isFinite(price) || price <= 0) return "";
  if (price >= 1000) {
    return `Từ ${Math.round(price / 1000)}k`;
  }
  return `Từ ${price.toLocaleString("vi-VN")}đ`;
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
  const [liveNowMs, setLiveNowMs] = useState<number>(() => Date.now());
  const [selectedWindowId, setSelectedWindowId] = useState<string | null>(null);
  const [expandedStoreIds, setExpandedStoreIds] = useState<Record<string, boolean>>({});
  const [showAllStores, setShowAllStores] = useState(false);
  const [expandedRowShowAll, setExpandedRowShowAll] = useState<Record<string, boolean>>({});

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

  const nowMs = externalNowMs ?? liveNowMs;
  const vnTime = getVietnamCurrentMinutes(new Date(nowMs));
  const summary = buildPublicScheduleDirectory(listings, nowMs);

  // Selection consistency (M05.1 §3.3): automatically clear stale/expired selection
  const selectedWindow: PublicScheduleWindowItem | undefined =
    (selectedWindowId
      ? summary.windows.find((w) => w.id === selectedWindowId)
      : undefined) ?? summary.windows[0];

  useEffect(() => {
    if (selectedWindowId && !summary.windows.some((w) => w.id === selectedWindowId)) {
      setSelectedWindowId(summary.windows[0]?.id ?? null);
    }
  }, [selectedWindowId, summary.windows]);

  // Countdown target & FlipDigit derivation (preserves existing FlipDigit engine)
  let mode: "upcoming_countdown" | "active_countdown" | "fallback_countdown" | "live_clock" =
    "live_clock";
  let displayHoursStr = String(
    simulatedMinutes !== undefined ? Math.floor(simulatedMinutes / 60) : vnTime.hour
  ).padStart(2, "0");
  let displayMinsStr = String(
    simulatedMinutes !== undefined ? simulatedMinutes % 60 : vnTime.minute
  ).padStart(2, "0");
  let displaySecsStr = String(
    simulatedMinutes !== undefined ? 0 : getVietnamSecondsOfMinute(nowMs)
  ).padStart(2, "0");

  const validConfirmedFallback =
    propConfirmedNextOpening && propConfirmedNextOpening.timestamp > nowMs
      ? propConfirmedNextOpening
      : undefined;

  if (simulatedMinutes === undefined && selectedWindow) {
    if (selectedWindow.startMs > nowMs) {
      const remSec = Math.max(0, Math.floor((selectedWindow.startMs - nowMs) / 1000));
      mode = "upcoming_countdown";
      displayHoursStr = String(Math.min(99, Math.floor(remSec / 3600))).padStart(2, "0");
      displayMinsStr = String(Math.floor((remSec % 3600) / 60)).padStart(2, "0");
      displaySecsStr = String(remSec % 60).padStart(2, "0");
    } else if (selectedWindow.endMs > nowMs) {
      const remSec = Math.max(0, Math.floor((selectedWindow.endMs - nowMs) / 1000));
      mode = "active_countdown";
      displayHoursStr = String(Math.min(99, Math.floor(remSec / 3600))).padStart(2, "0");
      displayMinsStr = String(Math.floor((remSec % 3600) / 60)).padStart(2, "0");
      displaySecsStr = String(remSec % 60).padStart(2, "0");
    }
  } else if (simulatedMinutes === undefined && validConfirmedFallback) {
    const remSec = Math.max(0, Math.floor((validConfirmedFallback.timestamp - nowMs) / 1000));
    mode = "fallback_countdown";
    displayHoursStr = String(Math.min(99, Math.floor(remSec / 3600))).padStart(2, "0");
    displayMinsStr = String(Math.floor((remSec % 3600) / 60)).padStart(2, "0");
    displaySecsStr = String(remSec % 60).padStart(2, "0");
  }

  const h1 = displayHoursStr[0] ?? "0";
  const h2 = displayHoursStr[1] ?? "0";
  const m1 = displayMinsStr[0] ?? "0";
  const m2 = displayMinsStr[1] ?? "0";
  const s1 = displaySecsStr[0] ?? "0";
  const s2 = displaySecsStr[1] ?? "0";

  // Contextual header & copy (distinguishes pickup countdown vs reservation-opening countdown)
  let statusBadgeText = "Chờ lịch mở mới";
  let headlineText = "Các gian bếp đang cập nhật lịch mới.";
  let subheadText =
    "Hiện chưa có khung giờ nhận túi nào được công bố. Bạn có thể quay lại sau ít phút.";

  if (selectedWindow) {
    if (selectedWindow.isActivePickup) {
      statusBadgeText = "Đang mở nhận tại quán";
      headlineText = "Đã đến giờ nhận túi.";
      subheadText =
        summary.reservableQuantity > 0
          ? `${summary.distinctStoreCount} quán đang trong khung giờ nhận · ${summary.reservableQuantity} phần còn mở giữ.`
          : `${summary.distinctStoreCount} quán đang mở quầy đón khách đến nhận túi đã đặt.`;
    } else {
      statusBadgeText = "Khung giờ nhận sắp tới";
      headlineText = "Bữa tối tiếp theo đang đến.";
      if (
        selectedWindow.effectiveAvailability === "opens_later" &&
        selectedWindow.reservationOpensFormatted
      ) {
        subheadText = `Mở giữ đặt lúc ${selectedWindow.reservationOpensFormatted} · Nhận túi ${selectedWindow.startFormatted} – ${selectedWindow.endFormatted} (${selectedWindow.relativeDayLabel}).`;
      } else {
        subheadText = `${summary.distinctStoreCount} quán sắp mở nhận · ${summary.reservableQuantity} phần ăn sẵn sàng giữ trước.`;
      }
    }
  } else if (validConfirmedFallback) {
    statusBadgeText = "Hẹn bữa tối kế tiếp";
    headlineText = "Hẹn bạn ở bữa tối tiếp theo.";
    subheadText = validConfirmedFallback.formattedTime
      ? `Lịch mở giữ kế tiếp lúc ${validConfirmedFallback.formattedTime} ${validConfirmedFallback.formattedDate ?? ""}.`.trim()
      : "Các gian bếp đã hoàn tất ca tối nay và sẽ mở lại ở khung giờ kế tiếp.";
  } else if (listings.length > 0) {
    statusBadgeText = "Đã khép ca hôm nay";
    headlineText = "Hẹn bạn ở bữa tối tiếp theo.";
    subheadText =
      "Tất cả khung giờ nhận hôm nay đã kết thúc. Lịch mở mới tiếp theo chưa được công bố.";
  }

  if (isStaleCache) {
    subheadText = "Đang hiển thị lịch lưu tạm do kết nối gián đoạn — thông tin có thể đã thay đổi.";
  }

  // Featured CTA behavior strictly follows availability
  let featuredCtaLabel = "Xem thông tin túi";
  if (selectedWindow) {
    if (selectedWindow.canReserve) {
      featuredCtaLabel = "Xem thực đơn & Giữ túi";
    } else if (selectedWindow.effectiveAvailability === "opens_later") {
      featuredCtaLabel = "Xem trước túi sắp mở";
    } else {
      featuredCtaLabel = "Xem chi tiết khung giờ";
    }
  }

  // Deterministic directory slice (max 3 stores initially, never hide selected store if expanded/active)
  const visibleGroups: PublicScheduleStoreGroup[] = showAllStores
    ? summary.storeGroups
    : summary.storeGroups.slice(0, MAX_INITIAL_STORES);

  const hasMoreStores = summary.storeGroups.length > MAX_INITIAL_STORES;

  const sectionRef = useRef<HTMLElement | null>(null);
  const { motionClassName } = useScrollRevealOnce(sectionRef, { threshold: 0.12 });

  const toggleStoreExpand = (storeId: string) => {
    setExpandedStoreIds((prev) => ({ ...prev, [storeId]: !prev[storeId] }));
  };

  return (
    <section
      ref={sectionRef}
      className={`vnvh-orange-dinner-section is-variant-${variant} ${motionClassName}`.trim()}
      aria-label="Lịch nhận túi và đồng hồ đếm ngược Vừa Ngon Vừa Hời"
      data-testid="orange-dinner-clock"
    >
      <div className="vnvh-orange-deco-layer" aria-hidden="true">
        <div className="vnvh-orange-deco-ring" />
        <div className="vnvh-orange-deco-ring vnvh-orange-deco-ring--sm" />
      </div>

      <div className="sr-only" aria-live="polite" suppressHydrationWarning>
        {mode === "live_clock"
          ? `Giờ Sài Gòn: ${displayHoursStr}:${displayMinsStr}:${displaySecsStr}. ${headlineText}`
          : `Đếm ngược: ${displayHoursStr} giờ ${displayMinsStr} phút ${displaySecsStr} giây. ${selectedWindow?.storeName ?? ""}`}
      </div>

      <div className="vnvh-orange-inner">
        {/* LEFT COLUMN: Header, Signature Flip Clock, Featured Store Card */}
        <div className="vnvh-orange-left-col">
          <div className="vnvh-orange-meta-row">
            <span className="vnvh-orange-status-pill">
              <span
                className={`vnvh-orange-status-dot ${
                  mode === "active_countdown" ? "is-live" : ""
                }`}
                aria-hidden="true"
              />
              <span>{statusBadgeText}</span>
            </span>
            <span>Giờ Việt Nam · GMT+7</span>
          </div>

          <h3 className="vnvh-orange-headline cbt-next-dinner-headline vnvh-m04-reveal-heading">
            {headlineText}
          </h3>
          <p className="vnvh-orange-subhead vnvh-m04-reveal-lead">{subheadText}</p>

          {/* Signature Flip Clock directly on orange surface */}
          <div className="vnvh-orange-clock-wrap vnvh-m04-reveal-block">
            <div className="cbt-split-flap-display">
              <div className="cbt-flap-unit vnvh-flap-unit--dark">
                <div
                  className="cbt-flap-group"
                  aria-label={`Giờ: ${displayHoursStr}`}
                  suppressHydrationWarning
                >
                  <FlipDigit digit={h1} label="Giờ chục" />
                  <FlipDigit digit={h2} label="Giờ đơn vị" />
                </div>
                <span className="cbt-flap-unit-label">GIỜ</span>
              </div>

              <div className="cbt-flap-separator" aria-hidden="true">
                <span className="cbt-colon-dot" />
                <span className="cbt-colon-dot" />
              </div>

              <div className="cbt-flap-unit vnvh-flap-unit--dark">
                <div
                  className="cbt-flap-group"
                  aria-label={`Phút: ${displayMinsStr}`}
                  suppressHydrationWarning
                >
                  <FlipDigit digit={m1} label="Phút chục" />
                  <FlipDigit digit={m2} label="Phút đơn vị" />
                </div>
                <span className="cbt-flap-unit-label">PHÚT</span>
              </div>

              <div className="cbt-flap-separator" aria-hidden="true">
                <span className="cbt-colon-dot" />
                <span className="cbt-colon-dot" />
              </div>

              <div className="cbt-flap-unit vnvh-flap-unit--ivory">
                <div
                  className="cbt-flap-group"
                  aria-label={`Giây: ${displaySecsStr}`}
                  suppressHydrationWarning
                >
                  <FlipDigit digit={s1} label="Giây chục" />
                  <FlipDigit digit={s2} label="Giây đơn vị" />
                </div>
                <span className="cbt-flap-unit-label">GIÂY</span>
              </div>
            </div>
          </div>

          {/* White Featured Store Ticket Card */}
          {selectedWindow && (
            <article
              className="vnvh-orange-featured-card"
              data-testid="orange-featured-store"
              aria-label={`Quán nổi bật: ${selectedWindow.storeName}`}
            >
              <div className="vnvh-featured-top-row">
                <div>
                  <span className="vnvh-featured-kicker">
                    {selectedWindow.isActivePickup ? "ĐANG NHẬN TẠI QUÁN" : "CA TIẾP THEO"} ·{" "}
                    {CATEGORY_SHORT_LABELS[selectedWindow.category] ?? "Túi cứu bữa"}
                  </span>
                  <h4 className="vnvh-featured-store">{selectedWindow.storeName}</h4>
                </div>
                <div className="vnvh-featured-time-col">
                  <span className="vnvh-featured-time-big">{selectedWindow.startFormatted}</span>
                  <span className="vnvh-featured-time-end">
                    đến {selectedWindow.endFormatted} · {selectedWindow.relativeDayLabel}
                  </span>
                </div>
              </div>

              <div className="vnvh-featured-meta-line">
                <span>
                  {selectedWindow.district} · {selectedWindow.statusLabel}
                </span>
                <span className="vnvh-featured-price">
                  {formatPrice(selectedWindow.price)}
                </span>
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
                className="vnvh-featured-cta"
              >
                <span>{featuredCtaLabel}</span>
                <span className="vnvh-featured-cta-circle" aria-hidden="true">
                  <ArrowRight size={16} strokeWidth={2.3} />
                </span>
              </Link>
            </article>
          )}
        </div>

        {/* RIGHT COLUMN: Compact Grouped Store Directory */}
        <div
          className="vnvh-orange-right-col"
          role="region"
          aria-label="Lịch nhận theo quán đối tác"
        >
          <div className="vnvh-orange-dir-head">
            <h4 className="vnvh-orange-dir-title">Lịch nhận theo quán</h4>
            {summary.distinctStoreCount > 0 && (
              <span className="vnvh-orange-dir-count" data-testid="orange-dir-summary">
                {summary.distinctStoreCount} quán · {summary.visibleScheduleCount} khung giờ
              </span>
            )}
          </div>

          {summary.storeGroups.length === 0 ? (
            <div className="vnvh-orange-empty-card" data-testid="orange-empty-state">
              <p className="vnvh-orange-empty-title">
                {validConfirmedFallback
                  ? `Mở giữ tiếp theo lúc ${validConfirmedFallback.formattedTime ?? ""} ${validConfirmedFallback.formattedDate ?? ""}`.trim()
                  : "Chưa có khung giờ nhận túi nào đang mở"}
              </p>
              <p className="vnvh-orange-empty-desc">
                {validConfirmedFallback
                  ? "Các khung giờ trước đó đã kết thúc. Bạn có thể quay lại đúng giờ mở giữ để đặt túi."
                  : "Các gian bếp đối tác chưa công bố lịch mới tiếp theo."}
              </p>
            </div>
          ) : (
            <>
              <div className="vnvh-orange-store-list" role="list">
                {visibleGroups.map((group, groupIdx) => {
                  const rep = group.representative;
                  const isMulti = group.windowCount > 1;
                  const isExpanded = Boolean(expandedStoreIds[group.storeId]);
                  const isGroupSelected = group.windows.some((w) => w.id === selectedWindow?.id);
                  const showAllRows = Boolean(expandedRowShowAll[group.storeId]);
                  const displayedRows = showAllRows
                    ? group.windows
                    : group.windows.slice(0, MAX_INITIAL_STORE_ROWS);

                  return (
                    <div
                      key={group.storeId}
                      role="listitem"
                      className={`vnvh-orange-store-card ${isGroupSelected ? "is-selected" : ""}`}
                      style={{ "--vnvh-stagger-index": Math.min(groupIdx, 5) } as CSSProperties}
                      data-store-id={group.storeId}
                    >
                      <button
                        type="button"
                        className="vnvh-orange-store-trigger"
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
                        <div className="vnvh-store-time-col">
                          <span className="vnvh-store-time-start">{rep.startFormatted}</span>
                          <span className="vnvh-store-time-end">– {rep.endFormatted}</span>
                        </div>

                        <div className="vnvh-store-v-sep" aria-hidden="true" />

                        <div className="vnvh-store-info-col">
                          <div className="vnvh-store-name-row">
                            <span className="vnvh-store-name">{group.storeName}</span>
                            {isMulti && (
                              <span className="vnvh-store-window-pill">
                                {group.windowCount} khung giờ
                              </span>
                            )}
                          </div>
                          <span className="vnvh-store-sub">
                            {group.district} · {formatCompactVndK(group.minRelevantPriceVnd)} ·{" "}
                            {rep.statusLabel}
                          </span>
                        </div>

                        <ChevronRight
                          size={18}
                          aria-hidden="true"
                          className={`vnvh-store-chevron ${isExpanded ? "is-expanded" : ""}`}
                        />
                      </button>

                      {isMulti && isExpanded && (
                        <div
                          className="vnvh-store-expanded-panel"
                          data-testid={`store-expanded-${group.storeId}`}
                        >
                          {displayedRows.map((win) => {
                            const isWinSelected = selectedWindow?.id === win.id;
                            return (
                              <button
                                key={win.id}
                                type="button"
                                onClick={() => setSelectedWindowId(win.id)}
                                className={`vnvh-store-subrow ${isWinSelected ? "is-selected" : ""}`}
                                aria-pressed={isWinSelected}
                              >
                                <div className="vnvh-store-subrow-left">
                                  <span className="vnvh-store-subrow-title">{win.title}</span>
                                  <span className="vnvh-store-subrow-meta">
                                    {win.startFormatted} – {win.endFormatted} ({win.relativeDayLabel})
                                  </span>
                                </div>
                                <div className="vnvh-store-subrow-right">
                                  <span className="vnvh-store-subrow-price">
                                    {formatPrice(win.price)}
                                  </span>
                                  <span className="vnvh-store-subrow-status">
                                    {win.statusLabel}
                                  </span>
                                </div>
                              </button>
                            );
                          })}

                          {group.windows.length > MAX_INITIAL_STORE_ROWS && (
                            <button
                              type="button"
                              className="vnvh-orange-show-more-rows-btn"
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
                  className="vnvh-orange-show-all-btn"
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
    </section>
  );
}
