import { useState, useEffect, useRef } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, ArrowUpRight, Bell, Clock, X } from "lucide-react";
import type { Listing } from "@/lib/marketplace/catalog";
import {
  getVietnamCurrentMinutes,
  evaluateNextDinnerSchedule,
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
      {/* Upper static half (shows new digit) */}
      <div className="cbt-flip-half cbt-flip-top-back">
        <div className="cbt-digit-glyph">{curr}</div>
      </div>

      {/* Lower static half (shows old digit until covered) */}
      <div className="cbt-flip-half cbt-flip-bottom-back">
        <div className="cbt-digit-glyph">{prev}</div>
      </div>

      {/* Top folding flap (rotates down 0 -> -90deg showing old digit) */}
      <div className="cbt-flip-half cbt-flip-top-front">
        <div className="cbt-digit-glyph">{prev}</div>
      </div>

      {/* Bottom revealing flap (rotates down 90 -> 0deg showing new digit) */}
      <div className="cbt-flip-half cbt-flip-bottom-front">
        <div className="cbt-digit-glyph">{curr}</div>
      </div>

      {/* Mechanical Split & Rivets */}
      <div className="cbt-flip-hinge-left" />
      <div className="cbt-flip-hinge-right" />
      <div className="cbt-flip-split-line" />
    </div>
  );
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
  variant = "champagne",
  simulatedMinutes,
  confirmedNextOpening: propConfirmedNextOpening,
}: DinnerFlipClockProps) {
  const [vnTime, setVnTime] = useState(() => getVietnamCurrentMinutes());
  const [showReminderModal, setShowReminderModal] = useState(false);

  useEffect(() => {
    const handleUpdate = () => {
      setVnTime(getVietnamCurrentMinutes());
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

  // Keyboard accessibility for Informational Disclosure Modal (ESC closes dialog)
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

  // Support query parameter ?simTime=HH:mm (e.g. 15:00, 17:45, 18:29, 21:00) or ?demo=active/before for deterministic QA
  const simMinutes = simulatedMinutes;
  const partnerSchedules: ScheduleItemInput[] = listings.flatMap(listing => {
    const schedule = listing.schedule;
    if (!schedule) return [];
    const starts = new Date(schedule.pickupStartsAt);
    const ends = new Date(schedule.pickupEndsAt);
    const time = (date: Date) => {
      const clock = getVietnamCurrentMinutes(date);
      return `${String(clock.hour).padStart(2, "0")}:${String(clock.minute).padStart(2, "0")}`;
    };
    return [{
      id: listing.id,
      store: listing.store,
      district: listing.district,
      timeWindow: `${time(starts)} – ${time(ends)}`,
      stock: listing.stock,
      serviceDate: schedule.serviceDate,
      openingTimestamp: starts.getTime(),
      closingTimestamp: ends.getTime(),
    }];
  });

  const evalRes = evaluateNextDinnerSchedule(
    partnerSchedules,
    simMinutes ?? new Date(),
    { confirmedNextOpening: propConfirmedNextOpening }
  );

  // Determine digits to display:
  // 1. Inside today's pickup operating window: Show actual current Saigon time (evalRes.displayMode === "live_clock").
  // 2. Outside pickup operating window: Show countdown to nearest next verified pickup opening (evalRes.displayMode === "countdown").
  const isCountdown = evalRes.displayMode === "countdown" && evalRes.countdown !== undefined;
  const effectiveHour = simMinutes !== undefined ? Math.floor(simMinutes / 60) : vnTime.hour;
  const effectiveMinute = simMinutes !== undefined ? simMinutes % 60 : vnTime.minute;
  const displayHoursStr = isCountdown
    ? String(evalRes.countdown!.hours).padStart(2, "0")
    : String(effectiveHour).padStart(2, "0");
  const displayMinsStr = isCountdown
    ? String(evalRes.countdown!.minutes).padStart(2, "0")
    : String(effectiveMinute).padStart(2, "0");

  const d1 = displayHoursStr[0] ?? "0";
  const d2 = displayHoursStr[1] ?? "0";
  const m1 = displayMinsStr[0] ?? "0";
  const m2 = displayMinsStr[1] ?? "0";

  const reminderButtonLabel =
    isCountdown && evalRes.countdown
      ? `Nhắc tôi lúc ${evalRes.countdown.targetTimeFormatted}`
      : "Nhắc tôi mở ca";

  const handleReminderClick = (e: React.MouseEvent) => {
    e.preventDefault();

    const nextOpeningIso = evalRes.countdown?.targetTimestamp
      ? new Date(evalRes.countdown.targetTimestamp).toISOString()
      : null;

    trackEvent(
      "reminder_click",
      {
        placement: "next_dinner_timetable",
        route: typeof window !== "undefined" ? window.location.pathname || "/" : "/",
        clock_mode: evalRes.displayMode,
        target_time: evalRes.countdown?.targetTimeFormatted ?? null,
        target_store: evalRes.countdown?.targetStore ?? null,
        target_timestamp: evalRes.countdown?.targetTimestamp ?? null,
        next_opening_at: nextOpeningIso,
        schedule_id: evalRes.countdown?.targetStore
          ? `sched_${evalRes.countdown.targetStore.replace(/\s+/g, "_").toLowerCase()}`
          : null,
        source: typeof document !== "undefined" && document.referrer ? document.referrer : "direct",
        has_active_window: evalRes.activeCount > 0,
      },
      {
        dedupeKey: `reminder_click_${Date.now()}`,
      }
    );

    // PostHog quantitative measurement for reminder intent
    trackAnalyticsEvent("reminder_click", {
      placement: "next_dinner_timetable",
      clock_mode: evalRes.displayMode,
      store_id: evalRes.countdown?.targetStore || undefined,
    });

    setShowReminderModal(true);
  };

  return (
    <section
      className={`cbt-flip-clock-bar cbt-next-dinner-section is-variant-${variant}`}
      aria-label="Khung giờ hoạt động và lịch mở nhận The Dinner Edition"
    >
      {/* Screen reader live region */}
      <div className="sr-only" aria-live="polite">
        {isCountdown
          ? `Thời gian còn lại đến khung giờ nhận tiếp theo: ${displayHoursStr} giờ ${displayMinsStr} phút. ${evalRes.headline}`
          : `Giờ Sài Gòn: ${displayHoursStr}:${displayMinsStr}. ${evalRes.headline}`}
      </div>

      <div className="cbt-flip-clock-inner cbt-next-dinner-container">
        {/* Left Column (~48% desktop): State-aware editorial headline, mechanical clock & action */}
        <div className="cbt-next-dinner-main">
          {/* Operational State Badge */}
          <div className="cbt-next-dinner-meta-row">
            <span
              className={`cbt-clock-pulse-dot ${
                evalRes.displayMode === "live_clock" && evalRes.operationalState === "during_pickup"
                  ? "is-live"
                  : evalRes.displayMode === "countdown"
                  ? "is-upcoming"
                  : "is-standby"
              }`}
              aria-hidden="true"
            />
            <span className="cbt-next-dinner-badge">{evalRes.stateBadge}</span>
            <span className="cbt-next-dinner-timezone">Giờ Sài Gòn · GMT+7</span>
          </div>

          {/* Primary Editorial Headline: Serif, authoritative, time-to-action */}
          <h3 className="cbt-next-dinner-headline">{evalRes.headline}</h3>

          {/* Secondary Editorial Lead */}
          <p className="cbt-next-dinner-subhead">{evalRes.subhead}</p>

          {/* Mechanical Split-Flap Clock Instrument */}
          <div className="cbt-next-dinner-clock-block">
            <div className="cbt-clock-instrument-wrap">
              <div className="cbt-split-flap-display">
                <div
                  className="cbt-flap-group"
                  aria-label={isCountdown ? `Giờ còn lại: ${displayHoursStr}` : `Giờ hiện tại: ${displayHoursStr}`}
                >
                  <FlipDigit digit={d1} label="Giờ chục" />
                  <FlipDigit digit={d2} label="Giờ đơn vị" />
                </div>

                {/* Slow-breathing clock separator (two champagne dots, ~2.8s cycle) */}
                <div className="cbt-flap-separator" aria-hidden="true">
                  <span className="cbt-colon-dot" />
                  <span className="cbt-colon-dot" />
                </div>

                <div
                  className="cbt-flap-group"
                  aria-label={isCountdown ? `Phút còn lại: ${displayMinsStr}` : `Phút hiện tại: ${displayMinsStr}`}
                >
                  <FlipDigit digit={m1} label="Phút chục" />
                  <FlipDigit digit={m2} label="Phút đơn vị" />
                </div>
              </div>

              {/* Instrument Caption */}
              <div className="cbt-clock-caption">
                <span className="cbt-clock-caption-title">
                  {isCountdown
                    ? evalRes.countdown!.targetLabel
                    : evalRes.operationalState === "during_pickup"
                    ? "Đang trong giờ nhận túi"
                    : "Giờ Sài Gòn (GMT+7)"}
                </span>
                <span className="cbt-clock-caption-detail">
                  {isCountdown
                    ? evalRes.countdown!.supportingText
                    : evalRes.operationalState === "during_pickup"
                    ? `Giờ hiện tại: ${evalRes.currentTimeFormatted} · Hoạt động theo ca thực tế`
                    : "Lịch nhận hôm nay đã khép lại"}
                </span>
              </div>
            </div>
          </div>

          {/* Primary & Secondary Call to Action */}
          <div className="cbt-next-dinner-cta-bar">
            {evalRes.primaryAction.to === "/explore" ? (
              <Link to="/explore" className="cbt-next-dinner-btn-primary">
                <span>{evalRes.primaryAction.label}</span>
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
            ) : (
              <Link
                to="/bags/$id"
                params={{ id: evalRes.primaryAction.bagId! }}
                onClick={() => {
                  if (evalRes.primaryAction.isHold) {
                    trackEvent("hold_bag_click", {
                      bagId: evalRes.primaryAction.bagId,
                      storeName: evalRes.countdown?.targetStore,
                      remainingMinutes: evalRes.countdown?.totalMinutes,
                    });
                  }
                }}
                className={`cbt-next-dinner-btn-primary ${
                  evalRes.primaryAction.isHold ? "is-hold" : ""
                }`}
              >
                <span>{evalRes.primaryAction.label}</span>
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
            )}

            {evalRes.operationalState !== "after_pickup" && (
              <Link
                to="/explore"
                className="cbt-next-dinner-link-catalog"
                aria-label="Khám phá toàn bộ túi trên sàn"
              >
                <span>Xem toàn bộ túi trên sàn →</span>
              </Link>
            )}
          </div>
        </div>

        {/* Right Column (~48% desktop): Fine-Divider Editorial Directory (No heavy card) */}
        <div
          className="cbt-editorial-directory"
          role="region"
          aria-label="Lịch nhận theo quán đối tác"
        >
          <div className="cbt-directory-header">
            <h4 className="cbt-directory-title">Lịch nhận theo quán</h4>
            <span className="cbt-directory-meta">
              {evalRes.items.length} gian bếp xác nhận
            </span>
          </div>

          <div className="cbt-directory-list" role="list">
            {evalRes.items.map((item) => (
              <Link
                key={item.id}
                to="/bags/$id"
                params={{ id: item.id }}
                onClick={() => {
                  trackEvent("shop_row_click", {
                    storeName: item.store,
                    district: item.district,
                    timeWindow: item.timeWindow,
                    listingId: item.id,
                    currentState: item.state,
                  });
                }}
                className={`cbt-directory-row is-state-${item.state}`}
                role="listitem"
                aria-label={`Xem chi tiết ${item.store} tại ${item.district}, khung giờ ${item.timeWindow}`}
              >
                {/* Time Window with subtle icon */}
                <div className="cbt-directory-col-time">
                  <Clock size={13} aria-hidden="true" className="cbt-dir-time-icon" />
                  <span className="cbt-dir-time-text">{item.timeWindow}</span>
                </div>

                {/* Store Name & District - No truncation, natural wrapping */}
                <div className="cbt-directory-col-store">
                  <span className="cbt-dir-store-name">{item.store}</span>
                  <span className="cbt-dir-sep">·</span>
                  <span className="cbt-dir-district">{item.district}</span>
                </div>

                {/* Operational Status (Restrained, no ambiguous bag count in after-hours) */}
                <div className="cbt-directory-col-status">
                  {evalRes.operationalState === "during_pickup" ? (
                    item.state === "active" ? (
                      <span className="cbt-dir-status-text is-active">
                        <span className="cbt-status-pulse-dot" aria-hidden="true" />
                        <span>Đang mở</span>
                      </span>
                    ) : (
                      <span className="cbt-dir-status-text is-ended-subtle">Đã hết ca</span>
                    )
                  ) : evalRes.operationalState === "before_pickup" ? (
                    <span className="cbt-dir-status-text is-upcoming">{item.statusText}</span>
                  ) : (
                    <span className="cbt-dir-status-text is-ended-subtle">Đã khép lại</span>
                  )}
                </div>

                {/* Discrete Arrow Affordance - Replaces repeated "Xem túi →" buttons */}
                <div className="cbt-directory-col-affordance" aria-hidden="true">
                  <ArrowUpRight size={15} className="cbt-dir-row-arrow" />
                </div>
              </Link>
            ))}
          </div>

          {/* Directory Footer Area: Subtle context note & Reminder CTA in lower-right */}
          <div className="cbt-directory-footer-area">
            <div className="cbt-directory-footer-note">
              <span className="cbt-note-icon">✦</span>
              <span>
                Giờ nhận túi được đối tác xác nhận theo ca đóng quầy thực tế tại TP.HCM.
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

      {/* Informational Disclosure Modal: Honest UX, No fake subscriptions */}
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
            {/* Modal Header */}
            <div className="cbt-reminder-modal-header">
              <div className="cbt-reminder-modal-badge">
                <Bell size={13} aria-hidden="true" />
                <span>THÔNG BÁO LỊCH MỞ NHẬN</span>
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

            {/* Modal Body */}
            <div className="cbt-reminder-modal-body">
              <h4 id="cbt-reminder-modal-title" className="cbt-reminder-modal-title">
                Tính năng nhắc lịch đang được hoàn thiện
              </h4>
              <p id="cbt-reminder-modal-desc" className="cbt-reminder-modal-desc">
                Cảm ơn bạn đã quan tâm! Vừa Ngon Vừa Hời đang kết nối hệ thống thông báo để gửi lời nhắc
                trước giờ mở nhận túi, giúp bạn kịp giữ món ngon ưng ý từ các gian bếp đối tác mà
                không lo hết suất.
              </p>

              {evalRes.countdown && (
                <div className="cbt-reminder-modal-info-box">
                  <span className="cbt-reminder-info-icon">✦</span>
                  <div className="cbt-reminder-info-text">
                    <strong>Ca mở nhận tiếp theo dự kiến: </strong>
                    <span>
                      {evalRes.countdown.targetTimeFormatted}{" "}
                      {evalRes.countdown.targetDateFormatted ?? "hôm nay"} tại{" "}
                      {evalRes.countdown.targetStore}.
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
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
