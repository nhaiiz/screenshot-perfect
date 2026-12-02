import { useEffect, useRef } from "react";

const DEFAULT_REVALIDATION_INTERVAL_MS = 60_000;
const MIN_REVALIDATION_GAP_MS = 2_000;

export function useCatalogRevalidation(
  onRevalidate: () => void,
  intervalMs: number = DEFAULT_REVALIDATION_INTERVAL_MS,
) {
  const callbackRef = useRef(onRevalidate);
  const lastTriggeredAtRef = useRef(0);

  useEffect(() => {
    callbackRef.current = onRevalidate;
  }, [onRevalidate]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;

    const triggerIfVisible = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastTriggeredAtRef.current < MIN_REVALIDATION_GAP_MS) return;
      lastTriggeredAtRef.current = now;
      callbackRef.current();
    };

    const timer = window.setInterval(triggerIfVisible, intervalMs);
    window.addEventListener("focus", triggerIfVisible);
    document.addEventListener("visibilitychange", triggerIfVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", triggerIfVisible);
      document.removeEventListener("visibilitychange", triggerIfVisible);
    };
  }, [intervalMs]);
}
