/**
 * ============================================================================
 * VỪA NGON VỪA HỜI — CUSTOMER RESERVATION FLOW
 * Real food-rescue marketplace customer reservation flow.
 *
 * Integrations:
 * 1. Request body: { bagId, quantity } (camelCase, never bag_id).
 * 2. Idempotency-Key: UUID v4 per reservation intent, preserved on retry.
 * 3. CSRF: X-CSRF-Token on all POST/PUT mutations.
 * 4. Response envelope: { ok, reservation, replayed } with canonical snake_case DTO fields.
 * 5. Device-rendered QR matrix from backend-issued qr_url via shared DinnerTicketCard.
 * 6. Structured business errors mapped to Vietnamese explanations.
 * 7. Real server availability integration.
 * 8. Customer cancellation strictly before pickupStartsAt.
 * 9. PostHog tracking: deduplicated, no replay conversions, zero PII.
 * ============================================================================
 */

import { useEffect, useRef, useState, useId } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock3,
  Copy,
  Info,
  Leaf,
  MapPin,
  RefreshCw,
  Share2,
  ShieldCheck,
  ShoppingBag,
  Ticket,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import gsap from "gsap";

import { getCategoryFallbackImage, markImageUrlFailed } from "@/lib/marketplace/bag-image-resolver";
import { formatPrice } from "@/lib/marketplace/catalog";
import {
  availabilityMessage,
  formatVietnamDate,
  isBagReservable,
  loadCheckoutBag,
  resolveBagEffectiveAvailability,
  type CheckoutBag,
} from "@/lib/marketplace/checkout";
import { useLiveClock } from "@/lib/marketplace/use-live-clock";
import {
  clearIntent,
  recordConversion,
  readIntent,
  saveIntent,
  type ReservationIntent,
} from "@/lib/marketplace/reservation-intent";
import {
  startCustomerOtp,
  verifyCustomerOtp,
  getCustomerProfile,
  getCustomerSession,
  updateCustomerProfile,
  submitReservation,
  cancelReservation,
  isValidEmail,
  isValidPhoneNumber,
  isValidOtpCode,
  normalizeEmail,
  normalizePhoneNumber,
  type ConfirmedReservationData,
} from "@/lib/marketplace/reservation-api";
import { DinnerTicketCard } from "@/components/marketplace-lite/dinner-ticket-card";
import { trackAnalyticsEvent } from "@/lib/analytics/posthog";
import "./dinner-ticket.css";

interface ReservationFlowProps {
  bagId: string;
}

export type ReservationStep = "quantity" | "otp" | "profile" | "success";

const STEPS_CONFIG = [
  { id: "quantity" as const, num: "01", label: "Số lượng" },
  { id: "otp" as const, num: "02", label: "Xác thực" },
  { id: "profile" as const, num: "03", label: "Liên hệ" },
  { id: "success" as const, num: "04", label: "Phiếu nhận" },
];

