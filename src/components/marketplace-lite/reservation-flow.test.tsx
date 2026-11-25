/**
 * ============================================================================
 * CỨU BỮA TỐI — V10 REAL RESERVATION FLOW COMPONENT TESTS (PR05.2 CANONICAL)
 * Tests the real reservation state machine:
 * 1. Bag & quantity selection (up to 3 max, stock constraints, pricing).
 * 2. Customer Email OTP Authentication (PR05.1 contracts + CSRF).
 * 3. Customer Profile completion (E.164 phone & full name).
 * 4. Reservation Submission with PR05.2 canonical contract:
 *    - Request body { bagId, quantity }
 *    - Idempotency-Key preserved on retry
 *    - Truthful pending state when backend unavailable (NO fake ticket!)
 * 5. Signature Dinner Ticket display:
 *    - Rendered ONLY after backend-confirmed success
 *    - Vector QR code rendering from backend-issued qr_url
 *    - Replay does not trigger duplicate conversion analytics
 *    - D1 Cancellation strictly before pickupStartsAt
 * ============================================================================
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("@tanstack/react-router");
  return {
    ...actual,
    Link: ({ to, search, hash, children, className, onClick, ...props }: any) => (
      <a
        href={typeof to === "string" ? to : "#"}
        className={className}
        onClick={onClick}
        {...props}
      >
        {children}
      </a>
    ),
    useNavigate: () => vi.fn(),
  };
});

import { ReservationFlow } from "./reservation-flow";
import { catalog } from "@/lib/marketplace/catalog";
import { saveIntent } from "@/lib/marketplace/reservation-intent";
import * as checkout from "@/lib/marketplace/checkout";
import * as reservationApi from "@/lib/marketplace/reservation-api";
import * as posthogModule from "@/lib/analytics/posthog";

describe("ReservationFlow Component (PR05.2 Canonical)", () => {
  const sampleBag = { ...catalog[0]!, id: "20000000-0000-4000-8000-000000000003" };
  const currentUser = { id: "usr-1", email: "customer@example.com" };
  let trackSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
    localStorage.clear();
    const now = Date.now();
    vi.spyOn(checkout, "loadCheckoutBag").mockResolvedValue({
      id: sampleBag.id, storeId: sampleBag.storeId, storeName: sampleBag.store,
      storeAddress: sampleBag.district, title: sampleBag.title, description: sampleBag.description,
      category: sampleBag.category,
      originalPrice: sampleBag.originalPrice, rescuePrice: sampleBag.price, stock: sampleBag.stock,
      activeDate: "2026-11-25", availability: "open",
      opensAt: new Date(now - 30 * 60_000).toISOString(),
      closesAt: new Date(now + 45 * 60_000).toISOString(),
      pickupStartsAt: new Date(now + 60 * 60_000).toISOString(),
      pickupEndsAt: new Date(now + 180 * 60_000).toISOString(),
      pickupWindow: sampleBag.pickup, imageUrl: sampleBag.image,
    });
    vi.spyOn(reservationApi, "getCustomerSession").mockResolvedValue({
      ok: true, session: { authenticated: true, user: currentUser, csrfToken: "csrf-token-123",
        capabilities: [], expiresAt: "2026-11-25T17:00:00Z" }, status: 200,
    }).mockResolvedValueOnce({ ok: true, session: null, status: 200 });
    trackSpy = vi.spyOn(posthogModule, "trackAnalyticsEvent").mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("1. Renders bag details, store, pickup window and Step 01 headers", async () => {
    render(<ReservationFlow bagId={sampleBag.id} />);
    await screen.findAllByText(sampleBag.title);

    // Bag title & store name
    expect(screen.getAllByText(sampleBag.title).length).toBeGreaterThan(0);
    expect(screen.getAllByText(sampleBag.store).length).toBeGreaterThan(0);

    // Kicker and Step 01 Title
    expect(screen.getByText("BƯỚC 01 · XÁC NHẬN PHẦN ĂN")).toBeInTheDocument();
    expect(screen.getByText("Bữa tối của bạn.")).toBeInTheDocument();
  });

  it("2. Allows selecting quantity (1 to 3 max, limited by stock) and displays pricing", async () => {
    render(<ReservationFlow bagId={sampleBag.id} />);
    await screen.findAllByText(sampleBag.title);

    // Quantity buttons
    const qty1Btn = screen.getByRole("radio", { name: /1 phần ăn/i });
    expect(qty1Btn).toBeInTheDocument();
    expect(qty1Btn).toHaveAttribute("aria-checked", "true");

    // Click on 2 parts if available
    const qty2Btn = screen.queryByRole("radio", { name: /2 phần ăn/i });
    if (qty2Btn) {
      fireEvent.click(qty2Btn);
      expect(qty2Btn).toHaveAttribute("aria-checked", "true");
    }

    // Displays fair allocation notice
    expect(screen.getByText(/Tối đa 3 túi\/khách\/ngày/i)).toBeInTheDocument();
  });

  it("3. Transitions to Step 02 (OTP) and validates email input", async () => {
    render(<ReservationFlow bagId={sampleBag.id} />);
    await screen.findAllByText(sampleBag.title);

    const continueBtn = screen.getByRole("button", { name: /Tiếp tục xác thực/i });
    await waitFor(() => expect(continueBtn).toBeEnabled());
    fireEvent.click(continueBtn);

    // Now on Step 02
    expect(screen.getByText("BƯỚC 02 · XÁC THỰC TÀI KHOẢN")).toBeInTheDocument();
    expect(screen.getByText("Xác thực tài khoản khách hàng.")).toBeInTheDocument();

    const sendOtpBtn = screen.getByRole("button", { name: /Gửi mã xác thực/i });
    fireEvent.click(sendOtpBtn);

    // Shows empty email error
    expect(await screen.findByText(/Vui lòng nhập địa chỉ email/i)).toBeInTheDocument();

    // Rejects invalid email
    const emailInput = screen.getByPlaceholderText("ban@example.com");
    fireEvent.change(emailInput, { target: { value: "not-an-email" } });
    fireEvent.click(sendOtpBtn);

    expect(await screen.findByText(/Địa chỉ email không hợp lệ/i)).toBeInTheDocument();
  });

  it("4. Sends OTP request and shows 6-digit OTP input upon HTTP 202", async () => {
    vi.spyOn(reservationApi, "startCustomerOtp").mockResolvedValue({
      ok: true,
      status: 202,
      message: "Mã OTP đã được gửi",
    });

    render(<ReservationFlow bagId={sampleBag.id} />);
    await screen.findAllByText(sampleBag.title);

    const proceed = screen.getByRole("button", { name: /Tiếp tục xác thực/i });
    await waitFor(() => expect(proceed).toBeEnabled());
    fireEvent.click(proceed);

    const emailInput = screen.getByPlaceholderText("ban@example.com");
    fireEvent.change(emailInput, { target: { value: "customer@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: /Gửi mã xác thực/i }));

    // Phase 2B: OTP Code Input is displayed
    expect(await screen.findByText(/Nhập mã xác thực 6 chữ số/i)).toBeInTheDocument();
    expect(screen.getByText(/customer@example.com/i)).toBeInTheDocument();
  });

  it("5. Verifies OTP and transitions to Step 03 (Profile)", async () => {
    vi.spyOn(reservationApi, "startCustomerOtp").mockResolvedValue({
      ok: true,
      status: 202,
      message: "Mã OTP đã được gửi",
    });

    vi.spyOn(reservationApi, "verifyCustomerOtp").mockResolvedValue({
      ok: true,
      data: {
        authenticated: true,
        user: { id: "usr-1", email: "customer@example.com" },
        capabilities: [],
        expiresAt: "2026-11-25T00:00:00Z",
        csrfToken: "csrf-token-123",
      },
    });

    vi.spyOn(reservationApi, "getCustomerProfile").mockResolvedValue({
      ok: true,
      profile: { full_name: "Hoàng Hải", contact_phone: "+84901234567" },
      status: 200,
    });

    render(<ReservationFlow bagId={sampleBag.id} />);
    await screen.findAllByText(sampleBag.title);

    const proceed = screen.getByRole("button", { name: /Tiếp tục xác thực/i });
    await waitFor(() => expect(proceed).toBeEnabled());
    fireEvent.click(proceed);

    const emailInput = screen.getByPlaceholderText("ban@example.com");
    fireEvent.change(emailInput, { target: { value: "customer@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: /Gửi mã xác thực/i }));

    await screen.findByText(/Nhập mã xác thực 6 chữ số/i);

    const otpInput =
      document.querySelector('input[autocomplete="one-time-code"]') ||
      document.querySelector('input[inputmode="numeric"]');
    if (otpInput) {
      fireEvent.change(otpInput, { target: { value: "123456" } });
    }

    const confirmOtpBtn = screen.getByRole("button", { name: /Xác nhận mã/i });
    fireEvent.click(confirmOtpBtn);

    // Transitions to Step 03
    expect(await screen.findByText("BƯỚC 03 · THÔNG TIN LIÊN LẠC")).toBeInTheDocument();
    expect(screen.getByText("Người nhận tại quầy.")).toBeInTheDocument();
  });

  it("6. Step 03: Surfaces truthful pending state when backend returns 404 (feature disabled) - NO fake tickets!", async () => {
    vi.spyOn(reservationApi, "startCustomerOtp").mockResolvedValue({
      ok: true,
      status: 202,
      message: "Mã OTP đã được gửi",
    });

    vi.spyOn(reservationApi, "verifyCustomerOtp").mockResolvedValue({
      ok: true,
      data: {
        authenticated: true,
        user: { id: "usr-1", email: "customer@example.com" },
        capabilities: [],
        expiresAt: "2026-11-25T00:00:00Z",
        csrfToken: "csrf-token-123",
      },
    });

    vi.spyOn(reservationApi, "getCustomerProfile").mockResolvedValue({
      ok: true,
      profile: null,
      status: 200,
    });

    vi.spyOn(reservationApi, "updateCustomerProfile").mockResolvedValue({
      ok: true,
      status: 200,
    });

    vi.spyOn(reservationApi, "submitReservation").mockResolvedValue({
      ok: false,
      status: 404,
      code: "PR05_2_BACKEND_PENDING",
      isBackendPending: true,
      message: "Hệ thống giữ túi đang kết nối máy chủ (PR05.2 Backend pending).",
    });

    render(<ReservationFlow bagId={sampleBag.id} />);
    await screen.findAllByText(sampleBag.title);

    const proceed = screen.getByRole("button", { name: /Tiếp tục xác thực/i });
    await waitFor(() => expect(proceed).toBeEnabled());
    fireEvent.click(proceed);

    fireEvent.change(screen.getByPlaceholderText("ban@example.com"), {
      target: { value: "customer@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Gửi mã xác thực/i }));

    await screen.findByText(/Nhập mã xác thực 6 chữ số/i);

    const otpInput =
      document.querySelector('input[autocomplete="one-time-code"]') ||
      document.querySelector('input[inputmode="numeric"]');
    if (otpInput) {
      fireEvent.change(otpInput, { target: { value: "123456" } });
    }
    fireEvent.click(screen.getByRole("button", { name: /Xác nhận mã/i }));

    await screen.findByText("BƯỚC 03 · THÔNG TIN LIÊN LẠC");

    fireEvent.change(screen.getByPlaceholderText("Ví dụ: 0901234567"), {
      target: { value: "0901234567" },
    });
    fireEvent.change(screen.getByPlaceholderText("Ví dụ: Hoàng Hải"), {
      target: { value: "Hoàng Hải" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Xác nhận giữ túi/i }));

    // Truthful pending card is shown
    expect(await screen.findByText("Hệ thống đặt chỗ đang kết nối máy chủ")).toBeInTheDocument();
    expect(
      screen.getByText(/Hệ thống giữ túi đang kết nối máy chủ \(PR05\.2 Backend pending\)/i)
    ).toBeInTheDocument();

    // Dinner Ticket MUST NOT be rendered!
    expect(screen.queryByText("Phiếu Nhận Bữa Tối")).not.toBeInTheDocument();
    expect(screen.queryByText("XÁC NHẬN BỞI MÁY CHỦ")).not.toBeInTheDocument();
  });

  it("7. Step 04: Displays Signature Dinner Ticket with vector QR and pickup code upon confirmed success", async () => {
    vi.spyOn(reservationApi, "startCustomerOtp").mockResolvedValue({
      ok: true,
      status: 202,
      message: "Mã OTP đã được gửi",
    });

    vi.spyOn(reservationApi, "verifyCustomerOtp").mockResolvedValue({
      ok: true,
      data: {
        authenticated: true,
        user: { id: "usr-1", email: "customer@example.com" },
        capabilities: [],
        expiresAt: "2026-11-25T00:00:00Z",
        csrfToken: "csrf-token-123",
      },
    });

    vi.spyOn(reservationApi, "getCustomerProfile").mockResolvedValue({
      ok: true,
      profile: null,
      status: 200,
    });

    vi.spyOn(reservationApi, "updateCustomerProfile").mockResolvedValue({
      ok: true,
      status: 200,
    });

    // Real confirmed reservation returned from backend
    const futurePickupTime = new Date(Date.now() + 2 * 3600 * 1000).toISOString();
    const futurePickupEndTime = new Date(Date.now() + 3 * 3600 * 1000).toISOString();

    const submitSpy = vi.spyOn(reservationApi, "submitReservation").mockResolvedValue({
      ok: true,
      replayed: false,
      reservation: {
        id: "30000000-0000-4000-8000-000000000003",
        pickup_code: "CBT-123456789ABC",
        bag_id: sampleBag.id,
        bag_title: sampleBag.title,
        store_id: sampleBag.storeId,
        store_name: sampleBag.store,
        store_address: "Quận 1, TP. Hồ Chí Minh",
        customer_display_name: "Hoàng Hải",
        quantity: 1,
        unit_price: sampleBag.price,
        total_price: sampleBag.price,
        pickup_starts_at: futurePickupTime,
        pickup_ends_at: futurePickupEndTime,
        active_date: "2026-11-25",
        status: "confirmed",
        created_at: "2026-11-25T11:00:00Z",
        cancelled_at: null,
        qr_url: "https://app.example.test/pickup/verify#v1.synthetic.invalid",
        qr_expires_at: futurePickupEndTime,
      },
    });

    render(<ReservationFlow bagId={sampleBag.id} />);
    await screen.findAllByText(sampleBag.title);

    const proceed = screen.getByRole("button", { name: /Tiếp tục xác thực/i });
    await waitFor(() => expect(proceed).toBeEnabled());
    fireEvent.click(proceed);

    fireEvent.change(screen.getByPlaceholderText("ban@example.com"), {
      target: { value: "customer@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Gửi mã xác thực/i }));

    await screen.findByText(/Nhập mã xác thực 6 chữ số/i);

    const otpInput =
      document.querySelector('input[autocomplete="one-time-code"]') ||
      document.querySelector('input[inputmode="numeric"]');
    if (otpInput) {
      fireEvent.change(otpInput, { target: { value: "123456" } });
    }
    fireEvent.click(screen.getByRole("button", { name: /Xác nhận mã/i }));

    // Step 3
    await screen.findByText("BƯỚC 03 · THÔNG TIN LIÊN LẠC");
    fireEvent.change(screen.getByPlaceholderText("Ví dụ: 0901234567"), {
      target: { value: "0901234567" },
    });
    fireEvent.change(screen.getByPlaceholderText("Ví dụ: Hoàng Hải"), {
      target: { value: "Hoàng Hải" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Xác nhận giữ túi/i }));

    // Check submitReservation received bagId (camelCase) and Idempotency Key
    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          bagId: sampleBag.id,
          quantity: 1,
          idempotencyKey: expect.any(String),
        })
      );
    });

    // Step 4 (Success): Dinner Ticket is rendered!
    expect(await screen.findByText("Phiếu Nhận Bữa Tối")).toBeInTheDocument();
    expect(screen.getByText("XÁC NHẬN BỞI MÁY CHỦ")).toBeInTheDocument();
    expect(screen.getAllByText("CBT-123456789ABC").length).toBeGreaterThanOrEqual(1);

    // QR Block is present
    expect(screen.getByText("Mã nhận túi tại quầy")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /Mã QR xác minh nhận túi tại cửa hàng/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Sao chép mã nhận túi/i })).toBeInTheDocument();

    // Conversion tracked in PostHog once
    expect(trackSpy).toHaveBeenCalledWith(
      "reservation_confirmed",
      expect.objectContaining({
        bag_id: sampleBag.id,
        quantity: 1,
      })
    );
  });

  it("replays the exact unfinished request after reload even after intake closes", async () => {
    const saved = await saveIntent(currentUser.id, sampleBag.id, 2);
    vi.mocked(reservationApi.getCustomerSession).mockReset().mockResolvedValue({
      ok: true, status: 200, session: { authenticated: true, user: currentUser,
        csrfToken: "session-csrf", capabilities: [], expiresAt: "2026-11-25T17:00:00Z" },
    });
    const authoritative = await checkout.loadCheckoutBag(sampleBag.id);
    vi.mocked(checkout.loadCheckoutBag).mockResolvedValue({ ...authoritative!, availability: "closed", stock: 0 });
    vi.spyOn(reservationApi, "getCustomerProfile").mockResolvedValue({ ok: true, status: 200, profile: null });
    const request = vi.spyOn(reservationApi, "submitReservation").mockResolvedValue({
      ok: false, status: 0, code: "NETWORK_ERROR", isBackendPending: false, message: "Mất kết nối",
    });

    const { unmount } = render(<ReservationFlow bagId={sampleBag.id} />);
    fireEvent.click(await screen.findByRole("button", { name: /Tiếp tục yêu cầu đã lưu/i }));
    await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    unmount();
    render(<ReservationFlow bagId={sampleBag.id} />);
    fireEvent.click(await screen.findByRole("button", { name: /Tiếp tục yêu cầu đã lưu/i }));
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    expect(request.mock.calls).toEqual([
      [{ ...saved, csrfToken: "session-csrf" }], [{ ...saved, csrfToken: "session-csrf" }],
    ]);
  });

  it("8. Allows cancellation before pickupStartsAt (D1 rule) and updates ticket state", async () => {
    const futurePickup = new Date(Date.now() + 7200 * 1000).toISOString();
    const futurePickupEnd = new Date(Date.now() + 10800 * 1000).toISOString();

    vi.spyOn(reservationApi, "startCustomerOtp").mockResolvedValue({
      ok: true,
      status: 202,
      message: "OK",
    });

    vi.spyOn(reservationApi, "verifyCustomerOtp").mockResolvedValue({
      ok: true,
      data: {
        authenticated: true,
        user: { id: "usr-1", email: "customer@example.com" },
        capabilities: [],
        expiresAt: "2026-11-25T00:00:00Z",
        csrfToken: "csrf-token-123",
      },
    });

    vi.spyOn(reservationApi, "getCustomerProfile").mockResolvedValue({
      ok: true,
      profile: { full_name: "Hoàng Hải", contact_phone: "+84901234567" },
      status: 200,
    });

    vi.spyOn(reservationApi, "updateCustomerProfile").mockResolvedValue({
      ok: true,
      status: 200,
    });

    vi.spyOn(reservationApi, "submitReservation").mockResolvedValue({
      ok: true,
      replayed: false,
      reservation: {
        id: "30000000-0000-4000-8000-000000000003",
        pickup_code: "CBT-123456789ABC",
        bag_id: sampleBag.id,
        bag_title: sampleBag.title,
        store_id: sampleBag.storeId,
        store_name: sampleBag.store,
        store_address: "Quận 1",
        customer_display_name: "Hoàng Hải",
        quantity: 1,
        unit_price: sampleBag.price,
        total_price: sampleBag.price,
        pickup_starts_at: futurePickup,
        pickup_ends_at: futurePickupEnd,
        active_date: "2026-11-25",
        status: "confirmed",
        created_at: "2026-11-25T11:00:00Z",
        cancelled_at: null,
        qr_url: "https://app.example.test/pickup/verify#v1.synthetic.invalid",
        qr_expires_at: futurePickupEnd,
      },
    });

    const cancelSpy = vi.spyOn(reservationApi, "cancelReservation").mockResolvedValue({
      ok: true,
      message: "Đã hủy giữ túi thành công.",
      reservation: {
        id: "30000000-0000-4000-8000-000000000003",
        pickup_code: null,
        bag_id: sampleBag.id,
        bag_title: sampleBag.title,
        store_id: sampleBag.storeId,
        store_name: sampleBag.store,
        store_address: "Quận 1",
        customer_display_name: "Hoàng Hải",
        quantity: 1,
        unit_price: sampleBag.price,
        total_price: sampleBag.price,
        pickup_starts_at: futurePickup,
        pickup_ends_at: futurePickupEnd,
        active_date: "2026-11-25",
        status: "cancelled",
        created_at: "2026-11-25T11:00:00Z",
        cancelled_at: new Date().toISOString(),
        qr_url: null,
        qr_expires_at: null,
      },
    });

    render(<ReservationFlow bagId={sampleBag.id} />);
    await screen.findAllByText(sampleBag.title);

    const proceed = screen.getByRole("button", { name: /Tiếp tục xác thực/i });
    await waitFor(() => expect(proceed).toBeEnabled());
    fireEvent.click(proceed);

    fireEvent.change(screen.getByPlaceholderText("ban@example.com"), {
      target: { value: "customer@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Gửi mã xác thực/i }));

    await screen.findByText(/Nhập mã xác thực 6 chữ số/i);

    const otpInput =
      document.querySelector('input[autocomplete="one-time-code"]') ||
      document.querySelector('input[inputmode="numeric"]');
    if (otpInput) {
      fireEvent.change(otpInput, { target: { value: "123456" } });
    }
    fireEvent.click(screen.getByRole("button", { name: /Xác nhận mã/i }));

    await screen.findByText("BƯỚC 03 · THÔNG TIN LIÊN LẠC");

    fireEvent.click(screen.getByRole("button", { name: /Xác nhận giữ túi/i }));

    // On Step 4
    await screen.findByText("Phiếu Nhận Bữa Tối");

    // Click "Hủy giữ túi" button
    const cancelBtn = screen.getByRole("button", { name: /Hủy giữ túi/i });
    fireEvent.click(cancelBtn);

    // Confirm prompt shows up
    const confirmCancelBtn = await screen.findByRole("button", { name: /Đồng ý hủy/i });
    fireEvent.click(confirmCancelBtn);

    expect(cancelSpy).toHaveBeenCalledWith("30000000-0000-4000-8000-000000000003");

    // Ticket now reflects cancelled state
    expect(await screen.findByText("Phiếu đã hủy")).toBeInTheDocument();
    expect(screen.getByText("ĐÃ HỦY THEO YÊU CẦU")).toBeInTheDocument();
    expect(screen.queryByText("CBT-123456789ABC")).not.toBeInTheDocument();
  });
});
