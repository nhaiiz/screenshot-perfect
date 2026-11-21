import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock3,
  Copy,
  HelpCircle,
  Info,
  Leaf,
  MapPin,
  Phone,
  QrCode,
  Share2,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
} from "lucide-react";
import { toast } from "sonner";

import { catalog, formatPrice } from "@/lib/marketplace/catalog";
import type {
  CustomerReservation,
  DailyRescueBagItem,
  OnboardingSurvey,
} from "@/lib/marketplace/contracts";
import { trackEvent } from "@/lib/marketplace/events";
import { mockMarketplace } from "@/lib/marketplace/mock-service";

interface ReservationFlowProps {
  bagId: string;
}

type Step = "confirm" | "auth" | "survey" | "success";

export function ReservationFlow({ bagId }: ReservationFlowProps) {
  const navigate = useNavigate();

  // Find bag from mock service or catalog
  const mockBags = mockMarketplace.getBags();
  let bag = mockMarketplace.getBagById(bagId);

  if (!bag) {
    const catalogItem = catalog.find((c) => c.id === bagId);
    if (catalogItem) {
      bag = {
        id: catalogItem.id,
        storeId: catalogItem.storeId,
        storeName: catalogItem.store,
        storeAddress: `${catalogItem.district}, TP. Hồ Chí Minh`,
        storeDistrict: catalogItem.district,
        title: catalogItem.title,
        description: catalogItem.description,
        category: catalogItem.category,
        originalPrice: catalogItem.originalPrice,
        rescuePrice: catalogItem.price,
        stock: catalogItem.stock,
        initialStock: catalogItem.stock + 2,
        pickupWindow: catalogItem.pickup,
        activeDate: new Date().toISOString().slice(0, 10),
        status: catalogItem.stock > 0 ? "published" : "sold_out",
        allergens: ["Thông tin chi tiết tại quán"],
        imageUrl: catalogItem.image,
      };
    } else {
      bag = mockBags[0]!;
    }
  }

  // Multi-step state
  const [currentStep, setCurrentStep] = useState<Step>("confirm");
  const [quantity, setQuantity] = useState(1);

  // Auth state
  const [authMethod, setAuthMethod] = useState<"phone" | "zalo">("phone");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [phoneError, setPhoneError] = useState<string | null>(null);

  // Survey state (Never preselected, supports skip)
  const [knownSource, setKnownSource] = useState<
    OnboardingSurvey["acquisitionSource"] | "skip" | ""
  >("");
  const [knowsMember, setKnowsMember] = useState<"yes" | "no" | "skip" | "">("");
  const [teamMemberName, setTeamMemberName] = useState("");

  // Reservation result state
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [reservationResult, setReservationResult] = useState<CustomerReservation | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Track initial reservation flow open
  useEffect(() => {
    trackEvent("reserve_start", {
      bagId: bag.id,
      bagTitle: bag.title,
      price: bag.rescuePrice,
    });
  }, [bag.id, bag.title, bag.rescuePrice]);

  const isSoldOut = bag.stock <= 0 || bag.status === "sold_out";

  // Step 1: Validate and proceed to auth
  const handleProceedToAuth = () => {
    if (isSoldOut) {
      toast.error("Túi này vừa hết số lượng hôm nay!");
      return;
    }
    setCurrentStep("auth");
  };

  // Step 2: Validate phone and decide next step (survey or direct reserve)
  const handleProceedFromAuth = () => {
    setPhoneError(null);
    const cleanedPhone = customerPhone.replace(/\D/g, "");

    if (!cleanedPhone || cleanedPhone.length < 10 || cleanedPhone.length > 11) {
      setPhoneError("Vui lòng nhập số điện thoại Việt Nam hợp lệ (10-11 chữ số).");
      return;
    }

    if (!customerName.trim()) {
      setCustomerName("Khách cứu bữa");
    }

    // Check if customer already completed survey in existing profiles
    const existingProfile = mockMarketplace.getCustomerProfile(cleanedPhone);
    if (existingProfile) {
      // Returning customer: skip survey directly to completion
      executeReservation(cleanedPhone, customerName.trim() || "Khách cứu bữa", undefined);
    } else {
      // First-time customer: show survey
      setCurrentStep("survey");
    }
  };

  // Step 3: Complete survey and reserve
  const handleCompleteSurveyAndReserve = () => {
    const cleanedPhone = customerPhone.replace(/\D/g, "");
    const survey: OnboardingSurvey = {
      acquisitionSource: knownSource === "" || knownSource === "skip" ? "other" : knownSource,
      knowsTeamMember: knowsMember === "yes",
      teamMemberName: knowsMember === "yes" ? teamMemberName.trim() : undefined,
    };

    trackEvent("register_survey_complete", {
      acquisitionSource: survey.acquisitionSource,
      knowsTeamMember: survey.knowsTeamMember,
    });

    executeReservation(cleanedPhone, customerName.trim() || "Khách cứu bữa", survey);
  };

  const executeReservation = (phone: string, _name: string, survey?: OnboardingSurvey) => {
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      if (survey) {
        mockMarketplace.registerCustomer(phone, survey);
      }
      // Attempt reservation in mock domain service
      const reservation = mockMarketplace.reserveBag(bag.id, phone);

      setReservationResult(reservation);
      setCurrentStep("success");
      toast.success(`Giữ túi thành công! Mã nhận của bạn là ${reservation.pickupCode}`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Có lỗi xảy ra khi giữ túi.";
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const copyPickupCode = () => {
    if (reservationResult) {
      void navigator.clipboard.writeText(reservationResult.pickupCode);
      toast.success(`Đã sao chép mã ${reservationResult.pickupCode}`);
    }
  };

  const referralCode = `CBT${customerPhone.slice(-4).toUpperCase() || "SAIGON"}`;

  const copyReferralLink = () => {
    const link = `${window.location.origin}/?ref=${referralCode}`;
    void navigator.clipboard.writeText(link);
    toast.success("Đã sao chép link giới thiệu tặng bạn bè!");
  };

  return (
    <div className="min-h-screen bg-[#F7F1E5] text-[#173F35] pb-16">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-[#F7F1E5]/90 backdrop-blur-md border-b border-[#173F35]/10">
        <div className="max-w-3xl mx-auto px-4 h-16 flex items-center justify-between">
          <Link
            to="/bags/$id"
            params={{ id: bag.id }}
            className="inline-flex items-center gap-2 text-sm font-semibold text-[#173F35] hover:text-[#F26A3D] transition-colors"
          >
            <ArrowLeft size={18} />
            <span>Quay lại</span>
          </Link>

          <Link to="/" className="flex items-center gap-2 font-serif font-bold text-lg">
            <span className="w-8 h-8 rounded-full bg-[#173F35] text-white flex items-center justify-center">
              <Leaf size={16} />
            </span>
            <span>Cứu Bữa Tối</span>
          </Link>

          <div className="w-16 text-right text-xs font-semibold text-stone-500">
            {currentStep === "confirm" && "Bước 1/4"}
            {currentStep === "auth" && "Bước 2/4"}
            {currentStep === "survey" && "Bước 3/4"}
            {currentStep === "success" && "Hoàn tất"}
          </div>
        </div>
      </header>

      {/* Progress Indicator */}
      <div className="max-w-3xl mx-auto px-4 pt-6">
        <div className="flex items-center justify-between gap-2 mb-8">
          {[
            { id: "confirm", label: "Xác nhận" },
            { id: "auth", label: "Thông tin" },
            { id: "survey", label: "Khảo sát" },
            { id: "success", label: "Mã nhận" },
          ].map((item, index) => {
            const stepOrder = ["confirm", "auth", "survey", "success"];
            const isCompleted = stepOrder.indexOf(currentStep) > index;
            const isCurrent = currentStep === item.id;

            return (
              <div key={item.id} className="flex-1 flex flex-col items-center">
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold transition-colors ${
                    isCompleted
                      ? "bg-emerald-600 text-white"
                      : isCurrent
                        ? "bg-[#F26A3D] text-white shadow-sm ring-4 ring-[#F26A3D]/20"
                        : "bg-white text-stone-400 border border-stone-200"
                  }`}
                >
                  {isCompleted ? <CheckCircle2 size={16} /> : index + 1}
                </div>
                <span
                  className={`text-[11px] mt-1.5 font-medium hidden sm:inline ${
                    isCurrent ? "text-[#173F35] font-bold" : "text-stone-500"
                  }`}
                >
                  {item.label}
                </span>
              </div>
            );
          })}
        </div>

        {/* ===================================================================
            STEP 1: CONFIRM PRODUCT & QUANTITY
            =================================================================== */}
        {currentStep === "confirm" && (
          <div className="bg-white rounded-3xl p-6 md:p-8 shadow-sm border border-[#173F35]/10 space-y-6">
            <div>
              <span className="text-xs font-semibold text-[#F26A3D] uppercase tracking-wider">
                Bước 1 · Xác nhận túi cứu bữa
              </span>
              <h1 className="font-serif text-2xl md:text-3xl font-bold mt-1">
                Kiểm tra phần ăn & khung giờ
              </h1>
            </div>

            {/* Bag Card Summary */}
            <div className="flex gap-4 p-4 rounded-2xl bg-[#F7F1E5] border border-[#173F35]/10 items-center">
              <img
                src={bag.imageUrl}
                alt={bag.title}
                className="w-20 h-20 rounded-xl object-cover shrink-0"
              />
              <div className="flex-1 min-w-0">
                <span className="text-xs font-semibold text-stone-500">{bag.storeName}</span>
                <h3 className="font-serif font-bold text-base truncate">{bag.title}</h3>
                <div className="flex items-center gap-1.5 text-xs text-stone-600 mt-1">
                  <Clock3 size={14} className="text-[#F26A3D]" />
                  <span>Nhận lúc: {bag.pickupWindow}</span>
                </div>
                <div className="text-xs text-[#F26A3D] font-bold mt-1">
                  {formatPrice(bag.rescuePrice)} / túi
                </div>
              </div>
            </div>

            {/* Store Location */}
            <div className="p-4 rounded-2xl border border-stone-200 space-y-2 text-sm text-stone-700">
              <div className="flex items-start gap-2.5">
                <MapPin size={18} className="text-[#173F35] shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold text-[#173F35]">{bag.storeName}</div>
                  <div className="text-xs text-stone-500">{bag.storeAddress}</div>
                </div>
              </div>
            </div>

            {/* Quantity Selector */}
            <div className="space-y-3">
              <div className="flex items-center justify-between text-sm">
                <span className="font-semibold text-stone-700">Số lượng muốn giữ:</span>
                <span className="text-xs text-emerald-700 font-medium">Còn {bag.stock} túi</span>
              </div>
              <div className="flex items-center gap-3">
                {[1, 2].map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={q > bag.stock}
                    onClick={() => setQuantity(q)}
                    className={`flex-1 py-3 rounded-xl border text-sm font-bold transition-all ${
                      quantity === q
                        ? "border-[#F26A3D] bg-[#F26A3D]/10 text-[#F26A3D] ring-2 ring-[#F26A3D]/20"
                        : "border-stone-200 bg-white text-stone-700 hover:border-stone-300"
                    } ${q > bag.stock ? "opacity-40 cursor-not-allowed" : "cursor-pointer"}`}
                  >
                    {q} túi ({formatPrice(bag.rescuePrice * q)})
                  </button>
                ))}
              </div>
            </div>

            {/* Payment Transparency Notice */}
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-900 flex items-start gap-3">
              <Info size={18} className="text-amber-700 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold">Không thu tiền trực tuyến: </span>
                Bạn sẽ thanh toán trực tiếp số tiền{" "}
                <b className="text-[#F26A3D]">{formatPrice(bag.rescuePrice * quantity)}</b> bằng
                tiền mặt hoặc chuyển khoản tại quầy quán khi nhận túi.
              </div>
            </div>

            {/* Action */}
            <button
              type="button"
              disabled={isSoldOut}
              onClick={handleProceedToAuth}
              className="w-full py-4 px-6 rounded-2xl bg-[#F26A3D] hover:bg-[#d8582d] text-white font-bold text-base shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <span>Tiếp tục xác thực thông tin</span>
              <ShoppingBag size={18} />
            </button>
          </div>
        )}

        {/* ===================================================================
            STEP 2: CUSTOMER AUTHENTICATION (SIMULATED SMS/ZALO)
            =================================================================== */}
        {currentStep === "auth" && (
          <div className="bg-white rounded-3xl p-6 md:p-8 shadow-sm border border-[#173F35]/10 space-y-6">
            <div>
              <span className="text-xs font-semibold text-[#F26A3D] uppercase tracking-wider">
                Bước 2 · Xác thực người nhận
              </span>
              <h1 className="font-serif text-2xl md:text-3xl font-bold mt-1">
                Thông tin nhận túi tại quán
              </h1>
              <p className="text-sm text-stone-600 mt-1">
                Mã nhận túi CBT-XXXX sẽ được liên kết với số điện thoại của bạn.
              </p>
            </div>

            {/* Simulation Disclaimer Alert */}
            <div className="bg-blue-50 border border-blue-200 rounded-2xl p-4 text-xs text-blue-900 flex items-start gap-3">
              <ShieldCheck size={18} className="text-blue-700 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold">Mô phỏng xác thực (Thử nghiệm Track A): </span>
                Hệ thống xác thực nội bộ mô phỏng để bảo vệ quyền riêng tư; không gửi tin nhắn SMS
                hoặc Zalo qua nhà mạng viễn thông.
              </div>
            </div>

            {/* Auth Method Toggle */}
            <div className="flex rounded-xl bg-stone-100 p-1 border border-stone-200">
              <button
                type="button"
                onClick={() => setAuthMethod("phone")}
                className={`flex-1 py-2 text-xs font-bold rounded-lg transition-colors flex items-center justify-center gap-2 ${
                  authMethod === "phone"
                    ? "bg-white text-[#173F35] shadow-xs"
                    : "text-stone-500 hover:text-stone-800"
                }`}
              >
                <Phone size={14} /> Số điện thoại (SMS)
              </button>
              <button
                type="button"
                onClick={() => setAuthMethod("zalo")}
                className={`flex-1 py-2 text-xs font-bold rounded-lg transition-colors flex items-center justify-center gap-2 ${
                  authMethod === "zalo"
                    ? "bg-white text-[#173F35] shadow-xs"
                    : "text-stone-500 hover:text-stone-800"
                }`}
              >
                <Sparkles size={14} /> Zalo Xác thực
              </button>
            </div>

            {/* Input Form */}
            <div className="space-y-4">
              <div>
                <label
                  htmlFor="customer-phone"
                  className="block text-xs font-semibold text-stone-700 mb-1.5"
                >
                  Số điện thoại của bạn *
                </label>
                <input
                  id="customer-phone"
                  type="tel"
                  value={customerPhone}
                  onChange={(e) => {
                    setCustomerPhone(e.target.value);
                    if (phoneError) setPhoneError(null);
                  }}
                  placeholder="Ví dụ: 0901234567"
                  className="w-full px-4 py-3 rounded-xl border border-stone-300 text-sm focus:border-[#173F35] focus:ring-2 focus:ring-[#173F35]/20 outline-hidden"
                />
                {phoneError && <p className="text-xs text-red-600 mt-1.5">{phoneError}</p>}
              </div>

              <div>
                <label
                  htmlFor="customer-name"
                  className="block text-xs font-semibold text-stone-700 mb-1.5"
                >
                  Tên của bạn (để nhân viên xưng hô tại quầy)
                </label>
                <input
                  id="customer-name"
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Ví dụ: Hoàng Hải"
                  className="w-full px-4 py-3 rounded-xl border border-stone-300 text-sm focus:border-[#173F35] focus:ring-2 focus:ring-[#173F35]/20 outline-hidden"
                />
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setCurrentStep("confirm")}
                className="px-5 py-3.5 rounded-xl border border-stone-200 text-stone-700 font-semibold text-sm hover:bg-stone-50 transition-colors"
              >
                Quay lại
              </button>
              <button
                type="button"
                onClick={handleProceedFromAuth}
                className="flex-1 py-3.5 rounded-xl bg-[#F26A3D] hover:bg-[#d8582d] text-white font-bold text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>Tiếp tục</span>
                <CheckCircle2 size={16} />
              </button>
            </div>
          </div>
        )}

        {/* ===================================================================
            STEP 3: FIRST-TIME ONBOARDING SURVEY
            =================================================================== */}
        {currentStep === "survey" && (
          <div className="bg-white rounded-3xl p-6 md:p-8 shadow-sm border border-[#173F35]/10 space-y-6">
            <div>
              <span className="text-xs font-semibold text-[#F26A3D] uppercase tracking-wider">
                Bước 3 · Khảo sát ngắn cho thành viên mới
              </span>
              <h1 className="font-serif text-2xl md:text-3xl font-bold mt-1">
                2 câu hỏi giúp chúng tôi cải thiện
              </h1>
              <p className="text-sm text-stone-600 mt-1">
                Khảo sát chỉ thực hiện 1 lần duy nhất trong lần giữ túi đầu tiên. Bạn có thể chọn bỏ
                qua nếu không muốn chia sẻ.
              </p>
            </div>

            {/* Question 1: Acquisition Source */}
            <div className="space-y-3 pt-2">
              <label className="block text-sm font-bold text-[#173F35]">
                1. Bạn biết đến Cứu Bữa Tối từ đâu?
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {[
                  { value: "poster_qr", label: "Poster / Sticker tại quán" },
                  { value: "friend_recommendation", label: "Bạn bè, đồng nghiệp giới thiệu" },
                  { value: "facebook_community", label: "Mạng xã hội (Facebook)" },
                  { value: "tiktok", label: "Video TikTok" },
                  { value: "university_club", label: "Câu lạc bộ / Trường học" },
                  { value: "other", label: "Tôi tự tìm thấy trên mạng" },
                  { value: "skip", label: "Không muốn chia sẻ" },
                ].map((item) => (
                  <label
                    key={item.value}
                    className={`flex items-center gap-3 p-3.5 rounded-xl border text-xs font-medium cursor-pointer transition-all ${
                      knownSource === item.value
                        ? "border-[#173F35] bg-[#173F35]/5 text-[#173F35] font-bold ring-1 ring-[#173F35]"
                        : "border-stone-200 text-stone-700 hover:border-stone-300"
                    }`}
                  >
                    <input
                      type="radio"
                      name="knownSource"
                      value={item.value}
                      checked={knownSource === item.value}
                      onChange={() =>
                        setKnownSource(item.value as OnboardingSurvey["acquisitionSource"])
                      }
                      className="accent-[#173F35]"
                    />
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Question 2: Team Member Recognition */}
            <div className="space-y-3 pt-2">
              <label className="block text-sm font-bold text-[#173F35]">
                2. Bạn có quen ai trong nhóm sáng lập Cứu Bữa Tối không?
              </label>
              <div className="space-y-2">
                {[
                  { value: "no", label: "Không, tôi chưa quen ai cả" },
                  { value: "yes", label: "Có, tôi có quen thành viên trong nhóm" },
                  { value: "skip", label: "Không muốn trả lời" },
                ].map((item) => (
                  <label
                    key={item.value}
                    className={`flex items-center gap-3 p-3 rounded-xl border text-xs font-medium cursor-pointer transition-all ${
                      knowsMember === item.value
                        ? "border-[#173F35] bg-[#173F35]/5 text-[#173F35] font-bold ring-1 ring-[#173F35]"
                        : "border-stone-200 text-stone-700 hover:border-stone-300"
                    }`}
                  >
                    <input
                      type="radio"
                      name="knowsMember"
                      value={item.value}
                      checked={knowsMember === item.value}
                      onChange={() => setKnowsMember(item.value as "yes" | "no" | "skip")}
                      className="accent-[#173F35]"
                    />
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>

              {knowsMember === "yes" && (
                <div className="pt-2 animate-in fade-in duration-200">
                  <label
                    htmlFor="team-member-name"
                    className="block text-xs font-semibold text-stone-600 mb-1"
                  >
                    Tên thành viên bạn quen (để nhóm gửi lời cảm ơn):
                  </label>
                  <input
                    id="team-member-name"
                    type="text"
                    value={teamMemberName}
                    onChange={(e) => setTeamMemberName(e.target.value)}
                    placeholder="Ví dụ: Hoàng, Linh..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm focus:border-[#173F35] outline-hidden"
                  />
                </div>
              )}
            </div>

            {/* Error Message */}
            {errorMessage && (
              <div className="p-3 bg-red-50 text-red-700 rounded-xl text-xs flex items-center gap-2">
                <AlertCircle size={16} />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex gap-3 pt-4 border-t border-stone-100">
              <button
                type="button"
                onClick={() => setCurrentStep("auth")}
                className="px-5 py-3.5 rounded-xl border border-stone-200 text-stone-700 font-semibold text-sm hover:bg-stone-50 transition-colors"
              >
                Quay lại
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleCompleteSurveyAndReserve}
                className="flex-1 py-3.5 rounded-xl bg-[#F26A3D] hover:bg-[#d8582d] text-white font-bold text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {isSubmitting ? (
                  <span>Đang xử lý đặt túi…</span>
                ) : (
                  <>
                    <span>Hoàn tất & Nhận mã giữ túi</span>
                    <CheckCircle2 size={16} />
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* ===================================================================
            STEP 4: RESERVATION SUCCESS & SECURE PICKUP CODE
            =================================================================== */}
        {currentStep === "success" && reservationResult && (
          <div className="bg-white rounded-3xl p-6 md:p-8 shadow-sm border border-[#173F35]/10 space-y-6 text-center">
            <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto shadow-xs">
              <CheckCircle2 size={36} />
            </div>

            <div>
              <span className="text-xs font-semibold text-emerald-800 uppercase tracking-wider bg-emerald-50 px-3 py-1 rounded-full border border-emerald-200">
                Giữ chỗ thành công
              </span>
              <h1 className="font-serif text-3xl font-bold mt-3">Mã nhận túi của bạn</h1>
              <p className="text-sm text-stone-600 mt-1">
                Hãy đưa mã này cho nhân viên quán tại quầy để nhận túi cứu bữa.
              </p>
            </div>

            {/* Secure Pickup Code Block */}
            <div className="bg-[#F7F1E5] rounded-3xl p-6 border-2 border-dashed border-[#173F35]/30 max-w-md mx-auto space-y-3">
              <div className="flex items-center justify-center gap-2">
                <span className="text-xs uppercase tracking-widest text-stone-500 font-semibold">
                  Mã nhận món
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold border border-amber-200">
                  MÃ MÔ PHỎNG THỬ NGHIỆM (DEMO)
                </span>
              </div>
              <div className="font-mono text-4xl md:text-5xl font-black text-[#173F35] tracking-widest selection:bg-[#F26A3D] selection:text-white">
                {reservationResult.pickupCode}
              </div>
              <div className="pt-2 flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={copyPickupCode}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-white border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50 transition-colors shadow-xs"
                >
                  <Copy size={13} /> Sao chép mã
                </button>
              </div>
            </div>

            {/* Pickup Instructions Checklist */}
            <div className="bg-stone-50 rounded-2xl p-5 border border-stone-200 text-left space-y-3 max-w-md mx-auto text-xs text-stone-700">
              <div className="font-bold text-[#173F35] text-sm flex items-center gap-2">
                <Store size={16} className="text-[#F26A3D]" />
                <span>Hướng dẫn nhận túi tại quán</span>
              </div>
              <div className="space-y-2 pt-1 border-t border-stone-200">
                <div className="flex items-start gap-2">
                  <MapPin size={14} className="text-[#173F35] shrink-0 mt-0.5" />
                  <span>
                    <b>Địa chỉ:</b> {bag.storeAddress} ({bag.storeName})
                  </span>
                </div>
                <div className="flex items-start gap-2">
                  <Clock3 size={14} className="text-[#173F35] shrink-0 mt-0.5" />
                  <span>
                    <b>Khung giờ nhận:</b> {bag.pickupWindow} hôm nay
                  </span>
                </div>
                <div className="flex items-start gap-2">
                  <CheckCircle2 size={14} className="text-emerald-700 shrink-0 mt-0.5" />
                  <span>
                    <b>Thanh toán tại quán:</b> {formatPrice(reservationResult.grossAmount)} (tiền
                    mặt / CK)
                  </span>
                </div>
              </div>
            </div>

            {/* Referral Sharing Card */}
            <div className="bg-[#173F35]/5 rounded-2xl p-5 border border-[#173F35]/15 max-w-md mx-auto text-left space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#173F35]">
                <Share2 size={14} className="text-[#F26A3D]" />
                <span>Rủ bạn bè cùng cứu bữa tối</span>
              </div>
              <p className="text-xs text-stone-600">
                Mã giới thiệu của bạn là <b>{referralCode}</b>. Chia sẻ link để giúp thêm nhiều món
                ngon không bị lãng phí!
              </p>
              <button
                type="button"
                onClick={copyReferralLink}
                className="w-full mt-2 py-2 px-3 rounded-xl bg-white border border-[#173F35]/20 text-xs font-bold text-[#173F35] hover:bg-stone-50 transition-colors flex items-center justify-center gap-1.5"
              >
                <Copy size={13} /> Sao chép link giới thiệu
              </button>
            </div>

            {/* Exit Actions */}
            <div className="flex flex-col sm:flex-row gap-3 max-w-md mx-auto pt-2">
              <Link
                to="/explore"
                className="flex-1 py-3.5 px-4 rounded-xl bg-[#173F35] text-white font-bold text-sm text-center hover:bg-[#123129] transition-colors"
              >
                Xem thêm các túi khác
              </Link>
              <Link
                to="/"
                className="px-5 py-3.5 rounded-xl border border-stone-200 text-stone-700 font-semibold text-sm hover:bg-stone-50 transition-colors"
              >
                Trang chủ
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
