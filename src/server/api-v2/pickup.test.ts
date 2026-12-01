import { describe, expect, it } from "vitest";
import { PRODUCTION_PROJECT_REF } from "./config";
import { handleApiRequest } from "./handler";
import { CSRF_COOKIE, setSession } from "./session";
import { ticketUrl } from "./ticket-qr";
import type { Transport } from "./transport";

const origin = "https://app.example.test";
const projectRef = "abcdefghijklmnopqrst";
const project = "https://" + projectRef + ".supabase.co";
const admin = "10000000-0000-4000-8000-000000000001";
const store = "10000000-0000-4000-8000-000000000002";
const nonce = "10000000-0000-4000-8000-000000000003";
const reservation = "10000000-0000-4000-8000-000000000004";
const version = "10000000-0000-4000-8000-000000000005";
const key = "10000000-0000-4000-8000-000000000006";
const csrf = "a".repeat(43);
const now = 1_800_000_000;
const expiry = new Date((now + 300) * 1000).toISOString();
const verifiedAt = new Date(now * 1000).toISOString();
const reportingDeadline = new Date((now + 2100) * 1000).toISOString();
const emptyPostBody = Symbol("zero-byte POST body");
const previousKey = Buffer.alloc(32, 4).toString("base64url");
const config = {
  environment: "development" as const,
  appOrigin: origin,
  supabaseUrl: project,
  publicKey: "sb_publishable_pickup_fixture_only",
  sessionKey: Buffer.alloc(32, 5).toString("base64url"),
};
const env = {
  BFF_APP_ENV: config.environment,
  BFF_APP_ORIGIN: origin,
  BFF_SUPABASE_URL: project,
  BFF_SUPABASE_PROJECT_REF: projectRef,
  BFF_SUPABASE_PUBLISHABLE_KEY: config.publicKey,
  BFF_SESSION_KEY: config.sessionKey,
  BFF_TARGET_POLICY: JSON.stringify({
    productionProjectRefs: [PRODUCTION_PROJECT_REF],
    approvedTargets: [{ environment: "development", origin: project, projectRef }],
  }),
  BFF_PICKUP_ENABLED: "true",
  BFF_PICKUP_CRYPTO_KEY: Buffer.alloc(32, 6).toString("base64url"),
  BFF_PICKUP_SUPABASE_SECRET_KEY: "sb_secret_pickup_fixture",
};
const verifyPath = "/api/v2/pickup/verify";
const reportPath = "/api/v2/pickup/reports";
const pinPath = "/api/v2/admin/stores/" + store + "/pickup-pin/";

