/**
 * ============================================================================
 * CỨU BỮA TỐI — INTEREST SIGNUP LITE API TEST SUITE (PR-MVP-04.2)
 * Unit & Integration tests for CSRF token acquisition, email normalization,
 * UUID resolution, rate-limit retry parsing, and API error mappings.
 * ============================================================================
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  clearCachedCsrfToken,
  fetchCsrfToken,
  findCatalogItemByBagId,
  getAuthoritativeStoreId,
  isStagingTarget,
  isValidEmail,
  isValidUuid,
  normalizeEmail,
  resolveBagUuid,
  STAGING_SYNTHETIC_FIXTURES,
  submitInterestSignup,
} from "./interest-api";
import { catalog } from "./catalog";

describe("Interest Signup Lite API & Helpers (PR-MVP-04.2)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    clearCachedCsrfToken();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearCachedCsrfToken();
  });

  describe("1. Email Normalization & Validation", () => {
    it("trims leading/trailing whitespace and converts to lowercase", () => {
      expect(normalizeEmail("  Customer@Example.VN  ")).toBe("customer@example.vn");
      expect(normalizeEmail("VIETNAM@DINNER.RESCUE ")).toBe("vietnam@dinner.rescue");
    });

    it("truncates email exceeding 254 characters", () => {
      const longPart = "a".repeat(260);
      const normalized = normalizeEmail(`${longPart}@example.test`);
      expect(normalized.length).toBeLessThanOrEqual(254);
    });

    it("validates standard email syntax", () => {
      expect(isValidEmail("user@example.test")).toBe(true);
      expect(isValidEmail("viet.nam+test@cuubuatoi.vn")).toBe(true);
      expect(isValidEmail("not-an-email")).toBe(false);
      expect(isValidEmail("missing@domain")).toBe(false);
      expect(isValidEmail("")).toBe(false);
      expect(isValidEmail("   ")).toBe(false);
    });
  });

  describe("2. UUID Validation & Resolution", () => {
    it("validates RFC 4122 UUID v4 syntax", () => {
      expect(isValidUuid("731dea10-0412-4481-a000-000000000001")).toBe(true);
      expect(isValidUuid("20000000-0000-4000-8000-000000000001")).toBe(true);
      expect(isValidUuid("bag_01")).toBe(false);
      expect(isValidUuid("12345")).toBe(false);
      expect(isValidUuid("")).toBe(false);
    });

    it("maps legacy mock bag IDs to canonical public catalog UUIDs", () => {
      expect(resolveBagUuid("bag_01")).toBe("731dea10-0412-4481-a000-000000000002"); // Túi bánh mới nướng
      expect(resolveBagUuid("bag_02")).toBe("731dea10-0412-4481-a000-000000000001"); // Túi cơm nhà
      expect(resolveBagUuid("bag_03")).toBe("731dea10-0412-4481-a000-000000000003"); // Túi rau củ và cơm chay
      expect(resolveBagUuid("bag_04")).toBe("731dea10-0412-4481-a000-000000000004"); // Túi bánh và cà phê
    });

    it("preserves valid catalog UUID directly without silent remapping to staging fixtures", () => {
      const validUuid = catalog[0]!.id;
      // Must preserve the public UUID directly and NEVER silently swap it to a staging fixture
      expect(resolveBagUuid(validUuid)).toBe(validUuid);
      expect(resolveBagUuid("731dea10-0412-4481-a000-000000000001")).toBe(
        "731dea10-0412-4481-a000-000000000001",
      );
      expect(resolveBagUuid("20000000-0000-4000-8000-000000000001")).toBe(
        "20000000-0000-4000-8000-000000000001",
      );
    });

    it("resolves authoritative Staging synthetic fixtures in Staging QA environment", () => {
      const stagingItem = findCatalogItemByBagId("20000000-0000-4000-8000-000000000001", "staging");
      expect(stagingItem).toBeDefined();
      expect(stagingItem?.title).toBe("[MẪU THỬ NGHIỆM STAGING] SYNTHETIC one left");
      expect(stagingItem?.store).toBe("FICTIONAL TEST STORE A");
      expect(stagingItem?.storeId).toBe("10000000-0000-4000-8000-000000000001");
      expect(stagingItem?.price).toBe(40000);
      expect(stagingItem?.originalPrice).toBe(120000);
      expect("isSyntheticFixture" in stagingItem! && stagingItem.isSyntheticFixture).toBe(true);

      const stagingSoldOut = findCatalogItemByBagId("20000000-0000-4000-8000-000000000002", "staging");
      expect(stagingSoldOut?.title).toBe("[MẪU THỬ NGHIỆM STAGING] SYNTHETIC sold out");
      expect(stagingSoldOut?.store).toBe("FICTIONAL TEST STORE B");
      expect(stagingSoldOut?.storeId).toBe("10000000-0000-4000-8000-000000000002");
    });

    it("disallows synthetic fixture lookup in production environment", () => {
      // In production, synthetic Staging fixtures MUST NOT resolve
      const prodLookup = findCatalogItemByBagId("20000000-0000-4000-8000-000000000001", "production");
      expect(prodLookup).toBeUndefined();

      // But public catalog items continue to resolve normally
      const prodPublic = findCatalogItemByBagId("731dea10-0412-4481-a000-000000000001", "production");
      expect(prodPublic?.title).toBe("Túi cơm nhà");
      expect(prodPublic?.store).toBe("Bếp Mâm Nhỏ");
    });

    it("verifies authoritative store_id mapping and returns undefined when unproven", () => {
      // 1. Public catalog bag
      expect(getAuthoritativeStoreId("731dea10-0412-4481-a000-000000000001")).toBe(
        "3a732110-0412-4481-a000-000000000001",
      );

      // 2. Staging synthetic fixture bag (in staging)
      expect(getAuthoritativeStoreId("20000000-0000-4000-8000-000000000001", "staging")).toBe(
        "10000000-0000-4000-8000-000000000001",
      );

      // 3. Staging synthetic fixture in production -> undefined (unproven)
      expect(getAuthoritativeStoreId("20000000-0000-4000-8000-000000000001", "production")).toBe(
        undefined,
      );

      // 4. Unknown/unregistered bag ID -> undefined (unproven)
      expect(getAuthoritativeStoreId("99999999-9999-4999-8999-999999999999")).toBe(undefined);
    });
  });

  describe("3. CSRF Token Acquisition (/api/v2/auth/session)", () => {
    it("fetches CSRF token from GET /api/v2/auth/session with credentials: 'same-origin'", async () => {
      const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          authenticated: false,
          user: null,
          capabilities: [],
          expiresAt: null,
          csrfToken: "synthetic-csrf-token-12345",
        }),
      } as unknown as Response);

      const token = await fetchCsrfToken();
      expect(token).toBe("synthetic-csrf-token-12345");
      expect(fetchSpy).toHaveBeenCalledWith("/api/v2/auth/session", {
        method: "GET",
        credentials: "same-origin",
        headers: { Accept: "application/json" },
      });
    });

    it("caches the CSRF token and reuses it on subsequent calls without forceRefresh", async () => {
      const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          authenticated: false,
          user: null,
          capabilities: [],
          expiresAt: null,
          csrfToken: "cached-token-abc",
        }),
      } as unknown as Response);

      const token1 = await fetchCsrfToken();
      const token2 = await fetchCsrfToken();

      expect(token1).toBe("cached-token-abc");
      expect(token2).toBe("cached-token-abc");
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it("throws error when session endpoint returns non-OK or missing token", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
        ok: false,
        status: 500,
      } as unknown as Response);

      await expect(fetchCsrfToken()).rejects.toThrow("Failed to fetch session: HTTP 500");
    });
  });

  describe("4. submitInterestSignup Mutations & Error Handling", () => {
    const validBagId = catalog[0]!.id;

    it("fails client pre-validation when email is invalid without network calls", async () => {
      const fetchSpy = vi.spyOn(globalThis, "fetch");
      const res = await submitInterestSignup({
        bagId: validBagId,
        email: "not-an-email",
        contactConsent: true,
      });

      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.status).toBe(400);
        expect(res.code).toBe("BAD_REQUEST");
        expect(res.message).toContain("email hợp lệ");
      }
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("fails client pre-validation when contactConsent is false", async () => {
      const fetchSpy = vi.spyOn(globalThis, "fetch");
      const res = await submitInterestSignup({
        bagId: validBagId,
        email: "user@example.test",
        contactConsent: false,
      });

      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.status).toBe(400);
        expect(res.code).toBe("BAD_REQUEST");
        expect(res.message).toContain("đồng ý nhận email");
      }
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("submits valid POST /api/v2/interests with normalized email, X-CSRF-Token and credentials", async () => {
      // Mock session call
      vi.spyOn(globalThis, "fetch")
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ csrfToken: "csrf-token-xyz" }),
        } as unknown as Response)
        // Mock POST /api/v2/interests call
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ ok: true }),
        } as unknown as Response);

      const result = await submitInterestSignup({
        bagId: "bag_02", // Resolves to catalog[0].id (731dea10-0412-4481-a000-000000000001)
        email: "  NewVisitor@Example.Test  ",
        contactConsent: true,
      });

      expect(result.ok).toBe(true);

      const calls = vi.mocked(globalThis.fetch).mock.calls;
      expect(calls.length).toBe(2);

      const postCall = calls[1]!;
      expect(postCall[0]).toBe("/api/v2/interests");
      expect(postCall[1]?.method).toBe("POST");
      expect(postCall[1]?.credentials).toBe("same-origin");

      const headers = postCall[1]?.headers as Record<string, string>;
      expect(headers["X-CSRF-Token"]).toBe("csrf-token-xyz");
      expect(headers["Content-Type"]).toBe("application/json");

      const body = JSON.parse(postCall[1]?.body as string);
      expect(body).toEqual({
        bag_id: "731dea10-0412-4481-a000-000000000001",
        email: "newvisitor@example.test",
        contact_consent: true,
      });
    });

    it("strictly verifies HTTP 200 response contains ok: true (Task 1 Hotfix)", async () => {
      // 1. Success case: 200 with {"ok": true}
      vi.spyOn(globalThis, "fetch")
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ csrfToken: "csrf-token-xyz" }),
        } as unknown as Response)
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ ok: true }),
        } as unknown as Response);

      const resSuccess = await submitInterestSignup({
        bagId: validBagId,
        email: "user@example.test",
        contactConsent: true,
      });
      expect(resSuccess.ok).toBe(true);

      // 2. Reject HTTP 200 when ok is false
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ ok: false }),
      } as unknown as Response);

      const resOkFalse = await submitInterestSignup({
        bagId: validBagId,
        email: "user@example.test",
        contactConsent: true,
      });
      expect(resOkFalse.ok).toBe(false);
      if (!resOkFalse.ok) {
        expect(resOkFalse.status).toBe(200);
        expect(resOkFalse.code).toBe("UNKNOWN_ERROR");
      }

      // 3. Reject HTTP 200 when ok field is missing (e.g. empty object or arbitrary payload)
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ status: "success", received: true }),
      } as unknown as Response);

      const resMissingOk = await submitInterestSignup({
        bagId: validBagId,
        email: "user@example.test",
        contactConsent: true,
      });
      expect(resMissingOk.ok).toBe(false);

      // 4. Reject HTTP 200 when body is malformed JSON / HTML error proxy
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => {
          throw new SyntaxError("Unexpected token < in JSON at position 0");
        },
      } as unknown as Response);

      const resMalformedJson = await submitInterestSignup({
        bagId: validBagId,
        email: "user@example.test",
        contactConsent: true,
      });
      expect(resMalformedJson.ok).toBe(false);
      if (!resMalformedJson.ok) {
        expect(resMalformedJson.message).toContain("không đúng định dạng JSON");
      }

      // 5. Reject HTTP 200 when body is non-object (e.g. null, array, string)
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => null,
      } as unknown as Response);

      const resNull = await submitInterestSignup({
        bagId: validBagId,
        email: "user@example.test",
        contactConsent: true,
      });
      expect(resNull.ok).toBe(false);
    });

    it("handles 403 CSRF_REJECTED by refreshing CSRF token and retrying once", async () => {
      vi.spyOn(globalThis, "fetch")
        // 1. Initial CSRF session fetch
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ csrfToken: "expired-csrf" }),
        } as unknown as Response)
        // 2. Initial POST rejected with 403
        .mockResolvedValueOnce({
          ok: false,
          status: 403,
          json: async () => ({ error: { code: "CSRF_REJECTED" } }),
        } as unknown as Response)
        // 3. Retry CSRF session fetch
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ csrfToken: "fresh-csrf" }),
        } as unknown as Response)
        // 4. Retry POST succeeds with 200
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ ok: true }),
        } as unknown as Response);

      const result = await submitInterestSignup({
        bagId: validBagId,
        email: "retry@example.test",
        contactConsent: true,
      });

      expect(result.ok).toBe(true);
      expect(vi.mocked(globalThis.fetch).mock.calls.length).toBe(4);
    });

    it("handles 404 BAG_UNAVAILABLE with actionable message", async () => {
      vi.spyOn(globalThis, "fetch")
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ csrfToken: "valid-csrf" }),
        } as unknown as Response)
        .mockResolvedValueOnce({
          ok: false,
          status: 404,
          json: async () => ({ error: { code: "BAG_UNAVAILABLE" } }),
        } as unknown as Response);

      const result = await submitInterestSignup({
        bagId: validBagId,
        email: "user@example.test",
        contactConsent: true,
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.status).toBe(404);
        expect(result.code).toBe("BAG_UNAVAILABLE");
        expect(result.message).toContain("không còn khả dụng");
      }
    });

    it("handles 429 RATE_LIMITED parsing Retry-After header", async () => {
      const headers = new Headers();
      headers.set("Retry-After", "45");

      vi.spyOn(globalThis, "fetch")
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ csrfToken: "valid-csrf" }),
        } as unknown as Response)
        .mockResolvedValueOnce({
          ok: false,
          status: 429,
          headers,
          json: async () => ({ error: { code: "RATE_LIMITED" } }),
        } as unknown as Response);

      const result = await submitInterestSignup({
        bagId: validBagId,
        email: "user@example.test",
        contactConsent: true,
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.status).toBe(429);
        expect(result.code).toBe("RATE_LIMITED");
        expect(result.retryAfter).toBe(45);
        expect(result.message).toContain("45 giây");
      }
    });

    it("handles 502/503 INTEREST_UNAVAILABLE with retry guidance", async () => {
      vi.spyOn(globalThis, "fetch")
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ csrfToken: "valid-csrf" }),
        } as unknown as Response)
        .mockResolvedValueOnce({
          ok: false,
          status: 502,
          json: async () => ({ error: { code: "INTEREST_UNAVAILABLE" } }),
        } as unknown as Response);

      const result = await submitInterestSignup({
        bagId: validBagId,
        email: "user@example.test",
        contactConsent: true,
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.status).toBe(502);
        expect(result.code).toBe("INTEREST_UNAVAILABLE");
        expect(result.message).toContain("máy chủ đang bận");
      }
    });

    it("handles network failure (TypeError / connection offline)", async () => {
      vi.spyOn(globalThis, "fetch")
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ csrfToken: "valid-csrf" }),
        } as unknown as Response)
        .mockRejectedValueOnce(new TypeError("Failed to fetch"));

      const result = await submitInterestSignup({
        bagId: validBagId,
        email: "user@example.test",
        contactConsent: true,
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.status).toBe(0);
        expect(result.code).toBe("NETWORK_ERROR");
        expect(result.message).toContain("Lỗi kết nối mạng");
      }
    });
  });
});
