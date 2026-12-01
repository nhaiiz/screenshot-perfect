import { useEffect, useRef } from "react";
import gsap from "gsap";
import { ArrowRight, Clock3, Gift, ShieldAlert } from "lucide-react";
import type { LoyaltyCardData } from "@/lib/marketplace/loyalty-api";
import "./stamp-card.css";

export type StampCount = 0 | 1 | 2 | 3;
export type StampCardMode = "active" | "guest" | "unavailable" | "loading" | "error";
export type StampPreviewState = "0" | "1" | "2" | "3" | "guest" | "unavailable";

export interface StampCardProps {
  /** Number of earned stamps in preview (0 to 3). Ignored when `loyalty` is passed. */
  count?: StampCount;
  /** Presentation mode: active progress, signed-out guest, loading, error, or feature unavailable. */
  mode?: StampCardMode;
  /** Authoritative loyalty snapshot from GET /api/v2/me/loyalty. */
  loyalty?: LoyaltyCardData | null;
  /** Compact error banner text when loyalty fetch failed. */
  errorMessage?: string | null;
  /** Notice shown when a provisional stamp was revoked during reconciliation. */
  revocationNotice?: string | null;
  /** Callback when customer taps the unlocked Golden Ticket to open reward selection. */
  onRedeemClick?: () => void;
  /** Callback when customer taps to open an already-held reward reservation ticket. */
  onViewHeldTicket?: () => void;
  /** Development-only callback when PO taps the next empty slot to preview earning animation. */
  onPreviewIncrement?: (nextCount: StampCount) => void;
}

const STAMP_ROTATIONS: readonly number[] = [-7, 6, -5];
const STAMP_LABELS = ["Túi 1", "Túi 2", "Túi 3"] as const;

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
 * Stamp 01 — Rescue Bag: Collectible food rescue bag with heart motif & sticker seal.
 */
function StickerRescueBag() {
  return (
    <svg viewBox="0 0 100 100" className="h-full w-full select-none" aria-hidden="true">
      <circle
        cx="50"
        cy="50"
        r="44"
        fill="none"
        stroke="#C3441B"
        strokeWidth="2"
        strokeDasharray="3 3"
      />
      {/* Bag handle */}
      <path
        d="M39 36 C39 23 61 23 61 36"
        fill="none"
        stroke="#C3441B"
        strokeWidth="4.2"
        strokeLinecap="round"
      />
      {/* Paper bag silhouette */}
      <path
        d="M29 36 H71 L67 75 C66.7 77.2 65 78.5 62.8 78.5 H37.2 C35 78.5 33.3 77.2 33 75 Z"
        fill="#E55A2B"
      />
      {/* Folded top cuff */}
      <path d="M30 43 H70" stroke="#FFF6E3" strokeWidth="2.2" strokeOpacity="0.5" />
      {/* Heart motif */}
      <path
        d="M50 67 C42 61.2 39.5 56.5 42.5 53 C44.7 50.5 48.2 51.5 50 54 C51.8 51.5 55.3 50.5 57.5 53 C60.5 56.5 58 61.2 50 67 Z"
        fill="#FFF6E3"
      />
      {/* Tiny sparkle */}
      <circle cx="72" cy="27" r="2.6" fill="#F2A93B" />
    </svg>
  );
}

/**
 * Stamp 02 — Warm Meal: Expressive steaming dinner bowl with chopsticks.
 */
