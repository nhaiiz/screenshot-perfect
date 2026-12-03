import { useMemo, useState } from "react";
import { Clock3, RotateCcw } from "lucide-react";
import type { Listing } from "@/lib/marketplace/catalog";
import { formatPrice } from "@/lib/marketplace/catalog";
import { getVietnamCurrentMinutes } from "@/lib/marketplace/pickup-window";

export interface InteractiveDinnerTimelineProps {
  listings: readonly Listing[];
  nowMs: number;
}

interface TimelineWindowEntry {
  id: string;
  store: string;
  title: string;
  price: number;
  pickupStartMin: number;
  pickupEndMin: number;
  pickupLabel: string;
  stock: number;
  availability?: string;
}

function formatMinutesAsHHMM(totalMinutes: number): string {
  const clamped = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/**
 * Interactive Dinner Timeline ("Tối nay ở Sài Gòn.")
 * Read-only schedule-preview slider over real public schedule data.
 * Strictly isolated from live DinnerFlipClock, inventory, availability, and bookings.
 */
export function InteractiveDinnerTimeline({
  listings,
  nowMs,
}: InteractiveDinnerTimelineProps) {
  const liveMinutes = useMemo(() => {
    const vn = getVietnamCurrentMinutes(new Date(nowMs));
    return vn.hour * 60 + vn.minute;
  }, [nowMs]);

  const entries = useMemo<TimelineWindowEntry[]>(() => {
    const out: TimelineWindowEntry[] = [];
    for (const item of listings) {
      if (!item.schedule) continue;
      const startDate = new Date(item.schedule.pickupStartsAt);
      const endDate = new Date(item.schedule.pickupEndsAt);
      if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) continue;
      const startVn = getVietnamCurrentMinutes(startDate);
      const endVn = getVietnamCurrentMinutes(endDate);
      const startMin = startVn.hour * 60 + startVn.minute;
      let endMin = endVn.hour * 60 + endVn.minute;
      if (endMin <= startMin) endMin += 1440;
      out.push({
        id: item.id,
        store: item.store,
        title: item.title,
        price: item.price,
        pickupStartMin: startMin,
        pickupEndMin: endMin,
        pickupLabel: `${formatMinutesAsHHMM(startMin)} – ${formatMinutesAsHHMM(endMin)}`,
        stock: item.stock,
        availability: item.schedule.availability,
      });
    }
    return out.sort((a, b) => a.pickupStartMin - b.pickupStartMin);
  }, [listings]);

  const domain = useMemo(() => {
    if (entries.length === 0) {
      return { min: 17 * 60, max: 22 * 60 + 30 };
    }
    let minStart = entries[0]!.pickupStartMin;
    let maxEnd = entries[0]!.pickupEndMin;
    for (const entry of entries) {
      if (entry.pickupStartMin < minStart) minStart = entry.pickupStartMin;
      if (entry.pickupEndMin > maxEnd) maxEnd = entry.pickupEndMin;
    }
    const min = Math.max(0, Math.floor((minStart - 45) / 15) * 15);
    const max = Math.min(1440, Math.ceil((maxEnd + 30) / 15) * 15);
    return {
      min,
      max: max > min ? max : Math.min(1440, min + 180),
    };
  }, [entries]);

  const [previewMinutes, setPreviewMinutes] = useState<number | null>(null);
  const clampedLive = Math.min(domain.max, Math.max(domain.min, liveMinutes));
  const activeMinutes = previewMinutes ?? clampedLive;
  const isPreviewing = previewMinutes !== null;
  const domainSpan = Math.max(1, domain.max - domain.min);

  const activeAtMinute = entries.filter(
    (entry) => activeMinutes >= entry.pickupStartMin && activeMinutes < entry.pickupEndMin
  );

  return (
    <section
      className="vnvh-m04-timeline-section"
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
        <h2 className="vnvh-m04-section-title">Tối nay ở Sài Gòn.</h2>
        <p className="vnvh-m04-section-lead">
          Kéo thanh giờ để xem trước khung giờ mở quầy nhận túi của từng bếp đối tác.
        </p>
      </div>

      <div className="vnvh-m04-timeline-card">
        <div className="vnvh-m04-timeline-readout">
          <div className="vnvh-m04-timeline-clock">
            <Clock3 size={16} aria-hidden="true" className="text-[#E55A2B]" />
            <span className="vnvh-m04-timeline-time tabular-nums" data-testid="timeline-active-time">
              {formatMinutesAsHHMM(activeMinutes)}
            </span>
            <span className="vnvh-m04-timeline-tz">GMT+7</span>
          </div>

          {isPreviewing && (
            <button
              type="button"
              onClick={() => setPreviewMinutes(null)}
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
            min={domain.min}
            max={domain.max}
            step={15}
            value={activeMinutes}
            onChange={(e) => setPreviewMinutes(Number(e.target.value))}
            className="vnvh-m04-slider"
          />
          <div className="vnvh-m04-slider-ticks" aria-hidden="true">
            <span>{formatMinutesAsHHMM(domain.min)}</span>
            <span>{formatMinutesAsHHMM(Math.round((domain.min + domain.max) / 2))}</span>
            <span>{formatMinutesAsHHMM(domain.max)}</span>
          </div>
        </div>

        <div className="vnvh-m04-timeline-summary" aria-live="polite">
          {entries.length === 0 ? (
            <span>Chưa có khung giờ nhận nào được công bố hôm nay.</span>
          ) : activeAtMinute.length > 0 ? (
            <span>
              <strong>{activeAtMinute.length}</strong> bếp đang trong khung giờ nhận túi lúc{" "}
              {formatMinutesAsHHMM(activeMinutes)}
            </span>
          ) : (
            <span>
              Chưa có bếp nào mở quầy nhận đúng {formatMinutesAsHHMM(activeMinutes)} — kéo nhẹ để
              xem các khung giờ lân cận.
            </span>
          )}
        </div>

        {entries.length > 0 && (
          <ul className="vnvh-m04-timeline-list">
            {entries.map((entry) => {
              // Start-inclusive, end-exclusive
              const isOpenAtTime =
                activeMinutes >= entry.pickupStartMin && activeMinutes < entry.pickupEndMin;
              const isBeforeWindow = activeMinutes < entry.pickupStartMin;
              const leftPct = Math.max(
                0,
                Math.min(100, ((entry.pickupStartMin - domain.min) / domainSpan) * 100)
              );
              const widthPct = Math.max(
                8,
                Math.min(100 - leftPct, ((entry.pickupEndMin - entry.pickupStartMin) / domainSpan) * 100)
              );

              let statusLabel = "Đã qua giờ nhận";
              let statusTone: "active" | "upcoming" | "ended" = "ended";
              if (entry.availability === "paused") {
                statusLabel = "Tạm dừng";
                statusTone = "ended";
              } else if (isOpenAtTime) {
                statusLabel = "Đang nhận túi";
                statusTone = "active";
              } else if (isBeforeWindow) {
                statusLabel = "Chưa đến giờ";
                statusTone = "upcoming";
              }

              return (
                <li
                  key={entry.id}
                  className={`vnvh-m04-timeline-item is-${statusTone}`}
                >
                  <div className="vnvh-m04-timeline-item-top">
                    <div className="vnvh-m04-timeline-item-title-col">
                      <span className="vnvh-m04-timeline-store">{entry.store}</span>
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
        )}
      </div>
    </section>
  );
}