export function ReservationFlow({ bagId }: ReservationFlowProps) {
  const [attempt, setAttempt] = useState(0);
  const [load, setLoad] = useState<{ id: string; bag?: CheckoutBag | null; failed?: boolean }>();

  useEffect(() => {
    const controller = new AbortController();
    setLoad(undefined);
    void loadCheckoutBag(bagId, controller.signal)
      .then((bag) => {
        if (!controller.signal.aborted) setLoad({ id: bagId, bag });
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoad({ id: bagId, failed: true });
      });
    return () => controller.abort();
  }, [bagId, attempt]);

  if (load?.id === bagId && load.bag) return <ReservationCheckout key={bagId} bag={load.bag} />;

  const pending = load?.id !== bagId;
  return (
    <div className="min-h-screen bg-[#FFFFFF] text-[#182420]">
      <header className="border-b border-[#E8E8E8] bg-[#FFFFFF]/96 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-2 px-3 sm:px-6">
          <Link
            to="/explore"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#182420] hover:text-[#C3441B] sm:text-sm"
          >
            <ArrowLeft size={16} aria-hidden="true" />
            <span className="hidden sm:inline">Khám phá túi</span>
            <span className="sm:hidden">Quay lại</span>
          </Link>
          <Link
            to="/"
            className="truncate font-display text-base font-bold tracking-[-0.02em] text-[#182420] sm:text-lg"
          >
            Vừa Ngon Vừa Hời
          </Link>
          <Link
            to="/my-reservations"
            className="shrink-0 text-xs font-semibold text-[#C3441B] underline-offset-4 hover:underline sm:text-sm"
          >
            Vé của tôi
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-lg px-4 py-14 sm:px-6">
        <section
          className="rounded-[20px] border border-[#E8E8E8] bg-[#F7F8F7] p-6 sm:p-8"
          aria-live="polite"
        >
          <div className="mb-3 inline-flex h-11 w-11 items-center justify-center rounded-[12px] bg-[#FFF0E6] text-[#C3441B]">
            {pending ? (
              <RefreshCw size={18} className="animate-spin" aria-hidden="true" />
            ) : (
              <Leaf size={18} aria-hidden="true" />
            )}
          </div>
          <h1 className="font-display text-2xl font-bold tracking-[-0.02em] text-[#182420]">
            {pending
              ? "Đang tải thông tin phần ăn…"
              : load?.failed
                ? "Chưa thể tải thông tin phần ăn"
                : "Túi phần ăn hiện không khả dụng"}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#54625E]">
            {pending
              ? "Hệ thống đang kiểm tra số lượng và lịch nhận thực tế tại cửa hàng."
              : load?.failed
                ? "Kết nối tạm thời bị gián đoạn. Bạn có thể thử tải lại hoặc kiểm tra danh sách vé đã giữ."
                : "Phần ăn này chưa mở lịch nhận đặt hoặc không còn trong danh mục hôm nay."}
          </p>
          {!pending && (
            <div className="mt-6 flex flex-wrap items-center gap-3">
              {load?.failed && (
                <button
                  type="button"
                  onClick={() => setAttempt((value) => value + 1)}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-[12px] bg-[#C3441B] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#A63612]"
                >
                  <RefreshCw size={15} aria-hidden="true" />
                  <span>Thử lại</span>
                </button>
              )}
              <Link
                to="/explore"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-[12px] border border-[#D4D8D6] bg-white px-4 py-2.5 text-sm font-semibold text-[#182420] hover:bg-[#FFF0E6]"
              >
                <span>Xem các túi khác</span>
              </Link>
              <Link
                to="/my-reservations"
                className="inline-flex min-h-[44px] items-center px-3 py-2 text-sm font-semibold text-[#C3441B] underline underline-offset-4"
              >
                Vé của tôi
              </Link>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

function ReservationCheckout({ bag }: { bag: CheckoutBag }) {
  const stepCardRef = useRef<HTMLDivElement>(null);
  const submitLock = useRef(false);
  const emailInputId = useId();
  const otpInputId = useId();
  const phoneInputId = useId();
  const nameInputId = useId();
  const [pendingIntent, setPendingIntent] = useState<ReservationIntent | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const nowMs = useLiveClock();
  const serverAvailability = resolveBagEffectiveAvailability(bag, nowMs);
  const canReserveBag = isBagReservable(bag, nowMs);

  // Multi-step state machine
  const [currentStep, setCurrentStep] = useState<ReservationStep>("quantity");
  const [quantity, setQuantity] = useState(1);
  const [mobileSummaryOpen, setMobileSummaryOpen] = useState(false);

  // Step 2: OTP Auth state
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [otpError, setOtpError] = useState<string | null>(null);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const [resendCountdown, setResendCountdown] = useState(0);
  const [authenticatedUser, setAuthenticatedUser] = useState<{ id: string; email?: string } | null>(
    null
  );

  // Step 3: Customer profile state
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [profileError, setProfileError] = useState<string | null>(null);
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  // Step 4: Submission & Result state
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const [backendPendingNotice, setBackendPendingNotice] = useState<string | null>(null);
  const [reservationResult, setReservationResult] = useState<ConfirmedReservationData | null>(null);
  const [isReplayed, setIsReplayed] = useState(false);

  // Cancellation state
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);

  // Max selectable quantity (capped at 3 and available stock)
  const isSoldOut = bag.stock <= 0 || serverAvailability === "sold_out";
  const maxAllowedQuantity = Math.min(3, Math.max(1, bag.stock));

  // Calculate pricing breakdown
  const itemSavings = Math.max(0, bag.originalPrice - bag.rescuePrice);
  const totalPayable = bag.rescuePrice * quantity;
  const totalSavings = itemSavings * quantity;
  const formattedActiveDate = formatVietnamDate(bag.activeDate);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const current = await getCustomerSession();
        const user = current.session?.authenticated ? current.session.user : null;
        if (!active || !user) return;
        const profile = await getCustomerProfile();
        if (!active || !profile.ok) return;
        setAuthenticatedUser(user);
        if (profile.profile) {
          setCustomerName(profile.profile.full_name);
          setCustomerPhone(profile.profile.contact_phone);
        }
        const pending = readIntent(user.id, bag.id);
        if (pending) {
          setPendingIntent(pending);
          setQuantity(pending.quantity);
          setCurrentStep("profile");
        }
      } catch {
        if (active) setSubmissionError("Không đọc được yêu cầu đặt túi đã lưu trên thiết bị.");
      } finally {
        if (active) setSessionLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [bag.id]);

  // Resend countdown timer
  useEffect(() => {
    if (resendCountdown <= 0) return;
    const timer = setInterval(() => {
      setResendCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCountdown]);

  // Subtle GSAP entrance motion whenever step changes
  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion || !stepCardRef.current) return;

    gsap.fromTo(
      stepCardRef.current,
      { opacity: 0, y: 12 },
      { opacity: 1, y: 0, duration: 0.3, ease: "power2.out" }
    );
  }, [currentStep, otpSent, backendPendingNotice, reservationResult?.status]);

  const handleProceedToOtp = () => {
    if (!isBagReservable(bag, Date.now()) || sessionLoading) return;
    setCurrentStep(authenticatedUser ? "profile" : "otp");
  };

  // Step 2: Request OTP
  const handleRequestOtp = async () => {
    setEmailError(null);
    const normalized = normalizeEmail(email);

    if (!normalized) {
      setEmailError("Vui lòng nhập địa chỉ email của bạn.");
      return;
    }

    if (!isValidEmail(normalized)) {
      setEmailError("Địa chỉ email không hợp lệ (ví dụ: ban@example.com).");
      return;
    }

    setIsSendingOtp(true);
    try {
      const res = await startCustomerOtp(normalized);
      if (res.ok) {
        setOtpSent(true);
        setResendCountdown(60);
        setOtpError(null);
        toast.success("Mã xác thực đã được gửi đến email của bạn.");
      } else {
        setEmailError(res.message);
        toast.error(res.message);
      }
    } catch {
      setEmailError("Không thể kết nối đến máy chủ. Vui lòng thử lại.");
    } finally {
      setIsSendingOtp(false);
    }
  };

  // Step 2: Verify OTP
  const handleVerifyOtp = async () => {
    setOtpError(null);
    if (!isValidOtpCode(otpCode)) {
      setOtpError("Vui lòng nhập đúng 6 chữ số mã xác thực.");
      return;
    }

    setIsVerifyingOtp(true);
    try {
      const res = await verifyCustomerOtp(email, otpCode);
      if (res.ok) {
        setAuthenticatedUser(res.data.user);
        const pending = readIntent(res.data.user.id, bag.id);
        if (pending) {
          setPendingIntent(pending);
          setQuantity(pending.quantity);
        }
        toast.success("Xác thực email thành công!");

        try {
          const profileRes = await getCustomerProfile();
          if (profileRes.ok && profileRes.profile) {
            if (profileRes.profile.full_name) {
              setCustomerName(profileRes.profile.full_name);
            }
            if (profileRes.profile.contact_phone) {
              setCustomerPhone(profileRes.profile.contact_phone);
            }
          }
        } catch {
          // Profile check is non-fatal
        }

        setCurrentStep("profile");
      } else {
        setOtpError(res.message);
        toast.error(res.message);
      }
    } catch {
      setOtpError("Lỗi kết nối khi xác thực mã. Vui lòng thử lại.");
    } finally {
      setIsVerifyingOtp(false);
    }
  };

  const handleConfirmReservation = async () => {
    if (submitLock.current || !authenticatedUser) return;
    setProfileError(null);
    setSubmissionError(null);
    setBackendPendingNotice(null);
    submitLock.current = true;
    setIsSubmitting(true);

    try {
      let intent = readIntent(authenticatedUser.id, bag.id);
      let rejectedAtMs: number | null = null;
      if (!intent) {
        const preCheckNow = Date.now();
        if (!isBagReservable(bag, preCheckNow)) {
          setSubmissionError(availabilityMessage(bag, preCheckNow));
          return;
        }
        const name = customerName.trim();
        const phone = normalizePhoneNumber(customerPhone);
        if (!name || !isValidPhoneNumber(phone)) {
          setProfileError("Vui lòng nhập tên và số điện thoại Việt Nam hợp lệ.");
          return;
        }
        setIsSavingProfile(true);
        const profile = await updateCustomerProfile({ full_name: name, contact_phone: phone });
        setIsSavingProfile(false);
        if (!profile.ok) {
          setProfileError(profile.message ?? "Không lưu được hồ sơ liên hệ.");
          return;
        }
      }
      const current = await getCustomerSession();
      if (!current.session?.authenticated || current.session.user?.id !== authenticatedUser.id) {
        setAuthenticatedUser(null);
        setCurrentStep("otp");
        setOtpSent(false);
        setOtpCode("");
        setEmailError("Phiên đã đổi. Hãy đăng nhập lại bằng tài khoản đã đặt.");
        return;
      }
      if (!intent) {
        const createdIntent = await saveIntent(authenticatedUser.id, bag.id, quantity, () => {
          const lockNow = Date.now();
          if (!isBagReservable(bag, lockNow)) {
            rejectedAtMs = lockNow;
            return false;
          }
          return true;
        });
        if (!createdIntent) {
          setSubmissionError(availabilityMessage(bag, rejectedAtMs ?? Date.now()));
          return;
        }
        intent = createdIntent;
      }
      setPendingIntent(intent);
      setQuantity(intent.quantity);
      const result = await submitReservation({ ...intent, csrfToken: current.session.csrfToken });

      if (result.ok || result.cancelledReservation) {
        const ticket = result.ok ? result.reservation : result.cancelledReservation!;
        setReservationResult(ticket);
        setIsReplayed(result.ok && result.replayed);
        setCurrentStep("success");
        clearIntent(authenticatedUser.id, intent);
        setPendingIntent(null);
        if (ticket.status === "confirmed") {
          void recordConversion(ticket.id, () =>
            trackAnalyticsEvent("reservation_confirmed", {
              bag_id: ticket.bag_id,
              store_id: ticket.store_id,
              quantity: ticket.quantity,
            })
          );
        }
        return;
      }

      if (
        [
          "PROFILE_REQUIRED",
          "INTAKE_UNAVAILABLE",
          "STOCK_UNAVAILABLE",
          "BAG_UNAVAILABLE",
          "DAILY_QUOTA_EXCEEDED",
          "BAD_REQUEST",
        ].includes(result.code)
      ) {
        clearIntent(authenticatedUser.id, intent);
        setPendingIntent(null);
      }
      if (result.isBackendPending) setBackendPendingNotice(result.message);
      else setSubmissionError(result.message);
    } catch {
      setSubmissionError(
        "Chưa thể xác nhận đặt túi. Nếu có yêu cầu đang chờ, hãy thử lại với yêu cầu đó."
      );
    } finally {
      submitLock.current = false;
      setIsSubmitting(false);
      setIsSavingProfile(false);
    }
  };

  // Step 4: Customer cancellation (strictly before pickupStartsAt)
  const handleCancelReservation = async () => {
    if (!reservationResult?.id) return;
    setCancelError(null);
    setIsCancelling(true);

    try {
      const res = await cancelReservation(reservationResult.id);
      if (res.ok && res.reservation) {
        setReservationResult(res.reservation);
        setShowCancelConfirm(false);
        toast.success(res.message);

        trackAnalyticsEvent("reservation_cancelled", {
          bag_id: bag.id,
          store_id: bag.storeId,
        });
      } else {
        setCancelError(res.message);
        toast.error(res.message);
      }
    } catch {
      setCancelError("Không thể hủy phiếu lúc này. Vui lòng thử lại sau.");
    } finally {
      setIsCancelling(false);
    }
  };

  const copyReferralLink = () => {
    const link = `${typeof window !== "undefined" ? window.location.origin : ""}/`;
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(link);
    }
    toast.success("Đã sao chép liên kết giới thiệu tặng bạn bè!");
  };

  const stepOrder: ReservationStep[] = ["quantity", "otp", "profile", "success"];
  const currentStepIdx = stepOrder.indexOf(currentStep);

  const canCancelReservation =
    reservationResult?.status === "confirmed" &&
    reservationResult?.pickup_starts_at &&
    Date.now() < Date.parse(reservationResult.pickup_starts_at);

  return (
    <div className="cbt-reservation-root">
      {/* ===================================================================
          1. COMPACT EDITORIAL HEADER
          =================================================================== */}
      <header className="cbt-reservation-header print:hidden">
        <div className="cbt-reservation-header-inner">
          <Link
            to="/bags/$id"
            params={{ id: bag.id }}
            className="cbt-res-back-link"
            aria-label="Quay lại chi tiết món ăn"
          >
            <ArrowLeft size={16} aria-hidden="true" />
            <span className="hidden sm:inline">Quay lại chi tiết phần ăn</span>
            <span className="sm:hidden">Quay lại</span>
          </Link>

          <Link to="/" className="cbt-res-brand-badge" aria-label="Vừa Ngon Vừa Hời - Trang chủ">
            <span className="cbt-res-brand-title">Vừa Ngon Vừa Hời</span>
          </Link>

          <div className="cbt-res-step-counter" aria-live="polite">
            {currentStep === "quantity" && "BƯỚC 01 / 04"}
            {currentStep === "otp" && "BƯỚC 02 / 04"}
            {currentStep === "profile" && "BƯỚC 03 / 04"}
            {currentStep === "success" && "HOÀN TẤT"}
          </div>
        </div>
      </header>

      {/* ===================================================================
          2. MAIN RESERVATION COMPOSITION
          =================================================================== */}
      <main className="cbt-reservation-main">
        {/* Mobile Summary Accordion Trigger */}
        {currentStep !== "success" && (
          <div
            className="cbt-mobile-summary-trigger"
            onClick={() => setMobileSummaryOpen(!mobileSummaryOpen)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setMobileSummaryOpen(!mobileSummaryOpen);
              }
            }}
            role="button"
            tabIndex={0}
            aria-expanded={mobileSummaryOpen}
          >
            <div className="flex min-w-0 items-center gap-2">
              <ShoppingBag size={15} className="shrink-0 text-[#E55A2B]" aria-hidden="true" />
              <span className="truncate text-[#182420]">
                {quantity} × {bag.title}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="font-bold text-[#E55A2B] tabular-nums">
                {formatPrice(totalPayable)}
              </span>
              {mobileSummaryOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            </div>
          </div>
        )}

        {/* Mobile Expandable Drawer Content */}
        {currentStep !== "success" && mobileSummaryOpen && (
          <div className="mb-6 space-y-3 rounded-[16px] border border-[#E8E8E8] bg-[#F7F8F7] p-4 text-[13px] lg:hidden">
            <div>
              <div className="font-bold text-[#182420]">{bag.storeName}</div>
              <div className="mt-0.5 text-[#54625E]">{bag.storeAddress}</div>
            </div>
            <div className="flex items-center justify-between text-[#182420]">
              <span>Khung giờ nhận:</span>
              <span className="font-semibold tabular-nums">{bag.pickupWindow}</span>
            </div>
            {formattedActiveDate && (
              <div className="flex items-center justify-between text-[#182420]">
                <span>Ngày nhận:</span>
                <span className="font-medium">{formattedActiveDate}</span>
              </div>
            )}
            <div className="flex items-center justify-between text-[#182420]">
              <span>Số lượng giữ:</span>
              <span className="font-semibold">{quantity} phần</span>
            </div>
            <div className="flex items-center justify-between border-t border-[#E8E8E8] pt-2.5 text-sm font-bold text-[#182420]">
              <span>Thanh toán tại cửa hàng:</span>
              <span className="text-[#C3441B] tabular-nums">{formatPrice(totalPayable)}</span>
            </div>
          </div>
        )}

        {currentStep !== "success" ? (
          <div className="cbt-ticket-grid">
            {/* LEFT COLUMN: PROGRESS RAIL & ACTIVE INTERACTION STAGE */}
            <div className="cbt-left-stage-column">
              <nav className="cbt-progress-rail" aria-label="Tiến trình giữ túi">
                <div className="cbt-progress-track">
                  {STEPS_CONFIG.map((s, idx) => {
                    const isCompleted = currentStepIdx > idx;
                    const isCurrent = currentStep === s.id;

                    return (
                      <div key={s.id} className="contents">
                        <div
                          className={`cbt-progress-node ${
                            isCompleted ? "is-completed" : isCurrent ? "is-current" : "is-upcoming"
                          }`}
                        >
                          <div className="cbt-node-disc" aria-hidden="true">
                            {isCompleted ? <Check size={13} strokeWidth={3} /> : s.num}
                          </div>
                          <span className="cbt-node-label">{s.label}</span>
                        </div>
                        {idx < STEPS_CONFIG.length - 1 && (
                          <div
                            className={`cbt-rail-divider ${
                              currentStepIdx > idx ? "is-active" : ""
                            }`}
                            aria-hidden="true"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </nav>

              {/* Active Step Card Stage */}
              <div ref={stepCardRef} className="cbt-step-card">
                {/* =========================================================
                    STEP 1: CONFIRMATION & QUANTITY
                    ========================================================= */}
                {currentStep === "quantity" && (
                  <div>
                    <div className="cbt-step-header">
                      <span className="cbt-step-kicker">BƯỚC 01 · XÁC NHẬN PHẦN ĂN</span>
                      <h1 className="cbt-step-title">Bữa tối của bạn.</h1>
                      <p className="cbt-step-desc">
                        Kiểm tra số lượng và khung giờ nhận tại cửa hàng trước khi tạo phiếu nhận.
                      </p>
                    </div>

                    <div className="cbt-quantity-fieldset">
                      <div className="cbt-qty-header">
                        <span className="cbt-qty-label">Số lượng phần ăn muốn giữ</span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="cbt-qty-stock-pill">
                            {isSoldOut ? "Đã hết phần ăn" : `Còn ${bag.stock} phần`}
                          </span>
                          <span className="inline-flex items-center rounded-full border border-[#FFD9C2] bg-[#FFF0E6] px-2.5 py-0.5 text-[12px] font-semibold text-[#C3441B]">
                            {availabilityMessage(bag, nowMs)}
                          </span>
                        </div>
                      </div>

                      <div
                        className="cbt-quantity-grid"
                        role="radiogroup"
                        aria-label="Chọn số lượng"
                      >
                        {[1, 2, 3].slice(0, maxAllowedQuantity).map((q) => {
                          const isSelected = quantity === q;
                          const isAvailable = q <= bag.stock && !pendingIntent;
                          const qPrice = bag.rescuePrice * q;
                          const qSavings = itemSavings * q;

                          return (
                            <button
                              key={q}
                              type="button"
                              role="radio"
                              aria-checked={isSelected}
                              disabled={!isAvailable}
                              onClick={() => setQuantity(q)}
                              className={`cbt-qty-card ${isSelected ? "is-selected" : ""}`}
                            >
                              <div className="cbt-qty-card-top">
                                <span className="cbt-qty-number">{q} phần ăn</span>
                                <div className="cbt-qty-radio-indicator">
                                  {isSelected && <div className="cbt-qty-radio-inner" />}
                                </div>
                              </div>
                              <div className="cbt-qty-card-price tabular-nums">
                                {formatPrice(qPrice)}
                              </div>
                              {qSavings > 0 && (
                                <span className="cbt-qty-savings-badge">
                                  Tiết kiệm {formatPrice(qSavings)}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>

                      <p className="mt-3 text-[13px] text-[#54625E]">
                        Tối đa 3 túi/khách/ngày để chia sẻ cơ hội giữ bữa tối cho nhiều khách hàng.
                      </p>
                    </div>

                    {/* Payment Transparency Reassurance */}
                    <div className="cbt-reassurance-box" role="note">
                      <ShieldCheck size={20} className="cbt-reassurance-icon" aria-hidden="true" />
                      <p className="cbt-reassurance-copy">
                        <strong>Thanh toán tại cửa hàng:</strong> Bạn không cần thanh toán trước.
                        Chỉ thanh toán <strong>{formatPrice(totalPayable)}</strong> (tiền mặt hoặc
                        chuyển khoản) trực tiếp cho quán khi nhận túi.
                      </p>
                    </div>

                    <div className="cbt-btn-row">
                      <button
                        type="button"
                        disabled={!canReserveBag || sessionLoading}
                        onClick={handleProceedToOtp}
                        className="cbt-btn-primary"
                      >
                        <span>Tiếp tục xác thực</span>
                        <ArrowRight size={16} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                )}

                {/* =========================================================
                    STEP 2: EMAIL OTP AUTHENTICATION (DINNER PASS)
                    ========================================================= */}
                {currentStep === "otp" && (
                  <div>
                    <div className="cbt-step-header">
                      <span className="cbt-step-kicker">BƯỚC 02 · XÁC THỰC TÀI KHOẢN</span>
                      <h1 className="cbt-step-title">Xác thực tài khoản khách hàng.</h1>
                      <p className="cbt-step-desc">
                        Nhập email để nhận mã OTP 6 chữ số bảo vệ lượt giữ túi. Bạn không cần tạo hay
                        nhớ mật khẩu.
                      </p>
                    </div>

                    {!otpSent ? (
                      <form
                        noValidate
                        className="space-y-4"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleRequestOtp();
                        }}
                      >
                        <div className="cbt-input-group">
                          <label htmlFor={emailInputId} className="cbt-input-label">
                            Địa chỉ email nhận mã OTP
                          </label>
                          <input
                            id={emailInputId}
                            type="email"
                            inputMode="email"
                            autoComplete="email"
                            value={email}
                            onChange={(e) => {
                              setEmail(e.target.value);
                              setEmailError(null);
                            }}
                            aria-invalid={Boolean(emailError)}
                            placeholder="ban@example.com"
                            className="cbt-text-input"
                          />
                          {emailError ? (
                            <p className="cbt-input-error" role="alert">
                              {emailError}
                            </p>
                          ) : (
                            <p className="cbt-input-helper">
                              Mã xác thực 6 chữ số sẽ được gửi tới hộp thư này trong vài giây.
                            </p>
                          )}
                        </div>

                        <div className="cbt-reassurance-box">
                          <ShieldCheck
                            size={18}
                            className="cbt-reassurance-icon"
                            aria-hidden="true"
                          />
                          <p className="cbt-reassurance-copy">
                            <strong>Quyền riêng tư:</strong> Email chỉ dùng để xác thực tài khoản và
                            quản lý Dinner Ticket của bạn, không gửi thư quảng cáo.
                          </p>
                        </div>

                        <div className="cbt-btn-row">
                          <button
                            type="button"
                            onClick={() => setCurrentStep("quantity")}
                            className="cbt-btn-secondary"
                          >
                            ← Quay lại
                          </button>
                          <button
                            type="submit"
                            disabled={isSendingOtp}
                            className="cbt-btn-primary"
                          >
                            {isSendingOtp ? (
                              <span>Đang gửi mã…</span>
                            ) : (
                              <>
                                <span>Gửi mã xác thực</span>
                                <ArrowRight size={16} aria-hidden="true" />
                              </>
                            )}
                          </button>
                        </div>
                      </form>
                    ) : (
                      <form
                        noValidate
                        className="space-y-5"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleVerifyOtp();
                        }}
                      >
                        <div className="flex items-start gap-2.5 rounded-[12px] border border-[#E8E8E8] bg-[#F7F8F7] p-3.5 text-[13px] text-[#182420]">
                          <Info size={16} className="mt-0.5 shrink-0 text-[#C3441B]" aria-hidden="true" />
                          <div>
                            Mã 6 chữ số đã được gửi tới <strong>{email}</strong>. Vui lòng kiểm tra
                            hộp thư đến hoặc mục Thư rác.
                          </div>
                        </div>

                        <div className="cbt-input-group">
                          <label htmlFor={otpInputId} className="cbt-input-label">
                            Nhập mã xác thực 6 chữ số
                          </label>
                          <input
                            id={otpInputId}
                            type="text"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            pattern="[0-9]{6}"
                            maxLength={6}
                            value={otpCode}
                            onChange={(e) => {
                              setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6));
                              setOtpError(null);
                            }}
                            aria-invalid={Boolean(otpError)}
                            placeholder="000000"
                            className="h-14 w-full rounded-[12px] border border-[#D4D8D6] bg-white px-4 text-center font-mono text-2xl font-bold tracking-[0.35em] text-[#182420] placeholder:tracking-[0.25em] placeholder:text-stone-300 focus:border-[#E55A2B] focus:ring-3 focus:ring-[#E55A2B]/15 focus:outline-hidden"
                          />
                          {otpError ? (
                            <p className="cbt-input-error text-center" role="alert">
                              {otpError}
                            </p>
                          ) : (
                            <p className="cbt-input-helper text-center">
                              Bạn có thể dán trực tiếp mã 6 số từ email.
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              setOtpSent(false);
                              setOtpCode("");
                              setOtpError(null);
                            }}
                            className="font-semibold text-[#54625E] underline underline-offset-4 hover:text-[#C3441B]"
                          >
                            Đổi email khác
                          </button>

                          <button
                            type="button"
                            disabled={resendCountdown > 0 || isSendingOtp}
                            onClick={() => void handleRequestOtp()}
                            className={`font-semibold ${
                              resendCountdown > 0
                                ? "cursor-not-allowed text-stone-400"
                                : "text-[#C3441B] underline-offset-4 hover:underline"
                            }`}
                          >
                            {resendCountdown > 0
                              ? `Gửi lại mã sau ${resendCountdown}s`
                              : "Gửi lại mã OTP"}
                          </button>
                        </div>

                        <div className="cbt-btn-row">
                          <button
                            type="button"
                            onClick={() => setOtpSent(false)}
                            className="cbt-btn-secondary"
                          >
                            ← Quay lại
                          </button>
                          <button
                            type="submit"
                            disabled={isVerifyingOtp || otpCode.length !== 6}
                            className="cbt-btn-primary"
                          >
                            {isVerifyingOtp ? (
                              <span>Đang xác thực…</span>
                            ) : (
                              <>
                                <span>Xác nhận mã</span>
                                <ArrowRight size={16} aria-hidden="true" />
                              </>
                            )}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}

                {/* =========================================================
                    STEP 3: CUSTOMER CONTACT DETAILS
                    ========================================================= */}
                {currentStep === "profile" && (
                  <div>
                    <div className="cbt-step-header">
                      <span className="cbt-step-kicker">BƯỚC 03 · THÔNG TIN LIÊN LẠC</span>
                      <h1 className="cbt-step-title">Người nhận tại quầy.</h1>
                      <p className="cbt-step-desc">
                        Tên và số điện thoại giúp nhân viên quán đối chiếu nhanh khi bạn đến nhận
                        túi.
                      </p>
                    </div>

                    <div className="space-y-4">
                      {authenticatedUser && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[#CCE3D4] bg-[#E8F3EC] px-3.5 py-3 text-[13px] text-[#287A4D]">
                          <div className="flex items-center gap-2">
                            <CheckCircle2
                              size={16}
                              className="shrink-0 text-[#287A4D]"
                              aria-hidden="true"
                            />
                            <span>
                              Email đã xác thực
                              {authenticatedUser.email ? `: ${authenticatedUser.email}` : ""}
                            </span>
                          </div>
                          <span className="rounded-full bg-white/80 px-2.5 py-0.5 text-[11px] font-bold text-[#287A4D]">
                            Đã đăng nhập
                          </span>
                        </div>
                      )}

                      {pendingIntent && (
                        <div
                          className="rounded-[12px] border border-[#F3D8A0] bg-[#FFF6E3] p-4 text-[13px] text-[#182420]"
                          role="status"
                        >
                          <p className="font-semibold text-[#182420]">
                            Yêu cầu giữ túi đang được xác minh.
                          </p>
                          <p className="mt-1 leading-relaxed text-[#7C4A05]">
                            Bạn có thể kiểm tra lại yêu cầu đã lưu ({pendingIntent.quantity} phần) mà
                            không tạo thêm lượt giữ túi trùng lặp.
                          </p>
                        </div>
                      )}

                      <div className="cbt-input-group">
                        <label htmlFor={phoneInputId} className="cbt-input-label">
                          Số điện thoại nhận túi <span className="text-[#C3441B]">*</span>
                        </label>
                        <input
                          id={phoneInputId}
                          type="tel"
                          inputMode="tel"
                          autoComplete="tel"
                          value={customerPhone}
                          onChange={(e) => {
                            setCustomerPhone(e.target.value);
                            setProfileError(null);
                          }}
                          placeholder="Ví dụ: 0901234567"
                          className="cbt-text-input"
                        />
                        <p className="cbt-input-helper">
                          Nhân viên quán dùng số này khi cần xác nhận đơn nhận tại quầy.
                        </p>
                      </div>

                      <div className="cbt-input-group">
                        <label htmlFor={nameInputId} className="cbt-input-label">
                          Tên xưng hô tại quầy <span className="text-[#C3441B]">*</span>
                        </label>
                        <input
                          id={nameInputId}
                          type="text"
                          autoComplete="name"
                          value={customerName}
                          onChange={(e) => {
                            setCustomerName(e.target.value);
                            setProfileError(null);
                          }}
                          placeholder="Ví dụ: Hoàng Hải"
                          className="cbt-text-input"
                        />
                        <p className="cbt-input-helper">
                          Để quán ghi chú đúng tên người nhận trên túi phần ăn.
                        </p>
                      </div>

                      {profileError && (
                        <div
                          className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3.5 text-[13px] text-red-800"
                          role="alert"
                        >
                          <AlertCircle size={16} className="shrink-0 text-red-600" aria-hidden="true" />
                          <span>{profileError}</span>
                        </div>
                      )}

                      {/* Backend Pending Notice (Truthful gating) */}
                      {backendPendingNotice && (
                        <div
                          className="space-y-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-950"
                          role="status"
                        >
                          <div className="flex items-center gap-2 text-[13px] font-bold text-amber-900">
                            <Info size={16} className="shrink-0" aria-hidden="true" />
                            <span>Hệ thống đặt chỗ đang kết nối máy chủ</span>
                          </div>
                          <p className="text-[13px] leading-relaxed text-amber-900">
                            {backendPendingNotice}
                          </p>
                          <div className="flex flex-wrap gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => void handleConfirmReservation()}
                              className="cursor-pointer rounded-lg bg-amber-900 px-3.5 py-2 text-[13px] font-semibold text-amber-50 hover:bg-amber-950"
                            >
                              Thử lại
                            </button>
                            <Link
                              to="/explore"
                              className="rounded-lg border border-amber-300 bg-white px-3.5 py-2 text-[13px] font-semibold text-amber-900 hover:bg-amber-100"
                            >
                              Xem túi khác
                            </Link>
                          </div>
                        </div>
                      )}

                      {submissionError && (
                        <div
                          className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-3.5 text-[13px] text-red-800"
                          role="alert"
                        >
                          <div className="flex items-center gap-2">
                            <AlertCircle size={16} className="shrink-0 text-red-600" aria-hidden="true" />
                            <span>{submissionError}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleConfirmReservation()}
                            className="shrink-0 font-semibold underline hover:text-red-950"
                          >
                            Thử lại
                          </button>
                        </div>
                      )}

                      <div className="cbt-reassurance-box mt-3">
                        <ShieldCheck size={18} className="cbt-reassurance-icon" aria-hidden="true" />
                        <p className="cbt-reassurance-copy">
                          <strong>Thanh toán tại cửa hàng:</strong> Bạn không cần thanh toán trước.
                          Chỉ thanh toán <strong>{formatPrice(totalPayable)}</strong> khi nhận túi.
                        </p>
                      </div>

                      <div className="cbt-btn-row">
                        <button
                          type="button"
                          onClick={() => setCurrentStep("otp")}
                          className="cbt-btn-secondary"
                        >
                          ← Quay lại
                        </button>
                        <button
                          type="button"
                          disabled={isSubmitting || isSavingProfile}
                          onClick={() => void handleConfirmReservation()}
                          className="cbt-btn-primary"
                        >
                          {isSubmitting ? (
                            <span>Đang xác nhận giữ túi…</span>
                          ) : (
                            <>
                              <span>
                                {pendingIntent ? "Tiếp tục yêu cầu đã lưu" : "Xác nhận giữ túi"}
                              </span>
                              <Ticket size={16} aria-hidden="true" />
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* RIGHT COLUMN: PERSISTENT ORDER SUMMARY STUB */}
            <aside className="cbt-summary-stub" aria-label="Tóm tắt phần ăn đang giữ">
              <div className="cbt-stub-header">
                <span className="cbt-stub-header-tag">TÓM TẮT ĐẶT GIỮ</span>
                <span className="cbt-stub-header-badge">TRẢ TẠI QUẦY</span>
              </div>

              <div className="cbt-stub-photo-frame">
                <img
                  src={bag.imageUrl}
                  alt={bag.title}
                  className="cbt-stub-img"
                  onError={(e) => {
                    markImageUrlFailed(bag.imageUrl);
                    e.currentTarget.src = getCategoryFallbackImage(bag.category);
                  }}
                />
              </div>

              <div className="cbt-stub-content">
                <h2 className="cbt-stub-dish-title">{bag.title}</h2>
                <div className="cbt-stub-merchant-row">{bag.storeName}</div>

                <div className="cbt-stub-logistics-list">
                  <div className="cbt-stub-logistics-item">
                    <Clock3 size={15} aria-hidden="true" />
                    <span className="tabular-nums">
                      Khung giờ nhận: <strong>{bag.pickupWindow}</strong>
                      {formattedActiveDate ? ` · ${formattedActiveDate}` : ""}
                    </span>
                  </div>
                  <div className="cbt-stub-logistics-item">
                    <MapPin size={15} aria-hidden="true" />
                    <span>{bag.storeAddress}</span>
                  </div>
                </div>

                <div className="cbt-stub-totals-breakdown">
                  <div className="cbt-totals-row">
                    <span>Đơn giá ưu đãi:</span>
                    <span className="tabular-nums">{formatPrice(bag.rescuePrice)}</span>
                  </div>
                  <div className="cbt-totals-row">
                    <span>Số lượng giữ:</span>
                    <span className="font-bold">{quantity} phần</span>
                  </div>
                  {totalSavings > 0 && (
                    <div className="cbt-totals-row text-[#C3441B]">
                      <span>Tiết kiệm được:</span>
                      <span className="font-semibold tabular-nums">
                        {formatPrice(totalSavings)}
                      </span>
                    </div>
                  )}
                  <div className="cbt-totals-row is-grand-total">
                    <span className="text-sm font-bold">Thanh toán tại cửa hàng:</span>
                    <span className="cbt-grand-total-amount tabular-nums">
                      {formatPrice(totalPayable)}
                    </span>
                  </div>
                </div>

                <p className="cbt-stub-footer-note">
                  Bạn không cần thanh toán trước · Thanh toán trực tiếp tại quán khi nhận túi
                </p>
              </div>
            </aside>
          </div>
        ) : (
          /* =================================================================
              STEP 4: THE DINNER TICKET (SHARED SIGNATURE TICKET)
              Rendered ONLY when reservation is backend-confirmed!
              ================================================================= */
          reservationResult && (
            <div className="cbt-dinner-ticket-wrapper">
              <nav className="cbt-progress-rail mb-8 print:hidden" aria-label="Tiến trình giữ túi">
                <div className="cbt-progress-track">
                  {STEPS_CONFIG.map((s, idx) => (
                    <div key={s.id} className="contents">
                      <div className="cbt-progress-node is-completed">
                        <div className="cbt-node-disc" aria-hidden="true">
                          <Check size={13} strokeWidth={3} />
                        </div>
                        <span className="cbt-node-label">{s.label}</span>
                      </div>
                      {idx < STEPS_CONFIG.length - 1 && (
                        <div className="cbt-rail-divider is-active" aria-hidden="true" />
                      )}
                    </div>
                  ))}
                </div>
              </nav>

              <div className="cbt-ticket-success-header print:hidden">
                {reservationResult.status === "confirmed" ? (
                  <>
                    <div className="cbt-ticket-success-pill">
                      <CheckCircle2 size={14} aria-hidden="true" />
                      <span>XÁC NHẬN BỞI MÁY CHỦ</span>
                    </div>
                    <h1 className="cbt-ticket-main-headline">Phiếu Nhận Bữa Tối</h1>
                    <p className="cbt-ticket-subheadline">
                      Đưa mã QR hoặc đọc mã nhận túi trên phiếu này cho nhân viên quán trong khung
                      giờ hẹn.
                      {isReplayed && " (Phiếu nhận đã được khôi phục an toàn từ yêu cầu trước đó.)"}
                    </p>
                  </>
                ) : (
                  <>
                    <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-red-100 px-3 py-1 text-xs font-semibold tracking-wider text-red-800 uppercase">
                      <XCircle size={14} aria-hidden="true" />
                      <span>
                        {reservationResult.status === "expired"
                          ? "ĐÃ HẾT GIỜ NHẬN"
                          : "ĐÃ HỦY THEO YÊU CẦU"}
                      </span>
                    </div>
                    <h1 className="cbt-ticket-main-headline text-stone-600">
                      {reservationResult.status === "expired"
                        ? "Phiếu hết giờ nhận"
                        : "Phiếu đã hủy"}
                    </h1>
                    <p className="cbt-ticket-subheadline">
                      {reservationResult.status === "expired"
                        ? "Đã qua khung giờ nhận của phiếu này."
                        : "Phiếu đã được hủy và phần ăn đã được hoàn lại cho cửa hàng."}
                    </p>
                  </>
                )}
              </div>

              <DinnerTicketCard
                reservation={reservationResult}
                fallbackBagTitle={bag.title}
                fallbackStoreName={bag.storeName}
                fallbackStoreAddress={bag.storeAddress}
                fallbackPickupWindow={bag.pickupWindow}
                fallbackActiveDate={bag.activeDate}
                fallbackTotalPrice={totalPayable}
              />

              {/* Customer Cancellation Action Bar (Only before pickupStartsAt) */}
              {reservationResult.status === "confirmed" && (
                <div className="mx-auto mt-5 max-w-[540px] space-y-3 rounded-[16px] border border-[#E8E8E8] bg-[#F7F8F7] p-4 text-center print:hidden">
                  {canCancelReservation ? (
                    !showCancelConfirm ? (
                      <div className="flex flex-wrap items-center justify-between gap-3 text-[13px]">
                        <span className="text-left text-[#54625E]">
                          Bận đột xuất không thể ghé quán đúng hẹn?
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowCancelConfirm(true)}
                          className="cursor-pointer rounded-[10px] border border-red-200 bg-white px-3.5 py-2 text-[13px] font-semibold text-red-700 hover:bg-red-50"
                        >
                          Hủy giữ túi
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-2.5 rounded-[12px] border border-red-200 bg-red-50 p-3.5 text-left text-[13px] text-red-900">
                        <p className="font-semibold">Xác nhận hủy giữ phần ăn này?</p>
                        <p className="leading-relaxed text-red-800">
                          Phần ăn sẽ được hoàn lại ngay cho cửa hàng để phục vụ khách khác. Bạn chỉ
                          có thể hủy trước giờ bắt đầu nhận túi.
                        </p>
                        {cancelError && <p className="font-bold text-red-700">{cancelError}</p>}
                        <div className="flex flex-wrap gap-2 pt-1">
                          <button
                            type="button"
                            disabled={isCancelling}
                            onClick={() => void handleCancelReservation()}
                            className="cursor-pointer rounded-[10px] bg-red-700 px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-red-800"
                          >
                            {isCancelling ? "Đang hủy…" : "Đồng ý hủy"}
                          </button>
                          <button
                            type="button"
                            disabled={isCancelling}
                            onClick={() => setShowCancelConfirm(false)}
                            className="cursor-pointer rounded-[10px] border border-red-300 bg-white px-3.5 py-2 text-[13px] font-medium text-red-800 hover:bg-red-100"
                          >
                            Giữ lại phần ăn
                          </button>
                        </div>
                      </div>
                    )
                  ) : (
                    <p className="text-[13px] text-[#54625E]">
                      Đã bước vào khung giờ nhận túi tại quán nên không thể hủy trực tuyến.
                    </p>
                  )}
                </div>
              )}

              {/* Referral Invite Card */}
              <div className="cbt-referral-pill-card mx-auto max-w-[540px] print:hidden">
                <div>
                  <div className="cbt-ref-text-title">
                    <Share2 size={14} aria-hidden="true" />
                    <span>Rủ bạn bè cùng giữ ấm bữa tối</span>
                  </div>
                  <p className="cbt-ref-text-desc">
                    Chia sẻ Vừa Ngon Vừa Hời để thêm nhiều phần ăn ngon trong ngày được đón nhận.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={copyReferralLink}
                  className="cbt-ref-copy-btn"
                  aria-label="Sao chép liên kết giới thiệu"
                >
                  <Copy size={13} aria-hidden="true" />
                  <span>Sao chép liên kết</span>
                </button>
              </div>

              {/* Exit Navigation Actions */}
              <div className="mx-auto flex max-w-[540px] flex-col gap-3 pt-6 sm:flex-row print:hidden">
                <Link
                  to="/my-reservations"
                  search={{ reservation: reservationResult.id }}
                  className="cbt-btn-primary justify-center py-3.5 text-center text-sm"
                >
                  <span>Xem trong Vé của tôi</span>
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
                <Link
                  to="/explore"
                  className="cbt-btn-secondary justify-center py-3.5 text-center text-sm"
                >
                  Khám phá các túi khác
                </Link>
              </div>
            </div>
          )
        )}
      </main>
    </div>
  );
}