function runtime(options: {
  loyalty?: boolean;
  admin?: boolean;
  previous?: boolean;
  limited?: boolean;
  phase?: "verified_early" | "supplemental" | "reporting_expired";
  unexpectedProof?: boolean;
  existingReport?: boolean;
} = {}) {
  let clock = now;
  let stored: { salt: string; verifier: string } | undefined;
  let reportCount = options.existingReport ? 1 : 0;
  const rpcCalls: string[] = [];
  const transport: Transport = async (url, request) => {
    if (url.endsWith("/auth/v1/user")) return Response.json({ id: admin, is_anonymous: false });
    if (url.endsWith("/get_my_access_v1")) {
      return Response.json({
        version: 1,
        subject: admin,
        stores: [],
        system:
          options.admin === false ? [] : [{ capability: "admin.operations", status: "active" }],
      });
    }
    const name = url.split("/").at(-1)!;
    rpcCalls.push(name);
    const input = JSON.parse(String(request.body));
    const headers = new Headers(request.headers);
    if (name === "rotate_store_pickup_pin_v1") {
      expect(headers.get("apikey")).toBe(config.publicKey);
      expect(headers.get("authorization")).toBe("Bearer fixture-admin-session");
      expect(Object.keys(input).sort()).toEqual([
        "p_expires_at",
        "p_fingerprint",
        "p_salt",
        "p_store_id",
        "p_verifier",
      ]);
      stored = { salt: input.p_salt, verifier: input.p_verifier };
      return Response.json({ version, expiresAt: input.p_expires_at });
    }
    if (name === "revoke_store_pickup_pin_v1") {
      expect(headers.get("authorization")).toBe("Bearer fixture-admin-session");
      return Response.json(true);
    }
    expect(headers.get("apikey")).toBe(env.BFF_PICKUP_SUPABASE_SECRET_KEY);
    expect(headers.has("authorization")).toBe(false);
    if (name === "pickup_verification_v2") {
      if (options.limited) return Response.json({ status: "rate_limited" });
      if (!stored || input.p_nonce !== nonce) return Response.json({ status: "invalid" });
      const beforeStart = options.phase === "verified_early";
      const phase = beforeStart && clock >= now + 60 ? "eligible" : options.phase;
      const status = reportCount ? "already_reported" : phase ?? "eligible";
      const start = beforeStart ? now + 60
        : options.phase === "supplemental" || options.phase === "reporting_expired" ? now - 3600 : now - 10;
      const end = options.phase === "supplemental" ? now - 60
        : options.phase === "reporting_expired" ? now - 1800 : now + 300;
      return Response.json({
        status,
        ...stored,
        reservationId: reservation,
        storeId: store,
        pinVersion: version,
        pinExpiresAt: expiry,
        proofExpiresAt: status === "eligible" || status === "supplemental" || options.unexpectedProof
          ? expiry : null,
        quantity: 2,
        pickupStartsAt: new Date(start * 1000).toISOString(),
        pickupEndsAt: new Date(end * 1000).toISOString(),
        reportingDeadline: new Date((end + 1800) * 1000).toISOString(),
        verifiedAt: new Date(clock * 1000).toISOString(),
        reportedAt: reportCount ? expiry : null,
      });
    }
    if (name === "report_store_pickup_v1" || name === "report_store_pickup_quantity_v1") {
      expect(input).toEqual({
        p_reservation_id: reservation,
        p_store_id: store,
        p_pin_version: version,
        p_expires_at: expiry,
        p_idempotency_key: key,
        ...(name === "report_store_pickup_quantity_v1" ? { p_fulfilled_quantity: 2 } : {}),
      });
      return Response.json({
        status: reportCount++ ? "already_reported" : "reported",
        reportedAt: expiry,
      });
    }
    throw new Error("Unexpected fixture endpoint");
  };
  const run = (path: string, body?: unknown, session = "", extra: Record<string, string> = {}) =>
    handleApiRequest(
      new Request(origin + path, {
        method: "POST",
        headers: {
          Origin: origin,
          "Sec-Fetch-Site": "same-origin",
          "Content-Type": "application/json",
          "X-CSRF-Token": csrf,
          Cookie: CSRF_COOKIE + "=" + csrf + (session ? "; " + session : ""),
          ...extra,
        },
        ...(body === undefined ? {} : { body: body === emptyPostBody ? "" : JSON.stringify(body) }),
      }),
      {
        environment: {
          ...env,
          ...(options.loyalty ? { BFF_LOYALTY_ENABLED: "true" } : {}),
          ...(options.previous ? { BFF_PICKUP_PREVIOUS_SESSION_KEY: previousKey } : {}),
        },
        now: () => clock,
        transport,
      },
    );
  return {
    run,
    rpcCalls,
    advance: (seconds: number) => {
      clock += seconds;
    },
  };
}

async function adminCookie() {
  const response = new Response();
  await setSession(
    response,
    config,
    {
      accessToken: "fixture-admin-session",
      expiresAt: now + 3600,
      user: { id: admin },
    },
    now,
  );
  return response.headers.getSetCookie()[0]!.split(";")[0]!;
}
async function seedPin(mock: ReturnType<typeof runtime>) {
  const response = await mock.run(pinPath + "rotate", { expiresAt: expiry }, await adminCookie());
  expect(response.status).toBe(200);
  const result = await response.json();
  expect(result.pin).toMatch(/^\d{6}$/);
  expect(result).toEqual({ pin: result.pin, version, expiresAt: expiry });
  return result.pin as string;
}

