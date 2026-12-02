import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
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
import { formatPrice, type Category } from "@/lib/marketplace/catalog";
import { formatVietnamDate, formatVietnamTimeRange } from "@/lib/marketplace/checkout";
import { getMyLoyalty, type LoyaltyCardData } from "@/lib/marketplace/loyalty-api";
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
import { RewardRedemptionSheet } from "./reward-redemption-sheet";
import {
  isStampCardPreviewEnabled,
  StampCard,
  StampCardPreviewControls,
  type StampCount,
  type StampPreviewState,
} from "./stamp-card";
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

const STAMP_PREVIEW_STATES = new Set<StampPreviewState>([
  "0",
  "1",
  "2",
  "3",
  "guest",
  "unavailable",
]);

function readInitialStampPreview(): StampPreviewState | null {
  if (!isStampCardPreviewEnabled() || typeof window === "undefined") {
    return null;
  }
  const param = new URLSearchParams(window.location.search).get("stampPreview");
  if (param && STAMP_PREVIEW_STATES.has(param as StampPreviewState)) {
    return param as StampPreviewState;
  }
  return null;
}

const LOYALTY_POLL_DELAYS_MS = [5000, 10000, 20000] as const;

export function MyReservations() {
  const emailInputId = useId();
  const otpInputId = useId();
  const otpHintId = useId();
  const errorAlertId = useId();

  const stampPreviewEnabled = isStampCardPreviewEnabled();
  const [stampPreviewOverride, setStampPreviewOverride] = useState<StampPreviewState | null>(
    readInitialStampPreview
  );

  const [state, setState] = useState<"loading" | "ready" | "signin" | "error" | "unavailable">("loading");
  const [signedInEmail, setSignedInEmail] = useState<string | undefined>(undefined);
  const [list, setList] = useState<ConfirmedReservationData[]>([]);
  const [ticket, setTicket] = useState<ConfirmedReservationData | null>(null);
  const [ticketError, setTicketError] = useState("");
  const [ticketLoading, setTicketLoading] = useState(false);

  // Authoritative Rescue Club Loyalty State
  const [loyalty, setLoyalty] = useState<LoyaltyCardData | null>(null);
  const [loyaltyStatus, setLoyaltyStatus] = useState<
    "idle" | "loading" | "ready" | "unavailable" | "error"
  >("idle");
  const [loyaltyError, setLoyaltyError] = useState("");
  const [revocationNotice, setRevocationNotice] = useState<string | null>(null);
  const [redeemOpen, setRedeemOpen] = useState(false);
  const [catalogLookup, setCatalogLookup] = useState<
    ReadonlyMap<string, { image_url?: string | null; category?: Category; pickup_window?: string }>
  >(() => new Map());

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

  const activeUserIdRef = useRef<string | null>(null);
  const loyaltySeqRef = useRef(0);
  const loyaltyInFlightRef = useRef<Promise<void> | null>(null);
  const lastLoyaltyFetchAtRef = useRef(0);
  const revocationSnapshotRef = useRef<{ cardId: string | null; revocationAt: string | null } | null>(null);

  const clearCustomerLoyaltyState = useCallback(() => {
    loyaltySeqRef.current += 1;
    loyaltyInFlightRef.current = null;
    revocationSnapshotRef.current = null;
    setLoyalty(null);
    setLoyaltyStatus("idle");
    setLoyaltyError("");
    setRevocationNotice(null);
    setRedeemOpen(false);
  }, []);

  const refreshLoyalty = useCallback(
    async (options?: { force?: boolean }) => {
      if (!options?.force && loyaltyInFlightRef.current) {
        return loyaltyInFlightRef.current;
      }

      const seq = ++loyaltySeqRef.current;
      lastLoyaltyFetchAtRef.current = Date.now();
      setLoyaltyStatus((prev) => (prev === "ready" ? "ready" : "loading"));
      setLoyaltyError("");

      const task = (async () => {
        const res = await getMyLoyalty();
        if (seq !== loyaltySeqRef.current) return;

        if (!res.ok) {
          if (res.code === "UNAUTHENTICATED") {
            activeUserIdRef.current = null;
            clearCustomerLoyaltyState();
            setList([]);
            setTicket(null);
            setOtpSent(false);
            setCode("");
            setSignedInEmail(undefined);
            setState("signin");
            return;
          }
          if (res.code === "UNAVAILABLE") {
            setLoyalty(null);
            setLoyaltyStatus("unavailable");
            return;
          }
          setLoyaltyStatus("error");
          setLoyaltyError(res.message);
          return;
        }

        const nextCard = res.card;
        const previous = revocationSnapshotRef.current;
        const revocationAt = nextCard.lastProvisionalRevocationAt ?? null;
        if (previous && previous.cardId === nextCard.cardId && revocationAt &&
            previous.revocationAt !== revocationAt) {
          setRevocationNotice("Dấu tạm đã được điều chỉnh sau đối soát");
        }
        revocationSnapshotRef.current = { cardId: nextCard.cardId, revocationAt };

        setLoyalty(nextCard);
        setLoyaltyStatus(nextCard.state === "inactive" ? "unavailable" : "ready");
      })().finally(() => {
        if (seq === loyaltySeqRef.current) {
          loyaltyInFlightRef.current = null;
        }
      });

      loyaltyInFlightRef.current = task;
      return task;
    },
    [clearCustomerLoyaltyState]
  );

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
    const [result] = await Promise.all([getReservationDetail(id), refreshLoyalty()]);
    if (attempt !== generation.current) return;
    setTicketLoading(false);
    if (result.status === 401) {
      activeUserIdRef.current = null;
      clearCustomerLoyaltyState();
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
      activeUserIdRef.current = null;
      clearCustomerLoyaltyState();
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
    const nextUserId = sessionUser?.id ?? null;
    if (activeUserIdRef.current && nextUserId && activeUserIdRef.current !== nextUserId) {
      clearCustomerLoyaltyState();
    }
    activeUserIdRef.current = nextUserId;

    if (sessionUser?.email) {
      setSignedInEmail(sessionUser.email);
    }

    const [result] = await Promise.all([getMyReservations(), refreshLoyalty({ force: true })]);
    if (attempt !== generation.current) return;
    if (result.status === 401) {
      activeUserIdRef.current = null;
      clearCustomerLoyaltyState();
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

  // Refetch loyalty when returning to browser tab or window focus (authenticated only)
  useEffect(() => {
    if (state !== "ready" && state !== "unavailable") return;

    const handleResume = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      if (Date.now() - lastLoyaltyFetchAtRef.current < 2500) return;
      void refreshLoyalty();
    };

    window.addEventListener("focus", handleResume);
    document.addEventListener("visibilitychange", handleResume);
    return () => {
      window.removeEventListener("focus", handleResume);
      document.removeEventListener("visibilitychange", handleResume);
    };
  }, [refreshLoyalty, state]);

  // Bounded 5s / 10s / 20s foreground refresh when a confirmed Dinner Ticket is open
  // or provisional stamps are awaiting confirmation. Stops on close, hidden tab, logout, or 3 turns.
  useEffect(() => {
    if (state !== "ready") return;
    const isTicketActive = ticket?.status === "confirmed";
    const hasPendingStamps = (loyalty?.pendingStamps ?? 0) > 0;
    if (!isTicketActive && !hasPendingStamps) return;

    let cancelled = false;
    let timerId: number | null = null;
    let step = 0;

    const scheduleNext = () => {
      if (cancelled || step >= LOYALTY_POLL_DELAYS_MS.length) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      const delay = LOYALTY_POLL_DELAYS_MS[step]!;
      timerId = window.setTimeout(async () => {
        if (cancelled) return;
        if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
        step += 1;
        await refreshLoyalty();
        scheduleNext();
      }, delay);
    };

    scheduleNext();

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [loyalty?.pendingStamps, refreshLoyalty, state, ticket?.id, ticket?.status]);

  async function handleSignOut() {
    if (busy) return;
    setBusy(true);
    try {
      await logoutCustomer();
      activeUserIdRef.current = null;
      clearCustomerLoyaltyState();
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
        void refreshLoyalty({ force: true });
      } else {
        setCancelError(res.message);
      }
    } catch {
      setCancelError("Chưa thể hủy vé lúc này. Vui lòng thử lại.");
    } finally {
      setCancelling(false);
    }
  }

  const handleOpenRedeemSheet = useCallback(() => {
    setRedeemOpen(true);
    if (catalogLookup.size === 0 && typeof fetch === "function") {
      void fetch("/api/v2/catalog/bags", { headers: { Accept: "application/json" } })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { items?: Array<{ id: string; image_url?: string | null; category?: Category; pickup_window?: string }> } | null) => {
          if (!data?.items) return;
          const map = new Map<string, { image_url?: string | null; category?: Category; pickup_window?: string }>();
          for (const bag of data.items) {
            if (bag?.id) {
              map.set(bag.id, {
                image_url: bag.image_url ?? null,
                ...(bag.category ? { category: bag.category } : {}),
                ...(bag.pickup_window ? { pickup_window: bag.pickup_window } : {}),
              });
            }
          }
          setCatalogLookup(map);
        })
        .catch(() => {
          // B01 category fallbacks handle missing catalog metadata cleanly
        });
    }
  }, [catalogLookup.size]);

  const handleRewardRedeemed = useCallback(
    async (reservation: ConfirmedReservationData) => {
      setRedeemOpen(false);
      setTicket(reservation);
      setList((prev) => [reservation, ...prev.filter((item) => item.id !== reservation.id)]);
      const [reservationsRes] = await Promise.all([
        getMyReservations(),
        refreshLoyalty({ force: true }),
      ]);
      if (reservationsRes.ok) {
        setList(reservationsRes.reservations);
      }
    },
    [refreshLoyalty]
  );

  const handleViewHeldTicket = useCallback(() => {
    const heldTicket =
      list.find((item) => item.status === "confirmed" && Boolean(item.reward_pricing)) ??
      list.find((item) => item.status === "confirmed");
    if (heldTicket) {
      destination.current = heldTicket.id;
      void openTicket(heldTicket.id, ++generation.current);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [list]);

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
    <div className="min-h-screen bg-[#FFFFFF] text-[#182420]">
      {/* Clean Pure White Top Bar (hidden when printing ticket) */}
      <header className="sticky top-0 z-30 border-b border-[#E8E8E8] bg-[#FFFFFF]/96 backdrop-blur-md print:hidden">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-2 px-3 sm:px-6">
          <Link
            to="/"
            search={() => ({})}
            hash=""
            className="inline-flex min-h-[44px] min-w-0 items-center gap-2 font-display text-base font-bold tracking-[-0.02em] text-[#182420] transition-opacity hover:opacity-85 sm:text-lg"
          >
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-[#E55A2B] text-white">
              <Leaf size={16} aria-hidden="true" />
            </span>
            <span className="truncate">Vừa Ngon Vừa Hời</span>
          </Link>

          <nav className="flex shrink-0 items-center gap-1.5 sm:gap-2.5" aria-label="Điều hướng tài khoản">
            <Link
              to="/explore"
              className="inline-flex min-h-[38px] items-center whitespace-nowrap rounded-[10px] px-2.5 py-1.5 text-[13px] font-semibold text-[#182420] transition-colors hover:bg-[#FFF0E6] hover:text-[#C3441B] sm:px-3 sm:text-[13.5px]"
            >
              Khám phá túi
            </Link>
            {(state === "ready" || state === "unavailable") && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSignOut()}
                className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-[10px] border border-[#D4D8D6] bg-white px-2.5 py-1.5 text-[12.5px] font-semibold text-[#54625E] transition-colors hover:border-[#FF884D] hover:text-[#C3441B] disabled:opacity-50 sm:px-3"
              >
                <LogOut size={14} aria-hidden="true" />
                <span className="hidden xs:inline sm:inline">Đăng xuất</span>
              </button>
            )}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-10 print:p-0">
        {/* ===================================================================
            STATE 1: CUSTOMER AUTHENTICATION — DINNER PASS
            =================================================================== */}
        {state === "signin" && (
          <section className="mx-auto w-full max-w-[440px]" aria-labelledby="dinner-pass-heading">
            <div className="mb-6 text-center">
              <p className="inline-block rounded-full border border-[#FFD9C2] bg-[#FFF0E6] px-3 py-1 text-[11.5px] font-bold tracking-wider text-[#C3441B] uppercase">
                Vé của tôi · Dinner Pass
              </p>
              <h1
                id="dinner-pass-heading"
                className="mt-3 font-display text-3xl leading-tight font-bold tracking-[-0.02em] text-[#182420] sm:text-[34px]"
              >
                Chào mừng bạn đến bàn ăn.
              </h1>
              <p className="mt-2 text-[14.5px] leading-relaxed text-[#54625E]">
                Nhập email để giữ túi và xem Dinner Ticket của bạn.
              </p>
            </div>

            <div className="overflow-hidden rounded-[20px] border border-[#E8E8E8] bg-[#FFFFFF] shadow-[0_12px_32px_-16px_rgba(24,36,32,0.1)]">
              <div className="h-1.5 w-full bg-[#E55A2B]" aria-hidden="true" />

              <form onSubmit={(event) => void authenticate(event)} noValidate className="space-y-5 p-6 sm:p-7">
                {!otpSent ? (
                  <div className="space-y-2">
                    <label
                      htmlFor={emailInputId}
                      className="block text-[13.5px] font-semibold text-[#182420]"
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
                      className="block min-h-[48px] w-full rounded-[12px] border border-[#D4D8D6] bg-white px-4 py-3 text-[16px] text-[#182420] placeholder:text-[#8C9693] transition-colors focus:border-[#E55A2B] focus:ring-3 focus:ring-[#E55A2B]/15 focus:outline-none"
                    />
                    <p className="text-[12.5px] leading-relaxed text-[#54625E]">
                      Mã xác thực 6 chữ số sẽ được gửi tới hộp thư này. Không cần tạo mật khẩu.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2 rounded-[12px] border border-[#E8E8E8] bg-[#F7F8F7] px-3.5 py-2.5 text-[13px]">
                      <div className="min-w-0 truncate text-[#182420]">
                        <span className="text-[#54625E]">Email: </span>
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
                        className="shrink-0 font-semibold text-[#C3441B] underline underline-offset-4 hover:text-[#A63612] disabled:opacity-50"
                      >
                        Đổi email
                      </button>
                    </div>

                    <div className="space-y-2">
                      <label
                        htmlFor={otpInputId}
                        className="block text-[13.5px] font-semibold text-[#182420]"
                      >
                        Mã 6 chữ số
                      </label>
                      <p id={otpHintId} className="text-[12.5px] leading-relaxed text-[#54625E]">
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
                        className="block min-h-[52px] w-full rounded-[12px] border border-[#D4D8D6] bg-white px-4 py-3 text-center font-mono text-[22px] font-bold tracking-[0.35em] text-[#182420] placeholder:tracking-[0.25em] placeholder:text-stone-300 transition-colors focus:border-[#E55A2B] focus:ring-3 focus:ring-[#E55A2B]/15 focus:outline-none"
                      />
                    </div>
                  </div>
                )}

                {error && (
                  <div
                    id={errorAlertId}
                    role="alert"
                    className="flex items-start gap-2.5 rounded-[12px] border border-red-200 bg-red-50/90 px-3.5 py-3 text-[13px] leading-relaxed text-red-800"
                  >
                    <AlertCircle size={16} className="mt-0.5 shrink-0 text-red-600" aria-hidden="true" />
                    <span>{error}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-[12px] bg-[#C3441B] px-5 py-3 text-[15px] font-semibold text-white transition-colors hover:bg-[#A63612] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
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
                      className="inline-flex min-h-[36px] items-center text-[13px] font-semibold text-[#54625E] underline-offset-4 hover:text-[#C3441B] hover:underline disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {resendCooldown > 0
                        ? `Gửi lại mã sau ${resendCooldown} giây`
                        : "Chưa nhận được email? Gửi lại mã"}
                    </button>
                  </div>
                )}
              </form>
            </div>

            <p className="mt-6 text-center text-[13px] text-[#54625E]">
              Muốn xem các phần ăn chiều nay trước?{" "}
              <Link
                to="/explore"
                className="font-semibold text-[#C3441B] underline underline-offset-4 hover:text-[#A63612]"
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
              <h1 className="font-display text-3xl font-bold tracking-[-0.02em] text-[#182420]">Vé của tôi</h1>
              <p role="status" className="text-[15px] text-[#54625E]">
                Đang tải danh sách Dinner Ticket của bạn…
              </p>
            </div>
            <div className="space-y-3" aria-hidden="true">
              <div className="h-24 animate-pulse rounded-[20px] border border-[#E8E8E8] bg-[#F7F8F7]" />
              <div className="h-24 animate-pulse rounded-[20px] border border-[#E8E8E8] bg-[#F7F8F7]" />
            </div>
          </section>
        )}

        {/* ===================================================================
            STATE 3: RESERVATION FEATURE TEMPORARILY DISABLED (404 AFTER AUTH)
            =================================================================== */}
        {state === "unavailable" && (
          <section className="mx-auto max-w-xl">
            <div className="rounded-[20px] border border-[#E8E8E8] bg-[#F7F8F7] p-7 sm:p-8">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-[#E8F3EC] px-3 py-1 text-[13px] font-semibold text-[#287A4D]">
                <CheckCircle2 size={14} className="text-[#287A4D]" aria-hidden="true" />
                <span>Đã xác thực phiên khách hàng{signedInEmail ? ` · ${signedInEmail}` : ""}</span>
              </div>
              <h1 className="mt-4 font-display text-3xl font-bold tracking-[-0.02em] text-[#182420]">Vé của tôi</h1>
              <p className="mt-3 text-[15px] leading-relaxed text-[#54625E]">
                Bạn đã đăng nhập. Tính năng xem vé hiện chưa mở trên hệ thống vào thời điểm này. Vui
                lòng quay lại kiểm tra sau hoặc khám phá thực đơn hôm nay.
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link
                  to="/explore"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-[12px] bg-[#C3441B] px-5 py-2.5 text-[14px] font-semibold text-white transition-colors hover:bg-[#A63612]"
                >
                  <span>Khám phá thực đơn</span>
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
                <button
                  type="button"
                  onClick={() => void load()}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] border border-[#D4D8D6] bg-white px-4 py-2.5 text-[14px] font-semibold text-[#182420] transition-colors hover:bg-[#FFF0E6]"
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  <span>Kiểm tra lại</span>
                </button>
              </div>
            </div>

            {loyaltyStatus === "ready" && (
              <div className="mt-6">
                <StampCard
                  loyalty={loyalty}
                  mode="active"
                  errorMessage={loyaltyError}
                  revocationNotice={revocationNotice}
                  onRedeemClick={handleOpenRedeemSheet}
                />
              </div>
            )}
          </section>
        )}

        {/* ===================================================================
            STATE 4: NETWORK / SESSION ERROR
            =================================================================== */}
        {state === "error" && (
          <section className="mx-auto max-w-xl">
            <div className="rounded-[20px] border border-[#E8E8E8] bg-[#F7F8F7] p-7 sm:p-8" role="alert">
              <h1 className="font-display text-3xl font-bold tracking-[-0.02em] text-[#182420]">Vé của tôi</h1>
              <p className="mt-3 text-[15px] leading-relaxed text-[#54625E]">
                Không thể kiểm tra phiên đăng nhập hoặc tải lịch sử vé lúc này. Vui lòng kiểm tra kết
                nối mạng và thử lại.
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => void load()}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-[12px] bg-[#C3441B] px-5 py-2.5 text-[14px] font-semibold text-white transition-colors hover:bg-[#A63612]"
                >
                  <RefreshCw size={15} aria-hidden="true" />
                  <span>Thử lại</span>
                </button>
                <Link
                  to="/explore"
                  className="inline-flex min-h-[44px] items-center rounded-[12px] border border-[#D4D8D6] bg-white px-5 py-2.5 text-[14px] font-semibold text-[#182420] transition-colors hover:bg-[#FFF0E6]"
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
          <div className="mx-auto max-w-3xl space-y-5 sm:space-y-7">
            <header className="border-b border-[#E8E8E8] pb-3.5 print:hidden">
              <div>
                {signedInEmail && (
                  <p className="text-[13px] font-medium text-[#54625E]">
                    Tài khoản: <span className="font-semibold text-[#182420]">{signedInEmail}</span>
                  </p>
                )}
                <h1 className="mt-1 font-display text-3xl font-bold tracking-[-0.02em] text-[#182420] sm:text-4xl">
                  Vé của tôi
                </h1>
                <p className="mt-1 text-[14.5px] text-[#54625E]">
                  Chọn phiếu giữ túi để xuất trình mã nhận món khi ghé cửa hàng.
                </p>
              </div>
            </header>

            {(stampPreviewOverride || loyaltyStatus === "ready" || loyaltyStatus === "loading" || loyaltyStatus === "error" || stampPreviewEnabled) && (
              <div className="space-y-3 print:hidden">
                {stampPreviewOverride ? (
                  <StampCard
                    count={
                      stampPreviewOverride === "guest" || stampPreviewOverride === "unavailable"
                        ? 0
                        : (Number(stampPreviewOverride) as StampCount)
                    }
                    mode={
                      stampPreviewOverride === "guest"
                        ? "guest"
                        : stampPreviewOverride === "unavailable"
                          ? "unavailable"
                          : "active"
                    }
                    onPreviewIncrement={(nextCount) =>
                      setStampPreviewOverride(String(nextCount) as StampPreviewState)
                    }
                  />
                ) : loyaltyStatus === "ready" ? (
                  <StampCard
                    loyalty={loyalty}
                    mode="active"
                    errorMessage={loyaltyError}
                    revocationNotice={revocationNotice}
                    onRedeemClick={handleOpenRedeemSheet}
                    onViewHeldTicket={handleViewHeldTicket}
                  />
                ) : loyaltyStatus === "loading" ? (
                  <div
                    role="status"
                    aria-label="Đang kiểm tra trạng thái thẻ tích tem"
                    className="h-14 animate-pulse rounded-[16px] border border-[#E8E8E8] bg-[#F7F8F7]"
                  />
                ) : loyaltyStatus === "error" && loyalty ? (
                  <StampCard
                    loyalty={loyalty}
                    mode="active"
                    errorMessage={loyaltyError}
                    revocationNotice={revocationNotice}
                    onRedeemClick={handleOpenRedeemSheet}
                    onViewHeldTicket={handleViewHeldTicket}
                  />
                ) : null}
                {stampPreviewEnabled && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <StampCardPreviewControls
                      value={stampPreviewOverride ?? "0"}
                      onChange={setStampPreviewOverride}
                    />
                    {stampPreviewOverride && (
                      <button
                        type="button"
                        onClick={() => setStampPreviewOverride(null)}
                        className="min-h-[32px] rounded-[8px] border border-[#D4D8D6] bg-white px-2.5 py-1 text-[11.5px] font-semibold text-[#182420] hover:border-[#E55A2B]"
                      >
                        Dùng dữ liệu thật
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {ticketLoading && (
              <div
                role="status"
                className="flex items-center gap-3 rounded-[16px] border border-[#E8E8E8] bg-[#F7F8F7] p-5 text-[14px] text-[#182420] print:hidden"
              >
                <RefreshCw size={16} className="animate-spin text-[#E55A2B]" aria-hidden="true" />
                <span>Đang mở Dinner Ticket của bạn…</span>
              </div>
            )}

            {ticketError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-[16px] border border-red-200 bg-red-50/90 p-4 text-[14px] text-red-900 print:hidden"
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
                  <div className="mx-auto max-w-[540px] rounded-[16px] border border-[#E8E8E8] bg-[#F7F8F7] px-5 py-4 print:hidden">
                    {canCancelTicket ? (
                      !confirmingCancel ? (
                        <div className="flex flex-wrap items-center justify-between gap-3 text-[13px]">
                          <span className="text-[#54625E]">
                            Có việc đột xuất chưa thể ghé lấy trước giờ mở ca?
                          </span>
                          <button
                            type="button"
                            onClick={() => setConfirmingCancel(true)}
                            className="inline-flex min-h-[38px] items-center rounded-[10px] border border-red-200 bg-white px-3.5 py-1.5 font-semibold text-red-700 transition-colors hover:bg-red-50"
                          >
                            Hủy giữ túi
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-3 text-[13px]">
                          <p className="font-semibold text-red-900">
                            Xác nhận hủy phiếu giữ túi này?
                          </p>
                          <p className="text-[#54625E]">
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
                              className="inline-flex min-h-[40px] items-center rounded-[10px] bg-red-700 px-4 py-2 font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                            >
                              {cancelling ? "Đang hủy..." : "Đồng ý hủy vé"}
                            </button>
                            <button
                              type="button"
                              disabled={cancelling}
                              onClick={() => setConfirmingCancel(false)}
                              className="inline-flex min-h-[40px] items-center rounded-[10px] border border-[#D4D8D6] bg-white px-4 py-2 font-semibold text-[#182420] hover:bg-[#F7F8F7]"
                            >
                              Giữ lại vé
                            </button>
                          </div>
                        </div>
                      )
                    ) : (
                      <p className="flex items-center gap-2 text-[13px] text-[#54625E]">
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
                <section className="rounded-[20px] border border-[#E8E8E8] bg-[#F7F8F7] px-6 py-12 text-center">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-[14px] bg-[#FFF0E6] text-[#C3441B]">
                    <Ticket size={22} aria-hidden="true" />
                  </div>
                  <h2 className="mt-4 font-display text-2xl font-bold tracking-[-0.02em] text-[#182420]">
                    Bạn chưa có Dinner Ticket nào.
                  </h2>
                  <p className="mx-auto mt-2 max-w-md text-[14.5px] leading-relaxed text-[#54625E]">
                    Các phần ăn chiều tối từ gian bếp đối tác sẽ hiển thị tại đây ngay sau khi bạn đặt
                    giữ túi thành công.
                  </p>
                  <div className="mt-6">
                    <Link
                      to="/explore"
                      className="inline-flex min-h-[46px] items-center gap-2 rounded-[12px] bg-[#C3441B] px-6 py-3 text-[15px] font-semibold text-white transition-colors hover:bg-[#A63612]"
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
                      <h2 className="text-[12.5px] font-bold tracking-wider text-[#54625E] uppercase">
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
                              className={`group flex w-full cursor-pointer flex-col gap-3 rounded-[20px] border p-5 text-left transition-all sm:flex-row sm:items-center sm:justify-between ${
                                isSelected
                                  ? "border-[#E55A2B] bg-[#FFF0E6]/45 ring-1 ring-[#E55A2B]"
                                  : isItemActive
                                  ? "border-[#E8E8E8] bg-[#FFFFFF] hover:border-[#FF884D]"
                                  : "border-[#E8E8E8] bg-[#F7F8F7] hover:border-[#D4D8D6]"
                              }`}
                            >
                              <div className="min-w-0 space-y-1.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span
                                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-bold ${
                                      item.status === "confirmed"
                                        ? "bg-[#E8F3EC] text-[#287A4D]"
                                        : item.status === "expired"
                                        ? "bg-[#E8E8E8] text-[#54625E]"
                                        : "bg-red-100 text-red-800"
                                    }`}
                                  >
                                    {STATUS_LABELS[item.status]}
                                  </span>
                                  <span className="text-[13px] font-semibold text-[#54625E]">
                                    Số lượng: {item.quantity} túi
                                  </span>
                                  {item.reward_pricing && (
                                    <span className="inline-flex items-center rounded-full border border-[#F2A93B] bg-[#FFF6E3] px-2.5 py-0.5 text-[11px] font-bold text-[#9A5B00]">
                                      Bữa tặng
                                    </span>
                                  )}
                                </div>

                                <div className="font-display text-xl font-bold text-[#182420]">
                                  {item.bag_title}
                                </div>

                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-[#54625E]">
                                  <span className="inline-flex items-center gap-1 font-semibold text-[#182420]">
                                    <Store size={13} className="text-[#E55A2B]" aria-hidden="true" />
                                    {item.store_name}
                                  </span>
                                  {(timeRange || dateStr) && (
                                    <span className="inline-flex items-center gap-1 tabular-nums">
                                      <Clock3 size={13} aria-hidden="true" />
                                      {timeRange ? `${timeRange} · ` : ""}
                                      {dateStr}
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center justify-between gap-4 border-t border-[#E8E8E8] pt-3 sm:flex-col sm:items-end sm:border-t-0 sm:pt-0">
                                <div className="text-left sm:text-right">
                                  <div className="text-[12px] text-[#54625E]">
                                    {item.reward_pricing ? "Cần thanh toán" : "Thanh toán tại quán"}
                                  </div>
                                  <div
                                    className={`font-sans text-lg font-bold tabular-nums ${
                                      item.reward_pricing ? "text-[#287A4D]" : "text-[#E55A2B]"
                                    }`}
                                  >
                                    {item.reward_pricing
                                      ? formatPrice(item.reward_pricing.customerPayableVnd)
                                      : formatPrice(item.total_price)}
                                  </div>
                                </div>

                                <span className="inline-flex items-center gap-1 text-[13px] font-bold text-[#C3441B] transition-transform group-hover:translate-x-0.5">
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

      <RewardRedemptionSheet
        open={redeemOpen}
        rewardId={loyalty?.reward?.id ?? null}
        maxListedPriceVnd={loyalty?.reward?.maxListedPriceVnd ?? 39_000}
        catalogLookup={catalogLookup}
        onClose={() => setRedeemOpen(false)}
        onRedeemed={(reservation) => void handleRewardRedeemed(reservation)}
        onSessionExpired={() => {
          activeUserIdRef.current = null;
          clearCustomerLoyaltyState();
          setList([]);
          setTicket(null);
          setOtpSent(false);
          setCode("");
          setSignedInEmail(undefined);
          setState("signin");
        }}
        onRefreshLoyalty={() => void refreshLoyalty({ force: true })}
      />
    </div>
  );
}
