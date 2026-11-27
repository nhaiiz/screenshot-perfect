import { useEffect, useRef, useState } from "react";
import type { Listing } from "@/lib/marketplace/catalog";
import { evaluateListingStatus } from "@/lib/marketplace/checkout";
import { useLiveClock } from "@/lib/marketplace/use-live-clock";

interface DinnerRouletteProps {
  listings: readonly Listing[];
  currentIndex: number;
  onSelectIndex: (index: number) => void;
}

export function DinnerRoulette({
  listings,
  currentIndex,
  onSelectIndex,
}: DinnerRouletteProps) {
  const [isRolling, setIsRolling] = useState(false);
  const [resultMessage, setResultMessage] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);
  const nowMs = useLiveClock();

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const reservableIndices = listings
    .map((item, idx) => ({ item, idx }))
    .filter(({ item }) => evaluateListingStatus(item, nowMs).isReservable);

  const hasReservable = reservableIndices.length > 0;

  const handleRoll = () => {
    if (isRolling || !hasReservable) return;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reservableIndices.length === 1) {
      onSelectIndex(reservableIndices[0]!.idx);
      setResultMessage(
        `Gợi ý cho bạn: ${reservableIndices[0]!.item.title} (${reservableIndices[0]!.item.store})`
      );
      return;
    }

    const pool = reservableIndices.filter(({ idx }) => idx !== currentIndex);
    const chosenPool = pool.length > 0 ? pool : reservableIndices;
    const target = chosenPool[Math.floor(Math.random() * chosenPool.length)]!;

    if (prefersReducedMotion) {
      onSelectIndex(target.idx);
      setResultMessage(`Gợi ý cho bạn: ${target.item.title} (${target.item.store})`);
      return;
    }

    setIsRolling(true);
    setResultMessage("Đang chọn ngẫu nhiên…");

    const steps = [
      reservableIndices[0]!.idx,
      reservableIndices[Math.min(1, reservableIndices.length - 1)]!.idx,
      target.idx,
    ];

    let step = 0;
    const runStep = () => {
      if (step < steps.length) {
        onSelectIndex(steps[step]!);
        step++;
        const delays = [70, 120, 180];
        timerRef.current = window.setTimeout(runStep, delays[step - 1] ?? 100);
      } else {
        setIsRolling(false);
        setResultMessage(`Gợi ý cho bạn: ${target.item.title} (${target.item.store})`);
      }
    };

    runStep();
  };

  return (
    <div className="dinner-roulette-wrap" role="region" aria-label="Gợi ý chọn món">
      <button
        type="button"
        onClick={handleRoll}
        disabled={isRolling || !hasReservable}
        className={`dinner-roulette-button ${isRolling ? "is-rolling" : ""}`}
        aria-label={
          hasReservable
            ? "Gợi ý ngẫu nhiên một túi đang mở giữ"
            : "Hiện chưa có túi nào đang trong khung giờ mở giữ"
        }
      >
        <span className="dinner-roulette-symbol" aria-hidden="true">
          ✦
        </span>
        <span>
          {isRolling
            ? "Đang chọn món…"
            : hasReservable
              ? "Gợi ý ngẫu nhiên một túi"
              : "Chưa có túi đang mở giữ"}
        </span>
      </button>

      {resultMessage && (
        <span className="dinner-roulette-announcement" aria-live="polite">
          {resultMessage}
        </span>
      )}
    </div>
  );
}
