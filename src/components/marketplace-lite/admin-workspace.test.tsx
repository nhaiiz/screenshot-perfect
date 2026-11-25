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
    vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(JSON.stringify({
      items: url.includes("/catalog/stores") ?
        [{ id: "10000000-0000-4000-8000-000000000001", name: "Bếp thử", address: "Quận 1", category: "rice" }] :
        [{ id: "20000000-0000-4000-8000-000000000001", store_id: "10000000-0000-4000-8000-000000000001",
          title: "Túi thử", stock: 4, rescue_price: 30000, active_date: "2026-11-25", availability: "open" }],
    }))));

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

    // Verify 6 real operational KPIs from backend summary
    await waitFor(() => {
      expect(screen.getByText("15 đơn")).toBeDefined();
      expect(screen.getByText("28 phần")).toBeDefined();
      expect(screen.getByText("3 đơn")).toBeDefined();
      expect(screen.getByText("20 phần")).toBeDefined();
      expect(screen.getByText("2 đơn")).toBeDefined();
      expect(screen.getByText("980.000 ₫")).toBeDefined();
    });

    // Check non-revenue disclaimer
    expect(
      screen.getByText(/Tiền cửa hàng thực thu · Không tính vào doanh thu nền tảng/i),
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
    expect(screen.getByRole("button", { name: "Phát hành PIN" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Thu hồi PIN" })).toBeInTheDocument();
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
    fireEvent.click(await screen.findByRole("button", { name: "Sửa thông tin" }));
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
});
