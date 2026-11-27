/**
 * ============================================================================
 * CỨU BỮA TỐI — UTM ATTRIBUTION & CAMPAIGN PARAMETER CARRIER
 * Captures campaign landing parameters and carries validated attribution across
 * SPA navigations within the session without exposing raw URLs.
 * ============================================================================
 */

import type { UtmAttribution } from "./types";
import { hasConsent, onConsentChange } from "./consent";

export const UTM_SESSION_STORAGE_KEY = "cbt_analytics_utm";

let inMemoryLandingUtm: UtmAttribution | null = null;

/**
 * Sanitizes a single UTM parameter:
 * - Trims whitespace
 * - Restricts characters to alphanumeric, hyphens, underscores, dots (max 64 chars)
 * - Returns null if invalid or containing suspicious patterns
 */
export function sanitizeUtmValue(rawVal: string | null | undefined): string | null {
  if (!rawVal) return null;
  const trimmed = rawVal.trim();
  if (trimmed.length === 0) return null;

  // Reject overly long values or those with dangerous characters
  if (trimmed.length > 64) return null;
  if (!/^[a-zA-Z0-9._-]+$/.test(trimmed)) return null;

  if (/^\+?\d[\d.-]{7,}$/.test(trimmed) || /(?:^|[_-])cbt-[a-f0-9]{8,}/i.test(trimmed)) return null;
  return trimmed.toLowerCase();
}

/**
 * Extracts validated UTM parameters from a search query string or URL.
 */
export function extractUtmFromSearch(searchStr: string): UtmAttribution | null {
  if (!searchStr) return null;

  try {
    const cleanSearch = searchStr.startsWith("?") ? searchStr.slice(1) : searchStr;
    const params = new URLSearchParams(cleanSearch);

    const source = sanitizeUtmValue(params.get("utm_source"));
    const medium = sanitizeUtmValue(params.get("utm_medium"));
    const campaign = sanitizeUtmValue(params.get("utm_campaign"));
    const content = sanitizeUtmValue(params.get("utm_content"));

    if (source || medium || campaign || content) {
      return {
        utm_source: source || "unknown",
        utm_medium: medium || "unknown",
        utm_campaign: campaign || "unknown",
        ...(content ? { utm_content: content } : {}),
      };
    }
  } catch {
    // Malformed search string
  }

  return null;
}

/**
 * Retrieves persisted session UTM attribution.
 * Falls back to "direct" classification when no campaign attribution exists or when consent is not granted.
 */
export function getStoredUtm(): UtmAttribution {
  if (typeof window === "undefined" || !hasConsent()) {
    return { utm_source: "direct", utm_medium: "direct", utm_campaign: "direct" };
  }

  try {
    const raw = sessionStorage.getItem(UTM_SESSION_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<UtmAttribution>;
      if (parsed && typeof parsed === "object") {
        const content = sanitizeUtmValue(parsed.utm_content);
        return {
          utm_source: sanitizeUtmValue(parsed.utm_source) || "direct",
          utm_medium: sanitizeUtmValue(parsed.utm_medium) || "direct",
          utm_campaign: sanitizeUtmValue(parsed.utm_campaign) || "direct",
          ...(content ? { utm_content: content } : {}),
        };
      }
    }
  } catch {
    // Storage read failure
  }

  return { utm_source: "direct", utm_medium: "direct", utm_campaign: "direct" };
}

/**
 * Persists validated UTM parameters into session storage ONLY IF explicit consent is granted.
 * Zero analytics browser storage before consent.
 */
export function saveUtmToSession(utm: UtmAttribution): void {
  if (typeof window === "undefined") return;
  if (!hasConsent()) return;

  try {
    sessionStorage.setItem(UTM_SESSION_STORAGE_KEY, JSON.stringify(utm));
  } catch {
    // Storage write failure
  }
}

/**
 * Clears stored UTM attribution from sessionStorage and in-memory buffer.
 */
export function clearUtmSession(): void {
  inMemoryLandingUtm = null;
  if (typeof window === "undefined") return;

  try {
    sessionStorage.removeItem(UTM_SESSION_STORAGE_KEY);
  } catch {
    // Storage clear failure
  }
}

/**
 * Inspects the current window location search, extracts UTM parameters if present,
 * and updates session attribution.
 * Only writes to sessionStorage when explicit consent has been granted.
 */
export function captureAndPersistUtmFromLocation(searchOverride?: string): UtmAttribution {
  if (typeof window === "undefined") {
    return { utm_source: "direct", utm_medium: "direct", utm_campaign: "direct" };
  }

  const searchStr = searchOverride !== undefined ? searchOverride : window.location.search;
  const incomingUtm = extractUtmFromSearch(searchStr);
  if (incomingUtm) {
    inMemoryLandingUtm = incomingUtm;
    if (hasConsent()) {
      saveUtmToSession(incomingUtm);
      return incomingUtm;
    }
    // Before consent: do NOT write to sessionStorage or return campaign UTM
    return { utm_source: "direct", utm_medium: "direct", utm_campaign: "direct" };
  }

  return getStoredUtm();
}

// Subscribe to consent changes to synchronize UTM session storage
if (typeof window !== "undefined") {
  onConsentChange((status) => {
    if (status === "granted") {
      if (inMemoryLandingUtm) {
        saveUtmToSession(inMemoryLandingUtm);
      }
    } else {
      clearUtmSession();
    }
  });
}

/**
 * Resets UTM module state (for automated unit testing).
 */
export function __resetUtmStateForTesting(): void {
  inMemoryLandingUtm = null;
}
