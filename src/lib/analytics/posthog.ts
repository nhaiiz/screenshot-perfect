/**
 * ============================================================================
 * CỨU BỮA TỐI — POSTHOG CENTRAL CLIENT INTEGRATION (PR-MVP-03.3)
 * Privacy-conscious quantitative analytics integration with zero-PII guarantee.
 * ============================================================================
 */

import posthog from "posthog-js";
import { getAnalyticsConfig } from "./config";
import {
  hasConsent,
  grantConsent,
  denyConsent,
  withdrawConsent,
  onConsentChange,
} from "./consent";
import {
  isRouteExcluded,
  sanitizeRoutePath,
  sanitizeUrlProperty,
} from "./routes";
import { getStoredUtm, clearUtmSession } from "./utm";
import type {
  AllowedAnalyticsEvent,
  AllowedEventProperties,
  DeviceType,
} from "./types";

let isPostHogInitialized = false;
let lastCapturedPageTemplate: string | null = null;

const ALLOWED_PROPERTY_KEYS = new Set([
  "page_path",
  "environment",
  "bag_id",
  "store_id",
  "placement",
  "category",
  "availability",
  "clock_mode",
  "entry_point",
  "filter_type",
  "filter_value",
  "result_count",
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "device_type",
  "$geoip_disable",
  "signup_surface",
  "section_name",
  "quantity",
  "replayed",
]);

const PROHIBITED_SUBSTRINGS = [
  "phone",
  "email",
  "password",
  "token",
  "pin",
  "secret",
  "pickup_code",
  "raw_url",
  "referrer",
  "search_query",
];

/**
 * Detects device category from viewport width.
 */
export function getDeviceType(): DeviceType {
  if (typeof window === "undefined") return "desktop";
  const w = window.innerWidth;
  if (w < 768) return "mobile";
  if (w < 1024) return "tablet";
  return "desktop";
}

/**
 * Central property sanitizer enforcing the allowlist and stripping prohibited keys/values.
 */
export function sanitizeAnalyticsProperties(
  props: AllowedEventProperties = {},
  pathname: string = typeof window !== "undefined" ? window.location.pathname : "/"
): Record<string, string | number | boolean> {
  const config = getAnalyticsConfig();
  const utm = getStoredUtm();

  // Baseline standard metadata
  const sanitized: Record<string, string | number | boolean> = {
    page_path: sanitizeRoutePath(pathname),
    environment: config.env,
    device_type: getDeviceType(),
    utm_source: utm.utm_source,
    utm_medium: utm.utm_medium,
    utm_campaign: utm.utm_campaign,
    ...(utm.utm_content ? { utm_content: utm.utm_content } : {}),
    $geoip_disable: true,
  };

  for (const [rawKey, rawVal] of Object.entries(props)) {
    const key = rawKey.trim();
    const lowerKey = key.toLowerCase();

    // 1. Must be in strict allowlist
    if (!ALLOWED_PROPERTY_KEYS.has(key)) {
      continue;
    }

    // 2. Must not contain prohibited substrings
    if (PROHIBITED_SUBSTRINGS.some((sub) => lowerKey.includes(sub))) {
      continue;
    }

    // 3. Skip nullish values
    if (rawVal === null || rawVal === undefined) {
      continue;
    }

    // 4. Sanitize by primitive type
    if (typeof rawVal === "string") {
      const trimmed = rawVal.trim();
      // Block raw URLs or query strings
      if (trimmed.startsWith("http://") || trimmed.startsWith("https://") || trimmed.includes("?")) {
        continue;
      }
      // Enforce canonical identifier format for bag_id / store_id (never store names or free text)
      if ((key === "bag_id" || key === "store_id") && !/^[a-zA-Z0-9_-]{1,64}$/.test(trimmed)) {
        continue;
      }
      sanitized[key] = trimmed.slice(0, 128);
    } else if (typeof rawVal === "number" && !Number.isNaN(rawVal)) {
      sanitized[key] = rawVal;
    } else if (typeof rawVal === "boolean") {
      sanitized[key] = rawVal;
    }
  }

  return sanitized;
}

/**
 * Initializes PostHog SDK once consent is granted and configuration is valid.
 */
function permitsSensitiveRouteEvent(path: string, event: string) {
  return event === "interest_signup" ||
    (event === "reservation_confirmed" && /^\/reserve\/[0-9a-f-]{36}$/i.test(path));
}

export function isAutomatedOrLocalTraffic(): boolean {
  if (typeof window === "undefined") return true;
  if (typeof navigator !== "undefined" && navigator.webdriver === true) {
    return true;
  }
  const hostname = window.location?.hostname?.toLowerCase() ?? "";
  if (
    hostname === "127.0.0.1" ||
    hostname === "::1" ||
    hostname === "[::1]" ||
    (hostname === "localhost" && !import.meta.env["VITEST"])
  ) {
    return true;
  }
  return false;
}

