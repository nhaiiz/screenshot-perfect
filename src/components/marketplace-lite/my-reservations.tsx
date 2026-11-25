import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock3,
  Info,
  Leaf,
  LogOut,
  RefreshCw,
  Store,
  Ticket,
} from "lucide-react";
import { formatPrice } from "@/lib/marketplace/catalog";
import { formatVietnamDate, formatVietnamTimeRange } from "@/lib/marketplace/checkout";
import {
  cancelReservation,
  getCustomerSession,
  getMyReservations,
  getReservationDetail,
  isValidEmail,
  isValidUuid,
  logoutCustomer,
  normalizeEmail,
  startCustomerOtp,
  verifyCustomerOtp,
  type ConfirmedReservationData,
} from "@/lib/marketplace/reservation-api";
import { DinnerTicketCard } from "./dinner-ticket-card";
import "./dinner-ticket.css";

const destinationKey = "vnvh:ticket-destination";
const destinationLifetime = 15 * 60 * 1000;

function readDestination(requested: string | null): string | null {
  const valid = requested && isValidUuid(requested) ? requested : null;
  try {
    if (valid) {
      sessionStorage.setItem(
        destinationKey,
        JSON.stringify({ id: valid, expiresAt: Date.now() + destinationLifetime })
      );
    } else if (requested === null) {
      const saved = JSON.parse(sessionStorage.getItem(destinationKey) ?? "null");
      if (typeof saved?.id === "string" && isValidUuid(saved.id) && saved.expiresAt > Date.now()) {
        return saved.id;
      }
      sessionStorage.removeItem(destinationKey);
    }
  } catch {
    // In-memory destination still works without sessionStorage.
  }
  return valid;
}

function clearDestination() {
  try {
    sessionStorage.removeItem(destinationKey);
  } catch {
    /* Storage can be unavailable. */
  }
}

const STATUS_LABELS: Record<ConfirmedReservationData["status"], string> = {
  confirmed: "Đã giữ túi",
  cancelled: "Đã hủy",
  expired: "Đã hết giờ nhận",
};

