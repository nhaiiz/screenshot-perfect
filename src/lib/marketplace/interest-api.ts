/**
 * ============================================================================
 * CỨU BỮA TỐI — INTEREST SIGNUP LITE API CLIENT (PR-MVP-04.2)
 * Handles CSRF acquisition, email normalization, rate limiting, and mutations
 * according to backend PR04.1 contract (/api/v2/interests & /api/v2/auth/session).
 * ============================================================================
 */

import { catalog } from "./catalog";

export interface SessionResponse {
  authenticated: boolean;
  user: null | unknown;
  capabilities: string[];
  expiresAt: string | null;
  csrfToken: string;
}

export type InterestErrorCode =
  | "BAD_REQUEST"
  | "CSRF_REJECTED"
  | "BAG_UNAVAILABLE"
  | "PAYLOAD_TOO_LARGE"
  | "REQUEST_TIMEOUT"
  | "RATE_LIMITED"
  | "INTEREST_UNAVAILABLE"
  | "NETWORK_ERROR"
  | "UNKNOWN_ERROR";

export type InterestSubmissionResult =
  | {
      ok: true;
    }
  | {
      ok: false;
      status: number;
      code: InterestErrorCode;
      message: string;
      retryAfter?: number | undefined;
    };

export interface SubmitInterestParams {
  bagId: string;
  email: string;
  contactConsent: boolean;
}

/** UUID v4 regex validation */
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Simple standard email validation pattern */
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
 * Validates whether string is a RFC 4122 compliant UUID.
 */
export function isValidUuid(id: string): boolean {
  if (!id) return false;
  return UUID_REGEX.test(id.trim());
}

/** Map of legacy/mock bag IDs to public catalog UUIDs */
const MOCK_TO_CATALOG_UUID: Record<string, string> = {
  bag_01: "731dea10-0412-4481-a000-000000000002", // Túi bánh mới nướng
  bag_02: "731dea10-0412-4481-a000-000000000001", // Túi cơm nhà
  bag_03: "731dea10-0412-4481-a000-000000000003", // Túi rau củ và cơm chay
  bag_04: "731dea10-0412-4481-a000-000000000004", // Túi bánh và cà phê
};

export interface StagingSyntheticFixture {
  id: string;
  storeId: string;
  category: "bakery" | "rice";
  title: string;
  store: string;
  district: string;
  price: number;
  originalPrice: number;
  stock: number;
  pickup: string;
  description: string;
  isSyntheticFixture: true;
}

/**
 * Authoritative Synthetic Staging Test Fixtures.
 * Exactly mirrors `supabase/staging/seed/synthetic-seed.sql` baseline.
 * Restricted strictly to authorized Staging QA; disabled in production and public beta.
 */
export const STAGING_SYNTHETIC_FIXTURES: readonly StagingSyntheticFixture[] = [
  {
    id: "20000000-0000-4000-8000-000000000001",
    storeId: "10000000-0000-4000-8000-000000000001",
    category: "bakery",
    title: "[MẪU THỬ NGHIỆM STAGING] SYNTHETIC one left",
    store: "FICTIONAL TEST STORE A",
    district: "Quận 1",
    price: 40000,
    originalPrice: 120000,
    stock: 1,
    pickup: "18:00–20:00",
    description: "Phần ăn tổng hợp phục vụ kiểm thử tích hợp Staging (PR01/PR04.1 baseline).",
    isSyntheticFixture: true,
  },
  {
    id: "20000000-0000-4000-8000-000000000002",
    storeId: "10000000-0000-4000-8000-000000000002",
    category: "rice",
    title: "[MẪU THỬ NGHIỆM STAGING] SYNTHETIC sold out",
    store: "FICTIONAL TEST STORE B",
    district: "Quận 3",
    price: 30000,
    originalPrice: 90000,
    stock: 0,
    pickup: "17:30–19:30",
    description: "Phần ăn tổng hợp đã bán hết phục vụ kiểm thử Staging.",
    isSyntheticFixture: true,
  },
  {
    id: "20000000-0000-4000-8000-000000000003",
    storeId: "10000000-0000-4000-8000-000000000001",
    category: "bakery",
    title: "[MẪU THỬ NGHIỆM STAGING] SYNTHETIC not open",
    store: "FICTIONAL TEST STORE A",
    district: "Quận 1",
    price: 40000,
    originalPrice: 120000,
    stock: 3,
    pickup: "19:00–21:00",
    description: "Phần ăn tổng hợp chưa tới giờ mở bán phục vụ kiểm thử Staging.",
    isSyntheticFixture: true,
  },
  {
    id: "20000000-0000-4000-8000-000000000004",
    storeId: "10000000-0000-4000-8000-000000000002",
    category: "rice",
    title: "[MẪU THỬ NGHIỆM STAGING] SYNTHETIC closed",
    store: "FICTIONAL TEST STORE B",
    district: "Quận 3",
    price: 30000,
    originalPrice: 90000,
    stock: 3,
    pickup: "14:00–16:00",
    description: "Phần ăn tổng hợp đã kết thúc giờ nhận phục vụ kiểm thử Staging.",
    isSyntheticFixture: true,
  },
];

