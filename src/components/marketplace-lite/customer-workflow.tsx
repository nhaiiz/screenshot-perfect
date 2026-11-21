import { useState } from "react";
import {
  Bell,
  CheckCircle2,
  Copy,
  Heart,
  QrCode,
  Share2,
  ShieldCheck,
  Sparkles,
  Star,
  X,
} from "lucide-react";
import { toast } from "sonner";

import type {
  CampaignAttribution,
  CustomerProfile,
  CustomerReservation,
  DailyRescueBagItem,
  OnboardingSurvey,
} from "@/lib/marketplace/contracts";
import { mockMarketplace } from "@/lib/marketplace/mock-service";
import { trackEvent } from "@/lib/marketplace/events";

interface CustomerWorkflowProps {
  bag: DailyRescueBagItem | null;
  onClose: () => void;
  onReservationComplete?: (reservation: CustomerReservation) => void;
}

export function CustomerWorkflowModal({
  bag,
  onClose,
  onReservationComplete,
}: CustomerWorkflowProps) {
  // Steps: "detail" -> "auth_survey" -> "confirmation" | "sold_out_notify" | "rating"
  const [step, setStep] = useState<
    "detail" | "auth_survey" | "confirmation" | "sold_out_notify" | "rating"
  >(bag?.stock === 0 ? "sold_out_notify" : "detail");

  // Registration state
  const [phone, setPhone] = useState("");
  const [authMethod, setAuthMethod] = useState<"phone" | "zalo">("phone");
  const [surveySource, setSurveySource] =
    useState<OnboardingSurvey["acquisitionSource"]>("poster_qr");
  const [knowsMember, setKnowsMember] = useState(false);
  const [memberName, setMemberName] = useState("");

  // Reservation result
  const [activeReservation, setActiveReservation] = useState<CustomerReservation | null>(null);
  const [currentCustomer, setCurrentCustomer] = useState<CustomerProfile | null>(null);

  // Rating state
  const [ratingStars, setRatingStars] = useState<1 | 2 | 3 | 4 | 5>(5);
  const [ratingComment, setRatingComment] = useState("");
  const [ratingSubmitted, setRatingSubmitted] = useState(false);

  // Notify-me state
  const [notifySubscribed, setNotifySubscribed] = useState(false);

  if (!bag) return null;

  function handleStartReservation() {
    if (bag?.stock === 0) {
      setStep("sold_out_notify");
      return;
    }
    trackEvent("reserve_start", { bagId: bag?.id, storeId: bag?.storeId });
    setStep("auth_survey");
  }

  function handleCompleteAuthAndReserve(e: React.FormEvent) {
    e.preventDefault();
    if (!bag) return;
    if (!phone || phone.length < 9) {
      toast.error("Vui lòng nhập số điện thoại hợp lệ để nhận mã lấy túi.");
      return;
    }

    try {
      // 1. Onboarding survey & Customer profile
      const survey: OnboardingSurvey = {
        acquisitionSource: surveySource,
        knowsTeamMember: knowsMember,
        teamMemberName: knowsMember ? memberName.trim() : undefined,
      };

      const attribution: Partial<CampaignAttribution> = {
        utmSource: "direct",
        trackedSource: "web:direct",
      };

      const customer = mockMarketplace.registerCustomer(phone, survey, attribution);
      setCurrentCustomer(customer);

      // 2. Reserve Bag & decrement stock atomically
      const res = mockMarketplace.reserveBag(bag.id, phone, customer.attribution);
      setActiveReservation(res);
      onReservationComplete?.(res);
      setStep("confirmation");
      toast.success("Giữ túi thành công! Quán đã nhận đơn giữ chỗ của bạn.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không thể đặt túi lúc này.");
    }
  }

  function handleSubscribeNotify(e: React.FormEvent) {
    e.preventDefault();
    if (!phone || phone.length < 9) {
      toast.error("Vui lòng nhập số điện thoại hoặc Zalo.");
      return;
    }
    mockMarketplace.subscribeNotifyMe(phone, bag?.storeId, bag?.category);
    setNotifySubscribed(true);
    toast.success("Đã đăng ký nhận tin! Chúng tôi sẽ nhắn bạn ngay khi quán mở túi mới.");
  }

  function handleSubmitRating(e: React.FormEvent) {
    e.preventDefault();
    if (!activeReservation) return;
    try {
      // In this prototype, we simulate verified pickup rating
      activeReservation.status = "delivered";
      mockMarketplace.submitRating(activeReservation.id, ratingStars, ratingComment);
      setRatingSubmitted(true);
      toast.success("Cảm ơn bạn đã gửi đánh giá bữa tối!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Chưa thể gửi đánh giá.");
    }
  }

  function copyReferralLink() {
    const code = currentCustomer?.personalReferralCode || "CBT2026";
    const link = `${window.location.origin}/?ref=${code}`;
    navigator.clipboard.writeText(link);
    trackEvent("referral_shared", { code });
    toast.success("Đã sao chép link giới thiệu cá nhân!");
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="relative w-full max-w-lg overflow-hidden rounded-2xl bg-[#F7F1E5] text-[#202823] shadow-2xl border border-[#E5DFD3]">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-[#E5DFD3] bg-white px-6 py-4">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#173F35] text-white">
              <Sparkles size={16} />
            </span>
            <span className="font-serif text-lg font-bold text-[#173F35]">
              {step === "confirmation"
                ? "Mã nhận túi của bạn"
                : step === "sold_out_notify"
                  ? "Túi đã hết hôm nay"
                  : step === "rating"
                    ? "Đánh giá bữa tối"
                    : bag.title}
            </span>
          </div>
          <button
            onClick={onClose}
            className="rounded-full p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-900 transition-colors"
            aria-label="Đóng"
          >
            <X size={18} />
          </button>
        </div>

        {/* Modal Body */}
        <div className="max-h-[80vh] overflow-y-auto p-6">
          {/* 1. BAG DETAIL VIEW */}
          {step === "detail" && (
            <div className="space-y-5">
              <div className="relative aspect-[16/10] overflow-hidden rounded-xl border border-[#E5DFD3] shadow-sm">
                <img src={bag.imageUrl} alt={bag.title} className="h-full w-full object-cover" />
                <span className="absolute bottom-3 left-3 rounded-md bg-black/75 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur-sm">
                  {bag.storeName} · {bag.storeDistrict}
                </span>
                <span className="absolute top-3 right-3 rounded-full bg-[#F26A3D] px-3 py-1 text-xs font-bold text-white shadow-md">
                  Tiết kiệm{" "}
                  {Math.round(((bag.originalPrice - bag.rescuePrice) / bag.originalPrice) * 100)}%
                </span>
              </div>

              <div>
                <p className="text-sm leading-relaxed text-[#38423E]">{bag.description}</p>
                <div className="mt-3 flex items-center gap-2 text-xs text-[#6B726F]">
                  <span className="font-semibold text-[#173F35]">Dị ứng có thể gặp:</span>
                  <span>{bag.allergens.join(", ") || "Không có"}</span>
                </div>
              </div>

              <div className="rounded-xl bg-white p-4 border border-[#E5DFD3] space-y-2">
                <div className="flex justify-between items-center text-sm">
                  <span className="text-gray-600">Khung giờ nhận:</span>
                  <span className="font-bold text-[#173F35]">{bag.pickupWindow}</span>
                </div>
                <div className="flex justify-between items-center text-sm">
                  <span className="text-gray-600">Địa chỉ quán:</span>
                  <span className="font-medium text-right text-gray-800 text-xs max-w-[240px]">
                    {bag.storeAddress}
                  </span>
                </div>
                <div className="flex justify-between items-center pt-2 border-t border-gray-100">
                  <span className="text-sm font-semibold text-gray-700">Giá cứu bữa tối:</span>
                  <div className="text-right">
                    <span className="text-lg font-black text-[#F26A3D]">
                      {bag.rescuePrice.toLocaleString("vi-VN")}đ
                    </span>
                    <del className="ml-2 text-xs text-gray-400">
                      {bag.originalPrice.toLocaleString("vi-VN")}đ
                    </del>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#173F35]">
                  {bag.stock <= 2 ? `⚡ Chỉ còn ${bag.stock} túi` : `Còn ${bag.stock} túi`}
                </span>
                <button
                  onClick={handleStartReservation}
                  className="rounded-xl bg-[#F26A3D] px-6 py-3 font-semibold text-white shadow-md hover:bg-[#D9562B] transition-all transform hover:-translate-y-0.5 active:translate-y-0"
                >
                  Giữ túi này ngay →
                </button>
              </div>
            </div>
          )}

          {/* 2. AUTHENTICATION & ONBOARDING SURVEY */}
          {step === "auth_survey" && (
            <form onSubmit={handleCompleteAuthAndReserve} className="space-y-4">
              <div className="rounded-xl bg-white p-4 border border-[#E5DFD3] space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-sm font-bold text-[#173F35]">
                    1. Xác thực số điện thoại nhận mã
                  </label>
                  <div className="flex rounded-lg bg-gray-100 p-0.5 text-xs font-semibold">
                    <button
                      type="button"
                      onClick={() => setAuthMethod("phone")}
                      className={`px-2.5 py-1 rounded-md transition-all ${
                        authMethod === "phone" ? "bg-white shadow text-[#173F35]" : "text-gray-500"
                      }`}
                    >
                      SMS Phone
                    </button>
                    <button
                      type="button"
                      onClick={() => setAuthMethod("zalo")}
                      className={`px-2.5 py-1 rounded-md transition-all ${
                        authMethod === "zalo" ? "bg-white shadow text-[#0068FF]" : "text-gray-500"
                      }`}
                    >
                      Zalo OTP
                    </button>
                  </div>
                </div>
                <input
                  type="tel"
                  placeholder="Nhập số điện thoại (VD: 0901234567)"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full rounded-lg border border-[#E5DFD3] px-3.5 py-2.5 text-sm focus:border-[#173F35] focus:outline-none"
                  required
                />
                <p className="text-xs text-[#6B726F]">
                  Mã nhận túi sẽ được gửi qua {authMethod === "zalo" ? "Zalo ZNS" : "tin nhắn SMS"}{" "}
                  để bạn đọc cho quán.
                </p>
              </div>

              {/* 2 MANDATORY SURVEY QUESTIONS */}
              <div className="rounded-xl bg-white p-4 border border-[#E5DFD3] space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-[#173F35] uppercase tracking-wide">
                    2. Bạn biết đến Cứu Bữa Tối từ đâu? *
                  </label>
                  <select
                    value={surveySource}
                    onChange={(e) =>
                      setSurveySource(e.target.value as OnboardingSurvey["acquisitionSource"])
                    }
                    className="w-full rounded-lg border border-[#E5DFD3] bg-white px-3 py-2 text-sm focus:border-[#173F35] focus:outline-none"
                  >
                    <option value="poster_qr">
                      Quét mã QR trên poster dán tường / trạm xe buýt
                    </option>
                    <option value="university_club">Câu lạc bộ sinh viên / Trường đại học</option>
                    <option value="facebook_community">Hội nhóm Facebook ẩm thực Sài Gòn</option>
                    <option value="tiktok">Video TikTok review món ăn</option>
                    <option value="friend_recommendation">Bạn bè / Người quen giới thiệu</option>
                    <option value="other">Nguồn khác</option>
                  </select>
                </div>

                <div className="space-y-2 pt-2 border-t border-gray-100">
                  <label className="text-xs font-bold text-[#173F35] uppercase tracking-wide">
                    3. Bạn có quen ai trong nhóm Cứu Bữa Tối không? *
                  </label>
                  <div className="flex gap-4 text-sm">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="knowsMember"
                        checked={!knowsMember}
                        onChange={() => setKnowsMember(false)}
                        className="text-[#173F35]"
                      />
                      <span>Không quen ai</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="knowsMember"
                        checked={knowsMember}
                        onChange={() => setKnowsMember(true)}
                        className="text-[#173F35]"
                      />
                      <span>Có quen thành viên</span>
                    </label>
                  </div>
                  {knowsMember && (
                    <input
                      type="text"
                      placeholder="Tên người quen trong team Cứu Bữa Tối"
                      value={memberName}
                      onChange={(e) => setMemberName(e.target.value)}
                      className="w-full rounded-lg border border-[#E5DFD3] px-3 py-2 text-sm mt-2 focus:border-[#173F35] focus:outline-none"
                      required
                    />
                  )}
                </div>
              </div>

              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setStep("detail")}
                  className="rounded-xl border border-[#E5DFD3] bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                >
                  Quay lại
                </button>
                <button
                  type="submit"
                  className="flex-1 rounded-xl bg-[#173F35] py-2.5 font-bold text-white shadow-md hover:bg-[#102F27] transition-all"
                >
                  Xác nhận giữ túi ngay
                </button>
              </div>
            </form>
          )}

          {/* 3. CONFIRMATION & SECURE PICKUP CODE */}
          {step === "confirmation" && activeReservation && (
            <div className="space-y-5 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
                <CheckCircle2 size={32} />
              </div>

              <div>
                <h3 className="font-serif text-2xl font-black text-[#173F35]">
                  Đặt giữ túi thành công!
                </h3>
                <p className="text-xs text-[#6B726F] mt-1">
                  Đến quán đúng giờ và đọc mã bên dưới để nhận món.
                </p>
              </div>

              {/* SECURE PICKUP CODE CARD */}
              <div className="mx-auto max-w-xs rounded-2xl border-2 border-dashed border-[#173F35] bg-white p-5 shadow-inner">
                <span className="text-xs font-bold uppercase tracking-widest text-[#6B726F]">
                  MÃ NHẬN TÚI CỦA BẠN
                </span>
                <div className="my-2 font-mono text-3xl font-black tracking-widest text-[#F26A3D]">
                  {activeReservation.pickupCode}
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
                  <ShieldCheck size={13} /> Thanh toán tại quán:{" "}
                  {activeReservation.grossAmount.toLocaleString("vi-VN")}đ
                </span>
              </div>

              <div className="rounded-xl bg-white p-4 text-left text-xs space-y-2 border border-[#E5DFD3]">
                <div className="flex justify-between">
                  <span className="text-gray-500">Quán:</span>
                  <span className="font-bold text-gray-800">{activeReservation.storeName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Địa chỉ:</span>
                  <span className="font-medium text-right text-gray-700">
                    {activeReservation.storeAddress}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Giờ nhận túi:</span>
                  <span className="font-bold text-[#173F35]">
                    {activeReservation.pickupWindow} hôm nay
                  </span>
                </div>
              </div>

              {/* PERSONAL REFERRAL LINK */}
              <div className="rounded-xl bg-[#EBF4F0] p-4 text-left border border-[#C5DDD4] space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#173F35]">
                  <Share2 size={14} /> Giới thiệu bạn bè cùng Cứu Bữa Tối
                </div>
                <p className="text-xs text-[#38423E]">
                  Mã cá nhân của bạn: <b>{currentCustomer?.personalReferralCode || "CBT2026"}</b>.
                  Chia sẻ link để nhận thêm quà tặng khi bạn bè hoàn thành nhận túi!
                </p>
                <button
                  type="button"
                  onClick={copyReferralLink}
                  className="w-full flex items-center justify-center gap-1.5 rounded-lg bg-[#173F35] py-2 text-xs font-bold text-white hover:bg-[#102F27]"
                >
                  <Copy size={13} /> Sao chép link giới thiệu
                </button>
              </div>

              {/* SIMULATE POST-PICKUP RATING PROTOTYPE BUTTON */}
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setStep("rating")}
                  className="text-xs text-[#173F35] underline hover:text-[#F26A3D]"
                >
                  [Thử nghiệm Prototype] Đã nhận túi xong? Nhấp để viết đánh giá →
                </button>
              </div>
            </div>
          )}

          {/* 4. SOLD OUT STATE & NOTIFY-ME SUBSCRIPTION */}
          {step === "sold_out_notify" && (
            <div className="space-y-4">
              <div className="rounded-xl bg-amber-50 p-4 border border-amber-200 text-amber-900 text-sm">
                <b>⚡ Rất tiếc, túi này vừa hết hàng hôm nay!</b>
                <p className="text-xs mt-1 text-amber-800">
                  Số lượng túi mỗi ngày phụ thuộc vào lượng đồ ăn cần cứu tại quán. Hãy để lại số
                  điện thoại để nhận tin ngay khi quán mở túi mới vào ngày mai.
                </p>
              </div>

              {!notifySubscribed ? (
                <form
                  onSubmit={handleSubscribeNotify}
                  className="rounded-xl bg-white p-4 border border-[#E5DFD3] space-y-3"
                >
                  <div className="flex items-center gap-2 text-xs font-bold uppercase text-[#173F35]">
                    <Bell size={14} /> Đăng ký nhận thông báo có túi mới
                  </div>
                  <input
                    type="tel"
                    placeholder="Số điện thoại hoặc Zalo của bạn"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full rounded-lg border border-[#E5DFD3] px-3.5 py-2.5 text-sm focus:border-[#173F35] focus:outline-none"
                    required
                  />
                  <button
                    type="submit"
                    className="w-full rounded-xl bg-[#173F35] py-2.5 text-sm font-bold text-white shadow hover:bg-[#102F27]"
                  >
                    Nhận thông báo khi có túi mới
                  </button>
                </form>
              ) : (
                <div className="rounded-xl bg-emerald-50 p-4 border border-emerald-200 text-emerald-900 text-sm flex items-center gap-2">
                  <CheckCircle2 size={20} className="text-emerald-600 flex-shrink-0" />
                  <span>Đã lưu đăng ký! Chúng tôi sẽ nhắn bạn khi {bag.storeName} có túi mới.</span>
                </div>
              )}
            </div>
          )}

          {/* 5. VERIFIED POST-PICKUP RATING */}
          {step === "rating" && (
            <form onSubmit={handleSubmitRating} className="space-y-4">
              <div className="text-center">
                <h4 className="font-serif text-lg font-bold text-[#173F35]">
                  Đánh giá bữa tối tại {bag.storeName}
                </h4>
                <p className="text-xs text-[#6B726F]">
                  Chỉ khách hàng đã nhận túi thực tế mới có thể để lại đánh giá xác thực.
                </p>
              </div>

              {!ratingSubmitted ? (
                <div className="space-y-4 rounded-xl bg-white p-4 border border-[#E5DFD3]">
                  <div className="flex justify-center gap-2">
                    {([1, 2, 3, 4, 5] as const).map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setRatingStars(star)}
                        className={`p-1 transition-transform hover:scale-110 ${
                          star <= ratingStars ? "text-amber-400" : "text-gray-300"
                        }`}
                      >
                        <Star size={28} fill={star <= ratingStars ? "currentColor" : "none"} />
                      </button>
                    ))}
                  </div>

                  <textarea
                    placeholder="Chất lượng đồ ăn như thế nào? Quán đón tiếp bạn ra sao? (VD: Đồ ăn còn nóng, bánh thơm giòn...)"
                    value={ratingComment}
                    onChange={(e) => setRatingComment(e.target.value)}
                    rows={3}
                    className="w-full rounded-lg border border-[#E5DFD3] p-3 text-sm focus:border-[#173F35] focus:outline-none"
                    required
                  />

                  <button
                    type="submit"
                    className="w-full rounded-xl bg-[#F26A3D] py-2.5 font-bold text-white shadow hover:bg-[#D9562B]"
                  >
                    Gửi đánh giá xác thực
                  </button>
                </div>
              ) : (
                <div className="rounded-xl bg-emerald-50 p-5 text-center border border-emerald-200 space-y-2">
                  <Heart size={32} className="mx-auto text-[#F26A3D]" fill="currentColor" />
                  <p className="text-sm font-bold text-[#173F35]">
                    Cảm ơn bạn đã tiếp sức cứu bữa tối!
                  </p>
                  <p className="text-xs text-gray-600">
                    Đánh giá của bạn giúp quán duy trì chất lượng bữa ăn tốt nhất.
                  </p>
                  <button
                    type="button"
                    onClick={onClose}
                    className="mt-2 rounded-lg bg-[#173F35] px-5 py-2 text-xs font-bold text-white"
                  >
                    Hoàn tất
                  </button>
                </div>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