describe("PR05.3 BFF pickup", () => {
  it("uses an issued QR and PIN to grant only a single ticket report capability", async () => {
    const mock = runtime();
    const pin = await seedPin(mock);
    const qrToken = new URL(await ticketUrl(config, nonce)).hash.slice(1);
    const wrongPin = (Number(pin) + 1).toString().slice(-6).padStart(6, "0");
    const incorrect = await mock.run(verifyPath, { qrToken, pin: wrongPin });
    expect(incorrect.status).toBe(403);
    expect(await incorrect.json()).toEqual({ error: { code: "PICKUP_VERIFICATION_FAILED" } });
    const qrOnly = await mock.run(reportPath, { reportProof: qrToken }, "", {
      "Idempotency-Key": key,
    });
    expect(qrOnly.status).toBe(403);
    const response = await mock.run(verifyPath, { qrToken, pin });
    expect(response.status).toBe(200);
    const verified = await response.json();
    expect(verified).toEqual({
      status: "eligible",
      quantity: 2,
      pickupStartsAt: new Date((now - 10) * 1000).toISOString(),
      pickupEndsAt: expiry,
      reportingDeadline,
      verifiedAt,
      reportedAt: null,
      reconciliationStatus: null,
      reportProof: expect.any(String),
      reportProofExpiresAt: expiry,
    });
    expect(verified.reportProof).not.toContain(reservation);
    for (const [status, expected] of [
      [201, "reported"],
      [200, "already_reported"],
    ] as const) {
      const report = await mock.run(reportPath, { reportProof: verified.reportProof }, "", {
        "Idempotency-Key": key,
      });
      expect(report.status).toBe(status);
      expect(await report.json()).toEqual({
        status: expected,
        reportedAt: expiry,
        reconciliationStatus: "pending",
      });
    }
    const repeated = await (await mock.run(verifyPath, { qrToken, pin })).json();
    expect(repeated).toEqual({
      status: "already_reported",
      reportProof: null,
      reportProofExpiresAt: null,
      reconciliationStatus: "pending",
      reportedAt: expiry,
    });
    expect((await mock.run(pinPath + "revoke", undefined, await adminCookie())).status).toBe(200);
    mock.advance(300);
    const expired = await mock.run(reportPath, { reportProof: verified.reportProof }, "", {
      "Idempotency-Key": key,
    });
    expect(expired.status).toBe(403);
    expect(mock.rpcCalls.filter((name) => name === "report_store_pickup_v1")).toHaveLength(2);
  });

  it("requires CSRF and a live admin.operations grant for PIN rotation or revocation", async () => {
    const mock = runtime({ admin: false });
    expect((await mock.run(pinPath + "rotate", { expiresAt: expiry })).status).toBe(401);
    const session = await adminCookie();
    expect((await mock.run(pinPath + "rotate", { expiresAt: expiry }, session)).status).toBe(403);
    expect((await mock.run(pinPath + "revoke", undefined, session)).status).toBe(403);
    const csrfRejected = await mock.run(verifyPath, {}, "", { "X-CSRF-Token": "invalid" });
    expect(await csrfRejected.json()).toEqual({ error: { code: "CSRF_REJECTED" } });
    expect(mock.rpcCalls).toEqual([]);
  });

  it("requires fresh verification when the early ticket reaches pickup start", async () => {
    const mock = runtime({ phase: "verified_early" });
    const pin = await seedPin(mock);
    const qrToken = new URL(await ticketUrl(config, nonce)).hash.slice(1);
    const early = await mock.run(verifyPath, { qrToken, pin });
    expect(early.status).toBe(200);
    expect(await early.json()).toEqual({
      status: "verified_early", quantity: 2, verifiedAt,
      pickupStartsAt: new Date((now + 60) * 1000).toISOString(),
      pickupEndsAt: expiry, reportingDeadline, reportedAt: null, reconciliationStatus: null,
      reportProof: null, reportProofExpiresAt: null,
    });
    mock.advance(60);
    expect((await mock.run(reportPath, { reportProof: qrToken }, "", { "Idempotency-Key": key })).status).toBe(403);
    expect(mock.rpcCalls).not.toContain("report_store_pickup_v1");
    const fresh = await mock.run(verifyPath, { qrToken, pin });
    expect(fresh.status).toBe(200);
    expect(await fresh.json()).toMatchObject({ status: "eligible", reportProof: expect.any(String) });
  });

  it.each(["verified_early", "reporting_expired"] as const)(
    "preserves generic denial for an incorrect PIN during %s",
    async (phase) => {
      const mock = runtime({ phase });
      const pin = await seedPin(mock);
      const qrToken = new URL(await ticketUrl(config, nonce)).hash.slice(1);
      const wrongPin = pin === "000000" ? "000001" : "000000";
      const denied = await mock.run(verifyPath, { qrToken, pin: wrongPin });
      expect(denied.status).toBe(403);
      expect(await denied.json()).toEqual({ error: { code: "PICKUP_VERIFICATION_FAILED" } });
      const valid = await mock.run(verifyPath, { qrToken, pin });
      expect(valid.status).toBe(200);
      const body = await valid.json();
      if (phase === "reporting_expired") {
        expect(body).toEqual({ status: phase, verifiedAt, reportingDeadline: verifiedAt, reportProof: null, reportProofExpiresAt: null });
      } else {
        expect(body).toMatchObject({ status: phase, reportProof: null, reportProofExpiresAt: null });
      }
    },
  );

  it("returns only the existing receipt after D2 when a report already exists", async () => {
    const mock = runtime({ phase: "reporting_expired", existingReport: true });
    const qrToken = new URL(await ticketUrl(config, nonce)).hash.slice(1);
    const result = await mock.run(verifyPath, { qrToken, pin: await seedPin(mock) });
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({
      status: "already_reported", reportedAt: expiry, reconciliationStatus: "pending",
      reportProof: null, reportProofExpiresAt: null,
    });
  });

  it("returns a proof during supplemental reporting and rejects a proof in early context", async () => {
    const qrToken = new URL(await ticketUrl(config, nonce)).hash.slice(1);
    const supplemental = runtime({ phase: "supplemental" });
    const valid = await supplemental.run(verifyPath, { qrToken, pin: await seedPin(supplemental) });
    expect(valid.status).toBe(200);
    expect(await valid.json()).toMatchObject({ status: "supplemental", reportProof: expect.any(String) });
    const malformed = runtime({ phase: "verified_early", unexpectedProof: true });
    const denied = await malformed.run(verifyPath, { qrToken, pin: await seedPin(malformed) });
    expect(denied.status).toBe(502);
    expect(await denied.json()).toEqual({ error: { code: "PICKUP_UNAVAILABLE" } });
  });

  it("accepts a zero-byte ADMIN revoke stream and rejects JSON or invalid CSRF before revoking", async () => {
    const mock = runtime();
    const session = await adminCookie();
    const path = pinPath + "revoke";
    const invalidBody = await mock.run(path, {}, session);
    expect(invalidBody.status).toBe(400);
    expect(await invalidBody.json()).toEqual({ error: { code: "BAD_REQUEST" } });
    const invalidCsrf = await mock.run(path, emptyPostBody, session, { "X-CSRF-Token": "invalid" });
    expect(invalidCsrf.status).toBe(403);
    expect(await invalidCsrf.json()).toEqual({ error: { code: "CSRF_REJECTED" } });
    expect(mock.rpcCalls).toEqual([]);

    const revoked = await mock.run(path, emptyPostBody, session);
    expect(revoked.status).toBe(200);
    expect(await revoked.json()).toEqual({ ok: true });
    expect(mock.rpcCalls).toEqual(["revoke_store_pickup_pin_v1"]);
  });

  it("accepts exactly the configured previous QR key and forwards durable rate limiting", async () => {
    const oldQr = new URL(
      await ticketUrl({ ...config, sessionKey: previousKey }, nonce),
    ).hash.slice(1);
    const noPrevious = runtime();
    expect((await noPrevious.run(verifyPath, { qrToken: oldQr, pin: "000000" })).status).toBe(403);
    expect(noPrevious.rpcCalls).toEqual([]);
    const rotated = runtime({ previous: true, limited: true });
    const response = await rotated.run(verifyPath, { qrToken: oldQr, pin: "000000" });
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("300");
    expect(rotated.rpcCalls).toEqual(["pickup_verification_v2"]);
  });
});

it("routes quantity evidence only with loyalty enabled and a verified proof", async () => {
  const qrToken = new URL(await ticketUrl(config, nonce)).hash.slice(1);
  for (const enabled of [false, true]) {
    const mock = runtime({ loyalty: enabled });
    const pin = await seedPin(mock);
    const { reportProof } = await (await mock.run(verifyPath, { qrToken, pin })).json();
    const response = await mock.run(reportPath, { reportProof, fulfilledQuantity: 2 }, "", {
      "Idempotency-Key": key,
    });
    expect(response.status).toBe(enabled ? 201 : 404);
    expect(mock.rpcCalls.includes("report_store_pickup_quantity_v1")).toBe(enabled);
  }
});
