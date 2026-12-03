import { useState, useEffect, useRef } from "react";
import { Link } from "@tanstack/react-router";
import { useScrollRevealOnce } from "@/lib/marketplace/scroll-motion";
import { ArrowRight, ArrowUpRight, Bell, Clock, X } from "lucide-react";
import type { Listing } from "@/lib/marketplace/catalog";
import { formatVietnamTime } from "@/lib/marketplace/checkout";
import {
  getVietnamCurrentMinutes,
  evaluateNextDinnerSchedule,
  formatVietnamRelativeDayLabel,
  type ScheduleItemInput,
  type ConfirmedNextOpeningSchedule,
} from "@/lib/marketplace/pickup-window";
import { trackEvent } from "@/lib/marketplace/events";
import { trackAnalyticsEvent } from "@/lib/analytics/posthog";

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
  rice: "Cơm nhà",
  bakery: "Bánh nướng",
  vegetarian: "Món chay",
  fresh: "Món chay",
  cafe: "Cà phê",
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
  confirmedNextOpening?: ConfirmedNextOpeningSchedule;
}

export function DinnerFlipClock({
  listings,
  variant = "forest",
  simulatedMinutes,
  confirmedNextOpening: propConfirmedNextOpening,
}: DinnerFlipClockProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [selectedRowId, setSelectedRowId] = useState<string | null>(null);
  const [showReminderModal, setShowReminderModal] = useState(false);

  useEffect(() => {
    const handleUpdate = () => {
      setNowMs(Date.now());
    };

    handleUpdate();
    const timer = setInterval(handleUpdate, 1000);

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        handleUpdate();
      }
    };
    const handleFocus = () => {
      handleUpdate();
    };

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("focus", handleFocus);

    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("focus", handleFocus);
    };
  }, []);

  const vnTime = getVietnamCurrentMinutes(new Date(nowMs));

  useEffect(() => {
    if (!showReminderModal) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowReminderModal(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [showReminderModal]);

  const simMinutes = simulatedMinutes;
  const reservationOpenByListingId = new Map<string, string>();
  const listingById = new Map<string, Listing>(listings.map((item) => [item.id, item]));

  const partnerSchedules: ScheduleItemInput[] = listings.flatMap((listing) => {
    const schedule = listing.schedule;
    if (!schedule) return [];
    const starts = new Date(schedule.pickupStartsAt);
    const ends = new Date(schedule.pickupEndsAt);
    const time = (date: Date) => {
      const clock = getVietnamCurrentMinutes(date);
      return `${String(clock.hour).padStart(2, "0")}:${String(clock.minute).padStart(2, "0")}`;
    };
    if (schedule.reservationOpensAt) {
      const formattedOpen = formatVietnamTime(schedule.reservationOpensAt);
      if (formattedOpen) reservationOpenByListingId.set(listing.id, formattedOpen);
    }
    return [
      {
        id: listing.id,
        store: listing.store,
        district: listing.district,
        timeWindow: `${time(starts)} – ${time(ends)}`,
        stock: listing.stock,
        availability: schedule.availability,
        reservationOpensTimestamp: schedule.reservationOpensAt
          ? Date.parse(schedule.reservationOpensAt)
          : undefined,
        reservationClosesTimestamp: schedule.reservationClosesAt
          ? Date.parse(schedule.reservationClosesAt)
          : undefined,
        serviceDate: schedule.serviceDate,
        openingTimestamp: starts.getTime(),
        closingTimestamp: ends.getTime(),
      },
    ];
  });

  const evalRes = evaluateNextDinnerSchedule(partnerSchedules, simMinutes ?? new Date(nowMs), {
    confirmedNextOpening: propConfirmedNextOpening,
  });

  // Determine which partner row is currently focused on the clock
  const defaultActiveItem =
    (evalRes.primaryAction.bagId
      ? evalRes.items.find((item) => item.id === evalRes.primaryAction.bagId)
      : undefined) ?? evalRes.items[0];
  const activeItem =
    (selectedRowId ? evalRes.items.find((item) => item.id === selectedRowId) : undefined) ??
    defaultActiveItem;
  const activeIndex = activeItem ? evalRes.items.findIndex((i) => i.id === activeItem.id) : -1;
  const activeListing = activeItem ? listingById.get(activeItem.id) : undefined;

  const storeShiftCountMap = new Map<string, number>();
  for (const item of evalRes.items) {
    storeShiftCountMap.set(item.store, (storeShiftCountMap.get(item.store) ?? 0) + 1);
  }

  const maxDiscountPct = listings.reduce((max, item) => {
    if (item.originalPrice > 0 && item.price < item.originalPrice) {
      const pct = Math.round(((item.originalPrice - item.price) / item.originalPrice) * 100);
      return Math.max(max, pct);
    }
    return max;
  }, 0);

  // Derive 3-unit clock (HH : MM : SS) strictly matched to activeItem or live time
  const effectiveHour = simMinutes !== undefined ? Math.floor(simMinutes / 60) : vnTime.hour;
  const effectiveMinute = simMinutes !== undefined ? simMinutes % 60 : vnTime.minute;
  const liveSec = simMinutes !== undefined ? 0 : getVietnamSecondsOfMinute(nowMs);

  let mode: "upcoming_countdown" | "active_countdown" | "fallback_countdown" | "live_clock" =
    "live_clock";
  let displayHoursStr = String(effectiveHour).padStart(2, "0");
  let displayMinsStr = String(effectiveMinute).padStart(2, "0");
  let displaySecsStr = String(liveSec).padStart(2, "0");

  if (simMinutes === undefined && activeItem) {
    if (activeItem.openingTimestamp > nowMs) {
      const remSec = Math.max(0, Math.floor((activeItem.openingTimestamp - nowMs) / 1000));
      mode = "upcoming_countdown";
      displayHoursStr = String(Math.min(99, Math.floor(remSec / 3600))).padStart(2, "0");
      displayMinsStr = String(Math.floor((remSec % 3600) / 60)).padStart(2, "0");
      displaySecsStr = String(remSec % 60).padStart(2, "0");
    } else if (activeItem.closingTimestamp > nowMs) {
      const remSec = Math.max(0, Math.floor((activeItem.closingTimestamp - nowMs) / 1000));
      mode = "active_countdown";
      displayHoursStr = String(Math.min(99, Math.floor(remSec / 3600))).padStart(2, "0");
      displayMinsStr = String(Math.floor((remSec % 3600) / 60)).padStart(2, "0");
      displaySecsStr = String(remSec % 60).padStart(2, "0");
    }
  } else if (activeItem && simMinutes !== undefined) {
    if (activeItem.state === "upcoming" && activeItem.parsedWindow) {
      let diffMin = activeItem.parsedWindow.startTotalMinutes - simMinutes;
      if (diffMin < 0) diffMin += 1440;
      mode = "upcoming_countdown";
      displayHoursStr = String(Math.min(99, Math.floor(diffMin / 60))).padStart(2, "0");
      displayMinsStr = String(diffMin % 60).padStart(2, "0");
      displaySecsStr = "00";
    } else if (activeItem.state === "active" && activeItem.parsedWindow) {
      let diffMin = activeItem.parsedWindow.endTotalMinutes - simMinutes;
      if (diffMin < 0) diffMin += 1440;
      mode = "active_countdown";
      displayHoursStr = String(Math.min(99, Math.floor(diffMin / 60))).padStart(2, "0");
      displayMinsStr = String(diffMin % 60).padStart(2, "0");
      displaySecsStr = "00";
    }
  } else if (evalRes.displayMode === "countdown" && evalRes.countdown) {
    mode = "fallback_countdown";
    displayHoursStr = String(evalRes.countdown.hours).padStart(2, "0");
    displayMinsStr = String(evalRes.countdown.minutes).padStart(2, "0");
    displaySecsStr = String(Math.max(0, 59 - liveSec)).padStart(2, "0");
  }

  const h1 = displayHoursStr[0] ?? "0";
  const h2 = displayHoursStr[1] ?? "0";
  const m1 = displayMinsStr[0] ?? "0";
  const m2 = displayMinsStr[1] ?? "0";
  const s1 = displaySecsStr[0] ?? "0";
  const s2 = displaySecsStr[1] ?? "0";

  const activeDayLabel = activeItem
    ? formatVietnamRelativeDayLabel(activeItem.openingTimestamp, nowMs)
    : evalRes.countdown?.targetDateFormatted ?? "hôm nay";

  const activeCategoryLabel = activeListing
    ? CATEGORY_SHORT_LABELS[activeListing.category] ?? "Túi cứu bữa"
    : "Túi cứu bữa";
  const activeShiftBadge =
    activeItem && activeIndex >= 0
      ? (storeShiftCountMap.get(activeItem.store) ?? 0) > 1
        ? `Ca ${activeIndex + 1} · ${activeCategoryLabel}`
        : activeCategoryLabel
      : activeCategoryLabel;
  const activePriceLabel = activeListing ? formatCompactVndK(activeListing.price) : "";

  const statusBadgeText =
    mode === "active_countdown"
      ? "Đang mở nhận tại quán"
      : mode === "upcoming_countdown"
        ? "Chờ ca mở nhận"
        : evalRes.stateBadge;

  const isStatusLive = mode === "active_countdown";
  const isStatusUpcoming = mode === "upcoming_countdown" || mode === "fallback_countdown";

  const headlineSubtext =
    evalRes.totalStock > 0
      ? maxDiscountPct > 0
        ? `${evalRes.totalStock} phần ăn cứu bữa sẵn sàng · Tiết kiệm đến ${maxDiscountPct}%.`
        : `${evalRes.totalStock} phần ăn cứu bữa sẵn sàng cho ca tối nay.`
      : evalRes.subhead;

  const reminderTimeLabel =
    activeItem && activeItem.state !== "ended"
      ? activeItem.startFormatted
      : evalRes.countdown?.targetTimeFormatted;

  const reminderButtonLabel = reminderTimeLabel
    ? `Nhắc tôi lúc ${reminderTimeLabel}`
    : "Nhắc lịch mở ca";

  const handleReminderClick = (e: React.MouseEvent) => {
    e.preventDefault();

    const targetStoreName = activeItem?.store ?? evalRes.countdown?.targetStore ?? null;
    const targetTs = activeItem?.openingTimestamp ?? evalRes.countdown?.targetTimestamp ?? null;
    const nextOpeningIso = targetTs ? new Date(targetTs).toISOString() : null;

    trackEvent(
      "reminder_click",
      {
        placement: "next_dinner_timetable",
        route: typeof window !== "undefined" ? window.location.pathname || "/" : "/",
        clock_mode: mode === "live_clock" ? "live_clock" : "countdown",
        target_time: reminderTimeLabel ?? null,
        target_store: targetStoreName,
        target_timestamp: targetTs,
        next_opening_at: nextOpeningIso,
        schedule_id: targetStoreName
          ? `sched_${targetStoreName.replace(/\s+/g, "_").toLowerCase()}`
          : null,
        source: typeof document !== "undefined" && document.referrer ? document.referrer : "direct",
        has_active_window: evalRes.activeCount > 0,
      },
      {
        dedupeKey: `reminder_click_${Date.now()}`,
      },
    );

    const activeListing = activeItem ? listingById.get(activeItem.id) : undefined;
    trackAnalyticsEvent("reminder_click", {
      placement: "next_dinner_timetable",
      clock_mode: mode === "live_clock" ? "live_clock" : "countdown",
      ...(activeListing?.storeId ? { store_id: activeListing.storeId } : {}),
    });

    setShowReminderModal(true);
  };

  const clockSectionRef = useRef<HTMLElement | null>(null);
  const { motionClassName: clockMotionClass } = useScrollRevealOnce(clockSectionRef, {
    threshold: 0.14,
  });

  return (
    <section
      ref={clockSectionRef}
      className={`cbt-flip-clock-bar cbt-next-dinner-section is-variant-${variant} ${clockMotionClass}`.trim()}
      aria-label="Khung giờ hoạt động và lịch mở nhận Vừa Ngon Vừa Hời"
    >
      <div className="sr-only" aria-live="polite">
        {mode === "live_clock"
          ? `Giờ Sài Gòn: ${displayHoursStr}:${displayMinsStr}:${displaySecsStr}. ${evalRes.headline}`
          : `Thời gian còn lại: ${displayHoursStr} giờ ${displayMinsStr} phút ${displaySecsStr} giây. ${activeItem?.store ?? ""}`}
      </div>

      <div className="cbt-next-dinner-card">
        <div className="cbt-flip-clock-inner cbt-next-dinner-container">
          {/* LEFT COLUMN: Status Pill, Dynamic Headline, Interactive 3-Unit Light Flip Clock & CTAs */}
          <div className="cbt-next-dinner-main">
            <div className="cbt-next-dinner-meta-row">
              <div className="cbt-next-dinner-badge">
                <span
                  className={`cbt-clock-pulse-dot ${
                    isStatusLive ? "is-live" : isStatusUpcoming ? "is-upcoming" : "is-standby"
                  }`}
                  aria-hidden="true"
                />
                <span>{statusBadgeText}</span>
              </div>
              <span className="cbt-next-dinner-timezone">Giờ Việt Nam · GMT+7</span>
            </div>

            <h3 className="cbt-next-dinner-headline vnvh-m04-reveal-heading">
              {activeItem && mode === "upcoming_countdown" ? (
                <>
                  Bữa tối tiếp theo mở nhận lúc{" "}
                  <span className="cbt-headline-accent-time">{activeItem.startFormatted}</span>{" "}
                  {activeDayLabel} tại {activeItem.store}.
                </>
              ) : activeItem && mode === "active_countdown" ? (
                <>
                  Đang mở nhận đến{" "}
                  <span className="cbt-headline-accent-time">{activeItem.endFormatted}</span>{" "}
                  {activeDayLabel} tại {activeItem.store}.
                </>
              ) : (
                evalRes.headline
              )}
            </h3>

            <p className="cbt-next-dinner-subhead vnvh-m04-reveal-lead">{headlineSubtext}</p>

            {/* Horizontal Compact Light Flip Clock + Selected Kitchen Mini Summary */}
            <div className="cbt-next-dinner-clock-block vnvh-m04-reveal-block">
              <div className="cbt-clock-instrument-wrap">
                <div className="cbt-split-flap-display">
                  {/* GIỜ */}
                  <div className="cbt-flap-unit">
                    <div
                      className="cbt-flap-group"
                      aria-label={
                        mode === "live_clock"
                          ? `Giờ hiện tại: ${displayHoursStr}`
                          : `Giờ còn lại: ${displayHoursStr}`
                      }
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

                  {/* PHÚT */}
                  <div className="cbt-flap-unit">
                    <div
                      className="cbt-flap-group"
                      aria-label={
                        mode === "live_clock"
                          ? `Phút hiện tại: ${displayMinsStr}`
                          : `Phút còn lại: ${displayMinsStr}`
                      }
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

                  {/* GIÂY */}
                  <div className="cbt-flap-unit">
                    <div
                      className="cbt-flap-group"
                      aria-label={
                        mode === "live_clock"
                          ? `Giây hiện tại: ${displaySecsStr}`
                          : `Giây còn lại: ${displaySecsStr}`
                      }
                    >
                      <FlipDigit digit={s1} label="Giây chục" />
                      <FlipDigit digit={s2} label="Giây đơn vị" />
                    </div>
                    <span className="cbt-flap-unit-label">GIÂY</span>
                  </div>
                </div>

                {activeItem && (
                  <>
                    <div className="cbt-clock-tray-divider" aria-hidden="true" />
                    <div className="cbt-clock-caption">
                      <span className="cbt-clock-store-title">{activeItem.store}</span>
                      <span className="cbt-clock-shift-pill">{activeShiftBadge}</span>
                      <span className="cbt-clock-caption-window">
                        Nhận lúc {activeItem.timeWindow}
                      </span>
                      <span className="cbt-clock-caption-detail">
                        {activeItem.district}
                        {activePriceLabel ? ` · ${activePriceLabel}` : ""}
                      </span>
                    </div>
                  </>
                )}
              </div>
            </div>

            <div className="cbt-next-dinner-cta-bar">
              {activeItem ? (
                <Link
                  to="/bags/$id"
                  params={{ id: activeItem.id }}
                  onClick={() => {
                    trackEvent("hold_bag_click", {
                      bagId: activeItem.id,
                      storeName: activeItem.store,
                      remainingMinutes: activeItem.remainingMinutes,
                    });
                  }}
                  className="cbt-next-dinner-btn-primary"
                >
                  <span>Xem thực đơn {activeItem.store}</span>
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
              ) : (
                <Link
                  to="/explore"
                  onClick={() =>
                    trackAnalyticsEvent("explore_cta_click", { entry_point: "flip_clock" })
                  }
                  className="cbt-next-dinner-btn-primary"
                >
                  <span>{evalRes.primaryAction.label}</span>
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
              )}

              {evalRes.operationalState !== "after_pickup" && (
                <Link
                  to="/explore"
                  onClick={() =>
                    trackAnalyticsEvent("explore_cta_click", { entry_point: "flip_clock" })
                  }
                  className="cbt-next-dinner-link-catalog"
                  aria-label="Khám phá toàn bộ túi trên sàn"
                >
                  <span>Xem toàn bộ túi hôm nay →</span>
                </Link>
              )}
            </div>
          </div>

          {/* RIGHT COLUMN: Selectable Partner Schedule Rows Synced with Flip Clock */}
          <div
            className="cbt-editorial-directory"
            role="region"
            aria-label="Lịch nhận theo quán đối tác"
          >
            <div className="cbt-directory-header">
              <h4 className="cbt-directory-title">Lịch nhận theo quán</h4>
              <span className="cbt-directory-meta">
                {evalRes.items.length > 0
                  ? `${evalRes.items.length} ca · ${evalRes.totalStock} túi`
                  : "Đang cập nhật lịch"}
              </span>
            </div>

            {evalRes.items.length === 0 ? (
              <p className="py-6 text-sm text-[#54625E]">
                Các gian bếp đối tác chưa công bố khung giờ nhận cho ca này.
              </p>
            ) : (
              <div
                className="cbt-directory-list"
                role="listbox"
                aria-label="Chọn quán để xem đồng hồ đếm ngược đến giờ nhận"
              >
                {evalRes.items.map((item, idx) => {
                  const isSelected = activeItem?.id === item.id;
                  const rowListing = listingById.get(item.id);
                  const rowCatLabel = rowListing
                    ? CATEGORY_SHORT_LABELS[rowListing.category] ?? "Túi cứu bữa"
                    : "Túi cứu bữa";
                  const rowShiftLabel =
                    (storeShiftCountMap.get(item.store) ?? 0) > 1
                      ? `Ca ${idx + 1} · ${rowCatLabel}`
                      : rowCatLabel;
                  const rowPriceLabel = rowListing ? formatCompactVndK(rowListing.price) : "";
                  const resOpenTime = reservationOpenByListingId.get(item.id);
                  const eff = item.effectiveAvailability;
                  const isUrgentLowStock =
                    item.stock > 0 && item.stock <= 2 && (eff === "open" || eff === "opens_later" || item.state !== "ended");

                  let rowStatusNode;
                  if (eff === "sold_out" || (eff !== "closed" && item.stock <= 0)) {
                    rowStatusNode = (
                      <span className="cbt-dir-status-text is-ended-subtle">
                        {item.state === "active" ? "Đang nhận · Đã hết" : "Đã hết túi"}
                      </span>
                    );
                  } else if (eff === "paused") {
                    rowStatusNode = (
                      <span className="cbt-dir-status-text is-upcoming">Tạm ngưng</span>
                    );
                  } else if (eff === "closed") {
                    if (item.state === "active") {
                      rowStatusNode = (
                        <span className="cbt-dir-status-text is-active">
                          <span className="cbt-status-pulse-dot" aria-hidden="true" />
                          <span>Đang nhận túi</span>
                        </span>
                      );
                    } else if (item.state === "upcoming") {
                      rowStatusNode = (
                        <span className="cbt-dir-status-text is-upcoming">Hết giờ đặt</span>
                      );
                    } else {
                      rowStatusNode = (
                        <span className="cbt-dir-status-text is-ended-subtle">Đã kết thúc</span>
                      );
                    }
                  } else if (eff === "opens_later") {
                    rowStatusNode = (
                      <span className="cbt-dir-status-text is-upcoming">
                        {resOpenTime ? `Mở giữ ${resOpenTime}` : item.statusText}
                      </span>
                    );
                  } else if (isUrgentLowStock) {
                    rowStatusNode = (
                      <span className="cbt-dir-status-text is-urgent">
                        <span className="cbt-status-pulse-dot is-urgent-dot" aria-hidden="true" />
                        <span>Sắp hết · {item.stock} túi</span>
                      </span>
                    );
                  } else if (eff === "open" || item.state === "active") {
                    rowStatusNode = (
                      <span className="cbt-dir-status-text is-active">
                        <span className="cbt-status-pulse-dot" aria-hidden="true" />
                        <span>Còn {item.stock} túi</span>
                      </span>
                    );
                  } else {
                    rowStatusNode = (
                      <span className="cbt-dir-status-text is-upcoming">{item.statusText}</span>
                    );
                  }

                  return (
                    <div
                      key={item.id}
                      data-active={isSelected ? "true" : "false"}
                      className={`cbt-directory-row-wrap is-state-${item.state}`}
                    >
                      <button
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => {
                          setSelectedRowId(item.id);
                          if (rowListing?.storeId) {
                            trackAnalyticsEvent("store_select", {
                              store_id: rowListing.storeId,
                              entry_point: "timetable",
                            });
                          }
                          trackEvent("shop_row_click", {
                            storeName: item.store,
                            district: item.district,
                            timeWindow: item.timeWindow,
                            listingId: item.id,
                            currentState: item.state,
                          });
                        }}
                        className="cbt-directory-row-btn"
                        aria-label={`Chọn ${item.store}, khung giờ nhận ${item.timeWindow}, để xem đồng hồ đếm ngược`}
                      >
                        <div className="cbt-directory-col-time">
                          <Clock size={13} aria-hidden="true" className="cbt-dir-time-icon" />
                          <span className="cbt-dir-time-text">{item.timeWindow}</span>
                        </div>

                        <div className="cbt-directory-col-store">
                          <div className="cbt-dir-store-head">
                            <span className="cbt-dir-store-name">{item.store}</span>
                            <span className="cbt-dir-shift-tag">{rowShiftLabel}</span>
                          </div>
                          <span className="cbt-dir-district">
                            {item.district}
                            {rowPriceLabel ? ` · ${rowPriceLabel}` : ""}
                          </span>
                        </div>

                        <div className="cbt-directory-col-status">{rowStatusNode}</div>
                      </button>

                      <Link
                        to="/bags/$id"
                        params={{ id: item.id }}
                        onClick={() =>
                          trackAnalyticsEvent("bag_card_click", {
                            bag_id: item.id,
                            ...(rowListing?.storeId ? { store_id: rowListing.storeId } : {}),
                            ...(rowListing?.category ? { category: rowListing.category } : {}),
                            entry_point: "timetable",
                          })
                        }
                        className="cbt-dir-row-link"
                        aria-label={`Mở trang túi phần ăn của ${item.store}`}
                        title={`Xem túi tại ${item.store}`}
                      >
                        <ArrowUpRight size={15} className="cbt-dir-row-arrow" aria-hidden="true" />
                      </Link>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="cbt-directory-footer-area">
              <div className="cbt-directory-footer-note">
                <span className="cbt-note-icon" aria-hidden="true">
                  ✦
                </span>
                <span>
                  Khung giờ nhận túi do từng bếp đối tác xác nhận theo ca đóng quầy thực tế.
                </span>
              </div>

              <div className="cbt-directory-reminder-wrap">
                <button
                  type="button"
                  onClick={handleReminderClick}
                  className="cbt-reminder-cta-btn"
                  aria-label={reminderButtonLabel}
                  aria-haspopup="dialog"
                  aria-expanded={showReminderModal}
                >
                  <Bell size={13} aria-hidden="true" className="cbt-reminder-bell-icon" />
                  <span>{reminderButtonLabel}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Honest Informational Disclosure Modal */}
      {showReminderModal && (
        <div
          className="cbt-reminder-modal-overlay"
          onClick={() => setShowReminderModal(false)}
          role="presentation"
        >
          <div
            className="cbt-reminder-modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cbt-reminder-modal-title"
            aria-describedby="cbt-reminder-modal-desc"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="cbt-reminder-modal-header">
              <div className="cbt-reminder-modal-badge">
                <Bell size={13} aria-hidden="true" />
                <span>THÔNG TIN LỊCH MỞ CA</span>
              </div>
              <button
                type="button"
                onClick={() => setShowReminderModal(false)}
                className="cbt-reminder-modal-close"
                aria-label="Đóng hộp thoại thông báo"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            <div className="cbt-reminder-modal-body">
              <h4 id="cbt-reminder-modal-title" className="cbt-reminder-modal-title">
                Tính năng nhắc lịch tự động đang được phát triển
              </h4>
              <p id="cbt-reminder-modal-desc" className="cbt-reminder-modal-desc">
                Hiện tại Vừa Ngon Vừa Hời chưa gửi thông báo đẩy tự động. Bạn có thể xem giờ mở giữ
                túi trực tiếp trên bảng lịch của từng quán để ghé đặt đúng khung giờ mong muốn.
              </p>

              {(activeItem || evalRes.countdown) && (
                <div className="cbt-reminder-modal-info-box">
                  <span className="cbt-reminder-info-icon" aria-hidden="true">
                    ✦
                  </span>
                  <div className="cbt-reminder-info-text">
                    <strong>Khung giờ nhận đang xem: </strong>
                    <span>
                      {activeItem ? activeItem.startFormatted : evalRes.countdown?.targetTimeFormatted}{" "}
                      {activeDayLabel} tại {activeItem ? activeItem.store : evalRes.countdown?.targetStore}.
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div className="cbt-reminder-modal-footer">
              <button
                type="button"
                onClick={() => setShowReminderModal(false)}
                className="cbt-reminder-modal-btn-dismiss"
              >
                Đã hiểu
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
