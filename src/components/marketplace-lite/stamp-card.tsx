import { useEffect, useId, useRef } from "react";
import { Link } from "@tanstack/react-router";
import gsap from "gsap";
import { ArrowRight, Gift, Lock } from "lucide-react";
import "./stamp-card.css";

export type StampCount = 0 | 1 | 2 | 3;
export type StampCardMode = "active" | "guest" | "unavailable";
export type StampPreviewState = "0" | "1" | "2" | "3" | "guest" | "unavailable";

export interface StampCardProps {
  /** Number of earned stamps in preview (0 to 3). */
  count: StampCount;
  /** Presentation mode: active progress, signed-out guest, or feature unavailable. */
  mode?: StampCardMode;
  /** Optional override for CTA link behavior in isolated tests. */
  ctaHref?: string;
}

const STAMP_ROTATIONS: readonly number[] = [-6, 4, -3];

const CONTEXTUAL_MESSAGES: Record<StampCount, string> = {
  0: "Bắt đầu hành trình cứu bữa ngon.",
  1: "Còn 2 túi nữa!",
  2: "Còn 1 túi nữa!",
  3: "Một bữa ngon dành riêng cho bạn!",
};

/**
 * Unfinished loyalty preview is strictly gated to development and test environments.
 * Production builds statically evaluate DEV=false and MODE="production", returning false.
 */
