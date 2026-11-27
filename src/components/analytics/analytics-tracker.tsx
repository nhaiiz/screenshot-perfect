/**
 * ============================================================================
 * CỨU BỮA TỐI — TANSTACK ROUTER ANALYTICS TRACKER COMPONENT
 * Subscribes to router location changes, extracts UTM attribution, and triggers
 * deduplicated $pageview and explore_open events on approved public routes.
 * ============================================================================
 */

import { useEffect, useRef } from "react";
import { useLocation } from "@tanstack/react-router";
import { trackPageView, trackAnalyticsEvent } from "@/lib/analytics/posthog";
import { captureAndPersistUtmFromLocation } from "@/lib/analytics/utm";
import { isRouteExcluded, sanitizeRoutePath } from "@/lib/analytics/routes";

export function AnalyticsTracker() {
  const location = useLocation();
  const lastTrackedPathRef = useRef<string | null>(null);
  const lastExploreTrackedRef = useRef<string | null>(null);

  useEffect(() => {
    const currentPath = location.pathname;

    // 1. Ignore excluded operational/admin routes completely
    if (isRouteExcluded(currentPath)) {
      lastTrackedPathRef.current = null;
      return;
    }

    // 2. Capture UTM attribution from query parameters on public landing
    const searchString =
      typeof location.search === "string"
        ? location.search
        : new URLSearchParams(location.search as any).toString();
    captureAndPersistUtmFromLocation(searchString);

    const template = sanitizeRoutePath(currentPath);

    // 3. Track public $pageview (deduplicated against query/hash changes and Strict Mode)
    if (template !== lastTrackedPathRef.current) {
      lastTrackedPathRef.current = template;
      trackPageView(currentPath);
    }

    // 4. Track explore_open when /explore becomes visible
    if (template === "/explore" && lastExploreTrackedRef.current !== "/explore") {
      lastExploreTrackedRef.current = "/explore";
      trackAnalyticsEvent("explore_open", { page_path: "/explore" });
    } else if (template !== "/explore") {
      lastExploreTrackedRef.current = null;
    }
  }, [location.pathname]);

  return null;
}
