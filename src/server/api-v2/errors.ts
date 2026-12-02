export type ErrorCode =
  | "CONFIG_UNAVAILABLE"
  | "BAD_REQUEST"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "CSRF_REJECTED"
  | "METHOD_NOT_ALLOWED"
  | "NOT_FOUND"
  | "PAYLOAD_TOO_LARGE"
  | "REQUEST_TIMEOUT"
  | "REQUEST_ABORTED"
  | "AUTH_UNAVAILABLE"
  | "AUTHORIZATION_UNAVAILABLE"
  | "PROFILE_UNAVAILABLE"
  | "LOYALTY_UNAVAILABLE"
  | "REWARD_UNAVAILABLE"
  | "REWARD_PRICE_INELIGIBLE"
  | "REWARD_SETTLEMENT_UNAVAILABLE"
  | "REDEMPTION_DISABLED"
  | "REWARD_PAYMENT_MUST_BE_ZERO"
  | "CATALOG_UNAVAILABLE"
  | "INTEREST_UNAVAILABLE"
  | "EMAIL_UNAVAILABLE"
  | "PARTNER_PUBLICATION_CONFLICT"
  | "BAG_UNAVAILABLE"
  | "RESERVATION_UNAVAILABLE"
  | "ADMIN_UNAVAILABLE"
  | "BAG_IMAGE_UNAVAILABLE"
  | "BAG_IMAGE_CONFLICT"
  | "INVALID_IMAGE"
  | "UNSUPPORTED_IMAGE_TYPE"
  | "IMAGE_DIMENSIONS_UNSUPPORTED"
  | "ANALYTICS_NOT_CONFIGURED"
  | "ANALYTICS_UNAVAILABLE"
  | "RECONCILIATION_CONFLICT"
  | "RECONCILIATION_UNAVAILABLE"
  | "RECONCILIATION_UNCHANGED"
  | "PICKUP_REPORT_REQUIRED"
  | "STORE_SLUG_CONFLICT"
  | "BAG_ALREADY_PUBLISHED"
  | "PICKUP_UNAVAILABLE"
  | "PICKUP_VERIFICATION_FAILED"
  | "PICKUP_PIN_RETRY"
  | "PROFILE_REQUIRED"
  | "RESERVATION_NOT_FOUND"
  | "INTAKE_UNAVAILABLE"
  | "STOCK_UNAVAILABLE"
  | "DAILY_QUOTA_EXCEEDED"
  | "IDEMPOTENCY_CONFLICT"
  | "CANCEL_WINDOW_CLOSED"
  | "RATE_LIMITED"
  | "INTERNAL_ERROR";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
  ) {
    super(code);
    this.name = "ApiError";
  }
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      Pragma: "no-cache",
      "X-Content-Type-Options": "nosniff",
      Vary: "Cookie, Origin",
    },
  });
}

export function errorResponse(error: unknown): Response {
  const safe = error instanceof ApiError ? error : new ApiError(500, "INTERNAL_ERROR");
  return jsonResponse({ error: { code: safe.code } }, safe.status);
}
