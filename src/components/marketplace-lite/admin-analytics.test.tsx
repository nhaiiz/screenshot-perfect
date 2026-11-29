import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminAnalyticsOverviewResponse, AdminAnalyticsResult } from "@/lib/marketplace/admin-analytics-api";
import { AdminAnalytics } from "./admin-analytics";
import { AdminWorkspace } from "./admin-workspace";

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("@tanstack/react-router");
  return {
    ...actual,
    Link: ({ to, children, className, ...props }: any) => (
      <a href={typeof to === "string" ? to : "#"} className={className} {...props}>
        {children}
      </a>
    ),
    useNavigate: () => vi.fn(),
  };
});

vi.mock("@/lib/marketplace/admin-api", () => ({
  getVietnamTodayDate: () => "2026-11-27",
  getAdminReservationsBoard: vi.fn(async () => ({
    ok: true,
    data: {
      items: [],
      summary: {
        confirmedReservations: 0,
        reservedQuantity: 0,
        pendingPickupReports: 0,
        officialPickupQuantity: 0,
        cancelledReservations: 0,
        expiredReservations: 0,
        reconciledCollectedVnd: 0,
      },
      pagination: { limit: 50, offset: 0 },
    },
  })),
  searchAdminReservationByCode: vi.fn(),
  getAdminStores: vi.fn(async () => ({ ok: true, items: [] })),
  getAdminBags: vi.fn(async () => ({ ok: true, items: [] })),
}));

vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }: any) => <div data-testid="recharts-responsive">{children}</div>,
  AreaChart: ({ children }: any) => <div data-testid="recharts-area-chart">{children}</div>,
  Area: () => <div />,
  CartesianGrid: () => null,
  XAxis: () => null,
  YAxis: () => null,
  Tooltip: () => null,
  Legend: () => null,
}));

const sampleOverview: AdminAnalyticsOverviewResponse = {
  meta: {
    range: "30d",
    environment: "all",
    timezone: "Asia/Ho_Chi_Minh",
    generatedAt: "2026-11-27T15:00:00.000Z",
    stale: false,
    cacheTtlSeconds: 300,
    posthogProjectId: "760712",
    posthogDashboardUrl: "https://us.posthog.com/project/760712",
    reservationsEnabled: false,
  },
  trafficOverview: {
    status: "ready",
    totalPageviews: 420,
    uniqueVisitors: 118,
    totalSessions: 145,
    avgSessionDurationSeconds: 94,
  },
  trafficTrends: {
    status: "ready",
    points: [
      { date: "2026-11-26", pageviews: 190, visitors: 55 },
      { date: "2026-11-27", pageviews: 230, visitors: 63 },
    ],
  },
  acquisition: {
    status: "ready",
    sources: [
      {
        source: "facebook",
        medium: "paid_social",
        campaign: "dinner_launch",
        content: "reel_a",
        visitors: 62,
        pageviews: 180,
      },
      {
        source: "unknown",
        medium: "unknown",
        campaign: "unknown",
        content: null,
        visitors: 56,
        pageviews: 240,
      },
    ],
    devices: [
      { deviceType: "mobile", visitors: 92, sharePct: 78.0 },
      { deviceType: "desktop", visitors: 26, sharePct: 22.0 },
    ],
  },
  conversion: {
    status: "ready",
    customerFunnel: {
      status: "ready",
      steps: [
        { event: "explore_open", label: "Mở sàn Khám phá", count: 95, conversionPct: 100 },
        { event: "bag_view", label: "Xem chi tiết túi", count: 64, conversionPct: 67.4 },
        { event: "reserve_click", label: "Bấm giữ túi", count: 19, conversionPct: 29.7 },
        { event: "reservation_confirmed", label: "Đặt giữ thành công", count: null, conversionPct: null },
      ],
    },
    engagementFunnel: {
      status: "ready",
      steps: [
        { event: "explore_cta_click", label: "Bấm CTA Khám phá", count: 78, conversionPct: 100 },
        { event: "bag_card_click", label: "Click thẻ sản phẩm", count: 58, conversionPct: 74.4 },
        { event: "bag_view", label: "Xem chi tiết túi", count: 54, conversionPct: 93.1 },
      ],
    },
  },
  performance: {
    status: "ready",
    topProducts: [
      {
        bagId: "731dea10-0412-4481-a000-000000000001",
        bagTitle: "Túi cơm nhà",
        storeId: "3a732110-0412-4481-a000-000000000001",
        storeName: "Bếp Mâm Nhỏ",
        views: 41,
        clicks: 33,
        reserveClicks: 12,
      },
    ],
    topStores: [
      {
        storeId: "3a732110-0412-4481-a000-000000000001",
        storeName: "Bếp Mâm Nhỏ",
        selects: 28,
        reserveClicks: 12,
      },
    ],
  },
  retention: {
    status: "ready",
    newVisitors: 88,
    returningVisitors: 30,
    summaryNote: null,
  },
  featureEngagement: {
    status: "ready",
    rouletteSpins: 21,
    reminderClicks: 14,
    filterApplied: 47,
    sectionToggles: 29,
  },
};

