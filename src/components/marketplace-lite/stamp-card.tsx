import { useEffect, useId, useRef } from "react";
import gsap from "gsap";
import { Gift, Lock, Sparkles } from "lucide-react";
import "./stamp-card.css";

export type StampCount = 0 | 1 | 2 | 3;
export type StampCardMode = "active" | "guest" | "unavailable";
export type StampPreviewState = "0" | "1" | "2" | "3" | "guest" | "unavailable";

export interface StampCardProps {
  /** Number of earned stamps in preview (0 to 3). */
  count: StampCount;
  /** Presentation mode: active progress, signed-out guest, or feature unavailable. */
  mode?: StampCardMode;
}

const STAMP_ROTATIONS: readonly number[] = [-6, 5, -4];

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
 * Stamp 01: Classic Rescue Paper Bag + Heart Seal ("RESCUED · 01")
 */
function StampSealOne({ arcId }: { arcId: string }) {
  return (
    <svg viewBox="0 0 80 80" className="h-full w-full select-none" aria-hidden="true">
      <circle cx="40" cy="40" r="37" fill="#FFFFFF" />
      <circle cx="40" cy="40" r="36" fill="none" stroke="#C3441B" strokeWidth="2.4" />
      <circle
        cx="40"
        cy="40"
        r="31"
        fill="none"
        stroke="#E55A2B"
        strokeWidth="1.1"
        strokeDasharray="2.5 2"
      />
      <defs>
        <path id={`${arcId}-1`} d="M 15 41 A 25 25 0 0 1 65 41" />
      </defs>
      <text
        fill="#C3441B"
        fontSize="6.8"
        fontWeight="800"
        letterSpacing="1.6"
        fontFamily="var(--font-display, sans-serif)"
      >
        <textPath href={`#${arcId}-1`} startOffset="50%" textAnchor="middle">
          RESCUED
        </textPath>
      </text>
      {/* Folded rescue bag */}
      <path
        d="M31 32 L33.5 26.5 C34 25.5 35 25 36.2 25 H43.8 C45 25 46 25.5 46.5 26.5 L49 32 Z"
        fill="#FF884D"
        fillOpacity="0.25"
        stroke="#C3441B"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <rect
        x="28.5"
        y="32"
        width="23"
        height="21.5"
        rx="3.5"
        fill="#FFF0E6"
        stroke="#C3441B"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M40 48.2 C40 48.2 34.4 44.6 34.4 41.2 C34.4 39.4 35.8 38.2 37.5 38.2 C38.6 38.2 39.5 38.8 40 39.6 C40.5 38.8 41.4 38.2 42.5 38.2 C44.2 38.2 45.6 39.4 45.6 41.2 C45.6 44.6 40 48.2 40 48.2 Z"
        fill="#E55A2B"
      />
      <text x="40" y="64" textAnchor="middle" fill="#C3441B" fontSize="6.5" fontWeight="800">
        01
      </text>
    </svg>
  );
}

/**
 * Stamp 02: Steaming Warm Dinner Bowl + Chopsticks ("NGON! · 02")
 */
function StampSealTwo({ arcId }: { arcId: string }) {
  return (
    <svg viewBox="0 0 80 80" className="h-full w-full select-none" aria-hidden="true">
      <circle cx="40" cy="40" r="37" fill="#FFF6E3" />
      <circle cx="40" cy="40" r="36" fill="none" stroke="#E55A2B" strokeWidth="2.4" />
      <circle
        cx="40"
        cy="40"
        r="31"
        fill="none"
        stroke="#182420"
        strokeWidth="1"
        strokeDasharray="3 2"
      />
      <defs>
        <path id={`${arcId}-2`} d="M 15 41 A 25 25 0 0 1 65 41" />
      </defs>
      <text
        fill="#182420"
        fontSize="6.8"
        fontWeight="800"
        letterSpacing="1.8"
        fontFamily="var(--font-display, sans-serif)"
      >
        <textPath href={`#${arcId}-2`} startOffset="50%" textAnchor="middle">
          NGON LÀNH
        </textPath>
      </text>
      {/* Aroma wisps */}
      <path
        d="M35 28 C34 26 36 24.5 35 22.5 M40 27.5 C39 25.5 41 24 40 22 M45 28 C44 26 46 24.5 45 22.5"
        fill="none"
        stroke="#E55A2B"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      {/* Chopsticks */}
      <path
        d="M44 33 L54 25 M46 35.5 L55.5 29"
        stroke="#182420"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      {/* Warm bowl */}
      <path
        d="M25 36 H55 C55 46.5 48.5 53 40 53 C31.5 53 25 46.5 25 36 Z"
        fill="#E55A2B"
        fillOpacity="0.18"
        stroke="#C3441B"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path d="M34 53.5 H46" stroke="#C3441B" strokeWidth="2" strokeLinecap="round" />
      <text x="40" y="64.5" textAnchor="middle" fill="#C3441B" fontSize="6.5" fontWeight="800">
        02
      </text>
    </svg>
  );
}

