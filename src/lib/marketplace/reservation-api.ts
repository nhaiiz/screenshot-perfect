/**
 * ============================================================================
 * CỨU BỮA TỐI — RESERVATION & AUTH API CLIENT (PR05.1 & PR05.2 ADAPTER)
 * Canonical Typed API adapter for Customer Email OTP, Profile management,
 * and Real Bag Reservations with Idempotency and CSRF protection.
 *
 * Requirements:
 * 1. Request body: { bagId, quantity } (camelCase, never bag_id).
 * 2. Idempotency-Key: UUID v4 header per reservation intent, preserved on retry.
 * 3. CSRF: X-CSRF-Token on all POST/PUT mutations (OTP start/verify, profile, reserve, cancel).
 * 4. Response envelope: { ok, reservation, replayed } with canonical snake_case DTO fields.
 * 5. Structured business error codes (PROFILE_REQUIRED, INTAKE_UNAVAILABLE, STOCK_UNAVAILABLE,
 *    DAILY_QUOTA_EXCEEDED, IDEMPOTENCY_CONFLICT, CANCEL_WINDOW_CLOSED, etc.).
 * 6. Customer reservation retrieval (GET /api/v2/me/reservations) and cancellation
 *    (POST /api/v2/me/reservations/:id/cancel) respecting D1 deadline.
 * 7. Zero PII storage in localStorage.
 * ============================================================================
 */

import { fetchCsrfToken as getSharedCsrfToken, clearCachedCsrfToken } from "./interest-api";

export interface CustomerAuthUser {
  id: string;
  email: string;
}

export interface CustomerOtpVerifyResponse {
  authenticated: boolean;
  user: CustomerAuthUser;
  capabilities: string[];
  expiresAt: string;
  csrfToken: string;
}

export interface CustomerProfileData {
  full_name: string;
  contact_phone: string;
}

export interface AuthSessionData {
  authenticated: boolean;
  user: { id: string } | null;
  capabilities: string[];
  expiresAt: string | null;
  csrfToken: string;
}

export interface RewardPricingData {
  grossVnd: number;
  discountVnd: number;
  customerPayableVnd: 0;
  fundingSource: "VNVH";
  partnerSettlementVnd: number | null;
}

/** Canonical snake_case DTO returned by Codex PR05.2 backend */
export interface ConfirmedReservationData {
  id: string;
  bag_id: string;
  bag_title: string;
  store_id: string;
  store_name: string;
  store_address: string; // from pickup_address snapshot
  customer_display_name: string;
  quantity: number;
  unit_price: number; // in VND
  total_price: number; // in VND
  reward_pricing?: RewardPricingData;
  pickup_starts_at: string; // ISO 8601 UTC
  pickup_ends_at: string; // ISO 8601 UTC
  active_date: string; // YYYY-MM-DD
  status: "confirmed" | "cancelled" | "expired";
  created_at: string; // ISO 8601 UTC
  cancelled_at: string | null;
  pickup_code: string | null; // e.g. "CBT-123456789ABC" when confirmed, null when cancelled
  qr_url: string | null; // e.g. "https://app.example.test/pickup/verify#v1.synthetic.invalid"
  qr_expires_at: string | null;
}

export type ReservationErrorCode =
  | "PROFILE_REQUIRED"
  | "RESERVATION_NOT_FOUND"
  | "INTAKE_UNAVAILABLE"
  | "STOCK_UNAVAILABLE"
  | "BAG_UNAVAILABLE"
  | "DAILY_QUOTA_EXCEEDED"
  | "IDEMPOTENCY_CONFLICT"
  | "CANCEL_WINDOW_CLOSED"
  | "UNAUTHENTICATED"
  | "CSRF_REJECTED"
  | "FORBIDDEN"
  | "BAD_REQUEST"
  | "RATE_LIMITED"
  | "RESERVATION_UNAVAILABLE"
  | "PR05_2_BACKEND_PENDING"
  | "NOT_FOUND"
  | "NETWORK_ERROR"
  | "UNKNOWN_ERROR";

export type ReservationSubmissionResult =
  | {
      ok: true;
      replayed: boolean;
      reservation: ConfirmedReservationData;
    }
  | {
      ok: false;
      status: number;
      code: ReservationErrorCode | string;
      message: string;
      isBackendPending?: boolean;
      cancelledReservation?: ConfirmedReservationData | undefined;
    };