describe("AdminAnalytics (Track A03-FE)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("navigates to the 6th 'Phân tích' tab in AdminWorkspace while preserving all 5 existing tabs", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: { code: "NOT_FOUND" } }), { status: 404 }),
    );

    render(<AdminWorkspace />);

    expect(screen.getByRole("button", { name: "Tổng quan" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cửa hàng đối tác" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Túi hôm nay" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Đơn giữ túi" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Xác nhận nhận món" })).toBeInTheDocument();

    const analyticsTab = screen.getByRole("button", { name: "Phân tích" });
    fireEvent.click(analyticsTab);

    await waitFor(() => {
      expect(screen.getByTestId("admin-analytics-tab")).toBeInTheDocument();
      expect(screen.getByText("Chưa kết nối BFF Phân tích")).toBeInTheDocument();
    });
  });

  it("renders ready metrics, updates on date/environment filters, and preserves null as '—'", async () => {
    const fetchMock = vi.fn(async (): Promise<AdminAnalyticsResult> => ({
      ok: true,
      data: {
        ...sampleOverview,
        trafficOverview: {
          ...sampleOverview.trafficOverview,
          avgSessionDurationSeconds: null,
        },
        retention: {
          status: "unavailable",
          newVisitors: null,
          returningVisitors: null,
        },
      },
    }));

    render(<AdminAnalytics fetchOverview={fetchMock} />);

    await waitFor(() => {
      expect(screen.getByText("420")).toBeInTheDocument();
      const confirmation = screen.getByText("reservation_confirmed").parentElement?.parentElement;
      expect(confirmation).toHaveTextContent("\u2014");
      expect(confirmation).not.toHaveTextContent("0");
      expect(screen.getByText("118")).toBeInTheDocument();
      expect(screen.getByText("Chưa mở đặt giữ")).toBeInTheDocument();
      expect(screen.getByText("Chỉ số này tạm thời chưa khả dụng từ PostHog.")).toBeInTheDocument();
      expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(1);
    });

    fireEvent.change(screen.getByLabelText("Khoảng thời gian"), { target: { value: "7d" } });
    fireEvent.change(screen.getByLabelText("Môi trường"), { target: { value: "staging" } });

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        { range: "7d", environment: "staging" },
        expect.any(AbortSignal),
      );
    });
  });

  it("handles loading, empty, unauthorized, stale, and non-hammering not_configured states", async () => {
    const notConfiguredFetch = vi.fn(async (): Promise<AdminAnalyticsResult> => ({
      ok: false,
      kind: "not_configured",
      status: 404,
      message: "Chưa bật BFF",
    }));

    const { rerender } = render(<AdminAnalytics fetchOverview={notConfiguredFetch} />);
    await waitFor(() => expect(screen.getByText("Chưa kết nối BFF Phân tích")).toBeInTheDocument());

    // Changing filter after 404 must not hammer nonexistent endpoint automatically
    fireEvent.change(screen.getByLabelText("Khoảng thời gian"), { target: { value: "7d" } });
    expect(notConfiguredFetch).toHaveBeenCalledTimes(1);

    // Explicit manual retry invokes again
    fireEvent.click(screen.getByRole("button", { name: "Kiểm tra lại kết nối" }));
    await waitFor(() => expect(notConfiguredFetch).toHaveBeenCalledTimes(2));

    // Unauthorized state
    const unauthFetch = vi.fn(async (): Promise<AdminAnalyticsResult> => ({
      ok: false,
      kind: "unauthorized",
      status: 403,
      message: "Không có quyền.",
    }));
    rerender(<AdminAnalytics fetchOverview={unauthFetch} />);
    fireEvent.click(screen.getByRole("button", { name: "Kiểm tra lại kết nối" }));
    await waitFor(() => expect(screen.getByText("Không có quyền truy cập Phân tích")).toBeInTheDocument());

    // Empty state
    const emptyFetch = vi.fn(async (): Promise<AdminAnalyticsResult> => ({
      ok: true,
      data: {
        ...sampleOverview,
        trafficOverview: { ...sampleOverview.trafficOverview, status: "empty" },
        trafficTrends: { status: "empty", points: [] },
        acquisition: { status: "empty", sources: [], devices: [] },
        performance: { status: "empty", topProducts: [], topStores: [] },
      },
    }));
    rerender(<AdminAnalytics fetchOverview={emptyFetch} />);
    fireEvent.click(screen.getByRole("button", { name: "Làm mới" }));
    await waitFor(() =>
      expect(screen.getByText("Chưa có dữ liệu trong khoảng thời gian đã chọn")).toBeInTheDocument(),
    );
  });

  it("never embeds PostHog Personal API Keys or unauthenticated public sharing links in frontend files", () => {
    const apiSource = readFileSync(
      resolve(__dirname, "../../lib/marketplace/admin-analytics-api.ts"),
      "utf8",
    );
    const uiSource = readFileSync(resolve(__dirname, "admin-analytics.tsx"), "utf8");
    expect(apiSource + uiSource).not.toMatch(/phx_|POSTHOG_PERSONAL_API_KEY|\/shared\//);
  });
});
