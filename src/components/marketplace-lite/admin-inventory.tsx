import { useEffect, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import {
  adjustAdminBagStock, createAdminBag, editAdminStore, publishAdminBag, setAdminBagIntake,
} from "@/lib/marketplace/admin-api";
import { formatPrice } from "@/lib/marketplace/catalog";
import { vietnamDateTime } from "@/lib/marketplace/checkout";

const storeCategory = z.enum(["rice", "bakery", "fresh"]);
const storeSchema = z.object({ id: z.string().uuid(), name: z.string(), address: z.string(), category: z.string() });
const bagSchema = z.object({
  id: z.string().uuid(), store_id: z.string().uuid(), title: z.string(),
  stock: z.number().int().nonnegative(), rescue_price: z.number().int().nonnegative(), active_date: z.string(),
  availability: z.string().optional(), pickupStartsAt: z.string().nullable().optional(),
});
type Store = z.infer<typeof storeSchema>;
type Bag = z.infer<typeof bagSchema>;
type StockIntent = { delta: number; reason: string; idempotencyKey: string };
const inputClass = "rounded-lg border border-stone-300 p-2";
const buttonClass = "rounded-lg border border-[#173F35] px-3 py-1.5 text-sm font-semibold disabled:opacity-50";

async function catalog<T>(kind: "bags" | "stores", schema: z.ZodType<T>, signal: AbortSignal) {
  const data: T[] = [];
  const pageSchema = z.object({ items: z.array(schema).max(50) });
  for (let offset = 0; offset < 10000; offset += 50) {
    const response = await fetch(`/api/v2/catalog/${kind}?limit=50&offset=${offset}`, {
      credentials: "same-origin", cache: "no-store", signal,
    });
    if (!response.ok) throw new Error("CATALOG_FAILED");
    const page = pageSchema.parse(await response.json()).items;
    data.push(...page);
    if (page.length < 50) return data;
  }
  throw new Error("CATALOG_LIMIT");
}

export function AdminInventory({
  section, onRotate, onRevoke,
}: { section: "bags" | "stores"; onRotate: (store: Store) => void; onRevoke: (store: Store) => void }) {
  const [stores, setStores] = useState<Store[]>([]);
  const [bags, setBags] = useState<Bag[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Record<string, StockIntent>>({});
  const [publishId, setPublishId] = useState<string>();
  const [editStoreId, setEditStoreId] = useState<string>();
  const [reload, setReload] = useState(0);
  const draftId = useRef<string | undefined>(undefined);
  const locked = useRef(false);
  const refresh = () => setReload(value => value + 1);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void Promise.all([catalog("stores", storeSchema, controller.signal), catalog("bags", bagSchema, controller.signal)])
      .then(([nextStores, nextBags]) => {
        if (controller.signal.aborted) return;
        setStores(nextStores);
        setBags(nextBags);
      }).catch(() => {
        if (!controller.signal.aborted) setError("Không tải được danh mục vận hành.");
      }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [reload]);

  async function operation(run: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setMessage("");
    try { await run(); }
    catch { setMessage("Không xác định được kết quả. Kiểm tra dữ liệu trước khi tiếp tục."); }
    finally { locked.current = false; setBusy(false); }
  }

  async function stock(bag: Bag, delta: number) {
    const retry = pending[bag.id];
    const reason = retry?.reason ?? window.prompt("Nhập lý do điều chỉnh tồn kho");
    if (!reason?.trim()) return;
    const intent = retry ?? { delta, reason: reason.trim(), idempotencyKey: crypto.randomUUID() };
    setPending(current => ({ ...current, [bag.id]: intent }));
    const result = await adjustAdminBagStock(bag.id, intent);
    if (result.ok || (result.status >= 400 && result.status < 500 && ![408, 429].includes(result.status))) {
      setPending(current => {
        const next = { ...current };
        delete next[bag.id];
        return next;
      });
    }
    if (result.ok) {
      setMessage("Đã ghi nhận điều chỉnh. Đang tải lại tồn kho.");
      refresh();
    } else {
      setMessage(result.status === 404 ? "Tính năng quản lý tồn kho hiện chưa bật." : result.message);
      if (result.status === 409) refresh();
    }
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
        setMessage(result.status === 404 ? "Tính năng sửa cửa hàng hiện chưa bật." : result.message);
        return;
      }
      setEditStoreId(undefined);
      setMessage("Đã lưu thông tin cửa hàng.");
      refresh();
    });
  }

  function createDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void operation(async () => {
      draftId.current ??= crypto.randomUUID();
      const result = await createAdminBag({
        id: draftId.current, storeId: String(data.get("store")), title: String(data.get("title")).trim(),
        minimumValueVnd: Number(data.get("value")), unitPriceVnd: Number(data.get("price")),
        stock: Number(data.get("stock")), pickupDate: String(data.get("date")),
      });
      if (result.ok) {
        draftId.current = undefined;
        setMessage("Đã tạo túi nháp.");
        refresh();
      } else setMessage(result.message);
    });
  }

  function publish(event: FormEvent<HTMLFormElement>, bag: Bag) {
    event.preventDefault();
    const time = new FormData(event.currentTarget);
    void operation(async () => {
      const start = new Date(String(time.get("start")) + "+07:00");
      const end = new Date(String(time.get("end")) + "+07:00");
      if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) {
        setMessage("Giờ nhận không hợp lệ.");
        return;
      }
      const result = await publishAdminBag(bag.id, { pickupStartsAt: start.toISOString(), pickupEndsAt: end.toISOString() });
      if (result.ok) {
        setPublishId(undefined);
        setMessage("Đã công bố lịch nhận.");
        refresh();
      } else setMessage(result.message);
    });
  }

  return <section className="space-y-4">
    <div className="flex items-center justify-between gap-3">
      <h1 className="font-serif text-2xl font-bold text-[#173F35]">{section === "bags" ? "Quản lý túi và tồn kho" : "Cửa hàng đối tác"}</h1>
      <button type="button" className={buttonClass} disabled={busy || loading} onClick={refresh}>Làm mới</button>
    </div>
    {loading && <p role="status">Đang tải dữ liệu…</p>}
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    {!loading && !error && section === "stores" && (
      stores.length === 0 ? <p>Chưa có cửa hàng.</p> : stores.map(store =>
        <article key={store.id} className="space-y-2 rounded-xl border border-stone-200 bg-white p-4">
          <h2 className="font-semibold">{store.name}</h2><p>{store.address}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonClass} disabled={busy} onClick={() => setEditStoreId(store.id)}>Sửa thông tin</button>
            <button type="button" className={buttonClass} onClick={() => onRotate(store)}>Phát hành PIN</button>
            <button type="button" className={buttonClass} onClick={() => onRevoke(store)}>Thu hồi PIN</button>
          </div>
          {editStoreId === store.id && <form onSubmit={event => updateStore(event, store)} className="flex flex-wrap gap-2">
            <label>Tên cửa hàng <input className={inputClass} name="name" required defaultValue={store.name} /></label>
            <label>Địa chỉ <input className={inputClass} name="address" required defaultValue={store.address} /></label>
            <label>Danh mục <select className={inputClass} name="category" required defaultValue={storeCategory.safeParse(store.category).success ? store.category : ""}>
              <option value="">Chọn danh mục</option><option value="rice">Bữa tối</option>
              <option value="bakery">Bánh</option><option value="fresh">Món chay</option>
            </select></label>
            <button className={buttonClass} disabled={busy}>Lưu cửa hàng</button>
            <button className={buttonClass} type="button" disabled={busy} onClick={() => setEditStoreId(undefined)}>Hủy</button>
          </form>}
        </article>)
    )}
    {!loading && !error && section === "bags" && <>
      <details className="rounded-xl border border-stone-200 bg-white p-4">
        <summary className="font-semibold">Thêm túi nháp</summary>
        <form className="mt-3 grid gap-2 sm:grid-cols-2" onSubmit={createDraft}>
          <label>Cửa hàng<select className={inputClass} required name="store" defaultValue="">
            <option value="">Chọn cửa hàng</option>{stores.map(store => <option key={store.id} value={store.id}>{store.name}</option>)}
          </select></label>
          <label>Tên túi <input required name="title" className={inputClass} /></label>
          <label>Giá trị tối thiểu <input required name="value" min={0} type="number" className={inputClass} /></label>
          <label>Giá tại cửa hàng <input required name="price" min={0} type="number" className={inputClass} /></label>
          <label>Tồn <input required name="stock" min={0} type="number" className={inputClass} /></label>
          <label>Ngày nhận <input required name="date" type="date" className={inputClass} /></label>
          <button className={buttonClass} disabled={busy}>Lưu túi nháp</button>
        </form>
      </details>
      {bags.length === 0 && <p>Chưa có túi.</p>}
      {bags.map(bag => <article key={bag.id} className="space-y-2 rounded-xl border border-stone-200 bg-white p-4">
        <h2 className="font-semibold">{bag.title}</h2>
        <p>{stores.find(store => store.id === bag.store_id)?.name ?? "Cửa hàng không còn trong danh mục"}</p>
        <p>Còn {bag.stock} phần · {formatPrice(bag.rescue_price)} · {bag.active_date}</p>
        {bag.pickupStartsAt && <p>Giờ nhận: {vietnamDateTime.format(new Date(bag.pickupStartsAt))}</p>}
        <div className="flex flex-wrap gap-2">
          {pending[bag.id] ? <button type="button" className={buttonClass} disabled={busy}
            onClick={() => void operation(() => stock(bag, 0))}>Thử lại điều chỉnh đã lưu</button> : <>
            <button type="button" className={buttonClass} disabled={busy || bag.stock === 0}
              onClick={() => void operation(() => stock(bag, -1))}>Giảm tồn</button>
            <button type="button" className={buttonClass} disabled={busy}
              onClick={() => void operation(() => stock(bag, 1))}>Tăng tồn</button>
          </>}
          {(!bag.availability || bag.availability === "not_scheduled") && <button type="button" className={buttonClass}
            disabled={busy} onClick={() => setPublishId(bag.id)}>Công bố lịch nhận</button>}
          {([["paused", "Tạm dừng"], ["open", "Mở lại"], ["closed", "Đóng nhận đặt"]] as const).map(([state, label]) =>
            <button type="button" className={buttonClass} key={state} disabled={busy || bag.availability === "not_scheduled"}
              onClick={() => void operation(async () => {
                if (state === "closed" && !window.confirm("Đóng nhận đặt cho túi này?")) return;
                const result = await setAdminBagIntake(bag.id, state);
                if (result.ok) { setMessage("Đã cập nhật nhận đặt."); refresh(); }
                else setMessage(result.message);
              })}>{label}</button>)}
        </div>
        {publishId === bag.id && <form onSubmit={event => publish(event, bag)} className="flex flex-wrap gap-2">
          <label>Bắt đầu (giờ Việt Nam) <input required name="start" type="datetime-local" className={inputClass} /></label>
          <label>Kết thúc (giờ Việt Nam) <input required name="end" type="datetime-local" className={inputClass} /></label>
          <button className={buttonClass} disabled={busy}>Lưu lịch</button>
        </form>}
      </article>)}
    </>}
  </section>;
}
