import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Clock,
  ExternalLink,
  Info,
  Lock,
  RefreshCw,
  TrendingUp,
  Users,
} from "lucide-react";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";

import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import {
  getAdminAnalyticsOverview,
  POSTHOG_PROJECT_URL,
  type AdminAnalyticsOverviewResponse,
  type AdminAnalyticsResult,
  type AnalyticsDateRange,
  type AnalyticsEnvironmentFilter,
  type SectionAvailability,
} from "@/lib/marketplace/admin-analytics-api";

export interface AdminAnalyticsCatalogLookup {
  storesById?: Record<string, string> | undefined;
  bagsById?: Record<string, { title: string; storeName?: string | undefined }> | undefined;
}

export interface AdminAnalyticsProps {
  fetchOverview?: typeof getAdminAnalyticsOverview;
  catalogLookup?: AdminAnalyticsCatalogLookup | undefined;
}

const DATE_RANGE_OPTIONS: { value: AnalyticsDateRange; label: string }[] = [
  { value: "today", label: "Hôm nay" },
  { value: "7d", label: "7 ngày qua" },
  { value: "14d", label: "14 ngày qua" },
  { value: "30d", label: "30 ngày qua" },
  { value: "90d", label: "90 ngày qua" },
];

const ENVIRONMENT_OPTIONS: { value: AnalyticsEnvironmentFilter; label: string }[] = [
  { value: "all", label: "Tất cả môi trường" },
  { value: "staging", label: "Staging" },
  { value: "production", label: "Production" },
];

const TRAFFIC_CHART_CONFIG = {
  pageviews: { label: "Lượt xem trang", color: "#E55A2B" },
  visitors: { label: "Khách ẩn danh", color: "#182420" },
} satisfies ChartConfig;

function formatCount(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return value.toLocaleString("vi-VN");
}

function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) return "—";
  const rounded = Math.max(0, Math.round(seconds));
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  if (mins === 0) return `${secs} giây`;
  return `${mins}p ${String(secs).padStart(2, "0")}s`;
}

function formatShortId(id: string): string {
  return id.length > 8 ? id.slice(0, 8) : id;
}

function formatAttributionLabel(value: string | null | undefined): string {
  if (!value || value === "unknown" || value === "(none)" || value === "$direct") {
    return "Chưa xác định / Không gắn thẻ";
  }
  return value;
}

function SectionStatusNotice({
  status,
  emptyMessage,
}: {
  status: SectionAvailability;
  emptyMessage: string;
}) {
  if (status === "ready") return null;
  const text =
    status === "empty"
      ? emptyMessage
      : status === "unavailable"
        ? "Chỉ số này tạm thời chưa khả dụng từ PostHog."
        : "Không thể tải phân mục này.";
  return (
    <div className="rounded-xl border border-[#E8E8E8] bg-[#F7F8F7] px-4 py-6 text-center text-xs text-[#54625E]">
      {text}
    </div>
  );
}

