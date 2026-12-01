import { useState } from "react";
import { Check, CheckCircle2, Clock3, Copy, Info, Leaf, MapPin, Printer, Store, XCircle } from "lucide-react";
import { toast } from "sonner";
import { formatPrice } from "@/lib/marketplace/catalog";
import { formatVietnamDate, formatVietnamTime, formatVietnamTimeRange } from "@/lib/marketplace/checkout";
import type { ConfirmedReservationData } from "@/lib/marketplace/reservation-api";
import { QrMatrix } from "./qr-matrix";

export interface DinnerTicketCardProps {
  reservation: ConfirmedReservationData;
  fallbackBagTitle?: string;
  fallbackStoreName?: string;
  fallbackStoreAddress?: string;
  fallbackPickupWindow?: string;
  fallbackActiveDate?: string;
  fallbackTotalPrice?: number;
  onClose?: () => void;
}

export function DinnerTicketCard({
  reservation,
  fallbackBagTitle,
  fallbackStoreName,
  fallbackStoreAddress,
  fallbackPickupWindow,
  fallbackActiveDate,
  fallbackTotalPrice,
  onClose,
}: DinnerTicketCardProps) {
  const [copiedCode, setCopiedCode] = useState(false);

  const isConfirmed = reservation.status === "confirmed";
  const isExpired = reservation.status === "expired";
  const rewardPricing = reservation.reward_pricing;
  const isRewardTicket = Boolean(rewardPricing);
  const bagTitle = reservation.bag_title || fallbackBagTitle || "Túi phần ăn";
  const storeName = reservation.store_name || fallbackStoreName || "Cửa hàng đối tác";
  const storeAddress = reservation.store_address || fallbackStoreAddress || "";
  const totalPrice = reservation.total_price ?? fallbackTotalPrice ?? 0;
  const pickupRange =
    formatVietnamTimeRange(reservation.pickup_starts_at, reservation.pickup_ends_at) ||
    fallbackPickupWindow ||
    "Theo khung giờ đã đặt";
  const pickupDateFormatted = formatVietnamDate(
    reservation.active_date || reservation.pickup_starts_at || fallbackActiveDate
  );

  const handleCopyCode = () => {
    if (!reservation.pickup_code) return;
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(reservation.pickup_code);
    }
    setCopiedCode(true);
    toast.success(`Đã sao chép mã nhận túi ${reservation.pickup_code}`);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const handlePrint = () => {
    if (typeof window !== "undefined") {
      window.print();
    }
  };

  return (
    <article
      className="vnvh-dinner-ticket relative mx-auto w-full max-w-[540px] overflow-hidden rounded-[20px] border border-[#D4D8D6] bg-[#FFFFFF] text-[#182420] shadow-[0_16px_38px_-16px_rgba(24,36,32,0.12)] print:max-w-none print:border-stone-400 print:bg-white print:shadow-none"
      aria-label="Dinner Ticket Vừa Ngon Vừa Hời"
    >
      {/* Top Stub: Crisp White Header + Tangerine Brand Badge & Semantic Success Pill */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8E8E8] bg-[#FFFFFF] px-5 py-4 text-[#182420] sm:px-6 print:border-stone-400">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] bg-[#E55A2B] text-white print:border print:border-[#182420] print:bg-transparent print:text-[#182420]">
            <Leaf size={15} aria-hidden="true" />
          </span>
          <div>
            <div className="text-[11px] font-bold tracking-wider text-[#C3441B] uppercase print:text-[#54625E]">
              Vừa Ngon Vừa Hời
            </div>
            <h2 className="font-display text-[17px] leading-tight font-bold tracking-[-0.01em] text-[#182420]">
              Dinner Ticket
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {isConfirmed ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E8F3EC] px-3 py-1 text-[12px] font-bold text-[#287A4D] print:border print:border-[#182420] print:bg-white print:text-[#182420]">
              <CheckCircle2 size={13} className="text-[#287A4D] print:text-[#182420]" aria-hidden="true" />
              <span>Đã giữ túi</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D4D8D6] bg-[#F7F8F7] px-3 py-1 text-[12px] font-semibold text-[#54625E] print:border-stone-500 print:text-stone-700">
              <XCircle size={13} aria-hidden="true" />
              <span>{isExpired ? "Đã hết giờ nhận" : "Đã hủy"}</span>
            </span>
          )}
        </div>
      </header>

      {/* Meal & Store Summary */}
      <div className="px-5 pt-5 pb-4 sm:px-6 sm:pt-6">
        <div className="space-y-1.5">
          {isRewardTicket && (
            <div className="inline-flex items-center gap-1.5 rounded-full border border-[#F2A93B] bg-[#FFF6E3] px-3 py-0.5 text-[11px] font-extrabold tracking-[0.06em] text-[#9A5B00] uppercase">
              <span>BỮA TẶNG RESCUE CLUB</span>
            </div>
          )}
          <p className="text-[12.5px] font-semibold text-[#C3441B]">
            Phần ăn đã giữ · Số lượng {reservation.quantity} túi
          </p>
          <h3 className="font-display text-xl leading-snug font-bold tracking-[-0.02em] text-[#182420] sm:text-2xl">
            {reservation.quantity} × {bagTitle}
          </h3>
        </div>

        <dl className="mt-4 grid grid-cols-1 gap-3.5 border-t border-[#E8E8E8] pt-4 text-[13.5px] sm:grid-cols-2">
          <div className="space-y-1">
            <dt className="flex items-center gap-1.5 text-[12px] font-semibold text-[#54625E]">
              <Store size={14} className="text-[#E55A2B]" aria-hidden="true" />
              <span>Quán đối tác</span>
            </dt>
            <dd className="font-bold text-[#182420]">{storeName}</dd>
            {storeAddress && (
              <dd className="flex items-start gap-1 text-[12.5px] leading-relaxed text-[#54625E]">
                <MapPin size={13} className="mt-0.5 shrink-0 text-[#54625E]" aria-hidden="true" />
                <span>{storeAddress}</span>
              </dd>
            )}
          </div>

          <div className="space-y-1">
            <dt className="flex items-center gap-1.5 text-[12px] font-semibold text-[#54625E]">
              <Clock3 size={14} className="text-[#E55A2B]" aria-hidden="true" />
              <span>Lịch nhận tại cửa hàng</span>
            </dt>
            <dd className="font-bold text-[#182420] tabular-nums">{pickupRange}</dd>
            {pickupDateFormatted && (
              <dd className="text-[12.5px] text-[#54625E]">Ngày {pickupDateFormatted} (giờ Việt Nam)</dd>
            )}
          </div>
        </dl>

        {/* Payment at Store Ledger — Honey Cream Highlight */}
        {rewardPricing ? (
          <div
            data-testid="reward-ticket-pricing"
            className="mt-4 space-y-2 rounded-[14px] border border-[#F2A93B] bg-[#FFF6E3] px-4 py-3.5 print:bg-transparent"
          >
            <div className="flex items-center justify-between text-[13px] text-[#54625E] tabular-nums">
              <span>Giá túi:</span>
              <span className="font-semibold text-[#182420]">{formatPrice(rewardPricing.grossVnd)}</span>
            </div>
            <div className="flex items-center justify-between text-[13px] text-[#C3441B] tabular-nums">
              <span>Ưu đãi Golden Ticket:</span>
              <span className="font-semibold">−{formatPrice(rewardPricing.discountVnd)}</span>
            </div>
            <div className="flex items-center justify-between border-t border-[#F3D8A0] pt-2 tabular-nums">
              <div>
                <span className="block text-[13.5px] font-bold text-[#182420]">Cần thanh toán:</span>
                <span className="text-[11.5px] text-[#7C4A05]">
                  VNVH tài trợ bữa tặng · Không thu tiền mặt tại quầy
                </span>
              </div>
              <span className="font-sans text-xl font-bold text-[#287A4D] sm:text-2xl">
                {formatPrice(rewardPricing.customerPayableVnd)}
              </span>
            </div>
          </div>
        ) : (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[#F3D8A0] bg-[#FFF6E3] px-4 py-3 print:bg-transparent">
            <div>
              <span className="block text-[13px] font-bold text-[#182420]">
                Thanh toán trực tiếp tại cửa hàng
              </span>
              <span className="text-[12px] text-[#7C4A05]">
                Không cần thanh toán trước trên ứng dụng
              </span>
            </div>
            <span className="font-sans text-xl font-bold text-[#C3441B] tabular-nums sm:text-2xl">
              {formatPrice(totalPrice)}
            </span>
          </div>
        )}
      </div>

      {/* Ticket Serrated Perforation Divider */}
      <div className="relative flex items-center py-1" aria-hidden="true">
        <span className="-ml-3 h-6 w-6 shrink-0 rounded-full border border-[#D4D8D6] bg-[#FFFFFF] print:hidden" />
        <div className="w-full border-t-2 border-dashed border-[#D4D8D6]" />
        <span className="-mr-3 h-6 w-6 shrink-0 rounded-full border border-[#D4D8D6] bg-[#FFFFFF] print:hidden" />
      </div>

      {/* Lower Stub: High-Contrast QR & Single-Line Pickup Code */}
      <div className="px-5 pt-4 pb-6 sm:px-6">
        {isConfirmed && (reservation.pickup_code || reservation.qr_url) ? (
          <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center sm:justify-between">
            {reservation.qr_url && (
              <div className="shrink-0 rounded-[16px] border border-[#E8E8E8] bg-white p-3.5 shadow-2xs">
                <QrMatrix value={reservation.qr_url} size={156} />
              </div>
            )}

            <div className="min-w-0 flex-1 space-y-2.5 text-center sm:text-left">
              {reservation.pickup_code && (
                <div>
                  <div className="text-[12px] font-semibold text-[#54625E]">Mã nhận túi tại quầy</div>
                  <div
                    className="mt-1 font-mono text-[clamp(15px,4.1vw,21px)] font-bold tracking-[0.06em] whitespace-nowrap text-[#182420] select-all"
                    aria-label={`Mã nhận túi: ${reservation.pickup_code}`}
                  >
                    {reservation.pickup_code}
                  </div>
                </div>
              )}

              <p className="text-[12.5px] leading-relaxed text-[#54625E]">
                Đưa mã QR hoặc đọc mã nhận túi cho nhân viên quán trong khung giờ nhận.
                {reservation.qr_expires_at && (
                  <> Hạn quét đến {formatVietnamTime(reservation.qr_expires_at)}.</>
                )}
              </p>

              <div className="flex flex-wrap items-center justify-center gap-2 pt-1 sm:justify-start print:hidden">
                {reservation.pickup_code && (
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    aria-label="Sao chép mã nhận túi"
                    className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-[10px] border border-[#FFD9C2] bg-[#FFF0E6] px-3.5 py-1.5 text-[12.5px] font-semibold text-[#C3441B] transition-colors hover:bg-[#FFE3D1]"
                  >
                    {copiedCode ? (
                      <>
                        <Check size={14} className="text-[#287A4D]" aria-hidden="true" />
                        <span>Đã sao chép</span>
                      </>
                    ) : (
                      <>
                        <Copy size={14} aria-hidden="true" />
                        <span>Sao chép mã</span>
                      </>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={handlePrint}
                  className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-[10px] border border-[#D4D8D6] bg-white px-3.5 py-1.5 text-[12.5px] font-semibold text-[#182420] transition-colors hover:bg-[#F7F8F7]"
                >
                  <Printer size={14} aria-hidden="true" />
                  <span>In / Lưu PDF</span>
                </button>

                {onClose && (
                  <button
                    type="button"
                    onClick={onClose}
                    className="inline-flex min-h-[38px] cursor-pointer items-center rounded-[10px] px-3 py-1.5 text-[12.5px] font-semibold text-[#54625E] underline-offset-4 hover:text-[#C3441B] hover:underline"
                  >
                    Thu gọn vé
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex items-start gap-3 rounded-[14px] border border-[#E8E8E8] bg-[#F7F8F7] p-4 text-[13.5px] text-[#54625E]">
            <Info size={18} className="mt-0.5 shrink-0 text-[#C3441B]" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold text-[#182420]">
                {isExpired ? "Vé này đã qua khung giờ nhận tại cửa hàng." : "Vé này đã được hủy."}
              </p>
              <p className="text-[12.5px] leading-relaxed">
                Mã nhận túi và mã QR không còn hiệu lực để đảm bảo đối soát chính xác cho quán đối tác.
              </p>
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="mt-1 inline-flex min-h-[36px] items-center text-[13px] font-semibold text-[#C3441B] underline underline-offset-4 print:hidden"
                >
                  Đóng chi tiết vé
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </article>
  );
}
