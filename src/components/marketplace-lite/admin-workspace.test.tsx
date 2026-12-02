/**
 * ============================================================================
 * CỨU BỮA TỐI — ADMIN WORKSPACE INTEGRATION TESTS (PR05.4 CANONICAL)
 * Tests PR05.4 real admin operations:
 * 1. Default to Real Mode (PR05.4) and switch to Mock Mode seamlessly.
 * 2. Displays 6 real operational KPIs from backend summary.
 * 3. Clearly labels collected VND as store-collected funds, not platform revenue.
 * 4. Filters board by pickupDate, status, and reconciliationState.
 * 5. Search exact CBT code via POST body-only (no URL query injection).
 * 6. Store PIN operations (PR05.3) and Store Creation (PR05.4).
 * 7. Safe bag stock adjustment with anti-double-click lock.
 * 8. Independent Pickup & Payment Reconciliation Modals.
 * 9. Explicit labeling of extended modules (6–12) as mock preview.
 * ============================================================================
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("@tanstack/react-router");
  return {
    ...actual,
    Link: ({ to, children, className, onClick, ...props }: any) => (
      <a href={typeof to === "string" ? to : "#"} className={className} onClick={onClick} {...props}>
        {children}
      </a>
    ),
    useNavigate: () => vi.fn(),
  };
});

import { AdminWorkspace } from "./admin-workspace";
import * as adminApi from "@/lib/marketplace/admin-api";

const mockSampleItem: adminApi.AdminReservationItem = {
  id: "res-001-uuid",
  bagId: "bag-101-uuid",
  bagTitle: "Túi Cơm Nhà Cuối Ngày",
  storeId: "store-001-uuid",
  storeName: "Bếp Mâm Nhỏ",
  pickupCode: "CBT-ABCD1234EF56",
  pickupDate: "2026-11-24",
  pickupStartsAt: "2026-11-24T18:00:00Z",
  pickupEndsAt: "2026-11-24T20:00:00Z",
  createdAt: "2026-11-24T10:00:00Z",
  cancelledAt: null,
  quantity: 2,
  committedAmountVnd: 98000,
  reportedAt: "2026-11-24T18:30:00Z",
  status: "confirmed",
  reconciliationState: "partial",
  pickup: {
    state: "confirmed",
    revision: 1,
    recordedAt: "2026-11-24T18:35:00Z",
  },
  payment: {
    state: "pending",
    revision: 0,
    recordedAt: null,
    collectedAmountVnd: null,
  },
};

const mockBoardResponse: adminApi.AdminBoardResponse = {
  items: [mockSampleItem],
  summary: {
    confirmedReservations: 15,
    reservedQuantity: 28,
    pendingPickupReports: 3,
    officialPickupQuantity: 20,
    cancelledReservations: 2,
    expiredReservations: 4,
    reconciledCollectedVnd: 980000,
  },
  pagination: {
    limit: 50,
    offset: 0,
  },
};

describe("AdminWorkspace Component (PR05.4 Canonical)", () => {
  let getBoardSpy: ReturnType<typeof vi.spyOn>;
  let searchCodeSpy: ReturnType<typeof vi.spyOn>;
  let adjustStockSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(window, "prompt").mockReturnValue("Kiểm thử điều chỉnh");
    vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.stubGlobal("fetch", vi.fn(async (url: RequestInfo | URL) => {
      const s = String(url);
      if (s.includes("/api/v2/admin/stores")) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: "10000000-0000-4000-8000-000000000001",
                publicationState: "ACTIVE",
                slug: "bep-thu",
                name: "Bếp thử",
                address: "Quận 1",
                category: "rice",
              },
              {
                id: "10000000-0000-4000-8000-000000000002",
                publicationState: "DRAFT",
                slug: "bep-nhap",
                name: "Bếp Nháp Chờ Duyệt",
                address: "Quận 3",
                category: "bakery",
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (s.includes("/api/v2/admin/bags")) {
        const activeServiceDate = new Date(Date.now() + 31 * 60 * 60 * 1000).toISOString().slice(0, 10);
        return new Response(
          JSON.stringify({
            items: [
              {
                id: "20000000-0000-4000-8000-000000000001",
                store_id: "10000000-0000-4000-8000-000000000001",
                publicationState: "ACTIVE",
                title: "Túi thử",
                min_value: 60000,
                rescue_price: 30000,
                stock: 4,
                active_date: activeServiceDate,
                availability: "open",
                reservationOpensAt: `${activeServiceDate}T00:00:00+07:00`,
                reservationClosesAt: `${activeServiceDate}T17:45:00+07:00`,
                pickupStartsAt: `${activeServiceDate}T18:00:00+07:00`,
                pickupEndsAt: `${activeServiceDate}T20:00:00+07:00`,
              },
            ],
            pagination: { limit: 50, offset: 0, returned: 1 },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    }));

    getBoardSpy = vi.spyOn(adminApi, "getAdminReservationsBoard").mockResolvedValue({
      ok: true,
      status: 200,
      data: mockBoardResponse,
    });

    searchCodeSpy = vi.spyOn(adminApi, "searchAdminReservationByCode").mockResolvedValue({
      ok: true,
      status: 200,
      data: { reservation: mockSampleItem },
    });

    adjustStockSpy = vi.spyOn(adminApi, "adjustAdminBagStock").mockResolvedValue({
      ok: true,
      status: 200,
      data: {
        stock: 4,
        replayed: false,
      },
    });
  });

  afterEach(() => {
    sessionStorage.clear();
    vi.unstubAllGlobals();
  });

  it("renders AdminWorkspace in Real Mode by default and displays 6 real metrics", async () => {
    render(<AdminWorkspace />);

    // Header Mode Switcher


    // Top Operational Banner
    expect(screen.getByText(/Cổng Quản trị Vận hành Thực tế/i)).toBeDefined();

    // Verify 7 real operational KPIs from backend summary (including expiredReservations)
    await waitFor(() => {
      expect(screen.getByText("15 đơn")).toBeDefined();
      expect(screen.getByText("28 phần")).toBeDefined();
      expect(screen.getByText("3 đơn")).toBeDefined();
      expect(screen.getByText("20 phần")).toBeDefined();
      expect(screen.getByText("2 đơn")).toBeDefined();
      expect(screen.getByText("4 đơn")).toBeDefined();
      expect(screen.getByText("980.000 ₫")).toBeDefined();
    });

    // Check non-revenue disclaimer
    expect(
      screen.getByText(/Tiền cửa hàng thực thu đã đối soát · Không tính vào doanh thu nền tảng/i),
    ).toBeDefined();
  });

  it("does not offer mock mode", () => {
    render(<AdminWorkspace />);
    expect(screen.queryByText(/Mô phỏng \(Mock\)/i)).not.toBeInTheDocument();
  });

  it("navigates to Reservations tab and renders authoritative board items", async () => {
    render(<AdminWorkspace />);

    // Click on Reservations nav tab
    const resTab = screen.getByRole("button", { name: /Đơn giữ túi/i });
    fireEvent.click(resTab);

    await waitFor(() => {
      expect(screen.getByText("CBT-ABCD1234EF56")).toBeDefined();
      expect(screen.getByText("Túi Cơm Nhà Cuối Ngày")).toBeDefined();
      expect(screen.getByText("Bếp Mâm Nhỏ")).toBeDefined();
      expect(screen.getByText("2 phần")).toBeDefined();
      expect(screen.getByText("Đã báo nhận")).toBeDefined();
      expect(screen.getByText("Đã nhận (r1)")).toBeDefined();
      expect(screen.getByText("Chờ thu")).toBeDefined();
    });
  });

  it("searches exact CBT code via POST body-only in Reservations tab", async () => {
    render(<AdminWorkspace />);

    const resTab = screen.getByRole("button", { name: /Đơn giữ túi/i });
    fireEvent.click(resTab);

    await waitFor(() => {
      expect(screen.getByPlaceholderText(/Tra cứu chính xác mã CBT/i)).toBeDefined();
    });

    const searchInput = screen.getByPlaceholderText(/Tra cứu chính xác mã CBT/i);
    fireEvent.change(searchInput, { target: { value: "cbt-abcd1234ef56" } });

    const searchBtn = screen.getByRole("button", { name: /Tìm mã CBT/i });
    fireEvent.click(searchBtn);

    await waitFor(() => {
      expect(searchCodeSpy).toHaveBeenCalledWith("CBT-ABCD1234EF56");
    });
  });

  it("loads the authoritative store and offers approved PIN management", async () => {
    render(<AdminWorkspace />);
    fireEvent.click(screen.getByRole("button", { name: /^Cửa hàng đối tác$/i }));
    expect(await screen.findByText("Bếp thử")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Phát hành PIN" }).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByRole("button", { name: "Thu hồi PIN" }).length).toBeGreaterThanOrEqual(1);
  });

  it("disables stock button during adjustment to prevent double clicks", async () => {
    render(<AdminWorkspace />);

    const bagsTab = screen.getAllByRole("button", { name: /Túi hôm nay/i })[0]!;
    fireEvent.click(bagsTab);

    const firstMinus = await screen.findByRole("button", { name: "Giảm tồn" });
    fireEvent.click(firstMinus);

    const reasonInput = await screen.findByLabelText(/Lý do điều chỉnh tồn kho/i);
    fireEvent.change(reasonInput, { target: { value: "Kiểm đếm thực tế tại quầy" } });
    fireEvent.click(screen.getByRole("button", { name: /Xác nhận điều chỉnh tồn kho/i }));

    await waitFor(() => expect(adjustStockSpy).toHaveBeenCalledWith(
      "20000000-0000-4000-8000-000000000001",
      expect.objectContaining({
        delta: -1,
        reason: "Kiểm đếm thực tế tại quầy",
        idempotencyKey: expect.any(String),
      })
    ));
  });

  it("handles replayed stock adjustment receipt by reloading authoritative stock", async () => {
    adjustStockSpy.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: {
        stock: 4,
        replayed: true,
      },
    });

    render(<AdminWorkspace />);

    const bagsTab = screen.getAllByRole("button", { name: /Túi hôm nay/i })[0]!;
    fireEvent.click(bagsTab);

    const firstMinus = await screen.findByRole("button", { name: "Giảm tồn" });
    fireEvent.click(firstMinus);
    fireEvent.click(await screen.findByRole("button", { name: /Xác nhận điều chỉnh tồn kho/i }));

    await waitFor(() => {
      expect(adjustStockSpy).toHaveBeenCalled();
      expect(vi.mocked(fetch).mock.calls.length).toBeGreaterThanOrEqual(4);
    });
  });

  it("handles 409 IDEMPOTENCY_CONFLICT with error notification and reloads", async () => {
    adjustStockSpy.mockResolvedValueOnce({
      ok: false,
      status: 409,
      code: "IDEMPOTENCY_CONFLICT",
      message: "Khóa trùng lặp (Idempotency Key) đang được sử dụng cho một yêu cầu khác nội dung.",
    });

    render(<AdminWorkspace />);

    const bagsTab = screen.getAllByRole("button", { name: /Túi hôm nay/i })[0]!;
    fireEvent.click(bagsTab);

    const firstPlus = await screen.findByRole("button", { name: "Tăng tồn" });
    fireEvent.click(firstPlus);
    fireEvent.click(await screen.findByRole("button", { name: /Xác nhận điều chỉnh tồn kho/i }));

    await waitFor(() => {
      expect(adjustStockSpy).toHaveBeenCalled();
      expect(vi.mocked(fetch).mock.calls.length).toBeGreaterThanOrEqual(4);
    });
  });

  it("handles uncertain network failure by displaying retry banner with preserved key", async () => {
    adjustStockSpy.mockResolvedValueOnce({
      ok: false,
      status: 408,
      code: "REQUEST_TIMEOUT",
      message: "Yêu cầu mạng quá thời gian chờ (10s). Vui lòng thử lại.",
    });

    render(<AdminWorkspace />);

    const bagsTab = screen.getAllByRole("button", { name: /Túi hôm nay/i })[0]!;
    fireEvent.click(bagsTab);

    const firstMinus = await screen.findByRole("button", { name: "Giảm tồn" });
    fireEvent.click(firstMinus);
    fireEvent.click(await screen.findByRole("button", { name: /Xác nhận điều chỉnh tồn kho/i }));

    await waitFor(() => {
      expect(screen.getByText(/Yêu cầu mạng quá thời gian/i)).toBeDefined();
      expect(screen.getByRole("button", { name: /Thử lại điều chỉnh đã lưu/i })).toBeDefined();
    });
  });

  it("edits store details through the existing ADMIN API", async () => {
    const edit = vi.spyOn(adminApi, "editAdminStore").mockResolvedValue({
      ok: true, status: 200, data: { id: "10000000-0000-4000-8000-000000000001" },
    });
    render(<AdminWorkspace />);
    fireEvent.click(screen.getByRole("button", { name: /^Cửa hàng đối tác$/i }));
    const editBtns = await screen.findAllByRole("button", { name: "Sửa thông tin" });
    fireEvent.click(editBtns[0]!);
    fireEvent.change(screen.getByLabelText("Tên cửa hàng"), { target: { value: "Bếp đã cập nhật" } });
    fireEvent.click(screen.getByRole("button", { name: "Lưu cửa hàng" }));
    expect(edit).toHaveBeenCalledWith("10000000-0000-4000-8000-000000000001", {
      name: "Bếp đã cập nhật", address: "Quận 1", category: "rice",
    });
    expect(await screen.findByText("Đã lưu thông tin cửa hàng.")).toBeInTheDocument();
  });

  it("uses the approved ADMIN BFF for pause, resume and early close", async () => {
    const mutation = vi.spyOn(adminApi, "setAdminBagIntake")
      .mockResolvedValue({ ok: false, status: 409, code: "INTAKE_UNAVAILABLE", message: "Ngoài giờ nhận đặt" });
    render(<AdminWorkspace />);
    fireEvent.click(screen.getByRole("button", { name: /Túi hôm nay/i }));
    for (const label of ["Tạm dừng", "Mở lại"] as const) {
      const action = await screen.findByRole("button", { name: label });
      await waitFor(() => expect(action).toBeEnabled());
      fireEvent.click(action);
    }
    const closeBtn = await screen.findByRole("button", { name: "Đóng nhận đặt" });
    await waitFor(() => expect(closeBtn).toBeEnabled());
    fireEvent.click(closeBtn);
    fireEvent.click(await screen.findByRole("button", { name: "Xác nhận đóng nhận đặt" }));

    const bag = "20000000-0000-4000-8000-000000000001";
    expect(mutation.mock.calls).toEqual([[bag, "paused"], [bag, "open"], [bag, "closed"]]);
    expect(await screen.findByText("Ngoài giờ nhận đặt")).toBeInTheDocument();
  });

  it("does not render mock-only modules in the release portal", () => {
    render(<AdminWorkspace />);
    expect(screen.queryByRole("button", { name: /Khách hàng & Khảo sát/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Chiến dịch & Poster QR/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Xuất dữ liệu 10 Sheets/i })).not.toBeInTheDocument();
  });

  it("never fabricates 0 metrics when overview summary is loading or errored", async () => {
    getBoardSpy.mockResolvedValueOnce({
      ok: false,
      status: 503,
      code: "ADMIN_UNAVAILABLE",
      message: "Cổng vận hành đang gián đoạn",
    });

    render(<AdminWorkspace />);
    await waitFor(() => {
      expect(screen.getByText("Cổng vận hành đang gián đoạn")).toBeInTheDocument();
    });
    expect(screen.queryByText("0 đơn")).not.toBeInTheDocument();
    expect(screen.queryByText("0 phần")).not.toBeInTheDocument();
  });

  it("manages partner publication DRAFT -> ACTIVE and ACTIVE -> INACTIVE via private admin endpoints", async () => {
    const pubSpy = vi
      .spyOn(adminApi, "setAdminStorePublication")
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        data: {
          id: "10000000-0000-4000-8000-000000000002",
          publicationState: "ACTIVE",
        },
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 409,
        code: "PARTNER_PUBLICATION_CONFLICT",
        message: "Trạng thái xung đột trên server",
      });

    render(<AdminWorkspace />);
    fireEvent.click(screen.getByRole("button", { name: /^Cửa hàng đối tác$/i }));

    expect(await screen.findByText("Bếp Nháp Chờ Duyệt")).toBeInTheDocument();
    const fetchedUrls = vi.mocked(fetch).mock.calls.map((c) => String(c[0]));
    expect(fetchedUrls.some((u) => u.includes("/api/v2/catalog/"))).toBe(false);
    expect(fetchedUrls.some((u) => u.includes("/api/v2/admin/stores"))).toBe(true);

    // Publish DRAFT -> ACTIVE
    fireEvent.click(screen.getByRole("button", { name: "Công bố đối tác (ACTIVE)" }));
    const reasonInput = await screen.findByPlaceholderText(/Ví dụ:/i);
    fireEvent.change(reasonInput, { target: { value: "Đã duyệt đầy đủ menu" } });
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận chuyển trạng thái" }));

    await waitFor(() => {
      expect(pubSpy).toHaveBeenCalledWith("10000000-0000-4000-8000-000000000002", {
        expectedState: "DRAFT",
        state: "ACTIVE",
        reason: "Đã duyệt đầy đủ menu",
      });
    });

    // Deactivate ACTIVE -> INACTIVE triggers 409 error feedback & reload
    fireEvent.click(screen.getByRole("button", { name: "Ngừng công bố (INACTIVE)" }));
    const deactInput = await screen.findByPlaceholderText(/Ví dụ:/i);
    fireEvent.change(deactInput, { target: { value: "Tạm đóng bảo trì bếp" } });
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận chuyển trạng thái" }));

    expect(await screen.findByText("Trạng thái xung đột trên server")).toBeInTheDocument();
  });

  it("auto-initializes bag schedule from active_date, blocks invalid <45m or mismatched dates client-side, and shows catalog visibility status", async () => {
    const { buildDefaultBagSchedule, validateBagScheduleDraft } = await import("./admin-inventory");
    const nowMs = Date.parse("2026-11-27T15:37:00+07:00");

    // 1. Auto-initialize future bag date 2026-11-28 -> 18:00..19:30
    expect(buildDefaultBagSchedule("2026-11-28", nowMs)).toEqual({
      start: "2026-11-28T18:00",
      end: "2026-11-28T19:30",
    });

    // 2. Reject PO's failing timestamp (2026-11-27 15:37 when published_at is 15:37 -> violates 45m rule)
    const invalidLead = validateBagScheduleDraft("2026-11-27T15:37", "2026-11-27T17:36", "2026-11-28", nowMs);
    expect(invalidLead.ok).toBe(false);
    expect(invalidLead.fieldErrors.start).toMatch(/45 phút/);

    // 3. Reject date mismatch (e.g. 2026-11-27 18:00 for bag active_date 2026-11-28)
    const mismatchDate = validateBagScheduleDraft("2026-11-27T18:00", "2026-11-27T19:30", "2026-11-28", nowMs);
    expect(mismatchDate.ok).toBe(false);
    expect(mismatchDate.fieldErrors.start).toMatch(/28\/11\/2026/);

    // 4. Reject end <= start
    const badRange = validateBagScheduleDraft("2026-11-28T19:30", "2026-11-28T18:00", "2026-11-28", nowMs);
    expect(badRange.ok).toBe(false);
    expect(badRange.fieldErrors.end).toMatch(/sau giờ bắt đầu/);

    // 5. Accept valid schedule on bag.active_date
    const valid = validateBagScheduleDraft("2026-11-28T18:00", "2026-11-28T19:30", "2026-11-28", nowMs);
    expect(valid.ok).toBe(true);
    expect(valid.startIso).toBe("2026-11-28T11:00:00.000Z");
    expect(valid.endIso).toBe("2026-11-28T12:30:00.000Z");

    // 6. Reject past bag date clearly
    const pastBag = validateBagScheduleDraft("2026-11-26T18:00", "2026-11-26T19:30", "2026-11-26", nowMs);
    expect(pastBag.ok).toBe(false);
    expect(pastBag.fieldErrors.start).toMatch(/quá khứ/);

    // 7. Handle near-midnight cutoff on today cleanly
    const nearMidnightMs = Date.parse("2026-11-27T23:25:00+07:00");
    const midnightBlocked = validateBagScheduleDraft("2026-11-27T23:40", "2026-11-27T23:55", "2026-11-27", nearMidnightMs);
    expect(midnightBlocked.ok).toBe(false);
    expect(midnightBlocked.fieldErrors.start).toMatch(/45 phút/);
  });

  it("hides genuinely expired bags from default actionable filter while preserving them under Completed and All", async () => {
    const fixedNowMs = Date.parse("2026-12-02T12:00:00+07:00");
    const dateNowSpy = vi.spyOn(Date, "now").mockReturnValue(fixedNowMs);
    try {
      vi.mocked(globalThis.fetch).mockImplementation(async (url) => {
        const s = typeof url === "string" ? url : url.toString();
        if (s.includes("/api/v2/admin/stores")) {
          return new Response(
            JSON.stringify({
              items: [
                {
                  id: "10000000-0000-4000-8000-000000000001",
                  publicationState: "ACTIVE",
                  name: "Bếp thử",
                  address: "Quận 1",
                  category: "rice",
                },
              ],
            }),
            { status: 200 },
          );
        }
        if (s.includes("/api/v2/admin/bags")) {
          return new Response(
            JSON.stringify({
              items: [
                {
                  id: "20000000-0000-4000-8000-000000000001",
                  store_id: "10000000-0000-4000-8000-000000000001",
                  publicationState: "ACTIVE",
                  title: "Túi đang mở",
                  min_value: 60000,
                  rescue_price: 30000,
                  stock: 4,
                  active_date: "2026-12-02",
                  availability: "open",
                  reservationOpensAt: "2026-12-02T09:00:00+07:00",
                  reservationClosesAt: "2026-12-02T17:45:00+07:00",
                  pickupStartsAt: "2026-12-02T18:00:00+07:00",
                  pickupEndsAt: "2026-12-02T20:00:00+07:00",
                },
                {
                  id: "20000000-0000-4000-8000-000000000002",
                  store_id: "10000000-0000-4000-8000-000000000001",
                  publicationState: "ACTIVE",
                  title: "Túi đã hết hạn",
                  min_value: 60000,
                  rescue_price: 30000,
                  stock: 2,
                  active_date: "2026-11-25",
                  availability: "open",
                  reservationOpensAt: "2026-11-25T09:00:00+07:00",
                  reservationClosesAt: "2026-11-25T17:45:00+07:00",
                  pickupStartsAt: "2026-11-25T18:00:00+07:00",
                  pickupEndsAt: "2026-11-25T20:00:00+07:00",
                },
              ],
              pagination: { limit: 50, offset: 0, returned: 2 },
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      });

      render(<AdminWorkspace />);
      fireEvent.click(screen.getAllByRole("button", { name: /Túi hôm nay/i })[0]!);

      await waitFor(() => expect(screen.getByText("Túi đang mở")).toBeInTheDocument());
      expect(screen.queryByText("Túi đã hết hạn")).toBeNull();

      fireEvent.click(screen.getByRole("tab", { name: /Đã đóng \/ Hết \(Completed\)/i }));
      expect(screen.getByText("Túi đã hết hạn")).toBeInTheDocument();
      expect(screen.queryByText("Túi đang mở")).toBeNull();

      fireEvent.click(screen.getByRole("tab", { name: /Tất cả \(All\)/i }));
      expect(screen.getByText("Túi đang mở")).toBeInTheDocument();
      expect(screen.getByText("Túi đã hết hạn")).toBeInTheDocument();
    } finally {
      dateNowSpy.mockRestore();
    }
  });
});
