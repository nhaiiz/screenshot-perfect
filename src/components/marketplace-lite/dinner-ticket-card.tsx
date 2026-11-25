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
      className="vnvh-dinner-ticket relative mx-auto w-full max-w-[540px] overflow-hidden rounded-2xl border border-[#DED2BE] bg-[#FFFCF6] text-[#173F35] shadow-[0_14px_38px_-14px_rgba(23,63,53,0.14)] print:max-w-none print:border-stone-400 print:bg-white print:shadow-none"
      aria-label="Dinner Ticket Vừa Ngon Vừa Hời"
    >
      {/* Top Stub: Brand & Authoritative Status */}
      <header className="flex flex-wrap items-center justify-between gap-3 bg-[#173F35] px-6 py-4 text-[#F7F1E5] print:border-b print:border-stone-400 print:bg-white print:text-[#173F35]">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#D9C39E]/20 text-[#D9C39E] print:border print:border-[#173F35] print:bg-transparent print:text-[#173F35]">
            <Leaf size={15} aria-hidden="true" />
          </span>
          <div>
            <div className="text-[12px] tracking-wider text-[#D9C39E] uppercase print:text-[#4E645B]">
              Vừa Ngon Vừa Hời
            </div>
            <h2 className="font-serif text-[18px] leading-tight font-semibold tracking-wide text-[#F7F1E5] print:text-[#173F35]">
              Dinner Ticket
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {isConfirmed ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D9C39E]/40 bg-[#D9C39E]/15 px-3 py-1 text-[12px] font-semibold text-[#F7F1E5] print:border-[#173F35] print:text-[#173F35]">
              <CheckCircle2 size={13} className="text-[#D9C39E] print:text-[#173F35]" aria-hidden="true" />
              <span>Đã giữ túi</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3 py-1 text-[12px] font-semibold text-white print:border-stone-500 print:text-stone-700">
              <XCircle size={13} aria-hidden="true" />
              <span>{isExpired ? "Đã hết giờ nhận" : "Đã hủy"}</span>
            </span>
          )}
        </div>
      </header>

      {/* Meal & Store Summary */}
      <div className="px-6 pt-6 pb-5">
        <div className="space-y-1.5">
          <p className="text-[13px] font-medium text-[#4E645B]">
            Phần ăn đã giữ · Số lượng {reservation.quantity} túi
          </p>
          <h3 className="font-serif text-2xl leading-snug font-normal text-[#173F35] sm:text-[26px]">
            {reservation.quantity} × {bagTitle}
          </h3>
        </div>

        <dl className="mt-5 grid grid-cols-1 gap-4 border-t border-[#DED2BE]/80 pt-4 text-[14px] sm:grid-cols-2">
          <div className="space-y-1">
            <dt className="flex items-center gap-1.5 text-[13px] text-[#4E645B]">
              <Store size={14} aria-hidden="true" />
              <span>Quán đối tác</span>
            </dt>
            <dd className="font-semibold text-[#173F35]">{storeName}</dd>
            {storeAddress && (
              <dd className="flex items-start gap-1 text-[13px] leading-relaxed text-[#4E645B]">
                <MapPin size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>{storeAddress}</span>
              </dd>
            )}
          </div>

          <div className="space-y-1">
            <dt className="flex items-center gap-1.5 text-[13px] text-[#4E645B]">
              <Clock3 size={14} aria-hidden="true" />
              <span>Lịch nhận tại cửa hàng</span>
            </dt>
            <dd className="font-semibold text-[#173F35]">{pickupRange}</dd>
            {pickupDateFormatted && (
              <dd className="text-[13px] text-[#4E645B]">Ngày {pickupDateFormatted} (giờ Việt Nam)</dd>
            )}
          </div>
        </dl>

        {/* Payment at Store Ledger */}
        <div className="mt-4 flex flex-wrap items-baseline justify-between gap-2 rounded-xl border border-[#DED2BE] bg-[#F7F1E5]/70 px-4 py-3.5 print:bg-transparent">
          <div>
            <span className="block text-[13px] font-semibold text-[#173F35]">
              Thanh toán trực tiếp tại cửa hàng
            </span>
            <span className="text-[13px] text-[#4E645B]">
              Bạn không cần thanh toán trước trên ứng dụng
            </span>
          </div>
          <span className="font-serif text-2xl font-bold text-[#173F35] tabular-nums">
            {formatPrice(totalPrice)}
          </span>
        </div>
      </div>

      {/* Ticket Serrated Perforation Divider */}
      <div className="relative flex items-center py-1" aria-hidden="true">
        <span className="-ml-3 h-6 w-6 shrink-0 rounded-full border border-[#DED2BE] bg-[#F7F1E5] print:hidden" />
        <div className="w-full border-t-2 border-dashed border-[#DED2BE]" />
        <span className="-mr-3 h-6 w-6 shrink-0 rounded-full border border-[#DED2BE] bg-[#F7F1E5] print:hidden" />
      </div>

      {/* Lower Stub: Authorized Pickup Code & High-Contrast QR */}
      <div className="px-6 pt-5 pb-6">
        {isConfirmed && (reservation.pickup_code || reservation.qr_url) ? (
          <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center sm:justify-between">
            {reservation.qr_url && (
              <div className="shrink-0 rounded-xl border border-[#173F35]/20 bg-white p-4 shadow-2xs">
                <QrMatrix value={reservation.qr_url} size={168} />
              </div>
            )}

            <div className="flex-1 space-y-3 text-center sm:text-left">
              {reservation.pickup_code && (
                <div>
                  <div className="text-[13px] font-medium text-[#4E645B]">Mã nhận túi tại quầy</div>
                  <div
                    className="mt-1 font-mono text-2xl font-bold tracking-wider text-[#173F35] select-all sm:text-[28px]"
                    aria-label={`Mã nhận túi: ${reservation.pickup_code}`}
                  >
                    {reservation.pickup_code}
                  </div>
                </div>
              )}

              <p className="text-[13px] leading-relaxed text-[#4E645B]">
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
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#173F35]/25 bg-white px-3.5 py-1.5 text-[13px] font-medium text-[#173F35] transition-colors hover:bg-[#173F35]/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#173F35]"
                  >
                    {copiedCode ? (
                      <>
                        <Check size={14} className="text-emerald-700" aria-hidden="true" />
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
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#173F35]/25 bg-white px-3.5 py-1.5 text-[13px] font-medium text-[#173F35] transition-colors hover:bg-[#173F35]/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#173F35]"
                >
                  <Printer size={14} aria-hidden="true" />
                  <span>In / Lưu PDF</span>
                </button>

                {onClose && (
                  <button
                    type="button"
                    onClick={onClose}
                    className="inline-flex min-h-[40px] items-center rounded-lg px-3 py-1.5 text-[13px] font-medium text-[#4E645B] underline-offset-4 hover:text-[#173F35] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#173F35]"
                  >
                    Thu gọn vé
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex items-start gap-3 rounded-xl border border-stone-200 bg-stone-100/80 p-4 text-[14px] text-[#4E645B]">
            <Info size={18} className="mt-0.5 shrink-0 text-[#4E645B]" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold text-[#173F35]">
                {isExpired ? "Vé này đã qua khung giờ nhận tại cửa hàng." : "Vé này đã được hủy."}
              </p>
              <p className="text-[13px] leading-relaxed">
                Mã nhận túi và mã QR không còn hiệu lực để đảm bảo đối soát chính xác cho quán đối tác.
              </p>
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="mt-1 inline-flex min-h-[36px] items-center text-[13px] font-semibold text-[#173F35] underline underline-offset-4 print:hidden"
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
