// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import gsap from "gsap";
import {
  isStampCardPreviewEnabled,
  StampCard,
  StampCardPreviewControls,
  type StampPreviewState,
} from "./stamp-card";
import { MyReservations } from "./my-reservations";
import * as api from "@/lib/marketplace/reservation-api";
import * as loyaltyApi from "@/lib/marketplace/loyalty-api";

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    to,
    className,
  }: {
    children: React.ReactNode;
    to?: string;
    className?: string;
  }) => (
    <a href={to ?? "#"} className={className}>
      {children}
    </a>
  ),
}));

const sampleReservation: api.ConfirmedReservationData = {
  id: "30000000-0000-4000-8000-000000000003",
  bag_id: "20000000-0000-4000-8000-000000000003",
  bag_title: "Túi cơm tối ấm bụng",
  store_id: "10000000-0000-4000-8000-000000000001",
  store_name: "Bếp Mâm Nhỏ",
  store_address: "Quận 1",
  customer_display_name: "Khách thử",
  pickup_code: "CBT-123456789ABC",
  qr_url: null,
  qr_expires_at: null,
  active_date: "2026-12-01",
  created_at: "2026-12-01T10:00:00Z",
  cancelled_at: null,
  pickup_starts_at: "2026-12-01T18:00:00Z",
  pickup_ends_at: "2026-12-01T20:00:00Z",
  quantity: 1,
  unit_price: 45000,
  total_price: 45000,
  status: "confirmed",
};

const authenticatedSession: api.AuthSessionData = {
  authenticated: true,
  user: { id: "user-1" },
  capabilities: [],
  expiresAt: "2026-12-01T23:00:00Z",
  csrfToken: "csrf-test",
};

const anonymousSession: api.AuthSessionData = {
  authenticated: false,
  user: null,
  capabilities: [],
  expiresAt: null,
  csrfToken: "csrf-test",
};