export interface SubmitReservationParams {
  bagId: string;
  quantity: number;
  idempotencyKey?: string;
  csrfToken?: string;
}

export interface CatalogBagAvailability {
  id: string;
  store_id: string;
  title: string;
  stock: number;
  availability?: "not_scheduled" | "opens_later" | "open" | "paused" | "closed" | "sold_out";
  reservationOpensAt?: string | null;
  reservationClosesAt?: string | null;
  pickupStartsAt?: string | null;
  pickupEndsAt?: string | null;
}

/** Simple standard email validation pattern */
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** UUID v4 regex validation */
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(id: string): boolean {
  if (!id) return false;
  return UUID_REGEX.test(id.trim());
}

/**
 * Normalizes email address by trimming whitespace and converting to lowercase.
 * Enforces maximum 254 characters length as per RFC 5321.
 */
export function normalizeEmail(email: string): string {
  if (!email) return "";
  return email.trim().toLowerCase().slice(0, 254);
}

/**
 * Validates email format according to length and structure rules.
 */
export function isValidEmail(email: string): boolean {
  const normalized = normalizeEmail(email);
  if (!normalized || normalized.length > 254) return false;
  return EMAIL_REGEX.test(normalized);
}

/**
 * Normalizes Vietnamese phone numbers into authoritative E.164 format.
 * Examples:
 * - "0901234567" -> "+84901234567"
 * - "+84901234567" -> "+84901234567"
 * - "84901234567" -> "+84901234567"
 */
export function normalizePhoneNumber(phone: string): string {
  if (!phone) return "";
  const cleaned = phone.replace(/[\s\-\(\)\.]/g, "").trim();
  if (!cleaned) return "";
  if (cleaned.startsWith("+")) return cleaned;
  if (cleaned.startsWith("0")) return "+84" + cleaned.slice(1);
  if (cleaned.startsWith("84")) return "+" + cleaned;
  return "+" + cleaned;
}

/**
 * Validates E.164 phone format according to backend schema: /^\+[1-9][0-9]{7,14}$/
 */
export function isValidPhoneNumber(phone: string): boolean {
  const normalized = normalizePhoneNumber(phone);
  return /^\+[1-9][0-9]{7,14}$/.test(normalized);
}

/**
 * Validates 6-digit OTP code format: /^[0-9]{6}$/
 */
export function isValidOtpCode(code: string): boolean {
  if (!code) return false;
  return /^[0-9]{6}$/.test(code.trim());
}

let activeCustomerCsrfToken: string | null = null;

export function setActiveCsrfToken(token: string | null): void {
  activeCustomerCsrfToken = token;
}

export function getActiveCsrfToken(): string | null {
  return activeCustomerCsrfToken;
}

/**
 * Resolves or fetches a valid CSRF token from the session endpoint.
 */
export async function obtainCsrfToken(forceRefresh = false): Promise<string> {
  if (!forceRefresh && activeCustomerCsrfToken) {
    return activeCustomerCsrfToken;
  }
  try {
    const token = await getSharedCsrfToken(forceRefresh);
    activeCustomerCsrfToken = token;
    return token;
  } catch (err) {
    activeCustomerCsrfToken = null;
    throw err;
  }
}

/**
 * Maps canonical backend ErrorCode to user-friendly Vietnamese explanation.
 */
