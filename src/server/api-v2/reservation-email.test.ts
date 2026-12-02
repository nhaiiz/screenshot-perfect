import { describe, expect, it, vi } from "vitest";
import { PRODUCTION_PROJECT_REF } from "./config";
import { dispatchReservationConfirmations } from "./reservation-email";
import type { Transport } from "./transport";

const project = "abcdefghijklmnopqrst";
const supabase = `https://${project}.supabase.co`;
const origin = "https://staging.example.test";
const env = {
  BFF_APP_ENV: "staging",
  BFF_APP_ORIGIN: origin,
  BFF_SUPABASE_URL: supabase,
  BFF_SUPABASE_PROJECT_REF: project,
  BFF_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_synthetic_fixture_only_123456",
  BFF_SESSION_KEY: Buffer.alloc(32, 7).toString("base64url"),
  BFF_TARGET_POLICY: JSON.stringify({
    productionProjectRefs: [PRODUCTION_PROJECT_REF],
    approvedTargets: [{ environment: "staging", origin: supabase, projectRef: project }],
  }),
  BFF_RESERVATION_EMAIL_ENABLED: "true",
  BFF_RESERVATION_EMAIL_NOT_BEFORE: "2026-11-25T09:00:00Z",
  BFF_EMAIL_SUPABASE_SECRET_KEY: "sb_secret_synthetic_email",
  BFF_RESEND_API_KEY: "re_synthetic_fixture",
  BFF_RESERVATION_EMAIL_FROM: "reservations@mail.vuangonvuahoi.id.vn",
};
const job = {
  reservationId: "10000000-0000-4000-8000-000000000001",
  lease: "10000000-0000-4000-8000-000000000002",
  to: "recipient@example.test",
  bagTitle: "Túi thử <img>",
  storeName: "Cửa hàng thử",
  pickupAddress: "Địa chỉ thử",
  quantity: 2,
  totalVnd: 30000,
  pickupStartsAt: "2026-11-25T11:00:00Z",
  pickupEndsAt: "2026-11-25T12:00:00Z",
};
const receipt = "10000000-0000-4000-8000-000000000003";

function fixture(outcomes: (() => Response | Promise<Response>)[], claimedFixture: object = job) {
  let claimed = false;
  const transport = vi.fn<Transport>(async (url, init) => {
    if (url.endsWith("claim_reservation_confirmation_v2")) {
      expect(JSON.parse(String(init.body)).p_not_before).toBe(env.BFF_RESERVATION_EMAIL_NOT_BEFORE);
      expect(new Headers(init.headers).get("apikey")).toBe(env.BFF_EMAIL_SUPABASE_SECRET_KEY);
      expect(new Headers(init.headers).has("Authorization")).toBe(false);
      const claimedJob = claimed ? null : claimedFixture;
      claimed = true;
      return Response.json(claimedJob);
    }
    if (url === "https://api.resend.com/emails") {
      const next = outcomes.shift();
      if (!next) throw Error("UNEXPECTED_PROVIDER_REQUEST");
      return next();
    }
    if (url.endsWith("finish_reservation_confirmation_v1")) {
      return Response.json(true);
    }
    throw Error("UNEXPECTED_ROUTE");
  });
  const calls = () => transport.mock.calls.filter(([url]) => url.includes("api.resend.com"));
  const finish = () => transport.mock.calls
    .filter(([url]) => url.endsWith("finish_reservation_confirmation_v1"))
    .map(([, init]) => JSON.parse(String(init.body)));
  return { transport, calls, finish, makeDue: () => { claimed = false; } };
}