describe("Track L01.1 — StampCard & My Reservations Integration", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    history.replaceState(null, "", "/my-reservations");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    history.replaceState(null, "", "/");
  });

  it("renders all four progress states with exact Vietnamese copy and brand anatomy", () => {
    const cases: Array<{ count: 0 | 1 | 2 | 3; message: string; progress: string }> = [
      { count: 0, message: "Bắt đầu hành trình cứu bữa ngon.", progress: "0/3" },
      { count: 1, message: "Còn 2 túi nữa!", progress: "1/3" },
      { count: 2, message: "Còn 1 túi nữa!", progress: "2/3" },
      { count: 3, message: "Một bữa ngon dành riêng cho bạn!", progress: "3/3" },
    ];

    for (const item of cases) {
      const { unmount } = render(<StampCard count={item.count} mode="active" />);

      expect(screen.getByText("THE RESCUE CLUB")).toBeInTheDocument();
      expect(screen.getByText(/CỨU 3 TÚI\./)).toBeInTheDocument();
      expect(screen.getByText(/TẶNG 1 BỮA\./)).toBeInTheDocument();
      expect(screen.getByText("TẶNG 1")).toBeInTheDocument();
      expect(screen.getByText(item.message)).toBeInTheDocument();
      // Progress count appears once (no duplicate progress indicators)
      expect(screen.getAllByText(item.progress)).toHaveLength(1);
      // No CTA inside StampCard
      expect(screen.queryByRole("link")).not.toBeInTheDocument();

      const progressBar = screen.getByRole("progressbar", { name: "Tiến độ tích tem" });
      expect(progressBar).toHaveAttribute("aria-valuenow", String(item.count));

      unmount();
    }
  });

  it("allows tapping the next empty slot in dev preview to trigger increment", () => {
    const onIncrement = vi.fn();
    render(<StampCard count={1} mode="active" onPreviewIncrement={onIncrement} />);
    const nextSlot = screen.getByRole("button", { name: "Túi 2: chạm để xem trước đóng dấu" });
    fireEvent.click(nextSlot);
    expect(onIncrement).toHaveBeenCalledWith(2);
  });

  it("renders guest and unavailable presentation states without fictional progress", () => {
    const { rerender } = render(<StampCard count={0} mode="guest" />);
    expect(screen.getByText("Đăng nhập Dinner Pass để giữ tem.")).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(screen.queryByText(/Còn \d túi nữa/)).not.toBeInTheDocument();

    rerender(<StampCard count={0} mode="unavailable" />);
    expect(screen.getByText("Thẻ tích tem hiện chưa mở.")).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });

  it("respects prefers-reduced-motion and cleans up GSAP context on unmount", () => {
    const matchMediaSpy = vi.spyOn(window, "matchMedia").mockImplementation((query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    const timelineSpy = vi.spyOn(gsap, "timeline");

    const { rerender, unmount } = render(<StampCard count={0} mode="active" />);
    rerender(<StampCard count={1} mode="active" />);

    expect(matchMediaSpy).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)");
    expect(timelineSpy).not.toHaveBeenCalled();

    unmount();
  });

  it("allows PO preview controls in test/dev mode without persisting to localStorage", () => {
    expect(isStampCardPreviewEnabled()).toBe(true);
    let current: StampPreviewState = "0";
    const onChange = vi.fn((next: StampPreviewState) => {
      current = next;
    });

    const { rerender } = render(
      <StampCardPreviewControls value={current} onChange={onChange} />
    );

    fireEvent.click(screen.getByRole("button", { name: "2/3" }));
    expect(onChange).toHaveBeenCalledWith("2");

    rerender(<StampCardPreviewControls value="3" onChange={onChange} />);
    expect(screen.getByRole("button", { name: "3/3" })).toHaveAttribute("aria-pressed", "true");
    expect(localStorage.length).toBe(0);
  });

  it("hides StampCard for unauthenticated guests on MyReservations", async () => {
    vi.spyOn(api, "getCustomerSession").mockResolvedValue({
      ok: true,
      status: 200,
      session: anonymousSession,
    });
    const historySpy = vi.spyOn(api, "getMyReservations");
    const loyaltySpy = vi.spyOn(loyaltyApi, "getMyLoyalty");

    render(<MyReservations />);

    // Guest sees OTP login, never StampCard, reservation history, or preview controls
    expect(await screen.findByLabelText("Email")).toBeInTheDocument();
    expect(screen.queryByTestId("vnvh-stamp-card")).not.toBeInTheDocument();
    expect(screen.queryByTestId("stamp-preview-controls")).not.toBeInTheDocument();
    expect(historySpy).not.toHaveBeenCalled();
    expect(loyaltySpy).not.toHaveBeenCalled();
  });

  it("loads authoritative loyalty on ready MyReservations and supports dev preview switching", async () => {
    vi.spyOn(api, "getCustomerSession").mockResolvedValue({
      ok: true,
      status: 200,
      session: authenticatedSession,
    });
    vi.spyOn(api, "getMyReservations").mockResolvedValue({
      ok: true,
      status: 200,
      reservations: [sampleReservation],
    });
    vi.spyOn(loyaltyApi, "getMyLoyalty").mockResolvedValue({
      ok: true,
      status: 200,
      card: {
        campaignId: "61100000-0000-4000-8000-000000000001",
        cardId: "61400000-0000-4000-8000-000000000001",
        cycle: 1,
        stamps: 0,
        confirmedStamps: 0,
        pendingStamps: 0,
        displayedStamps: 0,
        stampsRequired: 3,
        cardRevision: 1,
        pendingSources: [],
        lastProvisionalRevocationAt: null,
        earningOpen: true,
        confirmationPending: false,
        state: "earning",
        reward: null,
        updatedAt: "2026-12-01T10:00:00Z",
      },
    });

    render(<MyReservations />);

    expect(await screen.findByText("Túi cơm tối ấm bụng")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Vé của tôi" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Làm mới/i })).not.toBeInTheDocument();

    const card = await screen.findByTestId("vnvh-stamp-card");
    expect(card).toHaveAttribute("data-stamp-count", "0");

    fireEvent.click(screen.getByRole("button", { name: "3/3" }));
    expect(card).toHaveAttribute("data-stamp-count", "3");
    expect(screen.getByText("Một bữa ngon dành riêng cho bạn!")).toBeInTheDocument();
    expect(localStorage.length).toBe(0);
  });

  it("maps L01.3 provisional, 3-pending, available, held, and review_required states accurately", () => {
    const base: loyaltyApi.LoyaltyCardData = {
      campaignId: "61100000-0000-4000-8000-000000000001",
      cardId: "61400000-0000-4000-8000-000000000001",
      cycle: 1,
      stamps: 1,
      confirmedStamps: 1,
      pendingStamps: 1,
      displayedStamps: 2,
      stampsRequired: 3,
      cardRevision: 2,
      pendingSources: [{ sourceId: "61300000-0000-4000-8000-000000000001", slots: 1 }],
      lastProvisionalRevocationAt: null,
      earningOpen: true,
      confirmationPending: false,
      state: "earning",
      reward: null,
      updatedAt: "2026-12-01T10:00:00Z",
    };

    const onRedeem = vi.fn();
    const onHeld = vi.fn();

    const { rerender } = render(
      <StampCard loyalty={base} onRedeemClick={onRedeem} onViewHeldTicket={onHeld} />
    );
    expect(screen.getByText("Dấu mới đang chờ xác nhận.")).toBeInTheDocument();
    expect(screen.queryByTestId("golden-ticket-cta")).not.toBeInTheDocument();

    // 3 displayed stamps awaiting confirmation: Golden Ticket remains locked
    rerender(
      <StampCard
        loyalty={{
          ...base,
          stamps: 1,
          confirmedStamps: 1,
          pendingStamps: 2,
          displayedStamps: 3,
          confirmationPending: true,
          cardRevision: 3,
        }}
        onRedeemClick={onRedeem}
      />
    );
    expect(screen.getByText("Đủ dấu rồi! Đang chờ xác nhận.")).toBeInTheDocument();
    expect(screen.queryByTestId("golden-ticket-cta")).not.toBeInTheDocument();

    // 3 confirmed stamps -> Golden Ticket unlocked
    rerender(
      <StampCard
        loyalty={{
          ...base,
          stamps: 3,
          confirmedStamps: 3,
          pendingStamps: 0,
          displayedStamps: 3,
          confirmationPending: false,
          state: "complete",
          reward: { id: "61400000-0000-4000-8000-000000000001", state: "available", maxListedPriceVnd: 39000 },
          cardRevision: 4,
        }}
        onRedeemClick={onRedeem}
      />
    );
    fireEvent.click(screen.getByTestId("golden-ticket-cta"));
    expect(onRedeem).toHaveBeenCalledTimes(1);

    // Held reward
    rerender(
      <StampCard
        loyalty={{
          ...base,
          stamps: 3,
          confirmedStamps: 3,
          pendingStamps: 0,
          displayedStamps: 3,
          state: "complete",
          reward: { id: "61400000-0000-4000-8000-000000000001", state: "held", maxListedPriceVnd: 39000 },
          cardRevision: 5,
        }}
        onViewHeldTicket={onHeld}
      />
    );
    expect(screen.getByText("Bữa tặng đang chờ bạn đến nhận.")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("golden-ticket-held-btn"));
    expect(onHeld).toHaveBeenCalledTimes(1);

    // Review required
    rerender(
      <StampCard
        loyalty={{
          ...base,
          stamps: 3,
          confirmedStamps: 3,
          pendingStamps: 0,
          displayedStamps: 3,
          state: "complete",
          reward: { id: "61400000-0000-4000-8000-000000000001", state: "review_required", maxListedPriceVnd: 39000 },
          cardRevision: 6,
        }}
        onRedeemClick={onRedeem}
      />
    );
    expect(screen.getByText(/Quyền bữa tặng đang được kiểm tra lại/i)).toBeInTheDocument();
    expect(screen.queryByTestId("golden-ticket-cta")).not.toBeInTheDocument();
  });

  it("does not replay stamp earning animation when a provisional source becomes confirmed", () => {
    const timelineSpy = vi.spyOn(gsap, "timeline");
    const provisional: loyaltyApi.LoyaltyCardData = {
      campaignId: "61100000-0000-4000-8000-000000000001",
      cardId: "61400000-0000-4000-8000-000000000001",
      cycle: 1,
      stamps: 0,
      confirmedStamps: 0,
      pendingStamps: 1,
      displayedStamps: 1,
      stampsRequired: 3,
      cardRevision: 2,
      pendingSources: [{ sourceId: "61300000-0000-4000-8000-000000000001", slots: 1 }],
      lastProvisionalRevocationAt: null,
      earningOpen: true,
      confirmationPending: false,
      state: "earning",
      reward: null,
      updatedAt: "2026-12-01T10:00:00Z",
    };

    const { rerender } = render(<StampCard loyalty={provisional} />);
    expect(timelineSpy).not.toHaveBeenCalled();

    // Confirm the same provisional stamp (displayed stays 1, confirmed becomes 1, pending becomes 0)
    rerender(
      <StampCard
        loyalty={{
          ...provisional,
          stamps: 1,
          confirmedStamps: 1,
          pendingStamps: 0,
          displayedStamps: 1,
          pendingSources: [],
          cardRevision: 3,
        }}
      />
    );
    expect(timelineSpy).not.toHaveBeenCalled();
  });

  it("hides StampCard and Rescue Club promotion completely when Loyalty is disabled (404)", async () => {
    vi.spyOn(api, "getCustomerSession").mockResolvedValue({
      ok: true,
      status: 200,
      session: authenticatedSession,
    });
    vi.spyOn(api, "getMyReservations").mockResolvedValue({
      ok: true,
      status: 200,
      reservations: [sampleReservation],
    });
    vi.spyOn(loyaltyApi, "getMyLoyalty").mockResolvedValue({
      ok: false,
      status: 404,
      code: "UNAVAILABLE",
      message: "Chương trình tích tem hiện chưa mở.",
    });

    render(<MyReservations />);

    expect(await screen.findByText("Túi cơm tối ấm bụng")).toBeInTheDocument();
    expect(screen.queryByTestId("vnvh-stamp-card")).not.toBeInTheDocument();
    expect(screen.queryByText(/CỨU 3 TÚI/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Golden Ticket/i)).not.toBeInTheDocument();
  });
});
