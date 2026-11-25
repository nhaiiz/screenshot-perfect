import { useEffect, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Edit3,
  Key,
  Minus,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  ShieldOff,
  Store as StoreIcon,
  XCircle,
} from "lucide-react";
import {
  adjustAdminBagStock,
  createAdminBag,
  editAdminStore,
  publishAdminBag,
  setAdminBagIntake,
} from "@/lib/marketplace/admin-api";
import { formatPrice } from "@/lib/marketplace/catalog";
import { formatVietnamDate, vietnamDateTime } from "@/lib/marketplace/checkout";

const storeCategory = z.enum(["rice", "bakery", "fresh"]);
const storeSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  address: z.string(),
  category: z.string(),
});
const bagSchema = z.object({
  id: z.string().uuid(),
  store_id: z.string().uuid(),
  title: z.string(),
  stock: z.number().int().nonnegative(),
  rescue_price: z.number().int().nonnegative(),
  active_date: z.string(),
  availability: z.string().optional(),
  pickupStartsAt: z.string().nullable().optional(),
});
type Store = z.infer<typeof storeSchema>;
type Bag = z.infer<typeof bagSchema>;
type StockIntent = { delta: number; reason: string; idempotencyKey: string };

interface StockDraftState {
  bagId: string;
  delta: number;
  reason: string;
  error: string | null;
}

const inputClass =
  "h-10 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-[#173F35] focus:ring-2 focus:ring-[#173F35]/15 focus:outline-hidden";
const secondaryBtnClass =
  "inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-800 transition-colors hover:border-[#173F35] hover:text-[#173F35] disabled:cursor-not-allowed disabled:opacity-50";
const primaryBtnClass =
  "inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#173F35] px-3.5 py-1.5 text-xs font-bold text-white transition-colors hover:bg-[#123129] disabled:cursor-not-allowed disabled:opacity-50";

async function catalog<T>(kind: "bags" | "stores", schema: z.ZodType<T>, signal: AbortSignal) {
  const data: T[] = [];
  const pageSchema = z.object({ items: z.array(schema).max(50) });
  for (let offset = 0; offset < 10000; offset += 50) {
    const response = await fetch(`/api/v2/catalog/${kind}?limit=50&offset=${offset}`, {
      credentials: "same-origin",
      cache: "no-store",
      signal,
    });
    if (!response.ok) throw new Error("CATALOG_FAILED");
    const page = pageSchema.parse(await response.json()).items;
    data.push(...page);
    if (page.length < 50) return data;
  }
  throw new Error("CATALOG_LIMIT");
}

function categoryLabel(cat: string): string {
  if (cat === "rice") return "Bữa tối";
  if (cat === "bakery") return "Tiệm bánh";
  if (cat === "fresh") return "Món chay & Thực phẩm tươi";
  return cat;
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
      className: "border-[#DED2BE] bg-[#F7F1E5] text-[#173F35]",
    };
  }
  return {
    label: "Đang mở nhận đặt",
    className: "border-emerald-200 bg-emerald-50 text-emerald-800",
  };
}

