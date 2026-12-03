import { useEffect, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Edit3,
  History,
  Key,
  Minus,
  PauseCircle,
  PlayCircle,
  Plus,
  Power,
  RefreshCw,
  ShieldOff,
  Store as StoreIcon,
  XCircle,
} from "lucide-react";
import {
  adjustAdminBagStock,
  createAdminBag,
  editAdminStore,
  listAllAdminBags,
  listAllAdminStores,
  publishAdminBag,
  setAdminBagIntake,
  setAdminStorePublication,
  type AdminPrivateBag,
  type AdminPrivateStore,
  type PartnerPublicationState,
} from "@/lib/marketplace/admin-api";
import { BagImagePicker, BagImageRowManager } from "./bag-image-manager";
import { revokeImagePreviewUrl, type PreparedImageResult } from "@/lib/marketplace/bag-image-prep";
import { checkMediaEnabled, uploadAdminBagImage } from "@/lib/marketplace/bag-image-api";
import { formatPrice } from "@/lib/marketplace/catalog";
import { formatVietnamDate, vietnamDateTime } from "@/lib/marketplace/checkout";
import { resolveEffectiveAvailability } from "@/lib/marketplace/pickup-window";
import { useLiveClock } from "@/lib/marketplace/use-live-clock";
import { clearPublicCatalogCache } from "@/lib/marketplace/public-catalog-cache";

const storeCategory = z.enum(["rice", "bakery", "fresh"]);
type Store = AdminPrivateStore;
type Bag = AdminPrivateBag;
type StockIntent = { delta: number; reason: string; idempotencyKey: string };

interface StockDraftState {
  bagId: string;
  delta: number;
  reason: string;
  error: string | null;
}

interface PublicationDraftState {
  store: Store;
  targetState: "ACTIVE" | "INACTIVE";
  reason: string;
  error: string | null;
}

interface PublishScheduleDraftState {
  bagId: string;
  start: string;
  end: string;
  fieldErrors: {
    start?: string | undefined;
    end?: string | undefined;
    form?: string | undefined;
  };
}

interface SessionPublicationAuditEntry {
  storeId: string;
  storeName: string;
  previousState: PartnerPublicationState;
  state: PartnerPublicationState;
  reason: string;
  recordedAtIso: string;
}

const VIETNAM_OFFSET_MS = 7 * 60 * 60_000;
const MIN_PUBLISH_LEAD_MS = 45 * 60_000;
const DEFAULT_PUBLISH_BUFFER_MS = 50 * 60_000;

function formatVietnamDateTimeLocal(epochMs: number): string {
  return new Date(epochMs + VIETNAM_OFFSET_MS).toISOString().slice(0, 16);
}

function getVietnamDateKey(epochMs: number): string {
  return new Date(epochMs + VIETNAM_OFFSET_MS).toISOString().slice(0, 10);
}

export function buildDefaultBagSchedule(activeDate: string, nowMs = Date.now()): { start: string; end: string } {
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(activeDate)
    ? activeDate
    : getVietnamDateKey(nowMs);
  const eveningStartMs = Date.parse(`${safeDate}T18:00:00+07:00`);
  const minSafeMs = nowMs + DEFAULT_PUBLISH_BUFFER_MS;
  const roundedMinSafeMs = Math.ceil(minSafeMs / (5 * 60_000)) * (5 * 60_000);
  const chosenStartMs =
    Number.isFinite(eveningStartMs) && eveningStartMs >= minSafeMs
      ? eveningStartMs
      : Number.isFinite(eveningStartMs) && getVietnamDateKey(roundedMinSafeMs) === safeDate
        ? roundedMinSafeMs
        : eveningStartMs;

  if (!Number.isFinite(chosenStartMs)) {
    return { start: `${safeDate}T18:00`, end: `${safeDate}T19:30` };
  }
  const endCandidateMs = chosenStartMs + 90 * 60_000;
  const dayEndMs = Date.parse(`${safeDate}T23:55:00+07:00`);
  const chosenEndMs =
    getVietnamDateKey(endCandidateMs) === safeDate
      ? endCandidateMs
      : Math.max(chosenStartMs + 15 * 60_000, dayEndMs);

  return {
    start: formatVietnamDateTimeLocal(chosenStartMs),
    end: formatVietnamDateTimeLocal(chosenEndMs),
  };
}

export function validateBagScheduleDraft(
  startInput: string,
  endInput: string,
  bagActiveDate: string,
  nowMs = Date.now(),
): {
  ok: boolean;
  startIso?: string;
  endIso?: string;
  fieldErrors: { start?: string; end?: string };
} {
  const fieldErrors: { start?: string; end?: string } = {};
  const startMs = startInput ? Date.parse(`${startInput}:00+07:00`) : Number.NaN;
  const endMs = endInput ? Date.parse(`${endInput}:00+07:00`) : Number.NaN;

  if (!Number.isFinite(startMs)) {
    fieldErrors.start = "Vui lòng chọn thời điểm bắt đầu nhận hợp lệ (Giờ Việt Nam · GMT+7).";
  } else {
    const todayVn = getVietnamDateKey(nowMs);
    if (/^\d{4}-\d{2}-\d{2}$/.test(bagActiveDate) && bagActiveDate < todayVn) {
      fieldErrors.start = `Ngày nhận của túi (${formatVietnamDate(bagActiveDate)}) đã ở trong quá khứ theo giờ Việt Nam. Vui lòng tạo túi mới với ngày nhận hợp lệ.`;
    } else if (startMs <= nowMs + MIN_PUBLISH_LEAD_MS) {
      const earliestMs = nowMs + 46 * 60_000;
      const earliestVnDate = getVietnamDateKey(earliestMs);
      if (/^\d{4}-\d{2}-\d{2}$/.test(bagActiveDate) && earliestVnDate !== bagActiveDate && bagActiveDate === todayVn) {
        fieldErrors.start = `Không còn đủ tối thiểu 45 phút trước khi hết ngày ${formatVietnamDate(bagActiveDate)} (Giờ Việt Nam · GMT+7) để công bố lịch cho hôm nay.`;
      } else {
        const earliestStr = vietnamDateTime.format(new Date(earliestMs));
        fieldErrors.start = `Giờ bắt đầu nhận phải sau thời điểm công bố hiện tại ít nhất 45 phút (sớm nhất từ ${earliestStr} giờ Việt Nam).`;
      }
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(bagActiveDate)) {
      const startVnDate = getVietnamDateKey(startMs);
      if (startVnDate !== bagActiveDate) {
        fieldErrors.start = `Ngày bắt đầu nhận (${formatVietnamDate(startVnDate)}) phải khớp với ngày nhận của túi (${formatVietnamDate(bagActiveDate)}).`;
      }
    }
  }

  if (!Number.isFinite(endMs)) {
    fieldErrors.end = "Vui lòng chọn thời điểm kết thúc nhận hợp lệ (Giờ Việt Nam · GMT+7).";
  } else if (Number.isFinite(startMs) && endMs <= startMs) {
    fieldErrors.end = "Giờ kết thúc nhận phải sau giờ bắt đầu nhận (Giờ Việt Nam · GMT+7).";
  }

  if (fieldErrors.start || fieldErrors.end) {
    return { ok: false, fieldErrors };
  }
  return {
    ok: true,
    startIso: new Date(startMs).toISOString(),
    endIso: new Date(endMs).toISOString(),
    fieldErrors: {},
  };
}

export type AdminBagLifecycle = "active" | "upcoming" | "recoverable" | "draft" | "completed";
export type AdminBagOperationalSubstate =
  | "active"
  | "upcoming"
  | "recoverable"
  | "draft"
  | "intake_closed"
  | "fulfillment_completed";
export type AdminBagLifecycleFilter =
  | "operational"
  | "actionable"
  | "active"
  | "upcoming"
  | "recoverable"
  | "draft"
  | "completed"
  | "all";
export type AdminBagSortOrder = "newest_date" | "oldest_date" | "stock_asc" | "price_asc";
export const ADMIN_BAG_PAGE_SIZE = 20;

export function classifyAdminBagOperationalSubstate(
  bag: Pick<
    Bag,
    | "availability"
    | "publicationState"
    | "stock"
    | "reservationOpensAt"
    | "reservationClosesAt"
    | "pickupStartsAt"
    | "pickupEndsAt"
  >,
  nowMs: number = Date.now(),
): AdminBagOperationalSubstate {
  const lifecycle = classifyAdminBagLifecycle(bag, nowMs);
  if (lifecycle !== "completed") return lifecycle;
  const endsMs = parseTimestampMs(bag.pickupEndsAt);
  if (endsMs !== undefined && nowMs < endsMs) {
    return "intake_closed";
  }
  return "fulfillment_completed";
}

