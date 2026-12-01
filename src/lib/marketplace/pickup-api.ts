/**
 * ============================================================================
 * CỨU BỮA TỐI — PICKUP VERIFICATION & ADMIN STORE PIN API CLIENT (PR05.3)
 * Canonical typed client for Store Smartphone Verification and Admin PIN lifecycle.
 *
 * Requirements & Boundaries:
 * 1. Mobile-first verification at /pickup/verify#<token>.
 * 2. POST /api/v2/pickup/verify ({ qrToken, pin } + CSRF).
 * 3. POST /api/v2/pickup/reports ({ reportProof } + Idempotency-Key + CSRF).
 * 4. POST /api/v2/admin/stores/:storeId/pickup-pin/rotate ({ expiresAt } + CSRF).
 * 5. POST /api/v2/admin/stores/:storeId/pickup-pin/revoke (empty body + CSRF).
 * 6. Strictly in-memory token/PIN/proof handling (never in localStorage/logs).
 * 7. Vietnamese error messages and full contract conformity.
 * ============================================================================
 */

import { fetchCsrfToken, clearCachedCsrfToken } from "./interest-api";

export interface PickupVerificationRequest {
  qrToken: string;
  pin: string;
}

export interface PickupVerificationEarlyResponse {
  status: "verified_early";
  quantity: number;
  pickupStartsAt: string;
  pickupEndsAt: string;
  reportingDeadline: string;
  verifiedAt: string;
  reportedAt: null;
  reconciliationStatus: null;
  reportProof: null;
  reportProofExpiresAt: null;
}

export interface PickupVerificationReportableResponse {
  status: "eligible" | "supplemental";
  quantity: number;
  pickupStartsAt: string;
  pickupEndsAt: string;
  reportingDeadline: string;
  verifiedAt: string;
  reportedAt: null;
  reconciliationStatus: null;
  reportProof: string;
  reportProofExpiresAt: string;
}

export interface PickupVerificationAlreadyReportedResponse {
  status: "already_reported";
  reportedAt: string;
  reconciliationStatus: "pending";
  reportProof: null;
  reportProofExpiresAt: null;
}

export interface PickupVerificationExpiredResponse {
  status: "reporting_expired";
  verifiedAt: string;
  reportingDeadline: string;
  reportProof: null;
  reportProofExpiresAt: null;
}

export type PickupVerificationResponse =
  | PickupVerificationEarlyResponse
  | PickupVerificationReportableResponse
  | PickupVerificationAlreadyReportedResponse
  | PickupVerificationExpiredResponse;

export type PickupVerificationResult =
  | {
      ok: true;
      data: PickupVerificationResponse;
    }
  | {
      ok: false;
      status: number;
      code: string;
      message: string;
      retryAfter?: number | undefined;
    };

export interface PickupReportRequest {
  reportProof: string;
  fulfilledQuantity?: number | undefined;
  idempotencyKey?: string | undefined;
}

export interface PickupReportResponse {
  status: "reported" | "already_reported";
  reportedAt: string;
  reconciliationStatus: "pending";
}

export type PickupReportResult =
  | {
      ok: true;
      status: number; // 201 (new report) or 200 (already reported / idempotent replay)
      data: PickupReportResponse;
    }
  | {
      ok: false;
      status: number;
      code: string;
      message: string;
      retryAfter?: number | undefined;
    };

export interface StorePinRotateResponse {
  pin: string;
  version: string;
  expiresAt: string;
}

export type StorePinRotateResult =
  | {
      ok: true;
      data: StorePinRotateResponse;
    }
  | {
      ok: false;
      status: number;
      code: string;
      message: string;
    };

export type StorePinRevokeResult =
  | {
      ok: true;
    }
  | {
      ok: false;
      status: number;
      code: string;
      message: string;
    };

/**
 * Validates 6-digit numeric Store PIN.
 */
export function isValidStorePin(pin: string): boolean {
  if (!pin) return false;
  return /^\d{6}$/.test(pin.trim());
}

/**
 * Generates RFC 4122 v4 UUID for pickup report idempotency key.
 */
export function generateReportIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  // Fallback UUID v4 generator
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Maps backend error codes to Vietnamese human-readable guidance.
 */
