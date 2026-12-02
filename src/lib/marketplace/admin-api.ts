/**
 * ============================================================================
 * CỨU BỮA TỐI — ADMIN PORTAL LITE API CLIENT (PR05.4 CANONICAL)
 * Canonical typed client for Admin Operations, Reconciliations, Store & Bag Management.
 *
 * Implements strict conformity to docs/PR05-4-admin-lite.md:
 * 1. Admin Board & Summary: GET /api/v2/admin/reservations
 * 2. Search exact CBT code: POST /api/v2/admin/reservations/search
 * 3. Detail & Audit History: GET /api/v2/admin/reservations/{id}
 * 4. Official Pickup Reconciliation: POST /api/v2/admin/reservations/{id}/pickup
 * 5. Payment Reconciliation: POST /api/v2/admin/reservations/{id}/payment
 * 6. Store Upsert: POST /api/v2/admin/stores, PUT /api/v2/admin/stores/{id}
 * 7. Bag Lifecycle: POST /api/v2/admin/bags, publish, intake, stock
 * 8. Comprehensive Error Mapping (Vietnamese explanations) & Conflict Handling
 * ============================================================================
 */

import { fetchCsrfToken, clearCachedCsrfToken } from "./interest-api";
import type { RewardPricingData } from "./reservation-api";

// ============================================================================
// DTO & Interface Definitions
// ============================================================================

export interface AdminReservationPickupState {
  state: "pending" | "confirmed";
  revision: number;
  recordedAt: string | null;
}

export interface AdminReservationPaymentState {
  state: "pending" | "reconciled";
  revision: number;
  recordedAt: string | null;
  collectedAmountVnd: number | null;
}

export interface AdminReservationItem {
  id: string;
  bagId: string;
  bagTitle: string;
  storeId: string;
  storeName: string;
  pickupCode: string;
  pickupDate: string;
  pickupStartsAt: string;
  pickupEndsAt: string;
  createdAt: string;
  cancelledAt: string | null;
  quantity: number;
  committedAmountVnd: number;
  reportedAt: string | null;
  status: "confirmed" | "cancelled" | "expired";
  reconciliationState: "pending" | "partial" | "completed";
  pickup: AdminReservationPickupState;
  payment: AdminReservationPaymentState;
}

export interface AdminBoardSummary {
  confirmedReservations: number;
  reservedQuantity: number;
  pendingPickupReports: number;
  officialPickupQuantity: number;
  cancelledReservations: number;
  expiredReservations: number;
  reconciledCollectedVnd: number;
}

export interface AdminBoardResponse {
  items: AdminReservationItem[];
  summary: AdminBoardSummary;
  pagination: {
    limit: number;
    offset: number;
  };
}

export interface AdminBoardFilters {
  pickupDate?: string | undefined;
  storeId?: string | undefined;
  status?: ("confirmed" | "cancelled" | "expired") | undefined;
  reconciliationState?: ("pending" | "partial" | "completed") | undefined;
  pendingReports?: boolean | undefined;
  limit?: number | undefined;
  offset?: number | undefined;
}

export interface AdminReconciliationHistory {
  kind: "pickup" | "payment";
  revision: number;
  actorId: string;
  recordedAt: string;
  reason: string;
  evidence: "report" | "manual";
  state: "pending" | "confirmed" | "reconciled";
  collectedAmountVnd: number | null;
  committedAmountVnd: number;
  previousState: "pending" | "confirmed" | "reconciled";
  previousCollectedAmountVnd: number | null;
}

export interface AdminReservationDetailResponse {
  reservation: AdminReservationItem;
  history: AdminReconciliationHistory[];
  rewardPricing?: (RewardPricingData & {
    settlementState?: "pending_fulfillment" | "released" | "recognized";
    vnvhFundingObligationVnd?: number | null;
  }) | null;
}

export interface AdminRewardNoShowResult {
  state: "no_show";
  releasedAt: string;
  replayed: boolean;
}

