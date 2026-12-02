/**
 * ============================================================================
 * THE RESCUE CLUB — LOYALTY API CLIENT (L01.3 / L01.4)
 * Authoritative client for:
 * 1. GET /api/v2/me/loyalty
 * 2. GET /api/v2/me/loyalty/eligible-bags
 * 3. POST /api/v2/me/loyalty/redeem
 *
 * Strictly uses BFF session cookies, CSRF token, and Idempotency-Key.
 * Never fabricates balances or queries private Supabase tables directly.
 * ============================================================================
 */

import { clearCachedCsrfToken, fetchCsrfToken } from "./interest-api";
import {
  isValidUuid,
  type ConfirmedReservationData,
  type ReservationSubmissionResult,
} from "./reservation-api";

export type LoyaltyCardState = "inactive" | "earning" | "complete";
export type LoyaltyRewardState = "available" | "held" | "review_required";

export interface LoyaltyPendingSource {
  sourceId: string;
  slots: number;
}

export interface LoyaltyReward {
  id: string;
  state: LoyaltyRewardState;
  maxListedPriceVnd: 39000;
}

export interface LoyaltyCardData {
  campaignId: string | null;
  cardId: string | null;
  cycle: number | null;
  stamps: number;
  stampsRequired: 3;
  confirmedStamps?: number;
  pendingStamps?: number;
  displayedStamps?: number;
  cardRevision?: number | null;
  pendingSources?: LoyaltyPendingSource[];
  lastProvisionalRevocationAt?: string | null;
  earningOpen?: boolean;
  confirmationPending?: boolean;
  state: LoyaltyCardState;
  reward: LoyaltyReward | null;
  updatedAt: string | null;
}

export interface EligibleRewardBag {
  bagId: string;
  storeId: string;
  title: string;
  storeName: string;
  listedPriceVnd: number;
  stock: number;
  reservationClosesAt: string;
  pickupDay: string;
}

export interface EligibleRewardBagsPage {
  items: EligibleRewardBag[];
  nextCursor: string | null;
}

export type MyLoyaltyResult =
  | { ok: true; status: 200; card: LoyaltyCardData }
  | { ok: false; status: number; code: "UNAUTHENTICATED" | "UNAVAILABLE" | "ERROR"; message: string };

export type EligibleRewardBagsResult =
  | { ok: true; status: 200; page: EligibleRewardBagsPage }
  | { ok: false; status: number; code: string; message: string };

export function mapLoyaltyRedeemErrorMessage(code: string): string {
  switch (code) {
    case "REWARD_SETTLEMENT_UNAVAILABLE":
      return "Cửa hàng chưa hỗ trợ đổi Golden Ticket cho túi này.";
    case "REWARD_UNAVAILABLE":
      return "Quyền bữa tặng hiện không khả dụng hoặc đang được giữ cho một vé khác.";
    case "REWARD_PRICE_INELIGIBLE":
      return "Túi này vượt quá mức giá tối đa 39.000đ của Golden Ticket.";
    case "REDEMPTION_DISABLED":
      return "Tính năng đổi bữa tặng hiện đang tạm đóng trên hệ thống.";
    case "DAILY_QUOTA_EXCEEDED":
      return "Bạn đã đạt giới hạn tối đa 3 túi đặt trong ngày hôm nay.";
    case "STOCK_UNAVAILABLE":
      return "Túi bạn chọn vừa hết phần còn lại. Vui lòng chọn túi khác.";
    case "INTAKE_UNAVAILABLE":
    case "BAG_UNAVAILABLE":
      return "Quán đã tạm ngưng nhận đặt cho túi này. Vui lòng chọn túi khác.";
    case "IDEMPOTENCY_CONFLICT":
      return "Yêu cầu đổi bữa tặng không khớp với lần gửi trước đó.";
    case "PROFILE_REQUIRED":
      return "Vui lòng cập nhật tên và số điện thoại liên hệ trước khi đổi bữa tặng.";
    case "UNAUTHENTICATED":
      return "Phiên đăng nhập đã hết hạn. Vui lòng xác thực lại email.";
    case "CSRF_REJECTED":
      return "Phiên bảo mật vừa được làm mới. Vui lòng bấm đổi lại lần nữa.";
    case "RATE_LIMITED":
      return "Bạn thao tác hơi nhanh. Vui lòng chờ vài giây rồi thử lại.";
    default:
      return "Không thể đổi bữa tặng lúc này. Vui lòng thử lại sau.";
  }
}

export async function getMyLoyalty(signal?: AbortSignal): Promise<MyLoyaltyResult> {
  try {
    const response = await fetch("/api/v2/me/loyalty", {
      method: "GET",
      headers: { Accept: "application/json" },
      credentials: "same-origin",
      cache: "no-store",
      ...(signal ? { signal } : {}),
    });

    if (response.status === 401) {
      return {
        ok: false,
        status: 401,
        code: "UNAUTHENTICATED",
        message: "Phiên đăng nhập đã hết hạn.",
      };
    }

    if (response.status === 404 || response.status === 403) {
      return {
        ok: false,
        status: response.status,
        code: "UNAVAILABLE",
        message: "Chương trình tích tem hiện chưa mở.",
      };
    }

    if (response.status === 200) {
      const card = (await response.json()) as LoyaltyCardData;
      if (card && typeof card.stamps === "number" && typeof card.state === "string") {
        return { ok: true, status: 200, card };
      }
    }

    return {
      ok: false,
      status: response.status,
      code: "ERROR",
      message: "Không thể tải thông tin thẻ tích tem lúc này.",
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      return {
        ok: false,
        status: 0,
        code: "ERROR",
        message: "Yêu cầu tải thẻ tích tem đã bị hủy.",
      };
    }
    return {
      ok: false,
      status: 0,
      code: "ERROR",
      message: "Mất kết nối khi tải thẻ tích tem.",
    };
  }
}