export function mapReservationErrorMessage(code: string, fallback = "Đặt giữ túi không thành công."): string {
  switch (code) {
    case "PROFILE_REQUIRED":
      return "Bạn cần cập nhật tên xưng hô và số điện thoại liên hệ trước khi đặt giữ túi.";
    case "INTAKE_UNAVAILABLE":
      return "Quán đã tạm ngưng hoặc chưa mở khung giờ nhận đặt túi hôm nay.";
    case "STOCK_UNAVAILABLE":
      return "Số lượng phần ăn cứu bữa tại quán không đủ hoặc đã hết.";
    case "BAG_UNAVAILABLE":
      return "Túi cứu bữa này hiện không khả dụng.";
    case "DAILY_QUOTA_EXCEEDED":
      return "Bạn đã đạt giới hạn tối đa 3 túi cứu bữa cho ngày nhận này theo quy định phân bổ công bằng.";
    case "IDEMPOTENCY_CONFLICT":
      return "Yêu cầu đặt trùng khóa nhưng khác số lượng hoặc phần ăn. Vui lòng thử lại.";
    case "CANCEL_WINDOW_CLOSED":
      return "Đã quá thời hạn cho phép hủy túi (phải hủy trước giờ bắt đầu nhận túi theo quy định D1).";
    case "RESERVATION_NOT_FOUND":
      return "Không tìm thấy thông tin phiếu giữ túi.";
    case "UNAUTHENTICATED":
      return "Phiên làm việc đã hết hạn. Vui lòng xác thực lại bằng Email OTP.";
    case "CSRF_REJECTED":
    case "FORBIDDEN":
      return "Mã bảo mật không khớp hoặc phiên làm việc đã thay đổi. Vui lòng tải lại trang.";
    case "RESERVATION_UNAVAILABLE":
      return "Hệ thống máy chủ tạm thời gián đoạn. Bạn có thể bấm Thử lại an toàn với cùng yêu cầu này.";
    case "PR05_2_BACKEND_PENDING":
    case "NOT_FOUND":
      return "Hệ thống giữ túi đang kết nối máy chủ (PR05.2 Backend pending). Vui lòng thử lại sau ít phút.";
    case "BAD_REQUEST":
      return "Thông tin gửi lên không đúng định dạng quy định.";
    case "RATE_LIMITED":
      return "Bạn thao tác quá nhanh. Vui lòng đợi trong giây lát trước khi thử lại.";
    default:
      return fallback;
  }
}

/**
 * Initiates Customer Email OTP authentication (PR05.1).
 * Calls POST /api/v2/auth/otp/start with { email } and X-CSRF-Token header.
 * Expects HTTP 202 Accepted {"ok": true}.
 */
export async function startCustomerOtp(
  rawEmail: string,
  csrfToken?: string
): Promise<{ ok: boolean; status: number; message: string }> {
  const email = normalizeEmail(rawEmail);
  if (!isValidEmail(email)) {
    return {
      ok: false,
      status: 400,
      message: "Vui lòng nhập địa chỉ email hợp lệ.",
    };
  }

  let token = csrfToken || activeCustomerCsrfToken;
  if (!token) {
    try {
      token = await obtainCsrfToken();
    } catch {
      // Continue and let server reject if CSRF is required
    }
  }

  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (token) headers["X-CSRF-Token"] = token;

    const response = await fetch("/api/v2/auth/otp/start", {
      method: "POST",
      headers,
      credentials: "same-origin",
      body: JSON.stringify({ email }),
    });

    if (response.status === 202) {
      return {
        ok: true,
        status: 202,
        message: "Mã OTP đã được gửi đến email của bạn. Vui lòng kiểm tra hộp thư.",
      };
    }

    if (response.status === 404) {
      return {
        ok: false,
        status: 404,
        message: "Tính năng đăng nhập OTP cho khách hàng chưa được bật trên máy chủ.",
      };
    }

    if (response.status === 429) {
      return {
        ok: false,
        status: 429,
        message: "Bạn đã gửi yêu cầu quá nhanh. Vui lòng đợi 60 giây trước khi thử lại.",
      };
    }

    if (response.status === 403) {
      clearCachedCsrfToken();
      setActiveCsrfToken(null);
      return {
        ok: false,
        status: 403,
        message: "Mã bảo mật CSRF hết hạn. Vui lòng thử lại.",
      };
    }

    let errorMessage = "Không thể gửi mã xác thực. Vui lòng thử lại sau.";
    try {
      const errJson = (await response.json()) as { error?: { code?: string } | string };
      const code = typeof errJson?.error === "object" ? errJson.error?.code : errJson?.error;
      if (code) errorMessage = mapReservationErrorMessage(code, errorMessage);
    } catch {
      // Ignore JSON parse errors on failure
    }

    return {
      ok: false,
      status: response.status,
      message: errorMessage,
    };
  } catch {
    return {
      ok: false,
      status: 0,
      message: "Không thể kết nối đến máy chủ. Vui lòng kiểm tra đường truyền mạng.",
    };
  }
}

/**
 * Verifies 6-digit Customer Email OTP (PR05.1).
 * Calls POST /api/v2/auth/otp/verify with { email, code } and X-CSRF-Token header.
 * Sets _cbt_customer_session_v2 and _cbt_csrf_v2 cookies and returns session info.
 */