export function isStampCardPreviewEnabled(): boolean {
  return Boolean(import.meta.env.DEV || import.meta.env.MODE === "test");
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Custom inline SVG for a filled physical ink stamp:
 * Double circular border, tangerine ink, rescue food bag + heart motif, and "RESCUED" lettering.
 */
function FilledStampArtwork({ slotIndex }: { slotIndex: number }) {
  const arcId = useId();
  return (
    <svg
      viewBox="0 0 80 80"
      className="h-full w-full select-none"
      aria-hidden="true"
    >
      {/* Warm ink-paper background */}
      <circle cx="40" cy="40" r="37" fill="#FFF0E6" />
      {/* Double circular border */}
      <circle
        cx="40"
        cy="40"
        r="36"
        fill="none"
        stroke="#C3441B"
        strokeWidth="2.2"
      />
      <circle
        cx="40"
        cy="40"
        r="31"
        fill="none"
        stroke="#E55A2B"
        strokeWidth="1"
        strokeDasharray="2.5 2"
      />

      {/* Curved "RESCUED" lettering along the top arc */}
      <defs>
        <path id={`${arcId}-top-${slotIndex}`} d="M 15 41 A 25 25 0 0 1 65 41" />
      </defs>
      <text
        fill="#C3441B"
        fontSize="7"
        fontWeight="800"
        letterSpacing="1.6"
        fontFamily="var(--font-display, sans-serif)"
      >
        <textPath href={`#${arcId}-top-${slotIndex}`} startOffset="50%" textAnchor="middle">
          RESCUED
        </textPath>
      </text>

      {/* Rescue food bag silhouette */}
      <path
        d="M31 32 L33.5 26.5 C34 25.5 35 25 36.2 25 H43.8 C45 25 46 25.5 46.5 26.5 L49 32 H31 Z"
        fill="none"
        stroke="#C3441B"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <rect
        x="28.5"
        y="32"
        width="23"
        height="22"
        rx="3.5"
        fill="#E55A2B"
        fillOpacity="0.14"
        stroke="#C3441B"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      {/* Folded top crease on food bag */}
      <path
        d="M32 36.5 H48"
        stroke="#C3441B"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeOpacity="0.7"
      />

      {/* Heart motif centered on the rescue bag */}
      <path
        d="M40 49.2 C40 49.2 34.4 45.6 34.4 42.1 C34.4 40.3 35.8 39 37.5 39 C38.6 39 39.5 39.6 40 40.4 C40.5 39.6 41.4 39 42.5 39 C44.2 39 45.6 40.3 45.6 42.1 C45.6 45.6 40 49.2 40 49.2 Z"
        fill="#E55A2B"
      />

      {/* Subtle slot index mark at bottom */}
      <text
        x="40"
        y="64"
        textAnchor="middle"
        fill="#C3441B"
        fontSize="6.5"
        fontWeight="700"
        letterSpacing="0.8"
      >
        0{slotIndex + 1}
      </text>
    </svg>
  );
}

/**
 * Custom inline SVG for the 4th reward slot ("TẶNG 1") with locked vs unlocked visual treatment.
 */
function GiftSlotArtwork({ unlocked }: { unlocked: boolean }) {
  return (
    <div className="flex flex-col items-center justify-center gap-0.5 text-center">
      {unlocked ? (
        <Gift size={20} className="text-[#C3441B]" strokeWidth={2.1} aria-hidden="true" />
      ) : (
        <Lock size={15} className="text-[#54625E]/75" strokeWidth={2} aria-hidden="true" />
      )}
      <span
        className={`rounded-full px-1.5 py-0.5 font-display text-[9.5px] font-extrabold tracking-wide uppercase sm:text-[10px] ${
          unlocked
            ? "bg-[#C3441B] text-white"
            : "bg-[#E8E8E8]/80 text-[#54625E]"
        }`}
      >
        TẶNG 1
      </span>
    </div>
  );
}

export function StampCard({ count, mode = "active" }: StampCardProps) {
  const effectiveCount: StampCount = mode === "active" ? count : 0;
  const isCompleted = mode === "active" && effectiveCount === 3;
  const progressRatio = effectiveCount / 3;

  const stampRefs = useRef<Array<HTMLDivElement | null>>([null, null, null]);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const rewardSlotRef = useRef<HTMLDivElement | null>(null);
  const prevCountRef = useRef<StampCount>(effectiveCount);
  const prevModeRef = useRef<StampCardMode>(mode);

  useEffect(() => {
    const prevCount = prevCountRef.current;
    const prevMode = prevModeRef.current;
    prevCountRef.current = effectiveCount;
    prevModeRef.current = mode;

    if (mode !== "active") {
      if (progressBarRef.current) {
        gsap.set(progressBarRef.current, { scaleX: 0 });
      }
      return;
    }

    // Do not replay animations on initial mount or page refresh; only animate when progress advances.
    const shouldAnimate = prevMode === "active" && effectiveCount > prevCount;
    const reduced = prefersReducedMotion();

    if (!shouldAnimate || reduced) {
      stampRefs.current.forEach((el, idx) => {
        if (!el) return;
        if (idx < effectiveCount) {
          gsap.set(el, {
            scale: 1,
            opacity: 1,
            y: 0,
            rotation: STAMP_ROTATIONS[idx] ?? 0,
          });
        }
      });
      if (progressBarRef.current) {
        gsap.set(progressBarRef.current, { scaleX: progressRatio });
      }
      if (rewardSlotRef.current) {
        gsap.set(rewardSlotRef.current, { scale: 1, opacity: 1 });
      }
      return;
    }

    const ctx = gsap.context(() => {
      const tl = gsap.timeline();

      // Animate each newly earned stamp in sequence
      for (let idx = prevCount; idx < effectiveCount; idx++) {
        const el = stampRefs.current[idx];
        if (!el) continue;
        const targetRot = STAMP_ROTATIONS[idx] ?? 0;

        tl.fromTo(
          el,
          { scale: 1.42, opacity: 0, y: -8, rotation: targetRot - 14 },
          {
            scale: 0.92,
            opacity: 1,
            y: 0,
            rotation: targetRot,
            duration: 0.18,
            ease: "power3.in",
          },
          idx === prevCount ? 0 : ">-0.06"
        ).to(el, {
          scale: 1,
          duration: 0.14,
          ease: "power2.out",
        });
      }

      if (progressBarRef.current) {
        tl.fromTo(
          progressBarRef.current,
          { scaleX: prevCount / 3 },
          {
            scaleX: progressRatio,
            duration: 0.28,
            ease: "power2.out",
          },
          "<0.05"
        );
      }

      if (effectiveCount === 3 && rewardSlotRef.current) {
        tl.fromTo(
          rewardSlotRef.current,
          { scale: 0.92, opacity: 0.65 },
          {
            scale: 1,
            opacity: 1,
            duration: 0.24,
            ease: "power2.out",
          },
          "-=0.1"
        );
      }
    });

    return () => ctx.revert();
  }, [effectiveCount, mode, progressRatio]);

  const contextMessage =
    mode === "guest"
      ? "Đăng nhập Dinner Pass để theo dõi hành trình cứu bữa ngon."
      : mode === "unavailable"
      ? "Thẻ tích tem hiện chưa mở trên hệ thống."
      : CONTEXTUAL_MESSAGES[effectiveCount];

  return (
    <section
      aria-label="Thẻ tích tem THE RESCUE CLUB"
      data-testid="vnvh-stamp-card"
      data-stamp-mode={mode}
      data-stamp-count={effectiveCount}
      className={`vnvh-stamp-card print:hidden ${
        isCompleted ? "vnvh-stamp-card--completed" : ""
      }`}
    >
      {/* Top Tangerine Accent Rule */}
      <div className="vnvh-stamp-card__top-strip" aria-hidden="true" />

      {/* Upper Ticket Section: Brand Header + 4 Stamp Slots */}
      <div className="vnvh-stamp-card__paper px-4 pt-4 pb-5 sm:px-6 sm:pt-5 sm:pb-6">
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-bold tracking-[0.09em] text-[#C3441B] uppercase">
              THE RESCUE CLUB
            </p>
            {mode === "active" && (
              <div
                className={`shrink-0 rounded-full border px-3 py-0.5 text-[12px] font-bold tabular-nums ${
                  isCompleted
                    ? "border-[#C3441B] bg-[#C3441B] text-white"
                    : "border-[#FFD9C2] bg-white text-[#C3441B]"
                }`}
                aria-live="polite"
              >
                {effectiveCount}/3 túi
              </div>
            )}
          </div>
          <h2 className="font-display text-[21px] leading-tight font-bold tracking-[-0.02em] text-[#182420] sm:text-[25px]">
            Cứu 3 túi, vui thêm 1 bữa.
          </h2>
          <p className="text-[13.5px] leading-snug text-[#54625E]">
            Một chút ngon lành. Một chút tử tế.
          </p>
        </div>

        {/* 4-Slot Stamp Grid (01, 02, 03 + TẶNG 1) */}
        <div
          className="mt-5 grid grid-cols-4 gap-2 sm:gap-3.5"
          role="list"
          aria-label="Các ô tem tích lũy"
        >
          {[0, 1, 2].map((slotIdx) => {
            const isFilled = mode === "active" && slotIdx < effectiveCount;
            const slotNumber = `0${slotIdx + 1}`;
            return (
              <div
                key={slotNumber}
                role="listitem"
                aria-label={
                  isFilled
                    ? `Tem ${slotNumber}: đã nhận`
                    : `Tem ${slotNumber}: chưa nhận`
                }
                className="flex flex-col items-center"
              >
                {isFilled ? (
                  <div
                    ref={(el) => {
                      stampRefs.current[slotIdx] = el;
                    }}
                    style={{ transform: `rotate(${STAMP_ROTATIONS[slotIdx]}deg)` }}
                    className="vnvh-stamp-slot"
                  >
                    <FilledStampArtwork slotIndex={slotIdx} />
                  </div>
                ) : (
                  <div className="vnvh-stamp-slot vnvh-stamp-slot--empty">
                    <span className="font-display text-[14px] font-bold tracking-tight text-[#C3441B]/65 sm:text-[15px]">
                      {slotNumber}
                    </span>
                  </div>
                )}
              </div>
            );
          })}

          {/* 4th Gift Slot ("TẶNG 1") */}
          <div
            role="listitem"
            aria-label={
              isCompleted
                ? "Phần thưởng TẶNG 1: đã mở khóa"
                : "Phần thưởng TẶNG 1: chưa mở khóa"
            }
            className="flex flex-col items-center"
          >
            <div
              ref={rewardSlotRef}
              className={`vnvh-stamp-slot ${
                isCompleted
                  ? "vnvh-stamp-slot--unlocked"
                  : "vnvh-stamp-slot--locked"
              }`}
            >
              <GiftSlotArtwork unlocked={isCompleted} />
            </div>
          </div>
        </div>

        {/* Progress Bar */}
        {mode === "active" && (
          <div className="mt-5 space-y-2">
            <div
              role="progressbar"
              aria-label="Tiến độ tích tem"
              aria-valuemin={0}
              aria-valuemax={3}
              aria-valuenow={effectiveCount}
              className="h-2 w-full overflow-hidden rounded-full bg-[#FFD9C2]/70"
            >
              <div
                ref={progressBarRef}
                style={{
                  transform: `scaleX(${progressRatio})`,
                  transformOrigin: "left center",
                }}
                className="h-full w-full rounded-full bg-[#E55A2B]"
              />
            </div>

            <div className="flex items-center justify-between gap-2 text-[13px]">
              <p
                aria-live="polite"
                className={`font-semibold ${
                  isCompleted ? "text-[#C3441B]" : "text-[#182420]"
                }`}
              >
                {contextMessage}
              </p>
              <span className="shrink-0 text-[12px] font-medium text-[#54625E] tabular-nums">
                {effectiveCount}/3
              </span>
            </div>
          </div>
        )}

        {mode !== "active" && (
          <p className="mt-4 text-[13px] font-medium text-[#54625E]">
            {contextMessage}
          </p>
        )}
      </div>

      {/* Ticket-Style Perforated Divider */}
      <div className="vnvh-stamp-divider" aria-hidden="true">
        <div className="vnvh-stamp-divider__line" />
      </div>

      {/* Lower Ticket Stub: Contextual CTA */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white px-4 pt-2 pb-4 sm:px-6 sm:pb-5">
        <p className="text-[12.5px] leading-snug text-[#54625E]">
          {mode === "guest"
            ? "Xác thực email để lưu giữ mọi phần ăn bạn đã cứu."
            : mode === "unavailable"
            ? "Bạn vẫn có thể xem vé và đặt giữ túi bình thường."
            : isCompleted
            ? "Bản xem trước giao diện phần thưởng (chưa mở đổi quà thực tế)."
            : "Mỗi túi giải cứu thành công sẽ góp thêm 1 dấu tem."}
        </p>

        {mode !== "unavailable" && (
          <Link
            to="/explore"
            className={`inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-[12px] px-4 py-2 text-[13.5px] font-semibold transition-colors sm:w-auto ${
              isCompleted
                ? "bg-[#C3441B] text-white hover:bg-[#A63612]"
                : "border border-[#FFD9C2] bg-[#FFF0E6] text-[#C3441B] hover:border-[#E55A2B] hover:bg-[#FFE3D1]"
            }`}
          >
            <span>
              {isCompleted
                ? "Xem thực đơn hôm nay"
                : "Khám phá túi hôm nay"}
            </span>
            <ArrowRight size={15} aria-hidden="true" />
          </Link>
        )}
      </div>
    </section>
  );
}

export interface StampCardPreviewControlsProps {
  value: StampPreviewState;
  onChange: (next: StampPreviewState) => void;
}

const PREVIEW_OPTIONS: Array<{ id: StampPreviewState; label: string }> = [
  { id: "0", label: "0/3" },
  { id: "1", label: "1/3" },
  { id: "2", label: "2/3" },
  { id: "3", label: "3/3" },
  { id: "guest", label: "Khách" },
  { id: "unavailable", label: "Chưa mở" },
];

/**
 * Development-only preview switcher for Product Owner verification.
 * Never rendered when isStampCardPreviewEnabled() is false.
 */
export function StampCardPreviewControls({
  value,
  onChange,
}: StampCardPreviewControlsProps) {
  if (!isStampCardPreviewEnabled()) {
    return null;
  }

  return (
    <div
      data-testid="stamp-preview-controls"
      className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-dashed border-[#D4D8D6] bg-[#F7F8F7] px-3.5 py-2.5 text-[12px] print:hidden"
    >
      <span className="font-semibold text-[#54625E]">
        Xem trước PO (Dev only):
      </span>
      <div
        className="flex flex-wrap items-center gap-1.5"
        role="group"
        aria-label="Chọn trạng thái xem trước thẻ tích tem"
      >
        {PREVIEW_OPTIONS.map((option) => {
          const active = value === option.id;
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(option.id)}
              className={`min-h-[34px] rounded-[8px] px-2.5 py-1 font-semibold transition-colors ${
                active
                  ? "bg-[#182420] text-white"
                  : "border border-[#D4D8D6] bg-white text-[#182420] hover:border-[#E55A2B] hover:text-[#C3441B]"
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