function mapPickupErrorCode(code: string, status: number, retryAfter?: number): string {
  switch (code) {
    case "PICKUP_VERIFICATION_FAILED":
      return "Mã QR hoặc mã PIN không hợp lệ, hoặc vé đã bị hủy / đã hết hạn nhận món.";
    case "RATE_LIMITED":
      return `Đã vượt quá số lần thử mã PIN. Vui lòng chờ ${retryAfter ?? 300} giây trước khi thử lại.`;
    case "CSRF_REJECTED":
      return "Phiên làm việc đã hết hạn hoặc không khớp bảo mật. Vui lòng thử lại.";
    case "BAD_REQUEST":
      return "Dữ liệu yêu cầu không đúng định dạng.";
    case "PICKUP_UNAVAILABLE":
    case "SERVICE_UNAVAILABLE":
      return "Hệ thống xác minh tạm thời không khả dụng. Vui lòng thử lại sau.";
    case "FORBIDDEN":
      return "Bạn không có quyền thực hiện thao tác này.";
    case "NOT_FOUND":
      return "Không tìm thấy dữ liệu yêu cầu.";
    case "PICKUP_PIN_RETRY":
      return "Mã PIN ngẫu nhiên bị trùng, vui lòng bấm thử lại để hệ thống tạo mã mới.";
    case "IDEMPOTENCY_CONFLICT":
      return "Báo cáo trước đó đã ghi nhận số lượng giao khác. Vui lòng kiểm tra lại.";
    default:
      if (status === 403) {
        return "Xác minh thất bại. Mã QR hoặc mã PIN không hợp lệ.";
      }
      if (status === 429) {
        return `Thao tác quá nhanh. Vui lòng chờ ${retryAfter ?? 300} giây.`;
      }
      return "Có lỗi xảy ra trong quá trình xử lý. Vui lòng thử lại.";
  }
}

function isNonEmptyTimestamp(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    Number.isFinite(Date.parse(value))
  );
}

function isPositiveIntegerQuantity(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 10;
}

const FULL_WINDOW_ALLOWED_KEYS = new Set([
  "status",
  "quantity",
  "pickupStartsAt",
  "pickupEndsAt",
  "reportingDeadline",
  "verifiedAt",
  "reportedAt",
  "reconciliationStatus",
  "reportProof",
  "reportProofExpiresAt",
]);

function hasOnlyAllowedKeys(data: Record<string, unknown>, allowed: ReadonlySet<string>): boolean {
  return Object.keys(data).every((key) => allowed.has(key));
}

export function parsePickupVerificationResponse(raw: unknown): PickupVerificationResponse | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const data = raw as Record<string, unknown>;

  if (data["status"] === "verified_early") {
    if (
      !hasOnlyAllowedKeys(data, FULL_WINDOW_ALLOWED_KEYS) ||
      !isPositiveIntegerQuantity(data["quantity"]) ||
      !isNonEmptyTimestamp(data["pickupStartsAt"]) ||
      !isNonEmptyTimestamp(data["pickupEndsAt"]) ||
      !isNonEmptyTimestamp(data["reportingDeadline"]) ||
      !isNonEmptyTimestamp(data["verifiedAt"]) ||
      data["reportedAt"] !== null ||
      data["reconciliationStatus"] !== null ||
      data["reportProof"] !== null ||
      data["reportProofExpiresAt"] !== null
    ) {
      return null;
    }
    return {
      status: "verified_early",
      quantity: data["quantity"],
      pickupStartsAt: data["pickupStartsAt"],
      pickupEndsAt: data["pickupEndsAt"],
      reportingDeadline: data["reportingDeadline"],
      verifiedAt: data["verifiedAt"],
      reportedAt: null,
      reconciliationStatus: null,
      reportProof: null,
      reportProofExpiresAt: null,
    };
  }

  if (data["status"] === "eligible" || data["status"] === "supplemental") {
    if (
      !hasOnlyAllowedKeys(data, FULL_WINDOW_ALLOWED_KEYS) ||
      !isPositiveIntegerQuantity(data["quantity"]) ||
      !isNonEmptyTimestamp(data["pickupStartsAt"]) ||
      !isNonEmptyTimestamp(data["pickupEndsAt"]) ||
      !isNonEmptyTimestamp(data["reportingDeadline"]) ||
      !isNonEmptyTimestamp(data["verifiedAt"]) ||
      data["reportedAt"] !== null ||
      data["reconciliationStatus"] !== null ||
      typeof data["reportProof"] !== "string" ||
      data["reportProof"].trim().length === 0 ||
      !isNonEmptyTimestamp(data["reportProofExpiresAt"])
    ) {
      return null;
    }
    return {
      status: data["status"],
      quantity: data["quantity"],
      pickupStartsAt: data["pickupStartsAt"],
      pickupEndsAt: data["pickupEndsAt"],
      reportingDeadline: data["reportingDeadline"],
      verifiedAt: data["verifiedAt"],
      reportedAt: null,
      reconciliationStatus: null,
      reportProof: data["reportProof"],
      reportProofExpiresAt: data["reportProofExpiresAt"],
    };
  }

  if (data["status"] === "already_reported") {
    const allowedKeys = new Set([
      "status",
      "reportedAt",
      "reconciliationStatus",
      "reportProof",
      "reportProofExpiresAt",
    ]);
    const hasUnexpectedKeys = Object.keys(data).some((key) => !allowedKeys.has(key));
    if (
      hasUnexpectedKeys ||
      !isNonEmptyTimestamp(data["reportedAt"]) ||
      data["reconciliationStatus"] !== "pending" ||
      data["reportProof"] !== null ||
      data["reportProofExpiresAt"] !== null
    ) {
      return null;
    }
    return {
      status: "already_reported",
      reportedAt: data["reportedAt"],
      reconciliationStatus: "pending",
      reportProof: null,
      reportProofExpiresAt: null,
    };
  }

  if (data["status"] === "reporting_expired") {
    const allowedKeys = new Set([
      "status",
      "verifiedAt",
      "reportingDeadline",
      "reportProof",
      "reportProofExpiresAt",
    ]);
    const hasUnexpectedKeys = Object.keys(data).some((key) => !allowedKeys.has(key));
    if (
      hasUnexpectedKeys ||
      !isNonEmptyTimestamp(data["verifiedAt"]) ||
      !isNonEmptyTimestamp(data["reportingDeadline"]) ||
      data["reportProof"] !== null ||
      data["reportProofExpiresAt"] !== null
    ) {
      return null;
    }
    return {
      status: "reporting_expired",
      verifiedAt: data["verifiedAt"],
      reportingDeadline: data["reportingDeadline"],
      reportProof: null,
      reportProofExpiresAt: null,
    };
  }

  return null;
}

