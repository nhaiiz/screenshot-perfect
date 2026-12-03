import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
// @ts-expect-error JS module in scripts/
import { createIsolatedDemoEnv } from "../../scripts/demo.mjs";
import { DemoModeBanner } from "@/components/marketplace-lite/demo-mode-banner";
import { db, qrUrl, type Order } from "@/lib/cbt";
import { getAnalyticsConfig } from "@/lib/analytics/config";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
}));

describe("OSS01.1 Demo Environment Isolation & Controls", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("strips all sensitive environment variable families by prefix using fake sentinel values", () => {
    const contaminated = {
      PATH: "/usr/bin",
      VITE_SUPABASE_URL: "https://sentinel-project.supabase.co",
      VITE_SUPABASE_ANON_KEY: "sentinel_anon_key",
      VITE_POSTHOG_KEY: "phc_sentinel_key",
      VITE_VIETQR_ACCOUNT: "0000000000",
      BFF_SESSION_KEY: "sentinel_session_key",
      BFF_TARGET_POLICY: "{\"sentinel\":true}",
      SUPABASE_SERVICE_ROLE_KEY: "sentinel_service_role",
      POSTHOG_PERSONAL_KEY: "phx_sentinel",
      CLOUDFLARE_API_TOKEN: "sentinel_cf_token",
      WRANGLER_API_TOKEN: "sentinel_wrangler",
      RESEND_API_KEY: "re_sentinel",
      SMTP_PASSWORD: "sentinel_smtp",
      EMAIL_FROM: "sentinel@example.com",
      VIETQR_SECRET: "sentinel_qr",
      LOVABLE_API_KEY: "sentinel_lovable",
      DATABASE_URL: "postgres://sentinel",
      PGPASSWORD: "sentinel_pg",
    };

    const isolated = createIsolatedDemoEnv(contaminated, { emptyEnvDir: "/tmp/empty-env" });

    expect(isolated.PATH).toBe("/usr/bin");
    expect(isolated.VITE_DEMO_MODE).toBe("true");
    expect(isolated.VITE_APP_ENV).toBe("demo");
    expect(isolated.DEMO_ISOLATED).toBe("1");
    expect(isolated.DEMO_VITE_ENV_DIR).toBe("/tmp/empty-env");

    for (const key of Object.keys(contaminated)) {
      if (key !== "PATH") {
        expect(isolated[key]).toBeUndefined();
      }
    }
  });

  it("blocks legacy Supabase and VietQR fallback paths and analytics in Demo Mode", () => {
    vi.stubEnv("VITE_DEMO_MODE", "true");
    vi.stubEnv("VITE_POSTHOG_KEY", "phc_sentinel_key");

    expect(() => db()).toThrow(/disabled in isolated Demo Mode/i);

    const sampleOrder: Order = {
      id: "ord-1",
      store_id: "store-1",
      bag_id: "bag-1",
      pickup_code: "CBT-1234",
      ref_code: "REF-1234",
      customer_phone: "0900000000",
      gross_amount: 49000,
      merchant_payable: 36750,
      net_revenue: 12250,
      status: "confirmed",
      settled: false,
      created_at: "2026-12-03T10:00:00+07:00",
    };
    const url = qrUrl(sampleOrder);
    expect(url.startsWith("data:image/svg+xml")).toBe(true);
    expect(url).not.toContain("img.vietqr.io");

    const analyticsCfg = getAnalyticsConfig();
    expect(analyticsCfg.isValid).toBe(false);
    expect(analyticsCfg.posthogKey).toBeNull();
  });

  it("disables simulated controls when /api/v2/demo/status fails and reports failed demo requests truthfully", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response("Not Found", { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);

    render(<DemoModeBanner />);
    await waitFor(() => {
      expect(screen.getByTestId("demo-proxy-unverified")).toBeTruthy();
    });
    expect(screen.queryByRole("button", { name: /Đăng nhập Demo/i })).toBeNull();
    cleanup();

    // Now test verified status followed by failed login
    const fetchVerifiedThenFail = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ demoMode: true, isolated: true }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ authenticated: false }), { status: 200 })
      )
      .mockResolvedValueOnce(new Response("Server Error", { status: 500 }));
    vi.stubGlobal("fetch", fetchVerifiedThenFail);

    render(<DemoModeBanner />);
    const loginBtn = await screen.findByRole("button", { name: /Đăng nhập Demo/i });
    fireEvent.click(loginBtn);

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("500");
    });
  });
});
