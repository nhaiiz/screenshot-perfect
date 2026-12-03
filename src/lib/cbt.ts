import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let client: SupabaseClient | undefined;
export function db() {
  if (import.meta.env["VITE_DEMO_MODE"] === "true") {
    throw new Error("Direct Supabase fallback is disabled in isolated Demo Mode.");
  }
  if (!client) client = createClient(
    import.meta.env.VITE_SUPABASE_URL || 'https://avyotdmwfxwqnjtplxuj.supabase.co',
    import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_cJCVuRkFUeKWfANxTjIMbA_7769rL3a',
  );
  return client;
}
export interface Store { id: string; slug: string; name: string; category: string; distance_km: number; address: string; emoji: string; allergens: string; trust_badge: string; rating: number; review_count: number; staff_pin?: string }
export interface Bag { id: string; store_id: string; title: string; original_price: number; min_value: number; rescue_price: number; stock: number; pickup_window: string; opens_at: string; closes_at: string; active_date: string }
export interface Order { id: string; store_id: string; bag_id: string; pickup_code: string; code?: string; ref_code: string; customer_phone: string; gross_amount: number; merchant_payable: number; net_revenue: number; status: string; settled: boolean; created_at: string; hold_until?: string; expires_at?: string; rating?: number; qty?: number }
export interface BagRequest { id: string; store_id: string; title: string; min_value: number; rescue_price: number; qty: number; allergens?: string; status: string; reject_reason?: string }
export interface Dashboard { store: Store; bags: Bag[]; orders: Order[]; requests: BagRequest[] }
export const money = (n: number) => Math.round(n || 0).toLocaleString('vi-VN') + 'đ';
export const today = (date = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
export const clock = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); return [Math.floor(s / 3600), Math.floor(s % 3600 / 60), s % 60].map(n => String(n).padStart(2, '0')).join(':'); };
export const orderCode = (o: Order) => o.pickup_code || o.code || o.ref_code?.replace(/^.*-/, '') || '—';
export const isPaid = (o: Order) => ['paid', 'delivered'].includes(o.status);
export const ledger = (orders: Order[]) => { const gross = orders.filter(isPaid).reduce((sum, o) => sum + Number(o.gross_amount), 0); return { gross, merchant: gross * .75, revenue: gross * .25 }; };
export const canReserve = (b: Bag, now: number) => b.stock > 0 && now >= Date.parse(b.opens_at) && now < Date.parse(b.closes_at) && b.active_date === today(new Date(now));
export const holdEnd = (o: Order) => Date.parse(o.hold_until || o.expires_at || '') || Date.parse(o.created_at) + 300000;
export const bank = import.meta.env.VITE_VIETQR_BANK || 'BIDV';
export const account = import.meta.env.VITE_VIETQR_ACCOUNT || '5901096234';
export const accountName = import.meta.env.VITE_VIETQR_NAME || 'TRUONG NAM HAI';
export const qrUrl = (o: Order) => {
  if (import.meta.env["VITE_DEMO_MODE"] === "true") {
    return `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><rect width="160" height="160" fill="#fffcf7"/><text x="80" y="84" text-anchor="middle" font-size="12" fill="#1f1a17">DEMO QR ${o.pickup_code || o.id}</text></svg>`)}`;
  }
  return `https://img.vietqr.io/image/${bank}-${account}-compact2.png?amount=${o.gross_amount}&addInfo=${encodeURIComponent(o.ref_code)}&accountName=${encodeURIComponent(accountName)}`;
};
export async function rpc<T>(name: string, params: Record<string, unknown>): Promise<T> { const { data, error } = await db().rpc(name, params); if (error) throw error; return data as T; }
export function readSaved<T>(key: string, fallback: T): T { try { return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback; } catch { return fallback; } }
export function save(key: string, value: unknown) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Storage may be unavailable in private browsing. */ } }
export function csv(orders: Order[], stores: Store[]) {
  const columns = ['ref_code', 'store', 'customer_phone', 'gross_amount', 'merchant_payable', 'net_revenue', 'status', 'settled', 'created_at'];
  const safe = (v: unknown) => { let text = String(v ?? ''); if (/^[=+@\-\t\r]/.test(text)) text = "'" + text; return '"' + text.replaceAll('"', '""') + '"'; };
  return '\uFEFF' + [columns.join(','), ...orders.map(o => [o.ref_code, stores.find(s => s.id === o.store_id)?.name, o.customer_phone, o.gross_amount, o.merchant_payable ?? o.gross_amount * .75, o.net_revenue ?? o.gross_amount * .25, o.status, o.settled, o.created_at].map(safe).join(','))].join('\r\n');
}
export function download(content: Blob, filename: string) { const url = URL.createObjectURL(content); const a = document.createElement('a'); a.href = url; a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
export function meta(title: string, description: string) { return { meta: [{ title: `${title} — Vừa Ngon Vừa Hời` }, { name: 'description', content: description }, { property: 'og:title', content: `${title} — Vừa Ngon Vừa Hời` }, { property: 'og:description', content: description }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' }] }; }