/**
 * POST /api/v2/pickup/verify
 * Verifies ticket QR token and 6-digit Store PIN.
 * Returns authorized ticket details and ephemeral reportProof in memory.
 */
export async function verifyPickupTicket(
  params: PickupVerificationRequest,
): Promise<PickupVerificationResult> {
  const pin = params.pin?.trim() ?? "";
  if (!isValidStorePin(pin)) {
    return {
      ok: false,
      status: 400,
      code: "BAD_REQUEST",
      message: "Mã PIN của quán phải bao gồm đúng 6 chữ số.",
    };
  }

  const qrToken = params.qrToken?.trim() ?? "";
  if (!qrToken || qrToken.length > 180) {
    return {
      ok: false,
      status: 400,
      code: "BAD_REQUEST",
      message: "Mã QR không hợp lệ hoặc thiếu dữ liệu xác thực.",
    };
  }

  const performCall = async (csrfToken: string): Promise<Response> => {
    return fetch("/api/v2/pickup/verify", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-CSRF-Token": csrfToken,
      },
      body: JSON.stringify({ qrToken, pin }),
    });
  };

  try {
    let csrf = await fetchCsrfToken();
    let res = await performCall(csrf);

    // Single retry on CSRF expiration
    if (res.status === 403) {
      clearCachedCsrfToken();
      let isCsrfError = false;
      try {
        const cloned = res.clone();
        const errJson = await cloned.json();
        if (errJson?.error?.code === "CSRF_REJECTED") {
          isCsrfError = true;
        }
      } catch {
        // Ignored
      }

      if (isCsrfError) {
        csrf = await fetchCsrfToken(true);
        res = await performCall(csrf);
      }
    }

    if (res.ok) {
      const rawJson: unknown = await res.json();
      const parsed = parsePickupVerificationResponse(rawJson);
      if (parsed) {
        return {
          ok: true,
          data: parsed,
        };
      }
      return {
        ok: false,
        status: res.status,
        code: "INVALID_RESPONSE",
        message: "Phản hồi xác minh không đúng cấu trúc hợp đồng.",
      };
    }

    let errorCode = "UNKNOWN_ERROR";
    let retryAfter: number | undefined;

    const retryHeader = res.headers.get("retry-after");
    if (retryHeader) {
      const parsed = parseInt(retryHeader, 10);
      if (!isNaN(parsed) && parsed > 0) {
        retryAfter = parsed;
      }
    }

    try {
      const errBody = await res.json();
      if (errBody?.error?.code) {
        errorCode = errBody.error.code;
      }
    } catch {
      // Ignored
    }

    return {
      ok: false,
      status: res.status,
      code: errorCode,
      message: mapPickupErrorCode(errorCode, res.status, retryAfter),
      retryAfter,
    };
  } catch (networkErr: unknown) {
    return {
      ok: false,
      status: 0,
      code: "NETWORK_ERROR",
      message:
        networkErr instanceof Error && networkErr.message
          ? `Lỗi kết nối: ${networkErr.message}`
          : "Không thể kết nối đến máy chủ. Vui lòng kiểm tra lại mạng.",
    };
  }
}

