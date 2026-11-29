/**
 * ============================================================================
 * VỪA NGON VỪA HỜI — ADMIN ANALYTICS LITE BFF CLIENT CONTRACT (Track A03-FE)
 * Proposed authenticated server-side BFF endpoint:
 *   GET /api/v2/admin/analytics/overview?range=30d&env=all
 *
 * Security invariants:
 * - Never embeds or accepts PostHog Personal API Keys on the client.
 * - Consumes aggregated, non-PII metrics only through same-origin Admin session.
 * - Never fabricates mock metrics when the endpoint is unconfigured or unavailable.
 * ============================================================================
 */

export type AnalyticsDateRange = "today" | "7d" | "14d" | "30d" | "90d";
export type AnalyticsEnvironmentFilter = "all" | "staging" | "production";
export type SectionAvailability = "ready" | "empty" | "unavailable" | "error";

export interface TrafficOverviewMetrics {
  status: SectionAvailability;
  totalPageviews: number | null;
  uniqueVisitors: number | null;
  totalSessions: number | null;
  avgSessionDurationSeconds: number | null;
}

export interface TrafficTrendPoint {
  date: string; // YYYY-MM-DD (Asia/Ho_Chi_Minh)
  pageviews: number;
  visitors: number;
}

export interface AcquisitionSourceRow {
  source: string;
  medium: string;
  campaign: string;
  content: string | null;
  visitors: number;
  pageviews: number;
}

export interface DeviceBreakdownRow {
  deviceType: "mobile" | "tablet" | "desktop" | "unknown";
  visitors: number;
  sharePct: number | null;
}

export interface FunnelStepMetric {
  event: string;
  label: string;
  count: number | null;
  conversionPct: number | null;
}

export interface ProductPerformanceRow {
  bagId: string;
  bagTitle: string | null;
  storeId: string | null;
  storeName: string | null;
  views: number;
  clicks: number;
  reserveClicks: number;
}

export interface StorePerformanceRow {
  storeId: string;
  storeName: string | null;
  selects: number;
  reserveClicks: number;
}

export interface AdminAnalyticsOverviewResponse {
  meta: {
    range: AnalyticsDateRange;
    environment: AnalyticsEnvironmentFilter;
    timezone: "Asia/Ho_Chi_Minh";
    generatedAt: string;
    stale: boolean;
    cacheTtlSeconds: number;
    posthogProjectId: string;
    posthogDashboardUrl: string;
    reservationsEnabled: boolean;
  };
  trafficOverview: TrafficOverviewMetrics;
  trafficTrends: {
    status: SectionAvailability;
    points: TrafficTrendPoint[];
  };
  acquisition: {
    status: SectionAvailability;
    sources: AcquisitionSourceRow[];
    devices: DeviceBreakdownRow[];
  };
  conversion: {
    status: SectionAvailability;
    customerFunnel: {
      status: SectionAvailability;
      steps: FunnelStepMetric[];
    };
    engagementFunnel: {
      status: SectionAvailability;
      steps: FunnelStepMetric[];
    };
  };
  performance: {
    status: SectionAvailability;
    topProducts: ProductPerformanceRow[];
    topStores: StorePerformanceRow[];
  };
  retention: {
    status: SectionAvailability;
    newVisitors: number | null;
    returningVisitors: number | null;
    summaryNote?: string | null;
  };
  featureEngagement: {
    status: SectionAvailability;
    rouletteSpins: number | null;
    reminderClicks: number | null;
    filterApplied: number | null;
    sectionToggles: number | null;
  };
}

export type AdminAnalyticsResult =
  | { ok: true; data: AdminAnalyticsOverviewResponse }
  | {
      ok: false;
      kind: "not_configured" | "unauthorized" | "unavailable" | "error";
      status: number;
      message: string;
    };

export const POSTHOG_PROJECT_URL = "https://us.posthog.com/project/760712";

export async function getAdminAnalyticsOverview(
  params: {
    range: AnalyticsDateRange;
    environment: AnalyticsEnvironmentFilter;
  },
  signal?: AbortSignal,
): Promise<AdminAnalyticsResult> {
  const qs = new URLSearchParams({
    range: params.range,
    env: params.environment,
  });

  try {
    const response = await fetch(`/api/v2/admin/analytics/overview?${qs.toString()}`, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json" },
      ...(signal ? { signal } : {}),
    });

    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        kind: "unauthorized",
        status: response.status,
        message: "Phiên Quản trị không hợp lệ hoặc chưa được cấp quyền xem Phân tích.",
      };
    }

    if (response.status === 404 || response.status === 501) {
      return {
        ok: false,
        kind: "not_configured",
        status: response.status,
        message:
          "Cổng BFF Phân tích (/api/v2/admin/analytics/overview) chưa được kích hoạt trên máy chủ.",
      };
    }

    if (response.status === 502 || response.status === 503 || response.status === 504) {
      return {
        ok: false,
        kind: "unavailable",
        status: response.status,
        message: "Dịch vụ PostHog hoặc BFF tạm thời gián đoạn. Vui lòng thử lại sau.",
      };
    }

    if (!response.ok) {
      return {
        ok: false,
        kind: "error",
        status: response.status,
        message: `Không thể tải dữ liệu phân tích (HTTP ${response.status}).`,
      };
    }

    const payload = (await response.json()) as AdminAnalyticsOverviewResponse;
    return { ok: true, data: payload };
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    return {
      ok: false,
      kind: "error",
      status: 0,
      message: "Lỗi kết nối mạng khi tải dữ liệu phân tích.",
    };
  }
}
