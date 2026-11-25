import { useState, useEffect, useRef } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, ArrowUpRight, Bell, Clock, X } from "lucide-react";
import type { Listing } from "@/lib/marketplace/catalog";
import { formatVietnamTime } from "@/lib/marketplace/checkout";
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
      : "Nhắc lịch mở ca";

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
      aria-label="Khung giờ hoạt động và lịch mở nhận Vừa Ngon Vừa Hời"
    >
      {/* Top ticket-perforation divider */}
      <div className="cbt-clock-ticket-perforation is-top" aria-hidden="true" />

      <div className="sr-only" aria-live="polite">
        {isCountdown
          ? `Thời gian còn lại đến khung giờ nhận tiếp theo: ${displayHoursStr} giờ ${displayMinsStr} phút. ${evalRes.headline}`
          : `Giờ Sài Gòn: ${displayHoursStr}:${displayMinsStr}. ${evalRes.headline}`}
      </div>

      <div className="cbt-flip-clock-inner cbt-next-dinner-container">
        {/* Left Column: State-aware editorial headline, mechanical clock & action */}
        <div className="cbt-next-dinner-main">
          <div className="cbt-next-dinner-meta-row">
            <span
              className={`cbt-clock-pulse-dot ${
                evalRes.displayMode === "live_clock" &&
                evalRes.operationalState === "during_pickup"
                  ? "is-live"
                  : evalRes.displayMode === "countdown"
                    ? "is-upcoming"
                    : "is-standby"
              }`}
              aria-hidden="true"
            />
            <span className="cbt-next-dinner-badge">{evalRes.stateBadge}</span>
            <span className="cbt-next-dinner-timezone">Giờ Việt Nam · GMT+7</span>
          </div>

          <h3 className="cbt-next-dinner-headline">{evalRes.headline}</h3>
          <p className="cbt-next-dinner-subhead">{evalRes.subhead}</p>

          <div className="cbt-next-dinner-clock-block">
            <div className="cbt-clock-instrument-wrap">
              <div className="cbt-split-flap-display">
                <div
                  className="cbt-flap-group"
                  aria-label={
                    isCountdown
                      ? `Giờ còn lại: ${displayHoursStr}`
                      : `Giờ hiện tại: ${displayHoursStr}`
                  }
                >
                  <FlipDigit digit={d1} label="Giờ chục" />
                  <FlipDigit digit={d2} label="Giờ đơn vị" />
                </div>

                <div className="cbt-flap-separator" aria-hidden="true">
                  <span className="cbt-colon-dot" />
                  <span className="cbt-colon-dot" />
                </div>

                <div
                  className="cbt-flap-group"
                  aria-label={
                    isCountdown
                      ? `Phút còn lại: ${displayMinsStr}`
                      : `Phút hiện tại: ${displayMinsStr}`
                  }
                >
                  <FlipDigit digit={m1} label="Phút chục" />
                  <FlipDigit digit={m2} label="Phút đơn vị" />
                </div>
              </div>

              <div className="cbt-clock-caption">
                <span className="cbt-clock-caption-title">
                  {isCountdown
                    ? evalRes.countdown!.targetLabel
                    : evalRes.operationalState === "during_pickup"
                      ? "Đang trong khung giờ nhận túi tại quán"
                      : "Đồng hồ giờ Việt Nam (GMT+7)"}
                </span>
                <span className="cbt-clock-caption-detail">
                  {isCountdown
                    ? evalRes.countdown!.supportingText
                    : evalRes.operationalState === "during_pickup"
                      ? `Giờ hiện tại: ${evalRes.currentTimeFormatted} · Đặt giữ trực tuyến và thanh toán tại quầy`
                      : "Chưa có khung giờ nhận mới được công bố"}
                </span>
              </div>
            </div>
          </div>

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
                <span>Xem toàn bộ túi hôm nay →</span>
              </Link>
            )}
          </div>
        </div>

        {/* Right Column: Fine-Divider Editorial Directory */}
        <div
          className="cbt-editorial-directory"
          role="region"
          aria-label="Lịch nhận theo quán đối tác"
        >
          <div className="cbt-directory-header">
            <h4 className="cbt-directory-title">Lịch nhận theo quán</h4>
            <span className="cbt-directory-meta">
              {evalRes.items.length > 0
                ? `${evalRes.items.length} gian bếp công bố lịch`
                : "Đang cập nhật lịch"}
            </span>
          </div>

          {evalRes.items.length === 0 ? (
            <p className="py-6 text-sm opacity-80">
              Các gian bếp đối tác chưa công bố khung giờ nhận cho ca này.
            </p>
          ) : (
            <div className="cbt-directory-list" role="list">
              {evalRes.items.map((item) => {
                const resOpenTime = reservationOpenByListingId.get(item.id);
                const eff = item.effectiveAvailability;

                let rowStatusNode;
                if (eff === "sold_out" || (eff !== "closed" && item.stock <= 0)) {
                  rowStatusNode = (
                    <span className="cbt-dir-status-text is-ended-subtle">
                      {item.state === "active" ? "Đang nhận · Đã hết túi" : "Đã hết túi"}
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
                        <span>Đang nhận túi · Hết giờ đặt</span>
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
                    aria-label={`Xem chi tiết ${item.store} tại ${item.district}, khung giờ nhận ${item.timeWindow}`}
                  >
                    <div className="cbt-directory-col-time">
                      <Clock size={13} aria-hidden="true" className="cbt-dir-time-icon" />
                      <span className="cbt-dir-time-text">{item.timeWindow}</span>
                    </div>

                    <div className="cbt-directory-col-store">
                      <span className="cbt-dir-store-name">{item.store}</span>
                      <span className="cbt-dir-district">{item.district}</span>
                    </div>

                    <div className="cbt-directory-col-status">{rowStatusNode}</div>

                    <div className="cbt-directory-col-affordance" aria-hidden="true">
                      <ArrowUpRight size={15} className="cbt-dir-row-arrow" />
                    </div>
                  </Link>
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

      {/* Bottom ticket-perforation divider */}
      <div className="cbt-clock-ticket-perforation is-bottom" aria-hidden="true" />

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

              {evalRes.countdown && (
                <div className="cbt-reminder-modal-info-box">
                  <span className="cbt-reminder-info-icon" aria-hidden="true">
                    ✦
                  </span>
                  <div className="cbt-reminder-info-text">
                    <strong>Khung giờ nhận sắp tới: </strong>
                    <span>
                      {evalRes.countdown.targetTimeFormatted}{" "}
                      {evalRes.countdown.targetDateFormatted ?? "hôm nay"} tại{" "}
                      {evalRes.countdown.targetStore}.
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
