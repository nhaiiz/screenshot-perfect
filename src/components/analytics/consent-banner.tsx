/**
 * ============================================================================
 * VỪA NGON VỪA HỜI — NON-BLOCKING PRIVACY CONSENT BANNER
 * Compact floating Pure White card that stays clear of sticky mobile CTAs.
 * Zero tracking before explicit consent.
 * ============================================================================
 */

import { useState, useEffect } from "react";
import { ShieldCheck } from "lucide-react";
import { getConsentStatus, grantConsent, denyConsent, onConsentChange } from "@/lib/analytics/consent";
import type { ConsentStatus } from "@/lib/analytics/types";

export function ConsentBanner() {
  const [status, setStatus] = useState<ConsentStatus>(() => {
    if (typeof window === "undefined") return "denied"; // SSR fallback
    return getConsentStatus();
  });
  const [mounted, setMounted] = useState(false);
  const [hasBottomObstruction, setHasBottomObstruction] = useState(false);

  useEffect(() => {
    setMounted(true);
    setStatus(getConsentStatus());
    const unsubscribe = onConsentChange((newStatus) => {
      setStatus(newStatus);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;

    const evaluatePlacement = () => {
      const isNarrow = window.innerWidth < 1024;
      const stickyBar = document.querySelector<HTMLElement>('[data-sticky-cta-bar="true"]');
      const stickyVisible =
        stickyBar !== null && stickyBar.getBoundingClientRect().height > 0;
      const isBagDetailRoute = window.location.pathname.startsWith("/bags/");
      setHasBottomObstruction(isNarrow && (stickyVisible || isBagDetailRoute));
    };

    evaluatePlacement();
    window.addEventListener("resize", evaluatePlacement, { passive: true });
    window.addEventListener("popstate", evaluatePlacement);

    const observer =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver(evaluatePlacement)
        : null;
    if (observer && document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    }

    return () => {
      window.removeEventListener("resize", evaluatePlacement);
      window.removeEventListener("popstate", evaluatePlacement);
      observer?.disconnect();
    };
  }, []);

  // Do not render if not mounted or if consent has already been determined
  const isDebugPreview =
    typeof window !== "undefined" &&
    window.location.search.includes("consent_preview=true");
  if (!mounted || (status !== null && !isDebugPreview)) {
    return null;
  }

  return (
    <aside
      className="cbt-consent-banner fixed z-[45] box-border rounded-[16px] border border-[#E8E8E8] bg-[#FFFFFF] px-3.5 py-3 shadow-[0_12px_32px_-8px_rgba(24,36,32,0.14)] sm:left-4 sm:right-auto sm:max-w-[440px] sm:px-4 sm:py-3.5"
      role="region"
      aria-label="Tùy chọn quyền riêng tư & phân tích"
      style={{
        left: "12px",
        right: "12px",
        bottom: hasBottomObstruction
          ? "calc(env(safe-area-inset-bottom, 0px) + 84px)"
          : "calc(env(safe-area-inset-bottom, 0px) + 12px)",
        fontFamily:
          '"Be Vietnam Pro", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      }}
    >
      <div className="flex flex-col gap-2.5 sm:gap-3">
        <div className="flex items-start gap-2.5 text-[12px] leading-[1.45] text-[#182420] sm:text-[12.5px]">
          <span
            className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[8px] bg-[#FFF0E6] text-[#C3441B]"
            aria-hidden="true"
          >
            <ShieldCheck size={14} />
          </span>
          <span>
            <strong className="font-semibold text-[#182420]">Quyền riêng tư:</strong> Vừa Ngon Vừa
            Hời đo lường ẩn danh để cải thiện trải nghiệm, tuyệt đối không định danh cá nhân.
          </span>
        </div>

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={denyConsent}
            className="cbt-consent-btn-deny min-h-[36px] cursor-pointer rounded-[10px] border border-[#D4D8D6] bg-[#FFFFFF] px-3.5 py-1.5 text-[12px] font-semibold text-[#182420] transition-colors hover:bg-[#F7F8F7]"
          >
            Từ chối
          </button>
          <button
            type="button"
            onClick={grantConsent}
            className="cbt-consent-btn-grant min-h-[36px] cursor-pointer rounded-[10px] border border-[#C3441B] bg-[#C3441B] px-4 py-1.5 text-[12px] font-semibold text-[#FFFFFF] transition-colors hover:bg-[#A63612]"
          >
            Đồng ý
          </button>
        </div>
      </div>
    </aside>
  );
}