export function AdminInventory({
  section,
  onRotate,
  onRevoke,
}: {
  section: "bags" | "stores";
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
  const [pending, setPending] = useState<Record<string, StockIntent>>({});
  const [stockDraft, setStockDraft] = useState<StockDraftState | null>(null);
  const [closeConfirmBagId, setCloseConfirmBagId] = useState<string | null>(null);
  const [publishId, setPublishId] = useState<string>();
  const [editStoreId, setEditStoreId] = useState<string>();
  const [reload, setReload] = useState(0);
  const draftId = useRef<string | undefined>(undefined);
  const locked = useRef(false);
  const refresh = () => setReload((value) => value + 1);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void Promise.all([
      catalog("stores", storeSchema, controller.signal),
      catalog("bags", bagSchema, controller.signal),
    ])
      .then(([nextStores, nextBags]) => {
        if (controller.signal.aborted) return;
        setStores(nextStores);
        setBags(nextBags);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("Không tải được danh mục vận hành.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [reload]);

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

  function openStockAdjustment(bag: Bag, initialDelta: number) {
    setCloseConfirmBagId(null);
    setPublishId(undefined);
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
    } else {
      setIsErrorMessage(true);
      setMessage(
        result.status === 404 ? "Tính năng quản lý tồn kho hiện chưa bật." : result.message
      );
      if (result.status === 409 || result.data?.replayed) {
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
      setEditStoreId(undefined);
      setIsErrorMessage(false);
      setMessage("Đã lưu thông tin cửa hàng.");
      refresh();
    });
  }

  function createDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formEl = event.currentTarget;
    const data = new FormData(formEl);
    void operation(async () => {
      draftId.current ??= crypto.randomUUID();
      const result = await createAdminBag({
        id: draftId.current,
        storeId: String(data.get("store")),
        title: String(data.get("title")).trim(),
        minimumValueVnd: Number(data.get("value")),
        unitPriceVnd: Number(data.get("price")),
        stock: Number(data.get("stock")),
        pickupDate: String(data.get("date")),
      });
      if (result.ok) {
        draftId.current = undefined;
        formEl.reset();
        setIsErrorMessage(false);
        setMessage("Đã tạo túi nháp.");
        refresh();
      } else {
        setIsErrorMessage(true);
        setMessage(result.message);
      }
    });
  }

  function publish(event: FormEvent<HTMLFormElement>, bag: Bag) {
    event.preventDefault();
    const time = new FormData(event.currentTarget);
    void operation(async () => {
      const start = new Date(String(time.get("start")) + "+07:00");
      const end = new Date(String(time.get("end")) + "+07:00");
      if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) {
        setIsErrorMessage(true);
        setMessage("Giờ nhận không hợp lệ. Giờ kết thúc phải sau giờ bắt đầu.");
        return;
      }
      const result = await publishAdminBag(bag.id, {
        pickupStartsAt: start.toISOString(),
        pickupEndsAt: end.toISOString(),
      });
      if (result.ok) {
        setPublishId(undefined);
        setIsErrorMessage(false);
        setMessage("Đã công bố lịch nhận.");
        refresh();
      } else {
        setIsErrorMessage(true);
        setMessage(result.message);
      }
    });
  }

  function executeIntakeTransition(bagId: string, state: "open" | "paused" | "closed") {
    void operation(async () => {
      const result = await setAdminBagIntake(bagId, state);
      setCloseConfirmBagId(null);
      if (result.ok) {
        setIsErrorMessage(false);
        setMessage("Đã cập nhật nhận đặt.");
        refresh();
      } else {
        setIsErrorMessage(true);
        setMessage(result.message);
      }
    });
  }

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-bold text-[#173F35] md:text-3xl">
            {section === "bags" ? "Quản lý túi và tồn kho" : "Cửa hàng đối tác"}
          </h1>
          <p className="mt-1 text-xs text-stone-600">
            {section === "bags"
              ? "Điều chỉnh tồn kho có kiểm toán, công bố lịch nhận và điều tiết trạng thái nhận đặt."
              : "Cập nhật thông tin cửa hàng và quản lý mã PIN xác minh tại quầy thu ngân."}
          </p>
        </div>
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

      {loading && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-2xl border border-stone-200 bg-white p-5 text-sm text-stone-600"
        >
          <RefreshCw size={16} className="animate-spin text-[#173F35]" aria-hidden="true" />
          <span>Đang tải dữ liệu…</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2.5 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          <AlertCircle size={16} className="shrink-0 text-red-600" aria-hidden="true" />
          <span>{error}</span>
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
          STORES MANAGEMENT SECTION
          ===================================================================== */}
      {!loading && !error && section === "stores" && (
        <div className="space-y-3.5">
          {stores.length === 0 ? (
            <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
              Chưa có cửa hàng đối tác nào trong danh mục.
            </div>
          ) : (
            stores.map((store) => (
              <article
                key={store.id}
                className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-2xs"
              >
                <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StoreIcon size={16} className="text-[#173F35]" aria-hidden="true" />
                      <h2 className="font-serif text-lg font-bold text-[#173F35]">{store.name}</h2>
                      <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-[11px] font-medium text-stone-700">
                        {categoryLabel(store.category)}
                      </span>
                    </div>
                    <p className="text-xs text-stone-600">{store.address}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className={secondaryBtnClass}
                      disabled={busy}
                      onClick={() =>
                        setEditStoreId(editStoreId === store.id ? undefined : store.id)
                      }
                    >
                      <Edit3 size={13} aria-hidden="true" />
                      <span>Sửa thông tin</span>
                    </button>
                    <button
                      type="button"
                      className={primaryBtnClass}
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
            ))
          )}
        </div>
      )}

      {/* =====================================================================
          BAGS & INVENTORY MANAGEMENT SECTION
          ===================================================================== */}
      {!loading && !error && section === "bags" && (
        <div className="space-y-4">
          <details className="group rounded-2xl border border-stone-200 bg-white p-5 shadow-2xs">
            <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-bold text-[#173F35]">
              <span className="inline-flex items-center gap-2">
                <Plus size={16} className="text-[#F26A3D]" aria-hidden="true" />
                <span>Thêm túi nháp mới</span>
              </span>
              <span className="text-xs font-medium text-stone-500 group-open:hidden">
                Mở biểu mẫu
              </span>
            </summary>
            <form
              className="mt-4 grid gap-3 border-t border-stone-100 pt-4 text-xs sm:grid-cols-2 lg:grid-cols-3"
              onSubmit={createDraft}
            >
              <label className="space-y-1 font-semibold text-stone-700">
                <span>Cửa hàng</span>
                <select className={inputClass} required name="store" defaultValue="">
                  <option value="">Chọn cửa hàng</option>
                  {stores.map((store) => (
                    <option key={store.id} value={store.id}>
                      {store.name}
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
              <div className="sm:col-span-2 lg:col-span-3">
                <button type="submit" className={primaryBtnClass} disabled={busy}>
                  Lưu túi nháp
                </button>
              </div>
            </form>
          </details>

          {bags.length === 0 ? (
            <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
              Chưa có túi phần ăn nào trong danh mục.
            </div>
          ) : (
            <div className="space-y-3.5">
              {bags.map((bag) => {
                const storeName =
                  stores.find((store) => store.id === bag.store_id)?.name ??
                  "Cửa hàng không còn trong danh mục";
                const badge = bagAvailabilityBadge(bag.availability, bag.stock);
                const pendingRetry = pending[bag.id];
                const isAdjustingThisBag = stockDraft?.bagId === bag.id;
                const projectedStock = isAdjustingThisBag
                  ? Math.max(0, bag.stock + stockDraft.delta)
                  : bag.stock;

                return (
                  <article
                    key={bag.id}
                    className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-2xs"
                  >
                    {/* Row Header: Bag identity, Stock KPI & Operational Status */}
                    <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="font-serif text-lg font-bold text-[#173F35]">
                            {bag.title}
                          </h2>
                          <span
                            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.className}`}
                          >
                            {badge.label}
                          </span>
                        </div>
                        <p className="text-xs text-stone-600">
                          <span className="font-semibold text-stone-800">{storeName}</span> · Ngày{" "}
                          {formatVietnamDate(bag.active_date) || bag.active_date}
                          {bag.pickupStartsAt
                            ? ` · Mở nhận: ${vietnamDateTime.format(new Date(bag.pickupStartsAt))}`
                            : ""}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-4 border-t border-stone-100 pt-3 lg:border-t-0 lg:pt-0">
                        <div className="min-w-[96px]">
                          <div className="text-[11px] font-semibold tracking-wider text-stone-500 uppercase">
                            Tồn hiện tại
                          </div>
                          <div className="font-serif text-xl font-bold text-[#173F35] tabular-nums">
                            {bag.stock} phần
                          </div>
                        </div>
                        <div className="min-w-[110px]">
                          <div className="text-[11px] font-semibold tracking-wider text-stone-500 uppercase">
                            Thu tại quầy
                          </div>
                          <div className="font-serif text-xl font-bold text-[#F26A3D] tabular-nums">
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
                            onClick={() => {
                              setStockDraft(null);
                              setCloseConfirmBagId(null);
                              setPublishId(publishId === bag.id ? undefined : bag.id);
                            }}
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
                            setPublishId(undefined);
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
                        className="space-y-3.5 rounded-xl border border-[#173F35]/20 bg-[#F7F1E5]/70 p-4 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-[#173F35]">
                            Điều chỉnh tồn kho có kiểm toán
                          </span>
                          <div className="flex flex-wrap items-center gap-3 text-xs">
                            <span className="text-stone-600">
                              Tồn hiện tại: <strong>{bag.stock} phần</strong>
                            </span>
                            <span className="text-stone-400">→</span>
                            <span className="rounded-full bg-[#173F35] px-2.5 py-0.5 font-bold text-white tabular-nums">
                              Dự kiến: {projectedStock} phần (
                              {stockDraft.delta > 0 ? `+${stockDraft.delta}` : stockDraft.delta})
                            </span>
                          </div>
                        </div>

                        <div className="grid gap-3 sm:grid-cols-[auto_1fr] sm:items-end">
                          <div className="space-y-1">
                            <span className="block font-semibold text-stone-700">
                              Mức thay đổi
                            </span>
                            <div className="inline-flex items-center rounded-xl border border-stone-300 bg-white p-1">
                              <button
                                type="button"
                                disabled={busy || bag.stock + stockDraft.delta - 1 < 0}
                                onClick={() => {
                                  const next = stockDraft.delta - 1 === 0 ? -1 : stockDraft.delta - 1;
                                  if (bag.stock + next >= 0) {
                                    setStockDraft({ ...stockDraft, delta: next, error: null });
                                  }
                                }}
                                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-stone-700 hover:bg-stone-100 disabled:opacity-40"
                                aria-label="Giảm mức thay đổi"
                              >
                                <Minus size={14} />
                              </button>
                              <span className="min-w-[52px] text-center font-mono text-sm font-bold text-[#173F35] tabular-nums">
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

                    {/* Inline Schedule Publish Form */}
                    {publishId === bag.id && (
                      <form
                        onSubmit={(event) => publish(event, bag)}
                        className="grid gap-3 rounded-xl border border-stone-200 bg-stone-50 p-4 text-xs sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto] lg:items-end"
                      >
                        <label className="space-y-1 font-semibold text-stone-700">
                          <span>Bắt đầu nhận tại quán (giờ Việt Nam)</span>
                          <input
                            required
                            name="start"
                            type="datetime-local"
                            className={inputClass}
                          />
                        </label>
                        <label className="space-y-1 font-semibold text-stone-700">
                          <span>Kết thúc nhận tại quán (giờ Việt Nam)</span>
                          <input required name="end" type="datetime-local" className={inputClass} />
                        </label>
                        <div className="flex items-center gap-2">
                          <button type="submit" className={primaryBtnClass} disabled={busy}>
                            Lưu lịch
                          </button>
                          <button
                            type="button"
                            className={secondaryBtnClass}
                            disabled={busy}
                            onClick={() => setPublishId(undefined)}
                          >
                            Hủy
                          </button>
                        </div>
                      </form>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