/**
 * POST /api/v2/pickup/reports
 * Submits store pickup report after bag handover and on-premise payment.
 * Requires reportProof in memory and a unique Idempotency-Key.
 */
export async function submitPickupReport(
  params: PickupReportRequest,
): Promise<PickupReportResult> {
  const proof = params.reportProof?.trim() ?? "";
  if (!proof) {
    return {
      ok: false,
      status: 400,
      code: "BAD_REQUEST",
      message: "Thiếu quyền báo cáo (reportProof). Vui lòng quét lại vé.",
    };
  }

  const fulfilledQty = params.fulfilledQuantity;
  if (
    fulfilledQty !== undefined &&
    (!Number.isInteger(fulfilledQty) || fulfilledQty < 1 || fulfilledQty > 3)
  ) {
    return {
      ok: false,
      status: 400,
      code: "BAD_REQUEST",
      message: "Số lượng giao thực tế phải từ 1 đến 3 túi.",
    };
  }

  const idempotencyKey = params.idempotencyKey?.trim() || generateReportIdempotencyKey();

  const performCall = async (csrfToken: string): Promise<Response> => {
    return fetch("/api/v2/pickup/reports", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-CSRF-Token": csrfToken,
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify({
        reportProof: proof,
        ...(fulfilledQty === undefined ? {} : { fulfilledQuantity: fulfilledQty }),
      }),
    });
  };

  try {
    let csrf = await fetchCsrfToken();
    let res = await performCall(csrf);

    // Single retry on CSRF expiration while maintaining same Idempotency-Key
    if (res.status === 403) {
      clearCachedCsrfToken();
      let isCsrfError = false;
      try {
        const cloned = res.clone();
        const errJson = await cloned.json();
        if (errJson?.error?.code === "CSRF_REJECTED") {
          isCsrfError = true;
        }
      } catch {
        // Ignored
      }

      if (isCsrfError) {
        csrf = await fetchCsrfToken(true);
        res = await performCall(csrf);
      }
    }

    if (res.status === 201 || res.status === 200) {
      const data = (await res.json()) as PickupReportResponse;
      if (data && (data.status === "reported" || data.status === "already_reported")) {
        return {
          ok: true,
          status: res.status,
          data,
        };
      }
      return {
        ok: false,
        status: res.status,
        code: "INVALID_RESPONSE",
        message: "Phản hồi báo cáo không đúng định dạng.",
      };
    }

    let errorCode = "UNKNOWN_ERROR";
    let retryAfter: number | undefined;

    const retryHeader = res.headers.get("retry-after");
    if (retryHeader) {
      const parsed = parseInt(retryHeader, 10);
      if (!isNaN(parsed) && parsed > 0) {
        retryAfter = parsed;
      }
    }

    try {
      const errBody = await res.json();
      if (errBody?.error?.code) {
        errorCode = errBody.error.code;
      }
    } catch {
      // Ignored
    }

    return {
      ok: false,
      status: res.status,
      code: errorCode,
      message: mapPickupErrorCode(errorCode, res.status, retryAfter),
      retryAfter,
    };
  } catch (networkErr: unknown) {
    return {
      ok: false,
      status: 0,
      code: "NETWORK_ERROR",
      message:
        networkErr instanceof Error && networkErr.message
          ? `Lỗi kết nối: ${networkErr.message}`
          : "Không thể kết nối đến máy chủ. Vui lòng kiểm tra lại mạng.",
    };
  }
}

/**
 * POST /api/v2/admin/stores/:storeId/pickup-pin/rotate
 * Issues or rotates Store PIN with expiration up to 30 days.
 */