/**
 * Checks if the current execution environment targets Staging backend.
 * Strictly false for production and public beta environments.
 */
export function isStagingTarget(envOverride?: string): boolean {
  if (envOverride !== undefined) return envOverride === "staging";
  try {
    const metaEnv = import.meta.env;
    if (metaEnv?.["VITE_APP_ENV"] === "production") return false;
    return metaEnv?.["VITE_APP_ENV"] === "staging" || metaEnv?.["VITE_ANALYTICS_ENV"] === "staging";
  } catch {
    return false;
  }
}

/**
 * Resolves any mock or legacy identifier into a canonical catalog UUID.
 * Preserves actual bag UUIDs strictly without silent cross-environment remapping.
 */
export function resolveBagUuid(id: string): string {
  if (!id) return "";
  const trimmed = id.trim();
  const canonicalId = MOCK_TO_CATALOG_UUID[trimmed] ?? trimmed;
  return canonicalId;
}

/**
 * Finds catalog item by ID.
 * First searches the authoritative public catalog.
 * If in approved Staging environment, allows looking up authoritative Staging synthetic fixtures.
 * In production/public beta, synthetic fixtures are completely inaccessible.
 */
export function findCatalogItemByBagId(id: string, targetEnv?: string) {
  if (!id) return undefined;
  const trimmed = id.trim();
  const canonical = resolveBagUuid(trimmed);

  // 1. Authoritative public catalog lookup
  const publicItem = catalog.find((c) => c.id === trimmed || c.id === canonical);
  if (publicItem) return publicItem;

  // 2. Approved Staging synthetic fixtures (strictly restricted to Staging environment)
  if (isStagingTarget(targetEnv)) {
    const stagingFixture = STAGING_SYNTHETIC_FIXTURES.find(
      (f) => f.id === trimmed || f.id === canonical,
    );
    if (stagingFixture) return stagingFixture;
  }

  return undefined;
}

/**
 * Returns the verified store_id for a given bag_id from authoritative catalog sources.
 * Returns undefined if the relationship cannot be authoritatively proven.
 */
export function getAuthoritativeStoreId(bagId: string, targetEnv?: string): string | undefined {
  const item = findCatalogItemByBagId(bagId, targetEnv);
  return item?.storeId;
}

let cachedCsrfToken: string | null = null;
let csrfTokenFetchedAt = 0;
const CSRF_TTL_MS = 30 * 60 * 1000; // 30 minutes cache

/**
 * Clears cached CSRF token (called when token expires or 403 occurs).
 */
export function clearCachedCsrfToken(): void {
  cachedCsrfToken = null;
  csrfTokenFetchedAt = 0;
}

/**
 * Fetches CSRF token from GET /api/v2/auth/session with credentials: "same-origin".
 */
export async function fetchCsrfToken(forceRefresh = false): Promise<string> {
  const now = Date.now();
  if (!forceRefresh && cachedCsrfToken && now - csrfTokenFetchedAt < CSRF_TTL_MS) {
    return cachedCsrfToken;
  }

  try {
    const res = await fetch("/api/v2/auth/session", {
      method: "GET",
      credentials: "same-origin",
      headers: {
        Accept: "application/json",
      },
    });

    if (!res.ok) {
      throw new Error(`Failed to fetch session: HTTP ${res.status}`);
    }

    const data = (await res.json()) as SessionResponse;
    if (!data.csrfToken || typeof data.csrfToken !== "string") {
      throw new Error("Missing csrfToken in session response");
    }

    cachedCsrfToken = data.csrfToken;
    csrfTokenFetchedAt = now;
    return cachedCsrfToken;
  } catch (err) {
    clearCachedCsrfToken();
    throw err;
  }
}

/**
 * Submits an interest signup request to POST /api/v2/interests.
 * Handles automatic CSRF recovery on 403, 429 rate limit Retry-After parsing,
 * and comprehensive error status mapping.
 */