export async function verifyCustomerOtp(
  rawEmail: string,
  rawCode: string,
  csrfToken?: string
): Promise<
  | { ok: true; data: CustomerOtpVerifyResponse }
  | { ok: false; status: number; code: string; message: string }
> {
  const email = normalizeEmail(rawEmail);
  const code = rawCode.trim();

  if (!isValidEmail(email)) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_EMAIL",
      message: "Địa chỉ email không hợp lệ.",
    };
  }

  if (!isValidOtpCode(code)) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_OTP",
      message: "Mã xác thực phải gồm đúng 6 chữ số.",
    };
  }

  let token = csrfToken || activeCustomerCsrfToken;
  if (!token) {
    try {
      token = await obtainCsrfToken();
    } catch {
      // Continue without token
    }
  }

  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (token) headers["X-CSRF-Token"] = token;

    const response = await fetch("/api/v2/auth/otp/verify", {
      method: "POST",
      headers,
      credentials: "same-origin",
      body: JSON.stringify({ email, code }),
    });

    if (response.status === 200) {
      const data = (await response.json()) as CustomerOtpVerifyResponse;
      if (data?.authenticated && data?.csrfToken) {
        setActiveCsrfToken(data.csrfToken);
        return {
          ok: true,
          data,
        };
      }
    }

    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        status: response.status,
        code: response.status === 403 ? "CSRF_REJECTED" : "UNAUTHENTICATED",
        message:
          response.status === 403
            ? "Mã bảo mật CSRF không hợp lệ. Vui lòng tải lại trang."
            : "Mã xác thực không đúng hoặc đã hết hạn. Vui lòng thử lại.",
      };
    }

    return {
      ok: false,
      status: response.status,
      code: "VERIFY_FAILED",
      message: "Xác thực mã thất bại. Vui lòng bấm gửi lại mã.",
    };
  } catch {
    return {
      ok: false,
      status: 0,
      code: "NETWORK_ERROR",
      message: "Không thể kết nối đến máy chủ xác thực. Vui lòng thử lại.",
    };
  }
}

/**
 * Retrieves the current session status and active CSRF token (PR05.1).
 * Calls GET /api/v2/auth/session with credentials: "same-origin".
 * Zero client-side reads of HttpOnly session cookies.
 */
export async function getCustomerSession(): Promise<{
  ok: boolean;
  session: AuthSessionData | null;
  status: number;
}> {
  try {
    const response = await fetch("/api/v2/auth/session", {
      method: "GET",
      headers: { Accept: "application/json" },
      credentials: "same-origin",
    });

    if (response.status === 200) {
      const data = (await response.json()) as AuthSessionData;
      if (data?.csrfToken) {
        setActiveCsrfToken(data.csrfToken);
      }
      return { ok: true, session: data, status: 200 };
    }

    return { ok: false, session: null, status: response.status };
  } catch {
    return { ok: false, session: null, status: 0 };
  }
}

/**
 * Refreshes customer session using HttpOnly refresh cookie (PR05.1).
 * Calls POST /api/v2/auth/refresh with X-CSRF-Token and null body.
 */
export async function refreshCustomerSession(
  csrfToken?: string
): Promise<
  | { ok: true; data: AuthSessionData }
  | { ok: false; status: number; code: string; message: string }
> {
  let token = csrfToken || activeCustomerCsrfToken;
  if (!token) {
    try {
      token = await obtainCsrfToken();
    } catch {
      // Continue without token
    }
  }

  try {
    const headers: Record<string, string> = {
      Accept: "application/json",
    };
    if (token) headers["X-CSRF-Token"] = token;

    const response = await fetch("/api/v2/auth/refresh", {
      method: "POST",
      headers,
      credentials: "same-origin",
      // Body MUST be null per backend contract
    });

    if (response.status === 200) {
      const data = (await response.json()) as AuthSessionData;
      if (data?.csrfToken) {
        setActiveCsrfToken(data.csrfToken);
      }
      return { ok: true, data };
    }

    return {
      ok: false,
      status: response.status,
      code:
        response.status === 401
          ? "UNAUTHENTICATED"
          : response.status === 403
            ? "CSRF_REJECTED"
            : "REFRESH_FAILED",
      message:
        response.status === 401
          ? "Phiên làm việc đã hết hạn. Vui lòng xác thực lại bằng Email OTP."
          : "Lỗi làm mới phiên.",
    };
  } catch {
    return {
      ok: false,
      status: 0,
      code: "NETWORK_ERROR",
      message: "Lỗi kết nối khi làm mới phiên.",
    };
  }
}

