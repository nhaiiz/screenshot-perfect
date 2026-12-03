import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { AlertCircle, Clock3, RefreshCw, RotateCcw } from "lucide-react";
import type { Listing } from "@/lib/marketplace/catalog";
import { formatPrice } from "@/lib/marketplace/catalog";
import { getVietnamCurrentMinutes, getVietnamDateParts } from "@/lib/marketplace/pickup-window";
import { useScrollRevealOnce } from "@/lib/marketplace/scroll-motion";

export interface InteractiveDinnerTimelineProps {
  listings: readonly Listing[];
  nowMs: number;
  catalogStatus?: "loading" | "ready" | "error";
}

interface TimelineWindowEntry {
  id: string;
  storeKey: string;
  store: string;
  title: string;
  price: number;
  startMs: number;
  endMs: number;
  pickupLabel: string;
  isCarryOverOvernight: boolean;
  availability?: string;
}

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

function formatEpochAsVietnamHHMM(ms: number): string {
  const vn = getVietnamCurrentMinutes(new Date(ms));
  return `${String(vn.hour).padStart(2, "0")}:${String(vn.minute).padStart(2, "0")}`;
}

function floorTo15Min(ms: number): number {
  return Math.floor(ms / FIFTEEN_MINUTES_MS) * FIFTEEN_MINUTES_MS;
}

function ceilTo15Min(ms: number): number {
  return Math.ceil(ms / FIFTEEN_MINUTES_MS) * FIFTEEN_MINUTES_MS;
}

/**
 * Interactive Dinner Timeline ("Tối nay ở Sài Gòn.")
 * Read-only schedule-preview slider over authoritative Vietnam-date timestamps.
 * Strictly isolated from live DinnerFlipClock, inventory, availability, and bookings.
 */
