import { formatVietnamTime } from "@/lib/marketplace/checkout";
import type { EffectiveAvailabilityState } from "@/lib/marketplace/pickup-window";

export interface BagScheduleTimelineProps {
  reservationOpensAt: string | null | undefined;
  reservationClosesAt: string | null | undefined;
  pickupStartsAt: string | null | undefined;
  pickupEndsAt: string | null | undefined;
  effectiveAvailability: EffectiveAvailabilityState;
  nowMs?: number;
}

function parseMs(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function segmentProgress(nowMs: number, startMs: number, endMs: number, segIndex: number): number {
  const segWidth = 100 / 3;
  const base = segIndex * segWidth;
  if (endMs <= startMs) return base + segWidth;
  const ratio = Math.min(1, Math.max(0, (nowMs - startMs) / (endMs - startMs)));
  return Math.round((base + ratio * segWidth) * 100) / 100;
}

export function resolveTimelineStage(
  input: Omit<BagScheduleTimelineProps, "nowMs"> & { nowMs: number },
): {
  completedCount: number;
  currentIndex: number | null;
  fillPercent: number;
  isOperationalHold: boolean;
} {
  const opensMs = parseMs(input.reservationOpensAt);
  const closesMs = parseMs(input.reservationClosesAt);
  const pickupStartMs = parseMs(input.pickupStartsAt);
  const pickupEndMs = parseMs(input.pickupEndsAt);

  if (
    opensMs === null ||
    closesMs === null ||
    pickupStartMs === null ||
    pickupEndMs === null ||
    opensMs > closesMs ||
    closesMs > pickupStartMs ||
    pickupStartMs > pickupEndMs
  ) {
    return {
      completedCount: 0,
      currentIndex: null,
      fillPercent: 0,
      isOperationalHold: true,
    };
  }

  const isPausedOrSoldOut =
    input.effectiveAvailability === "paused" ||
    input.effectiveAvailability === "sold_out" ||
    input.effectiveAvailability === "not_scheduled";
  const isEarlyClosed = input.effectiveAvailability === "closed" && input.nowMs < closesMs;

  if (input.nowMs < opensMs || input.effectiveAvailability === "opens_later") {
    return {
      completedCount: 0,
      currentIndex: 0,
      fillPercent: 0,
      isOperationalHold: isPausedOrSoldOut || isEarlyClosed,
    };
  }

  if (input.nowMs < closesMs) {
    return {
      completedCount: 1,
      currentIndex: 1,
      fillPercent: segmentProgress(input.nowMs, opensMs, closesMs, 0),
      isOperationalHold: isPausedOrSoldOut || isEarlyClosed,
    };
  }

  if (input.nowMs < pickupStartMs) {
    return {
      completedCount: 2,
      currentIndex: 2,
      fillPercent: segmentProgress(input.nowMs, closesMs, pickupStartMs, 1),
      isOperationalHold: false,
    };
  }

  if (input.nowMs < pickupEndMs) {
    return {
      completedCount: 3,
      currentIndex: 3,
      fillPercent: segmentProgress(input.nowMs, pickupStartMs, pickupEndMs, 2),
      isOperationalHold: false,
    };
  }

  return { completedCount: 4, currentIndex: null, fillPercent: 100, isOperationalHold: false };
}

export function BagScheduleTimeline({
  reservationOpensAt,
  reservationClosesAt,
  pickupStartsAt,
  pickupEndsAt,
  effectiveAvailability,
  nowMs = Date.now(),
}: BagScheduleTimelineProps) {
  const stage = resolveTimelineStage({
    reservationOpensAt,
    reservationClosesAt,
    pickupStartsAt,
    pickupEndsAt,
    effectiveAvailability,
    nowMs,
  });

  const milestones = [
    { key: "open", label: "Mở giữ", time: formatVietnamTime(reservationOpensAt) || "--:--" },
    { key: "cutoff", label: "Đóng giữ", time: formatVietnamTime(reservationClosesAt) || "--:--" },
    { key: "pickup-start", label: "Nhận từ", time: formatVietnamTime(pickupStartsAt) || "--:--" },
    { key: "pickup-end", label: "Kết thúc", time: formatVietnamTime(pickupEndsAt) || "--:--" },
  ] as const;

  return (
    <div
      className="relative py-1"
      role="region"
      aria-label="Tiến độ khung giờ giữ và nhận túi"
      data-testid="bag-schedule-timeline"
    >
      <div
        className="pointer-events-none absolute right-[12.5%] left-[12.5%] top-[10px] h-[2px] bg-[#E8E8E8]"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute right-[12.5%] left-[12.5%] top-[10px] h-[2px]"
        aria-hidden="true"
      >
        <div
          className={`h-full transition-[width] duration-500 ease-out motion-reduce:transition-none ${
            stage.isOperationalHold ? "bg-[#54625E]" : "bg-[#E55A2B]"
          }`}
          style={{ width: `${stage.fillPercent}%` }}
        />
      </div>

      <ol className="relative grid grid-cols-4 gap-1">
        {milestones.map((item, idx) => {
          const isCompleted = idx < stage.completedCount;
          const isCurrent = idx === stage.currentIndex;

          return (
            <li
              key={item.key}
              className="flex min-w-0 flex-col items-center text-center"
              aria-current={isCurrent ? "step" : undefined}
              data-timeline-state={isCompleted ? "completed" : isCurrent ? "current" : "upcoming"}
            >
              <span
                className={`mb-2 inline-block h-3.5 w-3.5 rounded-full border-2 transition-colors motion-reduce:transition-none ${
                  isCompleted
                    ? stage.isOperationalHold
                      ? "border-[#54625E] bg-[#54625E]"
                      : "border-[#E55A2B] bg-[#E55A2B]"
                    : isCurrent
                      ? stage.isOperationalHold
                        ? "border-[#54625E] bg-[#FFFFFF]"
                        : "border-[#E55A2B] bg-[#FFFFFF] shadow-[0_0_0_4px_rgba(229,90,43,0.16)]"
                      : "border-[#D4D8D6] bg-[#FFFFFF]"
                }`}
                aria-hidden="true"
              />
              <span className="truncate text-[11px] leading-tight text-[#54625E] sm:text-[12px]">
                {item.label}
              </span>
              <strong className="mt-0.5 font-sans text-[13px] font-semibold text-[#182420] tabular-nums sm:text-[14px]">
                {item.time}
              </strong>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