export async function getEligibleRewardBags(
  cursor?: string | null,
  signal?: AbortSignal
): Promise<EligibleRewardBagsResult> {
  try {
    const query =
      cursor && isValidUuid(cursor) ? `?cursor=${encodeURIComponent(cursor.trim())}` : "";
    const response = await fetch(`/api/v2/me/loyalty/eligible-bags${query}`, {
      method: "GET",
      headers: { Accept: "application/json" },
      credentials: "same-origin",
      cache: "no-store",
      ...(signal ? { signal } : {}),
    });

    if (response.status === 401) {
      return {
        ok: false,
        status: 401,
        code: "UNAUTHENTICATED",
        message: "Phiên đăng nhập đã hết hạn.",
      };
    }

    if (response.status === 404) {
      return {
        ok: false,
        status: 404,
        code: "REDEMPTION_DISABLED",
        message: "Tính năng đổi bữa tặng hiện chưa mở.",
      };
    }

    if (response.status === 200) {
      const data = (await response.json()) as Partial<EligibleRewardBagsPage>;
      return {
        ok: true,
        status: 200,
        page: {
          items: Array.isArray(data.items) ? data.items : [],
          nextCursor: typeof data.nextCursor === "string" ? data.nextCursor : null,
        },
      };
    }

    return {
      ok: false,
      status: response.status,
      code: "LOYALTY_UNAVAILABLE",
      message: "Không thể tải danh sách túi hợp lệ lúc này.",
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      return { ok: false, status: 0, code: "ABORTED", message: "Đã hủy tải danh sách." };
    }
    return {
      ok: false,
      status: 0,
      code: "NETWORK_ERROR",
      message: "Lỗi kết nối mạng khi tải danh sách túi đổi thưởng.",
    };
  }
}

export async function redeemRewardBag(
  params: {
    rewardId: string;
    bagId: string;
    idempotencyKey?: string;
    csrfToken?: string;
  },
  signal?: AbortSignal
): Promise<ReservationSubmissionResult> {
  if (!isValidUuid(params.rewardId) || !isValidUuid(params.bagId)) {
    return {
      ok: false,
      status: 400,
      code: "BAD_REQUEST",
      message: "Thông tin quyền thưởng hoặc túi không hợp lệ.",
    };
  }

  const key = params.idempotencyKey || crypto.randomUUID();
  let token = params.csrfToken || "";
  if (!token) {
    try {
      token = await fetchCsrfToken();
    } catch {
      return {
        ok: false,
        status: 0,
        code: "NETWORK_ERROR",
        message: "Không thể xác thực phiên bảo mật. Vui lòng thử lại.",
      };
    }
  }

  const send = async (csrf: string) =>
    fetch("/api/v2/me/loyalty/redeem", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-CSRF-Token": csrf,
        "Idempotency-Key": key,
      },
      credentials: "same-origin",
      body: JSON.stringify({ rewardId: params.rewardId, bagId: params.bagId }),
      ...(signal ? { signal } : {}),
    });

  try {
    let response = await send(token);
    if (response.status === 403) {
      let code = "";
      try {
        const clone = (await response.clone().json()) as { error?: { code?: string } };
        code = clone?.error?.code || "";
      } catch {
        // Ignore parse failure
      }
      if (code === "CSRF_REJECTED") {
        clearCachedCsrfToken();
        const refreshed = await fetchCsrfToken(true);
        response = await send(refreshed);
      }
    }

    if (response.status === 200 || response.status === 201) {
      const data = (await response.json()) as {
        ok?: boolean;
        replayed?: boolean;
        reservation?: ConfirmedReservationData;
      };
      if (data?.ok && data.reservation) {
        return {
          ok: true,
          replayed: Boolean(data.replayed),
          reservation: data.reservation,
        };
      }
    }

    let errorCode = "REWARD_UNAVAILABLE";
    try {
      const errBody = (await response.json()) as { error?: { code?: string } };
      if (errBody?.error?.code) errorCode = errBody.error.code;
    } catch {
      // Ignore parse failure
    }

    if (response.status === 404) {
      errorCode = "REDEMPTION_DISABLED";
    } else if (response.status === 401) {
      errorCode = "UNAUTHENTICATED";
    } else if (response.status === 429) {
      errorCode = "RATE_LIMITED";
    }

    return {
      ok: false,
      status: response.status,
      code: errorCode,
      message: mapLoyaltyRedeemErrorMessage(errorCode),
    };
  } catch {
    return {
      ok: false,
      status: 0,
      code: "NETWORK_ERROR",
      message: "Mất kết nối mạng khi đổi bữa tặng. Vui lòng thử lại.",
    };
  }
}
