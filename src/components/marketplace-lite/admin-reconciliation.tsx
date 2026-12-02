/**
 * ============================================================================
 * CỨU BỮA TỐI — ADMIN RECONCILIATION & AUDIT MODALS (PR05.4 CANONICAL)
 * Handles:
 * 1. Independent Pickup Reconciliation (POST /api/v2/admin/reservations/{id}/pickup).
 * 2. Independent Payment Reconciliation (POST /api/v2/admin/reservations/{id}/payment).
 * 3. Authoritative Detail & Append-only History (GET /api/v2/admin/reservations/{id}).
 * 4. Store Create & Edit Modals.
 * 5. Strict conflict handling (409 RECONCILIATION_CONFLICT).
 * ============================================================================
 */

import { useState, useEffect } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  DollarSign,
  FileText,
  History,
  Key,
  Layers,
  Lock,
  QrCode,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Store,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { formatPrice } from "@/lib/marketplace/catalog";
import {
  getAdminReservationDetail,
  reconcileAdminPickup,
  reconcileAdminPayment,
  confirmAdminRewardNoShow,
  createAdminStore,
  editAdminStore,
  type AdminReservationItem,
  type AdminReservationDetailResponse,
  type AdminReconciliationHistory,
  type AdminReconcileReceipt,
  type AdminStoreCreateInput,
  type AdminStoreEditInput,
} from "@/lib/marketplace/admin-api";

// ============================================================================
// 1. RESERVATION DETAIL & AUDIT TRAIL MODAL
// ============================================================================

interface ReservationDetailModalProps {
  reservationId: string | null;
  isOpen: boolean;
  onClose: () => void;
  onTriggerReconcile: (kind: "pickup" | "payment", res: AdminReservationItem, customerPayableVnd?: number) => void;
}

