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
  | "CATALOG_UNAVAILABLE"
  | "INTEREST_UNAVAILABLE"
  | "BAG_UNAVAILABLE"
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
