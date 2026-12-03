import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight } from "lucide-react";

export interface SignaturePillCtaProps {
  label: string;
  onClick: () => void;
  ariaLabel?: string;
  stickyCaption?: string;
  enableSticky?: boolean;
  className?: string;
}

/**
 * Signature Pill CTA ("Khám phá túi tối nay") with optional contextual sticky bar.
 * Renders the sticky bar in a document.body portal so ancestor transforms or
 * overflow:hidden never clip it or break position:fixed viewport anchoring.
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
  const [mounted, setMounted] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [scrolledPastPrimary, setScrolledPastPrimary] = useState(false);
  const [stickyClearancePx, setStickyClearancePx] = useState(0);

  useEffect(() => {
    setMounted(true);
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(max-width: 767px)");
    const syncViewport = () => setIsMobileViewport(mq.matches);
    syncViewport();
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", syncViewport);
      return () => mq.removeEventListener("change", syncViewport);
    }
    mq.addListener(syncViewport);
    return () => mq.removeListener(syncViewport);
  }, []);

  const showSticky = mounted && enableSticky && isMobileViewport && scrolledPastPrimary;

  useEffect(() => {
    if (!enableSticky || !isMobileViewport || typeof window === "undefined") {
      setScrolledPastPrimary(false);
      return;
    }
    const target = primaryRef.current;
    if (!target || typeof IntersectionObserver === "undefined") {
      setScrolledPastPrimary(false);
      return;
    }

    const syncFromRect = () => {
      const rect = target.getBoundingClientRect();
      setScrolledPastPrimary(rect.bottom <= 0);
    };

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        const scrolledPastAbove = !entry.isIntersecting && entry.boundingClientRect.bottom <= 0;
        setScrolledPastPrimary(scrolledPastAbove);
      },
      { threshold: 0 }
    );

    observer.observe(target);
    syncFromRect();
    window.addEventListener("scroll", syncFromRect, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", syncFromRect);
    };
  }, [enableSticky, isMobileViewport]);

  useEffect(() => {
    if (!showSticky || !stickyRef.current) {
      setStickyClearancePx(0);
      return;
    }
    const node = stickyRef.current;
    const updateHeight = () => {
      const h = Math.ceil(node.getBoundingClientRect().height);
      setStickyClearancePx(h);
    };
    updateHeight();

    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(updateHeight);
      ro.observe(node);
      return () => ro.disconnect();
    }

    window.addEventListener("resize", updateHeight);
    return () => window.removeEventListener("resize", updateHeight);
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

  const stickyElement =
    showSticky && typeof document !== "undefined"
      ? createPortal(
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
          </div>,
          document.body
        )
      : null;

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

      {stickyElement}
    </>
  );
}
