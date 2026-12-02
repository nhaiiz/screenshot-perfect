import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Clock,
  ShieldAlert,
  ShoppingBag,
  Store,
  QrCode,
  ArrowRight,
  RefreshCw,
  AlertTriangle,
  TimerOff,
} from "lucide-react";
import {
  generateReportIdempotencyKey,
  verifyPickupTicket,
  submitPickupReport,
  type PickupVerificationResponse,
  type PickupVerificationReportableResponse,
  type PickupReportResponse,
} from "@/lib/marketplace/pickup-api";

type VerificationStep =
  | "INIT"
  | "PROMPT_PIN"
  | "VERIFYING"
  | "VERIFIED_EARLY"
  | "ELIGIBLE"
  | "SUPPLEMENTAL"
  | "REPORTING"
  | "REPORTED"
  | "ALREADY_REPORTED"
  | "REPORTING_EXPIRED"
  | "ERROR";

type ReauthReason = "proof_expired" | "pickup_started" | null;

function isReportableVerification(
  data: PickupVerificationResponse | null
): data is PickupVerificationReportableResponse {
  return Boolean(data && (data.status === "eligible" || data.status === "supplemental"));
}

function hasFreshReportProof(data: PickupVerificationResponse): boolean {
  return (
    isReportableVerification(data) &&
    Boolean(data.reportProof) &&
    Date.parse(data.reportProofExpiresAt) > Date.now()
  );
}

function formatCountdownMs(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds].map((n) => String(n).padStart(2, "0")).join(":");
}

