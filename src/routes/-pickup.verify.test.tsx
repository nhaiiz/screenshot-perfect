import { StrictMode } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { PickupVerifyComponent } from "@/components/marketplace-lite/pickup-verify";
import * as pickupApi from "@/lib/marketplace/pickup-api";

describe("PickupVerifyComponent (Route /pickup/verify)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.location.hash = "";
  });

  afterEach(() => {
    window.location.hash = "";
  });

  it("shows error screen when URL has no hash token", () => {
    window.location.hash = "";
    render(<PickupVerifyComponent />);

    expect(screen.getByText("Chưa phát hiện mã vé")).toBeInTheDocument();
    expect(
      screen.getByText(/Không tìm thấy mã vé từ camera/i),
    ).toBeInTheDocument();
  });

  it("extracts token from hash, strips fragment from address bar, and prompts for PIN", async () => {
    window.location.hash = "#v1.test-nonce.test-signature";
    const replaceStateSpy = vi.spyOn(window.history, "replaceState");

    render(<PickupVerifyComponent />);

    // Should immediately strip fragment from browser URL
    expect(replaceStateSpy).toHaveBeenCalledWith(null, "", window.location.pathname);

    // Prompt for 6-digit PIN without revealing any customer data
    expect(screen.getByText("Đã nhận diện mã vé QR")).toBeInTheDocument();
    expect(screen.getByLabelText(/Mã PIN cửa hàng/i)).toBeInTheDocument();
    expect(screen.queryByText(/2 phần ăn/i)).not.toBeInTheDocument();
  });

  it("preserves hash token across React StrictMode double-effect invocation", () => {
    window.location.hash = "#v1.strict-nonce.strict-signature";
    render(
      <StrictMode>
        <PickupVerifyComponent />
      </StrictMode>
    );

    expect(screen.getByText("Đã nhận diện mã vé QR")).toBeInTheDocument();
    expect(screen.queryByText("Chưa phát hiện mã vé")).not.toBeInTheDocument();
  });

  it("handles valid PIN verification and shows eligible ticket details", async () => {
    window.location.hash = "#v1.test-nonce.test-signature";

    const verifySpy = vi.spyOn(pickupApi, "verifyPickupTicket").mockResolvedValue({
      ok: true,
      data: {
        status: "eligible",
        quantity: 2,
        pickupStartsAt: "2026-11-25T18:00:00Z",
        pickupEndsAt: "2026-11-25T20:00:00Z",
        reportingDeadline: "2026-11-25T22:00:00Z",
        verifiedAt: "2026-11-25T18:01:00Z",
        reportedAt: null,
        reconciliationStatus: null,
        reportProof: "v1.proof.encrypted",
        reportProofExpiresAt: new Date(Date.now() + 300_000).toISOString(),
      },
    });

    render(<PickupVerifyComponent />);

    const pinInput = screen.getByLabelText(/Mã PIN cửa hàng/i);
    fireEvent.change(pinInput, { target: { value: "012345" } });

    const submitBtn = screen.getByRole("button", { name: /Mở khóa thông tin vé/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(verifySpy).toHaveBeenCalledWith({
        qrToken: "v1.test-nonce.test-signature",
        pin: "012345",
      });
    });

    await waitFor(() => {
      expect(screen.getByText(/Vé hợp lệ · Sẵn sàng giao món/i)).toBeInTheDocument();
      expect(screen.getByText(/2 phần ăn/i)).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: /Báo cáo đã giao món/i }),
      ).toBeInTheDocument();
    });
  });

  it("submits pickup report and transitions to pending reconciliation state", async () => {
    window.location.hash = "#v1.test-nonce.test-signature";

    vi.spyOn(pickupApi, "verifyPickupTicket").mockResolvedValue({
      ok: true,
      data: {
        status: "eligible",
        quantity: 3,
        pickupStartsAt: "2026-11-25T18:00:00Z",
        pickupEndsAt: "2026-11-25T20:00:00Z",
        reportingDeadline: "2026-11-25T22:00:00Z",
        verifiedAt: "2026-11-25T18:01:00Z",
        reportedAt: null,
        reconciliationStatus: null,
        reportProof: "v1.proof.encrypted",
        reportProofExpiresAt: new Date(Date.now() + 300_000).toISOString(),
      },
    });

    const reportSpy = vi.spyOn(pickupApi, "submitPickupReport").mockResolvedValue({
      ok: true,
      status: 201,
      data: {
        status: "reported",
        reportedAt: "2026-11-25T18:02:00Z",
        reconciliationStatus: "pending",
      },
    });

    render(<PickupVerifyComponent />);

    const pinInput = screen.getByLabelText(/Mã PIN cửa hàng/i);
    fireEvent.change(pinInput, { target: { value: "012345" } });
    fireEvent.click(screen.getByRole("button", { name: /Mở khóa thông tin vé/i }));

    const reportBtn = await screen.findByRole("button", { name: /Báo cáo đã giao món/i });
    fireEvent.click(reportBtn);

    await waitFor(() => {
      expect(reportSpy).toHaveBeenCalledWith({
        reportProof: "v1.proof.encrypted",
        idempotencyKey: expect.any(String),
        fulfilledQuantity: 3,
      });
    });

    await waitFor(() => {
      expect(screen.getByText("Đã ghi nhận báo cáo giao món")).toBeInTheDocument();
      expect(screen.getByText("Chờ ADMIN đối soát")).toBeInTheDocument();
    });
  });

  it("handles invalid PIN error feedback", async () => {
    window.location.hash = "#v1.test-nonce.test-signature";

    vi.spyOn(pickupApi, "verifyPickupTicket").mockResolvedValue({
      ok: false,
      status: 403,
      code: "PICKUP_VERIFICATION_FAILED",
      message: "Mã QR hoặc mã PIN không hợp lệ, hoặc vé đã bị hủy / đã hết hạn nhận món.",
    });

    render(<PickupVerifyComponent />);

    const pinInput = screen.getByLabelText(/Mã PIN cửa hàng/i);
    fireEvent.change(pinInput, { target: { value: "999999" } });
    fireEvent.click(screen.getByRole("button", { name: /Mở khóa thông tin vé/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/Mã QR hoặc mã PIN không hợp lệ/i),
      ).toBeInTheDocument();
    });
  });

  it("revokes the report action on browser resume when the proof expires", async () => {
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    mockVerifiedTicket(now + 300_000);
    const report = vi.spyOn(pickupApi, "submitPickupReport");
    openTicket();
    expect(await screen.findByRole("button", { name: /Báo cáo đã giao món/i })).toBeEnabled();
    clock.mockReturnValue(now + 300_000);
    fireEvent(window, new Event("pageshow"));
    expect(await screen.findByRole("heading", { name: "Xác minh lại vé" })).toBeInTheDocument();
    expect(screen.getByLabelText(/Mã PIN cửa hàng/i)).toHaveValue("");
    expect(screen.queryByRole("button", { name: /Báo cáo đã giao món/i })).not.toBeInTheDocument();
    expect(report).not.toHaveBeenCalled();
  });

  it("prevents double reports and reuses the idempotency key after a network failure", async () => {
    mockVerifiedTicket(Date.now() + 300_000);
    const report = vi.spyOn(pickupApi, "submitPickupReport")
      .mockResolvedValueOnce({ ok: false, status: 0, code: "NETWORK_ERROR", message: "Mất kết nối" })
      .mockResolvedValueOnce({ ok: true, status: 201, data: { status: "reported", reportedAt: new Date().toISOString(), reconciliationStatus: "pending" } });
    openTicket();
    const action = await screen.findByRole("button", { name: /Báo cáo đã giao món/i });
    fireEvent.click(action);
    fireEvent.click(action);
    await screen.findByText("Mất kết nối");
    expect(report).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: /Báo cáo đã giao món/i }));
    await screen.findByText("Đã ghi nhận báo cáo giao món");
    expect(report).toHaveBeenCalledTimes(2);
    expect(report.mock.calls[1]).toEqual(report.mock.calls[0]);
  });

  it("requires a fresh PIN after the backend declines an existing proof", async () => {
    mockVerifiedTicket(Date.now() + 300_000);
    vi.spyOn(pickupApi, "submitPickupReport").mockResolvedValue({
      ok: false, status: 403, code: "PICKUP_VERIFICATION_FAILED", message: "Vé không hợp lệ",
    });
    openTicket();
    fireEvent.click(await screen.findByRole("button", { name: /Báo cáo đã giao món/i }));
    expect(await screen.findByRole("heading", { name: "Xác minh lại vé" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Báo cáo đã giao món/i })).not.toBeInTheDocument();
  });

  function mockVerifiedTicket(expiresAt: number) {
    return vi.spyOn(pickupApi, "verifyPickupTicket").mockResolvedValue({
      ok: true, data: {
        status: "eligible", quantity: 1, pickupStartsAt: "2026-11-25T18:00:00Z",
        pickupEndsAt: "2026-11-25T20:00:00Z", reportingDeadline: "2026-11-25T22:00:00Z",
        verifiedAt: "2026-11-25T18:01:00Z", reportedAt: null, reconciliationStatus: null,
        reportProof: "v1.proof.encrypted", reportProofExpiresAt: new Date(expiresAt).toISOString(),
      },
    });
  }

  function openTicket() {
    window.location.hash = "#v1.test-nonce.test-signature";
    render(<PickupVerifyComponent />);
    fireEvent.change(screen.getByLabelText(/Mã PIN cửa hàng/i), { target: { value: "012345" } });
    fireEvent.click(screen.getByRole("button", { name: /Mở khóa thông tin vé/i }));
  }

  it("handles D3 verified_early with server countdown and forces fresh PIN once countdown hits zero", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const verifiedAt = new Date("2026-11-26T10:59:55Z");
    const startsAt = new Date("2026-11-26T11:00:00Z");
    vi.setSystemTime(verifiedAt);

    vi.spyOn(pickupApi, "verifyPickupTicket").mockResolvedValue({
      ok: true,
      data: {
        status: "verified_early",
        quantity: 2,
        pickupStartsAt: startsAt.toISOString(),
        pickupEndsAt: "2026-11-26T13:00:00Z",
        reportingDeadline: "2026-11-26T15:00:00Z",
        verifiedAt: verifiedAt.toISOString(),
        reportedAt: null,
        reconciliationStatus: null,
        reportProof: null,
        reportProofExpiresAt: null,
      },
    });

    openTicket();
    expect(await screen.findByText(/Vé hợp lệ · Chưa tới giờ nhận món/i)).toBeInTheDocument();
    expect(screen.getByText(/2\s*phần ăn/i)).toBeInTheDocument();
    expect(screen.getByText("Còn 00:00:05")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Báo cáo đã giao món/i })).not.toBeInTheDocument();

    // Advance clock past pickupStartsAt (5s) -> locks early banner with re-verify CTA, then opens PIN prompt on click
    vi.advanceTimersByTime(6000);
    expect(await screen.findByText("Đã đến giờ nhận")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Báo cáo đã giao món/i })).not.toBeInTheDocument();

    const reverifyBtn = screen.getByRole("button", { name: /Nhập lại PIN để xác minh giao món/i });
    fireEvent.click(reverifyBtn);
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Xác minh lại vé" })).toBeInTheDocument();
    });
    expect(screen.getByText(/Đã đến giờ nhận món/i)).toBeInTheDocument();
    vi.useRealTimers();
  });

  it("handles D3 supplemental warning and preserves active report step across retry", async () => {
    vi.spyOn(pickupApi, "verifyPickupTicket").mockResolvedValue({
      ok: true,
      data: {
        status: "supplemental",
        quantity: 1,
        pickupStartsAt: "2026-11-26T11:00:00Z",
        pickupEndsAt: "2026-11-26T13:00:00Z",
        verifiedAt: new Date().toISOString(),
        reportingDeadline: new Date(Date.now() + 600_000).toISOString(),
        reportedAt: null,
        reconciliationStatus: null,
        reportProof: "v1.supp.proof",
        reportProofExpiresAt: new Date(Date.now() + 300_000).toISOString(),
      },
    });

    const reportSpy = vi
      .spyOn(pickupApi, "submitPickupReport")
      .mockResolvedValueOnce({ ok: false, status: 500, code: "SERVER_ERROR", message: "Tạm gián đoạn" })
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        data: { status: "reported", reportedAt: new Date().toISOString(), reconciliationStatus: "pending" },
      });

    openTicket();
    expect(await screen.findByText(/Kỳ báo cáo bổ sung \(sau giờ nhận\)/i)).toBeInTheDocument();
    expect(screen.getByText(/thời gian bổ sung không gia hạn/i)).toBeInTheDocument();

    const suppBtn = screen.getByRole("button", { name: /Báo cáo đã giao món \(bổ sung\)/i });
    fireEvent.click(suppBtn);
    expect(await screen.findByText("Tạm gián đoạn")).toBeInTheDocument();

    // Retry keeps supplemental step and same idempotencyKey
    const retryBtn = screen.getByRole("button", { name: /Báo cáo đã giao món \(bổ sung\)/i });
    fireEvent.click(retryBtn);
    await screen.findByText("Đã ghi nhận báo cáo giao món");
    expect(reportSpy).toHaveBeenCalledTimes(2);
    expect(reportSpy.mock.calls[1]).toEqual(reportSpy.mock.calls[0]);
  });

  it("renders D3 minimal already_reported and terminal reporting_expired cleanly", async () => {
    vi.spyOn(pickupApi, "verifyPickupTicket")
      .mockResolvedValueOnce({
        ok: true,
        data: {
          status: "already_reported",
          reportedAt: "2026-11-26T12:15:00Z",
          reconciliationStatus: "pending",
          reportProof: null,
          reportProofExpiresAt: null,
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        data: {
          status: "reporting_expired",
          verifiedAt: "2026-11-26T15:10:00Z",
          reportingDeadline: "2026-11-26T15:00:00Z",
          reportProof: null,
          reportProofExpiresAt: null,
        },
      });

    openTicket();
    expect(await screen.findByText("Vé này đã được báo cáo trước đó")).toBeInTheDocument();
    expect(screen.getByText("Chờ ADMIN đối soát")).toBeInTheDocument();
    expect(screen.getByText("19:15 · 26/11/2026")).toBeInTheDocument();
    expect(screen.queryByText(/phần ăn/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Báo cáo/i })).not.toBeInTheDocument();

    cleanup();
    openTicket();
    expect(await screen.findByText("Đã quá hạn báo cáo tại quầy")).toBeInTheDocument();
    expect(screen.getByText("22:00 · 26/11/2026")).toBeInTheDocument();
    expect(screen.getByText("22:10 · 26/11/2026")).toBeInTheDocument();
    expect(screen.queryByText(/phần ăn/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Báo cáo/i })).not.toBeInTheDocument();
  });

});
