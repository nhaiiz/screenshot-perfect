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
} from "lucide-react";
import {
  generateReportIdempotencyKey,
  verifyPickupTicket,
  submitPickupReport,
  type PickupVerificationResponse,
  type PickupReportResponse,
} from "@/lib/marketplace/pickup-api";

type VerificationStep =
  | "INIT"
  | "PROMPT_PIN"
  | "VERIFYING"
  | "ELIGIBLE"
  | "REPORTING"
  | "REPORTED"
  | "ALREADY_REPORTED"
  | "ERROR";

function hasFreshReportProof(data: PickupVerificationResponse): boolean {
  return Boolean(data.reportProof) && Date.parse(data.reportProofExpiresAt ?? "") > Date.now();
}

export function PickupVerifyComponent() {
  const requestInFlight = useRef(false);
  const reportKey = useRef<string | null>(null);
  const [needsFreshVerification, setNeedsFreshVerification] = useState(false);
  const capturedHashTokenRef = useRef<string | null>(null);
  const [step, setStep] = useState<VerificationStep>("INIT");
  const [qrToken, setQrToken] = useState<string | null>(null);
  const [pin, setPin] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [retryAfter, setRetryAfter] = useState<number | null>(null);

  // In-memory verification details (never persisted to storage)
  const [verificationData, setVerificationData] = useState<PickupVerificationResponse | null>(null);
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

  const requireFreshVerification = useCallback(() => {
    setVerificationData(null);
    setNeedsFreshVerification(true);
    setErrorMessage(null);
    setStep("PROMPT_PIN");
  }, []);

  useEffect(() => {
    if (step !== "ELIGIBLE" || !verificationData) return;
    const checkProof = () => {
      if (!requestInFlight.current && !hasFreshReportProof(verificationData)) {
        requireFreshVerification();
      }
    };
    const expiresAt = Date.parse(verificationData.reportProofExpiresAt ?? "");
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
      if (result.data.status === "eligible" && !hasFreshReportProof(result.data)) {
        requireFreshVerification();
        return;
      }
      setNeedsFreshVerification(false);
      setVerificationData(result.data);
      setStep(result.data.status === "already_reported" ? "ALREADY_REPORTED" : "ELIGIBLE");
    } finally {
      requestInFlight.current = false;
    }
  };

  const handleReportSubmit = async () => {
    if (requestInFlight.current || step !== "ELIGIBLE" || !verificationData) return;
    const { reportProof } = verificationData;
    if (!reportProof || !hasFreshReportProof(verificationData)) {
      requireFreshVerification();
      return;
    }

    reportKey.current ??= generateReportIdempotencyKey();
    requestInFlight.current = true;
    setStep("REPORTING");
    setErrorMessage(null);

    try {
      const result = await submitPickupReport({ reportProof, idempotencyKey: reportKey.current });
      if (result.ok) {
        setReportResult(result.data);
        setVerificationData(null);
        setStep(result.status === 201 ? "REPORTED" : "ALREADY_REPORTED");
        return;
      }
      if (result.code === "PICKUP_VERIFICATION_FAILED" || !hasFreshReportProof(verificationData)) {
        requireFreshVerification();
        return;
      }
      setErrorMessage(result.message);
      setStep("ELIGIBLE");
    } finally {
      requestInFlight.current = false;
    }
  };

  const handleResetForNext = () => {
    capturedHashTokenRef.current = null;
    reportKey.current = null;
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
    reportResult?.reconciliationStatus ?? verificationData?.reconciliationStatus;
  const reconciliationCompleted = reconciliationStatus === "completed";

  return (
    <div className="box-border flex min-h-dvh w-full max-w-[100vw] flex-col overflow-x-hidden bg-[#F7F1E5] px-4 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] font-sans text-[#173F35] sm:p-6">
      {/* Counter Utility Header */}
      <header className="mx-auto w-full max-w-md pb-3 text-center">
        <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-[#173F35]/20 bg-[#173F35] px-3.5 py-1 text-[12px] font-semibold tracking-wide text-[#F7F1E5]">
          <Store className="h-3.5 w-3.5 text-[#D9C39E]" aria-hidden="true" />
          <span>Vừa Ngon Vừa Hời</span>
        </div>
        <h1 className="font-serif text-2xl font-bold tracking-tight text-[#173F35]">
          Quầy giao nhận
        </h1>
        <p className="mt-1 text-[13px] text-[#4E645B]">
          Kiểm tra Dinner Ticket và báo cáo giao túi.
        </p>
      </header>

      {/* Main Counter Card */}
      <main className="mx-auto w-full max-w-md py-2">
        <div className="rounded-2xl border border-[#DED2BE] bg-[#FFFCF6] p-4 shadow-[0_14px_34px_-14px_rgba(23,63,53,0.14)] sm:p-7">
          {/* STEP: PROMPT_PIN or VERIFYING */}
          {(step === "PROMPT_PIN" || step === "VERIFYING") && (
            <div className="space-y-5">
              <div className="space-y-1.5 text-center">
                <div className="mx-auto mb-1.5 flex h-10 w-10 items-center justify-center rounded-xl bg-[#173F35]/8 text-[#173F35]">
                  <QrCode className="h-6 w-6" aria-hidden="true" />
                </div>
                <h2 className="font-serif text-xl font-bold text-[#173F35]">
                  {needsFreshVerification ? "Xác minh lại vé" : "Đã nhận diện mã vé QR"}
                </h2>
                <p className="text-[13px] leading-relaxed text-[#4E645B]">
                  {needsFreshVerification
                    ? "Quyền báo cáo không còn hiệu lực. Nhập lại PIN để kiểm tra vé trước khi gửi."
                    : "Nhập PIN cửa hàng để xem số phần ăn và giờ nhận."}
                </p>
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
                    className="mb-2 block text-center text-[13px] font-semibold text-[#173F35]"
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
                    className="box-border h-14 w-full rounded-xl border-2 border-[#173F35]/25 bg-white px-4 text-center font-mono text-2xl font-bold tracking-[0.35em] text-[#173F35] placeholder-stone-300 transition-all focus:border-[#173F35] focus:ring-2 focus:ring-[#173F35]/15 focus:outline-hidden disabled:opacity-50 sm:text-3xl"
                  />
                  <p className="mt-2 text-center text-[12px] text-[#4E645B]">
                    Chỉ nhân viên quán nhập mã PIN, không đưa điện thoại cho khách tự nhập.
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={pin.length !== 6 || step === "VERIFYING"}
                  className="flex min-h-[52px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#173F35] px-4 py-3.5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#123129] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {step === "VERIFYING" ? (
                    <>
                      <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Đang kiểm tra vé & mã PIN…</span>
                    </>
                  ) : (
                    <>
                      <span>{needsFreshVerification ? "Xác minh lại" : "Mở khóa thông tin vé"}</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </>
                  )}
                </button>
              </form>
            </div>
          )}

          {/* STEP: ELIGIBLE or REPORTING */}
          {(step === "ELIGIBLE" || step === "REPORTING") && verificationData && (
            <div className="space-y-5">
              <div className="flex items-start gap-2.5 rounded-xl border border-emerald-300 bg-emerald-50 p-3.5 text-[13px] text-emerald-950">
                <CheckCircle2
                  className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700"
                  aria-hidden="true"
                />
                <div>
                  <span className="block font-bold text-emerald-900">
                    Vé hợp lệ · Sẵn sàng giao món
                  </span>
                  <span className="text-emerald-800">
                    Khách thanh toán tại cửa hàng. Chỉ gửi báo cáo sau khi đã giao túi.
                  </span>
                </div>
              </div>

              {/* Authorized Ticket Details */}
              <div className="space-y-3.5 rounded-xl border border-[#DED2BE] bg-white p-4 text-[14px]">
                <div className="flex items-center justify-between border-b border-[#DED2BE]/70 pb-3">
                  <span className="flex items-center gap-2 text-[#4E645B]">
                    <ShoppingBag className="h-4 w-4 text-[#173F35]" aria-hidden="true" />
                    <span>Số lượng cần giao</span>
                  </span>
                  <span className="text-xl font-bold text-[#173F35]">
                    {verificationData.quantity} phần ăn
                  </span>
                </div>

                <div className="flex items-center justify-between border-b border-[#DED2BE]/70 pb-3">
                  <span className="flex items-center gap-2 text-[#4E645B]">
                    <Clock className="h-4 w-4 text-[#F26A3D]" aria-hidden="true" />
                    <span>Khung giờ nhận</span>
                  </span>
                  <span className="font-semibold text-[#173F35] tabular-nums">
                    {formatVnClockOnly(verificationData.pickupStartsAt)} –{" "}
                    {formatVnClockOnly(verificationData.pickupEndsAt)}
                  </span>
                </div>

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
                className="flex min-h-[54px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#B34629] px-4 py-4 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#963923] disabled:opacity-50"
              >
                {step === "REPORTING" ? (
                  <>
                    <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Đang gửi báo cáo giao túi…</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                    <span>Báo cáo đã giao món</span>
                  </>
                )}
              </button>
            </div>
          )}

          {/* STEP: REPORTED (Fresh 201) */}
          {step === "REPORTED" && (
            <div className="space-y-5 py-2 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700">
                <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
              </div>

              <div className="space-y-2">
                <h2 className="font-serif text-2xl font-bold text-[#173F35]">
                  Đã ghi nhận báo cáo giao món
                </h2>
                <div className="inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-[12px] font-semibold text-amber-900">
                  {reconciliationCompleted ? "Đã được xác nhận hoàn tất" : "Chờ ADMIN đối soát"}
                </div>
              </div>

              <p className="mx-auto max-w-xs text-[13px] leading-relaxed text-[#4E645B]">
                Đã gửi báo cáo giao túi lúc{" "}
                <strong className="font-mono text-[#173F35]">
                  {formatVnTime(reportResult?.reportedAt)}
                </strong>
                . Bộ phận vận hành Vừa Ngon Vừa Hời sẽ đối chiếu và xác nhận hoàn tất trong kỳ đối
                soát cuối ngày.
              </p>

              <button
                type="button"
                onClick={handleResetForNext}
                className="flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#173F35]/25 bg-white px-4 py-3 text-sm font-semibold text-[#173F35] transition-colors hover:bg-[#173F35]/5"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>Quét tiếp vé khác</span>
              </button>
            </div>
          )}

          {/* STEP: ALREADY_REPORTED (200 replayed or initially reported) */}
          {step === "ALREADY_REPORTED" && (
            <div className="space-y-5 py-2 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-amber-300 bg-amber-50 text-amber-700">
                <AlertTriangle className="h-8 w-8" aria-hidden="true" />
              </div>

              <div className="space-y-2">
                <h2 className="font-serif text-2xl font-bold text-[#173F35]">
                  Vé này đã được báo cáo trước đó
                </h2>
                <div className="inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-[12px] font-semibold text-amber-900">
                  {reconciliationCompleted ? "Đã được xác nhận hoàn tất" : "Chờ ADMIN đối soát"}
                </div>
              </div>

              <p className="mx-auto max-w-xs text-[13px] leading-relaxed text-[#4E645B]">
                Báo cáo giao túi cho vé này đã được ghi nhận lúc{" "}
                <strong className="font-mono text-[#173F35]">
                  {formatVnTime(reportResult?.reportedAt || verificationData?.reportedAt)}
                </strong>
                . Nhân viên quán không cần gửi lại.
              </p>

              <button
                type="button"
                onClick={handleResetForNext}
                className="flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#173F35]/25 bg-white px-4 py-3 text-sm font-semibold text-[#173F35] transition-colors hover:bg-[#173F35]/5"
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
                <h2 className="font-serif text-xl font-bold text-[#173F35]">
                  Chưa phát hiện mã vé
                </h2>
                <p className="mx-auto max-w-xs text-[13px] leading-relaxed text-[#4E645B]">
                  {errorMessage || "Không tìm thấy mã xác minh từ liên kết quét QR."}
                </p>
              </div>

              <div className="space-y-1.5 rounded-xl border border-[#DED2BE] bg-[#F7F1E5]/70 p-4 text-left text-[13px] text-[#173F35]">
                <p className="font-semibold">Cách quét vé đúng tại quầy:</p>
                <ol className="list-inside list-decimal space-y-1 text-[#4E645B]">
                  <li>Nhờ khách mở Dinner Ticket trên điện thoại.</li>
                  <li>Dùng camera điện thoại của quán quét trực tiếp mã QR trên vé.</li>
                  <li>Nhấn vào liên kết hiện ra để nhập mã PIN cửa hàng.</li>
                </ol>
              </div>

              <button
                type="button"
                onClick={handleResetForNext}
                className="flex min-h-[48px] w-full cursor-pointer items-center justify-center rounded-xl border border-[#173F35]/25 bg-white px-4 py-3 text-sm font-semibold text-[#173F35] transition-colors hover:bg-[#173F35]/5"
              >
                Tải lại trang
              </button>
            </div>
          )}
        </div>
      </main>

      {/* Security Footer */}
      <footer className="mx-auto w-full max-w-md pt-3 text-center text-[12px] text-[#4E645B]">
        <p>Mã vé tự động ẩn khỏi thanh địa chỉ ngay sau khi quét để bảo mật.</p>
        <p className="mt-0.5 font-medium text-[#173F35]/80">
          Vừa Ngon Vừa Hời · Cổng giao nhận dành cho quán đối tác
        </p>
      </footer>
    </div>
  );
}