export function PickupVerifyComponent() {
  const requestInFlight = useRef(false);
  const reportKey = useRef<string | null>(null);
  const activeReportStepRef = useRef<"ELIGIBLE" | "SUPPLEMENTAL">("ELIGIBLE");
  const serverClockOffsetMsRef = useRef<number>(0);
  const [reauthReason, setReauthReason] = useState<ReauthReason>(null);
  const [earlyRemainingMs, setEarlyRemainingMs] = useState<number | null>(null);
  const capturedHashTokenRef = useRef<string | null>(null);
  const [step, setStep] = useState<VerificationStep>("INIT");
  const [qrToken, setQrToken] = useState<string | null>(null);
  const [pin, setPin] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [retryAfter, setRetryAfter] = useState<number | null>(null);

  // In-memory verification details (never persisted to storage)
  const [verificationData, setVerificationData] = useState<PickupVerificationResponse | null>(null);
  const [fulfilledQuantity, setFulfilledQuantity] = useState<number>(1);
  const [reportResult, setReportResult] = useState<PickupReportResponse | null>(null);

  // Extract hash fragment once on initial mount (StrictMode-safe) and immediately sanitize URL
  useEffect(() => {
    if (typeof window === "undefined") return;

    if (capturedHashTokenRef.current === null) {
      const initialToken = window.location.hash
        ? window.location.hash.replace(/^#/, "").trim()
        : "";
      capturedHashTokenRef.current = initialToken;

      try {
        window.history.replaceState(null, "", window.location.pathname);
      } catch {
        // Ignored
      }
    }

    const token = capturedHashTokenRef.current;
    if (token) {
      setQrToken(token);
      setStep("PROMPT_PIN");
    } else {
      setStep("ERROR");
      setErrorMessage(
        "Không tìm thấy mã vé từ camera. Vui lòng quét lại mã QR trên Dinner Ticket của khách hàng."
      );
    }
  }, []);

  const requireFreshVerification = useCallback((reason: Exclude<ReauthReason, null> = "proof_expired") => {
    setVerificationData(null);
    setEarlyRemainingMs(null);
    setPin("");
    setReauthReason(reason);
    setErrorMessage(null);
    setStep("PROMPT_PIN");
  }, []);

  // Expire proof automatically on timer or browser resume for ELIGIBLE and SUPPLEMENTAL
  useEffect(() => {
    if ((step !== "ELIGIBLE" && step !== "SUPPLEMENTAL") || !verificationData) return;
    const checkProof = () => {
      if (!requestInFlight.current && !hasFreshReportProof(verificationData)) {
        requireFreshVerification("proof_expired");
      }
    };
    const expiresAt = isReportableVerification(verificationData)
      ? Date.parse(verificationData.reportProofExpiresAt)
      : 0;
    const timer = window.setTimeout(checkProof, Math.max(0, expiresAt - Date.now()));
    document.addEventListener("visibilitychange", checkProof);
    window.addEventListener("pageshow", checkProof);
    window.addEventListener("focus", checkProof);
    checkProof();
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", checkProof);
      window.removeEventListener("pageshow", checkProof);
      window.removeEventListener("focus", checkProof);
    };
  }, [requireFreshVerification, step, verificationData]);

  // Countdown synced to authoritative server verifiedAt -> pickupStartsAt (never auto-authorizes reporting)
  useEffect(() => {
    if (step !== "VERIFIED_EARLY" || verificationData?.status !== "verified_early") return;
    const startsAtMs = Date.parse(verificationData.pickupStartsAt);
    const updateCountdown = () => {
      const serverNowMs = Date.now() + serverClockOffsetMsRef.current;
      setEarlyRemainingMs(Math.max(0, startsAtMs - serverNowMs));
    };
    updateCountdown();
    const interval = window.setInterval(updateCountdown, 1000);
    document.addEventListener("visibilitychange", updateCountdown);
    window.addEventListener("pageshow", updateCountdown);
    window.addEventListener("focus", updateCountdown);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", updateCountdown);
      window.removeEventListener("pageshow", updateCountdown);
      window.removeEventListener("focus", updateCountdown);
    };
  }, [step, verificationData]);

  const formatVnTime = (isoString: string | null | undefined): string => {
    if (!isoString) return "";
    try {
      const d = new Date(isoString);
      return (
        d.toLocaleTimeString("vi-VN", {
          timeZone: "Asia/Ho_Chi_Minh",
          hour: "2-digit",
          minute: "2-digit",
        }) +
        " · " +
        d.toLocaleDateString("vi-VN", {
          timeZone: "Asia/Ho_Chi_Minh",
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
        })
      );
    } catch {
      return isoString;
    }
  };

  const formatVnClockOnly = (isoString: string | null | undefined): string => {
    if (!isoString) return "";
    try {
      return new Date(isoString).toLocaleTimeString("vi-VN", {
        timeZone: "Asia/Ho_Chi_Minh",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return isoString;
    }
  };

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (requestInFlight.current || step !== "PROMPT_PIN") return;
    if (!qrToken) {
      setErrorMessage("Thiếu mã vé QR. Vui lòng quét lại mã QR trên vé khách hàng.");
      setStep("ERROR");
      return;
    }

    const cleanPin = pin.trim();
    if (cleanPin.length !== 6 || !/^\d{6}$/.test(cleanPin)) {
      setErrorMessage("Vui lòng nhập đúng 6 chữ số mã PIN cửa hàng.");
      return;
    }

    requestInFlight.current = true;
    setStep("VERIFYING");
    setErrorMessage(null);
    setRetryAfter(null);
    setPin("");

    try {
      const result = await verifyPickupTicket({ qrToken, pin: cleanPin });
      if (!result.ok) {
        setErrorMessage(result.message);
        setRetryAfter(result.retryAfter ?? null);
        setStep("PROMPT_PIN");
        return;
      }

      const data = result.data;
      if ((data.status === "eligible" || data.status === "supplemental") && !hasFreshReportProof(data)) {
        requireFreshVerification("proof_expired");
        return;
      }

      setReauthReason(null);
      setVerificationData(data);

      if (data.status === "verified_early") {
        serverClockOffsetMsRef.current = Date.parse(data.verifiedAt) - Date.now();
        setEarlyRemainingMs(Math.max(0, Date.parse(data.pickupStartsAt) - Date.parse(data.verifiedAt)));
        setStep("VERIFIED_EARLY");
        return;
      }
      if (data.status === "already_reported") {
        setStep("ALREADY_REPORTED");
        return;
      }
      if (data.status === "reporting_expired") {
        setStep("REPORTING_EXPIRED");
        return;
      }

      const nextReportStep = data.status === "supplemental" ? "SUPPLEMENTAL" : "ELIGIBLE";
      activeReportStepRef.current = nextReportStep;
      setFulfilledQuantity(data.quantity);
      setStep(nextReportStep);
    } finally {
      requestInFlight.current = false;
    }
  };

  const handleReportSubmit = async () => {
    if (
      requestInFlight.current ||
      (step !== "ELIGIBLE" && step !== "SUPPLEMENTAL") ||
      !isReportableVerification(verificationData)
    ) {
      return;
    }
    const { reportProof } = verificationData;
    if (!reportProof || !hasFreshReportProof(verificationData)) {
      requireFreshVerification("proof_expired");
      return;
    }

    const returnStep = step === "SUPPLEMENTAL" ? "SUPPLEMENTAL" : "ELIGIBLE";
    activeReportStepRef.current = returnStep;
    reportKey.current ??= generateReportIdempotencyKey();
    requestInFlight.current = true;
    setStep("REPORTING");
    setErrorMessage(null);

    try {
      const result = await submitPickupReport({
        reportProof,
        fulfilledQuantity,
        idempotencyKey: reportKey.current,
      });
      if (result.ok) {
        setReportResult(result.data);
        setVerificationData(null);
        setStep(result.status === 201 ? "REPORTED" : "ALREADY_REPORTED");
        return;
      }
      if (result.code === "PICKUP_VERIFICATION_FAILED" || !hasFreshReportProof(verificationData)) {
        requireFreshVerification("proof_expired");
        return;
      }
      setErrorMessage(result.message);
      setStep(activeReportStepRef.current);
    } finally {
      requestInFlight.current = false;
    }
  };

  const handleResetForNext = () => {
    capturedHashTokenRef.current = null;
    reportKey.current = null;
    serverClockOffsetMsRef.current = 0;
    setReauthReason(null);
    setEarlyRemainingMs(null);
    setQrToken(null);
    setPin("");
    setVerificationData(null);
    setReportResult(null);
    setErrorMessage(null);
    setStep("INIT");
    if (typeof window !== "undefined") {
      window.location.reload();
    }
  };

  const reconciliationStatus: string | null | undefined =
    reportResult?.reconciliationStatus ??
    (verificationData?.status === "already_reported" ? verificationData.reconciliationStatus : null);
  const earlyWindowReached =
    step === "VERIFIED_EARLY" && earlyRemainingMs !== null && earlyRemainingMs <= 0;
  const reportableData = isReportableVerification(verificationData) ? verificationData : null;
  const promptSubtitle =
    reauthReason === "pickup_started"
      ? "Đã đến giờ nhận món. Nhập lại PIN cửa hàng để hệ thống xác minh mới và cấp quyền báo cáo."
      : reauthReason === "proof_expired"
        ? "Quyền báo cáo không còn hiệu lực. Nhập lại PIN để kiểm tra vé trước khi gửi."
        : "Nhập PIN cửa hàng để xem số phần ăn và giờ nhận.";

  return (
    <div className="box-border flex min-h-dvh w-full max-w-[100vw] flex-col overflow-x-hidden bg-[#F7F8F7] px-4 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] font-sans text-[#182420] antialiased selection:bg-[#E55A2B] selection:text-white sm:p-6">
      {/* Counter Utility Header */}
      <header className="mx-auto w-full max-w-md pb-3 text-center">
        <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-[#FFD9C2] bg-[#FFF0E6] px-3.5 py-1 text-[12px] font-bold tracking-wide text-[#C3441B]">
          <Store className="h-3.5 w-3.5 text-[#E55A2B]" aria-hidden="true" />
          <span>Vừa Ngon Vừa Hời</span>
        </div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#182420]">
          Quầy giao nhận
        </h1>
        <p className="mt-1 text-[13px] text-[#54625E]">
          Kiểm tra Dinner Ticket và báo cáo giao túi.
        </p>
      </header>

      {/* Main Counter Card */}
      <main className="mx-auto w-full max-w-md py-2">
        <div className="rounded-[20px] border border-[#E8E8E8] bg-[#FFFFFF] p-4 shadow-[0_8px_24px_-6px_rgba(24,36,32,0.06)] sm:p-7">
          {/* STEP: PROMPT_PIN or VERIFYING */}
          {(step === "PROMPT_PIN" || step === "VERIFYING") && (
            <div className="space-y-5">
              <div className="space-y-1.5 text-center">
                <div className="mx-auto mb-1.5 flex h-10 w-10 items-center justify-center rounded-xl border border-[#FFD9C2] bg-[#FFF0E6] text-[#E55A2B]">
                  <QrCode className="h-6 w-6" aria-hidden="true" />
                </div>
                <h2 className="font-display text-xl font-bold text-[#182420]">
                  {reauthReason ? "Xác minh lại vé" : "Đã nhận diện mã vé QR"}
                </h2>
                <p className="text-[13px] leading-relaxed text-[#54625E]">{promptSubtitle}</p>
              </div>

              {errorMessage && (
                <div
                  className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-[13px] text-red-800"
                  role="alert"
                >
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                  <div className="space-y-1">
                    <p className="font-semibold">{errorMessage}</p>
                    {retryAfter && (
                      <p className="text-[12px] text-red-700">
                        Vui lòng chờ hết thời gian tạm khóa ({retryAfter}s) trước khi nhập lại PIN.
                      </p>
                    )}
                  </div>
                </div>
              )}

              <form onSubmit={(e) => void handlePinSubmit(e)} className="space-y-4">
                <div>
                  <label
                    htmlFor="store-pin-input"
                    className="mb-2 block text-center text-[13px] font-semibold text-[#182420]"
                  >
                    Mã PIN cửa hàng (6 chữ số)
                  </label>
                  <input
                    id="store-pin-input"
                    type="password"
                    inputMode="numeric"
                    pattern="\d{6}"
                    maxLength={6}
                    autoComplete="off"
                    aria-invalid={Boolean(errorMessage)}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="••••••"
                    disabled={step === "VERIFYING"}
                    className="box-border h-14 w-full rounded-xl border-2 border-[#D4D8D6] bg-white px-4 text-center font-mono text-2xl font-bold tracking-[0.35em] text-[#182420] placeholder-stone-300 transition-all focus:border-[#E55A2B] focus:ring-2 focus:ring-[#E55A2B]/20 focus:outline-hidden disabled:opacity-50 sm:text-3xl"
                  />
                  <p className="mt-2 text-center text-[12px] text-[#54625E]">
                    Chỉ nhân viên quán nhập mã PIN, không đưa điện thoại cho khách tự nhập.
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={pin.length !== 6 || step === "VERIFYING"}
                  className="flex min-h-[52px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#C3441B] px-4 py-3.5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#A63612] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {step === "VERIFYING" ? (
                    <>
                      <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Đang kiểm tra vé & mã PIN…</span>
                    </>
                  ) : (
                    <>
                      <span>{reauthReason ? "Xác minh lại" : "Mở khóa thông tin vé"}</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </>
                  )}
                </button>
              </form>
            </div>
          )}

          {/* STEP: VERIFIED_EARLY (Pre-pickup preparation view; reporting strictly disabled) */}
          {step === "VERIFIED_EARLY" && verificationData?.status === "verified_early" && (
            <div className="space-y-5">
              <div className="flex items-start gap-2.5 rounded-xl border border-[#F3D8A0] bg-[#FFF6E3] p-3.5 text-[13px] text-[#182420]">
                <Clock className="mt-0.5 h-5 w-5 shrink-0 text-[#E55A2B]" aria-hidden="true" />
                <div>
                  <span className="block font-bold text-[#182420]">
                    Vé hợp lệ · Chưa tới giờ nhận món
                  </span>
                  <span className="text-[#54625E]">
                    Quầy có thể chuẩn bị sẵn phần ăn theo số lượng bên dưới. Thao tác báo cáo giao
                    túi chưa khả dụng trước giờ mở nhận.
                  </span>
                </div>
              </div>

              <div className="space-y-3.5 rounded-xl border border-[#E8E8E8] bg-white p-4 text-[14px]">
                <div className="flex items-center justify-between border-b border-[#E8E8E8] pb-3">
                  <span className="flex items-center gap-2 text-[#54625E]">
                    <ShoppingBag className="h-4 w-4 text-[#E55A2B]" aria-hidden="true" />
                    <span>Số lượng đã xác minh</span>
                  </span>
                  <span className="text-xl font-bold text-[#182420] tabular-nums">
                    {verificationData.quantity} phần ăn
                  </span>
                </div>

                <div className="flex items-center justify-between border-b border-[#E8E8E8] pb-3">
                  <span className="flex items-center gap-2 text-[#54625E]">
                    <Clock className="h-4 w-4 text-[#E55A2B]" aria-hidden="true" />
                    <span>Khung giờ nhận</span>
                  </span>
                  <span className="font-semibold text-[#182420] tabular-nums">
                    {formatVnClockOnly(verificationData.pickupStartsAt)} –{" "}
                    {formatVnClockOnly(verificationData.pickupEndsAt)}
                  </span>
                </div>

                <div className="flex items-center justify-between pt-0.5">
                  <span className="text-[13px] text-[#54625E]">Thời gian mở nhận</span>
                  <span
                    className="font-mono text-lg font-bold text-[#C3441B] tabular-nums"
                    aria-live="polite"
                  >
                    {earlyWindowReached
                      ? "Đã đến giờ nhận"
                      : `Còn ${formatCountdownMs(earlyRemainingMs ?? 0)}`}
                  </span>
                </div>
              </div>

              {earlyWindowReached ? (
                <div className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-[13px] text-amber-950">
                  <p className="font-semibold">
                    Đã đến khung giờ nhận món. Nhập lại mã PIN cửa hàng để hệ thống xác minh mới và
                    cấp quyền báo cáo giao túi.
                  </p>
                  <button
                    type="button"
                    onClick={() => requireFreshVerification("pickup_started")}
                    className="flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#C3441B] px-4 py-3 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#A63612]"
                  >
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    <span>Nhập lại PIN để xác minh giao món</span>
                  </button>
                </div>
              ) : (
                <p className="text-center text-[12px] leading-relaxed text-[#54625E]">
                  Đồng hồ đếm ngược theo thời điểm máy chủ ({formatVnClockOnly(verificationData.verifiedAt)}). Khi đến{" "}
                  {formatVnClockOnly(verificationData.pickupStartsAt)}, vui lòng nhập lại mã PIN để mở
                  quyền báo cáo.
                </p>
              )}

              <button
                type="button"
                onClick={handleResetForNext}
                className="flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#D4D8D6] bg-white px-4 py-2.5 text-sm font-semibold text-[#182420] transition-colors hover:border-[#FF884D] hover:bg-[#FFF0E6] hover:text-[#C3441B]"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>Quét tiếp vé khác</span>
              </button>
            </div>
          )}

          {/* STEP: ELIGIBLE, SUPPLEMENTAL or REPORTING */}
          {(step === "ELIGIBLE" ||
            step === "SUPPLEMENTAL" ||
            (step === "REPORTING" && reportableData)) &&
            reportableData && (
              <div className="space-y-5">
                {reportableData.status === "supplemental" ? (
                  <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-[13px] text-amber-950">
                    <AlertTriangle
                      className="mt-0.5 h-5 w-5 shrink-0 text-amber-700"
                      aria-hidden="true"
                    />
                    <div className="space-y-1">
                      <span className="block font-bold text-amber-900">
                        Kỳ báo cáo bổ sung (sau giờ nhận)
                      </span>
                      <span className="block leading-relaxed text-amber-900">
                        Khung giờ nhận chính thức đã kết thúc lúc{" "}
                        <strong>{formatVnClockOnly(reportableData.pickupEndsAt)}</strong>. Chỉ gửi
                        báo cáo nếu thực tế đã giao túi cho khách; thời gian bổ sung không gia hạn
                        khung giờ nhận của khách hàng.
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start gap-2.5 rounded-xl border border-[#CCE3D4] bg-[#E8F3EC] p-3.5 text-[13px] text-[#182420]">
                    <CheckCircle2
                      className="mt-0.5 h-5 w-5 shrink-0 text-[#287A4D]"
                      aria-hidden="true"
                    />
                    <div>
                      <span className="block font-bold text-[#287A4D]">
                        Vé hợp lệ · Sẵn sàng giao món
                      </span>
                      <span className="text-[#287A4D]">
                        Khách thanh toán tại cửa hàng. Chỉ gửi báo cáo sau khi đã giao túi.
                      </span>
                    </div>
                  </div>
                )}

                {/* Authorized Ticket Details */}
                <div className="space-y-3.5 rounded-xl border border-[#E8E8E8] bg-white p-4 text-[14px]">
                  <div className="flex items-center justify-between border-b border-[#E8E8E8] pb-3">
                    <span className="flex items-center gap-2 text-[#54625E]">
                      <ShoppingBag className="h-4 w-4 text-[#E55A2B]" aria-hidden="true" />
                      <span>Số lượng cần giao</span>
                    </span>
                    <span className="text-xl font-bold text-[#182420] tabular-nums">
                      {reportableData.quantity} phần ăn
                    </span>
                  </div>

                  <div className="flex items-center justify-between border-b border-[#E8E8E8] pb-3">
                    <span className="flex items-center gap-2 text-[#54625E]">
                      <Clock className="h-4 w-4 text-[#E55A2B]" aria-hidden="true" />
                      <span>Khung giờ nhận chính thức</span>
                    </span>
                    <span className="font-semibold text-[#182420] tabular-nums">
                      {formatVnClockOnly(reportableData.pickupStartsAt)} –{" "}
                      {formatVnClockOnly(reportableData.pickupEndsAt)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between pt-0.5 text-[13px]">
                    <span className="text-[#54625E]">Hạn báo cáo của quầy</span>
                    <span className="font-medium text-[#182420] tabular-nums">
                      {formatVnTime(reportableData.reportingDeadline)}
                    </span>
                  </div>
                </div>

                {/* Fulfilled Quantity Confirmation */}
                <div
                  data-testid="pickup-quantity-selector"
                  className="space-y-2.5 rounded-xl border border-[#E8E8E8] bg-[#F7F8F7] p-4 text-[13px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#182420]">Đã giao bao nhiêu túi?</span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        fulfilledQuantity === reportableData.quantity
                          ? "bg-[#E8F3EC] text-[#287A4D]"
                          : "bg-amber-100 text-amber-900"
                      }`}
                    >
                      {fulfilledQuantity === reportableData.quantity
                        ? `Giao đủ (${fulfilledQuantity}/${reportableData.quantity} túi)`
                        : `Giao một phần (${fulfilledQuantity}/${reportableData.quantity} túi)`}
                    </span>
                  </div>

                  {reportableData.quantity === 1 ? (
                    <p className="text-[12.5px] leading-relaxed text-[#54625E]">
                      Xác nhận khách đã nhận đủ <strong className="text-[#182420]">1 / 1 túi</strong>.
                      Báo cáo này chưa phải xác nhận thanh toán chính thức.
                    </p>
                  ) : (
                    <>
                      <div
                        className="grid gap-2"
                        style={{
                          gridTemplateColumns: `repeat(${reportableData.quantity}, minmax(0, 1fr))`,
                        }}
                        role="group"
                        aria-label="Chọn số lượng túi thực giao"
                      >
                        {Array.from({ length: reportableData.quantity }, (_, idx) => idx + 1).map(
                          (qty) => {
                            const selected = fulfilledQuantity === qty;
                            return (
                              <button
                                key={qty}
                                type="button"
                                aria-pressed={selected}
                                disabled={step === "REPORTING"}
                                onClick={() => setFulfilledQuantity(qty)}
                                className={`min-h-[44px] cursor-pointer rounded-xl border font-bold tabular-nums transition-colors ${
                                  selected
                                    ? "border-[#C3441B] bg-[#C3441B] text-white"
                                    : "border-[#D4D8D6] bg-white text-[#182420] hover:border-[#E55A2B]"
                                }`}
                              >
                                {qty} túi
                              </button>
                            );
                          }
                        )}
                      </div>
                      <p className="text-[12px] leading-relaxed text-[#54625E]">
                        {fulfilledQuantity === reportableData.quantity
                          ? "Khách nhận đủ số lượng đã đặt."
                          : "Giao một phần chỉ lưu bằng chứng đối soát, không tạo dấu tích tem."}
                      </p>
                    </>
                  )}
                </div>

                {errorMessage && (
                  <div
                    className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-[13px] font-medium text-red-800"
                    role="alert"
                  >
                    {errorMessage}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => void handleReportSubmit()}
                  disabled={step === "REPORTING"}
                  className="flex min-h-[54px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#C3441B] px-4 py-4 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#A63612] disabled:opacity-50"
                >
                  {step === "REPORTING" ? (
                    <>
                      <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Đang gửi báo cáo giao túi…</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                      <span>
                        {reportableData.status === "supplemental"
                          ? "Báo cáo đã giao món (bổ sung)"
                          : "Báo cáo đã giao món"}
                      </span>
                    </>
                  )}
                </button>
              </div>
            )}

          {/* STEP: REPORTED (Fresh 201) */}
          {step === "REPORTED" && (
            <div className="space-y-5 py-2 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-[#CCE3D4] bg-[#E8F3EC] text-[#287A4D]">
                <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
              </div>

              <div className="space-y-2">
                <h2 className="font-display text-2xl font-bold text-[#182420]">
                  Đã ghi nhận báo cáo giao món
                </h2>
                <div className="inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-[12px] font-semibold text-amber-900">
                  Chờ ADMIN đối soát
                </div>
              </div>

              <p className="mx-auto max-w-xs text-[13px] leading-relaxed text-[#54625E]">
                Đã gửi báo cáo giao túi lúc{" "}
                <strong className="font-mono text-[#182420]">
                  {formatVnTime(reportResult?.reportedAt)}
                </strong>
                . Trạng thái{" "}
                <span className="font-medium text-[#182420]">
                  ({reconciliationStatus ?? "pending"})
                </span>{" "}
                sẽ được bộ phận vận hành Vừa Ngon Vừa Hời đối chiếu và xác nhận trong kỳ đối soát
                cuối ngày.
              </p>

              <button
                type="button"
                onClick={handleResetForNext}
                className="flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#D4D8D6] bg-white px-4 py-3 text-sm font-semibold text-[#182420] transition-colors hover:border-[#FF884D] hover:bg-[#FFF0E6] hover:text-[#C3441B]"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>Quét tiếp vé khác</span>
              </button>
            </div>
          )}

          {/* STEP: ALREADY_REPORTED (200 minimal response or idempotent replay) */}
          {step === "ALREADY_REPORTED" && (
            <div className="space-y-5 py-2 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-amber-300 bg-amber-50 text-amber-700">
                <AlertTriangle className="h-8 w-8" aria-hidden="true" />
              </div>

              <div className="space-y-2">
                <h2 className="font-display text-2xl font-bold text-[#182420]">
                  Vé này đã được báo cáo trước đó
                </h2>
                <div className="inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-[12px] font-semibold text-amber-900">
                  Chờ ADMIN đối soát
                </div>
              </div>

              <p className="mx-auto max-w-xs text-[13px] leading-relaxed text-[#54625E]">
                Báo cáo giao túi cho vé này đã được ghi nhận lúc{" "}
                <strong className="font-mono text-[#182420]">
                  {formatVnTime(
                    reportResult?.reportedAt ||
                      (verificationData?.status === "already_reported"
                        ? verificationData.reportedAt
                        : null)
                  )}
                </strong>
                . Xác nhận hoàn tất giao món và thanh toán chính thức thuộc quyền kiểm soát của
                ADMIN; nhân viên quán không cần gửi lại.
              </p>

              <button
                type="button"
                onClick={handleResetForNext}
                className="flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#D4D8D6] bg-white px-4 py-3 text-sm font-semibold text-[#182420] transition-colors hover:border-[#FF884D] hover:bg-[#FFF0E6] hover:text-[#C3441B]"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>Quét tiếp vé khác</span>
              </button>
            </div>
          )}

          {/* STEP: REPORTING_EXPIRED (Minimal late response at/after D2 deadline) */}
          {step === "REPORTING_EXPIRED" && verificationData?.status === "reporting_expired" && (
            <div className="space-y-5 py-2 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-[#D4D8D6] bg-[#F7F8F7] text-[#54625E]">
                <TimerOff className="h-8 w-8" aria-hidden="true" />
              </div>

              <div className="space-y-2">
                <h2 className="font-display text-2xl font-bold text-[#182420]">
                  Đã quá hạn báo cáo tại quầy
                </h2>
                <div className="inline-flex items-center rounded-full border border-[#D4D8D6] bg-[#F7F8F7] px-3 py-1 text-[12px] font-semibold text-[#54625E]">
                  Không còn quyền gửi báo cáo
                </div>
              </div>

              <div className="mx-auto max-w-xs space-y-2 rounded-xl border border-[#E8E8E8] bg-white p-3.5 text-left text-[13px] text-[#54625E]">
                <div className="flex items-center justify-between gap-2">
                  <span>Hạn báo cáo (D2):</span>
                  <strong className="font-mono text-[#182420] tabular-nums">
                    {formatVnTime(verificationData.reportingDeadline)}
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Giờ kiểm tra:</span>
                  <span className="font-mono text-[#182420] tabular-nums">
                    {formatVnTime(verificationData.verifiedAt)}
                  </span>
                </div>
              </div>

              <p className="mx-auto max-w-xs text-[13px] leading-relaxed text-[#54625E]">
                Cửa sổ báo cáo của quầy đã kết thúc và chưa ghi nhận báo cáo giao túi. Nếu cần xử lý
                ngoại lệ, vui lòng liên hệ trực tiếp bộ phận ADMIN để đối soát thủ công.
              </p>

              <button
                type="button"
                onClick={handleResetForNext}
                className="flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#D4D8D6] bg-white px-4 py-3 text-sm font-semibold text-[#182420] transition-colors hover:border-[#FF884D] hover:bg-[#FFF0E6] hover:text-[#C3441B]"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>Quét tiếp vé khác</span>
              </button>
            </div>
          )}

          {/* STEP: ERROR / MISSING HASH */}
          {step === "ERROR" && (
            <div className="space-y-5 py-2 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-red-200 bg-red-50 text-red-700">
                <ShieldAlert className="h-7 w-7" aria-hidden="true" />
              </div>

              <div className="space-y-1.5">
                <h2 className="font-display text-xl font-bold text-[#182420]">
                  Chưa phát hiện mã vé
                </h2>
                <p className="mx-auto max-w-xs text-[13px] leading-relaxed text-[#54625E]">
                  {errorMessage || "Không tìm thấy mã xác minh từ liên kết quét QR."}
                </p>
              </div>

              <div className="space-y-1.5 rounded-xl border border-[#FFD9C2] bg-[#FFF0E6]/70 p-4 text-left text-[13px] text-[#182420]">
                <p className="font-semibold">Cách quét vé đúng tại quầy:</p>
                <ol className="list-inside list-decimal space-y-1 text-[#54625E]">
                  <li>Nhờ khách mở Dinner Ticket trên điện thoại.</li>
                  <li>Dùng camera điện thoại của quán quét trực tiếp mã QR trên vé.</li>
                  <li>Nhấn vào liên kết hiện ra để nhập mã PIN cửa hàng.</li>
                </ol>
              </div>

              <button
                type="button"
                onClick={handleResetForNext}
                className="flex min-h-[48px] w-full cursor-pointer items-center justify-center rounded-xl border border-[#D4D8D6] bg-white px-4 py-3 text-sm font-semibold text-[#182420] transition-colors hover:border-[#FF884D] hover:bg-[#FFF0E6] hover:text-[#C3441B]"
              >
                Tải lại trang
              </button>
            </div>
          )}
        </div>
      </main>

      {/* Security Footer */}
      <footer className="mx-auto w-full max-w-md pt-3 text-center text-[12px] text-[#54625E]">
        <p>Mã vé tự động ẩn khỏi thanh địa chỉ ngay sau khi quét để bảo mật.</p>
        <p className="mt-0.5 font-medium text-[#182420]">
          Vừa Ngon Vừa Hời · Cổng giao nhận dành cho quán đối tác
        </p>
      </footer>
    </div>
  );
}
