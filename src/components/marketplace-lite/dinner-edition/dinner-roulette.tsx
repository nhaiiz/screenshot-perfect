import { useState, useRef } from "react";
import type { Listing } from "@/lib/marketplace/catalog";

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

  const handleRoll = () => {
    if (isRolling || listings.length === 0) return;

    const availableIndices = listings
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => item.stock > 0);

    if (availableIndices.length === 0) {
      setResultMessage("Tất cả các túi cứu bữa hôm nay đã được đặt trước.");
      return;
    }

    if (availableIndices.length === 1) {
      onSelectIndex(availableIndices[0]!.idx);
      setResultMessage(`Gợi ý: ${availableIndices[0]!.item.title}`);
      return;
    }

    // Pick a different item than the current one
    const pool = availableIndices.filter(({ idx }) => idx !== currentIndex);
    const chosenPool = pool.length > 0 ? pool : availableIndices;
    const target = chosenPool[Math.floor(Math.random() * chosenPool.length)]!;

    setIsRolling(true);
    setResultMessage("Đang chọn ngẫu nhiên...");

    const steps = [
      (currentIndex + 1) % listings.length,
      (currentIndex + 2) % listings.length,
      (currentIndex + 3) % listings.length,
      target.idx,
    ];

    let step = 0;
    const runStep = () => {
      if (step < steps.length) {
        onSelectIndex(steps[step]!);
        step++;
        const delays = [60, 90, 150, 220];
        timerRef.current = window.setTimeout(runStep, delays[step - 1] ?? 100);
      } else {
        setIsRolling(false);
        setResultMessage(
          `Gợi ý cho bạn: ${target.item.title} (${target.item.store})`
        );
      }
    };

    runStep();
  };

  return (
    <div className="dinner-roulette-wrap" role="region" aria-label="Gợi ý chọn món">
      <button
        type="button"
        onClick={handleRoll}
        disabled={isRolling || listings.length === 0}
        className={`dinner-roulette-button ${isRolling ? "is-rolling" : ""}`}
        aria-label="Khám phá ngẫu nhiên một túi cứu bữa chiều nay"
      >
        <span className="dinner-roulette-symbol">✦</span>
        <span>{isRolling ? "Đang chọn món..." : "Gợi ý ngẫu nhiên một túi"}</span>
      </button>

      {resultMessage && (
        <span className="dinner-roulette-announcement" aria-live="polite">
          {resultMessage}
        </span>
      )}
    </div>
  );
}