export async function rotateStorePin(
  storeId: string,
  expiresAt: string,
): Promise<StorePinRotateResult> {
  const trimmedId = storeId?.trim();
  if (!trimmedId) {
    return {
      ok: false,
      status: 400,
      code: "BAD_REQUEST",
      message: "Thiếu ID cửa hàng (storeId).",
    };
  }

  const expDate = new Date(expiresAt);
  if (isNaN(expDate.getTime()) || expDate.getTime() <= Date.now()) {
    return {
      ok: false,
      status: 400,
      code: "BAD_REQUEST",
      message: "Thời hạn hiệu lực của PIN phải nằm trong tương lai.",
    };
  }

  // Enforce max 30-day validity
  const maxDays = 30 * 24 * 60 * 60 * 1000;
  if (expDate.getTime() - Date.now() > maxDays + 60_000) {
    return {
      ok: false,
      status: 400,
      code: "BAD_REQUEST",
      message: "Thời hạn hiệu lực của mã PIN tối đa là 30 ngày.",
    };
  }

  const performCall = async (csrfToken: string): Promise<Response> => {
    return fetch(`/api/v2/admin/stores/${encodeURIComponent(trimmedId)}/pickup-pin/rotate`, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-CSRF-Token": csrfToken,
      },
      body: JSON.stringify({ expiresAt: expDate.toISOString() }),
    });
  };

  try {
    let csrf = await fetchCsrfToken();
    let res = await performCall(csrf);

    if (res.status === 403) {
      clearCachedCsrfToken();
      let isCsrfError = false;
      try {
        const cloned = res.clone();
        const errJson = await cloned.json();
        if (errJson?.error?.code === "CSRF_REJECTED") {
          isCsrfError = true;
        }
      } catch {
        // Ignored
      }
      if (isCsrfError) {
        csrf = await fetchCsrfToken(true);
        res = await performCall(csrf);
      }
    }

    if (res.ok) {
      const data = (await res.json()) as StorePinRotateResponse;
      if (data?.pin && data?.version && data?.expiresAt) {
        return {
          ok: true,
          data,
        };
      }
      return {
        ok: false,
        status: res.status,
        code: "INVALID_RESPONSE",
        message: "Phản hồi phát hành PIN không đúng định dạng.",
      };
    }

    let errorCode = "UNKNOWN_ERROR";
    try {
      const errBody = await res.json();
      if (errBody?.error?.code) {
        errorCode = errBody.error.code;
      }
    } catch {
      // Ignored
    }

    return {
      ok: false,
      status: res.status,
      code: errorCode,
      message: mapPickupErrorCode(errorCode, res.status),
    };
  } catch (networkErr: unknown) {
    return {
      ok: false,
      status: 0,
      code: "NETWORK_ERROR",
      message:
        networkErr instanceof Error && networkErr.message
          ? `Lỗi kết nối: ${networkErr.message}`
          : "Không thể kết nối đến máy chủ. Vui lòng kiểm tra lại mạng.",
    };
  }
}

/**
 * POST /api/v2/admin/stores/:storeId/pickup-pin/revoke
 * Revokes current Store PIN immediately.
 */
export async function revokeStorePin(storeId: string): Promise<StorePinRevokeResult> {
  const trimmedId = storeId?.trim();
  if (!trimmedId) {
    return {
      ok: false,
      status: 400,
      code: "BAD_REQUEST",
      message: "Thiếu ID cửa hàng (storeId).",
    };
  }

  const performCall = async (csrfToken: string): Promise<Response> => {
    return fetch(`/api/v2/admin/stores/${encodeURIComponent(trimmedId)}/pickup-pin/revoke`, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        Accept: "application/json",
        "X-CSRF-Token": csrfToken,
      },
    });
  };

  try {
    let csrf = await fetchCsrfToken();
    let res = await performCall(csrf);

    if (res.status === 403) {
      clearCachedCsrfToken();
      let isCsrfError = false;
      try {
        const cloned = res.clone();
        const errJson = await cloned.json();
        if (errJson?.error?.code === "CSRF_REJECTED") {
          isCsrfError = true;
        }
      } catch {
        // Ignored
      }
      if (isCsrfError) {
        csrf = await fetchCsrfToken(true);
        res = await performCall(csrf);
      }
    }

    if (res.ok) {
      return { ok: true };
    }

    let errorCode = "UNKNOWN_ERROR";
    try {
      const errBody = await res.json();
      if (errBody?.error?.code) {
        errorCode = errBody.error.code;
      }
    } catch {
      // Ignored
    }

    return {
      ok: false,
      status: res.status,
      code: errorCode,
      message: mapPickupErrorCode(errorCode, res.status),
    };
  } catch (networkErr: unknown) {
    return {
      ok: false,
      status: 0,
      code: "NETWORK_ERROR",
      message:
        networkErr instanceof Error && networkErr.message
          ? `Lỗi kết nối: ${networkErr.message}`
          : "Không thể kết nối đến máy chủ. Vui lòng kiểm tra lại mạng.",
    };
  }
}
