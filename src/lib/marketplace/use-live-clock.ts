import { useEffect, useState } from "react";

/**
 * Returns the current epoch millisecond timestamp and recalculates automatically
 * on interval ticks as well as immediately when the browser tab becomes visible or focused.
 */
export function useLiveClock(intervalMs = 15_000): number {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (typeof window === "undefined") return;

    const refresh = () => {
      setNowMs(Date.now());
    };

    refresh();
    const timer = window.setInterval(refresh, intervalMs);

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        refresh();
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", refresh);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", refresh);
    };
  }, [intervalMs]);

  return nowMs;
}