export interface AdminReconcileReceipt {
  kind: "pickup" | "payment";
  state: "pending" | "confirmed" | "reconciled";
  revision: number;
  replayed: boolean;
  recordedAt: string;
  committedAmountVnd: number;
  collectedAmountVnd: number | null;
}

export interface AdminStoreCreateInput {
  slug: string;
  name: string;
  category: "bakery" | "rice" | "fresh";
  address: string;
}

export interface AdminStoreEditInput {
  name: string;
  category: "bakery" | "rice" | "fresh";
  address: string;
}

export interface AdminBagCreateInput {
  id: string; // UUID v4
  storeId: string;
  title: string;
  minimumValueVnd: number;
  unitPriceVnd: number;
  stock: number;
  pickupDate: string; // YYYY-MM-DD
}

export interface AdminBagScheduleInput {
  pickupStartsAt: string; // ISO 8601
  pickupEndsAt: string;
}

export interface AdminBagScheduleResult {
  bagId: string;
  publishedAt: string;
  pickupStartsAt: string;
  pickupEndsAt: string;
  state: "open" | "paused" | "closed";
}

export interface AdminStockAdjustmentResult {
  stock: number;
  replayed: boolean;
}

export type PartnerPublicationState = "DRAFT" | "ACTIVE" | "INACTIVE";

export interface AdminPrivateStore {
  id: string;
  slug: string;
  name: string;
  address: string;
  category: string;
  publicationState: PartnerPublicationState;
}

export interface AdminPrivateBag {
  id: string;
  store_id: string;
  title: string;
  min_value: number;
  rescue_price: number;
  stock: number;
  active_date: string;
  publicationState: PartnerPublicationState;
  availability: "not_scheduled" | "opens_later" | "open" | "paused" | "closed" | "sold_out";
  pickupStartsAt: string | null;
  pickupEndsAt: string | null;
  reservationOpensAt: string | null;
  reservationClosesAt: string | null;
  image_url?: string | null;
}

export interface AdminCatalogPagination {
  limit: number;
  offset: number;
  returned: number;
}

export interface AdminStoresListResponse {
  items: AdminPrivateStore[];
  pagination: AdminCatalogPagination;
}

export interface AdminBagsListResponse {
  items: AdminPrivateBag[];
  pagination: AdminCatalogPagination;
}

export interface AdminPartnerPublicationInput {
  expectedState: PartnerPublicationState;
  state: "ACTIVE" | "INACTIVE";
  reason: string;
}

export interface AdminPartnerPublicationResult {
  id: string;
  publicationState: PartnerPublicationState;
}

/**
 * Returns today's business date (YYYY-MM-DD) in Asia/Ho_Chi_Minh timezone.
 */
export function getVietnamTodayDate(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const year = parts.find((p) => p.type === "year")?.value ?? "1970";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

// ============================================================================
// Typed Result Envelopes
// ============================================================================

export type AdminApiResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; code: string; message: string };

// ============================================================================
// Vietnamese Error Mapping
// ============================================================================

