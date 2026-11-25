import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { Leaf, Ticket } from "lucide-react";
import { formatPrice } from "@/lib/marketplace/catalog";
import { vietnamDateTime } from "@/lib/marketplace/checkout";
import {
  getCustomerSession, getMyReservations, getReservationDetail, isValidUuid, startCustomerOtp, verifyCustomerOtp,
  type ConfirmedReservationData,
} from "@/lib/marketplace/reservation-api";
import { QrMatrix } from "./qr-matrix";
import "./dinner-ticket.css";

const destinationKey = "vnvh:ticket-destination";
const destinationLifetime = 15 * 60 * 1000;

function readDestination(requested: string | null): string | null {
  const valid = requested && isValidUuid(requested) ? requested : null;
  try {
    if (valid) {
      sessionStorage.setItem(destinationKey, JSON.stringify({ id: valid, expiresAt: Date.now() + destinationLifetime }));
    } else if (requested === null) {
      const saved = JSON.parse(sessionStorage.getItem(destinationKey) ?? "null");
      if (typeof saved?.id === "string" && isValidUuid(saved.id) && saved.expiresAt > Date.now()) {
        return saved.id;
      }
      sessionStorage.removeItem(destinationKey);
    }
  } catch {
    // In-memory destination still works without sessionStorage.
  }
  return valid;
}

function clearDestination() {
  try { sessionStorage.removeItem(destinationKey); } catch { /* Storage can be unavailable. */ }
}

const labels = { confirmed: "Đã giữ túi", cancelled: "Đã hủy", expired: "Đã hết giờ nhận" };

