/**
 * ============================================================================
 * CỨU BỮA TỐI — REAL RESERVATION FLOW (PR05.2 CANONICAL INTEGRATION)
 * Real food-rescue marketplace customer reservation flow.
 *
 * Integrations:
 * 1. Request body: { bagId, quantity } (camelCase, never bag_id).
 * 2. Idempotency-Key: UUID v4 per reservation intent, preserved on retry.
 * 3. CSRF: X-CSRF-Token on all POST/PUT mutations.
 * 4. Response envelope: { ok, reservation, replayed } with canonical snake_case DTO fields.
 * 5. Device-rendered QR matrix from backend-issued qr_url.
 * 6. Structured business errors mapped to Vietnamese explanations.
 * 7. Real server availability integration.
 * 8. Customer cancellation strictly before pickupStartsAt (D1).
 * 9. PostHog tracking: deduplicated, no replay conversions, zero PII.
 * ============================================================================
 */

import { useEffect, useRef, useState, useId } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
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
  QrCode,
  RefreshCw,
  Share2,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Ticket,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import gsap from "gsap";

import { catalog, formatPrice } from "@/lib/marketplace/catalog";
import bakery from "@/assets/bakery.jpg";
import dinner from "@/assets/dinner.jpg";
import { mockMarketplace } from "@/lib/marketplace/mock-service";
import { findCatalogItemByBagId, resolveBagUuid } from "@/lib/marketplace/interest-api";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import {
  startCustomerOtp,
  verifyCustomerOtp,
  getCustomerProfile,
  updateCustomerProfile,
  submitReservation,
  cancelReservation,
  isValidEmail,
  isValidPhoneNumber,
  isValidOtpCode,
  normalizeEmail,
  normalizePhoneNumber,
  mapReservationErrorMessage,
  type ConfirmedReservationData,
  type CustomerAuthUser,
} from "@/lib/marketplace/reservation-api";
import { QrMatrix } from "@/components/marketplace-lite/qr-matrix";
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
  const navigate = useNavigate();
  const stepCardRef = useRef<HTMLDivElement>(null);
  const emailInputId = useId();
  const phoneInputId = useId();
  const nameInputId = useId();

  // Canonical Idempotency Key: Exactly one UUID per reservation intent, preserved on retry/timeout
  const idempotencyKeyRef = useRef<string>(crypto.randomUUID());

  // Bag resolution: resolve canonical UUID and public catalog details
  const canonicalBagId = resolveBagUuid(bagId);
  const catalogItem = findCatalogItemByBagId(bagId);

  let initialBag: {
    id: string;
    storeId: string;
    storeName: string;
    storeAddress: string;
    storeDistrict: string;
    title: string;
    description: string;
    category: string;
    originalPrice: number;
    rescuePrice: number;
    stock: number;
    pickupWindow: string;
    activeDate: string;
    imageUrl: string;
  };

  if (catalogItem) {
    const defaultImage = catalogItem.category === "bakery" ? bakery : dinner;
    initialBag = {
      id: canonicalBagId || catalogItem.id,
      storeId: catalogItem.storeId,
      storeName: catalogItem.store,
      storeAddress: `${catalogItem.district}, TP. Hồ Chí Minh`,
      storeDistrict: catalogItem.district,
      title: catalogItem.title,
      description: catalogItem.description,
      category: catalogItem.category,
      originalPrice: catalogItem.originalPrice,
      rescuePrice: catalogItem.price,
      stock: catalogItem.stock ?? 1,
      pickupWindow: catalogItem.pickup,
      activeDate: new Date().toISOString().slice(0, 10),
      imageUrl: "image" in catalogItem && catalogItem.image ? catalogItem.image : defaultImage,
    };
  } else {
    const mockBag = mockMarketplace.getBagById(bagId) || mockMarketplace.getBags()[0];
    const fallbackCatalog = catalog[0]!;
    initialBag = {
      id: canonicalBagId || fallbackCatalog.id,
      storeId: mockBag?.storeId || fallbackCatalog.storeId,
      storeName: mockBag?.storeName || fallbackCatalog.store,
      storeAddress: mockBag?.storeAddress || `${fallbackCatalog.district}, TP. Hồ Chí Minh`,
      storeDistrict: mockBag?.storeDistrict || fallbackCatalog.district,
      title: mockBag?.title || fallbackCatalog.title,
      description: mockBag?.description || fallbackCatalog.description,
      category: mockBag?.category || fallbackCatalog.category,
      originalPrice: mockBag?.originalPrice || fallbackCatalog.originalPrice,
      rescuePrice: mockBag?.rescuePrice || fallbackCatalog.price,
      stock: mockBag?.stock ?? fallbackCatalog.stock ?? 1,
      pickupWindow: mockBag?.pickupWindow || fallbackCatalog.pickup,
      activeDate: mockBag?.activeDate || new Date().toISOString().slice(0, 10),
      imageUrl: mockBag?.imageUrl || fallbackCatalog.image,
    };
  }

  const [bag, setBag] = useState(initialBag);
  const [serverAvailability, setServerAvailability] = useState<string | null>(null);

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
  const [authenticatedUser, setAuthenticatedUser] = useState<CustomerAuthUser | null>(null);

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
  const [copiedCode, setCopiedCode] = useState(false);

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

  // Real Catalog Availability check on mount
  useEffect(() => {
    let isMounted = true;
    const fetchRealBagAvailability = async () => {
      try {
        const res = await fetch(`/api/v2/catalog/bags?store_id=${bag.storeId}`, {
          headers: { Accept: "application/json" },
        });
        if (res.ok) {
          const data = (await res.json()) as {
            items?: Array<{
              id: string;
              stock: number;
              availability?: string;
              reservationOpensAt?: string | null;
              reservationClosesAt?: string | null;
              pickupStartsAt?: string | null;
              pickupEndsAt?: string | null;
            }>;
          };
          const serverBag = data?.items?.find((b) => b.id === bag.id);
          if (serverBag && isMounted) {
            setBag((prev) => ({
              ...prev,
              stock: serverBag.stock ?? prev.stock,
            }));
            if (serverBag.availability) {
              setServerAvailability(serverBag.availability);
            }
          }
        }
      } catch {
        // Fallback to static catalog metadata
      }
    };
    void fetchRealBagAvailability();
    return () => {
      isMounted = false;
    };
  }, [bag.id, bag.storeId]);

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
      { opacity: 0, y: 14 },
      { opacity: 1, y: 0, duration: 0.35, ease: "power2.out" }
    );
  }, [currentStep, otpSent, backendPendingNotice, reservationResult?.status]);

  // Track initial flow entrance (Zero PII)
  useEffect(() => {
    trackAnalyticsEvent("reserve_click", {
      bag_id: bag.id,
      store_id: bag.storeId,
      category: bag.category,
      placement: "detail_primary",
    });
  }, [bag.id, bag.storeId, bag.category]);

  // --------------------------------------------------------------------------
  // HANDLERS
  // --------------------------------------------------------------------------

  // Step 1 -> Step 2
  const handleProceedToOtp = () => {
    if (isSoldOut) {
      toast.error("Túi cứu bữa này đã hết hàng hôm nay.");
      return;
    }
    if (serverAvailability && serverAvailability !== "open") {
      toast.info(`Trạng thái đặt túi: ${serverAvailability}`);
    }
    setCurrentStep("otp");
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
        toast.success("Xác thực email thành công!");

        // Attempt pre-filling customer profile from backend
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

  // Step 3: Submit Profile and Reservation
  const handleConfirmReservation = async () => {
    setProfileError(null);
    setSubmissionError(null);
    setBackendPendingNotice(null);

    const trimmedName = customerName.trim();
    const normalizedPhone = normalizePhoneNumber(customerPhone);

    if (!trimmedName) {
      setProfileError("Vui lòng nhập tên xưng hô của bạn tại quầy.");
      return;
    }

    if (!isValidPhoneNumber(normalizedPhone)) {
      setProfileError(
        "Số điện thoại không hợp lệ. Vui lòng nhập số điện thoại Việt Nam (ví dụ: 0901234567)."
      );
      return;
    }

    setIsSubmitting(true);
    setIsSavingProfile(true);

    try {
      // 1. Update customer profile on backend
      const profileResult = await updateCustomerProfile({
        full_name: trimmedName,
        contact_phone: normalizedPhone,
      });

      if (!profileResult.ok && profileResult.status === 400) {
        setProfileError(profileResult.message || "Thông tin liên hệ không hợp lệ.");
        setIsSubmitting(false);
        setIsSavingProfile(false);
        return;
      }
      setIsSavingProfile(false);

      // 2. Submit reservation with canonical { bagId, quantity } and Idempotency-Key
      const resResult = await submitReservation({
        bagId: bag.id,
        quantity,
        idempotencyKey: idempotencyKeyRef.current,
      });

      if (resResult.ok) {
        // Confirmed reservation from backend!
        setReservationResult(resResult.reservation);
        setIsReplayed(resResult.replayed);
        setCurrentStep("success");

        if (resResult.replayed) {
          toast.info("Phiếu giữ túi đã được bảo toàn từ yêu cầu gửi trước đó.");
        } else {
          toast.success(
            `Giữ túi thành công! Mã nhận của bạn là ${resResult.reservation.pickup_code}`
          );
          // Zero-PII analytics conversion: only recorded once for genuine new reservations
          trackAnalyticsEvent("reservation_confirmed", {
            bag_id: bag.id,
            store_id: bag.storeId,
            quantity,
          });
        }
      } else {
        if (resResult.isBackendPending) {
          setBackendPendingNotice(resResult.message);
        } else if (resResult.code === "RESERVATION_CANCELLED" && resResult.cancelledReservation) {
          setReservationResult(resResult.cancelledReservation);
          setCurrentStep("success");
          toast.info("Phiếu giữ túi này đã được hủy trước đó.");
        } else {
          setSubmissionError(resResult.message);
          toast.error(resResult.message);
        }
      }
    } catch {
      setSubmissionError("Không thể hoàn tất giữ túi lúc này. Bạn có thể bấm Thử lại an toàn.");
    } finally {
      setIsSubmitting(false);
      setIsSavingProfile(false);
    }
  };

  // Step 4: Customer cancellation (D1 rule: strictly before pickupStartsAt)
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

  const copyPickupCode = () => {
    if (reservationResult?.pickup_code) {
      void navigator.clipboard.writeText(reservationResult.pickup_code);
      setCopiedCode(true);
      toast.success(`Đã sao chép mã ${reservationResult.pickup_code}`);
      setTimeout(() => setCopiedCode(false), 2400);
    }
  };

  const referralCode = `CBT${customerPhone.slice(-4).toUpperCase() || "SAIGON"}`;

  const copyReferralLink = () => {
    const link = `${typeof window !== "undefined" ? window.location.origin : ""}/?ref=${referralCode}`;
    void navigator.clipboard.writeText(link);
    toast.success("Đã sao chép link giới thiệu tặng bạn bè!");
  };

  const stepOrder: ReservationStep[] = ["quantity", "otp", "profile", "success"];
  const currentStepIdx = stepOrder.indexOf(currentStep);

  // D1 Cancellation Window Check
  const canCancelReservation =
    reservationResult?.status === "confirmed" &&
    reservationResult?.pickup_starts_at &&
    Date.now() < Date.parse(reservationResult.pickup_starts_at);

  return (
    <div className="cbt-reservation-root">
      {/* ===================================================================
          1. COMPACT EDITORIAL HEADER
          =================================================================== */}
      <header className="cbt-reservation-header">
        <div className="cbt-reservation-header-inner">
          <Link
            to="/bags/$id"
            params={{ id: bag.id }}
            className="cbt-res-back-link"
            aria-label="Quay lại chi tiết món ăn"
          >
            <ArrowLeft size={16} />
            <span className="hidden sm:inline">Quay lại chi tiết phần ăn</span>
            <span className="sm:hidden">Quay lại</span>
          </Link>

          <Link to="/" className="cbt-res-brand-badge" aria-label="Cứu Bữa Tối - Trang chủ">
            <span className="cbt-res-brand-title">Cứu Bữa Tối</span>
            <span className="cbt-res-edition-subtitle">THE DINNER TICKET</span>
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
            role="button"
            tabIndex={0}
            aria-expanded={mobileSummaryOpen}
          >
            <div className="flex items-center gap-2">
              <ShoppingBag size={15} className="text-[#173F35]" />
              <span>
                {quantity} × {bag.title}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[#173F35] font-bold">{formatPrice(totalPayable)}</span>
              {mobileSummaryOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            </div>
          </div>
        )}

        {/* Mobile Expandable Drawer Content */}
        {currentStep !== "success" && mobileSummaryOpen && (
          <div className="lg:hidden mb-6 p-4 rounded-2xl bg-white border border-[#173F35]/15 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#173F35]">{bag.storeName}</span>
              <span className="text-[#173F35]/70">{bag.storeDistrict}</span>
            </div>
            <div className="flex items-center justify-between text-[#173F35]/80">
              <span>Khung giờ nhận:</span>
              <span className="font-semibold">{bag.pickupWindow} hôm nay</span>
            </div>
            <div className="flex items-center justify-between text-[#173F35]/80">
              <span>Số lượng giữ:</span>
              <span className="font-semibold">{quantity} phần</span>
            </div>
            <div className="pt-2 border-t border-[#173F35]/10 flex items-center justify-between font-bold text-sm text-[#173F35]">
              <span>Thanh toán tại quán:</span>
              <span>{formatPrice(totalPayable)}</span>
            </div>
          </div>
        )}

        {/* -----------------------------------------------------------------
            LAYOUT LOGIC:
            - Steps 1-3: Persistent 60:40 Grid (Interactive stage left, summary right)
            - Step 4 (Success): Centered Signature Restaurant Collection Ticket
            ----------------------------------------------------------------- */}
        {currentStep !== "success" ? (
          <div className="cbt-ticket-grid">
            {/* LEFT COLUMN (~58%): PROGRESS RAIL & ACTIVE INTERACTION STAGE */}
            <div className="cbt-left-stage-column">
              {/* Refined 4-stage Progress Rail */}
              <nav className="cbt-progress-rail" aria-label="Tiến trình giữ túi">
                <div className="cbt-progress-track">
                  {STEPS_CONFIG.map((s, idx) => {
                    const isCompleted = currentStepIdx > idx;
                    const isCurrent = currentStep === s.id;
                    const isUpcoming = currentStepIdx < idx;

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
                    STEP 1: CONFIRMATION & QUANTITY ("Bữa tối của bạn.")
                    ========================================================= */}
                {currentStep === "quantity" && (
                  <div>
                    <div className="cbt-step-header">
                      <span className="cbt-step-kicker">BƯỚC 01 · XÁC NHẬN PHẦN ĂN</span>
                      <h1 className="cbt-step-title">Bữa tối của bạn.</h1>
                      <p className="cbt-step-desc">
                        Kiểm tra số lượng và khung giờ nhận túi chiều nay trước khi nhận phiếu.
                      </p>
                    </div>

                    {/* Quantity Selector */}
                    <div className="cbt-quantity-fieldset">
                      <div className="cbt-qty-header">
                        <span className="cbt-qty-label">Số lượng phần ăn muốn giữ:</span>
                        <span className="cbt-qty-stock-pill">
                          {isSoldOut ? "Đã hết phần ăn" : `Còn ${bag.stock} phần sẵn sàng`}
                        </span>
                      </div>

                      <div
                        className="cbt-quantity-grid"
                        role="radiogroup"
                        aria-label="Chọn số lượng"
                      >
                        {[1, 2, 3].slice(0, maxAllowedQuantity).map((q) => {
                          const isSelected = quantity === q;
                          const isAvailable = q <= bag.stock;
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
                              <div className="cbt-qty-card-price">{formatPrice(qPrice)}</div>
                              <span className="cbt-qty-savings-badge">
                                Tiết kiệm {formatPrice(qSavings)}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      <p className="text-[11px] text-[#173F35]/65 mt-2.5">
                        * Tối đa 3 túi/khách/ngày theo quy định phân bổ công bằng của Cứu Bữa Tối.
                      </p>
                    </div>

                    {/* Payment Transparency Reassurance */}
                    <div className="cbt-reassurance-box" role="note">
                      <ShieldCheck size={20} className="cbt-reassurance-icon" />
                      <p className="cbt-reassurance-copy">
                        <strong>Thanh toán trực tiếp tại quán:</strong> Bạn chỉ thanh toán{" "}
                        <strong>{formatPrice(totalPayable)}</strong> (tiền mặt hoặc chuyển khoản)
                        khi nhân viên quán trao tận tay túi phần ăn. Cứu Bữa Tối không thu tiền trực
                        tuyến trước.
                      </p>
                    </div>

                    {/* Continue Action */}
                    <div className="cbt-btn-row">
                      <button
                        type="button"
                        disabled={isSoldOut}
                        onClick={handleProceedToOtp}
                        className="cbt-btn-primary"
                      >
                        <span>Tiếp tục xác thực</span>
                        <ArrowRight size={16} />
                      </button>
                    </div>
                  </div>
                )}

                {/* =========================================================
                    STEP 2: EMAIL OTP AUTHENTICATION ("Xác thực tài khoản.")
                    ========================================================= */}
                {currentStep === "otp" && (
                  <div>
                    <div className="cbt-step-header">
                      <span className="cbt-step-kicker">BƯỚC 02 · XÁC THỰC TÀI KHOẢN</span>
                      <h1 className="cbt-step-title">Xác thực tài khoản khách hàng.</h1>
                      <p className="cbt-step-desc">
                        Nhập địa chỉ email của bạn để nhận mã xác thực OTP 6 số. Không cần ghi nhớ
                        mật khẩu.
                      </p>
                    </div>

                    {!otpSent ? (
                      /* Phase 2A: Email Input */
                      <div className="space-y-4">
                        <div className="cbt-input-group">
                          <label htmlFor={emailInputId} className="cbt-input-label">
                            Địa chỉ email nhận mã OTP
                          </label>
                          <input
                            id={emailInputId}
                            type="email"
                            autoComplete="email"
                            value={email}
                            onChange={(e) => {
                              setEmail(e.target.value);
                              setEmailError(null);
                            }}
                            placeholder="ban@example.com"
                            className="cbt-text-input"
                          />
                          {emailError ? (
                            <p className="cbt-input-error">{emailError}</p>
                          ) : (
                            <p className="cbt-input-helper">
                              Mã OTP 6 chữ số sẽ được gửi ngay lập tức tới email này.
                            </p>
                          )}
                        </div>

                        <div className="cbt-reassurance-box">
                          <ShieldCheck size={18} className="cbt-reassurance-icon" />
                          <p className="cbt-reassurance-copy text-xs">
                            <strong>Bảo mật tài khoản:</strong> Chúng tôi chỉ dùng email để gửi mã xác
                            thực giữ túi và thông tin đối soát đơn hàng. Tuyệt đối không gửi thư rác.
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
                            type="button"
                            disabled={isSendingOtp}
                            onClick={handleRequestOtp}
                            className="cbt-btn-primary"
                          >
                            {isSendingOtp ? (
                              <span>Đang gửi mã...</span>
                            ) : (
                              <>
                                <span>Gửi mã xác thực</span>
                                <ArrowRight size={16} />
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    ) : (
                      /* Phase 2B: 6-Digit OTP Code Input */
                      <div className="space-y-5">
                        <div className="p-3.5 rounded-xl bg-[#173F35]/5 border border-[#173F35]/15 flex items-start gap-2.5 text-xs text-[#173F35]">
                          <Info size={16} className="shrink-0 mt-0.5 text-[#173F35]" />
                          <div>
                            Mã 6 chữ số đã gửi đến <strong>{email}</strong>. Vui lòng kiểm tra hộp
                            thư đến (hoặc thư mục rác).
                          </div>
                        </div>

                        <div className="cbt-input-group">
                          <label className="cbt-input-label text-center block mb-3">
                            Nhập mã xác thực 6 chữ số
                          </label>
                          <div className="flex justify-center">
                            <InputOTP
                              maxLength={6}
                              value={otpCode}
                              onChange={(val) => {
                                setOtpCode(val);
                                setOtpError(null);
                              }}
                            >
                              <InputOTPGroup className="gap-1.5 sm:gap-2 justify-center">
                                <InputOTPSlot
                                  index={0}
                                  className="w-8 sm:w-10 h-10 sm:h-12 text-base sm:text-lg font-bold border-[#173F35]/25 rounded-lg bg-white"
                                />
                                <InputOTPSlot
                                  index={1}
                                  className="w-8 sm:w-10 h-10 sm:h-12 text-base sm:text-lg font-bold border-[#173F35]/25 rounded-lg bg-white"
                                />
                                <InputOTPSlot
                                  index={2}
                                  className="w-8 sm:w-10 h-10 sm:h-12 text-base sm:text-lg font-bold border-[#173F35]/25 rounded-lg bg-white"
                                />
                                <InputOTPSlot
                                  index={3}
                                  className="w-8 sm:w-10 h-10 sm:h-12 text-base sm:text-lg font-bold border-[#173F35]/25 rounded-lg bg-white"
                                />
                                <InputOTPSlot
                                  index={4}
                                  className="w-8 sm:w-10 h-10 sm:h-12 text-base sm:text-lg font-bold border-[#173F35]/25 rounded-lg bg-white"
                                />
                                <InputOTPSlot
                                  index={5}
                                  className="w-8 sm:w-10 h-10 sm:h-12 text-base sm:text-lg font-bold border-[#173F35]/25 rounded-lg bg-white"
                                />
                              </InputOTPGroup>
                            </InputOTP>
                          </div>
                          {otpError && (
                            <p className="cbt-input-error text-center mt-2">{otpError}</p>
                          )}
                        </div>

                        <div className="flex items-center justify-between text-xs pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              setOtpSent(false);
                              setOtpCode("");
                              setOtpError(null);
                            }}
                            className="text-[#173F35]/70 underline hover:text-[#173F35]"
                          >
                            Đổi email khác
                          </button>

                          <button
                            type="button"
                            disabled={resendCountdown > 0 || isSendingOtp}
                            onClick={handleRequestOtp}
                            className={`font-semibold ${
                              resendCountdown > 0
                                ? "text-stone-400 cursor-not-allowed"
                                : "text-[#173F35] hover:underline"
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
                            type="button"
                            disabled={isVerifyingOtp || otpCode.length !== 6}
                            onClick={handleVerifyOtp}
                            className="cbt-btn-primary"
                          >
                            {isVerifyingOtp ? (
                              <span>Đang xác thực...</span>
                            ) : (
                              <>
                                <span>Xác nhận mã</span>
                                <ArrowRight size={16} />
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* =========================================================
                    STEP 3: CUSTOMER CONTACT DETAILS ("Người nhận tại quầy.")
                    ========================================================= */}
                {currentStep === "profile" && (
                  <div>
                    <div className="cbt-step-header">
                      <span className="cbt-step-kicker">BƯỚC 03 · THÔNG TIN LIÊN LẠC</span>
                      <h1 className="cbt-step-title">Người nhận tại quầy.</h1>
                      <p className="cbt-step-desc">
                        Số điện thoại và tên xưng hô để nhân viên đối soát, trao đúng phần ăn cho bạn
                        khi bạn đến quán.
                      </p>
                    </div>

                    <div className="space-y-4">
                      {authenticatedUser && (
                        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between text-xs text-emerald-800">
                          <div className="flex items-center gap-2">
                            <CheckCircle2 size={15} className="text-emerald-600" />
                            <span>
                              Đã xác thực email: <strong>{authenticatedUser.email}</strong>
                            </span>
                          </div>
                          <span className="text-[10px] uppercase tracking-wider font-semibold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">
                            Đã đăng nhập
                          </span>
                        </div>
                      )}

                      <div className="cbt-input-group">
                        <label htmlFor={phoneInputId} className="cbt-input-label">
                          Số điện thoại nhận túi <span className="text-[#F26A3D]">*</span>
                        </label>
                        <input
                          id={phoneInputId}
                          type="tel"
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
                          Nhân viên quán sẽ dựa vào số điện thoại này để đối chiếu khi trao túi.
                        </p>
                      </div>

                      <div className="cbt-input-group">
                        <label htmlFor={nameInputId} className="cbt-input-label">
                          Tên xưng hô tại quầy <span className="text-[#F26A3D]">*</span>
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
                          Để nhân viên quán đón tiếp và gọi đúng tên bạn khi đến nhận.
                        </p>
                      </div>

                      {profileError && (
                        <div className="p-3 bg-red-50 text-red-700 rounded-xl text-xs flex items-center gap-2">
                          <AlertCircle size={16} className="shrink-0" />
                          <span>{profileError}</span>
                        </div>
                      )}

                      {/* Backend Pending Notice (Truthful gating) */}
                      {backendPendingNotice && (
                        <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 space-y-2">
                          <div className="flex items-center gap-2 font-bold text-xs uppercase tracking-wide text-amber-800">
                            <Info size={16} />
                            <span>Hệ thống đặt chỗ đang kết nối máy chủ</span>
                          </div>
                          <p className="text-xs leading-relaxed">{backendPendingNotice}</p>
                          <div className="pt-2 flex gap-2">
                            <button
                              type="button"
                              onClick={handleConfirmReservation}
                              className="px-3 py-1.5 bg-amber-800 text-amber-50 rounded-lg text-xs font-semibold hover:bg-amber-900 cursor-pointer"
                            >
                              Thử lại
                            </button>
                            <Link
                              to="/explore"
                              className="px-3 py-1.5 bg-white border border-amber-300 text-amber-900 rounded-lg text-xs font-semibold hover:bg-amber-100"
                            >
                              Xem túi khác
                            </Link>
                          </div>
                        </div>
                      )}

                      {submissionError && (
                        <div className="p-3 bg-red-50 text-red-700 rounded-xl text-xs flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <AlertCircle size={16} className="shrink-0" />
                            <span>{submissionError}</span>
                          </div>
                          <button
                            type="button"
                            onClick={handleConfirmReservation}
                            className="text-xs font-bold underline hover:text-red-900 shrink-0"
                          >
                            Thử lại
                          </button>
                        </div>
                      )}

                      <div className="cbt-reassurance-box mt-3">
                        <ShieldCheck size={18} className="cbt-reassurance-icon" />
                        <p className="cbt-reassurance-copy text-xs">
                          <strong>Bảo vệ riêng tư:</strong> Số điện thoại chỉ phục vụ cho việc đối
                          soát nhận túi tại quán hôm nay, không gửi tin nhắn quảng cáo phiền toái.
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
                          onClick={handleConfirmReservation}
                          className="cbt-btn-primary"
                        >
                          {isSubmitting ? (
                            <span>Đang tạo phiếu nhận túi...</span>
                          ) : (
                            <>
                              <span>Xác nhận giữ túi</span>
                              <Ticket size={16} />
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* RIGHT COLUMN (~42%): PERSISTENT ORDER SUMMARY STUB */}
            <aside className="cbt-summary-stub" aria-label="Tóm tắt phần ăn đang giữ">
              <div className="cbt-stub-header">
                <span className="cbt-stub-header-tag">TẠM TÍNH PHẦN ĂN</span>
                <span className="cbt-stub-header-badge">HÔM NAY</span>
              </div>

              <div className="cbt-stub-photo-frame">
                <img src={bag.imageUrl} alt={bag.title} className="cbt-stub-img" />
              </div>

              <div className="cbt-stub-content">
                <h2 className="cbt-stub-dish-title">{bag.title}</h2>
                <div className="cbt-stub-merchant-row">
                  <span>{bag.storeName}</span> · <span>{bag.storeDistrict}</span>
                </div>

                <div className="cbt-stub-logistics-list">
                  <div className="cbt-stub-logistics-item">
                    <Clock3 size={15} />
                    <span>
                      Nhận lúc <strong>{bag.pickupWindow}</strong> hôm nay
                    </span>
                  </div>
                  <div className="cbt-stub-logistics-item">
                    <MapPin size={15} />
                    <span>{bag.storeAddress}</span>
                  </div>
                </div>

                <div className="cbt-stub-totals-breakdown">
                  <div className="cbt-totals-row">
                    <span>Đơn giá cứu bữa:</span>
                    <span>{formatPrice(bag.rescuePrice)}</span>
                  </div>
                  <div className="cbt-totals-row">
                    <span>Số lượng giữ:</span>
                    <span className="font-bold">{quantity} phần</span>
                  </div>
                  <div className="cbt-totals-row text-[#F26A3D]">
                    <span>Tiết kiệm được:</span>
                    <span className="font-semibold">{formatPrice(totalSavings)}</span>
                  </div>
                  <div className="cbt-totals-row is-grand-total">
                    <span className="font-bold text-sm">THANH TOÁN TẠI QUÁN:</span>
                    <span className="cbt-grand-total-amount">{formatPrice(totalPayable)}</span>
                  </div>
                </div>

                <p className="cbt-stub-footer-note">
                  Thanh toán trực tiếp tại quán khi nhận túi · Không thu tiền trước
                </p>
              </div>
            </aside>
          </div>
        ) : (
          /* =================================================================
              STEP 4: THE DINNER TICKET (SIGNATURE RESTAURANT COLLECTION TICKET)
              Rendered ONLY when reservation is backend-confirmed!
              ================================================================= */
          reservationResult && (
            <div className="cbt-dinner-ticket-wrapper">
              {/* Progress Rail in 100% Completed State */}
              <nav className="cbt-progress-rail mb-8" aria-label="Tiến trình giữ túi">
                <div className="cbt-progress-track">
                  {STEPS_CONFIG.map((s, idx) => (
                    <div key={s.id} className="contents">
                      <div className="cbt-progress-node is-completed">
                        <div className="cbt-node-disc">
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

              <div className="cbt-ticket-success-header">
                {reservationResult.status === "confirmed" ? (
                  <>
                    <div className="cbt-ticket-success-pill">
                      <CheckCircle2 size={14} />
                      <span>XÁC NHẬN GIỮ TÚI THÀNH CÔNG</span>
                    </div>
                    <h1 className="cbt-ticket-main-headline">Phiếu Nhận Bữa Tối</h1>
                    <p className="cbt-ticket-subheadline">
                      Xuất trình phiếu này cho nhân viên tại quầy thu ngân khi bạn đến nhận túi cứu bữa.
                      {isReplayed && " (Phiếu nhận đã được bảo toàn an toàn từ giao dịch trước)"}
                    </p>
                  </>
                ) : (
                  <>
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-red-100 text-red-800 rounded-full text-xs font-semibold uppercase tracking-wider mb-2">
                      <XCircle size={14} />
                      <span>ĐÃ HỦY THEO YÊU CẦU</span>
                    </div>
                    <h1 className="cbt-ticket-main-headline text-stone-600">Phiếu Đã Hủy</h1>
                    <p className="cbt-ticket-subheadline">
                      Bạn đã hủy giữ phần ăn này thành công. Suất ăn đã được hoàn lại cho quán.
                    </p>
                  </>
                )}
              </div>

              {/* Physical Restaurant Collection Ticket Card */}
              <article className="cbt-restaurant-ticket" aria-label="Phiếu nhận túi Cứu Bữa Tối">
                {/* Upper Stub: Restaurant & Issue Metadata */}
                <div className="cbt-ticket-top-stub">
                  <div className="cbt-ticket-watermark-row">
                    <Leaf size={16} />
                    <span>CỨU BỮA TỐI · PHIẾU NHẬN MÓN</span>
                  </div>
                  {reservationResult.status === "confirmed" ? (
                    <span className="cbt-ticket-verified-tag">XÁC NHẬN BỞI MÁY CHỦ</span>
                  ) : (
                    <span className="cbt-ticket-cancelled-tag">ĐÃ HỦY BỎ</span>
                  )}
                </div>

                {/* Perforation Line with Side Notches */}
                <div className="cbt-ticket-perforation-divider" aria-hidden="true">
                  <div className="cbt-perforation-notch-left" />
                  <div className="cbt-perforation-dashed-line" />
                  <div className="cbt-perforation-notch-right" />
                </div>

                {/* Main Body: Large Pickup Code & Quick Copy */}
                <div className="cbt-ticket-body-stub">
                  {reservationResult.status === "confirmed" && reservationResult.pickup_code ? (
                    <>
                      <div className="cbt-ticket-code-label">MÃ NHẬN TÚI ĐỘC BẢN CỦA BẠN</div>
                      <div
                        className="cbt-ticket-pickup-code selection:bg-[#F26A3D] selection:text-white"
                        aria-label={`Mã nhận túi: ${reservationResult.pickup_code}`}
                      >
                        {reservationResult.pickup_code}
                      </div>
                      <button
                        type="button"
                        onClick={copyPickupCode}
                        className="cbt-ticket-copy-btn cursor-pointer"
                        aria-label="Sao chép mã nhận túi"
                      >
                        {copiedCode ? (
                          <>
                            <Check size={14} className="text-emerald-700" />
                            <span>Đã sao chép!</span>
                          </>
                        ) : (
                          <>
                            <Copy size={14} />
                            <span>Sao chép mã</span>
                          </>
                        )}
                      </button>
                    </>
                  ) : (
                    <div className="py-4 text-center text-stone-500 text-sm">
                      Mã nhận túi đã hết hiệu lực do phiếu đã được hủy.
                    </div>
                  )}

                  {/* QR Matrix Block (Backend-Issued qr_url rendered on device) */}
                  {reservationResult.status === "confirmed" && reservationResult.qr_url && (
                    <div className="cbt-ticket-qr-block">
                      <div className="cbt-qr-matrix-box">
                        <QrMatrix value={reservationResult.qr_url} size={60} />
                      </div>
                      <div className="cbt-qr-info">
                        <span className="cbt-qr-tag">MÃ QUÉT TẠI QUẦY (VERIFIED)</span>
                        <p className="cbt-qr-caption">
                          Xuất trình mã này cho thu ngân khi nhận túi. Mã QR bảo mật có hiệu lực đến{" "}
                          {reservationResult.qr_expires_at
                            ? new Date(reservationResult.qr_expires_at).toLocaleTimeString("vi-VN", {
                                hour: "2-digit",
                                minute: "2-digit",
                              })
                            : bag.pickupWindow}
                          .
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Metadata Ledger */}
                  <div className="cbt-ticket-metadata-ledger">
                    <div className="cbt-ledger-group">
                      <span className="cbt-ledger-label">Phần ăn & Số lượng</span>
                      <span className="cbt-ledger-value">
                        {reservationResult.quantity} × {reservationResult.bag_title || bag.title}
                      </span>
                      <span className="cbt-ledger-subvalue">Chế biến tươi trong ngày</span>
                    </div>

                    <div className="cbt-ledger-group">
                      <span className="cbt-ledger-label">Quán đối tác</span>
                      <span className="cbt-ledger-value">
                        {reservationResult.store_name || bag.storeName}
                      </span>
                      <span className="cbt-ledger-subvalue">
                        {reservationResult.store_address || bag.storeAddress}
                      </span>
                    </div>

                    <div className="cbt-ledger-group">
                      <span className="cbt-ledger-label">Khung giờ nhận</span>
                      <span className="cbt-ledger-value">
                        {reservationResult.pickup_starts_at && reservationResult.pickup_ends_at
                          ? `${new Date(reservationResult.pickup_starts_at).toLocaleTimeString(
                              "vi-VN",
                              { hour: "2-digit", minute: "2-digit" }
                            )} – ${new Date(reservationResult.pickup_ends_at).toLocaleTimeString(
                              "vi-VN",
                              { hour: "2-digit", minute: "2-digit" }
                            )}`
                          : bag.pickupWindow}
                      </span>
                      <span className="cbt-ledger-subvalue">
                        Hôm nay ({reservationResult.active_date || bag.activeDate})
                      </span>
                    </div>

                    <div className="cbt-ledger-group">
                      <span className="cbt-ledger-label">Thanh toán tại quán</span>
                      <span className="cbt-ledger-value text-[#F26A3D]">
                        {formatPrice(reservationResult.total_price || totalPayable)}
                      </span>
                      <span className="cbt-ledger-subvalue">Tiền mặt hoặc chuyển khoản VietQR</span>
                    </div>
                  </div>
                </div>

                {/* Instruction Card */}
                {reservationResult.status === "confirmed" ? (
                  <div className="cbt-ticket-instruction-card">
                    <div className="cbt-instruction-heading">
                      <Store size={15} />
                      <span>Hướng dẫn nhận túi văn minh</span>
                    </div>
                    <p className="cbt-instruction-p">
                      Đến quầy quán trong khung giờ nhận, đọc mã{" "}
                      <strong>{reservationResult.pickup_code}</strong> và thanh toán số tiền{" "}
                      <strong>
                        {formatPrice(reservationResult.total_price || totalPayable)}
                      </strong>
                      . Quán đã chuẩn bị sẵn sàng phần ăn dành riêng cho bạn!
                    </p>
                  </div>
                ) : (
                  <div className="cbt-ticket-instruction-card bg-stone-50 border-stone-200">
                    <div className="cbt-instruction-heading text-stone-700">
                      <Info size={15} />
                      <span>Thông tin hoàn trả</span>
                    </div>
                    <p className="cbt-instruction-p text-stone-600">
                      Suất ăn đã được giải phóng trên hệ thống. Bạn có thể chọn túi cứu bữa khác tại
                      mục Khám phá.
                    </p>
                  </div>
                )}
              </article>

              {/* D1 Cancellation Action Bar (Only before pickupStartsAt) */}
              {reservationResult.status === "confirmed" && (
                <div className="max-w-md mx-auto mt-4 p-4 rounded-xl bg-white border border-[#173F35]/15 text-center space-y-3">
                  {canCancelReservation ? (
                    !showCancelConfirm ? (
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <span className="text-[#173F35]/70 text-left">
                          Có việc bận đột xuất không thể ghé lấy?
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowCancelConfirm(true)}
                          className="px-3 py-1.5 text-xs text-red-700 border border-red-200 rounded-lg hover:bg-red-50 font-medium shrink-0 cursor-pointer"
                        >
                          Hủy giữ túi
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-2 p-2 bg-red-50 border border-red-200 rounded-lg text-left text-xs text-red-900">
                        <p className="font-semibold">
                          Xác nhận hủy giữ túi phần ăn này?
                        </p>
                        <p className="text-[11px] text-red-800">
                          Hành động này sẽ hoàn lại suất ăn cho quán và không thể hoàn tác. Bạn chỉ
                          được hủy trước khi khung giờ nhận bắt đầu.
                        </p>
                        {cancelError && <p className="text-red-700 font-bold">{cancelError}</p>}
                        <div className="flex gap-2 pt-1">
                          <button
                            type="button"
                            disabled={isCancelling}
                            onClick={handleCancelReservation}
                            className="px-3 py-1.5 bg-red-700 text-white rounded-md font-semibold text-xs hover:bg-red-800 cursor-pointer"
                          >
                            {isCancelling ? "Đang hủy..." : "Đồng ý hủy"}
                          </button>
                          <button
                            type="button"
                            disabled={isCancelling}
                            onClick={() => setShowCancelConfirm(false)}
                            className="px-3 py-1.5 bg-white border border-red-300 text-red-800 rounded-md font-medium text-xs hover:bg-red-100 cursor-pointer"
                          >
                            Giữ lại phần ăn
                          </button>
                        </div>
                      </div>
                    )
                  ) : (
                    <p className="text-[11px] text-stone-500">
                      * Đã qua thời hạn cho phép hủy giữ túi (chỉ được hủy trước khi khung giờ nhận
                      bắt đầu theo quy định D1).
                    </p>
                  )}
                </div>
              )}

              {/* Referral Invite Card */}
              <div className="cbt-referral-pill-card">
                <div>
                  <div className="cbt-ref-text-title">
                    <Share2 size={14} />
                    <span>Rủ bạn bè cùng giữ ấm bữa tối</span>
                  </div>
                  <p className="cbt-ref-text-desc">
                    Mã giới thiệu của bạn là <b>{referralCode}</b>. Hãy cùng lan tỏa thông điệp ẩm
                    thực bền vững.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={copyReferralLink}
                  className="cbt-ref-copy-btn"
                  aria-label="Sao chép link giới thiệu"
                >
                  <Copy size={13} />
                  <span>Sao chép liên kết</span>
                </button>
              </div>

              {/* Exit Navigation Actions */}
              <div className="flex flex-col sm:flex-row gap-3 pt-6 max-w-md mx-auto">
                <Link
                  to="/explore"
                  className="cbt-btn-primary text-center justify-center text-sm py-3.5"
                >
                  <span>Khám phá các túi khác</span>
                  <ArrowRight size={15} />
                </Link>
                <Link
                  to="/"
                  className="cbt-btn-secondary text-center justify-center text-sm py-3.5"
                >
                  Về trang chủ
                </Link>
              </div>
            </div>
          )
        )}
      </main>
    </div>
  );
}
