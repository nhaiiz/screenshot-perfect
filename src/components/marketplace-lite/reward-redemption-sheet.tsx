import { useCallback, useEffect, useId, useRef, useState } from "react";
import { AlertCircle, Clock3, Gift, RefreshCw, Store, X } from "lucide-react";
import { formatPrice, type Category } from "@/lib/marketplace/catalog";
import { formatVietnamDate, formatVietnamTime } from "@/lib/marketplace/checkout";
import { resolveBagImageUrl, markImageUrlFailed } from "@/lib/marketplace/bag-image-resolver";
import {
  getEligibleRewardBags,
  redeemRewardBag,
  type EligibleRewardBag,
} from "@/lib/marketplace/loyalty-api";
import { type ConfirmedReservationData } from "@/lib/marketplace/reservation-api";

export interface RewardRedemptionSheetProps {
  open: boolean;
  rewardId: string | null;
  maxListedPriceVnd?: number;
  catalogLookup?: ReadonlyMap<string, { image_url?: string | null; category?: Category; pickup_window?: string }>;
  onClose: () => void;
  onRedeemed: (reservation: ConfirmedReservationData) => void;
  onSessionExpired?: () => void;
  onRefreshLoyalty?: () => void;
}

function inferCategoryFromTitle(title: string): Category {
  const lower = title.toLowerCase();
  if (lower.includes("bánh") || lower.includes("croissant")) return "bakery";
  if (lower.includes("chay")) return "vegetarian";
  if (lower.includes("cà phê") || lower.includes("trà")) return "cafe";
  return "dinner";
}