export function MyReservations() {
  const [state, setState] = useState<"loading" | "ready" | "signin" | "error" | "unavailable">("loading");
  const [list, setList] = useState<ConfirmedReservationData[]>([]);
  const [ticket, setTicket] = useState<ConfirmedReservationData | null>(null);
  const [ticketError, setTicketError] = useState("");
  const [ticketLoading, setTicketLoading] = useState(false);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const destination = useRef<string | null>(null);
  const generation = useRef(0);

  async function openTicket(id: string, attempt: number) {
    setTicket(null);
    setTicketError("");
    setTicketLoading(true);
    const result = await getReservationDetail(id);
    if (attempt !== generation.current) return;
    setTicketLoading(false);
    if (result.status === 401) {
      setList([]);
      setOtpSent(false);
      setCode("");
      setState("signin");
    } else if (result.ok && result.reservation?.id === id) {
      clearDestination();
      setTicket(result.reservation);
    } else {
      if (result.status === 404 || result.status === 403) clearDestination();
      setTicketError(result.status === 404 || result.status === 403
        ? "Không tìm thấy vé trong tài khoản này."
        : "Không tải được vé. Bạn có thể chọn lại vé trong danh sách.");
    }
  }

  async function load() {
    const attempt = ++generation.current;
    setTicket(null);
    setTicketLoading(false);
    setState("loading");
    // The history API returns 404 before checking identity when Reservation is disabled.
    const session = await getCustomerSession();
    if (attempt !== generation.current) return;
    if (session.status === 401 || session.session?.authenticated === false) {
      setList([]);
      setOtpSent(false);
      setCode("");
      setState("signin");
      return;
    }
    if (!session.ok || session.session?.authenticated !== true) {
      setState("error");
      return;
    }

    const result = await getMyReservations();
    if (attempt !== generation.current) return;
    if (result.status === 401) {
      setList([]);
      setOtpSent(false);
      setCode("");
      setState("signin");
      return;
    }
    if (!result.ok) {
      setState(result.status === 404 ? "unavailable" : "error");
      return;
    }
    setList(result.reservations);
    setState("ready");
    if (destination.current) await openTicket(destination.current, attempt);
  }

  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const requested = hash.get("reservation");
    destination.current = readDestination(requested);
    if (window.location.hash) history.replaceState(history.state, "", location.pathname + location.search);
    void load();
    return () => { generation.current++; };
  }, []);

  async function authenticate(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (!otpSent) {
        const result = await startCustomerOtp(email.trim());
        if (result.ok) setOtpSent(true);
        else setError(result.message);
      } else {
        const result = await verifyCustomerOtp(email.trim(), code);
        if (result.ok) {
          setCode("");
          await load();
        } else setError(result.message);
      }
    } catch {
      setError("Không thể xác thực lúc này. Vui lòng thử lại.");
    } finally { setBusy(false); }
  }

  return (
    <main className="min-h-screen bg-[#F7F1E5] px-4 py-8 text-[#173F35]">
      <div className="mx-auto max-w-3xl space-y-5">
        <Link to="/" className="inline-flex items-center gap-2 font-serif font-bold"><Leaf size={18} /> Vừa Ngon Vừa Hời</Link>
        <h1 className="font-serif text-3xl">Vé của tôi</h1>
        {state === "loading" && <p role="status">Đang tải vé của bạn…</p>}
        {state === "unavailable" && <p>Bạn đã đăng nhập. Tính năng xem vé hiện chưa mở. Vui lòng quay lại sau.</p>}
        {state === "error" && <p>Không thể kiểm tra phiên đăng nhập hoặc tải lịch sử vé. <button className="underline" onClick={() => void load()}>Thử lại</button></p>}
        {state === "signin" && (
          <form onSubmit={event => void authenticate(event)} className="space-y-3 rounded-2xl bg-white p-5">
            <p>Đăng nhập bằng email đã dùng để giữ túi.</p>
            <label className="block">Email<input type="email" required value={email} readOnly={otpSent} autoComplete="email"
              onChange={event => setEmail(event.target.value)} className="mt-1 block w-full rounded-lg border p-2" /></label>
            {otpSent && <label className="block">Mã 6 chữ số<input required pattern="[0-9]{6}" maxLength={6} inputMode="numeric"
              autoComplete="one-time-code" value={code} onChange={event => setCode(event.target.value)}
              className="mt-1 block w-full rounded-lg border p-2" /></label>}
            {error && <p role="alert">{error}</p>}
            <button disabled={busy} className="rounded-xl bg-[#173F35] px-4 py-2 text-white">{otpSent ? "Xác thực" : "Gửi mã"}</button>
            {otpSent && <button type="button" disabled={busy} className="ml-3 underline" onClick={() => { setOtpSent(false); setCode(""); }}>Đổi email</button>}
          </form>
        )}
        {state === "ready" && <>
          {ticketLoading && <p role="status">Đang mở Dinner Ticket…</p>}
          {ticketError && <p role="alert">{ticketError}</p>}
          {ticket && <article className="space-y-3 rounded-2xl border border-[#173F35]/20 bg-white p-5">
            <h2 className="flex items-center gap-2 font-serif text-2xl"><Ticket /> Dinner Ticket</h2>
            <p>{labels[ticket.status]} · {ticket.quantity} × {ticket.bag_title}</p>
            <p>{ticket.store_name} · {ticket.store_address}</p>
            <p>{vietnamDateTime.format(new Date(ticket.pickup_starts_at))} – {vietnamDateTime.format(new Date(ticket.pickup_ends_at))}</p>
            <p className="font-bold">Thanh toán tại cửa hàng · {formatPrice(ticket.total_price)}</p>
            {ticket.status === "confirmed" && ticket.pickup_code && <p className="font-mono">{ticket.pickup_code}</p>}
            {ticket.status === "confirmed" && ticket.qr_url && <QrMatrix value={ticket.qr_url} size={128} />}
          </article>}
          {list.length === 0 ? <p>Bạn chưa có vé nào.</p> : <ul className="space-y-2">
            {list.map(item => <li key={item.id}>
              <button type="button" className="w-full rounded-xl border border-stone-200 bg-white p-4 text-left"
                onClick={() => { destination.current = item.id; void openTicket(item.id, ++generation.current); }}>
                <span className="block font-semibold">{item.bag_title}</span>
                <span className="text-sm">{item.store_name} · {item.active_date} · {labels[item.status]}</span>
              </button>
            </li>)}
          </ul>}
        </>}
        <Link to="/explore" className="underline">Khám phá túi</Link>
      </div>
    </main>
  );
}