/**
 * Logs out the current session (PR05.1).
 * Calls POST /api/v2/auth/logout with X-CSRF-Token and null body.
 */
export async function logoutCustomer(
  csrfToken?: string
): Promise<{ ok: boolean; status: number; csrfToken?: string | undefined; message: string }> {
  let token = csrfToken || activeCustomerCsrfToken;
  if (!token) {
    try {
      token = await obtainCsrfToken();
    } catch {
      // Continue without token
    }
  }

  try {
    const headers: Record<string, string> = {
      Accept: "application/json",
    };
    if (token) headers["X-CSRF-Token"] = token;

    const response = await fetch("/api/v2/auth/logout", {
      method: "POST",
      headers,
      credentials: "same-origin",
      // Body MUST be null per backend contract
    });

    clearCachedCsrfToken();
    setActiveCsrfToken(null);

    if (response.status === 200) {
      const data = (await response.json()) as { ok?: boolean; csrfToken?: string };
      if (data?.csrfToken) {
        setActiveCsrfToken(data.csrfToken);
      }
      const res: { ok: boolean; status: number; csrfToken?: string | undefined; message: string } = {
        ok: true,
        status: 200,
        message: "Đã đăng xuất thành công.",
      };
      if (data?.csrfToken) res.csrfToken = data.csrfToken;
      return res;
    }

    return { ok: false, status: response.status, message: "Đăng xuất không thành công." };
  } catch {
    return { ok: false, status: 0, message: "Lỗi kết nối khi đăng xuất." };
  }
}

/**
 * Retrieves the current customer profile (PR05.1).
 * Calls GET /api/v2/me/profile.
 */
export async function getCustomerProfile(): Promise<{
  ok: boolean;
  profile: CustomerProfileData | null;
  status: number;
}> {
  try {
    const response = await fetch("/api/v2/me/profile", {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
      credentials: "same-origin",
    });

    if (response.status === 200) {
      const data = (await response.json()) as { profile: CustomerProfileData | null };
      return {
        ok: true,
        profile: data?.profile || null,
        status: 200,
      };
    }

    return {
      ok: false,
      profile: null,
      status: response.status,
    };
  } catch {
    return {
      ok: false,
      profile: null,
      status: 0,
    };
  }
}

/**
 * Updates the customer profile (PR05.1).
 * Calls PUT /api/v2/me/profile with { full_name, contact_phone } and X-CSRF-Token.
 */
export async function updateCustomerProfile(
  profile: CustomerProfileData,
  csrfToken?: string
): Promise<{ ok: boolean; profile?: CustomerProfileData; status: number; message?: string }> {
  const fullName = profile.full_name.trim();
  const phone = normalizePhoneNumber(profile.contact_phone);

  if (!fullName) {
    return {
      ok: false,
      status: 400,
      message: "Vui lòng nhập tên xưng hô khi nhận túi.",
    };
  }

  if (!isValidPhoneNumber(phone)) {
    return {
      ok: false,
      status: 400,
      message: "Số điện thoại không hợp lệ. Vui lòng nhập đúng số điện thoại (ví dụ: 0901234567).",
    };
  }

  let token = csrfToken || activeCustomerCsrfToken;
  if (!token) {
    try {
      token = await obtainCsrfToken();
    } catch {
      // Token empty
    }
  }

  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (token) headers["X-CSRF-Token"] = token;

    const response = await fetch("/api/v2/me/profile", {
      method: "PUT",
      headers,
      credentials: "same-origin",
      body: JSON.stringify({
        full_name: fullName,
        contact_phone: phone,
      }),
    });

    if (response.status === 200) {
      const data = (await response.json()) as { profile: CustomerProfileData };
      return {
        ok: true,
        profile: data?.profile || { full_name: fullName, contact_phone: phone },
        status: 200,
      };
    }

    if (response.status === 403) {
      clearCachedCsrfToken();
      setActiveCsrfToken(null);
      return {
        ok: false,
        status: 403,
        message: "Phiên làm việc hết hạn hoặc mã bảo mật không khớp. Vui lòng tải lại trang.",
      };
    }

    return {
      ok: false,
      status: response.status,
      message: "Không thể lưu thông tin liên hệ. Vui lòng thử lại.",
    };
  } catch {
    return {
      ok: false,
      status: 0,
      message: "Lỗi kết nối khi cập nhật hồ sơ.",
    };
  }
}

