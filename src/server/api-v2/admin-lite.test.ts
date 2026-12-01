import { describe, expect, it } from "vitest";
import { PRODUCTION_PROJECT_REF } from "./config";
import { handleApiRequest } from "./handler";
import { CSRF_COOKIE, setSession } from "./session";
import type { Transport } from "./transport";

const origin = "https://app.example.test";
const projectRef = "abcdefghijklmnopqrst";
const project = "https://" + projectRef + ".supabase.co";
const id = "10000000-0000-4000-8000-000000000001";
const key = "10000000-0000-4000-8000-000000000002";
const time = "2027-01-15T10:00:00Z";
const now = 1_800_000_000;
const csrf = "a".repeat(43);
const config = {
  environment: "development" as const,
  appOrigin: origin,
  supabaseUrl: project,
  publicKey: "sb_publishable_synthetic_fixture_only",
  sessionKey: Buffer.alloc(32, 5).toString("base64url"),
};
const path = "/api/v2/admin/reservations";
const summary = {
  confirmedReservations: 1,
  reservedQuantity: 2,
  pendingPickupReports: 1,
  officialPickupQuantity: 0,
  cancelledReservations: 0,
  expiredReservations: 2,
  reconciledCollectedVnd: 0,
};
const item = {
  id,
  bagId: id,
  bagTitle: "Synthetic bag",
  storeId: id,
  storeName: "Synthetic store",
  pickupCode: "CBT-0123456789AB",
  pickupDate: "2027-01-15",
  pickupStartsAt: time,
  pickupEndsAt: time,
  createdAt: time,
  cancelledAt: null,
  quantity: 2,
  committedAmountVnd: 60000,
  reportedAt: time,
  status: "confirmed",
  reconciliationState: "pending",
  pickup: { state: "pending", revision: 0, recordedAt: null },
  payment: { state: "pending", revision: 0, recordedAt: null, collectedAmountVnd: null },
  qr_nonce: "must not pass through",
};