export function mapAdminErrorMessage(status: number, code: string, fallback?: string): string {
  switch (code) {
    case "RECONCILIATION_CONFLICT":
      return "Xung đột phiên bản: Dữ liệu đơn đặt chỗ đã được cập nhật bởi quản trị viên khác. Vui lòng tải lại chi tiết đơn.";
    case "RECONCILIATION_UNAVAILABLE":
      return "Đơn đặt chỗ chưa đến khung giờ nhận hoặc đã bị hủy trước đó.";
    case "RECONCILIATION_UNCHANGED":
      return "Trạng thái và số tiền đối soát không có thay đổi so với phiên bản hiện tại.";
    case "PICKUP_REPORT_REQUIRED":
      return "Cửa hàng chưa gửi báo cáo nhận túi. Vui lòng chọn bằng chứng 'Xử lý ngoại lệ thủ công' (manual) kèm lý do giải trình.";
    case "IDEMPOTENCY_CONFLICT":
      return "Khóa trùng lặp (Idempotency Key) đang được sử dụng cho một yêu cầu khác nội dung.";
    case "STORE_SLUG_CONFLICT":
      return "Đường dẫn định danh quán (slug) đã tồn tại trong hệ thống.";
    case "BAG_ALREADY_PUBLISHED":
      return "Túi đồ ăn này đã được công bố mở bán trước đó với lịch nhận khác.";
    case "PARTNER_PUBLICATION_CONFLICT":
      return "Trạng thái công bố của đối tác đã thay đổi trước đó. Hệ thống đang tải lại trạng thái mới nhất.";
    case "STOCK_UNAVAILABLE":
      return "Không thể giảm tồn kho: Số lượng khả dụng hiện tại không đủ.";
    case "INTAKE_UNAVAILABLE":
      return "Không thể chuyển trạng thái nhận: Túi chưa được công bố hoặc đã quá giờ nhận.";
    case "RESERVATION_NOT_FOUND":
      return "Không tìm thấy thông tin đơn giữ chỗ trong hệ thống.";
    case "NOT_FOUND":
      return "Không tìm thấy đối tượng quản trị hoặc chức năng chưa được kích hoạt.";
    case "CSRF_REJECTED":
      return "Mã phiên bảo mật CSRF không hợp lệ hoặc đã hết hạn. Đang làm mới phiên...";
    case "FORBIDDEN":
      return "Bạn không có quyền quản trị vận hành (admin.operations). Vui lòng liên hệ quản trị cấp cao.";
    case "UNAUTHENTICATED":
      return "Phiên đăng nhập quản trị đã hết hạn. Vui lòng đăng nhập lại.";
    case "BAD_REQUEST":
      return "Dữ liệu yêu cầu không hợp lệ hoặc sai định dạng.";
    case "ADMIN_UNAVAILABLE":
      return "Dịch vụ quản trị hệ thống tạm thời gián đoạn. Vui lòng thử lại sau ít phút.";
    default:
      if (status === 401) return "Vui lòng đăng nhập để tiếp tục thao tác quản trị.";
      if (status === 403) return "Quyền truy cập bị từ chối.";
      if (status === 404) return "Dữ liệu không tồn tại.";
      if (status === 502 || status === 503) return "Dịch vụ máy chủ tạm thời không khả dụng.";
      return fallback || `Lỗi hệ thống (${code || status}). Vui lòng thử lại.`;
  }
}

// ============================================================================
// Internal Fetch Helper with CSRF & Idempotency
// ============================================================================