/**
 * Submits a bag reservation request to the backend (PR05.2 canonical contract).
 *
 * Rules:
 * - Request body MUST be { bagId, quantity } (camelCase, NEVER bag_id).
 * - Idempotency-Key header MUST be a valid UUID. If not provided, generates one.
 * - Same key is replayed after network drop or timeout without creating a duplicate.
 * - Header X-CSRF-Token is required.
 * - Handles 201 Created and 200 OK (replayed).
 * - Gating: If status is 404, 501, or 503, surfaces truthful pending notice.
 */
export async function submitReservation(
  params: SubmitReservationParams
): Promise<ReservationSubmissionResult> {
  const { bagId, quantity } = params;

  if (!bagId) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_BAG_ID",
      message: "Mã túi cứu bữa không hợp lệ.",
    };
  }

  if (quantity < 1 || quantity > 3) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_QUANTITY",
      message: "Số lượng giữ túi phải từ 1 đến 3 phần.",
    };
  }

  const idempotencyKey = params.idempotencyKey || crypto.randomUUID();

  let token = params.csrfToken || activeCustomerCsrfToken;
  if (!token) {
    try {
      token = await obtainCsrfToken();
    } catch {
      // Continue and let server validate
    }
  }

  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    };
    if (token) headers["X-CSRF-Token"] = token;

    const response = await fetch("/api/v2/reservations", {
      method: "POST",
      headers,
      credentials: "same-origin",
      body: JSON.stringify({
        bagId, // CANONICAL: camelCase as strictly validated by backend
        quantity,
      }),
    });

    // PR05.2 Feature Gate: If backend returns 404 (feature disabled) or 501/503
    if (response.status === 404) {
      let isFeatureDisabled = true;
      try {
        const errJson = (await response.json()) as { error?: { code?: string } };
        if (errJson?.error?.code === "RESERVATION_NOT_FOUND") {
          isFeatureDisabled = false;
        }
      } catch {
        // Assume feature gate
      }

      if (isFeatureDisabled) {
        return {
          ok: false,
          status: 404,
          code: "PR05_2_BACKEND_PENDING",
          message:
            "Hệ thống giữ túi đang kết nối máy chủ (PR05.2 Backend pending). Phiên đăng nhập và thông tin của bạn đã được ghi nhận an toàn. Chúng tôi không thu tiền trước và không tạo mã giả khi chưa có xác nhận từ máy chủ.",
          isBackendPending: true,
        };
      }
    }

    if (response.status === 501 || response.status === 503) {
      return {
        ok: false,
        status: response.status,
        code: "PR05_2_BACKEND_PENDING",
        message:
          "Hệ thống giữ túi đang kết nối máy chủ (PR05.2 Backend pending). Vui lòng thử lại sau.",
        isBackendPending: true,
      };
    }

    if (response.status === 200 || response.status === 201) {
      const data = (await response.json()) as {
        ok?: boolean;
        replayed?: boolean;
        reservation?: ConfirmedReservationData;
      };

      if (data && data.ok === true && data.reservation) {
        const res = data.reservation;
        // Check if replayed reservation is cancelled
        if (res.status === "cancelled") {
          return {
            ok: false,
            status: response.status,
            code: "RESERVATION_CANCELLED",
            message: "Phiếu giữ túi này đã được hủy trước đó.",
            cancelledReservation: res,
          };
        }

        // Must have valid status "confirmed" and valid pickup_code
        if ((res.status === "confirmed" && res.pickup_code) || res.status === "expired") {
          return {
            ok: true,
            replayed: Boolean(data.replayed),
            reservation: res,
          };
        }
      }
    }

    // Parse structured backend error
    let errorCode = "RESERVATION_FAILED";
    try {
      const errBody = (await response.json()) as { error?: { code?: string } };
      if (errBody?.error?.code) {
        errorCode = errBody.error.code;
      }
    } catch {
      // Ignore JSON error
    }

    const message = mapReservationErrorMessage(errorCode);
    return {
      ok: false,
      status: response.status,
      code: errorCode,
      message,
    };
  } catch {
    return {
      ok: false,
      status: 0,
      code: "NETWORK_ERROR",
      message:
        "Không thể kết nối đến máy chủ đặt chỗ. Vui lòng bấm Thử lại (yêu cầu của bạn được bảo toàn an toàn qua khóa gửi lặp).",
    };
  }
}

