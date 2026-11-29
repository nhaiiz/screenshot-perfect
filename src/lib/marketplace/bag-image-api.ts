/**
 * ============================================================================
 * VỪA NGON VỪA HỜI — ADMIN BAG IMAGE API CLIENT (Track B01-FE)
 *
 * Implements strict conformity to docs/b01-bag-images.md:
 * - Read metadata: GET /api/v2/admin/bags/{bagId}/image
 * - Upload/Replace: PUT /api/v2/admin/bags/{bagId}/image
 * - Headers: Content-Type, X-CSRF-Token, If-Match: "${imageVersion ?? "none"}"
 * - Binary body (NOT JSON, NOT multipart)
 * - Strict error handling: 409 BAG_IMAGE_CONFLICT, 413 PAYLOAD_TOO_LARGE,
 *   415 UNSUPPORTED_IMAGE_TYPE, 422 INVALID_IMAGE, 502/503 BAG_IMAGE_UNAVAILABLE
 * ============================================================================
 */

import { fetchCsrfToken, clearCachedCsrfToken } from "./interest-api";

export interface AdminBagImageMetadata {
  id: string;
  imageVersion: string | null;
  image_url: string | null;
}

export type AdminBagImageApiResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      status: number;
      code?: string | undefined;
      message: string;
      conflict?: boolean | undefined;
    };

/**
 * Maps documented backend error codes to clear, actionable Vietnamese messages.
 */
export function mapBagImageError(code: string | undefined, status: number): string {
  switch (code) {
    case "BAG_IMAGE_CONFLICT":
      return "Ảnh của túi đã được quản trị viên khác cập nhật trước đó. Vui lòng làm mới để xem ảnh hiện tại trước khi ghi đè.";
    case "PAYLOAD_TOO_LARGE":
      return "Dung lượng ảnh vượt quá giới hạn 5 MiB của máy chủ.";
    case "UNSUPPORTED_IMAGE_TYPE":
      return "Định dạng ảnh không được hỗ trợ. Chỉ chấp nhận tệp ảnh JPEG, PNG hoặc WebP.";
    case "INVALID_IMAGE":
    case "IMAGE_DIMENSIONS_UNSUPPORTED":
      return "Tệp ảnh không hợp lệ hoặc kích thước vượt quá giới hạn 4 triệu pixel.";
    case "BAG_IMAGE_UNAVAILABLE":
      return "Dịch vụ lưu trữ ảnh tạm thời không khả dụng. Vui lòng thử lại sau ít phút.";
    case "NOT_FOUND":
      return "Không tìm thấy túi phần ăn hoặc tính năng tải ảnh hiện chưa được kích hoạt trên hệ thống.";
    case "CSRF_REJECTED":
      return "Mã xác thực bảo mật không hợp lệ. Vui lòng thử lại.";
    case "UNAUTHENTICATED":
      return "Phiên làm việc quản trị đã hết hạn. Vui lòng đăng nhập lại.";
    case "FORBIDDEN":
      return "Bạn không có quyền quản trị để cập nhật ảnh túi.";
    default:
      if (status === 409) return "Xung đột phiên bản ảnh. Ảnh đã được cập nhật bởi quản trị viên khác.";
      if (status === 413) return "Dung lượng ảnh vượt quá 5 MiB cho phép.";
      if (status === 415) return "Định dạng ảnh không được máy chủ hỗ trợ.";
      if (status === 422) return "Kích thước hoặc độ phân giải ảnh không hợp lệ.";
      if (status === 502 || status === 503) return "Dịch vụ lưu trữ ảnh tạm thời không khả dụng.";
      if (status === 401) return "Phiên quản trị đã hết hạn. Vui lòng đăng nhập lại.";
      if (status === 403) return "Quyền truy cập bị từ chối.";
      if (status === 404) return "Không tìm thấy túi phần ăn.";
      return `Lỗi hệ thống (${code || status}). Vui lòng thử lại.`;
  }
}

/**
 * Checks whether the backend media feature (BFF_BAG_IMAGES_ENABLED) is enabled.
 * Uses a cached probe or direct probe against a known probe ID.
 * Returns true if the media subsystem is active, false if 404/disabled.
 */
let cachedMediaEnabled: boolean | null = null;
let mediaProbePromise: Promise<boolean> | null = null;