function parseTimestampMs(iso: string | null | undefined): number | undefined {
  if (!iso) return undefined;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function resolveAdminBagEffectiveAvailability(
  bag: Pick<
    Bag,
    "availability" | "stock" | "reservationOpensAt" | "reservationClosesAt" | "pickupStartsAt" | "pickupEndsAt"
  >,
  nowMs: number = Date.now(),
) {
  return resolveEffectiveAvailability({
    availability: bag.availability ?? "not_scheduled",
    stock: bag.stock,
    nowMs,
    reservationOpensTimestamp: parseTimestampMs(bag.reservationOpensAt),
    reservationClosesTimestamp: parseTimestampMs(bag.reservationClosesAt),
    openingTimestamp: parseTimestampMs(bag.pickupStartsAt),
    closingTimestamp: parseTimestampMs(bag.pickupEndsAt),
  });
}

export function classifyAdminBagLifecycle(
  bag: Pick<
    Bag,
    | "availability"
    | "publicationState"
    | "stock"
    | "reservationOpensAt"
    | "reservationClosesAt"
    | "pickupStartsAt"
    | "pickupEndsAt"
  >,
  nowMs: number = Date.now(),
): AdminBagLifecycle {
  if (bag.publicationState !== "ACTIVE") return "draft";
  const effective = resolveAdminBagEffectiveAvailability(bag, nowMs);
  if (effective === "not_scheduled") return "draft";
  const reachedCutoff =
    resolveEffectiveAvailability({
      availability: "open",
      stock: 1,
      nowMs,
      reservationOpensTimestamp: parseTimestampMs(bag.reservationOpensAt),
      reservationClosesTimestamp: parseTimestampMs(bag.reservationClosesAt),
      openingTimestamp: parseTimestampMs(bag.pickupStartsAt),
      closingTimestamp: parseTimestampMs(bag.pickupEndsAt),
    }) === "closed";
  if (effective === "closed" || reachedCutoff) return "completed";
  if (effective === "paused" || effective === "sold_out" || bag.stock <= 0) return "recoverable";
  if (effective === "opens_later") return "upcoming";
  return "active";
}

export function matchesAdminBagLifecycleFilter(
  bag: Pick<
    Bag,
    | "availability"
    | "publicationState"
    | "stock"
    | "reservationOpensAt"
    | "reservationClosesAt"
    | "pickupStartsAt"
    | "pickupEndsAt"
  >,
  filter: AdminBagLifecycleFilter,
  nowMs: number = Date.now(),
): boolean {
  if (filter === "all") return true;
  const lifecycle = classifyAdminBagLifecycle(bag, nowMs);
  const substate = classifyAdminBagOperationalSubstate(bag, nowMs);
  if (filter === "actionable") {
    return lifecycle !== "completed";
  }
  if (filter === "operational") {
    return substate === "intake_closed" || lifecycle !== "completed";
  }
  if (filter === "completed") {
    return lifecycle === "completed";
  }
  return lifecycle === filter;
}

export function bagCatalogVisibilityStatus(
  bag: Pick<
    Bag,
    | "availability"
    | "publicationState"
    | "stock"
    | "reservationOpensAt"
    | "reservationClosesAt"
    | "pickupStartsAt"
    | "pickupEndsAt"
  >,
  nowMs: number = Date.now(),
): {
  visibleToCustomers: boolean;
  label: string;
  className: string;
} {
  if (bag.publicationState !== "ACTIVE") {
    return {
      visibleToCustomers: false,
      label: "Ẩn trên Catalog khách (cửa hàng chưa ACTIVE)",
      className: "border-amber-300 bg-amber-50 text-amber-900",
    };
  }
  const effective = resolveAdminBagEffectiveAvailability(bag, nowMs);
  if (effective === "not_scheduled") {
    return {
      visibleToCustomers: false,
      label: "Ẩn trên Catalog khách (chưa công bố lịch nhận)",
      className: "border-stone-300 bg-stone-100 text-stone-700",
    };
  }
  if (effective === "paused") {
    return {
      visibleToCustomers: false,
      label: "Ẩn trên Catalog khách (đang tạm dừng)",
      className: "border-amber-300 bg-amber-50 text-amber-900",
    };
  }
  if (effective === "closed") {
    return {
      visibleToCustomers: false,
      label: "Ẩn trên Catalog khách (đã đóng / hết hạn)",
      className: "border-stone-300 bg-stone-100 text-stone-700",
    };
  }
  if (effective === "sold_out" || bag.stock <= 0) {
    return {
      visibleToCustomers: false,
      label: "Ẩn trên Catalog khách (hết tồn kho)",
      className: "border-orange-200 bg-orange-50 text-orange-800",
    };
  }
  if (effective === "opens_later") {
    return {
      visibleToCustomers: true,
      label: "Hiển thị trên Catalog khách (sắp mở giữ)",
      className: "border-[#FFD9C2] bg-[#FFF0E6] text-[#C3441B]",
    };
  }
  return {
    visibleToCustomers: true,
    label: "Hiển thị trên Catalog khách (đang mở giữ)",
    className: "border-emerald-200 bg-emerald-50 text-emerald-800",
  };
}

const inputClass =
  "h-10 w-full rounded-xl border border-[#D4D8D6] bg-white px-3 py-2 text-sm text-[#182420] focus:border-[#E55A2B] focus:ring-2 focus:ring-[#E55A2B]/15 focus:outline-hidden";
const secondaryBtnClass =
  "inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[#D4D8D6] bg-white px-3 py-1.5 text-xs font-semibold text-[#182420] transition-colors hover:border-[#FF884D] hover:bg-[#FFF0E6] hover:text-[#C3441B] disabled:cursor-not-allowed disabled:opacity-50";
const primaryBtnClass =
  "inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#C3441B] px-3.5 py-1.5 text-xs font-bold text-white transition-colors hover:bg-[#A63612] disabled:cursor-not-allowed disabled:opacity-50";

function categoryLabel(cat: string): string {
  if (cat === "rice") return "Bữa tối";
  if (cat === "bakery") return "Tiệm bánh";
  if (cat === "fresh") return "Món chay & Thực phẩm tươi";
  if (cat === "cafe") return "Cà phê & Bánh nhẹ";
  return cat;
}

function publicationBadge(state: PartnerPublicationState) {
  if (state === "ACTIVE") {
    return {
      label: "Đang công bố (ACTIVE)",
      shortLabel: "Đối tác ACTIVE",
      className: "border-emerald-200 bg-emerald-50 text-emerald-800",
    };
  }
  if (state === "INACTIVE") {
    return {
      label: "Ngừng công bố (INACTIVE)",
      shortLabel: "Đối tác INACTIVE",
      className: "border-red-200 bg-red-50 text-red-800",
    };
  }
  return {
    label: "Bản nháp (DRAFT)",
    shortLabel: "Đối tác DRAFT",
    className: "border-amber-300 bg-amber-50 text-amber-900",
  };
}

function bagAvailabilityBadge(availability: string | undefined, stock: number) {
  if (!availability || availability === "not_scheduled") {
    return {
      label: "Chưa công bố lịch",
      className: "border-stone-300 bg-stone-100 text-stone-700",
    };
  }
  if (availability === "paused") {
    return {
      label: "Tạm dừng nhận đặt",
      className: "border-amber-300 bg-amber-50 text-amber-900",
    };
  }
  if (availability === "closed") {
    return {
      label: "Đã đóng nhận đặt",
      className: "border-red-200 bg-red-50 text-red-800",
    };
  }
  if (availability === "sold_out" || stock <= 0) {
    return {
      label: "Hết tồn kho",
      className: "border-orange-200 bg-orange-50 text-orange-800",
    };
  }
  if (availability === "opens_later") {
    return {
      label: "Chờ đến giờ mở",
      className: "border-[#F3D8A0] bg-[#FFF6E3] text-[#7C4A05]",
    };
  }
  return {
    label: "Đang mở nhận đặt",
    className: "border-emerald-200 bg-emerald-50 text-emerald-800",
  };
}

export function AdminInventory({
  section,
  refreshKey = 0,
  onOpenCreateStore,
  onCatalogUpdated,
  onRotate,
  onRevoke,
}: {
  section: "bags" | "stores";
  refreshKey?: number;
  onOpenCreateStore?: () => void;
  onCatalogUpdated?: () => void;
  onRotate: (store: Store) => void;
  onRevoke: (store: Store) => void;
}) {
  const [stores, setStores] = useState<Store[]>([]);
  const [bags, setBags] = useState<Bag[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [isErrorMessage, setIsErrorMessage] = useState(false);
  const [busy, setBusy] = useState(false);
  const [storeStateFilter, setStoreStateFilter] = useState<"ALL" | PartnerPublicationState>("ALL");
  const [storeSearchQuery, setStoreSearchQuery] = useState("");
  const [bagLifecycleFilter, setBagLifecycleFilter] = useState<AdminBagLifecycleFilter>("operational");
  const [bagSearchQuery, setBagSearchQuery] = useState("");
  const [bagStoreFilter, setBagStoreFilter] = useState("ALL");
  const [bagDateFrom, setBagDateFrom] = useState("");
  const [bagDateTo, setBagDateTo] = useState("");
  const [bagSort, setBagSort] = useState<AdminBagSortOrder>("newest_date");
  const [bagPage, setBagPage] = useState(1);
  const nowMs = useLiveClock();
  const [pending, setPending] = useState<Record<string, StockIntent>>({});
  const [stockDraft, setStockDraft] = useState<StockDraftState | null>(null);
  const [publicationDraft, setPublicationDraft] = useState<PublicationDraftState | null>(null);
  const [sessionPublicationAudit, setSessionPublicationAudit] = useState<
    SessionPublicationAuditEntry[]
  >([]);
  const [closeConfirmBagId, setCloseConfirmBagId] = useState<string | null>(null);
  const [publishDraft, setPublishDraft] = useState<PublishScheduleDraftState | null>(null);
  const [editStoreId, setEditStoreId] = useState<string>();
  const [mediaEnabled, setMediaEnabled] = useState(false);
  const [mediaStatusError, setMediaStatusError] = useState("");
  const [isPreparingDraftImage, setIsPreparingDraftImage] = useState(false);
  const [draftImage, setDraftImage] = useState<PreparedImageResult | null>(null);
  const [pendingImageUpload, setPendingImageUpload] = useState<{
    bagId: string;
    imageBlob: Blob;
    bagTitle: string;
    conflict: boolean;
  } | null>(null);
  const [unconfirmedPublishBag, setUnconfirmedPublishBag] = useState<Bag | null>(null);
  const [reload, setReload] = useState(0);
  const draftId = useRef<string | undefined>(undefined);
  const formElementRef = useRef<HTMLFormElement | null>(null);
  const locked = useRef(false);
  const refresh = () => setReload((value) => value + 1);

  // Clean up object URLs on unmount
  useEffect(() => {
    return () => {
      if (draftImage?.previewUrl) {
        revokeImagePreviewUrl(draftImage.previewUrl);
      }
    };
  }, [draftImage]);

  // Check authoritative backend media feature capability
  useEffect(() => {
    const controller = new AbortController();
    void checkMediaEnabled(controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      setMediaEnabled(result.ok && result.data.enabled);
      setMediaStatusError(result.ok ? "" : result.message);
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void Promise.all([
      listAllAdminStores(controller.signal),
      listAllAdminBags(controller.signal),
    ])
      .then(([storesRes, bagsRes]) => {
        if (controller.signal.aborted) return;
        if (!storesRes.ok) {
          setError(
            storesRes.status === 404
              ? "Danh mục quản trị riêng hiện chưa được kích hoạt."
              : storesRes.message
          );
          return;
        }
        if (!bagsRes.ok) {
          setError(
            bagsRes.status === 404
              ? "Danh mục túi quản trị hiện chưa được kích hoạt."
              : bagsRes.message
          );
          return;
        }
        setStores(storesRes.data);
        setBags(bagsRes.data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("Không tải được danh mục vận hành riêng.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [reload, refreshKey]);

  async function operation(run: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setMessage("");
    setIsErrorMessage(false);
    try {
      await run();
    } catch {
      setIsErrorMessage(true);
      setMessage("Không xác định được kết quả. Kiểm tra dữ liệu trước khi tiếp tục.");
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  function openPublicationTransition(store: Store, targetState: "ACTIVE" | "INACTIVE") {
    setEditStoreId(undefined);
    setPublicationDraft({
      store,
      targetState,
      reason: "",
      error: null,
    });
  }

  function submitPublicationTransition(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!publicationDraft) return;
    const cleanReason = publicationDraft.reason.trim();
    if (!cleanReason) {
      setPublicationDraft({
        ...publicationDraft,
        error: "Vui lòng nhập lý do chuyển trạng thái (bắt buộc cho nhật ký kiểm toán).",
      });
      return;
    }
    if (cleanReason.length > 240) {
      setPublicationDraft({
        ...publicationDraft,
        error: "Lý do không được vượt quá 240 ký tự.",
      });
      return;
    }
    if (/[\u0000-\u001F\u007F]/.test(cleanReason)) {
      setPublicationDraft({
        ...publicationDraft,
        error: "Lý do không được chứa ký tự điều khiển hoặc ngắt dòng.",
      });
      return;
    }

    const { store, targetState } = publicationDraft;
    void operation(async () => {
      const result = await setAdminStorePublication(store.id, {
        expectedState: store.publicationState,
        state: targetState,
        reason: cleanReason,
      });

      if (result.ok) {
        clearPublicCatalogCache();
        setSessionPublicationAudit((prev) => [
          {
            storeId: store.id,
            storeName: store.name,
            previousState: store.publicationState,
            state: result.data.publicationState,
            reason: cleanReason,
            recordedAtIso: new Date().toISOString(),
          },
          ...prev,
        ]);
        setPublicationDraft(null);
        setIsErrorMessage(false);
        setMessage(
          result.data.publicationState === "ACTIVE"
            ? `Đã công bố đối tác "${store.name}" sang ACTIVE trên danh mục công khai.`
            : `Đã chuyển đối tác "${store.name}" sang INACTIVE (khóa đặt mới, giữ nguyên vé đã xác nhận).`
        );
        refresh();
        onCatalogUpdated?.();
      } else {
        setIsErrorMessage(true);
        setMessage(result.message);
        if (result.status === 409) {
          setPublicationDraft(null);
          refresh();
        }
      }
    });
  }

  function openStockAdjustment(bag: Bag, initialDelta: number) {
    setCloseConfirmBagId(null);
    setPublishDraft(null);
    setStockDraft({
      bagId: bag.id,
      delta: initialDelta,
      reason:
        initialDelta > 0
          ? "Bổ sung suất thực tế từ bếp cửa hàng"
          : "Điều chỉnh giảm suất khả dụng tại quầy",
      error: null,
    });
  }

  async function submitStockIntent(bagId: string, intent: StockIntent) {
    setPending((current) => ({ ...current, [bagId]: intent }));
    const result = await adjustAdminBagStock(bagId, intent);
    if (
      result.ok ||
      (result.status >= 400 && result.status < 500 && ![408, 429].includes(result.status))
    ) {
      setPending((current) => {
        const next = { ...current };
        delete next[bagId];
        return next;
      });
    }
    if (result.ok) {
      setStockDraft(null);
      setIsErrorMessage(false);
      setMessage(
        result.data.replayed
          ? "Yêu cầu điều chỉnh đã được ghi nhận trước đó. Đang tải lại tồn kho thực tế."
          : "Đã ghi nhận điều chỉnh. Đang tải lại tồn kho."
      );
      refresh();
      onCatalogUpdated?.();
    } else {
      setIsErrorMessage(true);
      setMessage(
        result.status === 404 ? "Tính năng quản lý tồn kho hiện chưa bật." : result.message
      );
      if (result.status === 409) {
        setStockDraft(null);
        refresh();
      }
    }
  }

  function handleConfirmStockDraft(event: FormEvent<HTMLFormElement>, bag: Bag) {
    event.preventDefault();
    if (!stockDraft || stockDraft.bagId !== bag.id) return;
    const cleanReason = stockDraft.reason.trim();
    if (!cleanReason) {
      setStockDraft({ ...stockDraft, error: "Vui lòng nhập lý do điều chỉnh tồn kho." });
      return;
    }
    if (stockDraft.delta === 0) {
      setStockDraft({ ...stockDraft, error: "Mức điều chỉnh phải khác 0." });
      return;
    }
    if (bag.stock + stockDraft.delta < 0) {
      setStockDraft({ ...stockDraft, error: "Tồn kho dự kiến không được âm." });
      return;
    }

    const intent: StockIntent = {
      delta: stockDraft.delta,
      reason: cleanReason,
      idempotencyKey: crypto.randomUUID(),
    };
    void operation(() => submitStockIntent(bag.id, intent));
  }

  function updateStore(event: FormEvent<HTMLFormElement>, store: Store) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const category = storeCategory.safeParse(data.get("category"));
    if (!category.success) return;
    void operation(async () => {
      const result = await editAdminStore(store.id, {
        name: String(data.get("name")).trim(),
        address: String(data.get("address")).trim(),
        category: category.data,
      });
      if (!result.ok) {
        setIsErrorMessage(true);
        setMessage(
          result.status === 404 ? "Tính năng sửa cửa hàng hiện chưa bật." : result.message
        );
        return;
      }
      clearPublicCatalogCache();
      setEditStoreId(undefined);
      setIsErrorMessage(false);
      setMessage("Đã lưu thông tin cửa hàng.");
      refresh();
      onCatalogUpdated?.();
    });
  }

  function clearDraftForm() {
    draftId.current = undefined;
    setDraftImage(null);
    setPendingImageUpload(null);
    formElementRef.current?.reset();
  }

  function createDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pendingImageUpload || isPreparingDraftImage) return;
    const formEl = event.currentTarget;
    const data = new FormData(formEl);
    const title = String(data.get("title")).trim();
    void operation(async () => {
      draftId.current ??= crypto.randomUUID();
      const currentDraftId = draftId.current;
      const result = await createAdminBag({
        id: currentDraftId,
        storeId: String(data.get("store")),
        title,
        minimumValueVnd: Number(data.get("value")),
        unitPriceVnd: Number(data.get("price")),
        stock: Number(data.get("stock")),
        pickupDate: String(data.get("date")),
      });
      if (result.ok) {
        if (draftImage) {
          const uploadRes = await uploadAdminBagImage(currentDraftId, draftImage.blob, null);
          if (uploadRes.ok) {
            clearPublicCatalogCache();
            clearDraftForm();
            setIsErrorMessage(false);
            setMessage("Đã tạo túi nháp và tải ảnh thành công.");
            refresh();
            onCatalogUpdated?.();
          } else {
            // Keep draftId.current pinned to currentDraftId so retry uploads to the same draft!
            draftId.current = currentDraftId;
            setPendingImageUpload({
              bagId: currentDraftId,
              imageBlob: draftImage.blob,
              bagTitle: title,
              conflict: Boolean(uploadRes.conflict),
            });
            setIsErrorMessage(true);
            setMessage(
              `Túi nháp đã được lưu trong danh mục, nhưng tải ảnh thất bại: ${uploadRes.message}. Bạn có thể thử tải lại ảnh bên dưới.`,
            );
            refresh();
            onCatalogUpdated?.();
          }
        } else {
          clearDraftForm();
          setIsErrorMessage(false);
          setMessage("Đã tạo túi nháp trong danh mục quản trị.");
          refresh();
          onCatalogUpdated?.();
        }
      } else {
        setIsErrorMessage(true);
        setMessage(result.message);
      }
    });
  }

  function retryPendingImageUpload() {
    if (!pendingImageUpload || pendingImageUpload.conflict) return;
    void operation(async () => {
      const uploadRes = await uploadAdminBagImage(
        pendingImageUpload.bagId,
        pendingImageUpload.imageBlob,
        null,
      );
      if (uploadRes.ok) {
        clearPublicCatalogCache();
        clearDraftForm();
        setIsErrorMessage(false);
        setMessage("Đã tải ảnh cho túi nháp thành công.");
        refresh();
        onCatalogUpdated?.();
      } else {
        setIsErrorMessage(true);
        if (uploadRes.conflict) setPendingImageUpload({ ...pendingImageUpload, conflict: true });
        setMessage(`Thử lại tải ảnh thất bại: ${uploadRes.message}`);
      }
    });
  }

  function cancelPendingImageUpload() {
    if (locked.current) return;
    clearDraftForm();
    setMessage("Đã dừng thử lại tải ảnh. Túi nháp và ảnh đã lưu vẫn được giữ.");
    setIsErrorMessage(false);
  }

  function openPublishScheduleForm(bag: Bag) {
    setStockDraft(null);
    setCloseConfirmBagId(null);
    if (publishDraft?.bagId === bag.id) {
      setPublishDraft(null);
      setUnconfirmedPublishBag(null);
      return;
    }

    // If an image upload previously failed for this draft, require explicit decision to continue without image
    if (pendingImageUpload && pendingImageUpload.bagId === bag.id && !unconfirmedPublishBag) {
      setUnconfirmedPublishBag(bag);
      return;
    }

    const defaults = buildDefaultBagSchedule(bag.active_date);
    setPublishDraft({
      bagId: bag.id,
      start: defaults.start,
      end: defaults.end,
      fieldErrors: {},
    });
  }

  function publish(event: FormEvent<HTMLFormElement>, bag: Bag) {
    event.preventDefault();
    const current = publishDraft;
    if (!current || current.bagId !== bag.id) return;

    const validation = validateBagScheduleDraft(current.start, current.end, bag.active_date);
    if (!validation.ok || !validation.startIso || !validation.endIso) {
      setPublishDraft({
        ...current,
        fieldErrors: validation.fieldErrors,
      });
      return;
    }

    const startIso = validation.startIso;
    const endIso = validation.endIso;
    void operation(async () => {
      const result = await publishAdminBag(bag.id, {
        pickupStartsAt: startIso,
        pickupEndsAt: endIso,
      });
      if (result.ok) {
        clearPublicCatalogCache();
        setPublishDraft(null);
        setIsErrorMessage(false);
        const startText = vietnamDateTime.format(new Date(startIso));
        const endText = vietnamDateTime.format(new Date(endIso));
        setMessage(
          `Đã công bố lịch nhận cho "${bag.title}" (${startText} – ${endText} giờ Việt Nam).`,
        );
        refresh();
        onCatalogUpdated?.();
      } else {
        const detailedError =
          result.code === "BAD_REQUEST"
            ? "Hệ thống từ chối lịch nhận (BAD_REQUEST). Hãy kiểm tra giờ bắt đầu phải sau thời điểm hiện tại ít nhất 45 phút và giờ kết thúc sau giờ bắt đầu (Giờ Việt Nam · GMT+7)."
            : result.message;
        setPublishDraft((prev) =>
          prev && prev.bagId === bag.id
            ? { ...prev, fieldErrors: { ...prev.fieldErrors, form: detailedError } }
            : prev,
        );
        setIsErrorMessage(true);
        setMessage(detailedError);
      }
    });
  }

  function executeIntakeTransition(bagId: string, state: "open" | "paused" | "closed") {
    void operation(async () => {
      const result = await setAdminBagIntake(bagId, state);
      setCloseConfirmBagId(null);
      if (result.ok) {
        clearPublicCatalogCache();
        setIsErrorMessage(false);
        setMessage("Đã cập nhật nhận đặt.");
        refresh();
        onCatalogUpdated?.();
      } else {
        setIsErrorMessage(true);
        setMessage(result.message);
      }
    });
  }

  const normalizedStoreQuery = storeSearchQuery.trim().toLowerCase();
  const filteredStores = stores.filter((s) => {
    if (storeStateFilter !== "ALL" && s.publicationState !== storeStateFilter) return false;
    if (
      normalizedStoreQuery &&
      !s.name.toLowerCase().includes(normalizedStoreQuery) &&
      !s.address.toLowerCase().includes(normalizedStoreQuery)
    ) {
      return false;
    }
    return true;
  });
  const storeCounts = {
    ALL: stores.length,
    DRAFT: stores.filter((s) => s.publicationState === "DRAFT").length,
    ACTIVE: stores.filter((s) => s.publicationState === "ACTIVE").length,
    INACTIVE: stores.filter((s) => s.publicationState === "INACTIVE").length,
  };

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold tracking-[-0.02em] text-[#182420] md:text-2xl">
            {section === "bags" ? "Quản lý túi và tồn kho" : "Cửa hàng đối tác"}
          </h1>
          <p className="mt-1 text-xs text-[#54625E]">
            {section === "bags"
              ? "Hiển thị toàn bộ túi nháp, đang mở và đã đóng thuộc danh mục quản trị riêng; điều chỉnh tồn kho và lịch nhận."
              : "Quản lý vòng đời công bố đối tác (DRAFT / ACTIVE / INACTIVE), cập nhật thông tin quán và mã PIN quầy."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {section === "stores" && onOpenCreateStore && (
            <button
              type="button"
              className={primaryBtnClass}
              disabled={busy}
              onClick={onOpenCreateStore}
            >
              <Plus size={14} aria-hidden="true" />
              <span>Thêm đối tác mới (Nháp)</span>
            </button>
          )}
          <button
            type="button"
            className={secondaryBtnClass}
            disabled={busy || loading}
            onClick={refresh}
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} aria-hidden="true" />
            <span>Làm mới</span>
          </button>
        </div>
      </div>

      {loading && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-2xl border border-[#E8E8E8] bg-white p-5 text-sm text-[#54625E]"
        >
          <RefreshCw size={16} className="animate-spin text-[#E55A2B]" aria-hidden="true" />
          <span>Đang tải dữ liệu…</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          <div className="flex items-center gap-2.5">
            <AlertCircle size={16} className="shrink-0 text-red-600" aria-hidden="true" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={refresh} className={secondaryBtnClass}>
            Thử lại
          </button>
        </div>
      )}

      {message && (
        <div
          role="status"
          className={`flex items-center gap-2.5 rounded-2xl border p-4 text-xs font-medium ${
            isErrorMessage
              ? "border-red-200 bg-red-50 text-red-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-900"
          }`}
        >
          {isErrorMessage ? (
            <AlertCircle size={16} className="shrink-0 text-red-600" aria-hidden="true" />
          ) : (
            <CheckCircle2 size={16} className="shrink-0 text-emerald-700" aria-hidden="true" />
          )}
          <span>{message}</span>
        </div>
      )}

      {/* =====================================================================
          STORES MANAGEMENT SECTION (PRIVATE CATALOG + PUBLICATION LIFECYCLE)
          ===================================================================== */}
      {!loading && !error && section === "stores" && (
        <div className="space-y-4">
          {/* Publication State Filters */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-3.5 text-xs">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Lọc trạng thái công bố đối tác">
              {(
                [
                  { id: "ALL", label: "Tất cả" },
                  { id: "DRAFT", label: "Nháp (DRAFT)" },
                  { id: "ACTIVE", label: "Đang công bố (ACTIVE)" },
                  { id: "INACTIVE", label: "Ngừng công bố (INACTIVE)" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={storeStateFilter === tab.id}
                  onClick={() => setStoreStateFilter(tab.id)}
                  className={`cursor-pointer rounded-xl px-3 py-1.5 font-semibold transition-colors ${
                    storeStateFilter === tab.id
                      ? "bg-[#C3441B] text-white"
                      : "bg-[#F7F8F7] text-[#54625E] hover:bg-[#FFF0E6] hover:text-[#C3441B]"
                  }`}
                >
                  {tab.label} ({storeCounts[tab.id]})
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="relative min-w-[220px] flex-1 max-w-sm">
                <input
                  type="search"
                  value={storeSearchQuery}
                  onChange={(e) => setStoreSearchQuery(e.target.value)}
                  placeholder="Tìm quán theo tên hoặc địa chỉ…"
                  aria-label="Tìm quán theo tên hoặc địa chỉ"
                  className={inputClass}
                />
              </div>
              <p className="text-[11px] text-stone-500">
                Đối tác mới mặc định là <strong>DRAFT</strong> và chỉ hiển thị công khai khi ở trạng thái <strong>ACTIVE</strong>.
              </p>
            </div>
          </div>

          {filteredStores.length === 0 ? (
            <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
              {stores.length === 0
                ? "Chưa có cửa hàng đối tác nào trong danh mục."
                : "Không có đối tác nào thuộc trạng thái đang lọc."}
            </div>
          ) : (
            filteredStores.map((store) => {
              const pubBadge = publicationBadge(store.publicationState);
              const isDraftingPublication = publicationDraft?.store.id === store.id;

              return (
                <article
                  key={store.id}
                  className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-2xs"
                >
                  <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <StoreIcon size={16} className="text-[#E55A2B]" aria-hidden="true" />
                        <h2 className="font-display text-lg font-bold text-[#182420]">{store.name}</h2>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${pubBadge.className}`}
                        >
                          {pubBadge.label}
                        </span>
                        <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-[11px] font-medium text-stone-700">
                          {categoryLabel(store.category)}
                        </span>
                      </div>
                      <p className="text-xs text-stone-600">{store.address}</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {store.publicationState === "DRAFT" && (
                        <button
                          type="button"
                          className={primaryBtnClass}
                          disabled={busy}
                          onClick={() => openPublicationTransition(store, "ACTIVE")}
                        >
                          <Power size={13} aria-hidden="true" />
                          <span>Công bố đối tác (ACTIVE)</span>
                        </button>
                      )}
                      {store.publicationState === "ACTIVE" && (
                        <button
                          type="button"
                          className="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100 disabled:opacity-50"
                          disabled={busy}
                          onClick={() => openPublicationTransition(store, "INACTIVE")}
                        >
                          <PauseCircle size={13} aria-hidden="true" />
                          <span>Ngừng công bố (INACTIVE)</span>
                        </button>
                      )}
                      {store.publicationState === "INACTIVE" && (
                        <button
                          type="button"
                          className={primaryBtnClass}
                          disabled={busy}
                          onClick={() => openPublicationTransition(store, "ACTIVE")}
                        >
                          <PlayCircle size={13} aria-hidden="true" />
                          <span>Kích hoạt lại (ACTIVE)</span>
                        </button>
                      )}

                      <button
                        type="button"
                        className={secondaryBtnClass}
                        disabled={busy}
                        onClick={() => {
                          setPublicationDraft(null);
                          setEditStoreId(editStoreId === store.id ? undefined : store.id);
                        }}
                      >
                        <Edit3 size={13} aria-hidden="true" />
                        <span>Sửa thông tin</span>
                      </button>
                      <button
                        type="button"
                        className={secondaryBtnClass}
                        disabled={busy}
                        onClick={() => onRotate(store)}
                      >
                        <Key size={13} aria-hidden="true" />
                        <span>Phát hành PIN</span>
                      </button>
                      <button
                        type="button"
                        className="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50 disabled:opacity-50"
                        disabled={busy}
                        onClick={() => onRevoke(store)}
                      >
                        <ShieldOff size={13} aria-hidden="true" />
                        <span>Thu hồi PIN</span>
                      </button>
                    </div>
                  </div>

                  {/* Inline Publication Transition Confirmation Panel */}
                  {isDraftingPublication && publicationDraft && (
                    <form
                      onSubmit={submitPublicationTransition}
                      className="space-y-3 rounded-xl border border-[#FFD9C2] bg-[#FFF0E6]/60 p-4 text-xs"
                    >
                      <div className="space-y-1">
                        <p className="font-bold text-[#182420]">
                          {publicationDraft.targetState === "ACTIVE"
                            ? `Xác nhận chuyển "${store.name}" từ ${store.publicationState} sang ACTIVE?`
                            : `Xác nhận ngừng công bố "${store.name}" (ACTIVE → INACTIVE)?`}
                        </p>
                        <p className="text-stone-700 leading-relaxed">
                          {publicationDraft.targetState === "INACTIVE"
                            ? "Đối tác và các túi liên quan sẽ bị ẩn khỏi danh mục công khai và chặn đặt giữ túi mới. Các vé đã xác nhận từ trước, hủy vé, nhận món tại quầy, đối soát và phát lại đơn đã ghi nhận vẫn tiếp tục hoạt động bình thường."
                            : "Đối tác sẽ đủ điều kiện hiển thị trên danh mục công khai khi có túi đã công bố lịch nhận hợp lệ."}
                        </p>
                      </div>

                      <label className="block space-y-1 font-semibold text-stone-700">
                        <span>Lý do kiểm toán (bắt buộc, 1–240 ký tự) *</span>
                        <input
                          type="text"
                          required
                          maxLength={240}
                          value={publicationDraft.reason}
                          onChange={(e) =>
                            setPublicationDraft({
                              ...publicationDraft,
                              reason: e.target.value,
                              error: null,
                            })
                          }
                          placeholder={
                            publicationDraft.targetState === "ACTIVE"
                              ? "Ví dụ: Đã hoàn tất xác minh đối tác"
                              : "Ví dụ: Quán tạm nghỉ đột xuất hôm nay"
                          }
                          className={inputClass}
                        />
                      </label>

                      {publicationDraft.error && (
                        <p className="font-semibold text-red-700" role="alert">
                          {publicationDraft.error}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          className={secondaryBtnClass}
                          disabled={busy}
                          onClick={() => setPublicationDraft(null)}
                        >
                          Hủy
                        </button>
                        <button type="submit" className={primaryBtnClass} disabled={busy}>
                          {busy ? "Đang cập nhật…" : "Xác nhận chuyển trạng thái"}
                        </button>
                      </div>
                    </form>
                  )}

                  {editStoreId === store.id && (
                    <form
                      onSubmit={(event) => updateStore(event, store)}
                      className="grid gap-3 rounded-xl border border-stone-200 bg-stone-50 p-4 text-xs sm:grid-cols-3"
                    >
                      <label className="space-y-1 font-semibold text-stone-700">
                        <span>Tên cửa hàng</span>
                        <input
                          className={inputClass}
                          name="name"
                          required
                          defaultValue={store.name}
                        />
                      </label>
                      <label className="space-y-1 font-semibold text-stone-700">
                        <span>Địa chỉ</span>
                        <input
                          className={inputClass}
                          name="address"
                          required
                          defaultValue={store.address}
                        />
                      </label>
                      <label className="space-y-1 font-semibold text-stone-700">
                        <span>Danh mục</span>
                        <select
                          className={inputClass}
                          name="category"
                          required
                          defaultValue={
                            storeCategory.safeParse(store.category).success ? store.category : ""
                          }
                        >
                          <option value="">Chọn danh mục</option>
                          <option value="rice">Bữa tối</option>
                          <option value="bakery">Bánh</option>
                          <option value="fresh">Món chay</option>
                        </select>
                      </label>
                      <div className="flex items-center gap-2 sm:col-span-3">
                        <button type="submit" className={primaryBtnClass} disabled={busy}>
                          Lưu cửa hàng
                        </button>
                        <button
                          type="button"
                          className={secondaryBtnClass}
                          disabled={busy}
                          onClick={() => setEditStoreId(undefined)}
                        >
                          Hủy
                        </button>
                      </div>
                    </form>
                  )}
                </article>
              );
            })
          )}

          {/* Honest Immutable Publication Audit Panel */}
          <div className="rounded-2xl border border-[#E8E8E8] bg-white p-5 text-xs space-y-3">
            <div className="flex items-center gap-2 font-bold text-[#182420]">
              <History size={15} className="text-[#E55A2B]" aria-hidden="true" />
              <span>Nhật ký công bố đối tác (ghi vào CSDL bất biến)</span>
            </div>
            <p className="text-[#54625E] leading-relaxed">
              Mỗi lần chuyển trạng thái công bố đều ghi nguyên tử vào bảng kiểm toán{" "}
              <code className="font-mono">cbt_admin_lite.partner_publication_history</code> cùng mã
              quản trị viên, lý do và dấu thời gian. Hợp đồng BFF V10.2 hiện chưa mở endpoint đọc lại
              lịch sử từ các phiên trước nên mục này chỉ hiển thị các thao tác vừa được CSDL xác
              nhận trong phiên hiện tại.
            </p>
            {sessionPublicationAudit.length === 0 ? (
              <div className="rounded-xl border border-[#E8E8E8] bg-[#F7F8F7] p-3 text-[#54625E]">
                Chưa có thao tác chuyển trạng thái công bố nào trong phiên làm việc hiện tại.
              </div>
            ) : (
              <ul className="divide-y divide-[#E8E8E8] rounded-xl border border-[#E8E8E8] bg-[#F7F8F7]">
                {sessionPublicationAudit.map((entry, idx) => (
                  <li key={`${entry.storeId}-${idx}`} className="flex flex-wrap items-center justify-between gap-2 p-3">
                    <div>
                      <span className="font-semibold text-[#182420]">{entry.storeName}</span>{" "}
                      <span className="font-mono text-[11px] text-stone-600">
                        ({entry.previousState} → {entry.state})
                      </span>
                      <p className="mt-0.5 text-stone-700">Lý do: {entry.reason}</p>
                    </div>
                    <span className="font-mono text-[11px] text-stone-500">
                      {vietnamDateTime.format(new Date(entry.recordedAtIso))}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          BAGS & INVENTORY MANAGEMENT SECTION
          ===================================================================== */}
      {!loading && !error && section === "bags" && (
        <div className="space-y-4">
          <details className="group rounded-2xl border border-[#E8E8E8] bg-white p-5 shadow-2xs">
            <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-bold text-[#182420]">
              <span className="inline-flex items-center gap-2">
                <Plus size={16} className="text-[#E55A2B]" aria-hidden="true" />
                <span>Thêm túi nháp mới</span>
              </span>
              <span className="text-xs font-medium text-stone-500 group-open:hidden">
                Mở biểu mẫu
              </span>
            </summary>
            <form
              ref={formElementRef}
              className="mt-4 grid gap-3 border-t border-stone-100 pt-4 text-xs sm:grid-cols-2 lg:grid-cols-3"
              onSubmit={createDraft}
            >
              <label className="space-y-1 font-semibold text-stone-700">
                <span>Cửa hàng</span>
                <select className={inputClass} required name="store" defaultValue="">
                  <option value="">Chọn cửa hàng</option>
                  {stores.map((store) => (
                    <option key={store.id} value={store.id}>
                      {store.name} ({store.publicationState})
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 font-semibold text-stone-700">
                <span>Tên túi</span>
                <input
                  required
                  name="title"
                  placeholder="Ví dụ: Túi cơm tối ấm bụng"
                  className={inputClass}
                />
              </label>
              <label className="space-y-1 font-semibold text-stone-700">
                <span>Giá trị tối thiểu (VNĐ)</span>
                <input
                  required
                  name="value"
                  min={0}
                  step={1000}
                  type="number"
                  placeholder="90000"
                  className={inputClass}
                />
              </label>
              <label className="space-y-1 font-semibold text-stone-700">
                <span>Giá thu tại cửa hàng (VNĐ)</span>
                <input
                  required
                  name="price"
                  min={0}
                  step={1000}
                  type="number"
                  placeholder="45000"
                  className={inputClass}
                />
              </label>
              <label className="space-y-1 font-semibold text-stone-700">
                <span>Tồn kho ban đầu</span>
                <input
                  required
                  name="stock"
                  min={0}
                  type="number"
                  placeholder="5"
                  className={inputClass}
                />
              </label>
              <label className="space-y-1 font-semibold text-stone-700">
                <span>Ngày nhận</span>
                <input required name="date" type="date" className={inputClass} />
              </label>
              {mediaStatusError && (
                <p role="status" className="sm:col-span-2 lg:col-span-3 text-xs text-stone-600">
                  {mediaStatusError}
                </p>
              )}
              {mediaEnabled && (
                <div className="sm:col-span-2 lg:col-span-3">
                  <BagImagePicker
                    preparedImage={draftImage}
                    onImagePrepared={setDraftImage}
                    onProcessingChange={setIsPreparingDraftImage}
                    disabled={busy || Boolean(pendingImageUpload)}
                  />
                </div>
              )}

              {mediaEnabled && pendingImageUpload && (
                <div className="sm:col-span-2 lg:col-span-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="font-bold text-amber-900">
                      Túi &quot;{pendingImageUpload.bagTitle}&quot; chưa hoàn tất tải ảnh
                    </div>
                    <div className="text-[11px] text-amber-800">
                      {pendingImageUpload.conflict
                        ? "Ảnh của túi đã thay đổi. Mở Quản lý ảnh món để xem ảnh hiện tại và quyết định thay ảnh."
                        : "Túi nháp đã được lưu. Bạn có thể thử lại ảnh vào đúng túi này."}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={retryPendingImageUpload}
                      disabled={busy || pendingImageUpload.conflict}
                      className="cursor-pointer rounded-lg bg-[#E55A2B] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#C3441B] transition-colors"
                    >
                      Thử lại tải ảnh
                    </button>
                    <button
                      type="button"
                      onClick={cancelPendingImageUpload}
                      disabled={busy}
                      className="cursor-pointer rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100 transition-colors"
                    >
                      Hủy bỏ tải ảnh
                    </button>
                  </div>
                </div>
              )}
              <div className="sm:col-span-2 lg:col-span-3">
                <button type="submit" className={primaryBtnClass} disabled={busy || isPreparingDraftImage || Boolean(pendingImageUpload)}>
                  Lưu túi nháp
                </button>
              </div>
            </form>
          </details>

          {(() => {
            const normalizedBagQuery = bagSearchQuery.trim().toLowerCase();
            const matchesOtherBagFilters = (bag: Bag) => {
              if (bagStoreFilter !== "ALL" && bag.store_id !== bagStoreFilter) return false;
              if (bagDateFrom && bag.active_date < bagDateFrom) return false;
              if (bagDateTo && bag.active_date > bagDateTo) return false;
              if (normalizedBagQuery) {
                const storeName =
                  stores.find((store) => store.id === bag.store_id)?.name ?? "";
                const haystack = `${bag.title} ${storeName}`.toLowerCase();
                if (!haystack.includes(normalizedBagQuery)) return false;
              }
              return true;
            };

            const scopedBags = bags.filter(matchesOtherBagFilters);
            const lifecycleCounts = {
              operational: scopedBags.filter((bag) =>
                matchesAdminBagLifecycleFilter(bag, "operational", nowMs),
              ).length,
              upcoming: scopedBags.filter((bag) =>
                matchesAdminBagLifecycleFilter(bag, "upcoming", nowMs),
              ).length,
              recoverable: scopedBags.filter((bag) =>
                matchesAdminBagLifecycleFilter(bag, "recoverable", nowMs),
              ).length,
              draft: scopedBags.filter((bag) =>
                matchesAdminBagLifecycleFilter(bag, "draft", nowMs),
              ).length,
              completed: scopedBags.filter((bag) =>
                matchesAdminBagLifecycleFilter(bag, "completed", nowMs),
              ).length,
              all: scopedBags.length,
            };

            const filteredBags = scopedBags
              .filter((bag) => matchesAdminBagLifecycleFilter(bag, bagLifecycleFilter, nowMs))
              .sort((a, b) => {
                if (bagSort === "oldest_date") {
                  return a.active_date.localeCompare(b.active_date) || a.title.localeCompare(b.title);
                }
                if (bagSort === "stock_asc") {
                  return a.stock - b.stock || b.active_date.localeCompare(a.active_date);
                }
                if (bagSort === "price_asc") {
                  return a.rescue_price - b.rescue_price || b.active_date.localeCompare(a.active_date);
                }
                return b.active_date.localeCompare(a.active_date) || a.title.localeCompare(b.title);
              });

            const totalPages = Math.max(1, Math.ceil(filteredBags.length / ADMIN_BAG_PAGE_SIZE));
            const safePage = Math.min(Math.max(1, bagPage), totalPages);
            const pageStart = (safePage - 1) * ADMIN_BAG_PAGE_SIZE;
            const paginatedBags = filteredBags.slice(pageStart, pageStart + ADMIN_BAG_PAGE_SIZE);
            const rangeStart = filteredBags.length === 0 ? 0 : pageStart + 1;
            const rangeEnd = Math.min(filteredBags.length, pageStart + paginatedBags.length);

            const filterOptions: Array<{ id: AdminBagLifecycleFilter; label: string; count: number }> = [
              { id: "operational", label: "Đang vận hành", count: lifecycleCounts.operational },
              { id: "upcoming", label: "Sắp mở", count: lifecycleCounts.upcoming },
              { id: "recoverable", label: "Tạm ngừng / cần xử lý", count: lifecycleCounts.recoverable },
              { id: "draft", label: "Bản nháp", count: lifecycleCounts.draft },
              { id: "completed", label: "Đã kết thúc · Đã đóng / Hết (Completed)", count: lifecycleCounts.completed },
              { id: "all", label: "Tất cả (All)", count: lifecycleCounts.all },
            ];
            return (
              <>
                <div className="space-y-3 rounded-2xl border border-stone-200 bg-white p-3.5">
                  <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Lọc vòng đời túi">
                    {filterOptions.map((opt) => {
                      const selected = bagLifecycleFilter === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="tab"
                          aria-selected={selected}
                          onClick={() => {
                            setBagLifecycleFilter(opt.id);
                            setBagPage(1);
                          }}
                          className={`inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                            selected
                              ? "border-[#C3441B] bg-[#C3441B] text-white"
                              : "border-[#D4D8D6] bg-white text-[#182420] hover:border-[#FF884D] hover:bg-[#FFF0E6]"
                          }`}
                        >
                          <span>{opt.label}</span>
                          <span
                            className={`rounded-full px-1.5 py-0.2 text-[11px] font-bold tabular-nums ${
                              selected ? "bg-white/20 text-white" : "bg-[#F7F8F7] text-[#54625E]"
                            }`}
                          >
                            {opt.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* M05.4 Search, Store, Date Range & Sort Controls */}
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
                    <input
                      type="search"
                      value={bagSearchQuery}
                      onChange={(e) => {
                        setBagSearchQuery(e.target.value);
                        setBagPage(1);
                      }}
                      placeholder="Tìm theo tên túi hoặc quán…"
                      aria-label="Tìm theo tên túi hoặc quán"
                      className={inputClass}
                    />
                    <select
                      value={bagStoreFilter}
                      onChange={(e) => {
                        setBagStoreFilter(e.target.value);
                        setBagPage(1);
                      }}
                      aria-label="Lọc theo cửa hàng"
                      className={inputClass}
                    >
                      <option value="ALL">Tất cả cửa hàng ({stores.length})</option>
                      {stores.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="date"
                      value={bagDateFrom}
                      onChange={(e) => {
                        setBagDateFrom(e.target.value);
                        setBagPage(1);
                      }}
                      aria-label="Từ ngày phục vụ"
                      className={inputClass}
                    />
                    <input
                      type="date"
                      value={bagDateTo}
                      onChange={(e) => {
                        setBagDateTo(e.target.value);
                        setBagPage(1);
                      }}
                      aria-label="Đến ngày phục vụ"
                      className={inputClass}
                    />
                    <select
                      value={bagSort}
                      onChange={(e) => {
                        setBagSort(e.target.value as AdminBagSortOrder);
                        setBagPage(1);
                      }}
                      aria-label="Sắp xếp danh sách túi"
                      className={inputClass}
                    >
                      <option value="newest_date">Ngày phục vụ: Mới nhất</option>
                      <option value="oldest_date">Ngày phục vụ: Cũ nhất</option>
                      <option value="stock_asc">Tồn kho: Thấp → Cao</option>
                      <option value="price_asc">Giá thu tại quầy: Thấp → Cao</option>
                    </select>
                  </div>

                  {/* Honest pagination & total scope disclosure */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#54625E]">
                    <span data-testid="admin-bag-pagination-summary">
                      Hiển thị <strong>{rangeStart}–{rangeEnd}</strong> trên{" "}
                      <strong>{filteredBags.length}</strong> túi khớp bộ lọc (trong tổng{" "}
                      <strong>{bags.length}</strong> túi đã tải).
                    </span>
                    {(bagSearchQuery || bagStoreFilter !== "ALL" || bagDateFrom || bagDateTo) && (
                      <button
                        type="button"
                        onClick={() => {
                          setBagSearchQuery("");
                          setBagStoreFilter("ALL");
                          setBagDateFrom("");
                          setBagDateTo("");
                          setBagPage(1);
                        }}
                        className="cursor-pointer font-semibold text-[#C3441B] hover:underline"
                      >
                        Xóa bộ lọc tìm kiếm
                      </button>
                    )}
                  </div>
                </div>

                {bags.length === 0 ? (
                  <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
                    Chưa có túi phần ăn nào trong danh mục.
                  </div>
                ) : filteredBags.length === 0 ? (
                  <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-600 space-y-3">
                    <p>Không có túi nào khớp với bộ lọc hiện tại.</p>
                    <button
                      type="button"
                      onClick={() => {
                        setBagLifecycleFilter("all");
                        setBagSearchQuery("");
                        setBagStoreFilter("ALL");
                        setBagDateFrom("");
                        setBagDateTo("");
                        setBagPage(1);
                      }}
                      className={secondaryBtnClass}
                    >
                      Xem tất cả {bags.length} túi (bao gồm lịch sử)
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="space-y-2.5">
                      {paginatedBags.map((bag) => {
                        const storeName =
                          stores.find((store) => store.id === bag.store_id)?.name ??
                          "Cửa hàng không còn trong danh mục";
                        const effectiveAvailability = resolveAdminBagEffectiveAvailability(bag, nowMs);
                        const substate = classifyAdminBagOperationalSubstate(bag, nowMs);
                        const badge = bagAvailabilityBadge(effectiveAvailability, bag.stock);
                        const partnerBadge = publicationBadge(bag.publicationState);
                        const catalogVis = bagCatalogVisibilityStatus(bag, nowMs);
                        const pendingRetry = pending[bag.id];
                        const isAdjustingThisBag = stockDraft?.bagId === bag.id;
                        const projectedStock = isAdjustingThisBag
                          ? Math.max(0, bag.stock + stockDraft.delta)
                          : bag.stock;

                        return (
                          <article
                            key={bag.id}
                            data-testid="admin-bag-row"
                            className="space-y-3 rounded-2xl border border-stone-200 bg-white p-3.5 shadow-2xs sm:p-4"
                          >
                            {/* Compact Row Header: Bag identity, Stock KPI & Operational Status */}
                            <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <h2 className="font-display text-base font-bold text-[#182420] sm:text-lg">
                                    {bag.title}
                                  </h2>
                                  <span
                                    className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${badge.className}`}
                                  >
                                    {badge.label}
                                  </span>
                                  {substate === "intake_closed" && (
                                    <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                                      Đã đóng nhận đơn (đang trả hàng)
                                    </span>
                                  )}
                                  {substate === "fulfillment_completed" && (
                                    <span className="inline-flex items-center rounded-full border border-stone-300 bg-stone-100 px-2 py-0.5 text-[11px] font-semibold text-stone-700">
                                      Đã kết thúc nhận hàng
                                    </span>
                                  )}
                                  <span
                                    className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${partnerBadge.className}`}
                                  >
                                    {partnerBadge.shortLabel}
                                  </span>
                                  <span
                                    className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${catalogVis.className}`}
                                  >
                                    {catalogVis.label}
                                  </span>
                                </div>
                                <p className="text-xs text-stone-600">
                                  <span className="font-semibold text-stone-800">{storeName}</span> · Ngày{" "}
                                  {formatVietnamDate(bag.active_date) || bag.active_date}
                                  {bag.pickupStartsAt
                                    ? ` · Mở nhận: ${vietnamDateTime.format(new Date(bag.pickupStartsAt))}`
                                    : ""}
                                  {bag.publicationState !== "ACTIVE"
                                    ? " · Ẩn khỏi khách do đối tác chưa công bố (ACTIVE)"
                                    : ""}
                                </p>
                              </div>

                              <div className="flex flex-wrap items-center gap-4 border-t border-[#E8E8E8] pt-2.5 lg:border-t-0 lg:pt-0">
                                <div className="min-w-[84px]">
                                  <div className="text-[10px] font-semibold tracking-wider text-[#54625E] uppercase">
                                    Tồn hiện tại
                                  </div>
                                  <div className="font-display text-lg font-bold text-[#182420] tabular-nums">
                                    {bag.stock} phần
                                  </div>
                                </div>
                                <div className="min-w-[96px]">
                                  <div className="text-[10px] font-semibold tracking-wider text-[#54625E] uppercase">
                                    Thu tại quầy
                                  </div>
                                  <div className="font-display text-lg font-bold text-[#E55A2B] tabular-nums">
                                    {formatPrice(bag.rescue_price)}
                                  </div>
                                </div>
                              </div>
                            </div>

                    {/* Action Toolbar */}
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-3.5">
                      {/* Stock Controls */}
                      <div className="flex flex-wrap items-center gap-2">
                        {pendingRetry ? (
                          <button
                            type="button"
                            className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-1.5 text-xs font-bold text-amber-950 hover:bg-amber-100 disabled:opacity-50"
                            disabled={busy}
                            onClick={() =>
                              void operation(() => submitStockIntent(bag.id, pendingRetry))
                            }
                          >
                            <RefreshCw size={13} aria-hidden="true" />
                            <span>Thử lại điều chỉnh đã lưu</span>
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              className={secondaryBtnClass}
                              disabled={busy || bag.stock === 0}
                              onClick={() => openStockAdjustment(bag, -1)}
                            >
                              <Minus size={13} aria-hidden="true" />
                              <span>Giảm tồn</span>
                            </button>
                            <button
                              type="button"
                              className={secondaryBtnClass}
                              disabled={busy}
                              onClick={() => openStockAdjustment(bag, 1)}
                            >
                              <Plus size={13} aria-hidden="true" />
                              <span>Tăng tồn</span>
                            </button>
                          </>
                        )}

                        {(!bag.availability || bag.availability === "not_scheduled") && (
                          <button
                            type="button"
                            className={primaryBtnClass}
                            disabled={busy}
                            onClick={() => openPublishScheduleForm(bag)}
                          >
                            <CalendarClock size={13} aria-hidden="true" />
                            <span>Công bố lịch nhận</span>
                          </button>
                        )}
                      </div>

                      {/* Intake Controls: Clearly separate temporary Pause vs permanent Shift Close */}
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          className={secondaryBtnClass}
                          disabled={busy || bag.availability === "not_scheduled"}
                          onClick={() => executeIntakeTransition(bag.id, "paused")}
                          title="Tạm ngưng nhận đặt tạm thời, có thể mở lại"
                        >
                          <PauseCircle size={13} className="text-amber-600" aria-hidden="true" />
                          <span>Tạm dừng</span>
                        </button>
                        <button
                          type="button"
                          className={secondaryBtnClass}
                          disabled={busy || bag.availability === "not_scheduled"}
                          onClick={() => executeIntakeTransition(bag.id, "open")}
                          title="Mở nhận đặt trở lại trong khung giờ hợp lệ"
                        >
                          <PlayCircle size={13} className="text-emerald-700" aria-hidden="true" />
                          <span>Mở lại</span>
                        </button>
                        <button
                          type="button"
                          className="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                          disabled={busy || bag.availability === "not_scheduled"}
                          onClick={() => {
                            setStockDraft(null);
                            setPublishDraft(null);
                            setCloseConfirmBagId(closeConfirmBagId === bag.id ? null : bag.id);
                          }}
                          title="Kết thúc nhận đặt cho túi này trong ca hôm nay"
                        >
                          <XCircle size={13} aria-hidden="true" />
                          <span>Đóng nhận đặt</span>
                        </button>
                      </div>
                    </div>

                    {/* Inline Stock Adjustment Panel (Replaces window.prompt) */}
                    {isAdjustingThisBag && stockDraft && (
                      <form
                        onSubmit={(event) => handleConfirmStockDraft(event, bag)}
                        className="space-y-3.5 rounded-xl border border-[#FFD9C2] bg-[#FFF0E6]/60 p-4 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-[#182420]">
                            Điều chỉnh tồn kho có kiểm toán
                          </span>
                          <div className="flex flex-wrap items-center gap-3 text-xs">
                            <span className="text-[#54625E]">
                              Tồn hiện tại: <strong>{bag.stock} phần</strong>
                            </span>
                            <span className="text-[#54625E]">→</span>
                            <span className="rounded-full bg-[#C3441B] px-2.5 py-0.5 font-bold text-white tabular-nums">
                              Dự kiến: {projectedStock} phần (
                              {stockDraft.delta > 0 ? `+${stockDraft.delta}` : stockDraft.delta})
                            </span>
                          </div>
                        </div>

                        <div className="grid gap-3 sm:grid-cols-[auto_1fr] sm:items-end">
                          <div className="space-y-1">
                            <span className="block font-semibold text-[#182420]">
                              Mức thay đổi
                            </span>
                            <div className="inline-flex items-center rounded-xl border border-[#D4D8D6] bg-white p-1">
                              <button
                                type="button"
                                disabled={busy || bag.stock + stockDraft.delta - 1 < 0}
                                onClick={() => {
                                  const next = stockDraft.delta - 1 === 0 ? -1 : stockDraft.delta - 1;
                                  if (bag.stock + next >= 0) {
                                    setStockDraft({ ...stockDraft, delta: next, error: null });
                                  }
                                }}
                                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[#182420] hover:bg-[#FFF0E6] disabled:opacity-40"
                                aria-label="Giảm mức thay đổi"
                              >
                                <Minus size={14} />
                              </button>
                              <span className="min-w-[52px] text-center font-mono text-sm font-bold text-[#C3441B] tabular-nums">
                                {stockDraft.delta > 0 ? `+${stockDraft.delta}` : stockDraft.delta}
                              </span>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  const next = stockDraft.delta + 1 === 0 ? 1 : stockDraft.delta + 1;
                                  setStockDraft({ ...stockDraft, delta: next, error: null });
                                }}
                                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-stone-700 hover:bg-stone-100 disabled:opacity-40"
                                aria-label="Tăng mức thay đổi"
                              >
                                <Plus size={14} />
                              </button>
                            </div>
                          </div>

                          <label className="space-y-1 font-semibold text-stone-700">
                            <span>Lý do điều chỉnh tồn kho *</span>
                            <input
                              type="text"
                              required
                              maxLength={200}
                              value={stockDraft.reason}
                              onChange={(e) =>
                                setStockDraft({
                                  ...stockDraft,
                                  reason: e.target.value,
                                  error: null,
                                })
                              }
                              placeholder="Ví dụ: Kiểm đếm lại số suất tại quầy"
                              className={inputClass}
                            />
                          </label>
                        </div>

                        {stockDraft.error && (
                          <p className="font-semibold text-red-700" role="alert">
                            {stockDraft.error}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <button
                            type="button"
                            className={secondaryBtnClass}
                            disabled={busy}
                            onClick={() => setStockDraft(null)}
                          >
                            Hủy
                          </button>
                          <button type="submit" className={primaryBtnClass} disabled={busy}>
                            {busy ? "Đang gửi…" : "Xác nhận điều chỉnh tồn kho"}
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Inline Confirmation for Early Close (Replaces window.confirm) */}
                    {closeConfirmBagId === bag.id && (
                      <div className="flex flex-col justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-950 sm:flex-row sm:items-center">
                        <div className="space-y-0.5">
                          <p className="font-bold text-red-900">
                            Xác nhận đóng nhận đặt cho "{bag.title}"?
                          </p>
                          <p className="text-red-800">
                            Đóng nhận đặt dùng khi kết thúc ca hôm nay. Nếu chỉ muốn ngưng tạm thời,
                            hãy dùng nút "Tạm dừng".
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <button
                            type="button"
                            className={secondaryBtnClass}
                            disabled={busy}
                            onClick={() => setCloseConfirmBagId(null)}
                          >
                            Giữ nguyên
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => executeIntakeTransition(bag.id, "closed")}
                            className="inline-flex min-h-[38px] cursor-pointer items-center justify-center rounded-xl bg-red-700 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-red-800 disabled:opacity-50"
                          >
                            Xác nhận đóng nhận đặt
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Warning confirmation if publishing a bag whose image upload failed */}
                    {unconfirmedPublishBag?.id === bag.id && (
                      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 space-y-2.5">
                        <div className="flex items-center gap-1.5 font-bold text-amber-900">
                          <AlertCircle size={15} className="text-amber-700" />
                          <span>Lượt tải ảnh gần nhất cho túi này chưa hoàn tất</span>
                        </div>
                        <p className="text-amber-800 leading-relaxed">
                          Lượt tải ảnh của túi &quot;{bag.title}&quot; chưa được xác nhận. Khi công bố lịch nhận, túi dùng ảnh đã lưu nếu có.
                        </p>
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              if (locked.current) return;
                              clearDraftForm();
                              setUnconfirmedPublishBag(null);
                              const defaults = buildDefaultBagSchedule(bag.active_date);
                              setPublishDraft({
                                bagId: bag.id,
                                start: defaults.start,
                                end: defaults.end,
                                fieldErrors: {},
                              });
                            }}
                            className="cursor-pointer rounded-lg bg-[#E55A2B] px-3 py-1.5 font-semibold text-white hover:bg-[#C3441B] transition-colors"
                          >
                            Tiếp tục với ảnh hiện có
                          </button>
                          <button
                            type="button"
                            onClick={() => setUnconfirmedPublishBag(null)}
                            className="cursor-pointer rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 font-medium text-amber-900 hover:bg-amber-100 transition-colors"
                          >
                            Quay lại để thử tải lại ảnh
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Inline Schedule Publish Form */}
                    {publishDraft?.bagId === bag.id && (
                      <form
                        noValidate
                        onSubmit={(event) => publish(event, bag)}
                        className="space-y-3 rounded-xl border border-[#FFD9C2] bg-[#FFF0E6]/60 p-4 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[#182420]">
                          <span className="font-bold">
                            Công bố lịch nhận cho "{bag.title}" · Ngày{" "}
                            {formatVietnamDate(bag.active_date) || bag.active_date}
                          </span>
                          <span className="text-[11px] font-medium text-[#54625E]">
                            Giờ Việt Nam (GMT+7) · Bắt đầu phải sau hiện tại ít nhất 45 phút
                          </span>
                        </div>

                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto] lg:items-start">
                          <label className="space-y-1 font-semibold text-[#182420]">
                            <span>Bắt đầu nhận tại quán (Giờ Việt Nam · GMT+7)</span>
                            <input
                              required
                              name="start"
                              type="datetime-local"
                              min={`${bag.active_date}T00:00`}
                              value={publishDraft.start}
                              onChange={(e) =>
                                setPublishDraft({
                                  ...publishDraft,
                                  start: e.target.value,
                                  fieldErrors: { ...publishDraft.fieldErrors, start: undefined, form: undefined },
                                })
                              }
                              aria-invalid={Boolean(publishDraft.fieldErrors.start)}
                              className={inputClass}
                            />
                            {publishDraft.fieldErrors.start && (
                              <p className="font-semibold text-red-700" role="alert">
                                {publishDraft.fieldErrors.start}
                              </p>
                            )}
                          </label>

                          <label className="space-y-1 font-semibold text-[#182420]">
                            <span>Kết thúc nhận tại quán (Giờ Việt Nam · GMT+7)</span>
                            <input
                              required
                              name="end"
                              type="datetime-local"
                              min={publishDraft.start || `${bag.active_date}T00:00`}
                              value={publishDraft.end}
                              onChange={(e) =>
                                setPublishDraft({
                                  ...publishDraft,
                                  end: e.target.value,
                                  fieldErrors: { ...publishDraft.fieldErrors, end: undefined, form: undefined },
                                })
                              }
                              aria-invalid={Boolean(publishDraft.fieldErrors.end)}
                              className={inputClass}
                            />
                            {publishDraft.fieldErrors.end && (
                              <p className="font-semibold text-red-700" role="alert">
                                {publishDraft.fieldErrors.end}
                              </p>
                            )}
                          </label>

                          <div className="flex items-center gap-2 lg:pt-5">
                            <button type="submit" className={primaryBtnClass} disabled={busy}>
                              {busy ? "Đang lưu…" : "Lưu lịch"}
                            </button>
                            <button
                              type="button"
                              className={secondaryBtnClass}
                              disabled={busy}
                              onClick={() => setPublishDraft(null)}
                            >
                              Hủy
                            </button>
                          </div>
                        </div>

                        {publishDraft.fieldErrors.form && (
                          <p className="font-semibold text-red-700" role="alert">
                            {publishDraft.fieldErrors.form}
                          </p>
                        )}
                      </form>
                    )}

                    {/* Bag Image Management Panel (only when media is enabled) */}
                    {mediaEnabled && (
                      <BagImageRowManager
                        bagId={bag.id}
                        bagTitle={bag.title}
                        isDraft={!bag.availability || bag.availability === "not_scheduled"}
                        onImageChanged={() => {
                          if (pendingImageUpload?.bagId === bag.id) clearDraftForm();
                          refresh();
                          onCatalogUpdated?.();
                        }}
                      />
                    )}
                  </article>
                );
              })}
            </div>

            {totalPages > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white px-4 py-3 text-xs text-[#54625E]">
                <span>
                  Trang <strong>{safePage}</strong> / <strong>{totalPages}</strong> ({ADMIN_BAG_PAGE_SIZE} túi / trang)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setBagPage((p) => Math.max(1, p - 1))}
                    className={secondaryBtnClass}
                  >
                    Trang trước
                  </button>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setBagPage((p) => Math.min(totalPages, p + 1))}
                    className={secondaryBtnClass}
                  >
                    Trang sau
                  </button>
                </div>
              </div>
            )}
            </>
          )}
              </>
            );
          })()}
        </div>
      )}
    </section>
  );
}
