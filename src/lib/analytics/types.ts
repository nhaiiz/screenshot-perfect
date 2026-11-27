/**
 * ============================================================================
 * CỨU BỮA TỐI — POSTHOG PRODUCT ANALYTICS CONTRACT (Track A02)
 * Privacy-conscious quantitative analytics taxonomy for Market Validation
 * ============================================================================
 */

export type AnalyticsEnvironment = "development" | "staging" | "production";

export type ConsentStatus = "granted" | "denied" | null;

/**
 * Approved PostHog Event Names
 * - Preserved 9 existing events
 * - Added 5 minimal Track A02 Market Validation client events
 */
export type AllowedAnalyticsEvent =
  | "$pageview"
  | "explore_open"
  | "filter_applied"
  | "reminder_click"
  | "bag_view"
  | "reserve_click"
  | "reservation_confirmed"
  | "reservation_cancelled"
  | "interest_signup"
  | "explore_cta_click"
  | "store_select"
  | "roulette_spin"
  | "bag_section_toggle"
  | "bag_card_click";

export type ExploreCtaEntryPoint = "header" | "hero" | "flip_clock" | "detail_back" | "dinner_edition";
export type StoreSelectEntryPoint = "behind_the_dinner" | "timetable" | "explore_filter";
export type BagCardEntryPoint = "explore_grid" | "explore_index" | "dinner_edition" | "timetable";
export type BagSectionName = "story" | "pickup" | "allergens" | "policy";

export interface UtmAttribution {
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
  utm_content?: string | undefined;
}

export type DeviceType = "mobile" | "tablet" | "desktop";

/**
 * Centrally allowlisted event properties.
 * Any property not in this schema will be discarded during sanitization.
 */
export interface AllowedEventProperties {
  page_path?: string | undefined;
  environment?: AnalyticsEnvironment | undefined;
  bag_id?: string | undefined;
  store_id?: string | undefined;
  signup_surface?: string | undefined;
  placement?: ("detail_primary" | "detail_sticky" | "next_dinner_timetable") | undefined;
  category?: string | undefined;
  availability?: string | undefined;
  clock_mode?: ("live_clock" | "countdown") | undefined;
  entry_point?: (ExploreCtaEntryPoint | StoreSelectEntryPoint | BagCardEntryPoint | string) | undefined;
  section_name?: BagSectionName | undefined;
  filter_type?: ("category" | "sort") | undefined;
  filter_value?: string | undefined;
  result_count?: number | undefined;
  utm_source?: string | undefined;
  utm_medium?: string | undefined;
  utm_campaign?: string | undefined;
  utm_content?: string | undefined;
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