export function MyReservations() {
  const emailInputId = useId();
  const otpInputId = useId();
  const otpHintId = useId();
  const errorAlertId = useId();

  const [state, setState] = useState<"loading" | "ready" | "signin" | "error" | "unavailable">("loading");
  const [signedInEmail, setSignedInEmail] = useState<string | undefined>(undefined);
  const [list, setList] = useState<ConfirmedReservationData[]>([]);
  const [ticket, setTicket] = useState<ConfirmedReservationData | null>(null);
  const [ticketError, setTicketError] = useState("");
  const [ticketLoading, setTicketLoading] = useState(false);

  // Dinner Pass OTP Authentication State
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Cancellation state for active reopened ticket
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState("");

  const destination = useRef<string | null>(null);
  const generation = useRef(0);
  const ticketPanelRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  async function openTicket(id: string, attempt: number) {
    setTicket(null);
    setTicketError("");
    setConfirmingCancel(false);
    setCancelError("");
    setTicketLoading(true);
    const result = await getReservationDetail(id);
    if (attempt !== generation.current) return;
    setTicketLoading(false);
    if (result.status === 401) {
      setList([]);
      setOtpSent(false);
      setCode("");
      setSignedInEmail(undefined);
      setState("signin");
    } else if (result.ok && result.reservation?.id === id) {
      clearDestination();
      setTicket(result.reservation);
    } else {
      if (result.status === 404 || result.status === 403) clearDestination();
      setTicketError(
        result.status === 404 || result.status === 403
          ? "Không tìm thấy vé trong tài khoản này."
          : "Không tải được vé. Bạn có thể chọn lại vé trong danh sách."
      );
    }
  }

  async function load() {
    const attempt = ++generation.current;
    setTicket(null);
    setTicketError("");
    setTicketLoading(false);
    setState("loading");
    // The history API returns 404 before checking identity when Reservation is disabled.
    const session = await getCustomerSession();
    if (attempt !== generation.current) return;
    if (session.status === 401 || session.session?.authenticated === false) {
      setList([]);
      setOtpSent(false);
      setCode("");
      setSignedInEmail(undefined);
      setState("signin");
      return;
    }
    if (!session.ok || session.session?.authenticated !== true) {
      setState("error");
      return;
    }

    const sessionUser = session.session.user as { id: string; email?: string } | null;
    if (sessionUser?.email) {
      setSignedInEmail(sessionUser.email);
    }

    const result = await getMyReservations();
    if (attempt !== generation.current) return;
    if (result.status === 401) {
      setList([]);
      setOtpSent(false);
      setCode("");
      setSignedInEmail(undefined);
      setState("signin");
      return;
    }
    if (!result.ok) {
      setState(result.status === 404 ? "unavailable" : "error");
      return;
    }
    setList(result.reservations);
    setState("ready");
    if (destination.current) {
      await openTicket(destination.current, attempt);
    }
  }

  useEffect(() => {
    const captureHashDestination = (openIfReady: boolean) => {
      const currentHash = window.location.hash;
      const hashParams = new URLSearchParams(currentHash.slice(1));
      const requested = hashParams.get("reservation");
      if (requested) {
        const nextId = readDestination(requested);
        destination.current = nextId;
        history.replaceState(history.state, "", location.pathname + location.search);
        if (openIfReady && nextId && stateRef.current === "ready") {
          void openTicket(nextId, generation.current);
        }
        return true;
      }
      if (currentHash) {
        history.replaceState(history.state, "", location.pathname + location.search);
      }
      return false;
    };

    if (!captureHashDestination(false)) {
      destination.current = readDestination(null);
    }

    const onHashChange = () => {
      captureHashDestination(true);
    };
    window.addEventListener("hashchange", onHashChange);
    void load();
    return () => {
      window.removeEventListener("hashchange", onHashChange);
      generation.current++;
    };
  }, []);

  async function authenticate(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError("");

    const normalizedEmail = normalizeEmail(email);
    if (!isValidEmail(normalizedEmail)) {
      setError("Vui lòng nhập địa chỉ email hợp lệ (ví dụ: ban@example.com).");
      return;
    }

    if (otpSent && !/^[0-9]{6}$/.test(code.trim())) {
      setError("Vui lòng nhập đủ 6 chữ số mã xác thực.");
      return;
    }

    setBusy(true);
    try {
      if (!otpSent) {
        const result = await startCustomerOtp(normalizedEmail);
        if (result.ok) {
          setOtpSent(true);
          setResendCooldown(60);
        } else {
          setError(result.message);
        }
      } else {
        const result = await verifyCustomerOtp(normalizedEmail, code.trim());
        if (result.ok) {
          setCode("");
          setSignedInEmail(result.data.user.email ?? normalizedEmail);
          await load();
        } else {
          setError(result.message);
        }
      }
    } catch {
      setError("Không thể xác thực lúc này. Vui lòng thử lại.");
    } finally {
      setBusy(false);
    }
  }

  async function handleResendOtp() {
    if (busy || resendCooldown > 0) return;
    const normalizedEmail = normalizeEmail(email);
    if (!isValidEmail(normalizedEmail)) return;
    setBusy(true);
    setError("");
    try {
      const result = await startCustomerOtp(normalizedEmail);
      if (result.ok) {
        setResendCooldown(60);
      } else {
        setError(result.message);
      }
    } catch {
      setError("Không thể gửi lại mã xác thực. Vui lòng thử lại.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    if (busy) return;
    setBusy(true);
    try {
      await logoutCustomer();
      clearDestination();
      destination.current = null;
      setTicket(null);
      setList([]);
      setOtpSent(false);
      setCode("");
      setSignedInEmail(undefined);
      setState("signin");
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelActiveTicket() {
    if (!ticket || cancelling) return;
    setCancelling(true);
    setCancelError("");
    try {
      const res = await cancelReservation(ticket.id);
      if (res.ok && res.reservation) {
        const updated = res.reservation;
        setTicket(updated);
        setList((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
        setConfirmingCancel(false);
      } else {
        setCancelError(res.message);
      }
    } catch {
      setCancelError("Chưa thể hủy vé lúc này. Vui lòng thử lại.");
    } finally {
      setCancelling(false);
    }
  }

  const groupedReservations = useMemo(() => {
    const active = list.filter((item) => item.status === "confirmed");
    const expired = list.filter((item) => item.status === "expired");
    const cancelled = list.filter((item) => item.status === "cancelled");
    return [
      { id: "confirmed", title: "Sắp đến giờ nhận", items: active },
      { id: "expired", title: "Đã hết hạn", items: expired },
      { id: "cancelled", title: "Đã hủy", items: cancelled },
    ].filter((group) => group.items.length > 0);
  }, [list]);

  const canCancelTicket =
    ticket?.status === "confirmed" &&
    Boolean(ticket.pickup_starts_at) &&
    new Date(ticket.pickup_starts_at).getTime() > Date.now();

  return (
    <div className="min-h-screen bg-[#F7F1E5] text-[#173F35]">
      {/* Editorial Top Bar (hidden when printing ticket) */}
      <header className="border-b border-[#DED2BE] bg-[#F7F1E5]/95 print:hidden">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link
            to="/"
            search={() => ({})}
            hash=""
            className="inline-flex min-h-[44px] items-center gap-2.5 font-serif text-lg font-semibold text-[#173F35] transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#173F35]"
          >
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#173F35] text-[#F7F1E5]">
              <Leaf size={16} aria-hidden="true" />
            </span>
            <span>Vừa Ngon Vừa Hời</span>
          </Link>

          <nav className="flex items-center gap-2 sm:gap-3" aria-label="Điều hướng tài khoản">
            <Link
              to="/explore"
              className="inline-flex min-h-[40px] items-center rounded-lg px-3 py-1.5 text-[14px] font-medium text-[#173F35] transition-colors hover:bg-[#173F35]/6 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#173F35]"
            >
              Khám phá túi
            </Link>
            {(state === "ready" || state === "unavailable") && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSignOut()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#173F35]/20 px-3 py-1.5 text-[13px] font-medium text-[#4E645B] transition-colors hover:border-[#173F35]/40 hover:text-[#173F35] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#173F35] disabled:opacity-50"
              >
                <LogOut size={14} aria-hidden="true" />
                <span>Đăng xuất</span>
              </button>
            )}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-14 print:p-0">
        {/* ===================================================================
            STATE 1: CUSTOMER AUTHENTICATION — DINNER PASS
            =================================================================== */}
        {state === "signin" && (
          <section className="mx-auto w-full max-w-[440px]" aria-labelledby="dinner-pass-heading">
            <div className="mb-6 text-center">
              <p className="text-[13px] font-semibold tracking-wider text-[#4E645B] uppercase">
                Vé của tôi · Dinner Pass
              </p>
              <h1
                id="dinner-pass-heading"
                className="mt-2 font-serif text-3xl leading-tight font-normal text-[#173F35] sm:text-[34px]"
              >
                Chào mừng bạn đến bàn ăn.
              </h1>
              <p className="mt-2.5 text-[15px] leading-relaxed text-[#4E645B]">
                Nhập email để giữ túi và xem Dinner Ticket của bạn.
              </p>
            </div>

            <div className="overflow-hidden rounded-2xl border border-[#DED2BE] bg-[#FFFCF6] shadow-[0_12px_36px_-16px_rgba(23,63,53,0.12)]">
              <div className="h-1.5 w-full bg-[#173F35]" aria-hidden="true" />

              <form onSubmit={(event) => void authenticate(event)} noValidate className="space-y-5 p-6 sm:p-7">
                {!otpSent ? (
                  <div className="space-y-2">
                    <label
                      htmlFor={emailInputId}
                      className="block text-[14px] font-semibold text-[#173F35]"
                    >
                      Email
                    </label>
                    <input
                      id={emailInputId}
                      type="email"
                      inputMode="email"
                      required
                      value={email}
                      autoComplete="email"
                      placeholder="ban@example.com"
                      aria-invalid={error ? "true" : undefined}
                      aria-describedby={error ? errorAlertId : undefined}
                      onChange={(event) => {
                        setEmail(event.target.value);
                        if (error) setError("");
                      }}
                      className="block min-h-[48px] w-full rounded-xl border border-[#DED2BE] bg-white px-4 py-3 text-[16px] text-[#173F35] placeholder:text-stone-400 transition-colors focus:border-[#173F35] focus:ring-2 focus:ring-[#173F35]/15 focus:outline-none"
                    />
                    <p className="text-[13px] leading-relaxed text-[#4E645B]">
                      Mã xác thực 6 chữ số sẽ được gửi tới hộp thư này. Không cần tạo mật khẩu.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-[#DED2BE] bg-[#F7F1E5]/70 px-3.5 py-2.5 text-[13px]">
                      <div className="min-w-0 truncate text-[#173F35]">
                        <span className="text-[#4E645B]">Email: </span>
                        <strong className="font-semibold">{normalizeEmail(email)}</strong>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setOtpSent(false);
                          setCode("");
                          setError("");
                        }}
                        className="shrink-0 font-semibold text-[#173F35] underline underline-offset-4 hover:text-[#DF5A2E] disabled:opacity-50"
                      >
                        Đổi email
                      </button>
                    </div>

                    <div className="space-y-2">
                      <label
                        htmlFor={otpInputId}
                        className="block text-[14px] font-semibold text-[#173F35]"
                      >
                        Mã 6 chữ số
                      </label>
                      <p id={otpHintId} className="text-[13px] leading-relaxed text-[#4E645B]">
                        Nhập hoặc dán mã 6 chữ số vừa được gửi đến email của bạn.
                      </p>
                      <input
                        id={otpInputId}
                        type="text"
                        required
                        pattern="[0-9]{6}"
                        maxLength={6}
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        placeholder="000000"
                        value={code}
                        aria-invalid={error ? "true" : undefined}
                        aria-describedby={error ? `${otpHintId} ${errorAlertId}` : otpHintId}
                        onChange={(event) => {
                          const digitsOnly = event.target.value.replace(/\D/g, "").slice(0, 6);
                          setCode(digitsOnly);
                          if (error) setError("");
                        }}
                        className="block min-h-[52px] w-full rounded-xl border border-[#DED2BE] bg-white px-4 py-3 text-center font-mono text-[22px] font-bold tracking-[0.35em] text-[#173F35] placeholder:tracking-[0.25em] placeholder:text-stone-300 transition-colors focus:border-[#173F35] focus:ring-2 focus:ring-[#173F35]/15 focus:outline-none"
                      />
                    </div>
                  </div>
                )}

                {error && (
                  <div
                    id={errorAlertId}
                    role="alert"
                    className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50/90 px-3.5 py-3 text-[13px] leading-relaxed text-red-800"
                  >
                    <AlertCircle size={16} className="mt-0.5 shrink-0 text-red-600" aria-hidden="true" />
                    <span>{error}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#173F35] px-5 py-3 text-[15px] font-semibold text-[#F7F1E5] transition-all hover:bg-[#102D25] active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#173F35] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {busy ? (
                    <>
                      <RefreshCw size={16} className="animate-spin" aria-hidden="true" />
                      <span>{otpSent ? "Đang xác thực..." : "Đang gửi mã..."}</span>
                    </>
                  ) : (
                    <>
                      <span>{otpSent ? "Xác thực" : "Gửi mã xác thực"}</span>
                      <ArrowRight size={16} aria-hidden="true" />
                    </>
                  )}
                </button>

                {otpSent && (
                  <div className="text-center">
                    <button
                      type="button"
                      disabled={busy || resendCooldown > 0}
                      onClick={() => void handleResendOtp()}
                      className="inline-flex min-h-[36px] items-center text-[13px] font-medium text-[#4E645B] underline-offset-4 hover:text-[#173F35] hover:underline disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {resendCooldown > 0
                        ? `Gửi lại mã sau ${resendCooldown} giây`
                        : "Chưa nhận được email? Gửi lại mã"}
                    </button>
                  </div>
                )}
              </form>
            </div>

            <p className="mt-6 text-center text-[13px] text-[#4E645B]">
              Muốn xem các phần ăn chiều nay trước?{" "}
              <Link
                to="/explore"
                className="font-semibold text-[#173F35] underline underline-offset-4 hover:text-[#DF5A2E]"
              >
                Xem thực đơn hôm nay
              </Link>
            </p>
          </section>
        )}

        {/* ===================================================================
            STATE 2: INITIAL SESSION / HISTORY LOADING
            =================================================================== */}
        {state === "loading" && (
          <section className="mx-auto max-w-2xl space-y-5" aria-live="polite">
            <div className="space-y-2">
              <h1 className="font-serif text-3xl font-normal text-[#173F35]">Vé của tôi</h1>
              <p role="status" className="text-[15px] text-[#4E645B]">
                Đang tải danh sách Dinner Ticket của bạn…
              </p>
            </div>
            <div className="space-y-3" aria-hidden="true">
              <div className="h-24 rounded-2xl border border-[#DED2BE]/70 bg-[#FFFCF6]/70 animate-pulse" />
              <div className="h-24 rounded-2xl border border-[#DED2BE]/70 bg-[#FFFCF6]/50 animate-pulse" />
            </div>
          </section>
        )}

        {/* ===================================================================
            STATE 3: RESERVATION FEATURE TEMPORARILY DISABLED (404 AFTER AUTH)
            =================================================================== */}
        {state === "unavailable" && (
          <section className="mx-auto max-w-xl">
            <div className="rounded-2xl border border-[#DED2BE] bg-[#FFFCF6] p-7 sm:p-8">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-[13px] font-medium text-emerald-900">
                <CheckCircle2 size={14} className="text-emerald-700" aria-hidden="true" />
                <span>Đã xác thực phiên khách hàng{signedInEmail ? ` · ${signedInEmail}` : ""}</span>
              </div>
              <h1 className="mt-4 font-serif text-3xl font-normal text-[#173F35]">Vé của tôi</h1>
              <p className="mt-3 text-[15px] leading-relaxed text-[#4E645B]">
                Bạn đã đăng nhập. Tính năng xem vé hiện chưa mở trên hệ thống vào thời điểm này. Vui
                lòng quay lại kiểm tra sau hoặc khám phá thực đơn hôm nay.
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link
                  to="/explore"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#173F35] px-5 py-2.5 text-[14px] font-semibold text-[#F7F1E5] transition-colors hover:bg-[#102D25]"
                >
                  <span>Khám phá thực đơn</span>
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
                <button
                  type="button"
                  onClick={() => void load()}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#173F35]/25 px-4 py-2.5 text-[14px] font-medium text-[#173F35] transition-colors hover:bg-[#173F35]/5"
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  <span>Kiểm tra lại</span>
                </button>
              </div>
            </div>
          </section>
        )}

        {/* ===================================================================
            STATE 4: NETWORK / SESSION ERROR
            =================================================================== */}
        {state === "error" && (
          <section className="mx-auto max-w-xl">
            <div className="rounded-2xl border border-[#DED2BE] bg-[#FFFCF6] p-7 sm:p-8" role="alert">
              <h1 className="font-serif text-3xl font-normal text-[#173F35]">Vé của tôi</h1>
              <p className="mt-3 text-[15px] leading-relaxed text-[#4E645B]">
                Không thể kiểm tra phiên đăng nhập hoặc tải lịch sử vé lúc này. Vui lòng kiểm tra kết
                nối mạng và thử lại.
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => void load()}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#173F35] px-5 py-2.5 text-[14px] font-semibold text-[#F7F1E5] transition-colors hover:bg-[#102D25]"
                >
                  <RefreshCw size={15} aria-hidden="true" />
                  <span>Thử lại</span>
                </button>
                <Link
                  to="/explore"
                  className="inline-flex min-h-[44px] items-center rounded-xl border border-[#173F35]/25 px-5 py-2.5 text-[14px] font-medium text-[#173F35] transition-colors hover:bg-[#173F35]/5"
                >
                  Xem thực đơn hôm nay
                </Link>
              </div>
            </div>
          </section>
        )}

        {/* ===================================================================
            STATE 5: READY — REOPENED DINNER TICKET & GROUPED RESERVATIONS
            =================================================================== */}
        {state === "ready" && (
          <div className="mx-auto max-w-3xl space-y-8">
            <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[#DED2BE] pb-5 print:hidden">
              <div>
                {signedInEmail && (
                  <p className="text-[13px] font-medium text-[#4E645B]">
                    Tài khoản: <span className="font-semibold text-[#173F35]">{signedInEmail}</span>
                  </p>
                )}
                <h1 className="mt-1 font-serif text-3xl font-normal text-[#173F35] sm:text-4xl">
                  Vé của tôi
                </h1>
                <p className="mt-1.5 text-[15px] text-[#4E645B]">
                  Chọn phiếu giữ túi để xuất trình mã nhận món khi ghé cửa hàng.
                </p>
              </div>

              <button
                type="button"
                onClick={() => void load()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#173F35]/20 bg-[#FFFCF6] px-3.5 py-1.5 text-[13px] font-medium text-[#173F35] transition-colors hover:bg-[#173F35]/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#173F35]"
              >
                <RefreshCw size={14} aria-hidden="true" />
                <span>Làm mới</span>
              </button>
            </header>

            {ticketLoading && (
              <div
                role="status"
                className="flex items-center gap-3 rounded-2xl border border-[#DED2BE] bg-[#FFFCF6] p-5 text-[14px] text-[#173F35] print:hidden"
              >
                <RefreshCw size={16} className="animate-spin text-[#173F35]" aria-hidden="true" />
                <span>Đang mở Dinner Ticket của bạn…</span>
              </div>
            )}

            {ticketError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50/90 p-4 text-[14px] text-red-900 print:hidden"
              >
                <AlertCircle size={18} className="mt-0.5 shrink-0 text-red-600" aria-hidden="true" />
                <span>{ticketError}</span>
              </div>
            )}

            {/* Active Reopened Dinner Ticket */}
            {ticket && (
              <section ref={ticketPanelRef} className="space-y-4">
                <DinnerTicketCard reservation={ticket} onClose={() => setTicket(null)} />

                {ticket.status === "confirmed" && (
                  <div className="mx-auto max-w-[540px] rounded-xl border border-[#DED2BE] bg-[#FFFCF6] px-5 py-4 print:hidden">
                    {canCancelTicket ? (
                      !confirmingCancel ? (
                        <div className="flex flex-wrap items-center justify-between gap-3 text-[13px]">
                          <span className="text-[#4E645B]">
                            Có việc đột xuất chưa thể ghé lấy trước giờ mở ca?
                          </span>
                          <button
                            type="button"
                            onClick={() => setConfirmingCancel(true)}
                            className="inline-flex min-h-[38px] items-center rounded-lg border border-red-200 px-3.5 py-1.5 font-semibold text-red-700 transition-colors hover:bg-red-50"
                          >
                            Hủy giữ túi
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-3 text-[13px]">
                          <p className="font-semibold text-red-900">
                            Xác nhận hủy phiếu giữ túi này?
                          </p>
                          <p className="text-[#4E645B]">
                            Phần ăn sẽ được hoàn lại tồn kho để khách khác có thể đặt giữ trước giờ nhận.
                          </p>
                          {cancelError && (
                            <p role="alert" className="font-semibold text-red-700">
                              {cancelError}
                            </p>
                          )}
                          <div className="flex flex-wrap gap-2.5">
                            <button
                              type="button"
                              disabled={cancelling}
                              onClick={() => void handleCancelActiveTicket()}
                              className="inline-flex min-h-[40px] items-center rounded-lg bg-red-700 px-4 py-2 font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                            >
                              {cancelling ? "Đang hủy..." : "Đồng ý hủy vé"}
                            </button>
                            <button
                              type="button"
                              disabled={cancelling}
                              onClick={() => setConfirmingCancel(false)}
                              className="inline-flex min-h-[40px] items-center rounded-lg border border-[#DED2BE] bg-white px-4 py-2 font-medium text-[#173F35] hover:bg-stone-50"
                            >
                              Giữ lại vé
                            </button>
                          </div>
                        </div>
                      )
                    ) : (
                      <p className="flex items-center gap-2 text-[13px] text-[#4E645B]">
                        <Info size={14} className="shrink-0" aria-hidden="true" />
                        <span>
                          Vé chỉ có thể hủy trước khi khung giờ nhận tại cửa hàng bắt đầu.
                        </span>
                      </p>
                    )}
                  </div>
                )}
              </section>
            )}

            {/* Reservation List or Empty State (hidden when printing ticket) */}
            <div className="space-y-7 print:hidden">
              {list.length === 0 ? (
                <section className="rounded-2xl border border-[#DED2BE] bg-[#FFFCF6] px-6 py-12 text-center">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#173F35]/8 text-[#173F35]">
                    <Ticket size={22} aria-hidden="true" />
                  </div>
                  <h2 className="mt-4 font-serif text-2xl font-normal text-[#173F35]">
                    Bạn chưa có Dinner Ticket nào.
                  </h2>
                  <p className="mx-auto mt-2 max-w-md text-[15px] leading-relaxed text-[#4E645B]">
                    Các phần ăn chiều tối từ gian bếp đối tác sẽ hiển thị tại đây ngay sau khi bạn đặt
                    giữ túi thành công.
                  </p>
                  <div className="mt-6">
                    <Link
                      to="/explore"
                      className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-[#173F35] px-6 py-3 text-[15px] font-semibold text-[#F7F1E5] transition-colors hover:bg-[#102D25]"
                    >
                      <span>Khám phá thực đơn hôm nay</span>
                      <ArrowRight size={16} aria-hidden="true" />
                    </Link>
                  </div>
                </section>
              ) : (
                groupedReservations.map((group) => (
                  <section key={group.id} className="space-y-3" aria-label={group.title}>
                    <div className="flex items-center justify-between">
                      <h2 className="text-[14px] font-semibold tracking-wide text-[#4E645B] uppercase">
                        {group.title} ({group.items.length})
                      </h2>
                    </div>

                    <ul className="space-y-3">
                      {group.items.map((item) => {
                        const isSelected = ticket?.id === item.id;
                        const timeRange = formatVietnamTimeRange(
                          item.pickup_starts_at,
                          item.pickup_ends_at
                        );
                        const dateStr = formatVietnamDate(item.active_date || item.pickup_starts_at);
                        const isItemActive = item.status === "confirmed";

                        return (
                          <li key={item.id}>
                            <button
                              type="button"
                              onClick={() => {
                                destination.current = item.id;
                                void openTicket(item.id, ++generation.current);
                                window.scrollTo({ top: 0, behavior: "smooth" });
                              }}
                              className={`group flex w-full flex-col gap-3 rounded-2xl border p-5 text-left transition-all sm:flex-row sm:items-center sm:justify-between focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#173F35] ${
                                isSelected
                                  ? "border-[#173F35] bg-[#FFFCF6] ring-1 ring-[#173F35]"
                                  : isItemActive
                                  ? "border-[#DED2BE] bg-[#FFFCF6] hover:border-[#173F35]/50"
                                  : "border-[#DED2BE]/80 bg-[#FFFCF6]/75 hover:border-[#173F35]/35"
                              }`}
                            >
                              <div className="min-w-0 space-y-1.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span
                                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${
                                      item.status === "confirmed"
                                        ? "bg-[#173F35] text-[#F7F1E5]"
                                        : item.status === "expired"
                                        ? "bg-stone-200 text-stone-700"
                                        : "bg-red-100 text-red-800"
                                    }`}
                                  >
                                    {STATUS_LABELS[item.status]}
                                  </span>
                                  <span className="text-[13px] font-medium text-[#4E645B]">
                                    Số lượng: {item.quantity} túi
                                  </span>
                                </div>

                                <div className="font-serif text-xl font-normal text-[#173F35]">
                                  {item.bag_title}
                                </div>

                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-[#4E645B]">
                                  <span className="inline-flex items-center gap-1 font-medium text-[#173F35]">
                                    <Store size={13} aria-hidden="true" />
                                    {item.store_name}
                                  </span>
                                  {(timeRange || dateStr) && (
                                    <span className="inline-flex items-center gap-1">
                                      <Clock3 size={13} aria-hidden="true" />
                                      {timeRange ? `${timeRange} · ` : ""}
                                      {dateStr}
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center justify-between gap-4 border-t border-[#DED2BE]/60 pt-3 sm:flex-col sm:items-end sm:border-t-0 sm:pt-0">
                                <div className="text-left sm:text-right">
                                  <div className="text-[12px] text-[#4E645B]">Thanh toán tại quán</div>
                                  <div className="font-serif text-lg font-bold text-[#173F35] tabular-nums">
                                    {formatPrice(item.total_price)}
                                  </div>
                                </div>

                                <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-[#173F35] transition-transform group-hover:translate-x-0.5">
                                  <span>{isSelected ? "Đang mở vé" : "Mở Dinner Ticket"}</span>
                                  <ArrowRight size={14} aria-hidden="true" />
                                </span>
                              </div>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                ))
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
