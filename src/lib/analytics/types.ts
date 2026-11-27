/**
 * ============================================================================
 * CỨU BỮA TỐI — POSTHOG PRODUCT ANALYTICS CONTRACT (PR-MVP-03.3)
 * Privacy-conscious quantitative analytics taxonomy for Market Validation
 * ============================================================================
 */

export type AnalyticsEnvironment = "development" | "staging" | "production";

export type ConsentStatus = "granted" | "denied" | null;

/**
 * Approved PostHog Event Names (P0 & P1)
 * Conceptual 'page_view' maps to PostHog's native '$pageview' event.
 */
export type AllowedAnalyticsEvent =
  | "$pageview" // P0: Conceptual page_view
  | "explore_open" // P0: Public /explore surface opened
  | "bag_view" // P0: Rescue bag displayed on /bags/$id
  | "reserve_click" // P0: Intent to reserve (CTA clicked on /bags/$id)
  | "reminder_click" // P0: The Dinner Flip Clock reminder modal opened
  | "filter_applied" // P1: Category or sorting filter change on /explore
  | "interest_signup" // PR-MVP-04.2: Successful interest signup for rescue bag
  | "reservation_confirmed" // PR05.2: Successful backend-confirmed bag reservation
  | "reservation_cancelled"; // PR05.2: Cancelled customer reservation

export interface UtmAttribution {
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
}

export type DeviceType = "mobile" | "tablet" | "desktop";

/**
 * Centrally allowlisted event properties.
 * Any property not in this schema will be discarded during sanitization.
 */
export interface AllowedEventProperties {
  page_path?: string | undefined; // Sanitized route template (e.g. "/", "/explore", "/bags/$id")
  environment?: AnalyticsEnvironment | undefined;
  bag_id?: string | undefined;
  store_id?: string | undefined;
  signup_surface?: string | undefined;
  placement?: ("detail_primary" | "detail_sticky" | "next_dinner_timetable") | undefined;
  category?: string | undefined;
  availability?: string | undefined;
  clock_mode?: ("live_clock" | "countdown") | undefined;
  entry_point?: string | undefined;
  filter_type?: ("category" | "sort") | undefined;
  filter_value?: string | undefined;
  result_count?: number | undefined;
  utm_source?: string | undefined;
  utm_medium?: string | undefined;
  utm_campaign?: string | undefined;
  device_type?: DeviceType | undefined;
  $geoip_disable?: boolean | undefined;
  [key: string]: unknown;
}

export interface AnalyticsConfig {
  env: AnalyticsEnvironment;
  posthogKey: string | null;
  posthogHost: string;
  projectId: string;
  isValid: boolean;
  reason?: string;
}