/**
 * Stamp 03: Surprise Meal Box + Leaf Sprout ("TỬ TẾ · 03")
 */
function StampSealThree({ arcId }: { arcId: string }) {
  return (
    <svg viewBox="0 0 80 80" className="h-full w-full select-none" aria-hidden="true">
      <circle cx="40" cy="40" r="37" fill="#FFFFFF" />
      <circle cx="40" cy="40" r="36" fill="none" stroke="#182420" strokeWidth="2.2" />
      <circle cx="40" cy="40" r="31.5" fill="none" stroke="#E55A2B" strokeWidth="1.5" />
      <defs>
        <path id={`${arcId}-3`} d="M 15 41 A 25 25 0 0 1 65 41" />
      </defs>
      <text
        fill="#C3441B"
        fontSize="6.8"
        fontWeight="800"
        letterSpacing="1.8"
        fontFamily="var(--font-display, sans-serif)"
      >
        <textPath href={`#${arcId}-3`} startOffset="50%" textAnchor="middle">
          TỬ TẾ · HERO
        </textPath>
      </text>
      {/* Ribbon box */}
      <rect
        x="27.5"
        y="34"
        width="25"
        height="19"
        rx="3"
        fill="#FF884D"
        fillOpacity="0.22"
        stroke="#182420"
        strokeWidth="1.9"
      />
      <path d="M40 34 V53 M27.5 41.5 H52.5" stroke="#C3441B" strokeWidth="1.8" />
      {/* Leaf bow */}
      <path
        d="M40 34 C37 29.5 32.5 29.5 33.5 33 C34.2 35 37.5 34.5 40 34 Z M40 34 C43 29.5 47.5 29.5 46.5 33 C45.8 35 42.5 34.5 40 34 Z"
        fill="#E55A2B"
        stroke="#C3441B"
        strokeWidth="1.2"
      />
      <text x="40" y="64" textAnchor="middle" fill="#182420" fontSize="6.5" fontWeight="800">
        03
      </text>
    </svg>
  );
}

function StampSeal({ slotIndex }: { slotIndex: number }) {
  const arcId = useId();
  if (slotIndex === 0) return <StampSealOne arcId={arcId} />;
  if (slotIndex === 1) return <StampSealTwo arcId={arcId} />;
  return <StampSealThree arcId={arcId} />;
}

/**
 * 4th Reward Slot ("TẶNG 1") with locked vs unlocked collectible seal treatment.
 */