/**
 * Retrieves the customer's active reservations (PR05.2).
 * Calls GET /api/v2/me/reservations.
 */
export async function getMyReservations(): Promise<{
  ok: boolean;
  reservations: ConfirmedReservationData[];
  status: number;
}> {
  try {
    const response = await fetch("/api/v2/me/reservations", {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
      credentials: "same-origin",
    });

    if (response.status === 200) {
      const data = (await response.json()) as {
        ok?: boolean;
        reservations?: ConfirmedReservationData[];
      };
      return {
        ok: Boolean(data?.ok),
        reservations: data?.reservations || [],
        status: 200,
      };
    }

    return {
      ok: false,
      reservations: [],
      status: response.status,
    };
  } catch {
    return {
      ok: false,
      reservations: [],
      status: 0,
    };
  }
}

/**
 * Retrieves a single reservation by ID with full ticket payload including qr_url (PR05.2).
 * Calls GET /api/v2/me/reservations/{reservationId}.
 */
export async function getReservationDetail(
  reservationId: string
): Promise<{
  ok: boolean;
  reservation: ConfirmedReservationData | null;
  status: number;
}> {
  if (!isValidUuid(reservationId)) {
    return {
      ok: false,
      reservation: null,
      status: 400,
    };
  }

  try {
    const response = await fetch(`/api/v2/me/reservations/${reservationId}`, {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
      credentials: "same-origin",
    });

    if (response.status === 200) {
      const data = (await response.json()) as {
        ok?: boolean;
        reservation?: ConfirmedReservationData;
      };
      return {
        ok: Boolean(data?.ok),
        reservation: data?.reservation || null,
        status: 200,
      };
    }

    return {
      ok: false,
      reservation: null,
      status: response.status,
    };
  } catch {
    return {
      ok: false,
      reservation: null,
      status: 0,
    };
  }
}

/**
 * Cancels a customer reservation before pickupStartsAt (PR05.2 D1 requirement).
 * Calls POST /api/v2/me/reservations/{reservationId}/cancel with empty body and CSRF header.
 */
export async function cancelReservation(
  reservationId: string,
  csrfToken?: string
): Promise<{
  ok: boolean;
  reservation?: ConfirmedReservationData;
  code?: string;
  message: string;
}> {
  if (!isValidUuid(reservationId)) {
    return {
      ok: false,
      code: "INVALID_ID",
      message: "Mã phiếu không hợp lệ.",
    };
  }

  let token = csrfToken || activeCustomerCsrfToken;
  if (!token) {
    try {
      token = await obtainCsrfToken();
    } catch {
      // Continue and let server validate
    }
  }

  try {
    const headers: Record<string, string> = {};
    if (token) headers["X-CSRF-Token"] = token;

    const response = await fetch(`/api/v2/me/reservations/${reservationId}/cancel`, {
      method: "POST",
      headers,
      credentials: "same-origin",
      // Notice: request.body MUST be null as verified by backend handler line 199
    });

    if (response.status === 200) {
      const data = (await response.json()) as {
        ok?: boolean;
        reservation?: ConfirmedReservationData;
      };
      if (data?.ok && data.reservation) {
        return {
          ok: true,
          reservation: data.reservation,
          message: "Đã hủy giữ túi thành công. Suất ăn đã được hoàn về cho quán.",
        };
      }
    }

    let errorCode = "CANCEL_FAILED";
    try {
      const errBody = (await response.json()) as { error?: { code?: string } };
      if (errBody?.error?.code) errorCode = errBody.error.code;
    } catch {
      // Ignore
    }

    return {
      ok: false,
      code: errorCode,
      message: mapReservationErrorMessage(errorCode, "Không thể hủy giữ túi lúc này."),
    };
  } catch {
    return {
      ok: false,
      code: "NETWORK_ERROR",
      message: "Lỗi kết nối khi hủy phiếu giữ túi.",
    };
  }
}