describe("reservation confirmation delivery", () => {
  it("does not call the database without an explicit valid cutover", async () => {
    const transport = vi.fn<Transport>();
    await expect(dispatchReservationConfirmations({ ...env, BFF_RESERVATION_EMAIL_NOT_BEFORE: undefined }, transport))
      .rejects.toThrow();
    expect(transport).not.toHaveBeenCalled();
  });

  it("restricts a smoke send to exactly the approved job and recipient", async () => {
    const mismatch = fixture([]);
    await expect(dispatchReservationConfirmations(env, mismatch.transport, {
      reservationId: job.reservationId, recipient: "wrong@example.test",
    })).rejects.toThrow("EMAIL_TEST_SCOPE_MISMATCH");
    expect(mismatch.calls()).toHaveLength(0);

    const ok = fixture([() => Response.json({ id: receipt })]);
    await dispatchReservationConfirmations(env, ok.transport, {
      reservationId: job.reservationId, recipient: job.to,
    });
    expect(JSON.parse(String(ok.transport.mock.calls[0]?.[1].body)).p_only_reservation).toBe(job.reservationId);
    expect(ok.calls()).toHaveLength(1);
  });
  it("queues no traffic while disabled and retains the Production denylist", async () => {
    const transport = vi.fn<Transport>();
    await dispatchReservationConfirmations({ ...env, BFF_RESERVATION_EMAIL_ENABLED: "false" }, transport);
    await expect(dispatchReservationConfirmations({ ...env, BFF_APP_ENV: "production" }, transport))
      .rejects.toThrow();
    expect(transport).not.toHaveBeenCalled();
  });

  it("sends the authenticated Dinner Ticket link and only acknowledged receipts are marked sent", async () => {
    const test = fixture([() => Response.json({ id: receipt })]);
    await dispatchReservationConfirmations(env, test.transport);
    const init = test.calls()[0]?.[1];
    if (!init) throw new Error("MISSING_PROVIDER_CALL");
    const payload = JSON.parse(String(init.body));
    expect(payload).toMatchObject({ to: [job.to], from: "Vừa Ngon Vừa Hời <" + env.BFF_RESERVATION_EMAIL_FROM + ">" });
    expect(payload.text).toContain(origin + "/my-reservations#reservation=" + job.reservationId);
    expect(payload.text).toContain("Thanh toán tại cửa hàng.");
    expect(payload.text).toContain("18:00");
    expect(payload.html).toContain("Mở Dinner Ticket");
    expect(payload.html).toContain("Thanh toán tại cửa hàng");
    expect(payload.html).toContain("Túi thử &lt;img&gt;");
    expect(payload.html).not.toContain("<img>");
    expect(payload.html).toContain(origin + "/my-reservations#reservation=" + job.reservationId);
    expect(payload.html).not.toContain("/pickup/verify");
    expect(payload.text).not.toMatch(/qr|pickup_code|reportproof/i);
    expect(init.redirect).toBe("manual");
    expect(new Headers(init.headers).get("Idempotency-Key")).toBe("reservation-confirmation/" + job.reservationId);
    expect(test.finish()).toEqual([{
      p_id: job.reservationId, p_lease: job.lease, p_result: "sent", p_provider_id: receipt,
    }]);
    await dispatchReservationConfirmations(env, test.transport);
    expect(test.calls()).toHaveLength(1);
  });

  it("retries an ambiguous send with the identical payload and key", async () => {
    const test = fixture([
      () => { throw new Error("transport fixture"); },
      () => Response.json({ id: receipt }),
    ]);
    const log = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      await dispatchReservationConfirmations(env, test.transport);
      expect(test.finish()[0]).toMatchObject({ p_result: "retry", p_provider_id: null });
      test.makeDue();
      await dispatchReservationConfirmations(env, test.transport);
      const first = test.calls()[0]?.[1];
      const second = test.calls()[1]?.[1];
      if (!first || !second) throw new Error("MISSING_RETRY_CALL");
      expect(new Headers(first.headers).get("Idempotency-Key"))
        .toBe(new Headers(second.headers).get("Idempotency-Key"));
      expect(first.body).toBe(second.body);
      expect(test.finish()[1]).toMatchObject({ p_result: "sent", p_provider_id: receipt });
      expect(JSON.stringify(log.mock.calls)).not.toContain(job.to);
    } finally {
      log.mockRestore();
    }
  });

  it.each([
    [429, {}, "retry"],
    [409, { name: "concurrent_idempotent_requests" }, "retry"],
    [409, { name: "invalid_idempotent_request" }, "failed"],
    [422, { message: "private fixture" }, "failed"],
  ])("handles provider HTTP %s and %j without surfacing the body", async (status, body, result) => {
    const test = fixture([() => Response.json(body, { status })]);
    await dispatchReservationConfirmations(env, test.transport);
    expect(test.finish()[0]).toMatchObject({ p_result: result, p_provider_id: null });
  });
});

it("renders reward gross and discount with zero payable, without contractual metadata", async () => {
  const test = fixture([() => Response.json({ id: receipt })], {
    ...job, quantity: 1, totalVnd: 39000, rewardDiscountVnd: 39000, customerPayableVnd: 0,
  });
  await dispatchReservationConfirmations(env, test.transport);
  const payload = JSON.parse(String(test.calls()[0]?.[1].body));
  expect(payload.text).toMatch(/Phải trả tại cửa hàng: 0\s*₫/);
  expect(payload.text).toContain("Giảm Golden Ticket:");
  expect(payload.html).toMatch(/Phải trả tại cửa hàng: <strong>0\s*₫/);
  expect(payload.text).not.toMatch(/agreement|settlement|pickup_code/i);
});