function RewardSlotArtwork({ unlocked }: { unlocked: boolean }) {
  return (
    <div className="flex flex-col items-center justify-center gap-0.5 text-center">
      {unlocked ? (
        <div className="relative flex items-center justify-center">
          <Gift size={20} className="text-[#C3441B]" strokeWidth={2.2} aria-hidden="true" />
          <Sparkles
            size={11}
            className="absolute -top-1.5 -right-2 text-[#E55A2B]"
            aria-hidden="true"
          />
        </div>
      ) : (
        <Lock size={15} className="text-[#C3441B]/70" strokeWidth={2} aria-hidden="true" />
      )}
      <span
        className={`rounded-full px-1.5 py-0.5 font-display text-[9.5px] font-extrabold tracking-wide uppercase sm:text-[10px] ${
          unlocked
            ? "bg-[#C3441B] text-white"
            : "bg-[#FFD9C2]/70 text-[#C3441B]"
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

  const stampRefs = useRef<Array<HTMLDivElement | null>>([null, null, null]);
  const segmentRefs = useRef<Array<HTMLDivElement | null>>([null, null, null]);
  const rewardSlotRef = useRef<HTMLDivElement | null>(null);
  const prevCountRef = useRef<StampCount>(effectiveCount);
  const prevModeRef = useRef<StampCardMode>(mode);

  useEffect(() => {
    const prevCount = prevCountRef.current;
    const prevMode = prevModeRef.current;
    prevCountRef.current = effectiveCount;
    prevModeRef.current = mode;

    if (mode !== "active") {
      segmentRefs.current.forEach((seg) => {
        if (seg) gsap.set(seg, { scaleX: 0, opacity: 0.4 });
      });
      return;
    }

    const shouldAnimate = prevMode === "active" && effectiveCount > prevCount;
    const reduced = prefersReducedMotion();

    if (!shouldAnimate || reduced) {
      stampRefs.current.forEach((el, idx) => {
        if (el && idx < effectiveCount) {
          gsap.set(el, {
            scale: 1,
            opacity: 1,
            y: 0,
            rotation: STAMP_ROTATIONS[idx] ?? 0,
          });
        }
      });
      segmentRefs.current.forEach((seg, idx) => {
        if (seg) {
          gsap.set(seg, {
            scaleX: idx < effectiveCount ? 1 : 0,
            opacity: idx < effectiveCount ? 1 : 0.4,
          });
        }
      });
      if (rewardSlotRef.current) {
        gsap.set(rewardSlotRef.current, { scale: 1, opacity: 1 });
      }
      return;
    }

    const ctx = gsap.context(() => {
      const tl = gsap.timeline();

      for (let idx = prevCount; idx < effectiveCount; idx++) {
        const el = stampRefs.current[idx];
        const seg = segmentRefs.current[idx];
        const targetRot = STAMP_ROTATIONS[idx] ?? 0;

        if (el) {
          tl.fromTo(
            el,
            { scale: 1.38, opacity: 0, y: -10, rotation: targetRot - 16 },
            {
              scale: 0.9,
              opacity: 1,
              y: 0,
              rotation: targetRot,
              duration: 0.17,
              ease: "power3.in",
            },
            idx === prevCount ? 0 : ">-0.05"
          ).to(el, {
            scale: 1,
            duration: 0.14,
            ease: "back.out(2)",
          });
        }

        if (seg) {
          tl.fromTo(
            seg,
            { scaleX: 0, opacity: 0.4 },
            { scaleX: 1, opacity: 1, duration: 0.22, ease: "power2.out" },
            "<0.05"
          );
        }
      }

      if (effectiveCount === 3 && rewardSlotRef.current) {
        tl.fromTo(
          rewardSlotRef.current,
          { scale: 0.88, opacity: 0.6 },
          { scale: 1, opacity: 1, duration: 0.26, ease: "back.out(1.7)" },
          "-=0.08"
        );
      }
    });

    return () => ctx.revert();
  }, [effectiveCount, mode]);

  const contextMessage =
    mode === "guest"
      ? "Đăng nhập Dinner Pass để giữ tem."
      : mode === "unavailable"
      ? "Thẻ tích tem hiện chưa mở."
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
      {/* Full-bleed Header Band (no tapered border-radius defect) */}
      <div className="vnvh-stamp-card__band">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`font-display text-[11.5px] font-extrabold tracking-[0.1em] uppercase ${
              isCompleted ? "text-[#C3441B]" : "text-[#FFF0E6]"
            }`}
          >
            THE RESCUE CLUB
          </span>
          {isStampCardPreviewEnabled() && (
            <span
              className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold tracking-wider uppercase ${
                isCompleted
                  ? "border border-[#FFD9C2] bg-[#FFF0E6] text-[#C3441B]"
                  : "bg-white/15 text-white/95"
              }`}
            >
              Xem trước
            </span>
          )}
        </div>

        {mode === "active" && (
          <span
            className={`shrink-0 rounded-full px-2.5 py-0.5 font-display text-[12px] font-extrabold tabular-nums ${
              isCompleted
                ? "bg-[#C3441B] text-white"
                : "bg-white text-[#C3441B]"
            }`}
            aria-live="polite"
          >
            {effectiveCount}/3
          </span>
        )}
      </div>

      {/* Main Warm Peach Collectible Paper Surface */}
      <div className="vnvh-stamp-card__body px-4 pt-3.5 pb-4 sm:px-5 sm:pt-4 sm:pb-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
          <h2 className="font-display text-[19px] leading-tight font-extrabold tracking-[-0.02em] text-[#182420] sm:text-[22px]">
            Cứu 3 túi, vui thêm 1 bữa.
          </h2>
          <p className="text-[12px] font-medium text-[#54625E]">
            Một chút ngon lành. Một chút tử tế.
          </p>
        </div>

        {/* 4 Collectible Slots (01, 02, 03 + TẶNG 1) */}
        <div
          className="mt-3.5 grid grid-cols-4 gap-2 sm:gap-3"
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
                  isFilled ? `Tem ${slotNumber}: đã nhận` : `Tem ${slotNumber}: chưa nhận`
                }
                className="flex flex-col items-center"
              >
                {isFilled ? (
                  <div
                    ref={(el) => {
                      stampRefs.current[slotIdx] = el;
                    }}
                    style={{ transform: `rotate(${STAMP_ROTATIONS[slotIdx] ?? 0}deg)` }}
                    className="vnvh-stamp-slot"
                  >
                    <StampSeal slotIndex={slotIdx} />
                  </div>
                ) : (
                  <div className="vnvh-stamp-slot vnvh-stamp-slot--empty">
                    <span className="font-display text-[14px] font-bold text-[#C3441B]/75">
                      {slotNumber}
                    </span>
                  </div>
                )}
              </div>
            );
          })}

          {/* 4th Reward Slot ("TẶNG 1") */}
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
                isCompleted ? "vnvh-stamp-slot--unlocked" : "vnvh-stamp-slot--locked"
              }`}
            >
              <RewardSlotArtwork unlocked={isCompleted} />
            </div>
          </div>
        </div>

        {/* Ticket Perforation */}
        <div className="vnvh-stamp-perforation mt-3" aria-hidden="true">
          <div className="vnvh-stamp-perforation__rule" />
        </div>

        {/* Compact Progress Strip + Single Contextual Status Line (Zero CTA, Zero Redundancy) */}
        {mode === "active" ? (
          <div className="mt-1.5 space-y-2">
            <div
              role="progressbar"
              aria-label="Tiến độ tích tem"
              aria-valuemin={0}
              aria-valuemax={3}
              aria-valuenow={effectiveCount}
              className="grid grid-cols-3 gap-1.5"
            >
              {[0, 1, 2].map((segIdx) => {
                const filled = segIdx < effectiveCount;
                return (
                  <div
                    key={segIdx}
                    className="h-1.5 overflow-hidden rounded-full bg-[#FFD9C2]"
                  >
                    <div
                      ref={(el) => {
                        segmentRefs.current[segIdx] = el;
                      }}
                      style={{
                        transform: `scaleX(${filled ? 1 : 0})`,
                        transformOrigin: "left center",
                        opacity: filled ? 1 : 0.4,
                      }}
                      className="h-full w-full rounded-full bg-[#C3441B]"
                    />
                  </div>
                );
              })}
            </div>

            <p
              aria-live="polite"
              className={`text-[13px] font-semibold ${
                isCompleted ? "text-[#C3441B]" : "text-[#182420]"
              }`}
            >
              {contextMessage}
            </p>
          </div>
        ) : (
          <p className="mt-1.5 text-[13px] font-semibold text-[#54625E]">
            {contextMessage}
          </p>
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
 * Compact development-only preview switcher for Product Owner inspection.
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
      className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-dashed border-[#D4D8D6] bg-[#F7F8F7] px-3 py-2 text-[11.5px] print:hidden"
    >
      <span className="font-semibold text-[#54625E]">Xem trước PO (Dev):</span>
      <div
        className="flex flex-wrap items-center gap-1"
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
              className={`min-h-[32px] rounded-[8px] px-2.5 py-1 font-semibold transition-colors ${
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
