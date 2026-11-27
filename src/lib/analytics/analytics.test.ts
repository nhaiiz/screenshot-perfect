import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import posthog from "posthog-js";
import { getAnalyticsConfig } from "./config";
import {
  getConsentStatus,
  setConsentStatus,
  hasConsent,
  grantConsent,
  denyConsent,
  withdrawConsent,
  CONSENT_STORAGE_KEY,
} from "./consent";
import {
  sanitizeRoutePath,
  isRouteExcluded,
  sanitizeUrlProperty,
  EXCLUDED_ROUTE_PREFIXES,
} from "./routes";
import {
  extractUtmFromSearch,
  sanitizeUtmValue,
  getStoredUtm,
  saveUtmToSession,
  clearUtmSession,
  captureAndPersistUtmFromLocation,
  UTM_SESSION_STORAGE_KEY,
} from "./utm";
import {
  initPostHog,
  trackAnalyticsEvent,
  trackPageView,
  shutdownPostHog,
  sanitizeAnalyticsProperties,
  __resetAnalyticsStateForTesting,
  __resetPageTemplateForTesting,
} from "./posthog";

// Mock posthog-js
vi.mock("posthog-js", () => {
  return {
    default: {
      init: vi.fn(),
      capture: vi.fn(),
      register: vi.fn(),
      opt_in_capturing: vi.fn(),
      opt_out_capturing: vi.fn(),
      reset: vi.fn(),
    },
  };
});

function setMockLocation(url: string) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (window as any).location = new URL(url);
}