function runtime(access: "admin" | "seller" | "revoked" = "admin") {
  let replayed = false;
  const calls: string[] = [];
  const transport: Transport = async (url, request) => {
    if (url.endsWith("/auth/v1/user")) return Response.json({ id, is_anonymous: false });
    if (url.endsWith("/get_my_access_v1"))
      return Response.json({
        version: 1,
        subject: id,
        stores: access === "seller" ? [{ storeId: id, role: "owner", status: "active" }] : [],
        system:
          access === "seller"
            ? []
            : [
                {
                  capability: "admin.operations",
                  status: access === "revoked" ? "revoked" : "active",
                },
              ],
      });
    const name = url.split("/").at(-1)!;
    calls.push(name);
    const params = JSON.parse(String(request.body));
    expect(new Headers(request.headers).get("authorization")).toBe("Bearer fixture-admin-session");
    if (name === "adjust_reservation_stock_v1") {
      expect(params).toEqual({ p_bag_id: id, p_delta: -1, p_reason: "Stock recount", p_key: key });
      const response = Response.json({ stock: 2, replayed });
      replayed = true;
      return response;
    }
    if (name === "admin_reservation_board_v2") {
      expect(params).toMatchObject({
        p_day: params.p_code ? null : "2027-01-15",
        p_pending_reports: !params.p_code,
        p_code: params.p_code ? "CBT-0123456789AB" : null,
      });
      return Response.json({ items: [item], summary });
    }
    if (name === "admin_list_partner_catalog_v1") {
      expect(params).toEqual({ p_kind: "stores", p_store: id, p_limit: 20, p_offset: 0 });
      return Response.json([{ id, slug: "synthetic", name: "Synthetic", address: "Synthetic",
        category: "rice", publicationState: "DRAFT", staff_pin: "must not pass through" }]);
    }
    if (name === "admin_set_partner_publication_v1") {
      expect(params.p_store).toBe(id);
      if (params.p_expected === "INACTIVE") return Response.json({ code: "P0001",
        message: "PARTNER_PUBLICATION_CONFLICT" }, { status: 400 });
      expect(params).toEqual({ p_store: id, p_expected: "DRAFT", p_state: "ACTIVE", p_reason: "Verified" });
      return Response.json({ id, publicationState: "ACTIVE" });
    }
    if (name === "admin_review_loyalty_reward_v1") {
      expect(params).toEqual({ p_card: id, p_expected_revision: 2,
        p_action: "keep_dispute", p_reason: "Verified case", p_key: key });
      return Response.json({ cardId: id, cardRevision: 3, action: "keep_dispute", recordedAt: time, replayed: false });
    }
    if (name === "admin_reward_pricing_v1") return Response.json(null);
    if (name === "admin_reservation_detail_v1") {
      expect(params).toMatchObject({ p_id: id, p_history_offset: 50 });
      return Response.json({ reservation: item, history: [] });
    }
    if (name === "admin_reconcile_v1") {
      if (params.p_expected_revision !== 0)
        return Response.json(
          {
            code: "P0001",
            message: "RECONCILIATION_CONFLICT",
            details: "must not pass through",
          },
          { status: 400 },
        );
      expect(params).toEqual({
        p_id: id,
        p_kind: "payment",
        p_state: "reconciled",
        p_amount: 59000,
        p_evidence: "report",
        p_reason: "Matched payment",
        p_expected_revision: 0,
        p_key: key,
      });
      const result = {
        kind: "payment",
        state: "reconciled",
        revision: 1,
        replayed,
        recordedAt: time,
        committedAmountVnd: 60000,
        collectedAmountVnd: 59000,
      };
      replayed = true;
      return Response.json(result);
    }
    throw new Error("Unexpected fixture endpoint");
  };
  const run = (
    url: string,
    method: string,
    cookie = "",
    body?: unknown,
    headers: Record<string, string> = {},
  ) =>
    handleApiRequest(
      new Request(origin + url, {
        method,
        headers: {
          Origin: origin,
          "Sec-Fetch-Site": "same-origin",
          "Content-Type": "application/json",
          "X-CSRF-Token": csrf,
          Cookie: CSRF_COOKIE + "=" + csrf + (cookie ? "; " + cookie : ""),
          ...headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      {
        transport,
        now: () => now,
        environment: {
          BFF_APP_ENV: config.environment,
          BFF_APP_ORIGIN: origin,
          BFF_SUPABASE_URL: project,
          BFF_SUPABASE_PROJECT_REF: projectRef,
          BFF_SUPABASE_PUBLISHABLE_KEY: config.publicKey,
          BFF_SESSION_KEY: config.sessionKey,
          BFF_ADMIN_LITE_ENABLED: "true",
          BFF_TARGET_POLICY: JSON.stringify({
            productionProjectRefs: [PRODUCTION_PROJECT_REF],
            approvedTargets: [{ environment: "development", origin: project, projectRef }],
          }),
        },
      },
    );
  return { run, calls };
}

async function sessionCookie() {
  const response = new Response();
  await setSession(
    response,
    config,
    {
      accessToken: "fixture-admin-session",
      expiresAt: now + 3600,
      user: { id },
    },
    now,
  );
  return response.headers.getSetCookie()[0]!.split(";")[0]!;
}

describe("ADMIN Lite API", () => {
  it("separates the private Admin catalog from public reads and strips credentials", async () => {
    const app = runtime();
    const url = "/api/v2/admin/stores?store_id=" + id;
    expect((await app.run(url, "GET")).status).toBe(401);
    expect((await runtime("seller").run(url, "GET", await sessionCookie())).status).toBe(403);
    const result = await app.run(url, "GET", await sessionCookie());
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({
      items: [{ id, slug: "synthetic", name: "Synthetic", address: "Synthetic", category: "rice", publicationState: "DRAFT" }],
      pagination: { limit: 20, offset: 0, returned: 1 },
    });
  });

  it("requires CSRF and maps stale partner transitions to a conflict", async () => {
    const app = runtime();
    const session = await sessionCookie();
    const url = "/api/v2/admin/stores/" + id + "/publication";
    const body = { expectedState: "DRAFT", state: "ACTIVE", reason: "Verified" };
    expect((await app.run(url, "PUT", session, body, { "X-CSRF-Token": "invalid" })).status).toBe(403);
    expect((await app.run(url, "PUT", session, { ...body, reason: " " })).status).toBe(400);
    const result = await app.run(url, "PUT", session, body);
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ id, publicationState: "ACTIVE" });
    const stale = await app.run(url, "PUT", session, { ...body, expectedState: "INACTIVE" });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toEqual({ error: { code: "PARTNER_PUBLICATION_CONFLICT" } });
  });

  it("requires and forwards a stable stock adjustment key and returns the stored receipt", async () => {
    const app = runtime();
    const session = await sessionCookie();
    const url = "/api/v2/admin/bags/" + id + "/stock";
    const body = { delta: -1, reason: "Stock recount" };
    expect((await app.run(url, "POST", session, body)).status).toBe(400);
    expect(app.calls).toEqual([]);
    const headers = { "Idempotency-Key": key };
    const first = await app.run(url, "POST", session, body, headers);
    const replay = await app.run(url, "POST", session, body, headers);
    expect([first.status, replay.status]).toEqual([200, 200]);
    expect(await first.json()).toEqual({ stock: 2, replayed: false });
    expect(await replay.json()).toEqual({ stock: 2, replayed: true });
  });
  it("rejects unauthenticated, legacy SELLER, revoked ADMIN and invalid CSRF", async () => {
    const session = await sessionCookie();
    const app = runtime("admin");
    expect((await app.run(path, "GET")).status).toBe(401);
    expect((await runtime("seller").run(path, "GET", session)).status).toBe(403);
    expect((await runtime("revoked").run(path, "GET", session)).status).toBe(403);
    expect(
      await (
        await app.run(
          path + "/" + id + "/pickup",
          "POST",
          session,
          {},
          { "X-CSRF-Token": "invalid" },
        )
      ).json(),
    ).toEqual({ error: { code: "CSRF_REJECTED" } });
    expect(app.calls).toEqual([]);
  });

  it("uses strict bounded filters and never forwards private reservation properties", async () => {
    const app = runtime();
    const session = await sessionCookie();
    const url = path + "?pickupDate=2027-01-15&pendingReports=true";
    const result = await app.run(url, "GET", session);
    expect(result.status).toBe(200);
    expect(result.headers.get("Cache-Control")).toBe("no-store");
    const payload = await result.json();
    expect(payload.summary).toEqual(summary);
    expect(payload.items[0]).not.toHaveProperty("qr_nonce");
    const found = await app.run(path + "/search", "POST", session, {
      pickupCode: "cbt-0123456789ab",
    });
    expect(found.status).toBe(200);
    expect((await found.json()).reservation.pickupCode).toBe("CBT-0123456789AB");
    const invalid = await app.run(path + "?limit=100&limit=20", "GET", session);
    expect(invalid.status).toBe(400);
    const detail = await app.run(path + "/" + id + "?historyOffset=50", "GET", session);
    expect(detail.status).toBe(200);
    expect((await detail.json()).reservation).not.toHaveProperty("qr_nonce");
  });

  it("uses versioned idempotent payment receipts and maps SQL conflicts safely", async () => {
    const app = runtime();
    const session = await sessionCookie();
    const url = path + "/" + id + "/payment";
    const body = {
      expectedRevision: 0,
      state: "reconciled",
      reason: "Matched payment",
      evidence: "report",
      collectedAmountVnd: 59000,
    };
    expect((await app.run(url, "POST", session, body)).status).toBe(400);
    const headers = { "Idempotency-Key": key };
    expect(
      (await app.run(url, "POST", session, { ...body, collectedAmountVnd: -1 }, headers)).status,
    ).toBe(400);
    const first = await app.run(url, "POST", session, body, headers);
    expect(first.status).toBe(201);
    const receipt = await first.json();
    expect(receipt).toMatchObject({
      committedAmountVnd: 60000,
      collectedAmountVnd: 59000,
      replayed: false,
    });
    const replay = await app.run(url, "POST", session, body, headers);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual({ ...receipt, replayed: true });
    const stale = await app.run(url, "POST", session, { ...body, expectedRevision: 1 }, headers);
    expect(stale.status).toBe(409);
    expect(await stale.json()).toEqual({ error: { code: "RECONCILIATION_CONFLICT" } });
  });
});

it("permits a reasoned ADMIN dispute review with CSRF and an idempotency key", async () => {
  const app = runtime();
  const session = await sessionCookie();
  const url = "/api/v2/admin/loyalty/rewards/" + id + "/review";
  const body = { expectedCardRevision: 2, action: "keep_dispute", reason: "Verified case" };
  const headers = { "Idempotency-Key": key };
  expect((await app.run(url, "POST", "", body, headers)).status).toBe(401);
  expect((await runtime("seller").run(url, "POST", session, body, headers)).status).toBe(403);
  expect((await app.run(url, "POST", session, body, { ...headers, "X-CSRF-Token": "invalid" })).status).toBe(403);
  expect((await app.run(url, "POST", session, { ...body, reason: "" }, headers)).status).toBe(400);
  expect((await app.run(url, "POST", session, body)).status).toBe(400);
  expect((await app.run(url, "POST", session, body, headers)).status).toBe(201);
});
