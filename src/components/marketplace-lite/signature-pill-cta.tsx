import { useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";

export interface SignaturePillCtaProps {
  label: string;
  onClick: () => void;
  ariaLabel?: string;
  stickyCaption?: string;
  enableSticky?: boolean;
  /** CSS selector or element id for the scroll target */
  className?: string;
}

/**
 * Signature Pill CTA ("Khám phá túi tối nay") with optional contextual sticky bar.
 * The sticky bar appears only after the primary pill scrolls above the viewport,
 * and measures its own height once via ResizeObserver so bottom clearance is exact
 * without double-counting safe-area padding.
 */
export function SignaturePillCta({
  label,
  onClick,
  ariaLabel,
  stickyCaption = "Đặt giữ miễn phí · Trả tại quán",
  enableSticky = true,
  className = "",
}: SignaturePillCtaProps) {
  const primaryRef = useRef<HTMLButtonElement | null>(null);
  const stickyRef = useRef<HTMLDivElement | null>(null);
  const [showSticky, setShowSticky] = useState(false);
  const [stickyClearancePx, setStickyClearancePx] = useState(0);

  useEffect(() => {
    if (!enableSticky || typeof window === "undefined") {
      setShowSticky(false);
      return;
    }
    const target = primaryRef.current;
    if (!target || typeof IntersectionObserver === "undefined") {
      setShowSticky(false);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        // Show sticky CTA only when the primary CTA has scrolled ABOVE the viewport
        const scrolledPastAbove = !entry.isIntersecting && entry.boundingClientRect.bottom <= 0;
        setShowSticky(scrolledPastAbove);
      },
      { threshold: 0 }
    );

    observer.observe(target);
    return () => observer.disconnect();
  }, [enableSticky]);

  useEffect(() => {
    if (!showSticky || !stickyRef.current || typeof ResizeObserver === "undefined") {
      setStickyClearancePx(0);
      return;
    }
    const node = stickyRef.current;
    const updateHeight = () => {
      const h = Math.ceil(node.getBoundingClientRect().height);
      setStickyClearancePx(h);
    };
    updateHeight();
    const ro = new ResizeObserver(updateHeight);
    ro.observe(node);
    return () => ro.disconnect();
  }, [showSticky]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    if (showSticky && stickyClearancePx > 0) {
      root.style.setProperty("--vnvh-m04-sticky-clearance", `${stickyClearancePx}px`);
    } else {
      root.style.removeProperty("--vnvh-m04-sticky-clearance");
    }
    return () => {
      root.style.removeProperty("--vnvh-m04-sticky-clearance");
    };
  }, [showSticky, stickyClearancePx]);

  return (
    <>
      <button
        ref={primaryRef}
        type="button"
        onClick={onClick}
        aria-label={ariaLabel ?? label}
        className={`vnvh-signature-pill ${className}`.trim()}
      >
        <span className="vnvh-signature-pill-label">{label}</span>
        <span className="vnvh-signature-pill-circle" aria-hidden="true">
          <ArrowRight size={18} strokeWidth={2.3} />
        </span>
      </button>

      {enableSticky && showSticky && (
        <div
          ref={stickyRef}
          className="vnvh-m04-sticky-bar"
          role="region"
          aria-label="Thanh hành động nhanh"
          data-testid="m04-sticky-cta"
        >
          <div className="vnvh-m04-sticky-inner">
            <span className="vnvh-m04-sticky-caption">{stickyCaption}</span>
            <button
              type="button"
              onClick={onClick}
              aria-label={ariaLabel ?? label}
              className="vnvh-signature-pill vnvh-signature-pill--compact"
            >
              <span className="vnvh-signature-pill-label">{label}</span>
              <span className="vnvh-signature-pill-circle" aria-hidden="true">
                <ArrowRight size={16} strokeWidth={2.3} />
              </span>
            </button>
          </div>
        </div>
      )}
    </>
  );
}