export function initPostHog(): boolean {
  if (typeof window === "undefined") return false;
  if (isPostHogInitialized) return true;

  // Exclude automated testing, headless browsers, and local development traffic
  if (isAutomatedOrLocalTraffic()) {
    return false;
  }

  // Consent Gate: Zero initialization before explicit consent
  if (!hasConsent()) {
    return false;
  }

  // Config Gate: Valid Project API Key (phc_*) & non-development env required
  const config = getAnalyticsConfig();
  if (!config.isValid || !config.posthogKey || config.env === "development") {
    if (config.env !== "production") {
      console.warn(`[CBT Analytics] PostHog initialization deferred: ${config.reason || "development environment"}`);
    }
    return false;
  }

  try {
    posthog.init(config.posthogKey, {
      api_host: config.posthogHost,
      autocapture: false,
      capture_pageview: false, // Manual pageview capture with sanitized paths
      capture_pageleave: false,
      disable_session_recording: true,
      person_profiles: "never",
      save_campaign_params: false, // Custom attribution handled via utm.ts
      disable_external_dependency_loading: true,
      advanced_disable_decide: true,
      persistence: "localStorage+cookie",
      sanitize_properties: (properties) => {
        // Strip raw URL, referrers, and search queries from PostHog system properties
        if (properties) {
          properties["$geoip_disable"] = true;
          delete properties["$ip"];
          delete properties["$current_url"];
          delete properties["$referrer"];
          delete properties["$referring_domain"];
          delete properties["$search"];
          delete properties["$pathname"];
          delete properties["$session_entry_referrer"];
          delete properties["$session_entry_referring_domain"];
          delete properties["$session_entry_url"];
          delete properties["$session_entry_pathname"];
          delete properties["$session_entry_search"];
        }
        return properties;
      },
      before_send: (event) => {
        if (!event) return null;

        // 1. Drop event if current route is excluded (except approved business event interest_signup)
        if (
          typeof window !== "undefined" &&
          isRouteExcluded(window.location.pathname) &&
          !permitsSensitiveRouteEvent(window.location.pathname, event.event)
        ) {
          return null;
        }

        if (!event.properties) {
          event.properties = {};
        }

        // 2. Explicitly instruct PostHog Cloud ingestion pipeline to disable GeoIP enrichment
        event.properties["$geoip_disable"] = true;

        // 3. Client-side property hygiene (removes client property; network IP remains on transport layer)
        delete event.properties["$ip"];
        delete event.properties["$geoip_country_name"];
        delete event.properties["$geoip_city_name"];

        // 4. Strip raw current URL, search, and pathname (we use standardized page_path)
        delete event.properties["$current_url"];
        delete event.properties["$pathname"];
        delete event.properties["$search"];
        delete event.properties["$session_entry_search"];

        // 5. Explicitly sanitize session-entry and referrer URL properties
        const SENSITIVE_URL_PROPS = [
          "$session_entry_referrer",
          "$session_entry_url",
          "$session_entry_pathname",
          "$referrer",
          "$initial_referrer",
          "$initial_current_url",
          "$initial_pathname",
        ];

        for (const propKey of SENSITIVE_URL_PROPS) {
          const val = event.properties[propKey];
          if (val) {
            const sanitized = sanitizeUrlProperty(val);
            if (!sanitized) {
              delete event.properties[propKey];
            } else {
              event.properties[propKey] = sanitized;
            }
          }
        }

        // 6. Clean referring domains if referrer was an excluded internal route that got stripped
        if (!event.properties["$session_entry_referrer"]) {
          delete event.properties["$session_entry_referring_domain"];
        }
        if (!event.properties["$referrer"]) {
          delete event.properties["$referring_domain"];
        }
        if (!event.properties["$initial_referrer"]) {
          delete event.properties["$initial_referring_domain"];
        }

        // 7. Defense-in-depth: scan all property values for raw sensitive route patterns (preserve sanitized template /reserve/$id)
        for (const [key, value] of Object.entries(event.properties)) {
          if (typeof value === "string") {
            if (
              (/^\/reserve(?:\/.*)?$/i.test(value) && value !== "/reserve/$id") ||
              /^\/(?:admin|my-reservations)(?:\/.*)?$/i.test(value)
            ) {
              delete event.properties[key];
            }
          }
        }

        return event;
      },
      loaded: (ph) => {
        // Ensure opt-in state reflects consent
        ph.opt_in_capturing();
        // Register $geoip_disable as a persistent super property for all SDK-generated events
        ph.register({ $geoip_disable: true });
      },
    });

    isPostHogInitialized = true;

    if (typeof window !== "undefined") {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (window as any).__cbtAnalytics = {
        hasConsent,
        grantConsent,
        denyConsent,
        withdrawConsent,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        getEvents: () => (window as any).__cbtCapturedEvents || [],
      };
      if (import.meta.env.DEV || config.env === "staging") {
        console.log(
          `[CBT Analytics] PostHog initialized successfully (env: ${config.env}, host: ${config.posthogHost})`
        );
      }
    }

    return true;
  } catch (err) {
    console.error("[CBT Analytics] Failed to initialize PostHog:", err);
    return false;
  }
}

