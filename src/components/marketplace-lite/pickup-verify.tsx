import { useEffect, useState } from "react";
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

export function PickupVerifyComponent() {
  const [step, setStep] = useState<VerificationStep>("INIT");
  const [qrToken, setQrToken] = useState<string | null>(null);
  const [pin, setPin] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [retryAfter, setRetryAfter] = useState<number | null>(null);

  // In-memory verification details (never persisted)
  const [verificationData, setVerificationData] = useState<PickupVerificationResponse | null>(null);
  const [reportResult, setReportResult] = useState<PickupReportResponse | null>(null);

  // Extract hash fragment on mount and immediately sanitize URL
  useEffect(() => {
    if (typeof window === "undefined") return;

    let token = "";
    if (window.location.hash) {
      token = window.location.hash.replace(/^#/, "").trim();
    }

    // Immediately remove hash fragment from URL and history for privacy
    try {
      window.history.replaceState(null, "", window.location.pathname);
    } catch {
      // Ignored
    }

    if (token) {
      setQrToken(token);
      setStep("PROMPT_PIN");
    } else {
      setStep("ERROR");
      setErrorMessage(
        "Không tìm thấy mã vé từ camera. Vui lòng quét lại mã QR trên Dinner Ticket của khách hàng.",
      );
    }
  }, []);

  // Format Vietnam time (GMT+7)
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
        " " +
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

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qrToken) {
      setErrorMessage("Thiếu mã vé QR. Vui lòng quét lại mã QR.");
      setStep("ERROR");
      return;
    }

    const cleanPin = pin.trim();
    if (cleanPin.length !== 6 || !/^\d{6}$/.test(cleanPin)) {
      setErrorMessage("Vui lòng nhập đúng 6 chữ số mã PIN của quán.");
      return;
    }

    setStep("VERIFYING");
    setErrorMessage(null);
    setRetryAfter(null);

    const result = await verifyPickupTicket({ qrToken, pin: cleanPin });

    // Always clear PIN from state after verification attempt
    setPin("");

    if (result.ok) {
      setVerificationData(result.data);
      if (result.data.status === "already_reported") {
        setStep("ALREADY_REPORTED");
      } else {
        setStep("ELIGIBLE");
      }
    } else {
      setErrorMessage(result.message);
      if (result.retryAfter) {
        setRetryAfter(result.retryAfter);
      }
      setStep("PROMPT_PIN");
    }
  };

  const handleReportSubmit = async () => {
    if (!verificationData?.reportProof) {
      setErrorMessage("Quyền báo cáo (reportProof) không khả dụng hoặc đã hết hạn.");
      return;
    }

    setStep("REPORTING");
    setErrorMessage(null);

    const result = await submitPickupReport({
      reportProof: verificationData.reportProof,
    });

    if (result.ok) {
      setReportResult(result.data);
      if (result.status === 201) {
        setStep("REPORTED");
      } else {
        // 200 replayed / already reported
        setStep("ALREADY_REPORTED");
      }
    } else {
      setErrorMessage(result.message);
      if (result.code === "PICKUP_VERIFICATION_FAILED") {
        setErrorMessage(
          "Quyền báo cáo đã hết hạn hoặc vé không còn hợp lệ. Vui lòng quét lại mã QR.",
        );
      }
      setStep("ELIGIBLE");
    }
  };

  const handleResetForNext = () => {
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

  return (
    <div className="min-h-screen w-full max-w-[100vw] overflow-x-hidden box-border bg-stone-900 text-stone-100 flex flex-col justify-between p-4 sm:p-6 font-sans">
      {/* Brand Header */}
      <header className="max-w-md mx-auto w-full pt-4 pb-2 text-center">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-950/80 border border-emerald-800 text-emerald-400 text-xs font-semibold uppercase tracking-wider mb-2">
          <Store className="w-3.5 h-3.5" />
          <span>Cổng Xác Minh Cửa Hàng (PR05.3)</span>
        </div>
        <h1 className="font-serif text-2xl font-bold tracking-tight text-white">
          Vừa Ngon Vừa Hời · Giao Nhận Quán
        </h1>
        <p className="text-xs text-stone-400 mt-1">
          Hệ thống xác thực mã Dinner Ticket & Báo cáo giao nhận tại quầy
        </p>
      </header>

      {/* Main Interactive Card */}
      <main className="max-w-md mx-auto w-full my-auto py-4">
        <div className="bg-stone-800/90 border border-stone-700/80 rounded-3xl p-6 sm:p-8 shadow-2xl backdrop-blur-md">
          {/* STEP: PROMPT_PIN or VERIFYING */}
          {(step === "PROMPT_PIN" || step === "VERIFYING") && (
            <div className="space-y-6">
              <div className="text-center space-y-2">
                <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-400 flex items-center justify-center mx-auto mb-3">
                  <QrCode className="w-6 h-6" />
                </div>
                <h2 className="text-lg font-bold text-white">Đã nhận diện mã vé QR</h2>
                <p className="text-xs text-stone-400 leading-relaxed">
                  Nhập mã Store PIN 6 chữ số do ADMIN cấp cho quán của bạn để xác thực thông tin đơn
                  hàng.
                </p>
              </div>

              {errorMessage && (
                <div className="p-3.5 rounded-2xl bg-red-950/60 border border-red-800/80 text-red-300 text-xs flex items-start gap-2.5">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
                  <div className="space-y-1">
                    <p className="font-medium">{errorMessage}</p>
                    {retryAfter && (
                      <p className="text-stone-400 text-[11px]">
                        Vui lòng chờ hết thời gian khóa tạm thời trước khi thử lại.
                      </p>
                    )}
                  </div>
                </div>
              )}

              <form onSubmit={handlePinSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="store-pin-input"
                    className="block text-xs font-semibold text-stone-300 mb-2 text-center"
                  >
                    Mã PIN cửa hàng (6 chữ số)
                  </label>
                  <input
                    id="store-pin-input"
                    type="password"
                    inputMode="numeric"
                    pattern="\d{6}"
                    maxLength={6}
                    autoComplete="one-time-code"
                    autoFocus
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="••••••"
                    disabled={step === "VERIFYING"}
                    className="w-full text-center text-2xl sm:text-3xl font-mono tracking-[0.25em] sm:tracking-[0.5em] py-3 sm:py-3.5 px-3 sm:px-4 rounded-2xl bg-stone-900 border border-stone-700 text-white placeholder-stone-600 focus:outline-hidden focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-all disabled:opacity-50 box-border"
                  />
                  <p className="text-[11px] text-stone-500 text-center mt-2">
                    Không chia sẻ mã PIN cho khách hàng hoặc bên ngoài.
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={pin.length !== 6 || step === "VERIFYING"}
                  className="w-full py-3.5 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 text-white font-semibold text-sm transition-all shadow-lg shadow-emerald-950/40 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 cursor-pointer"
                >
                  {step === "VERIFYING" ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Đang xác thực vé & PIN...</span>
                    </>
                  ) : (
                    <>
                      <span>Mở khóa thông tin vé</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>
            </div>
          )}

          {/* STEP: ELIGIBLE or REPORTING */}
          {(step === "ELIGIBLE" || step === "REPORTING") && verificationData && (
            <div className="space-y-6">
              <div className="p-3.5 rounded-2xl bg-emerald-950/60 border border-emerald-800/80 text-emerald-300 text-xs flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                <div>
                  <span className="font-bold uppercase tracking-wider block text-[11px]">
                    Vé hợp lệ · Sẵn sàng giao món
                  </span>
                  <span className="text-stone-300">
                    Vui lòng đối chiếu số lượng và thu tiền trực tiếp tại quầy.
                  </span>
                </div>
              </div>

              {/* Authorized Ticket Details */}
              <div className="bg-stone-900/80 rounded-2xl p-4 border border-stone-800 space-y-3.5 text-xs">
                <div className="flex items-center justify-between pb-3 border-b border-stone-800">
                  <span className="text-stone-400 flex items-center gap-1.5">
                    <ShoppingBag className="w-4 h-4 text-emerald-400" />
                    Số lượng túi nhận:
                  </span>
                  <span className="font-bold text-base text-white">
                    {verificationData.quantity} phần ăn
                  </span>
                </div>

                <div className="flex items-center justify-between pb-3 border-b border-stone-800">
                  <span className="text-stone-400 flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-amber-400" />
                    Khung giờ nhận món:
                  </span>
                  <span className="font-medium text-stone-200">
                    {formatVnTime(verificationData.pickupStartsAt)} –{" "}
                    {formatVnTime(verificationData.pickupEndsAt)}
                  </span>
                </div>

                <div className="pt-1">
                  <div className="text-[11px] text-stone-400 leading-relaxed bg-stone-950/40 p-2.5 rounded-xl border border-stone-800/60">
                    <strong className="text-amber-300">Quy trình quầy:</strong> Giao đúng{" "}
                    <span className="text-white font-bold">{verificationData.quantity} phần</span>,
                    thu tiền mặt hoặc chuyển khoản theo giá niêm yết trên vé của khách.
                  </div>
                </div>
              </div>

              {errorMessage && (
                <div className="p-3 rounded-xl bg-red-950/60 border border-red-800 text-red-300 text-xs">
                  {errorMessage}
                </div>
              )}

              <button
                type="button"
                onClick={handleReportSubmit}
                disabled={step === "REPORTING"}
                className="w-full py-4 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 text-white font-bold text-sm transition-all shadow-xl shadow-emerald-950/50 disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
              >
                {step === "REPORTING" ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Đang gửi báo cáo giao món...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-5 h-5" />
                    <span>Báo cáo đã giao món & Đã thu tiền</span>
                  </>
                )}
              </button>
            </div>
          )}

          {/* STEP: REPORTED (Fresh 201) */}
          {step === "REPORTED" && (
            <div className="space-y-6 text-center py-2">
              <div className="w-16 h-16 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 flex items-center justify-center mx-auto shadow-inner">
                <CheckCircle2 className="w-9 h-9" />
              </div>

              <div className="space-y-2">
                <h2 className="text-xl font-bold text-white font-serif">
                  Đã ghi nhận báo cáo giao món
                </h2>
                <div className="inline-block px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-semibold">
                  Chờ ADMIN đối soát
                </div>
              </div>

              <p className="text-xs text-stone-300 leading-relaxed max-w-xs mx-auto">
                Báo cáo của cửa hàng đã được lưu trữ thành công vào lúc{" "}
                <strong className="text-white font-mono">
                  {formatVnTime(reportResult?.reportedAt)}
                </strong>
                . Quản trị viên (ADMIN) sẽ thực hiện đối chiếu và hoàn tất chu kỳ đối soát.
              </p>

              <div className="pt-2">
                <button
                  type="button"
                  onClick={handleResetForNext}
                  className="w-full py-3.5 px-4 rounded-2xl bg-stone-700 hover:bg-stone-600 text-white font-semibold text-xs transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Quét tiếp vé khác</span>
                </button>
              </div>
            </div>
          )}

          {/* STEP: ALREADY_REPORTED (200 replayed or initially reported) */}
          {step === "ALREADY_REPORTED" && (
            <div className="space-y-6 text-center py-2">
              <div className="w-16 h-16 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-400 flex items-center justify-center mx-auto shadow-inner">
                <AlertTriangle className="w-9 h-9" />
              </div>

              <div className="space-y-2">
                <h2 className="text-xl font-bold text-white font-serif">
                  Vé này đã được báo cáo trước đó
                </h2>
                <div className="inline-block px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-semibold">
                  Chờ ADMIN đối soát
                </div>
              </div>

              <p className="text-xs text-stone-300 leading-relaxed max-w-xs mx-auto">
                Báo cáo giao món cho vé này đã được ghi nhận vào lúc{" "}
                <strong className="text-white font-mono">
                  {formatVnTime(reportResult?.reportedAt || verificationData?.reportedAt)}
                </strong>
                . Không cần thao tác lại.
              </p>

              <div className="pt-2">
                <button
                  type="button"
                  onClick={handleResetForNext}
                  className="w-full py-3.5 px-4 rounded-2xl bg-stone-700 hover:bg-stone-600 text-white font-semibold text-xs transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Quét tiếp vé khác</span>
                </button>
              </div>
            </div>
          )}

          {/* STEP: ERROR / MISSING HASH */}
          {step === "ERROR" && (
            <div className="space-y-6 text-center py-2">
              <div className="w-16 h-16 rounded-full bg-red-500/10 border border-red-500/30 text-red-400 flex items-center justify-center mx-auto shadow-inner">
                <ShieldAlert className="w-9 h-9" />
              </div>

              <div className="space-y-2">
                <h2 className="text-lg font-bold text-white">Chưa phát hiện mã vé</h2>
                <p className="text-xs text-stone-400 leading-relaxed max-w-xs mx-auto">
                  {errorMessage || "Không tìm thấy token vé từ liên kết quét mã QR."}
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-stone-900 border border-stone-800 text-[11px] text-stone-400 text-left space-y-1.5">
                <p className="font-semibold text-stone-200">Hướng dẫn nhân viên quán:</p>
                <ol className="list-decimal list-inside space-y-1 text-stone-400">
                  <li>Yêu cầu khách hàng mở Dinner Ticket trên điện thoại.</li>
                  <li>Dùng camera smartphone của quán quét trực tiếp mã QR trên vé.</li>
                  <li>Bấm vào đường link hiện lên để mở trang này với mã vé tự động.</li>
                </ol>
              </div>

              <button
                type="button"
                onClick={handleResetForNext}
                className="w-full py-3.5 px-4 rounded-2xl bg-stone-700 hover:bg-stone-600 text-white font-semibold text-xs transition-colors cursor-pointer"
              >
                Tải lại trang
              </button>
            </div>
          )}
        </div>
      </main>

      {/* Security Footer */}
      <footer className="max-w-md mx-auto w-full pt-4 pb-2 text-center text-[11px] text-stone-500 space-y-1">
        <p>Phiên xác minh tự xóa khỏi thanh địa chỉ để bảo vệ quyền riêng tư.</p>
        <p>Vừa Ngon Vừa Hời · Phiên bản xác nhận quầy V10 · PR05.3 Canonical</p>
      </footer>
    </div>
  );
}