export function AdminReservationDetailModal({
  reservationId,
  isOpen,
  onClose,
  onTriggerReconcile,
}: ReservationDetailModalProps) {
  const [detailData, setDetailData] = useState<AdminReservationDetailResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [noShowReason, setNoShowReason] = useState("");
  const [noShowOpen, setNoShowOpen] = useState(false);
  const [noShowSubmitting, setNoShowSubmitting] = useState(false);
  const [noShowMessage, setNoShowMessage] = useState<string | null>(null);

  const fetchDetail = async (id: string) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await getAdminReservationDetail(id, 0);
      if (res.ok) {
        setDetailData(res.data);
      } else {
        setError(res.message);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Không thể tải chi tiết đơn.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && reservationId) {
      void fetchDetail(reservationId);
    } else {
      setDetailData(null);
      setError(null);
    }
  }, [isOpen, reservationId]);

  if (!isOpen || !reservationId) return null;

  const res = detailData?.reservation;
  const rewardPricing = detailData?.rewardPricing ?? null;
  const history = detailData?.history ?? [];

  const handleRewardNoShow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!res || noShowSubmitting || !noShowReason.trim()) return;
    setNoShowSubmitting(true);
    setNoShowMessage(null);
    try {
      const outcome = await confirmAdminRewardNoShow(res.id, {
        expectedRevision: res.pickup.revision,
        reason: noShowReason.trim(),
      });
      if (outcome.ok) {
        toast.success(
          outcome.data.replayed
            ? "No-show bữa tặng đã được ghi nhận trước đó."
            : "Đã xác nhận No-show và giải phóng quyền bữa tặng."
        );
        setNoShowOpen(false);
        setNoShowReason("");
        void fetchDetail(res.id);
      } else {
        setNoShowMessage(outcome.message);
      }
    } finally {
      setNoShowSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white w-full max-w-2xl rounded-3xl p-5 sm:p-6 shadow-2xl border border-stone-200 space-y-5 my-auto max-h-[90vh] flex flex-col animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-[#E8E8E8] shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl border border-[#FFD9C2] bg-[#FFF0E6] text-[#C3441B] flex items-center justify-center">
              <FileText size={18} />
            </div>
            <div>
              <h3 className="font-display font-bold text-lg text-[#182420]">
                Chi tiết Đơn & Lịch sử Đối soát
              </h3>
              <p className="text-[11px] text-[#54625E] font-mono">ID: {reservationId}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#54625E] hover:text-[#182420] hover:bg-[#F7F8F7] cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Content Area */}
        <div className="flex-1 overflow-y-auto space-y-5 pr-1 text-xs">
          {isLoading && (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-[#54625E]">
              <RefreshCw className="w-6 h-6 animate-spin text-[#E55A2B]" />
              <span>Đang tải thông tin đơn và nhật ký kiểm toán...</span>
            </div>
          )}

          {error && (
            <div className="p-4 bg-red-50 border border-red-200 rounded-2xl text-red-800 space-y-2">
              <div className="flex items-center gap-2 font-bold">
                <AlertCircle size={16} />
                <span>Không thể tải dữ liệu đơn</span>
              </div>
              <p className="text-[11px]">{error}</p>
              <button
                type="button"
                onClick={() => fetchDetail(reservationId)}
                className="px-3 py-1 bg-red-100 hover:bg-red-200 text-red-900 rounded-lg font-semibold text-[11px]"
              >
                Thử lại
              </button>
            </div>
          )}

          {res && !isLoading && (
            <>
              {/* Pickup Code Banner */}
              <div className="p-4 rounded-2xl bg-[#182420] text-white flex items-center justify-between">
                <div>
                  <span className="text-[10px] text-stone-300 uppercase tracking-widest block font-medium">
                    Mã nhận túi (CBT Code)
                  </span>
                  <div className="font-mono text-2xl font-bold tracking-widest text-[#FF884D]">
                    {res.pickupCode}
                  </div>
                </div>
                <div className="text-right space-y-1">
                  <span
                    className={`inline-block px-2.5 py-0.5 rounded-full font-bold text-[10px] uppercase tracking-wider ${
                      res.status === "confirmed"
                        ? "bg-emerald-950 text-emerald-400 border border-emerald-800"
                        : res.status === "cancelled"
                          ? "bg-red-950 text-red-400 border border-red-800"
                          : "bg-stone-800 text-stone-400"
                    }`}
                  >
                    {res.status === "confirmed"
                      ? "Đã xác nhận đặt"
                      : res.status === "cancelled"
                        ? "Đã hủy"
                        : "Hết hạn"}
                  </span>
                  <div className="text-[11px] text-stone-300">
                    Đối soát: <strong>{res.reconciliationState}</strong>
                  </div>
                </div>
              </div>

              {/* 4 Distinct Operational Facets */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {/* 1. Original Reservation */}
                <div className="p-3.5 bg-[#F7F8F7] rounded-2xl border border-[#E8E8E8] space-y-1.5">
                  <div className="flex items-center gap-1.5 font-bold text-[#182420]">
                    <ShoppingBag size={14} className="text-[#E55A2B]" />
                    <span>Đơn giữ túi gốc</span>
                  </div>
                  <div className="space-y-0.5 text-[#182420]">
                    <div>
                      Túi: <strong>{res.bagTitle}</strong> ({res.quantity} phần)
                    </div>
                    <div>
                      Quán: <strong>{res.storeName}</strong>
                    </div>
                    <div>
                      Khung giờ: <strong>{new Date(res.pickupStartsAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })} – {new Date(res.pickupEndsAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}</strong> ({res.pickupDate})
                    </div>
                    <div>
                      Giá cam kết: <strong className="text-[#E55A2B]">{formatPrice(res.committedAmountVnd)}</strong>
                    </div>
                  </div>
                </div>

                {/* Reward Pricing & Funding Compatibility (L01.3 / L01.4) */}
                {rewardPricing && (
                  <div
                    data-testid="admin-reward-pricing-card"
                    className="sm:col-span-2 p-3.5 bg-[#FFF6E3] rounded-2xl border border-[#F2A93B] space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-[#9A5B00]">
                        Bữa tặng Golden Ticket · Nguồn tài trợ: {rewardPricing.fundingSource}
                      </span>
                      {res.status === "confirmed" && res.pickup.state === "pending" && (
                        <button
                          type="button"
                          onClick={() => {
                            setNoShowOpen((prev) => !prev);
                            setNoShowMessage(null);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-white border border-[#F2A93B] text-[11px] font-bold text-[#9A5B00] hover:bg-[#FFF0E6] cursor-pointer"
                        >
                          Xác nhận No-show Bữa tặng
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11.5px] text-[#182420] tabular-nums">
                      <div>
                        <span className="text-[#54625E] block">Giá gốc (Gross)</span>
                        <strong>{formatPrice(rewardPricing.grossVnd)}</strong>
                      </div>
                      <div>
                        <span className="text-[#54625E] block">Ưu đãi (Discount)</span>
                        <strong className="text-[#C3441B]">−{formatPrice(rewardPricing.discountVnd)}</strong>
                      </div>
                      <div>
                        <span className="text-[#54625E] block">Khách cần trả</span>
                        <strong className="text-[#287A4D]">{formatPrice(rewardPricing.customerPayableVnd)}</strong>
                      </div>
                      <div>
                        <span className="text-[#54625E] block">Mức đối tác theo thỏa thuận</span>
                        <strong>
                          {rewardPricing.partnerSettlementVnd !== null
                            ? formatPrice(rewardPricing.partnerSettlementVnd)
                            : "Chưa xác minh"}
                        </strong>
                        <span className="text-[#54625E] block">
                          {rewardPricing.settlementState === "recognized"
                            ? "Đã ghi nhận nghĩa vụ của VNVH"
                            : rewardPricing.settlementState === "released"
                              ? "Không phát sinh nghĩa vụ"
                              : "Chờ xác nhận bàn giao"}
                        </span>
                      </div>
                    </div>

                    {noShowOpen && (
                      <form onSubmit={(e) => void handleRewardNoShow(e)} className="pt-2 border-t border-[#F3D8A0] space-y-2">
                        {noShowMessage && (
                          <div role="alert" className="p-2 rounded-lg bg-red-50 border border-red-200 text-red-800 text-[11px]">
                            {noShowMessage}
                          </div>
                        )}
                        <input
                          type="text"
                          required
                          maxLength={240}
                          value={noShowReason}
                          onChange={(e) => setNoShowReason(e.target.value)}
                          placeholder="Lý do xác nhận No-show sau giờ nhận..."
                          className="w-full p-2 rounded-lg border border-[#D4D8D6] bg-white text-[11.5px]"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setNoShowOpen(false)}
                            className="px-3 py-1 rounded-lg border border-[#D4D8D6] bg-white text-[11px] font-semibold"
                          >
                            Hủy
                          </button>
                          <button
                            type="submit"
                            disabled={noShowSubmitting || !noShowReason.trim()}
                            className="px-3 py-1 rounded-lg bg-[#C3441B] text-white text-[11px] font-bold disabled:opacity-50"
                          >
                            {noShowSubmitting ? "Đang xử lý..." : "Ghi nhận No-show"}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}

                {/* 2. Store Pickup Report Proof */}
                <div className="p-3.5 bg-[#F7F8F7] rounded-2xl border border-[#E8E8E8] space-y-1.5">
                  <div className="flex items-center gap-1.5 font-bold text-[#182420]">
                    <Store size={14} className="text-[#E55A2B]" />
                    <span>Báo cáo giao túi từ quán</span>
                  </div>
                  {res.reportedAt ? (
                    <div className="space-y-1 text-[#287A4D]">
                      <div className="flex items-center gap-1 font-semibold">
                        <CheckCircle2 size={13} className="text-[#287A4D]" />
                        <span>Quán đã gửi báo cáo giao túi</span>
                      </div>
                      <div className="text-[11px] text-[#54625E]">
                        Thời điểm: {new Date(res.reportedAt).toLocaleString("vi-VN")}
                      </div>
                    </div>
                  ) : (
                    <div className="text-[#54625E] py-1">
                      <span className="italic">Chưa có báo cáo giao nhận từ cửa hàng qua camera.</span>
                    </div>
                  )}
                </div>

                {/* 3. Official Pickup Reconciliation */}
                <div className="p-3.5 bg-[#F7F8F7] rounded-2xl border border-[#E8E8E8] space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 font-bold text-[#182420]">
                      <ShieldCheck size={14} className="text-[#287A4D]" />
                      <span>Xác nhận Nhận món (Official Pickup)</span>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                        res.pickup.state === "confirmed"
                          ? "bg-[#E8F3EC] text-[#287A4D]"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {res.pickup.state === "confirmed" ? "ĐÃ XÁC NHẬN" : "CHỜ ĐỐI SOÁT"}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#54625E] space-y-0.5">
                    <div>Phiên bản (Revision): <strong>#{res.pickup.revision}</strong></div>
                    {res.pickup.recordedAt && (
                      <div>Ghi nhận: {new Date(res.pickup.recordedAt).toLocaleString("vi-VN")}</div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onTriggerReconcile("pickup", res);
                    }}
                    className="w-full py-1.5 px-2.5 rounded-xl bg-white border border-[#D4D8D6] hover:border-[#FF884D] hover:bg-[#FFF0E6] hover:text-[#C3441B] font-semibold text-[#182420] text-[11px] flex items-center justify-center gap-1 cursor-pointer transition-colors shadow-2xs"
                  >
                    <span>Điều chỉnh / Xác nhận Nhận món</span>
                    <ArrowRight size={12} />
                  </button>
                </div>

                {/* 4. Payment Reconciliation */}
                <div className="p-3.5 bg-[#F7F8F7] rounded-2xl border border-[#E8E8E8] space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 font-bold text-[#182420]">
                      <DollarSign size={14} className="text-[#E55A2B]" />
                      <span>Đối soát Tiền quầy (Payment)</span>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                        res.payment.state === "reconciled"
                          ? "bg-[#E8F3EC] text-[#287A4D]"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {res.payment.state === "reconciled" ? "ĐÃ ĐỐI SOÁT" : "CHỜ THỰC THU"}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#54625E] space-y-0.5">
                    <div>Phiên bản (Revision): <strong>#{res.payment.revision}</strong></div>
                    <div>
                      Thực thu:{" "}
                      <strong className="text-[#182420] font-bold">
                        {res.payment.collectedAmountVnd !== null
                          ? formatPrice(res.payment.collectedAmountVnd)
                          : "Chưa ghi nhận (null)"}
                      </strong>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onTriggerReconcile("payment", res, rewardPricing?.customerPayableVnd);
                    }}
                    className="w-full py-1.5 px-2.5 rounded-xl bg-white border border-[#D4D8D6] hover:border-[#FF884D] hover:bg-[#FFF0E6] hover:text-[#C3441B] font-semibold text-[#182420] text-[11px] flex items-center justify-center gap-1 cursor-pointer transition-colors shadow-2xs"
                  >
                    <span>Điều chỉnh / Đối soát Thanh toán</span>
                    <ArrowRight size={12} />
                  </button>
                </div>
              </div>

              {/* Append-only Reconciliation History */}
              <div className="space-y-2 pt-2 border-t border-stone-100">
                <div className="flex items-center gap-1.5 font-bold text-stone-800 text-xs">
                  <History size={14} className="text-stone-500" />
                  <span>Nhật ký kiểm toán đối soát</span>
                </div>

                {history.length === 0 ? (
                  <div className="p-4 bg-stone-50 rounded-xl text-stone-400 text-center">
                    Chưa có lượt điều chỉnh đối soát nào trên đơn này (Revision 0).
                  </div>
                ) : (
                  <div className="border border-stone-200 rounded-xl overflow-hidden">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-stone-50 border-b border-stone-200 text-stone-500 font-bold uppercase">
                        <tr>
                          <th className="p-2 pl-3">Loại</th>
                          <th className="p-2">Rev</th>
                          <th className="p-2">Trạng thái</th>
                          <th className="p-2">Bằng chứng</th>
                          <th className="p-2">Số tiền</th>
                          <th className="p-2">Lý do điều chỉnh</th>
                          <th className="p-2 pr-3">Thời gian</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {history.map((h, i) => (
                          <tr key={i} className="hover:bg-stone-50/60">
                            <td className="p-2 pl-3 font-semibold capitalize text-[#C3441B]">
                              {h.kind === "pickup" ? "Nhận món" : "Thanh toán"}
                            </td>
                            <td className="p-2 font-mono">#{h.revision}</td>
                            <td className="p-2">
                              <span className="font-semibold text-stone-700">
                                {h.previousState} → <strong>{h.state}</strong>
                              </span>
                            </td>
                            <td className="p-2">
                              <span className="px-1.5 py-0.5 rounded-sm bg-stone-100 font-mono text-[10px]">
                                {h.evidence}
                              </span>
                            </td>
                            <td className="p-2 font-mono">
                              {h.collectedAmountVnd !== null ? formatPrice(h.collectedAmountVnd) : "—"}
                            </td>
                            <td className="p-2 text-stone-700 max-w-[150px] truncate" title={h.reason}>
                              {h.reason}
                            </td>
                            <td className="p-2 pr-3 text-stone-400 whitespace-nowrap">
                              {new Date(h.recordedAt).toLocaleString("vi-VN", {
                                hour: "2-digit",
                                minute: "2-digit",
                                day: "2-digit",
                                month: "2-digit",
                              })}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="pt-2 border-t border-stone-100 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 font-semibold text-xs cursor-pointer"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 2. RECONCILIATION ACTION MODAL (PICKUP OR PAYMENT)
// ============================================================================

interface ReconciliationActionModalProps {
  kind: "pickup" | "payment" | null;
  customerPayableVnd?: number | undefined;
  reservation: AdminReservationItem | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (receipt: AdminReconcileReceipt) => void;
}

export function AdminReconciliationActionModal({
  kind,
  customerPayableVnd,
  reservation,
  isOpen,
  onClose,
  onSuccess,
}: ReconciliationActionModalProps) {
  const [stateInput, setStateInput] = useState<string>("confirmed");
  const [evidence, setEvidence] = useState<"report" | "manual">("report");
  const [reason, setReason] = useState<string>("");
  const [amountInput, setAmountInput] = useState<string>("");
  const [fulfilledQtyInput, setFulfilledQtyInput] = useState<number>(1);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Initialize values when opened
  useEffect(() => {
    if (reservation && kind) {
      if (kind === "pickup") {
        setStateInput(reservation.pickup.state === "confirmed" ? "confirmed" : "confirmed");
        setEvidence(reservation.reportedAt ? "report" : "manual");
        setFulfilledQtyInput(reservation.quantity);
        setReason(
          reservation.reportedAt
            ? "Đối chiếu khớp với báo cáo quầy"
            : "Xác minh trực tiếp với quản lý cửa hàng",
        );
      } else {
        setStateInput("reconciled");
        setEvidence(reservation.reportedAt ? "report" : "manual");
        setAmountInput(String(reservation.payment.collectedAmountVnd ?? customerPayableVnd ?? reservation.committedAmountVnd));
        setReason("Xác nhận đối soát tiền mặt tại quầy");
      }
      setErrorBanner(null);
    }
  }, [reservation, kind, customerPayableVnd]);

  if (!isOpen || !reservation || !kind) return null;

  const currentRevision =
    kind === "pickup" ? reservation.pickup.revision : reservation.payment.revision;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) {
      setErrorBanner("Vui lòng nhập lý do giải trình đối soát.");
      return;
    }

    setIsSubmitting(true);
    setErrorBanner(null);

    try {
      if (kind === "pickup") {
        const res = await reconcileAdminPickup(reservation.id, {
          state: stateInput as "confirmed" | "pending",
          expectedRevision: currentRevision,
          evidence,
          reason: reason.trim(),
          ...(stateInput === "confirmed" ? { fulfilledQuantity: fulfilledQtyInput } : {}),
        });

        if (res.ok) {
          toast.success(
            res.data.replayed
              ? "Yêu cầu đã được ghi nhận trước đó (Idempotent replay)."
              : "Đã cập nhật đối soát nhận món thành công!",
          );
          onSuccess(res.data);
          onClose();
        } else {
          setErrorBanner(res.message);
        }
      } else {
        const parsedAmount =
          stateInput === "pending"
            ? null
            : Math.max(0, Math.floor(Number(amountInput || 0)));

        const res = await reconcileAdminPayment(reservation.id, {
          state: stateInput as "reconciled" | "pending",
          expectedRevision: currentRevision,
          evidence,
          reason: reason.trim(),
          collectedAmountVnd: parsedAmount,
        });

        if (res.ok) {
          toast.success(
            res.data.replayed
              ? "Yêu cầu đã được ghi nhận trước đó (Idempotent replay)."
              : "Đã hoàn tất đối soát thanh toán tại quầy!",
          );
          onSuccess(res.data);
          onClose();
        } else {
          setErrorBanner(res.message);
        }
      }
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : "Lỗi hệ thống khi gửi yêu cầu.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white w-full max-w-md rounded-3xl p-6 shadow-2xl border border-stone-200 space-y-4 animate-in fade-in zoom-in-95 duration-150">
        <div className="flex items-center justify-between pb-3 border-b border-[#E8E8E8]">
          <div className="flex items-center gap-2">
            {kind === "pickup" ? (
              <ShieldCheck className="w-5 h-5 text-[#287A4D]" />
            ) : (
              <DollarSign className="w-5 h-5 text-[#E55A2B]" />
            )}
            <h3 className="font-display font-bold text-lg text-[#182420]">
              {kind === "pickup" ? "Đối soát Nhận món Chính thức" : "Đối soát Thanh toán tại Quầy"}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-[#54625E] hover:text-[#182420] p-1 rounded-lg"
          >
            <X size={18} />
          </button>
        </div>

        {/* Target summary banner */}
        <div className="p-3 bg-[#F7F8F7] rounded-2xl border border-[#E8E8E8] space-y-1 text-xs">
          <div className="flex justify-between items-center">
            <span className="font-mono font-bold text-base text-[#C3441B]">
              {reservation.pickupCode}
            </span>
            <span className="font-mono text-[11px] text-[#54625E]">
              Revision hiện tại: #{currentRevision}
            </span>
          </div>
          <div className="text-stone-600">
            {reservation.bagTitle} · {reservation.storeName}
          </div>
          <div className="text-stone-500">
            Giá cam kết: <strong>{formatPrice(reservation.committedAmountVnd)}</strong>
          </div>
        </div>

        {errorBanner && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-800 text-xs flex items-start gap-2">
            <AlertCircle size={16} className="shrink-0 mt-0.5 text-red-600" />
            <div className="space-y-1">
              <span className="font-semibold block">{errorBanner}</span>
              {errorBanner.includes("Xung đột phiên bản") && (
                <span className="text-[11px] text-red-700 block">
                  Phiên bản đã thay đổi. Vui lòng đóng cửa sổ để tải lại thông tin mới nhất.
                </span>
              )}
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
          {/* Target State */}
          <div>
            <label className="block font-semibold text-stone-700 mb-1">
              Trạng thái đối soát mục tiêu *
            </label>
            <select
              value={stateInput}
              onChange={(e) => setStateInput(e.target.value)}
              className="w-full p-2.5 rounded-xl border border-stone-300 bg-white font-medium"
            >
              {kind === "pickup" ? (
                <>
                  <option value="confirmed">Xác nhận nhận món (confirmed)</option>
                  <option value="pending">Chờ đối soát lại (pending)</option>
                </>
              ) : (
                <>
                  <option value="reconciled">Đã đối soát thực thu (reconciled)</option>
                  <option value="pending">Chưa thu / Chờ kiểm tra lại (pending)</option>
                </>
              )}
            </select>
          </div>

          {/* Fulfilled Quantity if pickup confirmed */}
          {kind === "pickup" && stateInput === "confirmed" && (
            <div>
              <label className="block font-semibold text-stone-700 mb-1">
                Số lượng giao chính thức (0–{reservation.quantity} túi) *
              </label>
              <input
                type="number"
                min={0}
                max={reservation.quantity}
                step={1}
                required
                value={fulfilledQtyInput}
                onChange={(e) =>
                  setFulfilledQtyInput(
                    Math.max(0, Math.min(reservation.quantity, Math.floor(Number(e.target.value) || 0)))
                  )
                }
                className="w-full p-2.5 rounded-xl border border-stone-300 font-mono font-bold text-sm"
              />
              <span className="text-[10px] text-stone-400 block mt-0.5">
                Đơn đặt {reservation.quantity} túi. Giao đủ mới xác nhận nguồn tích tem Rescue Club.
              </span>
            </div>
          )}

          {/* Amount if payment */}
          {kind === "payment" && stateInput === "reconciled" && (
            <div>
              <label className="block font-semibold text-stone-700 mb-1">
                Số tiền thực thu tại quầy (VND) *
              </label>
              <input
                type="number"
                min={0}
                max={2147483647}
                step={1000}
                required
                value={amountInput}
                readOnly={customerPayableVnd === 0}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="Ví dụ: 60000"
                className="w-full p-2.5 rounded-xl border border-stone-300 font-mono font-bold text-sm"
              />
              <span className="text-[10px] text-stone-400 block mt-0.5">
                Nhập số nguyên VND thực tế thu tại quán. 0đ nghĩa là đã thu 0đ (miễn phí).
              </span>
            </div>
          )}

          {/* Evidence selection */}
          <div>
            <label className="block font-semibold text-[#182420] mb-1">Bằng chứng đối soát *</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setEvidence("report")}
                className={`p-2.5 rounded-xl border font-semibold text-center transition-all cursor-pointer ${
                  evidence === "report"
                    ? "bg-[#FFF0E6] text-[#C3441B] border-[#E55A2B]"
                    : "bg-white text-[#54625E] border-[#E8E8E8] hover:border-[#FF884D]"
                }`}
              >
                Báo cáo từ quầy (report)
              </button>
              <button
                type="button"
                onClick={() => setEvidence("manual")}
                className={`p-2.5 rounded-xl border font-semibold text-center transition-all cursor-pointer ${
                  evidence === "manual"
                    ? "bg-[#FFF0E6] text-[#C3441B] border-[#E55A2B]"
                    : "bg-white text-[#54625E] border-[#E8E8E8] hover:border-[#FF884D]"
                }`}
              >
                Xử lý ngoại lệ (manual)
              </button>
            </div>
          </div>

          {/* Reason Input */}
          <div>
            <label className="block font-semibold text-[#182420] mb-1">
              Lý do giải trình (Bắt buộc) *
            </label>
            <textarea
              required
              rows={2}
              maxLength={240}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Nhập lý do kiểm toán (tối đa 240 ký tự)..."
              className="w-full p-2.5 rounded-xl border border-[#D4D8D6] bg-white text-[#182420] focus:border-[#E55A2B] focus:outline-hidden resize-none"
            />
          </div>

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E8E8E8]">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 rounded-xl border border-[#D4D8D6] bg-white text-[#182420] font-semibold hover:bg-[#F7F8F7] cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2 rounded-xl bg-[#C3441B] hover:bg-[#A63612] text-white font-bold flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Đang xử lý...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 size={14} />
                  <span>Xác nhận điều chỉnh</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ============================================================================
// 3. STORE CREATION MODAL
// ============================================================================

interface StoreCreateModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export function AdminStoreCreateModal({ isOpen, onClose, onSuccess }: StoreCreateModalProps) {
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [category, setCategory] = useState<"bakery" | "rice" | "fresh">("rice");
  const [address, setAddress] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slug.trim() || !name.trim() || !address.trim()) {
      setErrorBanner("Vui lòng nhập đầy đủ các trường thông tin.");
      return;
    }

    setIsSubmitting(true);
    setErrorBanner(null);

    try {
      const res = await createAdminStore({
        slug: slug.trim().toLowerCase(),
        name: name.trim(),
        category,
        address: address.trim(),
      });

      if (res.ok) {
        const createdName = name.trim();
        setName("");
        setSlug("");
        setCategory("rice");
        setAddress("");
        setErrorBanner(null);
        toast.success(
          `Đã tạo đối tác "${createdName}" (DRAFT). Chưa hiển thị công khai cho tới khi chuyển sang ACTIVE.`,
        );
        onSuccess();
        onClose();
      } else {
        setErrorBanner(res.message);
      }
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : "Lỗi khi tạo cửa hàng.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white w-full max-w-md rounded-3xl p-6 shadow-2xl border border-stone-200 space-y-4 animate-in fade-in zoom-in-95 duration-150">
        <div className="flex items-center justify-between pb-3 border-b border-[#E8E8E8]">
          <div className="flex items-center gap-2">
            <Store className="w-5 h-5 text-[#E55A2B]" />
            <h3 className="font-display font-bold text-lg text-[#182420]">
              Thêm Cửa Hàng Đối Tác Mới
            </h3>
          </div>
          <button type="button" onClick={onClose} className="text-[#54625E] hover:text-[#182420] p-1">
            <X size={18} />
          </button>
        </div>

        <div className="p-3 bg-[#FFF6E3] border border-[#F3D8A0] rounded-xl text-[#182420] text-[11px] leading-relaxed">
          Cửa hàng mới tạo sẽ mặc định ở trạng thái <strong>Nháp (DRAFT)</strong>: chỉ hiển thị
          trong khu vực Admin và chưa mở đặt công khai cho tới khi chuyển sang{" "}
          <strong>ACTIVE</strong> tại tab Cửa hàng đối tác.
        </div>

        {errorBanner && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-800 text-xs">
            {errorBanner}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
          <div>
            <label className="block font-semibold text-stone-700 mb-1">Tên quán ăn / tiệm *</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                // Auto generate slug preview if empty
                if (!slug) {
                  setSlug(e.target.value.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, ""));
                }
              }}
              placeholder="Ví dụ: Bếp Cơm Sài Gòn"
              className="w-full p-2.5 rounded-xl border border-stone-300"
            />
          </div>

          <div>
            <label className="block font-semibold text-stone-700 mb-1">Đường dẫn định danh (slug) *</label>
            <input
              type="text"
              required
              pattern="^[a-z0-9]+(?:-[a-z0-9]+)*$"
              value={slug}
              onChange={(e) => setSlug(e.target.value.toLowerCase())}
              placeholder="vi-du: bep-com-sai-gon"
              className="w-full p-2.5 rounded-xl border border-stone-300 font-mono"
            />
            <span className="text-[10px] text-stone-400 block mt-0.5">
              Chỉ dùng chữ thường a-z, 0-9 và dấu gạch ngang.
            </span>
          </div>

          <div>
            <label className="block font-semibold text-stone-700 mb-1">Loại hình kinh doanh *</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as "bakery" | "rice" | "fresh")}
              className="w-full p-2.5 rounded-xl border border-stone-300 bg-white"
            >
              <option value="rice">Cơm nhà / Bữa tối</option>
              <option value="bakery">Tiệm bánh / Cafe</option>
              <option value="fresh">Nông sản / Thực phẩm tươi</option>
            </select>
          </div>

          <div>
            <label className="block font-semibold text-stone-700 mb-1">Địa chỉ cửa hàng *</label>
            <input
              type="text"
              required
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Ví dụ: 124 Nguyễn Trãi, Quận 1, TP. HCM"
              className="w-full p-2.5 rounded-xl border border-stone-300"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E8E8E8]">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 rounded-xl border border-[#D4D8D6] bg-white text-[#182420] font-semibold hover:bg-[#F7F8F7] cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2 rounded-xl bg-[#C3441B] hover:bg-[#A63612] text-white font-bold flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Đang tạo...</span>
                </>
              ) : (
                <span>Tạo cửa hàng</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
