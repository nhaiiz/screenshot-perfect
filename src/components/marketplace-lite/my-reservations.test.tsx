// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MyReservations } from "./my-reservations";
import * as api from "@/lib/marketplace/reservation-api";

vi.mock("@tanstack/react-router", () => ({ Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }));

const id = "30000000-0000-4000-8000-000000000003";
const pickupCode = "CBT-123456789ABC";
const ticket = {
  id, bag_id: "20000000-0000-4000-8000-000000000003", bag_title: "Túi thử",
  store_id: "10000000-0000-4000-8000-000000000001", store_name: "Bếp thử",
  store_address: "Quận 1", customer_display_name: "Khách thử", pickup_code: pickupCode, qr_url: null, qr_expires_at: null,
  active_date: "2026-11-25", created_at: "2026-11-25T10:00:00Z", cancelled_at: null,
  pickup_starts_at: "2026-11-25T12:00:00Z", pickup_ends_at: "2026-11-25T14:00:00Z",
  quantity: 1, unit_price: 30000, total_price: 30000, status: "confirmed",
} satisfies api.ConfirmedReservationData;
const authenticatedSession = {
  authenticated: true, user: { id }, capabilities: [], expiresAt: "2026-11-25T14:00:00Z", csrfToken: "test",
} satisfies api.AuthSessionData;
const anonymousSession = { ...authenticatedSession, authenticated: false, user: null, expiresAt: null };

beforeEach(() => {
  vi.spyOn(api, "getCustomerSession").mockResolvedValue({ ok: true, status: 200, session: authenticatedSession });
  sessionStorage.clear();
  history.replaceState(null, "", `/my-reservations#reservation=${id}`);
});
afterEach(() => { vi.restoreAllMocks(); history.replaceState(null, "", "/"); });

it("reopens the requested owner ticket after OTP without sending the fragment in a URL", async () => {
  vi.mocked(api.getCustomerSession)
    .mockResolvedValueOnce({ ok: true, status: 200, session: anonymousSession })
    .mockResolvedValueOnce({ ok: true, status: 200, session: anonymousSession });
  const list = vi.spyOn(api, "getMyReservations").mockResolvedValue({ ok: true, status: 200, reservations: [ticket] });
  vi.spyOn(api, "startCustomerOtp").mockResolvedValue({ ok: true, status: 202, message: "" });
  vi.spyOn(api, "verifyCustomerOtp").mockResolvedValue({
    ok: true, data: { authenticated: true, user: { id, email: "test@example.com" },
      capabilities: [], expiresAt: "2026-11-25T14:00:00Z", csrfToken: "test" },
  });
  const detail = vi.spyOn(api, "getReservationDetail").mockResolvedValue({ ok: true, status: 200, reservation: ticket });
  const page = render(<MyReservations />);
  await screen.findByLabelText("Email");
  expect(location.hash).toBe("");
  page.unmount();
  render(<MyReservations />);
  expect(list).not.toHaveBeenCalled();
  fireEvent.change(await screen.findByLabelText("Email"), { target: { value: "test@example.com" } });
  expect(location.hash).toBe("");
  expect(detail).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /Gửi mã xác thực/i }));
  fireEvent.change(await screen.findByLabelText("Mã 6 chữ số"), { target: { value: "123456" } });
  fireEvent.click(screen.getByRole("button", { name: "Xác thực" }));
  expect(await screen.findByText(pickupCode)).toBeInTheDocument();
  expect(detail).toHaveBeenCalledWith(id);
});

it("opens OTP for a signed-out visitor even if reservation history is disabled", async () => {
  vi.mocked(api.getCustomerSession).mockResolvedValue({ ok: true, status: 200, session: anonymousSession });
  const historyApi = vi.spyOn(api, "getMyReservations").mockResolvedValue({ ok: false, status: 404, reservations: [] });
  render(<MyReservations />);
  expect(await screen.findByRole("button", { name: /Gửi mã xác thực/i })).toBeInTheDocument();
  expect(historyApi).not.toHaveBeenCalled();
  expect(screen.queryByText(/tính năng xem vé hiện chưa mở/i)).not.toBeInTheDocument();
});