export function InteractiveDinnerTimeline({
  listings,
  nowMs,
  catalogStatus = "ready",
}: InteractiveDinnerTimelineProps) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const { motionClassName } = useScrollRevealOnce(sectionRef, { threshold: 0.12 });
  const todayStr = useMemo(() => getVietnamDateParts(new Date(nowMs)).dateStr, [nowMs]);

  const { entries, hasFutureOnlySchedules } = useMemo(() => {
    const out: TimelineWindowEntry[] = [];
    let futureCount = 0;

    for (const item of listings) {
      if (!item.schedule) continue;
      const startMs = Date.parse(item.schedule.pickupStartsAt);
      const endMs = Date.parse(item.schedule.pickupEndsAt);

      // Reject invalid or reversed timestamp ranges; never reinterpret reversed as overnight
      if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
        continue;
      }

      // M05.1 §3.5: Hide expired pickup windows automatically (start-inclusive, end-exclusive)
      if (nowMs >= endMs) {
        continue;
      }

      const startDateStr = getVietnamDateParts(new Date(startMs)).dateStr;
      const endDateStr = getVietnamDateParts(new Date(endMs)).dateStr;
      const itemServiceDate = item.schedule.serviceDate || startDateStr;

      if (itemServiceDate > todayStr) {
        futureCount += 1;
        continue;
      }

      const isCarryOverOvernight =
        itemServiceDate < todayStr && endDateStr >= todayStr && nowMs < endMs;

      if (itemServiceDate !== todayStr && !isCarryOverOvernight) {
        continue;
      }

      const startLabel = formatEpochAsVietnamHHMM(startMs);
      const endLabel = isCarryOverOvernight
        ? formatEpochAsVietnamHHMM(endMs)
        : endDateStr !== itemServiceDate
          ? `${formatEpochAsVietnamHHMM(endMs)} (+1)`
          : formatEpochAsVietnamHHMM(endMs);

      out.push({
        id: item.id,
        storeKey: item.storeId || item.store,
        store: item.store,
        title: item.title,
        price: item.price,
        startMs,
        endMs,
        pickupLabel: isCarryOverOvernight
          ? `${startLabel} (hôm qua) – ${endLabel}`
          : `${startLabel} – ${endLabel}`,
        isCarryOverOvernight,
        availability: item.schedule.availability,
      });
    }

    out.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
    return { entries: out, hasFutureOnlySchedules: out.length === 0 && futureCount > 0 };
  }, [listings, todayStr, nowMs]);

  const domain = useMemo(() => {
    if (entries.length === 0) {
      return null;
    }
    let minStart = entries[0]!.startMs;
    let maxEnd = entries[0]!.endMs;
    for (const entry of entries) {
      if (entry.startMs < minStart) minStart = entry.startMs;
      if (entry.endMs > maxEnd) maxEnd = entry.endMs;
    }
    const minMs = floorTo15Min(minStart - 30 * 60 * 1000);
    const maxMs = ceilTo15Min(maxEnd + 30 * 60 * 1000);
    return {
      minMs,
      maxMs: maxMs > minMs ? maxMs : minMs + 3 * 60 * 60 * 1000,
    };
  }, [entries]);

  const [previewMs, setPreviewMs] = useState<number | null>(null);

  useEffect(() => {
    if (previewMs === null) return;
    if (!domain) {
      setPreviewMs(null);
      return;
    }
    const clamped = Math.min(domain.maxMs, Math.max(domain.minMs, previewMs));
    if (clamped !== previewMs) {
      setPreviewMs(clamped);
    }
  }, [domain, previewMs]);

  const isPreviewing = previewMs !== null && domain !== null;
  const effectiveEvalMs = isPreviewing
    ? Math.min(domain.maxMs, Math.max(domain.minMs, previewMs))
    : nowMs;

  const sliderValueMs = domain
    ? Math.min(domain.maxMs, Math.max(domain.minMs, effectiveEvalMs))
    : nowMs;

  const actualTimeLabel = formatEpochAsVietnamHHMM(nowMs);
  const displayedTimeLabel = isPreviewing
    ? formatEpochAsVietnamHHMM(effectiveEvalMs)
    : actualTimeLabel;

  const isNowOutsideDomain =
    domain !== null && (nowMs < domain.minMs || nowMs > domain.maxMs);

  const activeEntries = entries.filter(
    (entry) =>
      entry.availability !== "paused" &&
      effectiveEvalMs >= entry.startMs &&
      effectiveEvalMs < entry.endMs
  );
  const distinctActiveStoreCount = new Set(activeEntries.map((entry) => entry.storeKey)).size;

  const showLoading = catalogStatus === "loading" && entries.length === 0;
  const showError = catalogStatus === "error" && entries.length === 0;
  const showStaleNotice = catalogStatus === "error" && entries.length > 0;

  return (
    <section
      ref={sectionRef}
      className={`vnvh-m04-timeline-section ${motionClassName}`.trim()}
      aria-label="Khung giờ bữa tối ở Sài Gòn"
      data-testid="m04-dinner-timeline"
    >
      <div className="vnvh-m04-section-head">
        <div className="vnvh-m04-eyebrow-row">
          <span className="vnvh-m04-eyebrow">NHỊP BẾP SÀI GÒN</span>
          {isPreviewing && (
            <span className="vnvh-m04-preview-badge" data-testid="timeline-preview-badge">
              Xem thử lịch
            </span>
          )}
        </div>
        <h2 className="vnvh-m04-section-title vnvh-m04-reveal-heading">Tối nay ở Sài Gòn.</h2>
        <p className="vnvh-m04-section-lead vnvh-m04-reveal-lead">
          Kéo thanh giờ để xem trước khung giờ nhận túi theo lịch (chỉ để xem trước, không thay đổi
          trạng thái đặt túi).
        </p>
      </div>

      <div className="vnvh-m04-timeline-card">
        {showStaleNotice && (
          <div
            className="vnvh-m04-timeline-stale"
            role="status"
            data-testid="timeline-stale-notice"
          >
            <AlertCircle size={14} aria-hidden="true" />
            <span>
              Đang hiển thị lịch lưu tạm do kết nối gián đoạn — khung giờ thực tế có thể đã thay
              đổi.
            </span>
          </div>
        )}

        {showLoading ? (
          <div className="vnvh-m04-timeline-empty" role="status">
            <RefreshCw size={16} className="animate-spin text-[#E55A2B]" aria-hidden="true" />
            <span>Đang đồng bộ khung giờ nhận túi hôm nay…</span>
          </div>
        ) : showError ? (
          <div className="vnvh-m04-timeline-empty" role="alert">
            <span>Chưa thể tải khung giờ nhận túi hôm nay do kết nối gián đoạn.</span>
          </div>
        ) : entries.length === 0 || !domain ? (
          <div className="vnvh-m04-timeline-empty">
            <span>
              {hasFutureOnlySchedules
                ? "Hôm nay chưa có khung giờ nhận túi nào; lịch ngày mai đã được hiển thị ở đồng hồ đếm ngược phía trên."
                : "Hôm nay chưa có khung giờ nhận túi nào được công bố."}
            </span>
          </div>
        ) : (
          <>
            <div className="vnvh-m04-timeline-readout">
              <div className="vnvh-m04-timeline-clock-col">
                <div className="vnvh-m04-timeline-clock">
                  <Clock3 size={16} aria-hidden="true" className="text-[#E55A2B]" />
                  <span
                    className="vnvh-m04-timeline-time tabular-nums"
                    data-testid="timeline-active-time"
                  >
                    {displayedTimeLabel}
                  </span>
                  <span className="vnvh-m04-timeline-tz">GMT+7</span>
                </div>
                <span className="vnvh-m04-timeline-subnote" data-testid="timeline-truthful-label">
                  {isPreviewing
                    ? `Đang xem thử lịch · Giờ thực tế: ${actualTimeLabel}`
                    : isNowOutsideDomain
                      ? `Giờ hiện tại (${actualTimeLabel}) ngoài khung giờ nhận hôm nay`
                      : showStaleNotice
                        ? "Giờ hiện tại tại Sài Gòn (đối chiếu trên lịch lưu tạm)"
                        : "Giờ hiện tại tại Sài Gòn"}
                </span>
              </div>

              {isPreviewing && (
                <button
                  type="button"
                  onClick={() => setPreviewMs(null)}
                  className="vnvh-m04-timeline-reset"
                  data-testid="timeline-reset-btn"
                >
                  <RotateCcw size={13} aria-hidden="true" />
                  <span>Về giờ hiện tại</span>
                </button>
              )}
            </div>

            <div className="vnvh-m04-slider-wrap">
              <label htmlFor="vnvh-m04-timeline-slider" className="sr-only">
                Xem thử khung giờ nhận túi theo giờ Việt Nam
              </label>
              <input
                id="vnvh-m04-timeline-slider"
                type="range"
                min={domain.minMs}
                max={domain.maxMs}
                step={FIFTEEN_MINUTES_MS}
                value={sliderValueMs}
                onChange={(e) => setPreviewMs(Number(e.target.value))}
                className="vnvh-m04-slider"
              />
              <div className="vnvh-m04-slider-ticks" aria-hidden="true">
                <span>{formatEpochAsVietnamHHMM(domain.minMs)}</span>
                <span>
                  {formatEpochAsVietnamHHMM(Math.round((domain.minMs + domain.maxMs) / 2))}
                </span>
                <span>{formatEpochAsVietnamHHMM(domain.maxMs)}</span>
              </div>
            </div>

            <div className="vnvh-m04-timeline-summary" aria-live="polite">
              {activeEntries.length > 0 ? (
                <span>
                  Lúc <strong>{displayedTimeLabel}</strong>:{" "}
                  <strong>{distinctActiveStoreCount}</strong> bếp ({activeEntries.length} khung
                  túi) trong khung giờ nhận theo lịch
                </span>
              ) : (
                <span>
                  Lúc <strong>{displayedTimeLabel}</strong> chưa có bếp nào trong khung giờ nhận
                  theo lịch.
                </span>
              )}
            </div>

            <ul className="vnvh-m04-timeline-list">
              {entries.map((entry, idx) => {
                // Start-inclusive, end-exclusive
                const isInPickupWindow =
                  effectiveEvalMs >= entry.startMs && effectiveEvalMs < entry.endMs;
                const isBeforeWindow = effectiveEvalMs < entry.startMs;

                const domainSpanMs = Math.max(1, domain.maxMs - domain.minMs);
                const leftPct = Math.max(
                  0,
                  Math.min(100, ((entry.startMs - domain.minMs) / domainSpanMs) * 100)
                );
                const widthPct = Math.max(
                  0,
                  Math.min(100 - leftPct, ((entry.endMs - entry.startMs) / domainSpanMs) * 100)
                );

                let statusLabel = "Đã qua giờ nhận";
                let statusTone: "active" | "upcoming" | "ended" = "ended";
                if (entry.availability === "paused") {
                  statusLabel = "Tạm dừng";
                  statusTone = "ended";
                } else if (isInPickupWindow) {
                  statusLabel = "Trong khung giờ nhận";
                  statusTone = "active";
                } else if (isBeforeWindow) {
                  statusLabel = "Chưa đến giờ nhận";
                  statusTone = "upcoming";
                }

                return (
                  <li
                    key={entry.id}
                    className={`vnvh-m04-timeline-item is-${statusTone}`}
                    style={{ "--vnvh-stagger-index": Math.min(idx, 6) } as CSSProperties}
                  >
                    <div className="vnvh-m04-timeline-item-top">
                      <div className="vnvh-m04-timeline-item-title-col">
                        <span className="vnvh-m04-timeline-store">
                          {entry.store}
                          {entry.isCarryOverOvernight && (
                            <span
                              className="vnvh-m04-overnight-tag"
                              data-testid="timeline-overnight-carryover"
                            >
                              Ca qua đêm hôm qua
                            </span>
                          )}
                        </span>
                        <span className="vnvh-m04-timeline-bag">
                          {entry.title} · {formatPrice(entry.price)}
                        </span>
                      </div>
                      <div className="vnvh-m04-timeline-item-meta">
                        <span className="vnvh-m04-timeline-window tabular-nums">
                          {entry.pickupLabel}
                        </span>
                        <span className={`vnvh-m04-timeline-status is-${statusTone}`}>
                          {statusLabel}
                        </span>
                      </div>
                    </div>
                    <div className="vnvh-m04-timeline-bar-track" aria-hidden="true">
                      <div
                        className={`vnvh-m04-timeline-bar-fill is-${statusTone}`}
                        style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
