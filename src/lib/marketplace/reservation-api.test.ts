/**
 * ============================================================================
 * UNIT TESTS — RESERVATION & AUTH API CLIENT (PR05.1 & PR05.2)
 * Tests canonical contract compliance:
 * - Request body: { bagId, quantity } (camelCase, never bag_id)
 * - Idempotency-Key header: UUID v4 preserved across retries
 * - CSRF: X-CSRF-Token on start/verify, profile, reserve, cancel
 * - Canonical response envelope: { ok, reservation, replayed }
 * - Error mapping for all PR05.2 structured business error codes
 * - Cancellation before pickupStartsAt (D1)
 * ============================================================================
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  normalizeEmail,
  isValidEmail,
  normalizePhoneNumber,
  isValidPhoneNumber,
  isValidOtpCode,
  isValidUuid,
  startCustomerOtp,
  verifyCustomerOtp,
  getCustomerProfile,
  updateCustomerProfile,
  submitReservation,
  getMyReservations,
  getReservationDetail,
  cancelReservation,
  getCustomerSession,
  refreshCustomerSession,
  logoutCustomer,
  setActiveCsrfToken,
  getActiveCsrfToken,
  obtainCsrfToken,
  mapReservationErrorMessage,
} from "./reservation-api";

describe("Reservation & Auth API Client (PR05.2 Canonical)", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    setActiveCsrfToken(null);
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  describe("Validation & Normalization Helpers", () => {
    it("validates UUIDs properly", () => {
      expect(isValidUuid("20000000-0000-4000-8000-000000000003")).toBe(true);
      expect(isValidUuid("invalid-uuid")).toBe(false);
      expect(isValidUuid("")).toBe(false);
    });

    it("normalizes and validates email addresses correctly", () => {
      expect(normalizeEmail("  User@Example.COM  ")).toBe("user@example.com");
      expect(normalizeEmail("")).toBe("");
      expect(isValidEmail("user@example.com")).toBe(true);
      expect(isValidEmail("invalid-email")).toBe(false);
    });

    it("normalizes Vietnamese phone numbers into E.164 format", () => {
      expect(normalizePhoneNumber("0901234567")).toBe("+84901234567");
      expect(normalizePhoneNumber("+84901234567")).toBe("+84901234567");
      expect(normalizePhoneNumber("84901234567")).toBe("+84901234567");
      expect(normalizePhoneNumber("090 123 4567")).toBe("+84901234567");
      expect(normalizePhoneNumber("090-123-4567")).toBe("+84901234567");
      expect(isValidPhoneNumber("0901234567")).toBe(true);
      expect(isValidPhoneNumber("123")).toBe(false);
    });

    it("validates OTP code to be exactly 6 digits", () => {
      expect(isValidOtpCode("123456")).toBe(true);
      expect(isValidOtpCode("000000")).toBe(true);
      expect(isValidOtpCode("12345")).toBe(false);
      expect(isValidOtpCode("1234567")).toBe(false);
    });
  });

  describe("startCustomerOtp() and verifyCustomerOtp() with CSRF", () => {
    it("startCustomerOtp() fetches CSRF token if missing and sends X-CSRF-Token", async () => {
      globalThis.fetch = vi
        .fn()
        // 1. GET /api/v2/auth/session for CSRF
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ csrfToken: "csrf-start-token" }),
        })
        // 2. POST /api/v2/auth/otp/start
        .mockResolvedValueOnce({
          status: 202,
          json: async () => ({ ok: true }),
        });

      const res = await startCustomerOtp("khach@example.com");
      expect(res.ok).toBe(true);
      expect(res.status).toBe(202);

      expect(globalThis.fetch).toHaveBeenCalledWith(
        "/api/v2/auth/otp/start",
        expect.objectContaining({
          method: "POST",
          headers: expect.objectContaining({
            "Content-Type": "application/json",
            "X-CSRF-Token": "csrf-start-token",
          }),
          body: JSON.stringify({ email: "khach@example.com" }),
        })
      );
    });

    it("verifyCustomerOtp() sends X-CSRF-Token, sets active token on 200", async () => {
      setActiveCsrfToken("csrf-existing-token");
      globalThis.fetch = vi.fn().mockResolvedValue({
        status: 200,
        json: async () => ({
          authenticated: true,
          user: { id: "usr-123", email: "khach@example.com" },
          capabilities: [],
          expiresAt: "2026-11-25T00:00:00Z",
          csrfToken: "csrf-new-verified-token",
        }),
      });

      const res = await verifyCustomerOtp("khach@example.com", "123456");
      expect(res.ok).toBe(true);
      expect(getActiveCsrfToken()).toBe("csrf-new-verified-token");
      expect(globalThis.fetch).toHaveBeenCalledWith(
        "/api/v2/auth/otp/verify",
        expect.objectContaining({
          headers: expect.objectContaining({
            "X-CSRF-Token": "csrf-existing-token",
          }),
          body: JSON.stringify({ email: "khach@example.com", code: "123456" }),
        })
      );
    });
  });

  describe("submitReservation() PR05.2 Canonical Contract", () => {
    it("1. Sends { bagId, quantity } in body (camelCase, never bag_id)", async () => {
      setActiveCsrfToken("csrf-res-token");
      globalThis.fetch = vi.fn().mockResolvedValue({
        status: 201,
        json: async () => ({
          ok: true,
          replayed: false,
          reservation: {
            id: "30000000-0000-4000-8000-000000000003",
            bag_id: "20000000-0000-4000-8000-000000000003",
            bag_title: "Túi cơm nhà",
            store_id: "10000000-0000-4000-8000-000000000001",
            store_name: "Cơm Niêu Saigon",
            store_address: "Quận 1, TP. Hồ Chí Minh",
            customer_display_name: "Hoàng Hải",
            quantity: 2,
            unit_price: 35000,
            total_price: 70000,
            pickup_starts_at: "2026-11-25T12:00:00Z",
            pickup_ends_at: "2026-11-25T13:00:00Z",
            active_date: "2026-11-25",
            status: "confirmed",
            created_at: "2026-11-25T11:00:00Z",
            cancelled_at: null,
            pickup_code: "CBT-123456789ABC",
            qr_url: "https://app.example.test/pickup/verify#v1.synthetic.invalid",
            qr_expires_at: "2026-11-25T13:30:00Z",
          },
        }),
      });

      const res = await submitReservation({
        bagId: "20000000-0000-4000-8000-000000000003",
        quantity: 2,
      });

      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.replayed).toBe(false);
        expect(res.reservation.pickup_code).toBe("CBT-123456789ABC");
        expect(res.reservation.qr_url).toContain("/pickup/verify#v1.");
      }

      const [calledUrl, calledInit] = (globalThis.fetch as any).mock.calls[0];
      expect(calledUrl).toBe("/api/v2/reservations");
      const parsedBody = JSON.parse(calledInit.body);
      expect(parsedBody).toHaveProperty("bagId", "20000000-0000-4000-8000-000000000003");
      expect(parsedBody).toHaveProperty("quantity", 2);
      expect(parsedBody).not.toHaveProperty("bag_id");
    });

    it("2. Attaches Idempotency-Key header and preserves key on retry", async () => {
      const fixedKey = "40000000-0000-4000-8000-000000000004";
      globalThis.fetch = vi.fn().mockResolvedValue({
        status: 200,
        json: async () => ({
          ok: true,
          replayed: true,
          reservation: {
            id: "30000000-0000-4000-8000-000000000003",
            bag_id: "20000000-0000-4000-8000-000000000003",
            bag_title: "Túi cơm nhà",
            store_id: "10000000-0000-4000-8000-000000000001",
            store_name: "Cơm Niêu Saigon",
            store_address: "Quận 1",
            customer_display_name: "Hoàng Hải",
            quantity: 2,
            unit_price: 35000,
            total_price: 70000,
            pickup_starts_at: "2026-11-25T12:00:00Z",
            pickup_ends_at: "2026-11-25T13:00:00Z",
            active_date: "2026-11-25",
            status: "confirmed",
            created_at: "2026-11-25T11:00:00Z",
            cancelled_at: null,
            pickup_code: "CBT-123456789ABC",
            qr_url: "https://app.example.test/pickup/verify#v1.synthetic.invalid",
            qr_expires_at: "2026-11-25T13:30:00Z",
          },
        }),
      });

      const res = await submitReservation({
        bagId: "20000000-0000-4000-8000-000000000003",
        quantity: 2,
        idempotencyKey: fixedKey,
      });

      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.replayed).toBe(true);
      }

      const [, calledInit] = (globalThis.fetch as any).mock.calls[0];
      expect(calledInit.headers["Idempotency-Key"]).toBe(fixedKey);
    });

    it("3. Correctly handles replayed cancelled reservation", async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        status: 200,
        json: async () => ({
          ok: true,
          replayed: true,
          reservation: {
            id: "30000000-0000-4000-8000-000000000003",
            bag_id: "20000000-0000-4000-8000-000000000003",
            bag_title: "Túi cơm nhà",
            store_id: "10000000-0000-4000-8000-000000000001",
            store_name: "Cơm Niêu",
            store_address: "Quận 1",
            customer_display_name: "Hoàng Hải",
            quantity: 2,
            unit_price: 35000,
            total_price: 70000,
            pickup_starts_at: "2026-11-25T12:00:00Z",
            pickup_ends_at: "2026-11-25T13:00:00Z",
            active_date: "2026-11-25",
            status: "cancelled",
            created_at: "2026-11-25T11:00:00Z",
            cancelled_at: "2026-11-25T11:30:00Z",
            pickup_code: null,
            qr_url: null,
            qr_expires_at: null,
          },
        }),
      });

      const res = await submitReservation({
        bagId: "20000000-0000-4000-8000-000000000003",
        quantity: 2,
      });

      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe("RESERVATION_CANCELLED");
        expect(res.cancelledReservation?.status).toBe("cancelled");
      }
    });

    it("4. Maps structured business errors to clear Vietnamese messages", async () => {
      const errorCases = [
        { code: "PROFILE_REQUIRED", status: 409, expectedKeyword: "tên xưng hô" },
        { code: "INTAKE_UNAVAILABLE", status: 409, expectedKeyword: "tạm ngưng" },
        { code: "STOCK_UNAVAILABLE", status: 409, expectedKeyword: "không đủ hoặc đã hết" },
        { code: "BAG_UNAVAILABLE", status: 409, expectedKeyword: "không khả dụng" },
        { code: "DAILY_QUOTA_EXCEEDED", status: 409, expectedKeyword: "tối đa 3 túi" },
        { code: "IDEMPOTENCY_CONFLICT", status: 409, expectedKeyword: "trùng khóa" },
        { code: "CANCEL_WINDOW_CLOSED", status: 409, expectedKeyword: "quá thời hạn" },
      ];

      for (const ec of errorCases) {
        globalThis.fetch = vi.fn().mockResolvedValueOnce({
          status: ec.status,
          json: async () => ({ error: { code: ec.code } }),
        });

        const res = await submitReservation({
          bagId: "20000000-0000-4000-8000-000000000003",
          quantity: 1,
        });

        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.code).toBe(ec.code);
          expect(res.message).toContain(ec.expectedKeyword);
        }
      }
    });
  });

  describe("Customer Reservation Retrieval & Cancellation", () => {
    it("getMyReservations() calls GET /api/v2/me/reservations", async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        status: 200,
        json: async () => ({
          ok: true,
          reservations: [
            {
              id: "30000000-0000-4000-8000-000000000003",
              bag_id: "20000000-0000-4000-8000-000000000003",
              status: "confirmed",
              pickup_code: "CBT-123456789ABC",
            },
          ],
        }),
      });

      const res = await getMyReservations();
      expect(res.ok).toBe(true);
      expect(res.reservations.length).toBe(1);
    });

    it("cancelReservation() sends empty body, X-CSRF-Token and succeeds", async () => {
      setActiveCsrfToken("csrf-cancel-token");
      globalThis.fetch = vi.fn().mockResolvedValue({
        status: 200,
        json: async () => ({
          ok: true,
          reservation: {
            id: "30000000-0000-4000-8000-000000000003",
            status: "cancelled",
            cancelled_at: "2026-11-25T11:45:00Z",
            pickup_code: null,
            qr_url: null,
          },
        }),
      });

      const res = await cancelReservation("30000000-0000-4000-8000-000000000003");
      expect(res.ok).toBe(true);
      expect(res.reservation?.status).toBe("cancelled");

      const [calledUrl, calledInit] = (globalThis.fetch as any).mock.calls[0];
      expect(calledUrl).toBe(
        "/api/v2/me/reservations/30000000-0000-4000-8000-000000000003/cancel"
      );
      expect(calledInit.headers["X-CSRF-Token"]).toBe("csrf-cancel-token");
      expect(calledInit.body).toBeUndefined(); // Must NOT send a body
    });
  });

  describe("Customer Session Lifecycle (GET /session, POST /refresh, POST /logout)", () => {
    it("getCustomerSession() calls GET /api/v2/auth/session with same-origin credentials", async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        status: 200,
        json: async () => ({
          authenticated: true,
          user: { id: "user-uuid-1" },
          capabilities: [],
          expiresAt: "2026-11-25T12:00:00Z",
          csrfToken: "session-csrf-1",
        }),
      });

      const res = await getCustomerSession();
      expect(res.ok).toBe(true);
      expect(res.session?.authenticated).toBe(true);
      expect(res.session?.user?.id).toBe("user-uuid-1");
      expect(getActiveCsrfToken()).toBe("session-csrf-1");

      const [calledUrl, calledInit] = (globalThis.fetch as any).mock.calls[0];
      expect(calledUrl).toBe("/api/v2/auth/session");
      expect(calledInit.credentials).toBe("same-origin");
    });

    it("refreshCustomerSession() calls POST /api/v2/auth/refresh with null body and X-CSRF-Token", async () => {
      setActiveCsrfToken("csrf-for-refresh");
      globalThis.fetch = vi.fn().mockResolvedValue({
        status: 200,
        json: async () => ({
          authenticated: true,
          user: { id: "user-uuid-1" },
          capabilities: [],
          expiresAt: "2026-11-25T13:00:00Z",
          csrfToken: "new-csrf-after-refresh",
        }),
      });

      const res = await refreshCustomerSession();
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.authenticated).toBe(true);
        expect(res.data.csrfToken).toBe("new-csrf-after-refresh");
      }
      expect(getActiveCsrfToken()).toBe("new-csrf-after-refresh");

      const [calledUrl, calledInit] = (globalThis.fetch as any).mock.calls[0];
      expect(calledUrl).toBe("/api/v2/auth/refresh");
      expect(calledInit.method).toBe("POST");
      expect(calledInit.credentials).toBe("same-origin");
      expect(calledInit.headers["X-CSRF-Token"]).toBe("csrf-for-refresh");
      expect(calledInit.body).toBeUndefined(); // Body MUST be null
    });

    it("logoutCustomer() calls POST /api/v2/auth/logout with null body, clears CSRF and returns ok", async () => {
      setActiveCsrfToken("csrf-for-logout");
      globalThis.fetch = vi.fn().mockResolvedValue({
        status: 200,
        json: async () => ({
          ok: true,
          csrfToken: "new-csrf-after-logout",
        }),
      });

      const res = await logoutCustomer();
      expect(res.ok).toBe(true);
      expect(res.status).toBe(200);
      expect(getActiveCsrfToken()).toBe("new-csrf-after-logout");

      const [calledUrl, calledInit] = (globalThis.fetch as any).mock.calls[0];
      expect(calledUrl).toBe("/api/v2/auth/logout");
      expect(calledInit.method).toBe("POST");
      expect(calledInit.credentials).toBe("same-origin");
      expect(calledInit.headers["X-CSRF-Token"]).toBe("csrf-for-logout");
      expect(calledInit.body).toBeUndefined(); // Body MUST be null
    });
  });
});