function StickerWarmMeal() {
  return (
    <svg viewBox="0 0 100 100" className="h-full w-full select-none" aria-hidden="true">
      <circle
        cx="50"
        cy="50"
        r="44"
        fill="none"
        stroke="#E55A2B"
        strokeWidth="2"
        strokeDasharray="3 3"
      />
      {/* Aroma swirls */}
      <path
        d="M38 41 C34 35 42 32 38 25 M50 40 C46 34 54 31 50 24 M62 41 C58 35 66 32 62 25"
        fill="none"
        stroke="#C3441B"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      {/* Chopsticks */}
      <path
        d="M58 46 L76 31 M61 50 L78 38"
        stroke="#182420"
        strokeWidth="3"
        strokeLinecap="round"
      />
      {/* Warm bowl */}
      <path
        d="M24 50 H76 C76 66 64.5 76 50 76 C35.5 76 24 66 24 50 Z"
        fill="#E55A2B"
      />
      {/* Bowl rim & base */}
      <path d="M23 50 H77" stroke="#C3441B" strokeWidth="3.5" strokeLinecap="round" />
      <path d="M40 78 H60" stroke="#C3441B" strokeWidth="3.5" strokeLinecap="round" />
      {/* Playful bowl highlight */}
      <path
        d="M33 58 C34.5 64 38.5 67.5 43 69"
        fill="none"
        stroke="#FFF6E3"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Stamp 03 — Kind Heart: Layered kindness heart with leaf sprout.
 */
function StickerKindHeart() {
  return (
    <svg viewBox="0 0 100 100" className="h-full w-full select-none" aria-hidden="true">
      <circle
        cx="50"
        cy="50"
        r="44"
        fill="none"
        stroke="#182420"
        strokeWidth="2"
        strokeDasharray="3 3"
      />
      {/* Sprout leaf above heart */}
      <path
        d="M50 31 C50 22 59 19 64 21 C63 27 57 31 50 31 Z"
        fill="#287A4D"
      />
      <path
        d="M50 31 C50 24 43 21 39 23 C40 28 45 31 50 31 Z"
        fill="#F2A93B"
      />
      {/* Bold heart */}
      <path
        d="M50 76 C24 59 27 36 40 36 C45.5 36 49 39 50 42.5 C51 39 54.5 36 60 36 C73 36 76 59 50 76 Z"
        fill="#C3441B"
      />
      {/* Inner heart shine */}
      <path
        d="M37 45 C37 42.5 39 41 41.5 41"
        fill="none"
        stroke="#FFF6E3"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

function StickerArtwork({ slotIndex }: { slotIndex: number }) {
  if (slotIndex === 0) return <StickerRescueBag />;
  if (slotIndex === 1) return <StickerWarmMeal />;
  return <StickerKindHeart />;
}

/**
 * 4th Slot — "The Golden Ticket" reward stub (locked vs unlocked).
 */
function GoldenTicketArtwork({ unlocked }: { unlocked: boolean }) {
  return (
    <>
      <svg
        viewBox="0 0 48 48"
        className={`h-7 w-7 sm:h-8 sm:w-8 ${unlocked ? "text-[#C3441B]" : "text-white/85"}`}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="6" y="18" width="36" height="8" rx="2" fill={unlocked ? "#FFF6E3" : "none"} />
        <path d="M9 26 v15 h30 V26" fill={unlocked ? "#F2A93B" : "none"} fillOpacity={unlocked ? "0.28" : "0"} />
        <path d="M24 18 v23" />
        <path d="M24 18 c-4-9 -13-8 -11-3 c1 3 8 3 11 3 z" />
        <path d="M24 18 c4-9 13-8 11-3 c-1 3 -8 3 -11 3 z" />
      </svg>
      <span
        className={`rounded-full px-1.5 py-0.5 font-display text-[9px] font-extrabold tracking-wider uppercase ${
          unlocked
            ? "bg-[#C3441B] text-white"
            : "bg-white/20 text-white"
        }`}
      >
        TẶNG 1
      </span>
    </>
  );
}

interface LoyaltyMotionSnapshot {
  cardId: string | null;
  cardRevision: number | null;
  displayed: StampCount;
  confirmed: StampCount;
  pendingSourceIds: string[];
  rewardAvailable: boolean;
}

function clampStampCount(n: number): StampCount {
  if (n <= 0) return 0;
  if (n === 1) return 1;
  if (n === 2) return 2;
  return 3;
}

function resolveAuthoritativeMessage(loyalty: LoyaltyCardData): string {
  const confirmed = clampStampCount(loyalty.confirmedStamps ?? loyalty.stamps);
  const pending = clampStampCount(loyalty.pendingStamps ?? 0);
  const displayed = clampStampCount(loyalty.displayedStamps ?? confirmed + pending);

  if (loyalty.state === "inactive") {
    return "Thẻ tích tem hiện chưa mở.";
  }

  if (loyalty.reward) {
    if (loyalty.reward.state === "available") {
      return "Một bữa ngon dành riêng cho bạn!";
    }
    if (loyalty.reward.state === "held") {
      return "Bữa tặng đang chờ bạn đến nhận.";
    }
    return "Quyền bữa tặng đang được kiểm tra lại. Vui lòng chờ đối soát.";
  }

  if (loyalty.confirmationPending || (displayed === 3 && pending > 0)) {
    return "Đủ dấu rồi! Đang chờ xác nhận.";
  }

  if (pending > 0) {
    return "Dấu mới đang chờ xác nhận.";
  }

  if (loyalty.earningOpen === false) {
    return "Chiến dịch tích dấu đã tạm đóng.";
  }

  return CONTEXTUAL_MESSAGES[confirmed];
}

export function StampCard({
  count = 0,
  mode: explicitMode,
  loyalty,
  errorMessage,
  revocationNotice,
  onRedeemClick,
  onViewHeldTicket,
  onPreviewIncrement,
}: StampCardProps) {
  const hasLoyaltyPayload = Boolean(loyalty);
  const mode: StampCardMode = explicitMode
    ? explicitMode
    : loyalty
      ? loyalty.state === "inactive"
        ? "unavailable"
        : "active"
      : "active";

  const confirmedCount: StampCount =
    mode === "active"
      ? loyalty
        ? clampStampCount(loyalty.confirmedStamps ?? loyalty.stamps)
        : count
      : 0;
  const pendingCount: StampCount =
    mode === "active" && loyalty ? clampStampCount(loyalty.pendingStamps ?? 0) : 0;
  const effectiveCount: StampCount =
    mode === "active"
      ? loyalty
        ? clampStampCount(loyalty.displayedStamps ?? confirmedCount + pendingCount)
        : count
      : 0;

  // Authoritative Golden Ticket unlock: ONLY when backend reports state === "complete" & reward != null
  // (or in dev-preview mode when no loyalty payload is provided and count === 3).
  const rewardState = loyalty?.reward?.state ?? null;
  const isRewardAvailable = loyalty
    ? loyalty.state === "complete" && rewardState === "available"
    : mode === "active" && effectiveCount === 3;
  const isRewardHeld = Boolean(loyalty && rewardState === "held");
  const isRewardUnderReview = Boolean(loyalty && rewardState === "review_required");
  const isCompleted = isRewardAvailable || isRewardHeld;
  const previewEnabled = !hasLoyaltyPayload && isStampCardPreviewEnabled();

  const stickerRefs = useRef<Array<HTMLSpanElement | null>>([null, null, null]);
  const ringRefs = useRef<Array<HTMLSpanElement | null>>([null, null, null]);
  const segmentRefs = useRef<Array<HTMLDivElement | null>>([null, null, null]);
  const badgeRef = useRef<HTMLSpanElement | null>(null);
  const rewardRef = useRef<HTMLDivElement | null>(null);

  const prevSnapshotRef = useRef<LoyaltyMotionSnapshot | null>(null);
  const prevModeRef = useRef<StampCardMode>(mode);

  const currentCardId = loyalty?.cardId ?? null;
  const currentRevision = loyalty?.cardRevision ?? null;
  const currentSourceKey = (loyalty?.pendingSources ?? []).map((s) => s.sourceId).join(",");

  useEffect(() => {
    const prevSnapshot = prevSnapshotRef.current;
    const prevMode = prevModeRef.current;
    const currentSourceIds = currentSourceKey ? currentSourceKey.split(",") : [];

    const nextSnapshot: LoyaltyMotionSnapshot = {
      cardId: currentCardId,
      cardRevision: currentRevision,
      displayed: effectiveCount,
      confirmed: confirmedCount,
      pendingSourceIds: currentSourceIds,
      rewardAvailable: isRewardAvailable,
    };

    prevSnapshotRef.current = nextSnapshot;
    prevModeRef.current = mode;

    if (mode !== "active") {
      segmentRefs.current.forEach((seg) => {
        if (seg) gsap.set(seg, { scaleX: 0, opacity: 0.45 });
      });
      return;
    }

    const reduced = prefersReducedMotion();
    let shouldAnimateStamps = false;
    let animateFromIdx: number = effectiveCount;
    let shouldAnimateReward = false;

    if (prevSnapshot && prevMode === "active") {
      if (hasLoyaltyPayload && loyalty) {
        // Authoritative L01.3 motion rules:
        // Only animate new stamp after an initial snapshot in the same session, same cardId,
        // cardRevision changed, displayed increased, and there is a new pending sourceId.
        const sameCard = prevSnapshot.cardId === currentCardId && currentCardId !== null;
        const revisionChanged = prevSnapshot.cardRevision !== currentRevision;
        const hasNewPendingSource = currentSourceIds.some(
          (id) => !prevSnapshot.pendingSourceIds.includes(id)
        );
        if (
          sameCard &&
          revisionChanged &&
          effectiveCount > prevSnapshot.displayed &&
          hasNewPendingSource
        ) {
          shouldAnimateStamps = true;
          animateFromIdx = prevSnapshot.displayed;
        }
        // Golden Ticket reveal only when transitioning to available on the same card
        if (
          sameCard &&
          !prevSnapshot.rewardAvailable &&
          isRewardAvailable
        ) {
          shouldAnimateReward = true;
        }
      } else if (effectiveCount > prevSnapshot.displayed) {
        // Dev preview interactive mode
        shouldAnimateStamps = true;
        animateFromIdx = prevSnapshot.displayed;
        shouldAnimateReward = effectiveCount === 3;
      }
    }

    if ((!shouldAnimateStamps && !shouldAnimateReward) || reduced) {
      stickerRefs.current.forEach((el, idx) => {
        if (!el) return;
        if (idx < effectiveCount) {
          gsap.set(el, {
            scale: 1,
            opacity: 1,
            y: 0,
            rotation: STAMP_ROTATIONS[idx] ?? 0,
          });
        } else {
          gsap.set(el, { opacity: 0 });
        }
      });
      ringRefs.current.forEach((ring) => {
        if (ring) gsap.set(ring, { opacity: 0, scale: 1 });
      });
      segmentRefs.current.forEach((seg, idx) => {
        if (seg) {
          gsap.set(seg, {
            scaleX: idx < effectiveCount ? 1 : 0,
            opacity: idx < effectiveCount ? 1 : 0.45,
          });
        }
      });
      if (badgeRef.current) gsap.set(badgeRef.current, { scale: 1, rotation: 0 });
      if (rewardRef.current) gsap.set(rewardRef.current, { scale: 1, opacity: 1 });
      return;
    }

    const ctx = gsap.context(() => {
      for (let idx = 0; idx < animateFromIdx; idx++) {
        const prevSticker = stickerRefs.current[idx];
        const prevSeg = segmentRefs.current[idx];
        if (prevSticker) {
          gsap.set(prevSticker, {
            scale: 1,
            opacity: 1,
            y: 0,
            rotation: STAMP_ROTATIONS[idx] ?? 0,
          });
        }
        if (prevSeg) {
          gsap.set(prevSeg, { scaleX: 1, opacity: 1 });
        }
      }

      const tl = gsap.timeline();

      if (shouldAnimateStamps) {
        for (let idx = animateFromIdx; idx < effectiveCount; idx++) {
          const sticker = stickerRefs.current[idx];
          const ring = ringRefs.current[idx];
          const seg = segmentRefs.current[idx];
          const targetRot = STAMP_ROTATIONS[idx] ?? 0;

          if (sticker) {
            tl.fromTo(
              sticker,
              { scale: 2.1, opacity: 0, y: -8, rotation: targetRot - 28 },
              {
                scale: 0.9,
                opacity: 1,
                y: 0,
                rotation: targetRot,
                duration: 0.18,
                ease: "power3.in",
              },
              idx === animateFromIdx ? 0 : ">-0.06"
            ).to(sticker, {
              scale: 1,
              duration: 0.22,
              ease: "back.out(2.2)",
            });
          }

          if (ring) {
            tl.fromTo(
              ring,
              { scale: 1, opacity: 0.9 },
              { scale: 1.48, opacity: 0, duration: 0.42, ease: "power2.out" },
              "<0.04"
            );
          }

          if (seg) {
            tl.fromTo(
              seg,
              { scaleX: 0, opacity: 0.45 },
              { scaleX: 1, opacity: 1, duration: 0.22, ease: "power2.out" },
              "<"
            );
          }
        }

        if (badgeRef.current) {
          tl.fromTo(
            badgeRef.current,
            { scale: 1.24, rotation: -6 },
            { scale: 1, rotation: 0, duration: 0.26, ease: "back.out(2)" },
            0.08
          );
        }
      } else {
        // Ensure stickers stay static when only reward reveal plays
        stickerRefs.current.forEach((el, idx) => {
          if (el && idx < effectiveCount) {
            gsap.set(el, { scale: 1, opacity: 1, y: 0, rotation: STAMP_ROTATIONS[idx] ?? 0 });
          }
        });
        segmentRefs.current.forEach((seg, idx) => {
          if (seg) {
            gsap.set(seg, {
              scaleX: idx < effectiveCount ? 1 : 0,
              opacity: idx < effectiveCount ? 1 : 0.45,
            });
          }
        });
      }

      if (shouldAnimateReward && rewardRef.current) {
        tl.fromTo(
          rewardRef.current,
          { scale: 0.9, opacity: 0.7 },
          { scale: 1, opacity: 1, duration: 0.32, ease: "back.out(1.8)" },
          shouldAnimateStamps ? "-=0.14" : 0
        );
      }
    });

    return () => ctx.revert();
  }, [
    confirmedCount,
    currentCardId,
    currentRevision,
    currentSourceKey,
    effectiveCount,
    hasLoyaltyPayload,
    isRewardAvailable,
    loyalty,
    mode,
  ]);

  const contextMessage =
    mode === "guest"
      ? "Đăng nhập Dinner Pass để giữ tem."
      : mode === "loading"
        ? "Đang tải thẻ tích tem của bạn…"
        : mode === "error"
          ? errorMessage || "Tạm thời không thể tải thẻ tích tem. Các vé của bạn vẫn hoạt động bình thường."
          : mode === "unavailable"
            ? "Thẻ tích tem hiện chưa mở."
            : loyalty
              ? resolveAuthoritativeMessage(loyalty)
              : CONTEXTUAL_MESSAGES[effectiveCount];

  return (
    <section
      aria-label="Thẻ tích tem THE RESCUE CLUB"
      data-testid="vnvh-stamp-card"
      data-stamp-mode={mode}
      data-stamp-count={effectiveCount}
      data-stamp-confirmed={confirmedCount}
      data-stamp-pending={pendingCount}
      data-reward-state={rewardState ?? "none"}
      className={`vnvh-stamp-v3 print:hidden ${
        isCompleted ? "vnvh-stamp-v3--completed" : ""
      }`}
    >
      {/* Top Bar: Brand + Single Progress Count */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-display text-[12px] font-extrabold tracking-[0.08em] uppercase text-white">
            THE RESCUE CLUB
          </span>
          {previewEnabled && (
            <span className="rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-white">
              Xem trước
            </span>
          )}
          {loyalty?.cycle && mode === "active" && (
            <span className="rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-white/95">
              Vòng {loyalty.cycle}
            </span>
          )}
        </div>

        {mode === "active" && (
          <span
            ref={badgeRef}
            className="shrink-0 rounded-full bg-white px-2.5 py-0.5 font-display text-[12.5px] font-extrabold text-[#C3441B] tabular-nums"
            aria-live="polite"
          >
            {effectiveCount}/3
          </span>
        )}
      </div>

      {/* Bold Editorial Headline */}
      <h2 className="mt-2.5 font-display text-[22px] leading-[1.06] font-extrabold tracking-[-0.03em] text-white sm:text-[26px]">
        CỨU 3 TÚI.
        <br />
        TẶNG 1 BỮA.
      </h2>

      {/* 4-Slot Collectible Grid: 3 Recessed Holes + 1 Wider Golden Ticket Stub */}
      {mode === "loading" ? (
        <div className="mt-3.5 grid grid-cols-4 gap-2 sm:gap-3" aria-hidden="true">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="aspect-square w-full animate-pulse rounded-full bg-white/15"
            />
          ))}
        </div>
      ) : (
        <div
          className="vnvh-stamp-v3__grid mt-3.5"
          role="list"
          aria-label="Các ô tem tích lũy"
        >
          {[0, 1, 2].map((slotIdx) => {
            const isConfirmed = mode === "active" && slotIdx < confirmedCount;
            const isPending =
              mode === "active" && slotIdx >= confirmedCount && slotIdx < effectiveCount;
            const isFilled = isConfirmed || isPending;
            const isNextPreviewSlot =
              previewEnabled &&
              Boolean(onPreviewIncrement) &&
              mode === "active" &&
              slotIdx === effectiveCount &&
              effectiveCount < 3;

            const label = STAMP_LABELS[slotIdx] ?? `Túi ${slotIdx + 1}`;
            const slotAria = isConfirmed
              ? `${label}: đã xác nhận`
              : isPending
                ? `${label}: dấu tạm đang chờ xác nhận`
                : isNextPreviewSlot
                  ? `${label}: chạm để xem trước đóng dấu`
                  : `${label}: chưa nhận`;

            return (
              <div key={label} role="listitem" className="vnvh-stamp-v3__cell">
                <button
                  type="button"
                  aria-label={slotAria}
                  disabled={!isNextPreviewSlot}
                  onClick={() => {
                    if (isNextPreviewSlot && onPreviewIncrement) {
                      onPreviewIncrement((effectiveCount + 1) as StampCount);
                    }
                  }}
                  className={`vnvh-stamp-v3__slot ${
                    isNextPreviewSlot ? "cursor-pointer" : "cursor-default"
                  }`}
                >
                  <span
                    className={`vnvh-stamp-v3__hole ${
                      isNextPreviewSlot ? "vnvh-stamp-v3__hole--next" : ""
                    }`}
                  />
                  <span
                    ref={(el) => {
                      stickerRefs.current[slotIdx] = el;
                    }}
                    style={{
                      opacity: isFilled ? 1 : 0,
                      transform: isFilled
                        ? `rotate(${STAMP_ROTATIONS[slotIdx] ?? 0}deg)`
                        : undefined,
                    }}
                    className={`vnvh-stamp-v3__sticker ${
                      isPending ? "vnvh-stamp-v3__sticker--pending" : ""
                    }`}
                  >
                    <StickerArtwork slotIndex={slotIdx} />
                  </span>
                  {isPending && (
                    <span
                      className="vnvh-stamp-v3__pending-badge"
                      title="Đang chờ xác nhận"
                      aria-hidden="true"
                    >
                      <Clock3 size={11} strokeWidth={2.5} />
                    </span>
                  )}
                  <span
                    ref={(el) => {
                      ringRefs.current[slotIdx] = el;
                    }}
                    className="vnvh-stamp-v3__impact-ring"
                    aria-hidden="true"
                  />
                </button>
                <span className="text-[11px] font-medium text-white/90">
                  {isPending ? "Chờ xác nhận" : label}
                </span>
              </div>
            );
          })}

          {/* 4th Slot: The Golden Ticket */}
          <div
            role="listitem"
            aria-label={
              isRewardAvailable
                ? "Bữa tặng TẶNG 1: đã mở khóa, chạm để chọn bữa tặng"
                : isRewardHeld
                  ? "Bữa tặng TẶNG 1: đang giữ vé nhận món"
                  : isRewardUnderReview
                    ? "Bữa tặng TẶNG 1: đang tạm khóa để đối soát"
                    : "Bữa tặng TẶNG 1: chưa mở khóa"
            }
            className="vnvh-stamp-v3__cell"
          >
            <div className="vnvh-stamp-v3__slot vnvh-stamp-v3__slot--reward">
              {isRewardAvailable && onRedeemClick ? (
                <button
                  type="button"
                  onClick={onRedeemClick}
                  data-testid="golden-ticket-redeem-btn"
                  aria-label="Chọn bữa tặng Golden Ticket"
                  className="vnvh-stamp-v3__stub vnvh-stamp-v3__stub--unlocked vnvh-stamp-v3__stub--clickable w-full h-full"
                >
                  <div ref={rewardRef} className="flex flex-col items-center justify-center gap-0.5">
                    <GoldenTicketArtwork unlocked />
                  </div>
                </button>
              ) : (
                <div
                  ref={rewardRef}
                  className={`vnvh-stamp-v3__stub ${
                    isRewardAvailable || isRewardHeld ? "vnvh-stamp-v3__stub--unlocked" : ""
                  }`}
                >
                  <GoldenTicketArtwork unlocked={isRewardAvailable || isRewardHeld} />
                </div>
              )}
            </div>
            <span className="text-[11px] font-medium text-white/90">
              {isRewardAvailable ? "Chọn quà" : isRewardHeld ? "Đang giữ" : "Bữa tặng"}
            </span>
          </div>
        </div>
      )}

      {/* Perforated Ticket Cutout */}
      <div className="vnvh-stamp-v3__perf" aria-hidden="true" />

      {/* Compact Stub Footer: Sleek 3-segment Progress + Contextual Message + Authoritative Action */}
      <div className="pt-2.5 pb-3.5 sm:pb-4 space-y-2">
        {mode === "active" && (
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
              const segPending = segIdx >= confirmedCount && segIdx < effectiveCount;
              return (
                <div
                  key={segIdx}
                  className="h-1 overflow-hidden rounded-full bg-white/25"
                >
                  <div
                    ref={(el) => {
                      segmentRefs.current[segIdx] = el;
                    }}
                    style={{
                      transform: `scaleX(${filled ? 1 : 0})`,
                      transformOrigin: "left center",
                      opacity: filled ? (segPending ? 0.65 : 1) : 0.45,
                    }}
                    className="h-full w-full rounded-full bg-[#FFF6E3]"
                  />
                </div>
              );
            })}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p
            aria-live="polite"
            className="font-display text-[13.5px] font-bold leading-snug text-white"
          >
            {contextMessage}
          </p>

          {isRewardAvailable && onRedeemClick && (
            <button
              type="button"
              onClick={onRedeemClick}
              data-testid="golden-ticket-cta"
              className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-full bg-[#FFF6E3] px-3.5 py-1.5 text-[12px] font-extrabold text-[#C3441B] shadow-2xs transition-colors hover:bg-white"
            >
              <Gift size={13} aria-hidden="true" />
              <span>Chọn bữa tặng</span>
              <ArrowRight size={13} aria-hidden="true" />
            </button>
          )}

          {isRewardHeld && onViewHeldTicket && (
            <button
              type="button"
              onClick={onViewHeldTicket}
              data-testid="golden-ticket-held-btn"
              className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-full bg-white/20 px-3 py-1.5 text-[12px] font-bold text-white transition-colors hover:bg-white/30"
            >
              <span>Xem vé bữa tặng</span>
              <ArrowRight size={13} aria-hidden="true" />
            </button>
          )}
        </div>

        {isRewardUnderReview && (
          <div className="flex items-start gap-2 rounded-xl bg-black/20 px-3 py-2 text-[12px] text-white/95">
            <ShieldAlert size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>
              Trạng thái đổi quà đang tạm khóa trong thời gian đội ngũ kiểm tra đối soát đơn trước đó.
            </span>
          </div>
        )}

        {revocationNotice && (
          <div
            role="status"
            data-testid="stamp-revocation-notice"
            className="rounded-xl bg-black/20 px-3 py-2 text-[12px] font-medium text-white/95"
          >
            {revocationNotice}
          </div>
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
