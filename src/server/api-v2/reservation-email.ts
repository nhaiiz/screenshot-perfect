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
  pickupStartsAt: date,
  pickupEndsAt: date,
}).strict();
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

function message(job: Job, origin: string, from: string) {
  const link = new URL("/my-reservations", origin);
  link.hash = new URLSearchParams({ reservation: job.reservationId }).toString();
  return {
    from: "Vừa Ngon Vừa Hời <" + from + ">",
    to: [job.to],
    subject: "Vừa Ngon Vừa Hời | Xác nhận giữ túi",
    text: [
      "Bạn đã giữ túi thành công!",
      `${job.bagTitle} × ${job.quantity}`,
      `Cửa hàng: ${job.storeName}`,
      `Địa chỉ: ${job.pickupAddress}`,
      `Giờ nhận (giờ Việt Nam): ${vietnamTime.format(new Date(job.pickupStartsAt))} – ${vietnamTime.format(new Date(job.pickupEndsAt))}`,
      `Giá đã chốt: ${currency.format(job.totalVnd)}`,
      "Thanh toán tại cửa hàng.",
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

export async function dispatchReservationConfirmations(env: ServerEnvironment, transport: Transport) {
  if (env["BFF_RESERVATION_EMAIL_ENABLED"] !== "true") return;
  const config = validateConfig(env);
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

  for (let i = 0; i < 5; i++) {
    const job = claimSchema.parse(await rpc("claim_reservation_confirmation_v1", {}));
    if (!job) return;
    if ("skipped" in job) continue;
    const delivery = await deliver(transport, job, providerKey, message(job, config.appOrigin, from));
    if (await rpc("finish_reservation_confirmation_v1", {
      p_id: job.reservationId,
      p_lease: job.lease,
      p_result: delivery.result,
      p_provider_id: delivery.providerId,
    }) !== true) throw new Error("EMAIL_LEASE_CHANGED");
  }
}
