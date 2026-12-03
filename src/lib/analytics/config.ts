/**
 * ============================================================================
 * CỨU BỮA TỐI — ANALYTICS ENVIRONMENT & CONFIGURATION VALIDATOR
 * Strict security validation: Only Project API Keys (phc_*) allowed.
 * ============================================================================
 */

import type { AnalyticsConfig, AnalyticsEnvironment } from "./types";

export const POSTHOG_PROJECT_ID = "760712";
export const DEFAULT_POSTHOG_HOST = "https://us.i.posthog.com";

/**
 * Validates and retrieves current PostHog analytics configuration from environment variables.
 */
export function getAnalyticsConfig(): AnalyticsConfig {
  const rawEnv = (
    import.meta.env["VITE_ANALYTICS_ENV"] ||
    import.meta.env.MODE ||
    "development"
  ).toLowerCase();

  const env: AnalyticsEnvironment =
    rawEnv === "production"
      ? "production"
      : rawEnv === "staging"
      ? "staging"
      : "development";

  if (import.meta.env["VITE_DEMO_MODE"] === "true") {
    return {
      env,
      posthogKey: null,
      posthogHost: DEFAULT_POSTHOG_HOST,
      projectId: POSTHOG_PROJECT_ID,
      isValid: false,
      reason: "Analytics disabled in isolated Demo Mode",
    };
  }

  const posthogKey = import.meta.env["VITE_POSTHOG_KEY"]?.trim() || null;
  const posthogHost =
    import.meta.env["VITE_POSTHOG_HOST"]?.trim() || DEFAULT_POSTHOG_HOST;

  // 1. Missing Key Check
  if (!posthogKey) {
    return {
      env,
      posthogKey: null,
      posthogHost,
      projectId: POSTHOG_PROJECT_ID,
      isValid: false,
      reason: "Missing VITE_POSTHOG_KEY in environment variables",
    };
  }

  // 2. Security Check: Only Project Client API Keys allowed (must start with phc_)
  // Personal API keys (phx_*) or private server secrets must NEVER be in frontend
  if (!posthogKey.startsWith("phc_")) {
    return {
      env,
      posthogKey: null,
      posthogHost,
      projectId: POSTHOG_PROJECT_ID,
      isValid: false,
      reason:
        "Security violation: VITE_POSTHOG_KEY must be a client Project API Key starting with 'phc_'",
    };
  }

  // 3. Host validation: Must be a valid HTTPS URL
  if (!posthogHost.startsWith("https://")) {
    return {
      env,
      posthogKey,
      posthogHost,
      projectId: POSTHOG_PROJECT_ID,
      isValid: false,
      reason: "VITE_POSTHOG_HOST must be a secure HTTPS origin",
    };
  }

  return {
    env,
    posthogKey,
    posthogHost,
    projectId: POSTHOG_PROJECT_ID,
    isValid: true,
  };
}
