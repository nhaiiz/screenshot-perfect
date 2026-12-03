import { useEffect, useRef, useState, type RefObject } from "react";

export const VNVH_MOTION_TOKENS = {
  durationMs: 620,
  staggerMs: 90,
  mobileTranslatePx: 18,
  desktopTranslatePx: 28,
  easeCss: "cubic-bezier(0.22, 1, 0.36, 1)",
  easeGsap: "power3.out",
} as const;

export type ScrollRevealPhase = "default" | "armed" | "revealed";

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export interface UseScrollRevealOptions {
  /** IntersectionObserver threshold (0..1) */
  threshold?: number;
  /** Skip arming & reveal immediately (e.g., reverse shared-element transition) */
  bypass?: boolean;
}

/**
 * Hydration-safe, fail-visible, reveal-once scroll primitive.
 * - SSR and initial client render start in "default" (visible, no hidden styles).
 * - Only arms ("armed") on client if below fold, IntersectionObserver exists,
 *   and prefers-reduced-motion is false.
 * - Reveals once per mount ("revealed"); never replays on data/inventory refreshes.
 * - Immediately reveals on keyboard focusin, fast scroll, or anchor jump.
 */
export function useScrollRevealOnce<T extends HTMLElement>(
  ref: RefObject<T | null>,
  options: UseScrollRevealOptions = {}
): {
  phase: ScrollRevealPhase;
  isArmed: boolean;
  isRevealed: boolean;
  motionClassName: string;
} {
  const { threshold = 0.14, bypass = false } = options;
  const [phase, setPhase] = useState<ScrollRevealPhase>("default");
  const [focusImmediate, setFocusImmediate] = useState(false);
  const hasRevealedRef = useRef(false);

  useEffect(() => {
    if (hasRevealedRef.current) return;

    if (bypass || prefersReducedMotion() || typeof window === "undefined") {
      hasRevealedRef.current = true;
      setPhase("revealed");
      return;
    }

    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      hasRevealedRef.current = true;
      setPhase("revealed");
      return;
    }

    const reveal = (fromFocus = false) => {
      if (fromFocus) {
        setFocusImmediate(true);
      }
      if (hasRevealedRef.current) return;
      hasRevealedRef.current = true;
      setPhase("revealed");
    };

    const rect = node.getBoundingClientRect();
    if (rect.top <= window.innerHeight * 0.94) {
      reveal();
      return;
    }

    setPhase("armed");

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting || entry.boundingClientRect.top <= window.innerHeight)) {
          reveal();
          observer.disconnect();
        }
      },
      { threshold }
    );
    observer.observe(node);

    const handleFocusIn = () => {
      reveal(true);
      observer.disconnect();
    };

    const handleScrollOrHash = () => {
      const currentRect = node.getBoundingClientRect();
      if (currentRect.top <= window.innerHeight * 1.02) {
        reveal();
        observer.disconnect();
      }
    };

    node.addEventListener("focusin", handleFocusIn);
    window.addEventListener("scroll", handleScrollOrHash, { passive: true });
    window.addEventListener("hashchange", handleScrollOrHash);

    return () => {
      observer.disconnect();
      node.removeEventListener("focusin", handleFocusIn);
      window.removeEventListener("scroll", handleScrollOrHash);
      window.removeEventListener("hashchange", handleScrollOrHash);
    };
  }, [ref, threshold, bypass]);

  const motionClassName = [
    phase === "armed"
      ? "vnvh-motion-armed"
      : phase === "revealed"
        ? "vnvh-motion-revealed"
        : "",
    focusImmediate ? "vnvh-motion-focus-immediate" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return {
    phase,
    isArmed: phase === "armed",
    isRevealed: phase === "revealed",
    motionClassName,
  };
}
