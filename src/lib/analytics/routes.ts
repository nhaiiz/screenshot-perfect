/**
 * ============================================================================
 * CỨU BỮA TỐI — ROUTE SANITIZATION & EXCLUSION BOUNDARIES
 * Enforces zero-exposure of sensitive customer checkout & merchant operational paths.
 * ============================================================================
 */

export const EXCLUDED_ROUTE_PREFIXES = [
  "/admin",
  "/store",
  "/reserve",
  "/my-reservations",
  "/operations",
  "/api",
  "/pickup",
] as const;

/**
 * Checks if a route path is strictly excluded from analytics capture.
 * Excluded paths include admin interfaces, merchant operational counters,
 * customer phone-entry/reservation flows, and operational tooling.
 */
export function isRouteExcluded(pathname: string): boolean {
  if (!pathname) return true;
  const normalized = pathname.toLowerCase().trim();

  return EXCLUDED_ROUTE_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`)
  );
}

/**
 * Sanitizes a URL pathname into an approved route template.
 * Strips raw UUIDs, slugs, query strings, and customer identifiers.
 *
 * Examples:
 * - "/" -> "/"
 * - "/explore" -> "/explore"
 * - "/v10" -> "/v10"
 * - "/v9" -> "/v9"
 * - "/bags/731dea10-0412-4481-a000-000000000001" -> "/bags/$id"
 */
export function sanitizeRoutePath(pathname: string): string {
  if (!pathname || pathname === "") return "/";

  // Normalize path by stripping trailing slashes except for root
  const clean = pathname.replace(/\/+$/, "") || "/";
  const lower = clean.toLowerCase();

  if (lower === "/") return "/";
  if (lower === "/explore") return "/explore";
  if (lower === "/v10") return "/v10";
  if (lower === "/v9") return "/v9";

  // Public bag detail pattern
  if (lower.startsWith("/bags/")) {
    return "/bags/$id";
  }

  // Sanitized placeholders for excluded routes (if ever evaluated)
  if (lower.startsWith("/reserve/")) return "/reserve/$id";
  if (lower.startsWith("/store/")) return "/store/$slug";
  if (lower.startsWith("/admin")) return "/admin";
  if (lower.startsWith("/pickup")) return "/pickup";
  if (lower === "/operations") return "/operations";

  return clean;
}

/**
 * Sanitizes a URL property (such as referrer or session entry URL) before transmission:
 * - If the URL points to a sensitive / excluded route (e.g. /reserve/<uuid>, /admin, /store), returns null so it can be stripped.
 * - If the URL is same-origin, sanitizes the pathname to a masked template (e.g. /bags/$id) and removes query strings and hashes.
 * - If the URL is external, preserves origin and pathname while dropping the path, query string, and hash.
 * - If invalid, returns null.
 */
export function sanitizeUrlProperty(rawUrl: unknown): string | null {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  try {
    const baseOrigin =
      typeof window !== "undefined" ? window.location.origin : "http://localhost";
    const parsed = new URL(trimmed, baseOrigin);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;

    // 1. If URL points to an excluded sensitive route, strip it completely
    if (isRouteExcluded(parsed.pathname)) {
      return null;
    }

    // 2. Same-origin or internal app URL: mask pathname (e.g. /bags/uuid -> /bags/$id) and strip query/hash
    const isInternalApp =
      typeof window !== "undefined"
        ? parsed.origin === window.location.origin ||
          parsed.hostname === "localhost" ||
          parsed.hostname === "127.0.0.1" ||
          parsed.hostname.includes("cuubuatoi") ||
          parsed.pathname.startsWith("/bags/")
        : true;

    if (isInternalApp) {
      const maskedPath = sanitizeRoutePath(parsed.pathname);
      return `${parsed.origin}${maskedPath}`;
    }

    // For external URLs keep only the origin; the path may contain an identifier.
    return parsed.origin;
  } catch {
    return null;
  }
}