export async function submitInterestSignup(
  params: SubmitInterestParams,
  isRetry = false
): Promise<InterestSubmissionResult> {
  const normalizedEmail = normalizeEmail(params.email);
  const bagUuid = resolveBagUuid(params.bagId);

  // Client-side pre-validation
  if (!isValidEmail(normalizedEmail)) {
    return {
      ok: false,
      status: 400,
      code: "BAD_REQUEST",
      message: "Vui lòng nhập địa chỉ email hợp lệ (ví dụ: ban@example.com).",
    };
  }

  if (params.contactConsent !== true) {
    return {
      ok: false,
      status: 400,
      code: "BAD_REQUEST",
      message: "Bạn cần đồng ý nhận email thông báo khi phần ăn mở bán.",
    };
  }

  if (!isValidUuid(bagUuid)) {
    return {
      ok: false,
      status: 400,
      code: "BAD_REQUEST",
      message: "Mã phần ăn không đúng định dạng.",
    };
  }

  // Obtain CSRF token
  let csrfToken: string;
  try {
    csrfToken = await fetchCsrfToken();
  } catch (csrfErr) {
    return {
      ok: false,
      status: 0,
      code: "NETWORK_ERROR",
      message: "Không thể thiết lập phiên bảo mật. Vui lòng kiểm tra kết nối mạng và thử lại.",
    };
  }

  const payload = {
    bag_id: bagUuid,
    email: normalizedEmail,
    contact_consent: true,
  };

  try {
    const res = await fetch("/api/v2/interests", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": csrfToken,
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
    });

    // Success response: strictly HTTP status 200 AND JSON {"ok": true}
    if (res.status === 200) {
      let data: unknown;
      try {
        data = await res.json();
      } catch {
        return {
          ok: false,
          status: 200,
          code: "UNKNOWN_ERROR",
          message: "Phản hồi từ máy chủ không đúng định dạng JSON. Vui lòng thử lại sau giây lát.",
        };
      }

      if (
        typeof data === "object" &&
        data !== null &&
        "ok" in data &&
        (data as { ok: unknown }).ok === true
      ) {
        return { ok: true };
      }

      return {
        ok: false,
        status: 200,
        code: "UNKNOWN_ERROR",
        message: "Máy chủ trả về phản hồi không hợp lệ. Vui lòng thử lại sau giây lát.",
      };
    }

    // Parse Retry-After header for 429
    let retryAfterSeconds: number | undefined;
    if (res.status === 429) {
      const headerVal = res.headers.get("Retry-After");
      if (headerVal) {
        const parsed = parseInt(headerVal, 10);
        if (!Number.isNaN(parsed) && parsed > 0) {
          retryAfterSeconds = parsed;
        }
      }
      if (!retryAfterSeconds) {
        retryAfterSeconds = 60; // Default 60 seconds as defined in PR04.1
      }
    }

    // Parse error response payload
    let errorCode: InterestErrorCode = "UNKNOWN_ERROR";
    try {
      const body = (await res.json()) as { error?: { code?: string } };
      if (body?.error?.code && typeof body.error.code === "string") {
        errorCode = body.error.code as InterestErrorCode;
      }
    } catch {
      // Non-JSON error body fallback
    }

    // Handle CSRF expiration / rejection transparently with 1 retry
    if (res.status === 403 && !isRetry) {
      clearCachedCsrfToken();
      // Force refresh CSRF token and retry once
      try {
        await fetchCsrfToken(true);
        return await submitInterestSignup(params, true);
      } catch {
        return {
          ok: false,
          status: 403,
          code: "CSRF_REJECTED",
          message: "Phiên bảo mật đã hết hạn. Vui lòng tải lại trang và thử lại.",
        };
      }
    }

    // Map error code to human-friendly Vietnamese message
    let message: string;
    switch (res.status) {
      case 400:
        message = "Thông tin không hợp lệ. Vui lòng kiểm tra lại email và đồng ý liên hệ.";
        break;
      case 403:
        message = "Yêu cầu không được phê duyệt do phiên bảo mật đã hết hạn. Vui lòng thử lại.";
        break;
      case 404:
        message =
          "Phần ăn này hiện không còn khả dụng hoặc đã hết thời gian đăng ký trong ngày.";
        break;
      case 408:
        message = "Yêu cầu đã quá thời gian chờ (timeout). Vui lòng thử lại.";
        break;
      case 413:
        message = "Dữ liệu gửi lên vượt quá giới hạn cho phép.";
        break;
      case 429:
        message = `Bạn đã gửi yêu cầu quá nhanh. Vui lòng đợi ${retryAfterSeconds} giây trước khi thử lại.`;
        break;
      case 502:
      case 503:
        message =
          "Hệ thống máy chủ đang bận hoặc gián đoạn kết nối. Vui lòng thử lại sau giây lát.";
        break;
      default:
        message = "Đã xảy ra sự cố trong quá trình đăng ký. Vui lòng thử lại.";
        break;
    }

    return {
      ok: false,
      status: res.status,
      code: errorCode,
      message,
      retryAfter: retryAfterSeconds,
    };
  } catch (netErr) {
    return {
      ok: false,
      status: 0,
      code: "NETWORK_ERROR",
      message:
        "Lỗi kết nối mạng. Không thể gửi yêu cầu tới máy chủ. Vui lòng kiểm tra đường truyền và thử lại.",
    };
  }
}
