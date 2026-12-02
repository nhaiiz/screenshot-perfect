import { z } from "zod";
import { validateConfig, type ServerEnvironment } from "./config";
import { readJson, upstream, type Transport } from "./transport";

const resendEndpoint = "https://api.resend.com/emails";
const uuid = z.string().uuid();
const date = z.string().datetime({ offset: true });
const jobSchema = z.object({
  reservationId: uuid,
  lease: uuid,
  to: z.string().email().max(254),
  bagTitle: z.string(),
  storeName: z.string(),
  pickupAddress: z.string(),
  quantity: z.number().int().min(1).max(3),
  totalVnd: z.number().int().nonnegative(),
  rewardDiscountVnd: z.number().int().min(1).max(39_000).optional(),
  customerPayableVnd: z.literal(0).optional(),
  pickupStartsAt: date,
  pickupEndsAt: date,
}).strict().refine((job) => job.rewardDiscountVnd === undefined
  ? job.customerPayableVnd === undefined
  : job.customerPayableVnd === 0 && job.quantity === 1 && job.rewardDiscountVnd === job.totalVnd);
const claimSchema = z.union([jobSchema, z.object({ skipped: z.literal(true) }).strict(), z.null()]);
const providerReceipt = z.object({ id: uuid });
const providerError = z.object({ name: z.string() });
const vietnamTime = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  dateStyle: "short",
  timeStyle: "short",
});
const currency = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });

type Job = z.infer<typeof jobSchema>;
type Delivery =
  | { result: "sent"; providerId: string }
  | { result: "retry" | "failed"; providerId: null };