/**
 * Captures an approved PostHog analytics event with strict consent and exclusion gating.
 */
export function trackAnalyticsEvent(
  eventName: AllowedAnalyticsEvent,
  properties?: AllowedEventProperties
): boolean {
  if (typeof window === "undefined") return false;

  // 1. Exclude automated/local traffic and verify explicit consent
  if (isAutomatedOrLocalTraffic() || !hasConsent()) {
    return false;
  }

  // 2. Exclusion Gate: Block tracking on sensitive operational routes (allow approved interest_signup event)
  const currentPath = window.location.pathname;
  if (isRouteExcluded(currentPath) && !permitsSensitiveRouteEvent(currentPath, eventName)) {
    return false;
  }

  // 3. Ensure SDK is initialized
  if (!isPostHogInitialized) {
    const ok = initPostHog();
    if (!ok) return false;
  }

  try {
    const sanitizedProps = sanitizeAnalyticsProperties(properties, currentPath);
    posthog.capture(eventName, sanitizedProps);

    // Record audit telemetry for verification
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const win = window as any;
    if (!win.__cbtCapturedEvents) {
      win.__cbtCapturedEvents = [];
    }
    win.__cbtCapturedEvents.push({
      eventName,
      properties: sanitizedProps,
      timestamp: Date.now(),
    });

    const config = getAnalyticsConfig();
    if (import.meta.env.DEV || config.env === "staging") {
      console.log(`[CBT Analytics] Captured "${eventName}":`, sanitizedProps);
    }

    return true;
  } catch (err) {
    console.error(`[CBT Analytics] Error capturing event ${eventName}:`, err);
    return false;
  }
}

/**
 * Tracks a public pageview ($pageview) with deduplication against Strict Mode,
 * re-renders, and query string / hash changes.
 */
export function trackPageView(pathname?: string): boolean {
  if (typeof window === "undefined") return false;

  const currentPath = pathname ?? window.location.pathname;
  if (isRouteExcluded(currentPath)) {
    lastCapturedPageTemplate = null;
    return false;
  }

  const template = sanitizeRoutePath(currentPath);

  // Deduplication check: Avoid emitting duplicate pageview for same route template
  if (template === lastCapturedPageTemplate) {
    return false;
  }

  const captured = trackAnalyticsEvent("$pageview", { page_path: template });
  if (captured) lastCapturedPageTemplate = template;
  return captured;
}

/**
 * Shuts down PostHog capturing and clears analytics state upon consent withdrawal.
 */
export function shutdownPostHog(): void {
  if (typeof window === "undefined") return;

  try {
    if (isPostHogInitialized) {
      posthog.opt_out_capturing();
      posthog.reset();
    }
  } catch (err) {
    console.error("[CBT Analytics] Error during PostHog shutdown:", err);
  } finally {
    clearUtmSession();
    try {
      Object.keys(localStorage).forEach((key) => {
        if (key.startsWith("ph_") || key.includes("posthog")) {
          localStorage.removeItem(key);
        }
      });
      Object.keys(sessionStorage).forEach((key) => {
        if (key.startsWith("ph_") || key.includes("posthog")) {
          sessionStorage.removeItem(key);
        }
      });
    } catch {
      // Storage access blocked or restricted
    }
    isPostHogInitialized = false;
    lastCapturedPageTemplate = null;
  }
}

// Global window analytics helper and consent listener
if (typeof window !== "undefined") {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (window as any).__cbtAnalytics = {
    hasConsent,
    grantConsent,
    denyConsent,
    withdrawConsent,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    getEvents: () => (window as any).__cbtCapturedEvents || [],
  };

  onConsentChange((status) => {
    if (status === "granted") {
      initPostHog();
      trackPageView();
    } else {
      shutdownPostHog();
    }
  });
}

/**
 * Resets tracking state (primarily for automated unit testing).
 */
export function __resetAnalyticsStateForTesting(): void {
  isPostHogInitialized = false;
  lastCapturedPageTemplate = null;
}

export function __resetPageTemplateForTesting(): void {
  lastCapturedPageTemplate = null;
}