it("shows a meaningful disabled message only after authentication", async () => {
  vi.spyOn(api, "getMyReservations").mockResolvedValue({ ok: false, status: 404, reservations: [] });
  const detail = vi.spyOn(api, "getReservationDetail");
  render(<MyReservations />);
  expect(await screen.findByText(/Bạn đã đăng nhập.*tính năng xem vé hiện chưa mở/i)).toBeInTheDocument();
  expect(detail).not.toHaveBeenCalled();
  expect(screen.queryByLabelText("Email")).not.toBeInTheDocument();
});

it("shows actual history when signed in and reservation history is available", async () => {
  history.replaceState(null, "", "/my-reservations");
  vi.spyOn(api, "getMyReservations").mockResolvedValue({ ok: true, status: 200, reservations: [ticket] });
  render(<MyReservations />);
  expect(await screen.findByRole("button", { name: /Túi thử.*Bếp thử/ })).toBeInTheDocument();
});

it("does not read protected history if the session check fails", async () => {
  vi.mocked(api.getCustomerSession).mockResolvedValue({ ok: false, status: 503, session: null });
  const historyApi = vi.spyOn(api, "getMyReservations");
  render(<MyReservations />);
  expect(await screen.findByRole("button", { name: "Thử lại" })).toBeInTheDocument();
  expect(historyApi).not.toHaveBeenCalled();
});

it("shows no ticket if the owner's API rejects the requested ID", async () => {
  vi.spyOn(api, "getMyReservations").mockResolvedValue({ ok: true, status: 200, reservations: [] });
  vi.spyOn(api, "getReservationDetail").mockResolvedValue({ ok: false, status: 404, reservation: null });
  render(<MyReservations />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Không tìm thấy vé trong tài khoản này.");
  expect(screen.queryByText(pickupCode)).not.toBeInTheDocument();
});

  it("shows an expired reservation without the pickup code", async () => {
  const expired = { ...ticket, status: "expired" as const };
  vi.spyOn(api, "getMyReservations").mockResolvedValue({ ok: true, status: 200, reservations: [expired] });
  vi.spyOn(api, "getReservationDetail").mockResolvedValue({ ok: true, status: 200, reservation: expired });
  render(<MyReservations />);
  await waitFor(() => expect(screen.getByRole("heading", { name: "Dinner Ticket" })).toBeInTheDocument());
  expect(screen.queryByText(pickupCode)).not.toBeInTheDocument();
});

it("captures same-route hashchange deep-links after logout and reopens after OTP", async () => {
  history.replaceState(null, "", "/my-reservations");
  sessionStorage.clear();
  vi.mocked(api.getCustomerSession)
    .mockResolvedValueOnce({ ok: true, status: 200, session: anonymousSession })
    .mockResolvedValueOnce({ ok: true, status: 200, session: authenticatedSession });
  vi.spyOn(api, "getMyReservations").mockResolvedValue({ ok: true, status: 200, reservations: [ticket] });
  vi.spyOn(api, "startCustomerOtp").mockResolvedValue({ ok: true, status: 202, message: "" });
  vi.spyOn(api, "verifyCustomerOtp").mockResolvedValue({
    ok: true,
    data: {
      authenticated: true,
      user: { id, email: "test@example.com" },
      capabilities: [],
      expiresAt: "2026-11-25T14:00:00Z",
      csrfToken: "test",
    },
  });
  const detail = vi.spyOn(api, "getReservationDetail").mockResolvedValue({ ok: true, status: 200, reservation: ticket });

  render(<MyReservations />);
  await screen.findByLabelText("Email");

  window.location.hash = `#reservation=${id}`;
  window.dispatchEvent(new HashChangeEvent("hashchange"));
  expect(location.hash).toBe("");

  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "test@example.com" } });
  fireEvent.click(screen.getByRole("button", { name: /Gửi mã xác thực/i }));
  fireEvent.change(await screen.findByLabelText("Mã 6 chữ số"), { target: { value: "123456" } });
  fireEvent.click(screen.getByRole("button", { name: "Xác thực" }));

  expect(await screen.findByText(pickupCode)).toBeInTheDocument();
  expect(detail).toHaveBeenCalledWith(id);
});