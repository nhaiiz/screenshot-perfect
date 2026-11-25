/**
 * ============================================================================
 * CỨU BỮA TỐI — MINIMAL ACCESSIBLE PRIVACY CONSENT BANNER (V10 DESIGN)
 * Non-intrusive floating bar at bottom. Zero tracking before explicit consent.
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

  useEffect(() => {
    setMounted(true);
    setStatus(getConsentStatus());
    const unsubscribe = onConsentChange((newStatus) => {
      setStatus(newStatus);
    });
    return unsubscribe;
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
      className="cbt-consent-banner"
      role="region"
      aria-label="Tùy chọn quyền riêng tư & phân tích"
      style={{
        position: "fixed",
        bottom: 0,
        left: 0,
        right: 0,
        zIndex: 9998,
        background: "var(--cbt-surface-brand-cream, #f7f1e5)",
        borderTop: "1px solid rgba(182, 156, 114, 0.45)",
        boxShadow: "0 -8px 24px rgba(23, 63, 53, 0.08)",
        padding: "0.85rem 1.25rem",
        boxSizing: "border-box",
        fontFamily:
          '"Be Vietnam Pro", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      }}
    >
      <div
        style={{
          maxWidth: "1280px",
          margin: "0 auto",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "1.25rem",
          flexWrap: "wrap",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.75rem",
            color: "var(--cbt-forest, #173f35)",
            fontSize: "0.8125rem",
            lineHeight: 1.45,
            flex: "1 1 320px",
          }}
        >
          <ShieldCheck
            size={18}
            aria-hidden="true"
            style={{ color: "var(--cbt-champagne, #b69c72)", flexShrink: 0 }}
          />
          <span>
            <strong>Quyền riêng tư:</strong> Vừa Ngon Vừa Hời sử dụng phân tích ẩn danh để đo lường nhu
            cầu giải cứu phần ăn và tối ưu trải nghiệm. Dữ liệu tuyệt đối không định danh cá nhân.
          </span>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.65rem",
            flexShrink: 0,
          }}
        >
          <button
            type="button"
            onClick={denyConsent}
            className="cbt-consent-btn-deny"
            style={{
              padding: "0.45rem 0.95rem",
              borderRadius: "6px",
              background: "transparent",
              border: "1px solid rgba(23, 63, 53, 0.25)",
              color: "var(--cbt-forest, #173f35)",
              fontSize: "0.8125rem",
              fontWeight: 600,
              cursor: "pointer",
              transition: "all 0.16s ease",
            }}
          >
            Từ chối
          </button>
          <button
            type="button"
            onClick={grantConsent}
            className="cbt-consent-btn-grant"
            style={{
              padding: "0.45rem 1.15rem",
              borderRadius: "6px",
              background: "var(--cbt-forest, #173f35)",
              border: "1px solid var(--cbt-forest, #173f35)",
              color: "#fffcf6",
              fontSize: "0.8125rem",
              fontWeight: 600,
              cursor: "pointer",
              transition: "all 0.16s ease",
            }}
          >
            Đồng ý
          </button>
        </div>
      </div>
    </aside>
  );
}