describe("PR-MVP-03.3 PostHog Product Analytics Suite", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    __resetAnalyticsStateForTesting();

    // Default mock valid environment
    vi.stubEnv("VITE_ANALYTICS_ENV", "staging");
    vi.stubEnv("VITE_POSTHOG_KEY", "phc_mock_project_key_123");
    vi.stubEnv("VITE_POSTHOG_HOST", "https://us.i.posthog.com");

    // Setup window location
    delete (window as unknown as { location?: unknown }).location;
    setMockLocation("https://cuubuatoi.vn/");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe("1. Configuration & Security Validation", () => {
    it("validates successful staging configuration with Project API Key (phc_*)", () => {
      const config = getAnalyticsConfig();
      expect(config.isValid).toBe(true);
      expect(config.env).toBe("staging");
      expect(config.posthogKey).toBe("phc_mock_project_key_123");
      expect(config.posthogHost).toBe("https://us.i.posthog.com");
      expect(config.projectId).toBe("760712");
    });

    it("rejects configuration when VITE_POSTHOG_KEY is missing", () => {
      vi.stubEnv("VITE_POSTHOG_KEY", "");
      const config = getAnalyticsConfig();
      expect(config.isValid).toBe(false);
      expect(config.reason).toContain("Missing VITE_POSTHOG_KEY");
    });

    it("rejects Personal API Key or non-phc key for frontend security", () => {
      vi.stubEnv("VITE_POSTHOG_KEY", "phx_secret_personal_key");
      const config = getAnalyticsConfig();
      expect(config.isValid).toBe(false);
      expect(config.reason).toContain("must be a client Project API Key starting with 'phc_'");
    });

    it("rejects insecure HTTP posthog host", () => {
      vi.stubEnv("VITE_POSTHOG_HOST", "http://insecure.posthog.com");
      const config = getAnalyticsConfig();
      expect(config.isValid).toBe(false);
      expect(config.reason).toContain("secure HTTPS origin");
    });
  });

  describe("2. Privacy Consent Lifecycle (Zero Tracking Before Consent)", () => {
    it("defaults to null consent and blocks tracking before explicit user action", () => {
      expect(getConsentStatus()).toBeNull();
      expect(hasConsent()).toBe(false);

      const tracked = trackAnalyticsEvent("explore_open");
      expect(tracked).toBe(false);
      expect(posthog.capture).not.toHaveBeenCalled();
      expect(posthog.init).not.toHaveBeenCalled();
    });

    it("initializes PostHog and enables capture upon grantConsent()", () => {
      grantConsent();
      expect(getConsentStatus()).toBe("granted");
      expect(hasConsent()).toBe(true);

      const ok = initPostHog();
      expect(ok).toBe(true);
      expect(posthog.init).toHaveBeenCalledWith(
        "phc_mock_project_key_123",
        expect.objectContaining({
          api_host: "https://us.i.posthog.com",
          autocapture: false,
          capture_pageview: false,
          disable_session_recording: true,
          person_profiles: "never",
          save_campaign_params: false,
        })
      );
    });

    it("persists denied consent and completely disables tracking", () => {
      denyConsent();
      expect(getConsentStatus()).toBe("denied");
      expect(hasConsent()).toBe(false);

      const tracked = trackAnalyticsEvent("explore_open");
      expect(tracked).toBe(false);
      expect(posthog.capture).not.toHaveBeenCalled();
    });

    it("shuts down PostHog and clears state upon withdrawConsent()", () => {
      grantConsent();
      initPostHog();
      saveUtmToSession({
        utm_source: "facebook",
        utm_medium: "cpc",
        utm_campaign: "launch",
      });
      expect(sessionStorage.getItem(UTM_SESSION_STORAGE_KEY)).not.toBeNull();
      vi.mocked(posthog.capture).mockClear();

      withdrawConsent();
      expect(getConsentStatus()).toBe("denied");
      expect(hasConsent()).toBe(false);
      expect(posthog.opt_out_capturing).toHaveBeenCalled();
      expect(posthog.reset).toHaveBeenCalled();
      // Verifies analytics browser persistence is cleared
      expect(sessionStorage.getItem(UTM_SESSION_STORAGE_KEY)).toBeNull();

      // Subsequent tracking attempts must fail
      const tracked = trackAnalyticsEvent("explore_open");
      expect(tracked).toBe(false);
      expect(posthog.capture).not.toHaveBeenCalled();
    });
  });

  describe("3. Route Sanitization & Excluded Route Boundaries", () => {
    it("sanitizes public route templates without raw UUIDs or query strings", () => {
      expect(sanitizeRoutePath("/")).toBe("/");
      expect(sanitizeRoutePath("/explore")).toBe("/explore");
      expect(sanitizeRoutePath("/v10")).toBe("/v10");
      expect(sanitizeRoutePath("/v9")).toBe("/v9");
      expect(sanitizeRoutePath("/bags/731dea10-0412-4481-a000-000000000001")).toBe("/bags/$id");
      expect(sanitizeRoutePath("/bags/custom_bag_slug")).toBe("/bags/$id");
    });

    it("identifies sensitive excluded routes strictly", () => {
      for (const prefix of EXCLUDED_ROUTE_PREFIXES) {
        expect(isRouteExcluded(prefix)).toBe(true);
        expect(isRouteExcluded(`${prefix}/some-id`)).toBe(true);
      }
      expect(isRouteExcluded("/admin")).toBe(true);
      expect(isRouteExcluded("/admin/login")).toBe(true);
      expect(isRouteExcluded("/store/tiem-banh")).toBe(true);
      expect(isRouteExcluded("/reserve/bag_123")).toBe(true);
      expect(isRouteExcluded("/operations")).toBe(true);
      expect(isRouteExcluded("/pickup")).toBe(true);
      expect(isRouteExcluded("/pickup/verify")).toBe(true);

      // Public routes must NOT be excluded
      expect(isRouteExcluded("/")).toBe(false);
      expect(isRouteExcluded("/explore")).toBe(false);
      expect(isRouteExcluded("/bags/bag_01")).toBe(false);
      expect(isRouteExcluded("/v10")).toBe(false);
    });

    it("blocks event tracking and pageviews completely on excluded routes", () => {
      setMockLocation("https://cuubuatoi.vn/admin/login");
      grantConsent();
      vi.mocked(posthog.capture).mockClear();

      const pageviewTracked = trackPageView("/admin/login");
      expect(pageviewTracked).toBe(false);

      const eventTracked = trackAnalyticsEvent("explore_open");
      expect(eventTracked).toBe(false);
      expect(posthog.capture).not.toHaveBeenCalled();
    });

    it("sanitizes URL properties, completely stripping raw sensitive route URLs", () => {
      // Excluded routes (sensitive checkout/internal paths) must return null
      expect(
        sanitizeUrlProperty(
          "http://localhost:8080/reserve/731dea10-0412-4481-a000-000000000001"
        )
      ).toBeNull();
      expect(
        sanitizeUrlProperty("https://cuubuatoi.vn/admin/dashboard?token=xyz")
      ).toBeNull();
      expect(
        sanitizeUrlProperty("http://localhost:8080/store/tiem-banh")
      ).toBeNull();
      expect(
        sanitizeUrlProperty(
          "/reserve/731dea10-0412-4481-a000-000000000001"
        )
      ).toBeNull();

      // Same-origin public route: mask pathname and strip query/hash
      expect(
        sanitizeUrlProperty(
          "http://localhost:8080/bags/731dea10-0412-4481-a000-000000000001?promo=1#desc"
        )
      ).toBe("http://localhost:8080/bags/$id");
      expect(
        sanitizeUrlProperty("http://localhost:8080/explore?cat=dinner")
      ).toBe("http://localhost:8080/explore");

      // External referrer: preserve origin and path, strip query strings
      expect(
        sanitizeUrlProperty("https://www.google.com/search?q=cuu+bua+toi")
      ).toBe("https://www.google.com");
      expect(
        sanitizeUrlProperty("https://m.facebook.com/ad?fbclid=123")
      ).toBe("https://m.facebook.com");

      // Invalid input
      expect(sanitizeUrlProperty(null)).toBeNull();
      expect(sanitizeUrlProperty("")).toBeNull();
    });
  });

  describe("4. UTM Attribution Handling", () => {
    it("extracts and sanitizes approved UTM parameters from search queries", () => {
      const search = "?utm_source=facebook&utm_medium=cpc&utm_campaign=cuu_bua_toi_mvp&unapproved_id=123";
      const utm = extractUtmFromSearch(search);

      expect(utm).not.toBeNull();
      expect(utm?.utm_source).toBe("facebook");
      expect(utm?.utm_medium).toBe("cpc");
      expect(utm?.utm_campaign).toBe("cuu_bua_toi_mvp");
      expect((utm as unknown as Record<string, unknown>)["unapproved_id"]).toBeUndefined();
    });

    it("rejects malicious, overly long or illegal characters in UTM values", () => {
      expect(sanitizeUtmValue("valid_utm-123.test")).toBe("valid_utm-123.test");
      expect(sanitizeUtmValue("090.123.4567")).toBeNull();
      expect(sanitizeUtmValue("CBT-123456789ABC")).toBeNull();
      expect(sanitizeUtmValue("hello world")).toBeNull(); // spaces rejected
      expect(sanitizeUtmValue("<script>alert(1)</script>")).toBeNull(); // XSS rejected
      expect(sanitizeUtmValue("a".repeat(70))).toBeNull(); // length > 64 rejected
    });

    it("does NOT write UTM to session storage before explicit consent", () => {
      expect(hasConsent()).toBe(false);

      // Attempt landing with UTM before consent
      const incoming = captureAndPersistUtmFromLocation("?utm_source=facebook&utm_medium=cpc&utm_campaign=summer");
      expect(incoming.utm_source).toBe("direct");
      expect(sessionStorage.getItem(UTM_SESSION_STORAGE_KEY)).toBeNull();

      // Explicitly calling saveUtmToSession before consent also does nothing
      saveUtmToSession({
        utm_source: "zalo",
        utm_medium: "social",
        utm_campaign: "dinner_rescue",
      });
      expect(sessionStorage.getItem(UTM_SESSION_STORAGE_KEY)).toBeNull();
    });

    it("persists UTM in session storage only after consent is granted", () => {
      // Landing before consent records in-memory buffer but NO sessionStorage
      captureAndPersistUtmFromLocation("?utm_source=zalo&utm_medium=social&utm_campaign=dinner_rescue");
      expect(sessionStorage.getItem(UTM_SESSION_STORAGE_KEY)).toBeNull();

      // Grant consent -> automatically persists buffered landing UTM
      grantConsent();
      expect(sessionStorage.getItem(UTM_SESSION_STORAGE_KEY)).not.toBeNull();
      expect(getStoredUtm()).toEqual({
        utm_source: "zalo",
        utm_medium: "social",
        utm_campaign: "dinner_rescue",
      });

      // Clear UTM session removes storage
      clearUtmSession();
      expect(sessionStorage.getItem(UTM_SESSION_STORAGE_KEY)).toBeNull();
      expect(getStoredUtm()).toEqual({
        utm_source: "direct",
        utm_medium: "direct",
        utm_campaign: "direct",
      });
    });
  });

  describe("5. Event Property Sanitization & PII Stripping", () => {
    it("strictly preserves allowlisted properties and strips prohibited PII", () => {
      const rawProps = {
        bag_id: "bag_01",
        store_id: "store_01",
        placement: "detail_primary",
        category: "dinner",
        phone: "0901234567", // MUST BE STRIPPED
        customer_phone: "0909999999", // MUST BE STRIPPED
        token: "bearer_secret_token", // MUST BE STRIPPED
        pin: "1234", // MUST BE STRIPPED
        password: "secret_password", // MUST BE STRIPPED
        raw_url: "https://cuubuatoi.vn/bags/1?code=secret", // MUST BE STRIPPED
        unlisted_custom_param: "should_be_ignored", // MUST BE STRIPPED
      };

      const sanitized = sanitizeAnalyticsProperties(
        rawProps as unknown as Parameters<typeof sanitizeAnalyticsProperties>[0],
        "/bags/bag_01"
      );

      expect(sanitized["page_path"]).toBe("/bags/$id");
      expect(sanitized["environment"]).toBe("staging");
      expect(sanitized["bag_id"]).toBe("bag_01");
      expect(sanitized["store_id"]).toBe("store_01");
      expect(sanitized["placement"]).toBe("detail_primary");
      expect(sanitized["category"]).toBe("dinner");

      // Verify zero PII
      expect(sanitized["phone"]).toBeUndefined();
      expect(sanitized["customer_phone"]).toBeUndefined();
      expect(sanitized["token"]).toBeUndefined();
      expect(sanitized["pin"]).toBeUndefined();
      expect(sanitized["password"]).toBeUndefined();
      expect(sanitized["raw_url"]).toBeUndefined();
      expect(sanitized["unlisted_custom_param"]).toBeUndefined();

      // Verify GeoIP enrichment is explicitly disabled on payload
      expect(sanitized["$geoip_disable"]).toBe(true);
    });
  });

  describe("6. P0 Event Contract & Deduplication", () => {
    beforeEach(() => {
      grantConsent();
      initPostHog();
      vi.mocked(posthog.capture).mockClear();
      __resetPageTemplateForTesting();
    });

    it("captures the initial landing once when consent is granted after render", () => {
      setMockLocation("https://cuubuatoi.vn/?utm_source=staging_smoke");
      withdrawConsent();
      vi.mocked(posthog.capture).mockClear();
      expect(trackPageView("/")).toBe(false);
      expect(posthog.capture).not.toHaveBeenCalled();
      grantConsent();
      expect(posthog.capture).toHaveBeenCalledExactlyOnceWith("$pageview", expect.objectContaining({ page_path: "/" }));
      expect(trackPageView("/")).toBe(false);
    });

    it("emits single $pageview for public route and deduplicates on query/hash changes", () => {
      setMockLocation("https://cuubuatoi.vn/");
      const res1 = trackPageView("/");
      expect(res1).toBe(true);
      expect(posthog.capture).toHaveBeenCalledTimes(1);
      expect(posthog.capture).toHaveBeenCalledWith("$pageview", expect.objectContaining({
        page_path: "/",
      }));

      // Immediate re-render or query change (?bag=...) with same template must be deduplicated
      const res2 = trackPageView("/");
      expect(res2).toBe(false);
      expect(posthog.capture).toHaveBeenCalledTimes(1);

      // Navigating to /explore emits pageview for new template
      setMockLocation("https://cuubuatoi.vn/explore");
      const res3 = trackPageView("/explore");
      expect(res3).toBe(true);
      expect(posthog.capture).toHaveBeenCalledTimes(2);
      expect(posthog.capture).toHaveBeenLastCalledWith("$pageview", expect.objectContaining({
        page_path: "/explore",
      }));
    });

    it("captures explore_open event on public /explore", () => {
      setMockLocation("https://cuubuatoi.vn/explore");
      const tracked = trackAnalyticsEvent("explore_open", { page_path: "/explore" });
      expect(tracked).toBe(true);
      expect(posthog.capture).toHaveBeenCalledWith("explore_open", expect.objectContaining({
        page_path: "/explore",
      }));
    });

    it("captures bag_view with required bag_id and store_id", () => {
      setMockLocation("https://cuubuatoi.vn/bags/731dea10-0412-4481-a000-000000000001");
      const tracked = trackAnalyticsEvent("bag_view", {
        bag_id: "731dea10-0412-4481-a000-000000000001",
        store_id: "3a732110-0412-4481-a000-000000000001",
        category: "dinner",
        availability: "in_stock",
      });

      expect(tracked).toBe(true);
      expect(posthog.capture).toHaveBeenCalledWith("bag_view", expect.objectContaining({
        page_path: "/bags/$id",
        bag_id: "731dea10-0412-4481-a000-000000000001",
        store_id: "3a732110-0412-4481-a000-000000000001",
        category: "dinner",
        availability: "in_stock",
      }));
    });

    it("captures reserve_click with placement (detail_primary and detail_sticky)", () => {
      setMockLocation("https://cuubuatoi.vn/bags/bag_01");

      // Primary CTA click (desktop)
      trackAnalyticsEvent("reserve_click", {
        bag_id: "bag_01",
        store_id: "store_01",
        placement: "detail_primary",
      });
      expect(posthog.capture).toHaveBeenCalledWith("reserve_click", expect.objectContaining({
        placement: "detail_primary",
        bag_id: "bag_01",
        store_id: "store_01",
      }));

      // Sticky CTA click (mobile)
      trackAnalyticsEvent("reserve_click", {
        bag_id: "bag_01",
        store_id: "store_01",
        placement: "detail_sticky",
      });
      expect(posthog.capture).toHaveBeenCalledWith("reserve_click", expect.objectContaining({
        placement: "detail_sticky",
        bag_id: "bag_01",
        store_id: "store_01",
      }));
    });

    it("captures reminder_click with placement and clock_mode", () => {
      setMockLocation("https://cuubuatoi.vn/");

      trackAnalyticsEvent("reminder_click", {
        placement: "next_dinner_timetable",
        clock_mode: "countdown",
        store_id: "3a732110-0412-4481-a000-000000000004",
      });

      expect(posthog.capture).toHaveBeenCalledWith("reminder_click", expect.objectContaining({
        page_path: "/",
        placement: "next_dinner_timetable",
        clock_mode: "countdown",
        store_id: "3a732110-0412-4481-a000-000000000004",
      }));
    });

    it("captures P1 filter_applied for category and sort without search text", () => {
      setMockLocation("https://cuubuatoi.vn/explore");

      trackAnalyticsEvent("filter_applied", {
        filter_type: "category",
        filter_value: "bakery",
      });
      expect(posthog.capture).toHaveBeenCalledWith("filter_applied", expect.objectContaining({
        filter_type: "category",
        filter_value: "bakery",
      }));

      trackAnalyticsEvent("filter_applied", {
        filter_type: "sort",
        filter_value: "price-asc",
      });
      expect(posthog.capture).toHaveBeenCalledWith("filter_applied", expect.objectContaining({
        filter_type: "sort",
        filter_value: "price-asc",
      }));
    });
  });

  describe("7. Privacy Metadata Hotfix: before_send & GeoIP Disabling", () => {
    it("configures before_send to strip sensitive route referrers and disable GeoIP", () => {
      grantConsent();
      initPostHog();

      const initCall = vi.mocked(posthog.init).mock.calls[0];
      expect(initCall).toBeDefined();
      const options = initCall![1]!;
      expect(options).toBeDefined();

      // Test before_send hook directly
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const beforeSend = options.before_send as any;
      expect(typeof beforeSend).toBe("function");

      const rawEvent = {
        event: "reserve_click",
        properties: {
          bag_id: "731dea10-0412-4481-a000-000000000001",
          store_id: "store_01",
          $session_entry_referrer: "http://localhost:8080/reserve/731dea10-0412-4481-a000-000000000001",
          $session_entry_referring_domain: "localhost:8080",
          $session_entry_url: "http://localhost:8080/bags/731dea10-0412-4481-a000-000000000001?query=test",
          $referrer: "http://localhost:8080/admin/settings",
          $referring_domain: "localhost:8080",
          $ip: "127.0.0.1",
          $geoip_city_name: "Ho Chi Minh City",
          $current_url: "http://localhost:8080/bags/731dea10-0412-4481-a000-000000000001",
          $pathname: "/bags/731dea10-0412-4481-a000-000000000001",
          $search: "?query=test",
        },
      };

      const result = beforeSend(rawEvent);
      expect(result).not.toBeNull();
      const props = result.properties;

      // 1. GeoIP must be disabled on ingestion
      expect(props.$geoip_disable).toBe(true);

      // 2. Client-side IP and GeoIP properties stripped
      expect(props.$ip).toBeUndefined();
      expect(props.$geoip_city_name).toBeUndefined();

      // 3. Raw URL and query parameters stripped
      expect(props.$current_url).toBeUndefined();
      expect(props.$pathname).toBeUndefined();
      expect(props.$search).toBeUndefined();

      // 4. Sensitive route referrers (/reserve/<uuid> and /admin) stripped completely
      expect(props.$session_entry_referrer).toBeUndefined();
      expect(props.$session_entry_referring_domain).toBeUndefined();
      expect(props.$referrer).toBeUndefined();
      expect(props.$referring_domain).toBeUndefined();

      // 5. Entry URL with UUID sanitized to template and query stripped
      expect(props.$session_entry_url).toBe("http://localhost:8080/bags/$id");

      // 6. Business properties preserved intact
      expect(props.bag_id).toBe("731dea10-0412-4481-a000-000000000001");
      expect(props.store_id).toBe("store_01");
    });

    it("registers $geoip_disable as a super property on PostHog loaded callback", () => {
      grantConsent();
      initPostHog();

      const initCall = vi.mocked(posthog.init).mock.calls[0];
      const options = initCall![1]!;
      const mockPh = {
        opt_in_capturing: vi.fn(),
        register: vi.fn(),
      };

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (options.loaded as any)(mockPh);
      expect(mockPh.opt_in_capturing).toHaveBeenCalled();
      expect(mockPh.register).toHaveBeenCalledWith({ $geoip_disable: true });
    });
  });

  describe("8. Track A02 Market Validation Events & Traffic Exclusions", () => {
    it("captures the five approved Track A02 events with allowlisted properties and sanitized utm_content", () => {
      grantConsent();
      captureAndPersistUtmFromLocation(
        "?utm_source=facebook&utm_medium=paid_social&utm_campaign=dinner_launch&utm_content=reel_a",
      );

      expect(trackAnalyticsEvent("explore_cta_click", { entry_point: "header" })).toBe(true);
      expect(
        trackAnalyticsEvent("store_select", {
          store_id: "3a732110-0412-4481-a000-000000000001",
          entry_point: "behind_the_dinner",
        }),
      ).toBe(true);
      expect(
        trackAnalyticsEvent("roulette_spin", {
          bag_id: "731dea10-0412-4481-a000-000000000001",
          store_id: "3a732110-0412-4481-a000-000000000001",
          category: "dinner",
        }),
      ).toBe(true);
      expect(
        trackAnalyticsEvent("bag_section_toggle", {
          bag_id: "731dea10-0412-4481-a000-000000000001",
          store_id: "3a732110-0412-4481-a000-000000000001",
          section_name: "allergens",
        }),
      ).toBe(true);
      expect(
        trackAnalyticsEvent("bag_card_click", {
          bag_id: "731dea10-0412-4481-a000-000000000001",
          store_id: "3a732110-0412-4481-a000-000000000001",
          category: "dinner",
          entry_point: "explore_grid",
        }),
      ).toBe(true);

      const calls = vi.mocked(posthog.capture).mock.calls;
      expect(calls.map((c) => c[0])).toEqual(
        expect.arrayContaining([
          "explore_cta_click",
          "store_select",
          "roulette_spin",
          "bag_section_toggle",
          "bag_card_click",
        ]),
      );
      expect(calls[calls.length - 1]![1]).toEqual(
        expect.objectContaining({
          utm_source: "facebook",
          utm_medium: "paid_social",
          utm_campaign: "dinner_launch",
          utm_content: "reel_a",
          entry_point: "explore_grid",
          environment: "staging",
        }),
      );
    });

    it("strips display store names or invalid identifiers from store_id and bag_id", () => {
      const sanitized = sanitizeAnalyticsProperties({
        store_id: "Bếp Mâm Nhỏ",
        bag_id: "invalid bag id with spaces",
        section_name: "story",
      });
      expect(sanitized["store_id"]).toBeUndefined();
      expect(sanitized["bag_id"]).toBeUndefined();
      expect(sanitized["section_name"]).toBe("story");
    });

    it("blocks local development, 127.0.0.1, and webdriver automated traffic from hosted PostHog", () => {
      grantConsent();

      // 1. 127.0.0.1 isolated fixture host
      setMockLocation("http://127.0.0.1:4174/");
      expect(trackAnalyticsEvent("explore_cta_click", { entry_point: "header" })).toBe(false);

      // 2. Webdriver automation flag
      setMockLocation("https://staging.vuangonvuahoi.id.vn/");
      Object.defineProperty(navigator, "webdriver", { value: true, configurable: true });
      expect(trackAnalyticsEvent("explore_cta_click", { entry_point: "header" })).toBe(false);
      Object.defineProperty(navigator, "webdriver", { value: false, configurable: true });

      // 3. Development environment
      __resetAnalyticsStateForTesting();
      vi.stubEnv("VITE_ANALYTICS_ENV", "development");
      expect(initPostHog()).toBe(false);
    });
  });
});