function escapeHtml(value: string) {
  const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return value.replace(/[&<>"']/g, char => entities[char]!);
}

function message(job: Job, origin: string, from: string) {
  const link = new URL("/my-reservations", origin);
  link.hash = new URLSearchParams({ reservation: job.reservationId }).toString();
  const schedule = `${vietnamTime.format(new Date(job.pickupStartsAt))} – ${vietnamTime.format(new Date(job.pickupEndsAt))}`;
  const price = currency.format(job.totalVnd);
  const reward = job.rewardDiscountVnd !== undefined;
  const discount = currency.format(job.rewardDiscountVnd ?? 0);
  const payable = currency.format(job.customerPayableVnd ?? job.totalVnd);
  const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;background:#f7f1e5;color:#173f35">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f1e5"><tr><td align="center" style="padding:24px 16px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;border:1px solid #c9ad76;background:#fffaf0">
      <tr><td style="padding:24px;background:#173f35;color:#f5e1b8;font:18px Georgia,serif">Vừa Ngon Vừa Hời · The Dinner Edition</td></tr>
      <tr><td style="padding:24px;font:16px/1.6 Arial,sans-serif">
        <h1 style="margin:0 0 16px;font:28px Georgia,serif">Bạn đã giữ túi thành công</h1>
        <p><strong>${escapeHtml(job.bagTitle)} × ${job.quantity}</strong><br>${escapeHtml(job.storeName)}<br>${escapeHtml(job.pickupAddress)}</p>
        <p>Giờ nhận (giờ Việt Nam)<br><strong>${escapeHtml(schedule)}</strong></p>
        <p>Giá đã chốt <strong>${escapeHtml(price)}</strong><br>${reward
          ? 'Giảm Golden Ticket: ' + escapeHtml(discount) + '<br>Phải trả tại cửa hàng: <strong>' + escapeHtml(payable) + '</strong>'
          : "Thanh toán tại cửa hàng."}</p>
        <p><a href="${escapeHtml(link.href)}" style="display:inline-block;background:#173f35;color:#fffaf0;padding:12px 18px;text-decoration:none">Mở Dinner Ticket</a></p>
        <p style="font-size:14px">Đăng nhập bằng email dùng để giữ túi.</p>
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`;
  return {
    html,
    from: "Vừa Ngon Vừa Hời <" + from + ">",
    to: [job.to],
    subject: "Vừa Ngon Vừa Hời | Xác nhận giữ túi",
    text: [
      "Bạn đã giữ túi thành công!",
      `${job.bagTitle} × ${job.quantity}`,
      `Cửa hàng: ${job.storeName}`,
      `Địa chỉ: ${job.pickupAddress}`,
      `Giờ nhận (giờ Việt Nam): ${schedule}`,
      `Giá đã chốt: ${price}`,
      ...(reward ? ["Giảm Golden Ticket: " + discount, "Phải trả tại cửa hàng: " + payable]
        : ["Thanh toán tại cửa hàng."]),
      `Đăng nhập để mở Dinner Ticket: ${link.href}`,
    ].join("\n"),
  };
}

async function deliver(
  transport: Transport,
  job: Job,
  providerKey: string,
  payload: ReturnType<typeof message>,
): Promise<Delivery> {
  try {
    return await upstream(
      transport,
      resendEndpoint,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${providerKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": `reservation-confirmation/${job.reservationId}`,
        },
        body: JSON.stringify(payload),
      },
      "EMAIL_UNAVAILABLE",
      async (response, signal): Promise<Delivery> => {
        if (response.ok) {
          const receipt = providerReceipt.parse(await readJson(response, 8192, signal));
          return { result: "sent", providerId: receipt.id };
        }
        if (response.status >= 500 || response.status === 429 || response.status === 408) {
          return { result: "retry", providerId: null };
        }
        if (response.status === 409) {
          const body = providerError.safeParse(await readJson(response, 8192, signal));
          if (body.success && body.data.name === "concurrent_idempotent_requests") {
            return { result: "retry", providerId: null };
          }
        }
        return { result: "failed", providerId: null };
      },
    );
  } catch {
    // An ambiguous response is retried with the same provider idempotency key.
    return { result: "retry", providerId: null };
  }
}

export async function dispatchReservationConfirmations(
  env: ServerEnvironment,
  transport: Transport,
  test?: { reservationId: string; recipient: string },
): Promise<"sent" | "retry" | "failed" | undefined> {
  if (env["BFF_RESERVATION_EMAIL_ENABLED"] !== "true") return;
  const config = validateConfig(env);
  const notBefore = z.string().datetime().parse(env["BFF_RESERVATION_EMAIL_NOT_BEFORE"]);
  const only = test ? uuid.parse(test.reservationId) : null;
  const recipient = test ? z.string().email().parse(test.recipient).toLowerCase() : null;
  const dbKey = z.string().regex(/^sb_secret_[A-Za-z0-9_-]+$/).parse(env["BFF_EMAIL_SUPABASE_SECRET_KEY"]);
  const providerKey = z.string().regex(/^re_[A-Za-z0-9_-]+$/).parse(env["BFF_RESEND_API_KEY"]);
  const from = z.string().email().regex(/^[a-zA-Z0-9._+-]+@mail\.vuangonvuahoi\.id\.vn$/)
    .parse(env["BFF_RESERVATION_EMAIL_FROM"]);

  async function rpc(name: string, params: Record<string, unknown>): Promise<unknown> {
    return upstream(
      transport,
      `${config.supabaseUrl}/rest/v1/rpc/${name}`,
      {
        method: "POST",
        headers: { apikey: dbKey, "Content-Type": "application/json" },
        body: JSON.stringify(params),
      },
      "EMAIL_UNAVAILABLE",
      async (response, signal) => {
        if (!response.ok) throw new Error("EMAIL_RPC_FAILED");
        return readJson(response, 16 * 1024, signal);
      },
    );
  }

  for (let i = 0; i < (test ? 1 : 5); i++) {
    const job = claimSchema.parse(await rpc("claim_reservation_confirmation_v2", {
      p_not_before: notBefore,
      p_only_reservation: only,
    }));
    if (!job) return;
    if ("skipped" in job) continue;
    if (test && (job.reservationId !== only || job.to.toLowerCase() !== recipient)) {
      throw new Error("EMAIL_TEST_SCOPE_MISMATCH");
    }
    const delivery = await deliver(transport, job, providerKey, message(job, config.appOrigin, from));
    if (await rpc("finish_reservation_confirmation_v1", {
      p_id: job.reservationId,
      p_lease: job.lease,
      p_result: delivery.result,
      p_provider_id: delivery.providerId,
    }) !== true) throw new Error("EMAIL_LEASE_CHANGED");
    if (test) return delivery.result;
  }
  return undefined;
}