export function RewardRedemptionSheet({
  open,
  rewardId,
  maxListedPriceVnd = 39_000,
  catalogLookup,
  onClose,
  onRedeemed,
  onSessionExpired,
  onRefreshLoyalty,
}: RewardRedemptionSheetProps) {
  const headingId = useId();
  const sheetRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const idempotencyRef = useRef<{ rewardId: string; bagId: string; key: string } | null>(null);

  const [items, setItems] = useState<EligibleRewardBag[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [submittingBagId, setSubmittingBagId] = useState<string | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const fetchBags = useCallback(
    async (cursor: string | null, append: boolean, signal?: AbortSignal) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setLoadError("");
        setSubmitError("");
      }

      const result = await getEligibleRewardBags(cursor, signal);
      if (signal?.aborted) return;

      setLoading(false);
      setLoadingMore(false);

      if (!result.ok) {
        if (result.code === "UNAUTHENTICATED") {
          onClose();
          onSessionExpired?.();
          return;
        }
        setLoadError(result.message);
        return;
      }

      const validItems = result.page.items.filter(
        (item) => item.listedPriceVnd > 0 && item.listedPriceVnd <= maxListedPriceVnd
      );
      setItems((prev) => (append ? [...prev, ...validItems] : validItems));
      setNextCursor(result.page.nextCursor);
    },
    [maxListedPriceVnd, onClose, onSessionExpired]
  );

  useEffect(() => {
    if (!open) return;

    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const controller = new AbortController();
    void fetchBags(null, false, controller.signal);

    const timer = window.setTimeout(() => {
      closeButtonRef.current?.focus();
    }, 30);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submittingBagId) {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
      document.removeEventListener("keydown", onKeyDown);
      if (previousFocusRef.current && typeof previousFocusRef.current.focus === "function") {
        previousFocusRef.current.focus();
      }
    };
  }, [fetchBags, onClose, open, submittingBagId]);

  if (!open) return null;

  const handleSelectBag = async (bag: EligibleRewardBag) => {
    if (!rewardId || submittingBagId) return;

    setSubmitError("");
    if (
      !idempotencyRef.current ||
      idempotencyRef.current.rewardId !== rewardId ||
      idempotencyRef.current.bagId !== bag.bagId
    ) {
      idempotencyRef.current = {
        rewardId,
        bagId: bag.bagId,
        key: crypto.randomUUID(),
      };
    }

    setSubmittingBagId(bag.bagId);
    try {
      const result = await redeemRewardBag({
        rewardId,
        bagId: bag.bagId,
        idempotencyKey: idempotencyRef.current.key,
      });

      if (result.ok) {
        idempotencyRef.current = null;
        onRedeemed(result.reservation);
        return;
      }

      if (result.code === "UNAUTHENTICATED") {
        onClose();
        onSessionExpired?.();
        return;
      }

      setSubmitError(result.message);
      if (
        result.code === "REWARD_UNAVAILABLE" ||
        result.code === "REDEMPTION_DISABLED" ||
        result.code === "STOCK_UNAVAILABLE" ||
        result.code === "BAG_UNAVAILABLE"
      ) {
        onRefreshLoyalty?.();
      }
    } finally {
      setSubmittingBagId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 backdrop-blur-xs sm:items-center sm:p-4"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submittingBagId) {
          onClose();
        }
      }}
    >
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        data-testid="reward-redemption-sheet"
        className="flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[24px] border border-[#E8E8E8] bg-white shadow-2xl sm:rounded-[24px]"
      >
        {/* Sheet Drag Handle (mobile) */}
        <div className="flex justify-center pt-2.5 sm:hidden" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-[#D4D8D6]" />
        </div>

        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#E8E8E8] px-5 py-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.06em] text-[#C3441B] uppercase">
              <Gift size={13} aria-hidden="true" />
              <span>Golden Ticket · Rescue Club</span>
            </div>
            <h2
              id={headingId}
              className="font-display text-[20px] font-extrabold tracking-[-0.02em] text-[#182420]"
            >
              Chọn bữa tặng của bạn
            </h2>
            <p className="text-[13px] text-[#54625E]">
              Một túi ngon trị giá tối đa {formatPrice(maxListedPriceVnd)}.
            </p>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            disabled={Boolean(submittingBagId)}
            aria-label="Đóng chọn bữa tặng"
            className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[#E8E8E8] bg-white text-[#54625E] transition-colors hover:bg-[#F7F8F7] hover:text-[#182420] disabled:opacity-50"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
          {submitError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-[14px] border border-red-200 bg-red-50 p-3.5 text-[13px] text-red-900"
            >
              <AlertCircle size={16} className="mt-0.5 shrink-0 text-red-600" aria-hidden="true" />
              <span>{submitError}</span>
            </div>
          )}

          {loading ? (
            <div className="space-y-3" aria-live="polite" aria-busy="true">
              <p className="text-[13px] text-[#54625E]">Đang tìm các túi hợp lệ hôm nay…</p>
              <div className="h-24 animate-pulse rounded-[16px] border border-[#E8E8E8] bg-[#F7F8F7]" />
              <div className="h-24 animate-pulse rounded-[16px] border border-[#E8E8E8] bg-[#F7F8F7]" />
            </div>
          ) : loadError ? (
            <div
              role="alert"
              className="space-y-3 rounded-[16px] border border-[#E8E8E8] bg-[#F7F8F7] p-5 text-center"
            >
              <p className="text-[14px] font-semibold text-[#182420]">{loadError}</p>
              <button
                type="button"
                onClick={() => void fetchBags(null, false)}
                className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[12px] border border-[#D4D8D6] bg-white px-4 py-2 text-[13px] font-semibold text-[#182420] hover:bg-[#FFF0E6]"
              >
                <RefreshCw size={14} aria-hidden="true" />
                <span>Thử lại</span>
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="space-y-2 rounded-[16px] border border-[#E8E8E8] bg-[#F7F8F7] p-6 text-center">
              <p className="font-display text-[16px] font-bold text-[#182420]">
                Hiện chưa có túi phù hợp để đổi bữa tặng.
              </p>
              <p className="text-[13px] leading-relaxed text-[#54625E]">
                Golden Ticket áp dụng cho túi có giá từ {formatPrice(maxListedPriceVnd)} trở xuống và
                còn suất nhận hôm nay. Quyền bữa tặng của bạn vẫn được giữ nguyên.
              </p>
            </div>
          ) : (
            <ul className="space-y-3" aria-label="Danh sách túi hợp lệ để đổi bữa tặng">
              {items.map((bag) => {
                const catalogMeta = catalogLookup?.get(bag.bagId);
                const category = catalogMeta?.category ?? inferCategoryFromTitle(bag.title);
                const imageSrc = failedImages[bag.bagId]
                  ? resolveBagImageUrl(null, category, bag.bagId)
                  : resolveBagImageUrl(catalogMeta?.image_url, category, bag.bagId);
                const closesAtClock = formatVietnamTime(bag.reservationClosesAt);
                const pickupDateLabel = formatVietnamDate(bag.pickupDay);
                const isSubmittingThis = submittingBagId === bag.bagId;

                return (
                  <li
                    key={bag.bagId}
                    className="rounded-[18px] border border-[#E8E8E8] bg-white p-3.5 transition-colors hover:border-[#FF884D]"
                  >
                    <div className="flex gap-3">
                      <img
                        src={imageSrc}
                        alt={bag.title}
                        onError={() => {
                          markImageUrlFailed(catalogMeta?.image_url);
                          setFailedImages((prev) => ({ ...prev, [bag.bagId]: true }));
                        }}
                        className="h-20 w-20 shrink-0 rounded-[12px] object-cover bg-[#F7F8F7]"
                      />

                      <div className="min-w-0 flex-1 space-y-1">
                        <h3 className="font-display text-[15.5px] font-bold leading-snug text-[#182420] line-clamp-2">
                          {bag.title}
                        </h3>
                        <p className="flex items-center gap-1 text-[12.5px] font-semibold text-[#54625E] truncate">
                          <Store size={12} className="shrink-0 text-[#E55A2B]" aria-hidden="true" />
                          <span className="truncate">{bag.storeName}</span>
                        </p>
                        <p className="flex items-center gap-1 text-[12px] text-[#54625E] tabular-nums">
                          <Clock3 size={12} className="shrink-0" aria-hidden="true" />
                          <span>
                            {catalogMeta?.pickup_window
                              ? `${catalogMeta.pickup_window} · `
                              : closesAtClock
                                ? `Đặt đến ${closesAtClock} · `
                                : ""}
                            {pickupDateLabel} · Còn {bag.stock} túi
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#F0F1F0] pt-2.5">
                      <div className="space-y-0.5 text-[12px] tabular-nums">
                        <div className="text-[#54625E]">
                          Giá gốc: <span className="line-through">{formatPrice(bag.listedPriceVnd)}</span>
                          {" · "}
                          <span className="font-semibold text-[#C3441B]">
                            Golden Ticket −{formatPrice(bag.listedPriceVnd)}
                          </span>
                        </div>
                        <div className="font-bold text-[#287A4D]">
                          Cần thanh toán: 0đ
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={Boolean(submittingBagId)}
                        onClick={() => void handleSelectBag(bag)}
                        data-testid={`redeem-bag-${bag.bagId}`}
                        className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-[12px] bg-[#C3441B] px-4 py-2 text-[13px] font-bold text-white transition-colors hover:bg-[#A63612] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {isSubmittingThis ? (
                          <>
                            <RefreshCw size={14} className="animate-spin" aria-hidden="true" />
                            <span>Đang đổi…</span>
                          </>
                        ) : (
                          <span>Đổi bữa này · 0đ</span>
                        )}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {nextCursor && !loading && !loadError && (
            <div className="pt-1 text-center">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void fetchBags(nextCursor, true)}
                className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[12px] border border-[#D4D8D6] bg-white px-4 py-2 text-[13px] font-semibold text-[#182420] hover:bg-[#F7F8F7] disabled:opacity-50"
              >
                {loadingMore ? "Đang tải thêm…" : "Xem thêm túi hợp lệ"}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
