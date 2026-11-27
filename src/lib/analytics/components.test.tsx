import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import posthog from "posthog-js";
import { ConsentBanner } from "@/components/analytics/consent-banner";
import { AnalyticsTracker } from "@/components/analytics/analytics-tracker";
import { getConsentStatus, setConsentStatus } from "./consent";
import { __resetAnalyticsStateForTesting, __resetPageTemplateForTesting } from "./posthog";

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

let mockLocationPathname = "/";
let mockLocationSearch = "";

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("@tanstack/react-router");
  return {
    ...actual,
    useLocation: () => ({
      pathname: mockLocationPathname,
      search: mockLocationSearch,
      hash: "",
    }),
  };
});

describe("Analytics React Components (ConsentBanner & AnalyticsTracker)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    __resetAnalyticsStateForTesting();
    mockLocationPathname = "/";
    mockLocationSearch = "";

    vi.stubEnv("VITE_ANALYTICS_ENV", "staging");
    vi.stubEnv("VITE_POSTHOG_KEY", "phc_mock_key_test");
    vi.stubEnv("VITE_POSTHOG_HOST", "https://us.i.posthog.com");
  });

  describe("ConsentBanner", () => {
    it("renders the consent banner when consent status is null", () => {
      render(<ConsentBanner />);

      const banner = screen.getByRole("region", { name: "Tùy chọn quyền riêng tư & phân tích" });
      expect(banner).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Đồng ý" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Từ chối" })).toBeInTheDocument();
    });

    it("does not render when consent is already granted or denied", () => {
      setConsentStatus("granted");
      const { container } = render(<ConsentBanner />);
      expect(container.firstChild).toBeNull();
    });

    it("grants consent and hides banner when clicking 'Đồng ý'", () => {
      render(<ConsentBanner />);

      const grantBtn = screen.getByRole("button", { name: "Đồng ý" });
      fireEvent.click(grantBtn);

      expect(getConsentStatus()).toBe("granted");
      expect(screen.queryByRole("region")).toBeNull();
      expect(posthog.init).toHaveBeenCalled();
    });

    it("denies consent and hides banner when clicking 'Từ chối'", () => {
      render(<ConsentBanner />);

      const denyBtn = screen.getByRole("button", { name: "Từ chối" });
      fireEvent.click(denyBtn);

      expect(getConsentStatus()).toBe("denied");
      expect(screen.queryByRole("region")).toBeNull();
      expect(posthog.capture).not.toHaveBeenCalled();
    });
  });

  describe("AnalyticsTracker", () => {
    it("does NOT write UTM to sessionStorage on landing before consent", () => {
      mockLocationPathname = "/";
      mockLocationSearch = "?utm_source=tiktok&utm_medium=video&utm_campaign=cuu_bua_toi";

      render(<AnalyticsTracker />);

      expect(sessionStorage.getItem("cbt_analytics_utm")).toBeNull();
    });

    it("captures UTM parameters on landing and persists across navigation after consent", () => {
      setConsentStatus("granted");
      mockLocationPathname = "/";
      mockLocationSearch = "?utm_source=tiktok&utm_medium=video&utm_campaign=cuu_bua_toi";

      render(<AnalyticsTracker />);

      const stored = JSON.parse(sessionStorage.getItem("cbt_analytics_utm") || "{}");
      expect(stored.utm_source).toBe("tiktok");
      expect(stored.utm_medium).toBe("video");
      expect(stored.utm_campaign).toBe("cuu_bua_toi");
    });

    it("triggers $pageview and explore_open when user is on /explore with consent", () => {
      setConsentStatus("granted");
      mockLocationPathname = "/explore";
      mockLocationSearch = "";
      __resetPageTemplateForTesting();

      render(<AnalyticsTracker />);

      expect(posthog.capture).toHaveBeenCalledWith("$pageview", expect.objectContaining({
        page_path: "/explore",
      }));
      expect(posthog.capture).toHaveBeenCalledWith("explore_open", expect.objectContaining({
        page_path: "/explore",
      }));
    });

    it("does NOT trigger $pageview or events when visiting excluded routes like /admin", () => {
      setConsentStatus("granted");
      vi.mocked(posthog.capture).mockClear();
      mockLocationPathname = "/admin/login";
      __resetPageTemplateForTesting();

      render(<AnalyticsTracker />);

      expect(posthog.capture).not.toHaveBeenCalled();
    });
  });
});