export function AdminAnalytics({
  fetchOverview = getAdminAnalyticsOverview,
  catalogLookup,
}: AdminAnalyticsProps) {
  const [range, setRange] = useState<AnalyticsDateRange>("30d");
  const [environment, setEnvironment] = useState<AnalyticsEnvironmentFilter>("all");
  const [loading, setLoading] = useState<boolean>(true);
  const [data, setData] = useState<AdminAnalyticsOverviewResponse | null>(null);
  const [failure, setFailure] = useState<Extract<AdminAnalyticsResult, { ok: false }> | null>(null);
  const [endpointNotConfigured, setEndpointNotConfigured] = useState<boolean>(false);
  const abortRef = useRef<AbortController | null>(null);

  const loadAnalytics = useCallback(
    async (forceRetry = false) => {
      if (endpointNotConfigured && !forceRetry) {
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setLoading(true);
      setFailure(null);

      try {
        const result = await fetchOverview({ range, environment }, controller.signal);
        if (controller.signal.aborted) return;

        if (result.ok) {
          setEndpointNotConfigured(false);
          setData(result.data);
          setFailure(null);
        } else {
          setData(null);
          setFailure(result);
          if (result.kind === "not_configured") {
            setEndpointNotConfigured(true);
          }
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setData(null);
        setFailure({
          ok: false,
          kind: "error",
          status: 0,
          message: "Không thể tải dữ liệu phân tích.",
        });
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    },
    [endpointNotConfigured, environment, fetchOverview, range],
  );

  useEffect(() => {
    void loadAnalytics(false);
    return () => {
      abortRef.current?.abort();
    };
  }, [loadAnalytics]);

  const resolveBagTitle = useCallback(
    (bagId: string, apiTitle: string | null) => {
      const fromCatalog = catalogLookup?.bagsById?.[bagId]?.title;
      return fromCatalog || apiTitle || `Túi #${formatShortId(bagId)}`;
    },
    [catalogLookup],
  );

  const resolveStoreName = useCallback(
    (storeId: string | null, apiStoreName: string | null) => {
      if (!storeId) return apiStoreName || "Đối tác không xác định";
      const fromCatalog = catalogLookup?.storesById?.[storeId];
      return fromCatalog || apiStoreName || `Đối tác #${formatShortId(storeId)}`;
    },
    [catalogLookup],
  );

  const isGlobalEmpty = useMemo(() => {
    if (!data) return false;
    return (
      data.trafficOverview.status === "empty" &&
      data.trafficTrends.status === "empty" &&
      data.acquisition.status === "empty" &&
      data.performance.status === "empty"
    );
  }, [data]);

  const dashboardHref = data?.meta.posthogDashboardUrl || POSTHOG_PROJECT_URL;

  return (
    <div className="space-y-6" data-testid="admin-analytics-tab">
      {/* Header & Global Filters */}
      <section className="rounded-2xl border border-[#E8E8E8] bg-white p-4 sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="font-display text-lg font-bold tracking-[-0.02em] text-[#182420]">
              Phân tích hành vi & Lưu lượng
            </h2>
            <p className="mt-0.5 text-xs text-[#54625E]">
              Tổng hợp ẩn danh từ PostHog (múi giờ Asia/Ho_Chi_Minh · không lưu PII).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="sr-only" htmlFor="analytics-range-select">
              Khoảng thời gian
            </label>
            <select
              id="analytics-range-select"
              aria-label="Khoảng thời gian"
              value={range}
              onChange={(e) => setRange(e.target.value as AnalyticsDateRange)}
              className="min-h-[38px] rounded-xl border border-[#D4D8D6] bg-white px-3 py-1.5 text-xs font-semibold text-[#182420] focus:border-[#E55A2B] focus:outline-none"
            >
              {DATE_RANGE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <label className="sr-only" htmlFor="analytics-env-select">
              Môi trường
            </label>
            <select
              id="analytics-env-select"
              aria-label="Môi trường"
              value={environment}
              onChange={(e) => setEnvironment(e.target.value as AnalyticsEnvironmentFilter)}
              className="min-h-[38px] rounded-xl border border-[#D4D8D6] bg-white px-3 py-1.5 text-xs font-semibold text-[#182420] focus:border-[#E55A2B] focus:outline-none"
            >
              {ENVIRONMENT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => void loadAnalytics(true)}
              disabled={loading}
              className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-[#D4D8D6] bg-white px-3 py-1.5 text-xs font-semibold text-[#182420] hover:border-[#FF884D] hover:bg-[#FFF0E6] hover:text-[#C3441B] disabled:opacity-50"
            >
              <RefreshCw size={13} className={loading ? "animate-spin" : ""} aria-hidden="true" />
              <span>Làm mới</span>
            </button>

            <a
              href={dashboardHref}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#C3441B] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#A63612]"
            >
              <span>Mở PostHog</span>
              <ExternalLink size={13} aria-hidden="true" />
            </a>
          </div>
        </div>
      </section>

      {/* Loading State */}
      {loading && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-busy="true">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-24 animate-pulse rounded-2xl border border-[#E8E8E8] bg-white p-4"
            />
          ))}
        </div>
      )}

      {/* Non-Ready States */}
      {!loading && failure && (
        <section
          role="status"
          className="rounded-2xl border border-[#E8E8E8] bg-white p-6 text-center"
        >
          <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-[#FFF0E6] text-[#C3441B]">
            {failure.kind === "unauthorized" ? (
              <Lock size={18} aria-hidden="true" />
            ) : failure.kind === "not_configured" ? (
              <Info size={18} aria-hidden="true" />
            ) : (
              <AlertCircle size={18} aria-hidden="true" />
            )}
          </div>
          <h3 className="font-display text-base font-bold text-[#182420]">
            {failure.kind === "not_configured"
              ? "Chưa kết nối BFF Phân tích"
              : failure.kind === "unauthorized"
                ? "Không có quyền truy cập Phân tích"
                : failure.kind === "unavailable"
                  ? "Dữ liệu phân tích tạm thời gián đoạn"
                  : "Không thể tải dữ liệu phân tích"}
          </h3>
          <p className="mx-auto mt-1.5 max-w-lg text-xs leading-relaxed text-[#54625E]">
            {failure.message}
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => void loadAnalytics(true)}
              className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-[#D4D8D6] bg-white px-4 py-1.5 text-xs font-semibold text-[#182420] hover:border-[#FF884D] hover:text-[#C3441B]"
            >
              <RefreshCw size={13} aria-hidden="true" />
              <span>Kiểm tra lại kết nối</span>
            </button>
            <a
              href={POSTHOG_PROJECT_URL}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#C3441B] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#A63612]"
            >
              <span>Xem trực tiếp trên PostHog</span>
              <ExternalLink size={13} aria-hidden="true" />
            </a>
          </div>
        </section>
      )}

      {/* Stale Banner */}
      {!loading && data?.meta.stale && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#F3D8A0] bg-[#FFF6E3] px-4 py-2.5 text-xs text-[#7C4A05]"
        >
          <span>
            Đang hiển thị bản cache lúc{" "}
            {new Date(data.meta.generatedAt).toLocaleString("vi-VN", {
              timeZone: "Asia/Ho_Chi_Minh",
            })}
            . Dữ liệu có thể trễ so với thời gian thực.
          </span>
          <button
            type="button"
            onClick={() => void loadAnalytics(true)}
            className="cursor-pointer font-bold underline underline-offset-2"
          >
            Làm mới ngay
          </button>
        </div>
      )}

      {/* Global Empty State */}
      {!loading && data && isGlobalEmpty && (
        <section className="rounded-2xl border border-[#E8E8E8] bg-white p-8 text-center">
          <h3 className="font-display text-base font-bold text-[#182420]">
            Chưa có dữ liệu trong khoảng thời gian đã chọn
          </h3>
          <p className="mt-1 text-xs text-[#54625E]">
            Thử mở rộng khoảng ngày hoặc chọn Tất cả môi trường để xem dữ liệu lịch sử.
          </p>
        </section>
      )}

      {/* Ready Analytics Sections */}
      {!loading && data && !isGlobalEmpty && (
        <>
          {/* Freshness line */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#54625E]">
            <span>
              Cập nhật:{" "}
              <strong className="text-[#182420]">
                {new Date(data.meta.generatedAt).toLocaleString("vi-VN", {
                  timeZone: "Asia/Ho_Chi_Minh",
                })}{" "}
                (GMT+7)
              </strong>
            </span>
            <span>Project PostHog #{data.meta.posthogProjectId}</span>
          </div>

          {/* A. Traffic Overview */}
          <section aria-label="Tổng quan lưu lượng">
            {data.trafficOverview.status !== "ready" ? (
              <SectionStatusNotice
                status={data.trafficOverview.status}
                emptyMessage="Chưa có dữ liệu tổng quan lưu lượng."
              />
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-2xl border border-[#E8E8E8] bg-white p-4">
                  <div className="text-xs font-medium text-[#54625E]">Tổng lượt xem trang</div>
                  <div className="mt-2 font-display text-2xl font-bold text-[#182420] tabular-nums">
                    {formatCount(data.trafficOverview.totalPageviews)}
                  </div>
                </div>
                <div className="rounded-2xl border border-[#E8E8E8] bg-white p-4">
                  <div className="text-xs font-medium text-[#54625E]">Khách ẩn danh duy nhất</div>
                  <div className="mt-2 font-display text-2xl font-bold text-[#E55A2B] tabular-nums">
                    {formatCount(data.trafficOverview.uniqueVisitors)}
                  </div>
                </div>
                <div className="rounded-2xl border border-[#E8E8E8] bg-white p-4">
                  <div className="text-xs font-medium text-[#54625E]">Tổng số phiên</div>
                  <div className="mt-2 font-display text-2xl font-bold text-[#182420] tabular-nums">
                    {formatCount(data.trafficOverview.totalSessions)}
                  </div>
                </div>
                <div className="rounded-2xl border border-[#E8E8E8] bg-white p-4">
                  <div className="flex items-center gap-1 text-xs font-medium text-[#54625E]">
                    <Clock size={12} aria-hidden="true" />
                    <span>Thời lượng phiên TB</span>
                  </div>
                  <div className="mt-2 font-display text-2xl font-bold text-[#182420] tabular-nums">
                    {formatDuration(data.trafficOverview.avgSessionDurationSeconds)}
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* B. Traffic Trends */}
          <section className="rounded-2xl border border-[#E8E8E8] bg-white p-5">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <TrendingUp size={16} className="text-[#E55A2B]" aria-hidden="true" />
                <h3 className="font-display text-sm font-bold text-[#182420]">
                  Xu hướng lưu lượng theo ngày
                </h3>
              </div>
              <span className="text-[11px] text-[#54625E]">Lượt xem trang & Khách ẩn danh</span>
            </div>
            {data.trafficTrends.status !== "ready" || data.trafficTrends.points.length === 0 ? (
              <SectionStatusNotice
                status={data.trafficTrends.status === "ready" ? "empty" : data.trafficTrends.status}
                emptyMessage="Chưa có dữ liệu xu hướng theo ngày."
              />
            ) : (
              <ChartContainer config={TRAFFIC_CHART_CONFIG} className="h-[240px] w-full">
                <AreaChart data={data.trafficTrends.points} margin={{ left: 4, right: 12, top: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E8E8E8" />
                  <XAxis dataKey="date" tickLine={false} axisLine={false} tickMargin={8} />
                  <YAxis tickLine={false} axisLine={false} width={36} />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <Area
                    type="monotone"
                    dataKey="pageviews"
                    stroke="#E55A2B"
                    fill="#FFF0E6"
                    strokeWidth={2}
                  />
                  <Area
                    type="monotone"
                    dataKey="visitors"
                    stroke="#182420"
                    fill="#F7F8F7"
                    strokeWidth={2}
                  />
                </AreaChart>
              </ChartContainer>
            )}
          </section>

          {/* C. Acquisition & Device */}
          <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="rounded-2xl border border-[#E8E8E8] bg-white p-5 lg:col-span-2">
              <h3 className="mb-3 font-display text-sm font-bold text-[#182420]">
                Nguồn truy cập & UTM
              </h3>
              {data.acquisition.status !== "ready" || data.acquisition.sources.length === 0 ? (
                <SectionStatusNotice
                  status={data.acquisition.status === "ready" ? "empty" : data.acquisition.status}
                  emptyMessage="Chưa ghi nhận dữ liệu nguồn truy cập."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E8E8E8] text-[#54625E]">
                        <th className="py-2 pr-3 font-semibold">Nguồn / Medium</th>
                        <th className="py-2 pr-3 font-semibold">Chiến dịch</th>
                        <th className="py-2 pr-3 font-semibold">Nội dung</th>
                        <th className="py-2 text-right font-semibold">Khách</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.acquisition.sources.map((row, idx) => (
                        <tr key={`${row.source}-${row.campaign}-${idx}`} className="border-b border-[#F7F8F7]">
                          <td className="py-2.5 pr-3 font-medium text-[#182420]">
                            {formatAttributionLabel(row.source)} / {formatAttributionLabel(row.medium)}
                          </td>
                          <td className="py-2.5 pr-3 text-[#54625E]">
                            {formatAttributionLabel(row.campaign)}
                          </td>
                          <td className="py-2.5 pr-3 text-[#54625E]">
                            {row.content || "—"}
                          </td>
                          <td className="py-2.5 text-right font-semibold text-[#182420] tabular-nums">
                            {formatCount(row.visitors)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-[#E8E8E8] bg-white p-5">
              <h3 className="mb-3 font-display text-sm font-bold text-[#182420]">Thiết bị</h3>
              {data.acquisition.status !== "ready" || data.acquisition.devices.length === 0 ? (
                <SectionStatusNotice
                  status={data.acquisition.status === "ready" ? "empty" : data.acquisition.status}
                  emptyMessage="Chưa có dữ liệu thiết bị."
                />
              ) : (
                <ul className="space-y-2.5 text-xs">
                  {data.acquisition.devices.map((dev) => (
                    <li
                      key={dev.deviceType}
                      className="flex items-center justify-between rounded-xl border border-[#E8E8E8] bg-[#F7F8F7] px-3 py-2"
                    >
                      <span className="font-semibold capitalize text-[#182420]">
                        {dev.deviceType === "unknown" ? "Chưa xác định" : dev.deviceType}
                      </span>
                      <span className="font-mono text-[#182420] tabular-nums">
                        {formatCount(dev.visitors)}
                        {dev.sharePct !== null ? ` (${dev.sharePct.toFixed(1)}%)` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {/* D. Customer Conversion Funnels */}
          <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-[#E8E8E8] bg-white p-5">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-bold text-[#182420]">
                  Phễu chuyển đổi khách hàng
                </h3>
                {!data.meta.reservationsEnabled && (
                  <span className="rounded-full border border-[#F3D8A0] bg-[#FFF6E3] px-2.5 py-0.5 text-[10px] font-bold text-[#7C4A05]">
                    Đặt giữ đang tắt
                  </span>
                )}
              </div>
              {!["ready", "empty"].includes(data.conversion.customerFunnel.status) ||
              data.conversion.customerFunnel.steps.length === 0 ? (
                <SectionStatusNotice
                  status={
                    data.conversion.customerFunnel.status === "ready"
                      ? "empty"
                      : data.conversion.customerFunnel.status
                  }
                  emptyMessage="Chưa có dữ liệu phễu đặt giữ."
                />
              ) : (
                <div className="space-y-2.5 text-xs">
                  {data.conversion.customerFunnel.steps.map((step) => {
                    const hideConversion =
                      !data.meta.reservationsEnabled && step.event === "reservation_confirmed";
                    return (
                      <div
                        key={step.event}
                        className="flex items-center justify-between rounded-xl border border-[#E8E8E8] bg-[#F7F8F7] px-3 py-2.5"
                      >
                        <div>
                          <div className="font-semibold text-[#182420]">{step.label}</div>
                          <div className="font-mono text-[10px] text-[#54625E]">{step.event}</div>
                        </div>
                        <div className="text-right tabular-nums">
                          <div className="font-bold text-[#182420]">{formatCount(step.count)}</div>
                          <div className="text-[11px] text-[#54625E]">
                            {hideConversion
                              ? "Chưa mở đặt giữ"
                              : step.conversionPct !== null
                                ? `${step.conversionPct.toFixed(1)}%`
                                : "—"}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-[#E8E8E8] bg-white p-5">
              <h3 className="mb-3 font-display text-sm font-bold text-[#182420]">
                Phễu tương tác sản phẩm
              </h3>
              {data.conversion.engagementFunnel.status !== "ready" ||
              data.conversion.engagementFunnel.steps.length === 0 ? (
                <SectionStatusNotice
                  status={
                    data.conversion.engagementFunnel.status === "ready"
                      ? "empty"
                      : data.conversion.engagementFunnel.status
                  }
                  emptyMessage="Chưa có dữ liệu phễu tương tác sản phẩm."
                />
              ) : (
                <div className="space-y-2.5 text-xs">
                  {data.conversion.engagementFunnel.steps.map((step) => (
                    <div
                      key={step.event}
                      className="flex items-center justify-between rounded-xl border border-[#E8E8E8] bg-[#F7F8F7] px-3 py-2.5"
                    >
                      <div>
                        <div className="font-semibold text-[#182420]">{step.label}</div>
                        <div className="font-mono text-[10px] text-[#54625E]">{step.event}</div>
                      </div>
                      <div className="text-right tabular-nums">
                        <div className="font-bold text-[#182420]">{formatCount(step.count)}</div>
                        <div className="text-[11px] text-[#54625E]">
                          {step.conversionPct !== null ? `${step.conversionPct.toFixed(1)}%` : "—"}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* E. Product & Partner Performance */}
          <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-[#E8E8E8] bg-white p-5">
              <h3 className="mb-3 font-display text-sm font-bold text-[#182420]">
                Hiệu suất túi cứu bữa
              </h3>
              {data.performance.status !== "ready" || data.performance.topProducts.length === 0 ? (
                <SectionStatusNotice
                  status={data.performance.status === "ready" ? "empty" : data.performance.status}
                  emptyMessage="Chưa có dữ liệu hiệu suất túi."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E8E8E8] text-[#54625E]">
                        <th className="py-2 pr-3 font-semibold">Túi / Quán</th>
                        <th className="py-2 pr-2 text-right font-semibold">Click thẻ</th>
                        <th className="py-2 pr-2 text-right font-semibold">Xem</th>
                        <th className="py-2 text-right font-semibold">Ý định đặt</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.performance.topProducts.map((p) => (
                        <tr key={p.bagId} className="border-b border-[#F7F8F7]">
                          <td className="py-2 pr-3">
                            <div className="font-semibold text-[#182420]">
                              {resolveBagTitle(p.bagId, p.bagTitle)}
                            </div>
                            <div className="text-[11px] text-[#54625E]">
                              {resolveStoreName(p.storeId, p.storeName)}
                            </div>
                          </td>
                          <td className="py-2 pr-2 text-right tabular-nums">{formatCount(p.clicks)}</td>
                          <td className="py-2 pr-2 text-right tabular-nums">{formatCount(p.views)}</td>
                          <td className="py-2 text-right font-semibold text-[#C3441B] tabular-nums">
                            {formatCount(p.reserveClicks)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-[#E8E8E8] bg-white p-5">
              <h3 className="mb-3 font-display text-sm font-bold text-[#182420]">
                Đối tác được quan tâm
              </h3>
              {data.performance.status !== "ready" || data.performance.topStores.length === 0 ? (
                <SectionStatusNotice
                  status={data.performance.status === "ready" ? "empty" : data.performance.status}
                  emptyMessage="Chưa có dữ liệu chọn cửa hàng."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E8E8E8] text-[#54625E]">
                        <th className="py-2 pr-3 font-semibold">Cửa hàng</th>
                        <th className="py-2 pr-2 text-right font-semibold">Lượt chọn</th>
                        <th className="py-2 text-right font-semibold">Ý định đặt</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.performance.topStores.map((s) => (
                        <tr key={s.storeId} className="border-b border-[#F7F8F7]">
                          <td className="py-2 pr-3 font-semibold text-[#182420]">
                            {resolveStoreName(s.storeId, s.storeName)}
                          </td>
                          <td className="py-2 pr-2 text-right tabular-nums">
                            {formatCount(s.selects)}
                          </td>
                          <td className="py-2 text-right font-semibold text-[#C3441B] tabular-nums">
                            {formatCount(s.reserveClicks)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>

          {/* F. Retention & G. Feature Engagement */}
          <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-[#E8E8E8] bg-white p-5">
              <div className="mb-3 flex items-center gap-2">
                <Users size={15} className="text-[#E55A2B]" aria-hidden="true" />
                <h3 className="font-display text-sm font-bold text-[#182420]">
                  Khách mới & Khách quay lại
                </h3>
              </div>
              {data.retention.status !== "ready" ? (
                <SectionStatusNotice
                  status={data.retention.status}
                  emptyMessage="Chưa đủ dữ liệu giữ chân người dùng."
                />
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="rounded-xl border border-[#E8E8E8] bg-[#F7F8F7] p-3">
                      <div className="text-[#54625E]">Khách mới (ẩn danh)</div>
                      <div className="mt-1 font-display text-xl font-bold text-[#182420] tabular-nums">
                        {formatCount(data.retention.newVisitors)}
                      </div>
                    </div>
                    <div className="rounded-xl border border-[#E8E8E8] bg-[#F7F8F7] p-3">
                      <div className="text-[#54625E]">Quay lại (ẩn danh)</div>
                      <div className="mt-1 font-display text-xl font-bold text-[#287A4D] tabular-nums">
                        {formatCount(data.retention.returningVisitors)}
                      </div>
                    </div>
                  </div>
                  <p className="text-[11px] leading-relaxed text-[#54625E]">
                    {data.retention.summaryNote ||
                      "Ước lượng dựa trên mã định danh ẩn danh theo trình duyệt/thiết bị sau khi người dùng đồng ý đo lường, không đại diện cho số cá nhân duy nhất."}
                  </p>
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-[#E8E8E8] bg-white p-5">
              <h3 className="mb-3 font-display text-sm font-bold text-[#182420]">
                Tương tác tính năng
              </h3>
              {data.featureEngagement.status !== "ready" ? (
                <SectionStatusNotice
                  status={data.featureEngagement.status}
                  emptyMessage="Chưa có dữ liệu tương tác tính năng."
                />
              ) : (
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="rounded-xl border border-[#E8E8E8] bg-[#F7F8F7] p-3">
                    <div className="text-[#54625E]">Dinner Roulette</div>
                    <div className="mt-1 font-display text-xl font-bold text-[#182420] tabular-nums">
                      {formatCount(data.featureEngagement.rouletteSpins)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#E8E8E8] bg-[#F7F8F7] p-3">
                    <div className="text-[#54625E]">Nhắc giờ Dinner Clock</div>
                    <div className="mt-1 font-display text-xl font-bold text-[#182420] tabular-nums">
                      {formatCount(data.featureEngagement.reminderClicks)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#E8E8E8] bg-[#F7F8F7] p-3">
                    <div className="text-[#54625E]">Lọc danh mục / sắp xếp</div>
                    <div className="mt-1 font-display text-xl font-bold text-[#182420] tabular-nums">
                      {formatCount(data.featureEngagement.filterApplied)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#E8E8E8] bg-[#F7F8F7] p-3">
                    <div className="text-[#54625E]">Mở thông tin túi</div>
                    <div className="mt-1 font-display text-xl font-bold text-[#182420] tabular-nums">
                      {formatCount(data.featureEngagement.sectionToggles)}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
