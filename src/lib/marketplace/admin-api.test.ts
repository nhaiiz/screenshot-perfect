/**
 * ============================================================================
 * CỨU BỮA TỐI — ADMIN PORTAL LITE API CLIENT TESTS (PR05.4)
 * Comprehensive unit test suite for Admin Operations API client:
 * 1. Board & Summary metrics fetching (GET /api/v2/admin/reservations).
 * 2. Search reservation strictly by body (POST /api/v2/admin/reservations/search).
 * 3. Detail & Append-only History (GET /api/v2/admin/reservations/{id}).
 * 4. Official Pickup Reconciliation (POST /api/v2/admin/reservations/{id}/pickup).
 * 5. Payment Reconciliation (POST /api/v2/admin/reservations/{id}/payment).
 * 6. Store Creation & Editing (POST & PUT /api/v2/admin/stores).
 * 7. Bag Lifecycle Operations (create, publish, intake, stock adjustment).
 * 8. Error Mapping (Vietnamese explanations) & Conflict Codes (409).
 * ============================================================================
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  getAdminReservationsBoard,
  searchAdminReservationByCode,
  getAdminReservationDetail,
  reconcileAdminPickup,
  reconcileAdminPayment,
  createAdminStore,
  editAdminStore,
  createAdminBag,
  publishAdminBag,
  setAdminBagIntake,
  adjustAdminBagStock,
  getAdminStores,
  getAdminBags,
  setAdminStorePublication,
  mapAdminErrorMessage,
} from "./admin-api";
import * as interestApi from "./interest-api";

describe("Admin Portal Lite API Client (PR05.4 Canonical)", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
    interestApi.clearCachedCsrfToken();
    vi.spyOn(interestApi, "fetchCsrfToken").mockResolvedValue("test-admin-csrf-token");
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  describe("1. Board & Summary Metrics (GET /api/v2/admin/reservations)", () => {
    it("fetches reservations board with query filters and returns summary metrics", async () => {
      const mockBoardResponse = {
        items: [
          {
            id: "e3100000-0000-4000-8000-000000000001",
            bagId: "e2100000-0000-4000-8000-000000000001",
            bagTitle: "Túi cơm gia đình",
            storeId: "10000000-0000-4000-8000-000000000001",
            storeName: "Bếp Mâm Nhỏ",
            pickupCode: "CBT-0123456789AB",
            pickupDate: "2026-11-25",
            pickupStartsAt: "2026-11-25T12:00:00Z",
            pickupEndsAt: "2026-11-25T13:00:00Z",
            createdAt: "2026-11-25T11:00:00Z",
            cancelledAt: null,
            quantity: 2,
            committedAmountVnd: 60000,
            reportedAt: "2026-11-25T12:08:00Z",
            status: "confirmed",
            reconciliationState: "pending",
            pickup: { state: "pending", revision: 0, recordedAt: null },
            payment: { state: "pending", revision: 0, recordedAt: null, collectedAmountVnd: null },
          },
        ],
        summary: {
          confirmedReservations: 1,
          reservedQuantity: 2,
          pendingPickupReports: 1,
          officialPickupQuantity: 0,
          cancelledReservations: 0,
          expiredReservations: 2,
          reconciledCollectedVnd: 0,
        },
        pagination: { limit: 20, offset: 0 },
      };

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => mockBoardResponse,
      } as Response);

      const res = await getAdminReservationsBoard({
        pickupDate: "2026-11-25",
        status: "confirmed",
        pendingReports: true,
      });

      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.items.length).toBe(1);
        expect(res.data.summary.confirmedReservations).toBe(1);
        expect(res.data.summary.pendingPickupReports).toBe(1);
        expect(res.data.summary.expiredReservations).toBe(2);
        expect(res.data.summary.reconciledCollectedVnd).toBe(0);
      }

      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("/api/v2/admin/reservations?pickupDate=2026-11-25&status=confirmed&pendingReports=true&limit=20&offset=0"),
        expect.objectContaining({ method: "GET" }),
      );
    });
  });

  describe("2. Search by Pickup Code (POST /api/v2/admin/reservations/search)", () => {
    it("passes CBT pickup code strictly in POST body, never in URL", async () => {
      const mockSearchResponse = {
        reservation: {
          id: "e3100000-0000-4000-8000-000000000001",
          pickupCode: "CBT-0123456789AB",
          status: "confirmed",
        },
      };

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => mockSearchResponse,
      } as Response);

      const res = await searchAdminReservationByCode("cbt-0123456789ab");

      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.reservation?.pickupCode).toBe("CBT-0123456789AB");
      }

      // Ensure exact POST path with NO query strings
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/v2/admin/reservations/search",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ pickupCode: "CBT-0123456789AB" }),
        }),
      );
    });

    it("handles null when reservation is not found", async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ reservation: null }),
      } as Response);

      const res = await searchAdminReservationByCode("CBT-999999999999");
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.reservation).toBeNull();
      }
    });
  });

  describe("3. Detail & History (GET /api/v2/admin/reservations/{id})", () => {
    it("fetches single reservation and append-only audit trail", async () => {
      const mockDetailResponse = {
        reservation: {
          id: "e3100000-0000-4000-8000-000000000001",
          pickupCode: "CBT-0123456789AB",
          reconciliationState: "completed",
        },
        history: [
          {
            kind: "pickup",
            revision: 1,
            actorId: "a1000000-0000-4000-8000-000000000001",
            recordedAt: "2026-11-25T12:15:00Z",
            reason: "Đối chiếu báo cáo quầy",
            evidence: "report",
            state: "confirmed",
            collectedAmountVnd: null,
            committedAmountVnd: 60000,
            previousState: "pending",
            previousCollectedAmountVnd: null,
          },
        ],
      };

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => mockDetailResponse,
      } as Response);

      const res = await getAdminReservationDetail("e3100000-0000-4000-8000-000000000001", 0);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.reservation.id).toBe("e3100000-0000-4000-8000-000000000001");
        expect(res.data.history.length).toBe(1);
        expect(res.data.history[0]?.kind).toBe("pickup");
      }
    });
  });

  describe("4. Official Pickup Reconciliation (POST /pickup)", () => {
    it("submits pickup confirmation with expectedRevision and CSRF", async () => {
      const mockReceipt = {
        kind: "pickup",
        state: "confirmed",
        revision: 1,
        replayed: false,
        recordedAt: "2026-11-25T12:15:00Z",
        committedAmountVnd: 60000,
        collectedAmountVnd: null,
      };

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 201,
        json: async () => mockReceipt,
      } as Response);

      const res = await reconcileAdminPickup("e3100000-0000-4000-8000-000000000001", {
        state: "confirmed",
        expectedRevision: 0,
        evidence: "report",
        reason: "Xác nhận đối chiếu theo báo cáo quầy",
      });

      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.state).toBe("confirmed");
        expect(res.data.revision).toBe(1);
        expect(res.data.replayed).toBe(false);
      }

      expect(global.fetch).toHaveBeenCalledWith(
        "/api/v2/admin/reservations/e3100000-0000-4000-8000-000000000001/pickup",
        expect.objectContaining({
          method: "POST",
          headers: expect.objectContaining({
            "X-CSRF-Token": "test-admin-csrf-token",
            "Idempotency-Key": expect.any(String),
          }),
        }),
      );
    });

    it("surfaces 409 RECONCILIATION_CONFLICT when concurrent change occurred", async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 409,
        json: async () => ({
          error: { code: "RECONCILIATION_CONFLICT", message: "RECONCILIATION_CONFLICT" },
        }),
      } as Response);

      const res = await reconcileAdminPickup("e3100000-0000-4000-8000-000000000001", {
        state: "confirmed",
        expectedRevision: 0,
        evidence: "report",
        reason: "Thử đối chiếu với revision cũ",
      });

      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.status).toBe(409);
        expect(res.code).toBe("RECONCILIATION_CONFLICT");
        expect(res.message).toContain("Xung đột phiên bản");
      }
    });
  });

  describe("5. Payment Reconciliation (POST /payment)", () => {
    it("submits payment reconciliation with integer collectedAmountVnd", async () => {
      const mockPaymentReceipt = {
        kind: "payment",
        state: "reconciled",
        revision: 1,
        replayed: false,
        recordedAt: "2026-11-25T12:16:00Z",
        committedAmountVnd: 60000,
        collectedAmountVnd: 59000,
      };

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 201,
        json: async () => mockPaymentReceipt,
      } as Response);

      const res = await reconcileAdminPayment("e3100000-0000-4000-8000-000000000001", {
        state: "reconciled",
        expectedRevision: 0,
        evidence: "report",
        reason: "Thu thực tế tại quầy 59.000đ",
        collectedAmountVnd: 59000,
      });

      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.collectedAmountVnd).toBe(59000);
        expect(res.data.state).toBe("reconciled");
      }
    });

    it("submits pending payment reconciliation with collectedAmountVnd as null", async () => {
      const mockReceipt = {
        kind: "payment",
        state: "pending",
        revision: 2,
        replayed: false,
        recordedAt: "2026-11-25T12:20:00Z",
        committedAmountVnd: 60000,
        collectedAmountVnd: null,
      };

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 201,
        json: async () => mockReceipt,
      } as Response);

      const res = await reconcileAdminPayment("e3100000-0000-4000-8000-000000000001", {
        state: "pending",
        expectedRevision: 1,
        evidence: "manual",
        reason: "Đưa về pending để đối chiếu lại tiền mặt với quầy",
        collectedAmountVnd: null,
      });

      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.collectedAmountVnd).toBeNull();
        expect(res.data.state).toBe("pending");
      }
    });
  });

  describe("6. Store Management (POST & PUT /stores)", () => {
    it("creates a new partner store with slug and category", async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 201,
        json: async () => ({ id: "10000000-0000-4000-8000-000000000003" }),
      } as Response);

      const res = await createAdminStore({
        slug: "tiem-banh-moi",
        name: "Tiệm Bánh Mới",
        category: "bakery",
        address: "123 Hai Bà Trưng, Quận 1",
      });

      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.id).toBe("10000000-0000-4000-8000-000000000003");
      }
    });

    it("handles 409 STORE_SLUG_CONFLICT gracefully", async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 409,
        json: async () => ({
          error: { code: "STORE_SLUG_CONFLICT" },
        }),
      } as Response);

      const res = await createAdminStore({
        slug: "tiem-banh-moi",
        name: "Tiệm Bánh Mới",
        category: "bakery",
        address: "123 Hai Bà Trưng, Quận 1",
      });

      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe("STORE_SLUG_CONFLICT");
        expect(res.message).toContain("slug");
      }
    });
  });

  describe("7. Bag Lifecycle Operations", () => {
    it("creates draft bag, publishes, updates intake and adjusts stock", async () => {
      // 1. Create Bag
      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id: "e2100000-0000-4000-8000-000000000001" }),
      } as Response);

      const createRes = await createAdminBag({
        id: "e2100000-0000-4000-8000-000000000001",
        storeId: "10000000-0000-4000-8000-000000000001",
        title: "Túi cơm văn phòng",
        minimumValueVnd: 70000,
        unitPriceVnd: 35000,
        stock: 5,
        pickupDate: "2026-11-25",
      });
      expect(createRes.ok).toBe(true);

      // 2. Publish Bag
      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          bagId: "e2100000-0000-4000-8000-000000000001",
          publishedAt: "2026-11-25T10:00:00Z",
          pickupStartsAt: "2026-11-25T12:00:00Z",
          pickupEndsAt: "2026-11-25T13:00:00Z",
          state: "open",
        }),
      } as Response);

      const publishRes = await publishAdminBag("e2100000-0000-4000-8000-000000000001", {
        pickupStartsAt: "2026-11-25T12:00:00Z",
        pickupEndsAt: "2026-11-25T13:00:00Z",
      });
      expect(publishRes.ok).toBe(true);

      // 3. Set Intake
      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          bagId: "e2100000-0000-4000-8000-000000000001",
          state: "paused",
        }),
      } as Response);

      const intakeRes = await setAdminBagIntake("e2100000-0000-4000-8000-000000000001", "paused");
      expect(intakeRes.ok).toBe(true);

      // 4. Adjust Stock (PR05.5 Canonical)
      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ stock: 4, replayed: false }),
      } as Response);

      const customKey = "11111111-2222-4444-8888-999999999999";
      const stockRes = await adjustAdminBagStock("e2100000-0000-4000-8000-000000000001", {
        delta: -1,
        reason: "Kiểm đếm tại quầy hỏng 1 phần",
        idempotencyKey: customKey,
      });

      expect(stockRes.ok).toBe(true);
      if (stockRes.ok) {
        expect(stockRes.data.stock).toBe(4);
        expect(stockRes.data.replayed).toBe(false);
      }

      expect(global.fetch).toHaveBeenCalledWith(
        "/api/v2/admin/bags/e2100000-0000-4000-8000-000000000001/stock",
        expect.objectContaining({
          method: "POST",
          headers: expect.objectContaining({
            "Idempotency-Key": customKey,
          }),
          body: JSON.stringify({
            delta: -1,
            reason: "Kiểm đếm tại quầy hỏng 1 phần",
          }),
        }),
      );
    });

    it("handles replayed stock adjustment response and 409 IDEMPOTENCY_CONFLICT", async () => {
      // 1. Replayed response
      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ stock: 3, replayed: true }),
      } as Response);

      const replayRes = await adjustAdminBagStock("e2100000-0000-4000-8000-000000000001", {
        delta: -1,
        reason: "Lặp lại lệnh cũ",
      });

      expect(replayRes.ok).toBe(true);
      if (replayRes.ok) {
        expect(replayRes.data.replayed).toBe(true);
        expect(replayRes.data.stock).toBe(3);
      }

      // 2. 409 IDEMPOTENCY_CONFLICT
      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 409,
        json: async () => ({
          error: { code: "IDEMPOTENCY_CONFLICT", message: "IDEMPOTENCY_CONFLICT" },
        }),
      } as Response);

      const conflictRes = await adjustAdminBagStock("e2100000-0000-4000-8000-000000000001", {
        delta: -2,
        reason: "Khác payload cùng key",
      });

      expect(conflictRes.ok).toBe(false);
      if (!conflictRes.ok) {
        expect(conflictRes.status).toBe(409);
        expect(conflictRes.code).toBe("IDEMPOTENCY_CONFLICT");
        expect(conflictRes.message).toContain("Khóa trùng lặp");
      }
    });

    it("preserves identical idempotency key on uncertain network retry", async () => {
      const fixedKey = "22222222-3333-4444-8888-000000000000";

      // First call fails with 408 Timeout, automatic retry succeeds with replayed receipt
      global.fetch = vi
        .fn()
        .mockResolvedValueOnce({
          ok: false,
          status: 408,
          json: async () => ({ error: { code: "REQUEST_TIMEOUT" } }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ stock: 5, replayed: true }),
        } as Response);

      const retryRes = await adjustAdminBagStock("e2100000-0000-4000-8000-000000000001", {
        delta: 1,
        reason: "Bù hàng",
        idempotencyKey: fixedKey,
      });

      expect(retryRes.ok).toBe(true);
      if (retryRes.ok) {
        expect(retryRes.data.stock).toBe(5);
        expect(retryRes.data.replayed).toBe(true);
      }

      // Both calls must have used the EXACT same Idempotency-Key
      expect(global.fetch).toHaveBeenCalledTimes(2);
      expect((global.fetch as any).mock.calls[0][1].headers["Idempotency-Key"]).toBe(fixedKey);
      expect((global.fetch as any).mock.calls[1][1].headers["Idempotency-Key"]).toBe(fixedKey);
    });

    it("handles ambiguous HTTP 502/504 upstream error with identical key retry", async () => {
      const fixedKey = "33333333-4444-5555-9999-111111111111";

      global.fetch = vi
        .fn()
        .mockResolvedValueOnce({
          ok: false,
          status: 502,
          json: async () => ({ error: { code: "ADMIN_UNAVAILABLE" } }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ stock: 4, replayed: true }),
        } as Response);

      const retryRes = await adjustAdminBagStock("e2100000-0000-4000-8000-000000000001", {
        delta: -1,
        reason: "Kiểm đếm lại",
        idempotencyKey: fixedKey,
      });

      expect(retryRes.ok).toBe(true);
      if (retryRes.ok) {
        expect(retryRes.data.stock).toBe(4);
        expect(retryRes.data.replayed).toBe(true);
      }

      expect(global.fetch).toHaveBeenCalledTimes(2);
      expect((global.fetch as any).mock.calls[0][1].headers["Idempotency-Key"]).toBe(fixedKey);
      expect((global.fetch as any).mock.calls[1][1].headers["Idempotency-Key"]).toBe(fixedKey);
    });
  });

  describe("8. Error Mapping Helper", () => {
    it("maps all canonical error codes to informative Vietnamese messages", () => {
      expect(mapAdminErrorMessage(409, "PICKUP_REPORT_REQUIRED")).toContain("Cửa hàng chưa gửi báo cáo");
      expect(mapAdminErrorMessage(409, "STOCK_UNAVAILABLE")).toContain("Không thể giảm tồn kho");
      expect(mapAdminErrorMessage(403, "FORBIDDEN")).toContain("admin.operations");
      expect(mapAdminErrorMessage(401, "UNAUTHENTICATED")).toContain("đăng nhập");
      expect(mapAdminErrorMessage(502, "ADMIN_UNAVAILABLE")).toContain("tạm thời gián đoạn");
      expect(mapAdminErrorMessage(409, "PARTNER_PUBLICATION_CONFLICT")).toContain(
        "Trạng thái công bố của đối tác",
      );
    });
  });

  describe("9. V10.2 Partner Publication & Private Admin Catalog", () => {
    it("reads private admin stores and bags with publicationState", async () => {
      global.fetch = vi.fn(async (url: RequestInfo | URL) => {
        const s = String(url);
        if (s.includes("/api/v2/admin/stores")) {
          return new Response(
            JSON.stringify({
              items: [
                {
                  id: "10000000-0000-4000-8000-000000000001",
                  publicationState: "DRAFT",
                  slug: "bep-nhap",
                  name: "Bếp Nháp",
                  address: "Quận 1",
                  category: "rice",
                },
              ],
              pagination: { limit: 20, offset: 0, returned: 1 },
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            items: [
              {
                id: "20000000-0000-4000-8000-000000000001",
                store_id: "10000000-0000-4000-8000-000000000001",
                publicationState: "DRAFT",
                title: "Túi Nháp",
                min_value: 90000,
                rescue_price: 45000,
                stock: 5,
                active_date: "2026-11-26",
                availability: "not_scheduled",
                reservationOpensAt: null,
                reservationClosesAt: null,
                pickupStartsAt: null,
                pickupEndsAt: null,
              },
            ],
            pagination: { limit: 20, offset: 0, returned: 1 },
          }),
          { status: 200 },
        );
      });

      const storesRes = await getAdminStores({ storeId: "10000000-0000-4000-8000-000000000001" });
      expect(storesRes.ok).toBe(true);
      if (storesRes.ok) {
        expect(storesRes.data.items[0]?.publicationState).toBe("DRAFT");
      }

      const bagsRes = await getAdminBags({ storeId: "10000000-0000-4000-8000-000000000001" });
      expect(bagsRes.ok).toBe(true);
      if (bagsRes.ok) {
        expect(bagsRes.data.items[0]?.publicationState).toBe("DRAFT");
        expect(bagsRes.data.items[0]?.rescue_price).toBe(45000);
      }
    });

    it("submits PUT /api/v2/admin/stores/{id}/publication with expectedState/state/reason and handles 409 conflict", async () => {
      global.fetch = vi
        .fn()
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              id: "10000000-0000-4000-8000-000000000001",
              publicationState: "ACTIVE",
            }),
            { status: 200 },
          ),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              error: { code: "PARTNER_PUBLICATION_CONFLICT", message: "Invalid transition" },
            }),
            { status: 409 },
          ),
        );

      const okRes = await setAdminStorePublication("10000000-0000-4000-8000-000000000001", {
        expectedState: "DRAFT",
        state: "ACTIVE",
        reason: "Đã hoàn tất đối soát quầy",
      });
      expect(okRes.ok).toBe(true);
      if (okRes.ok) {
        expect(okRes.data.publicationState).toBe("ACTIVE");
      }

      const conflictRes = await setAdminStorePublication("10000000-0000-4000-8000-000000000001", {
        expectedState: "DRAFT",
        state: "INACTIVE",
        reason: "Thử chuyển sai trạng thái",
      });
      expect(conflictRes.ok).toBe(false);
      if (!conflictRes.ok) {
        expect(conflictRes.status).toBe(409);
        expect(conflictRes.code).toBe("PARTNER_PUBLICATION_CONFLICT");
      }
    });
  });
});