async function fetchAdminApi<T>(
  path: string,
  options: {
    method?: "GET" | "POST" | "PUT";
    params?: Record<string, string | number | boolean | undefined>;
    body?: unknown;
    idempotencyKey?: string;
    needsCsrf?: boolean;
    timeoutMs?: number;
    signal?: AbortSignal;
  } = {},
): Promise<AdminApiResult<T>> {
  const method = options.method ?? "GET";
  let url = path;

  if (options.params) {
    const searchParams = new URLSearchParams();
    for (const [key, val] of Object.entries(options.params)) {
      if (val !== undefined && val !== null) {
        searchParams.set(key, String(val));
      }
    }
    const queryString = searchParams.toString();
    if (queryString) {
      url += (url.includes("?") ? "&" : "?") + queryString;
    }
  }

  const headers: Record<string, string> = {
    Accept: "application/json",
  };

  if (method === "POST" || method === "PUT") {
    headers["Content-Type"] = "application/json";
  }

  if (options.idempotencyKey) {
    headers["Idempotency-Key"] = options.idempotencyKey;
  }

  if (options.needsCsrf || method === "POST" || method === "PUT") {
    try {
      const csrf = await fetchCsrfToken();
      if (csrf) {
        headers["X-CSRF-Token"] = csrf;
      }
    } catch {
      // Continue and let server reject if missing
    }
  }

  const controller = new AbortController();
  const signal =
    options.signal && typeof AbortSignal.any === "function"
      ? AbortSignal.any([options.signal, controller.signal])
      : options.signal ?? controller.signal;
  const onExternalAbort = options.signal ? () => controller.abort() : null;
  if (onExternalAbort && options.signal) {
    if (options.signal.aborted) {
      controller.abort();
    } else {
      options.signal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }
  const timeoutId = setTimeout(() => controller.abort(), options.timeoutMs ?? 10_000);

  try {
    const init: RequestInit = {
      method,
      headers,
      credentials: "same-origin",
      signal,
    };
    if (options.body !== undefined) {
      init.body = JSON.stringify(options.body);
    }
    const res = await fetch(url, init);

    clearTimeout(timeoutId);
    if (onExternalAbort && options.signal) {
      options.signal.removeEventListener("abort", onExternalAbort);
    }

    // CSRF Retry logic
    if (res.status === 403) {
      const cloned = res.clone();
      const errJson = await cloned.json().catch(() => null);
      if (errJson?.error?.code === "CSRF_REJECTED") {
        clearCachedCsrfToken();
        const newCsrf = await fetchCsrfToken();
        if (newCsrf) {
          headers["X-CSRF-Token"] = newCsrf;
          const retryInit: RequestInit = {
            method,
            headers,
            credentials: "same-origin",
          };
          if (options.body !== undefined) {
            retryInit.body = JSON.stringify(options.body);
          }
          const retryRes = await fetch(url, retryInit);
          return parseAdminResponse<T>(retryRes);
        }
      }
    }

    return parseAdminResponse<T>(res);
  } catch (error: unknown) {
    clearTimeout(timeoutId);
    if (onExternalAbort && options.signal) {
      options.signal.removeEventListener("abort", onExternalAbort);
    }
    if (error instanceof Error && error.name === "AbortError") {
      return {
        ok: false,
        status: options.signal?.aborted ? 499 : 408,
        code: options.signal?.aborted ? "REQUEST_ABORTED" : "REQUEST_TIMEOUT",
        message: "Yêu cầu mạng quá thời gian chờ (10s). Vui lòng thử lại.",
      };
    }
    return {
      ok: false,
      status: 0,
      code: "NETWORK_ERROR",
      message: "Không thể kết nối tới máy chủ. Vui lòng kiểm tra kết nối mạng.",
    };
  }
}

async function parseAdminResponse<T>(res: Response): Promise<AdminApiResult<T>> {
  const status = res.status;
  let json: any = null;

  try {
    json = await res.json();
  } catch {
    return {
      ok: false,
      status,
      code: "MALFORMED_JSON",
      message: mapAdminErrorMessage(status, "BAD_REQUEST"),
    };
  }

  if (res.ok) {
    return {
      ok: true,
      status,
      data: json as T,
    };
  }

  const code = json?.error?.code || "UNKNOWN_ERROR";
  const message = mapAdminErrorMessage(status, code, json?.error?.message);

  return {
    ok: false,
    status,
    code,
    message,
  };
}

// ============================================================================
// Exported API Client Methods
// ============================================================================

/**
 * 1. Fetch Admin Reservations Board & Summary Metrics
 * GET /api/v2/admin/reservations
 */
export async function getAdminReservationsBoard(
  filters: AdminBoardFilters = {},
): Promise<AdminApiResult<AdminBoardResponse>> {
  return fetchAdminApi<AdminBoardResponse>("/api/v2/admin/reservations", {
    method: "GET",
    params: {
      pickupDate: filters.pickupDate,
      storeId: filters.storeId,
      status: filters.status,
      reconciliationState: filters.reconciliationState,
      pendingReports: filters.pendingReports,
      limit: filters.limit ?? 20,
      offset: filters.offset ?? 0,
    },
  });
}

/**
 * 2. Search Reservation by exact CBT Pickup Code
 * POST /api/v2/admin/reservations/search
 * Sensitive ticket code is passed strictly in body, never in URL or analytics.
 */
export async function searchAdminReservationByCode(
  pickupCode: string,
): Promise<AdminApiResult<{ reservation: AdminReservationItem | null }>> {
  const cleanCode = pickupCode.trim().toUpperCase();
  return fetchAdminApi<{ reservation: AdminReservationItem | null }>(
    "/api/v2/admin/reservations/search",
    {
      method: "POST",
      body: { pickupCode: cleanCode },
    },
  );
}

/**
 * 3. Fetch Single Reservation Detail & Append-Only Reconciliation History
 * GET /api/v2/admin/reservations/{id}?historyOffset=0
 */
export async function getAdminReservationDetail(
  id: string,
  historyOffset: number = 0,
): Promise<AdminApiResult<AdminReservationDetailResponse>> {
  return fetchAdminApi<AdminReservationDetailResponse>(
    `/api/v2/admin/reservations/${encodeURIComponent(id)}`,
    {
      method: "GET",
      params: { historyOffset },
    },
  );
}

/**
 * 4. Reconcile Official Pickup Status
 * POST /api/v2/admin/reservations/{id}/pickup
 * Strict: Independent from payment reconciliation.
 */
export async function reconcileAdminPickup(
  id: string,
  input: {
    state: "confirmed" | "pending";
    expectedRevision: number;
    evidence: "report" | "manual";
    reason: string;
    fulfilledQuantity?: number;
    idempotencyKey?: string;
  },
): Promise<AdminApiResult<AdminReconcileReceipt>> {
  const key = input.idempotencyKey || crypto.randomUUID();
  return fetchAdminApi<AdminReconcileReceipt>(
    `/api/v2/admin/reservations/${encodeURIComponent(id)}/pickup`,
    {
      method: "POST",
      idempotencyKey: key,
      body: {
        state: input.state,
        expectedRevision: input.expectedRevision,
        evidence: input.evidence,
        reason: input.reason.trim(),
        ...(input.state === "confirmed" && input.fulfilledQuantity !== undefined
          ? { fulfilledQuantity: input.fulfilledQuantity }
          : {}),
      },
    },
  );
}

export async function confirmAdminRewardNoShow(
  id: string,
  input: {
    expectedRevision: number;
    reason: string;
  },
): Promise<AdminApiResult<AdminRewardNoShowResult>> {
  return fetchAdminApi<AdminRewardNoShowResult>(
    `/api/v2/admin/reservations/${encodeURIComponent(id)}/reward-no-show`,
    {
      method: "POST",
      body: {
        expectedRevision: input.expectedRevision,
        reason: input.reason.trim(),
      },
    },
  );
}

/**
 * 5. Reconcile Payment Status
 * POST /api/v2/admin/reservations/{id}/payment
 * Strict: Independent from pickup reconciliation. Integer VND only.
 */
export async function reconcileAdminPayment(
  id: string,
  input: {
    state: "reconciled" | "pending";
    expectedRevision: number;
    evidence: "report" | "manual";
    reason: string;
    collectedAmountVnd: number | null;
    idempotencyKey?: string;
  },
): Promise<AdminApiResult<AdminReconcileReceipt>> {
  const key = input.idempotencyKey || crypto.randomUUID();
  const body =
    input.state === "reconciled"
      ? {
          state: "reconciled" as const,
          expectedRevision: input.expectedRevision,
          evidence: input.evidence,
          reason: input.reason.trim(),
          collectedAmountVnd: Math.round(Number(input.collectedAmountVnd ?? 0)),
        }
      : {
          state: "pending" as const,
          expectedRevision: input.expectedRevision,
          evidence: input.evidence,
          reason: input.reason.trim(),
          collectedAmountVnd: null,
        };

  return fetchAdminApi<AdminReconcileReceipt>(
    `/api/v2/admin/reservations/${encodeURIComponent(id)}/payment`,
    {
      method: "POST",
      idempotencyKey: key,
      body,
    },
  );
}

/**
 * 6. Create Partner Store
 * POST /api/v2/admin/stores
 */
export async function createAdminStore(
  input: AdminStoreCreateInput,
): Promise<AdminApiResult<{ id: string }>> {
  return fetchAdminApi<{ id: string }>("/api/v2/admin/stores", {
    method: "POST",
    body: {
      slug: input.slug.trim().toLowerCase(),
      name: input.name.trim(),
      category: input.category,
      address: input.address.trim(),
    },
  });
}

/**
 * 7. Edit Partner Store Details
 * PUT /api/v2/admin/stores/{id}
 */
export async function editAdminStore(
  id: string,
  input: AdminStoreEditInput,
): Promise<AdminApiResult<{ id: string }>> {
  return fetchAdminApi<{ id: string }>(`/api/v2/admin/stores/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: {
      name: input.name.trim(),
      category: input.category,
      address: input.address.trim(),
    },
  });
}

/**
 * 8. Create Draft Bag
 * POST /api/v2/admin/bags
 */
export async function createAdminBag(
  input: AdminBagCreateInput,
): Promise<AdminApiResult<{ id: string }>> {
  return fetchAdminApi<{ id: string }>("/api/v2/admin/bags", {
    method: "POST",
    body: {
      id: input.id,
      storeId: input.storeId,
      title: input.title.trim(),
      minimumValueVnd: Math.round(input.minimumValueVnd),
      unitPriceVnd: Math.round(input.unitPriceVnd),
      stock: Math.round(input.stock),
      pickupDate: input.pickupDate,
    },
  });
}

/**
 * 9. Publish Bag
 * POST /api/v2/admin/bags/{id}/publish
 */
export async function publishAdminBag(
  id: string,
  schedule: AdminBagScheduleInput,
): Promise<AdminApiResult<AdminBagScheduleResult>> {
  return fetchAdminApi<AdminBagScheduleResult>(
    `/api/v2/admin/bags/${encodeURIComponent(id)}/publish`,
    {
      method: "POST",
      body: schedule,
    },
  );
}

/**
 * 10. Set Bag Intake State (open | paused | closed)
 * POST /api/v2/admin/bags/{id}/intake
 */
export async function setAdminBagIntake(
  id: string,
  state: "open" | "paused" | "closed",
): Promise<AdminApiResult<AdminBagScheduleResult>> {
  return fetchAdminApi<AdminBagScheduleResult>(
    `/api/v2/admin/bags/${encodeURIComponent(id)}/intake`,
    {
      method: "POST",
      body: { state },
    },
  );
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AdminStockAdjustmentInput {
  delta: number;
  reason: string;
  idempotencyKey?: string | undefined;
}

/**
 * 11. Adjust Bag Stock (PR05.5 Canonical)
 * POST /api/v2/admin/bags/{id}/stock
 * Requires an Idempotency-Key UUID header.
 * Preserves the same key and payload during uncertain network retries.
 * Returns envelope containing { stock: number, replayed: boolean }.
 */
export async function adjustAdminBagStock(
  id: string,
  input: AdminStockAdjustmentInput,
): Promise<AdminApiResult<AdminStockAdjustmentResult>> {
  const key =
    input.idempotencyKey && UUID_REGEX.test(input.idempotencyKey)
      ? input.idempotencyKey
      : crypto.randomUUID();

  const payload = {
    delta: input.delta,
    reason: input.reason.trim(),
  };

  const res = await fetchAdminApi<AdminStockAdjustmentResult>(
    `/api/v2/admin/bags/${encodeURIComponent(id)}/stock`,
    {
      method: "POST",
      idempotencyKey: key,
      body: payload,
    },
  );

  // If uncertain network failure (timeout, network drop, or ambiguous upstream 502/504), retry once with the EXACT SAME key and payload
  if (
    !res.ok &&
    (res.status === 408 ||
      res.status === 0 ||
      res.status === 502 ||
      res.status === 504 ||
      res.code === "REQUEST_TIMEOUT" ||
      res.code === "NETWORK_ERROR" ||
      res.code === "ADMIN_UNAVAILABLE" ||
      res.code === "GATEWAY_TIMEOUT")
  ) {
    try {
      return await fetchAdminApi<AdminStockAdjustmentResult>(
        `/api/v2/admin/bags/${encodeURIComponent(id)}/stock`,
        {
          method: "POST",
          idempotencyKey: key,
          body: payload,
        },
      );
    } catch {
      return res;
    }
  }

  return res;
}

/**
 * 12. Fetch Private Admin Partner Stores Catalog (DRAFT / ACTIVE / INACTIVE)
 * GET /api/v2/admin/stores
 */
export async function getAdminStores(options: {
  storeId?: string | undefined;
  limit?: number | undefined;
  offset?: number | undefined;
  signal?: AbortSignal | undefined;
} = {}): Promise<AdminApiResult<AdminStoresListResponse>> {
  return fetchAdminApi<AdminStoresListResponse>("/api/v2/admin/stores", {
    method: "GET",
    params: {
      store_id: options.storeId,
      limit: options.limit ?? 20,
      offset: options.offset ?? 0,
    },
    ...(options.signal ? { signal: options.signal } : {}),
  });
}

/**
 * 13. Fetch Private Admin Bags Catalog (includes unscheduled drafts and inactive partner bags)
 * GET /api/v2/admin/bags
 */
export async function getAdminBags(options: {
  storeId?: string | undefined;
  limit?: number | undefined;
  offset?: number | undefined;
  signal?: AbortSignal | undefined;
} = {}): Promise<AdminApiResult<AdminBagsListResponse>> {
  return fetchAdminApi<AdminBagsListResponse>("/api/v2/admin/bags", {
    method: "GET",
    params: {
      store_id: options.storeId,
      limit: options.limit ?? 20,
      offset: options.offset ?? 0,
    },
    ...(options.signal ? { signal: options.signal } : {}),
  });
}

async function listAllAdminPages<T>(
  fetchPage: (offset: number, signal?: AbortSignal) => Promise<AdminApiResult<{ items: T[] }>>,
  signal?: AbortSignal,
): Promise<AdminApiResult<T[]>> {
  const all: T[] = [];
  for (let offset = 0; offset <= 5000; offset += 50) {
    const res = await fetchPage(offset, signal);
    if (!res.ok) return res;
    all.push(...res.data.items);
    if (res.data.items.length < 50) {
      return { ok: true, status: res.status, data: all };
    }
  }
  return { ok: true, status: 200, data: all };
}

export async function listAllAdminStores(
  signal?: AbortSignal,
): Promise<AdminApiResult<AdminPrivateStore[]>> {
  return listAllAdminPages(
    (offset, s) => getAdminStores({ limit: 50, offset, signal: s }),
    signal,
  );
}

export async function listAllAdminBags(
  signal?: AbortSignal,
): Promise<AdminApiResult<AdminPrivateBag[]>> {
  return listAllAdminPages(
    (offset, s) => getAdminBags({ limit: 50, offset, signal: s }),
    signal,
  );
}

const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;

/**
 * 14. Transition Partner Publication State (DRAFT -> ACTIVE <-> INACTIVE)
 * PUT /api/v2/admin/stores/:id/publication
 */
export async function setAdminStorePublication(
  storeId: string,
  input: AdminPartnerPublicationInput,
): Promise<AdminApiResult<AdminPartnerPublicationResult>> {
  const cleanReason = input.reason.trim();
  if (!cleanReason || cleanReason.length > 240 || CONTROL_CHAR_REGEX.test(cleanReason)) {
    return {
      ok: false,
      status: 400,
      code: "BAD_REQUEST",
      message: "Lý do thay đổi trạng thái phải từ 1 đến 240 ký tự và không chứa ký tự điều khiển.",
    };
  }
  return fetchAdminApi<AdminPartnerPublicationResult>(
    `/api/v2/admin/stores/${encodeURIComponent(storeId)}/publication`,
    {
      method: "PUT",
      body: {
        expectedState: input.expectedState,
        state: input.state,
        reason: cleanReason,
      },
    },
  );
}
