/**
 * ============================================================================
 * CỨU BỮA TỐI — EVENT TRACKING TAXONOMY & MEASUREMENT CONTRACT
 * Compliant with Measurement Plan & Zero-PII Privacy Guidelines
 * ============================================================================
 */

export type MeasurementEventName =
  // Original Measurement Plan Events
  | "page_view"
  | "story_start"
  | "story_progress"
  | "story_complete"
  | "skip_story"
  | "click_explore"
  | "view_catalog"
  | "search"
  | "filter_category"
  | "view_item"
  | "express_purchase_interest"
  | "join_waitlist"
  // Extended A02 Market Validation Events
  | "campaign_touch"
  | "register_start"
  | "register_survey_complete"
  | "reserve_start"
  | "reserve_success"
  | "reserve_sold_out_blocked"
  | "pickup_verified"
  | "rating_submitted"
  | "referral_shared"
  | "notify_me_subscribed"
  // Time-to-Action Editorial Redesign Events
  | "reminder_click"
  | "shop_row_click"
  | "hold_bag_click";

export interface AnalyticsEvent {
  eventId: string;
  eventName: MeasurementEventName;
  timestamp: string; // ISO 8601
  anonymousVisitorId: string;
  sessionId: string;
  deviceType: "mobile" | "tablet" | "desktop";
  properties: Record<string, string | number | boolean | null | undefined>;
}

// Memory buffer for event tracking inspection
const eventBuffer: AnalyticsEvent[] = [];
const dispatchedEventHashes = new Set<string>();

/** Generate or retrieve persistent anonymous visitor ID */
export function getAnonymousVisitorId(): string {
  if (typeof window === "undefined") return "server-visitor";
  try {
    let id = localStorage.getItem("cbt_anon_vid");
    if (!id) {
      id = "v_" + Math.random().toString(36).substring(2, 11) + Date.now().toString(36);
      localStorage.setItem("cbt_anon_vid", id);
    }
    return id;
  } catch {
    return "ephemeral-visitor";
  }
}

/** Generate or retrieve session ID (expires on browser session) */
export function getSessionId(): string {
  if (typeof window === "undefined") return "server-session";
  try {
    let id = sessionStorage.getItem("cbt_session_id");
    if (!id) {
      id = "s_" + Math.random().toString(36).substring(2, 11) + Date.now().toString(36);
      sessionStorage.setItem("cbt_session_id", id);
    }
    return id;
  } catch {
    return "ephemeral-session";
  }
}

/** Mask phone number to preserve privacy in analytics (e.g., 0901234567 -> 090***4567) */
export function maskPhone(phone: string): string {
  if (!phone || phone.length < 7) return "***";
  const clean = phone.replace(/\D/g, "");
  return `${clean.slice(0, 3)}***${clean.slice(-4)}`;
}

/**
 * Track an analytics event with strict deduplication and zero-PII sanitization.
 */
export function trackEvent(
  eventName: MeasurementEventName,
  properties: Record<string, unknown> = {},
  options?: { dedupeKey?: string },
): AnalyticsEvent | null {
  if (typeof window === "undefined") return null;

  const visitorId = getAnonymousVisitorId();
  const sessionId = getSessionId();

  // Deduplication check (e.g. For GSAP scroll progress or component re-renders)
  const dedupeKey = options?.dedupeKey || `${sessionId}_${eventName}_${JSON.stringify(properties)}`;
  if (dispatchedEventHashes.has(dedupeKey)) {
    return null; // Suppress duplicate
  }
  dispatchedEventHashes.add(dedupeKey);

  // Device detection
  const width = window.innerWidth;
  const deviceType: AnalyticsEvent["deviceType"] =
    width < 768 ? "mobile" : width < 1024 ? "tablet" : "desktop";

  // Sanitize properties: NEVER allow raw phones, tokens, or private codes into analytics
  const sanitizedProps: Record<string, string | number | boolean | null | undefined> = {};
  for (const [key, value] of Object.entries(properties)) {
    if (key.toLowerCase().includes("phone")) {
      sanitizedProps[key] = typeof value === "string" ? maskPhone(value) : "***";
    } else if (
      key.toLowerCase().includes("pickup_code") ||
      key.toLowerCase().includes("pin") ||
      key.toLowerCase().includes("token")
    ) {
      sanitizedProps[key] = "[PROTECTED]";
    } else if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean" ||
      value === null ||
      value === undefined
    ) {
      sanitizedProps[key] = value;
    } else {
      sanitizedProps[key] = String(value);
    }
  }

  const event: AnalyticsEvent = {
    eventId: "evt_" + Math.random().toString(36).substring(2, 9) + Date.now().toString(36),
    eventName,
    timestamp: new Date().toISOString(),
    anonymousVisitorId: visitorId,
    sessionId,
    deviceType,
    properties: sanitizedProps,
  };

  eventBuffer.push(event);
  if (eventBuffer.length > 500) {
    eventBuffer.shift();
  }

  // Developer mode logging
  if (process.env["NODE_ENV"] === "development") {
    console.debug(`[CBT Analytics] ${eventName}`, event.properties);
  }

  return event;
}

/** Retrieve in-memory event buffer for test assertions and dashboard export inspection */
export function getRecordedEvents(): readonly AnalyticsEvent[] {
  return [...eventBuffer];
}

/** Clear event buffer (used in unit test setups) */
export function clearRecordedEvents(): void {
  eventBuffer.length = 0;
  dispatchedEventHashes.clear();
}