export async function checkMediaEnabled(forceRefresh = false): Promise<boolean> {
  if (!forceRefresh && cachedMediaEnabled !== null) {
    return cachedMediaEnabled;
  }
  if (!forceRefresh && mediaProbePromise) {
    return mediaProbePromise;
  }

  mediaProbePromise = (async () => {
    try {
      // Direct authenticated admin probe using nil UUID
      const res = await fetch("/api/v2/admin/bags/00000000-0000-0000-0000-000000000000/image", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
        headers: { Accept: "application/json" },
      });
      // In handler.ts lines 377 & 401:
      // If BFF_BAG_IMAGES_ENABLED is false, handler throws 404 BEFORE calling adminBagImage.
      // If BFF_BAG_IMAGES_ENABLED is true, it calls adminBagImage -> lookupOrAttach -> returns 404 (for unknown bag)
      // or 502/503 (if secret key missing), or 200.
      // Crucially, if res.status === 404, we can inspect the response body:
      // When disabled, handler.ts line 401 throws ApiError(404, "NOT_FOUND").
      // But wait! Even when enabled, if the bag doesn't exist, adminBagImage throws ApiError(404, "NOT_FOUND").
      // To definitively distinguish whether media is enabled without guessing:
      // If we call PUT with empty body and no If-Match, handler checks method first: Allow: GET, PUT.
      // Notice: If bagImagesEnabled is false, line 401 throws 404 "NOT_FOUND" regardless of If-Match!
      // If bagImagesEnabled is true, line 152 checks If-Match: if missing, it throws 400 "BAD_REQUEST"!
      // Let's verify:
      // When bagImagesEnabled === true:
      // PUT /api/v2/admin/bags/00000000-0000-0000-0000-000000000000/image without If-Match returns HTTP 400 BAD_REQUEST.
      // When bagImagesEnabled === false:
      // PUT /api/v2/admin/bags/00000000-0000-0000-0000-000000000000/image returns HTTP 404 NOT_FOUND!
      const probeRes = await fetch(
        "/api/v2/admin/bags/00000000-0000-0000-0000-000000000000/image",
        {
          method: "PUT",
          credentials: "same-origin",
          cache: "no-store",
          headers: { Accept: "application/json" },
        },
      );
      // If media is disabled, handler line 401: if (!bagImagesEnabled) throw new ApiError(404, "NOT_FOUND") -> HTTP 404
      // If media is enabled, handler reaches adminBagImage -> line 152: no If-Match header -> throw new ApiError(400, "BAD_REQUEST") -> HTTP 400
      cachedMediaEnabled = probeRes.status !== 404;
      return cachedMediaEnabled;
    } catch {
      return false;
    } finally {
      mediaProbePromise = null;
    }
  })();

  return mediaProbePromise;
}

export function resetMediaEnabledCache(): void {
  cachedMediaEnabled = null;
  mediaProbePromise = null;
}

/**
 * Fetches current bag image metadata:
 * GET /api/v2/admin/bags/{bagId}/image
 */
export async function getAdminBagImage(
  bagId: string,
  signal?: AbortSignal,
): Promise<AdminBagImageApiResult<AdminBagImageMetadata>> {
  try {
    const response = await fetch(`/api/v2/admin/bags/${encodeURIComponent(bagId)}/image`, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        Accept: "application/json",
      },
      ...(signal ? { signal } : {}),
    });

    if (response.ok) {
      const data = (await response.json()) as AdminBagImageMetadata;
      return { ok: true, data };
    }

    let code: string | undefined;
    try {
      const body = await response.json();
      code = body?.error?.code || body?.code;
    } catch {
      // ignore JSON parse error
    }

    return {
      ok: false,
      status: response.status,
      code,
      message: mapBagImageError(code, response.status),
      conflict: response.status === 409 || code === "BAG_IMAGE_CONFLICT",
    };
  } catch (err) {
    if (signal?.aborted) {
      return {
        ok: false,
        status: 0,
        code: "ABORTED",
        message: "Yêu cầu đã bị hủy.",
      };
    }
    return {
      ok: false,
      status: 0,
      code: "NETWORK_ERROR",
      message:
        err instanceof Error && err.message
          ? `Lỗi kết nối: ${err.message}`
          : "Không thể kết nối đến máy chủ quản trị.",
    };
  }
}

/**
 * Uploads or replaces a bag image:
 * PUT /api/v2/admin/bags/{bagId}/image
 *
 * Requirements:
 * - Binary file body (Blob/File)
 * - Content-Type: image/jpeg | image/png | image/webp
 * - If-Match: "${imageVersion ?? "none"}"
 * - X-CSRF-Token
 */
export async function uploadAdminBagImage(
  bagId: string,
  imageBlob: Blob,
  expectedVersion: string | null,
  signal?: AbortSignal,
): Promise<AdminBagImageApiResult<AdminBagImageMetadata>> {
  async function performUpload(csrf: string) {
    const ifMatchHeader = `"${expectedVersion ?? "none"}"`;
    const contentType = imageBlob.type || "image/jpeg";

    return fetch(`/api/v2/admin/bags/${encodeURIComponent(bagId)}/image`, {
      method: "PUT",
      credentials: "same-origin",
      headers: {
        "Content-Type": contentType,
        "X-CSRF-Token": csrf,
        "If-Match": ifMatchHeader,
      },
      body: imageBlob,
      ...(signal ? { signal } : {}),
    });
  }

  try {
    let csrfToken = await fetchCsrfToken();
    let response = await performUpload(csrfToken);

    // If CSRF rejected, refresh token once and retry
    if (response.status === 403) {
      try {
        const body = await response.clone().json();
        if (body?.error?.code === "CSRF_REJECTED") {
          clearCachedCsrfToken();
          csrfToken = await fetchCsrfToken(true);
          response = await performUpload(csrfToken);
        }
      } catch {
        // Continue with original response
      }
    }

    if (response.ok) {
      const data = (await response.json()) as AdminBagImageMetadata;
      return { ok: true, data };
    }

    let code: string | undefined;
    try {
      const body = await response.json();
      code = body?.error?.code || body?.code;
    } catch {
      // ignore JSON parse error
    }

    const isConflict = response.status === 409 || code === "BAG_IMAGE_CONFLICT";

    return {
      ok: false,
      status: response.status,
      code,
      message: mapBagImageError(code, response.status),
      conflict: isConflict,
    };
  } catch (err) {
    if (signal?.aborted) {
      return {
        ok: false,
        status: 0,
        code: "ABORTED",
        message: "Yêu cầu tải ảnh đã bị hủy.",
      };
    }
    return {
      ok: false,
      status: 0,
      code: "NETWORK_ERROR",
      message:
        err instanceof Error && err.message
          ? `Lỗi khi tải ảnh: ${err.message}`
          : "Không thể kết nối đến máy chủ lưu trữ ảnh.",
    };
  }
}
