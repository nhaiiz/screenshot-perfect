import { describe, expect, it, vi } from "vitest";
import { PRODUCTION_PROJECT_REF } from "./config";
import { handleApiRequest } from "./handler";
import { CSRF_COOKIE, CUSTOMER_SESSION_COOKIE, SESSION_COOKIE } from "./session";
import type { Transport } from "./transport";

const origin = "https://app.example.test";
const projectRef = "abcdefghijklmnopqrst";
const provider = `https://${projectRef}.supabase.co`;
const id = "10000000-0000-4000-8000-000000000001";
const other = "10000000-0000-4000-8000-000000000002";
const csrf = "a".repeat(43);
const now = 1_800_000_000;
const env = {
  BFF_APP_ENV: "development",
  BFF_APP_ORIGIN: origin,
  BFF_SUPABASE_URL: provider,
  BFF_SUPABASE_PROJECT_REF: projectRef,
  BFF_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_synthetic_fixture_only",
  BFF_SESSION_KEY: Buffer.alloc(32, 7).toString("base64url"),
  BFF_TARGET_POLICY: JSON.stringify({
    productionProjectRefs: [PRODUCTION_PROJECT_REF],
    approvedTargets: [{ environment: "development", origin: provider, projectRef }],
  }),
  BFF_CUSTOMER_AUTH_ENABLED: "true",
};
const verifiedEmail = "customer@example.test";
const profile = { full_name: "Synthetic Customer", contact_phone: "+84912345678" };
const verifyPath = "/api/v2/auth/otp/verify";
const refreshPath = "/api/v2/auth/refresh";
const emptyPostBody = Symbol("zero-byte POST body");
const profilePath = "/api/v2/me/profile";
const otp = { email: verifiedEmail, code: "012345" };
const refreshFirst = "synthetic-refresh-first";
const refreshNext = "synthetic-refresh-next";
function token(subject: string, time: number, hook = true) {
  return (
    [
      { alg: "HS256" },
      {
        sub: subject,
        iss: `${provider}/auth/v1`,
        aud: "authenticated",
        role: "authenticated",
        exp: time + 60,
        ...(hook ? { cbt_customer_otp: true, cbt_email_verified: true } : {}),
      },
    ]
      .map((value) => Buffer.from(JSON.stringify(value)).toString("base64url"))
      .join(".") + ".synthetic"
  );
}
function runtime(
  options: {
    grant?: "admin" | "owner";
    mismatch?: boolean;
    anonymous?: boolean;
    authzFailure?: boolean;
    providerUnavailable?: boolean;
    refuseOtp?: boolean;
    consentEmail?: boolean;
    wrongRefreshSubject?: boolean;
    rejectRefresh?: boolean;
    profileMissing?: boolean;
    loyalty?: (init: RequestInit) => Response;
    appEnvironment?: string;
    flag?: unknown;
    missingHook?: boolean;
    reservations?: (path: string, init: RequestInit) => Response;
  } = {},
) {
  let clock = now;
  let subject = id;
  let currentProfile = { ...profile };
  const transport = vi.fn<Transport>(async (url, init) => {
    const path = url.slice(provider.length);
    if (options.reservations && /reservation|cancel_reservation/.test(path)) {
      return options.reservations(path, init);
    }
    if (path === "/auth/v1/otp") {
      expect(JSON.parse(String(init.body))).toEqual({
        email: verifiedEmail,
        data: {},
        create_user: true,
      });
      return new Response(null, { status: options.providerUnavailable ? 500 : 200 });
    }
    if (path === "/auth/v1/verify" && options.refuseOtp) return Response.json({}, { status: 422 });
    if (path === "/auth/v1/verify" || path === "/auth/v1/token?grant_type=refresh_token") {
      const refresh = path.includes("refresh_token");
      if (refresh) {
        expect(JSON.parse(String(init.body))).toEqual({ refresh_token: refreshFirst });
        if (options.rejectRefresh) return Response.json({}, { status: 400 });
        if (options.wrongRefreshSubject) subject = other;
      } else {
        expect(JSON.parse(String(init.body))).toEqual({
          email: verifiedEmail,
          token: otp.code,
          type: "email",
        });
      }
      return Response.json({
        access_token: token(subject, clock, !options.missingHook),
        token_type: "bearer",
        expires_in: 60,
        refresh_token: refresh ? refreshNext : refreshFirst,
      });
    }
    if (path === "/auth/v1/user") {
      expect(new Headers(init.headers).get("Authorization")).toMatch(/^Bearer /);
      return Response.json({
        id: subject,
        email: verifiedEmail,
        is_anonymous: options.anonymous ?? false,
        email_confirmed_at: options.consentEmail === false ? null : "2026-11-23T00:00:00Z",
        user_metadata: { role: "admin" },
      });
    }
    if (path === "/rest/v1/rpc/get_my_access_v1") {
      return Response.json(
        {
          version: 1,
          subject,
          stores:
            options.grant === "owner" ? [{ storeId: other, role: "owner", status: "active" }] : [],
          system:
            options.grant === "admin" ? [{ capability: "admin.operations", status: "active" }] : [],
        },
        { status: options.authzFailure ? 503 : 200 },
      );
    }
    if (path === "/rest/v1/rpc/get_my_loyalty_v1" && options.loyalty) {
      return options.loyalty(init);
    }
    if (path === "/rest/v1/rpc/get_my_customer_profile_v1") {
      expect(JSON.parse(String(init.body))).toEqual({});
      return Response.json(
        options.profileMissing
          ? null
          : {
              user_id: options.mismatch ? other : subject,
              ...currentProfile,
            },
      );
    }
    if (path === "/rest/v1/rpc/upsert_my_customer_profile_v1") {
      const input = JSON.parse(String(init.body));
      expect(Object.keys(input).sort()).toEqual(["p_contact_phone", "p_full_name"]);
      expect(new Headers(init.headers).get("Authorization")).toMatch(/^Bearer /);
      currentProfile = { full_name: input.p_full_name, contact_phone: input.p_contact_phone };
      return Response.json({ user_id: subject, ...currentProfile });
    }
    if (path === "/auth/v1/logout?scope=local") return new Response(null, { status: 204 });
    throw new Error("Unexpected synthetic endpoint");
  });
  const run = (
    path: string,
    method = "GET",
    fields?: unknown,
    jar = "",
    enabled = true,
    extraHeaders: Record<string, string> = {},
  ) =>
    handleApiRequest(
      new Request(origin + path, {
        method,
        headers: {
          Cookie: jar || `${CSRF_COOKIE}=${csrf}`,
          Origin: origin,
          "Sec-Fetch-Site": "same-origin",
          "X-CSRF-Token": jar.match(new RegExp(`${CSRF_COOKIE}=([^;]+)`))?.[1] ?? csrf,
          "Content-Type": "application/json",
          ...extraHeaders,
        },
        ...(fields === undefined
          ? {}
          : { body: fields === emptyPostBody ? "" : JSON.stringify(fields) }),
      }),
      {
        environment: {
          ...env,
          BFF_CUSTOMER_AUTH_ENABLED: enabled ? (options.flag ?? "true") : undefined,
          BFF_RESERVATIONS_ENABLED: options.reservations ? "true" : undefined,
          BFF_LOYALTY_ENABLED: options.loyalty ? "true" : undefined,
          ...(options.appEnvironment !== undefined
            ? {
                BFF_APP_ENV: options.appEnvironment,
                BFF_TARGET_POLICY:
                  options.appEnvironment === "staging"
                    ? env.BFF_TARGET_POLICY.replace('"development"', '"staging"')
                    : env.BFF_TARGET_POLICY,
              }
            : {}),
        },
        transport,
        now: () => clock,
      },
    );
  return {
    run,
    transport,
    advance: (seconds: number) => {
      clock += seconds;
    },
  };
}
function cookie(response: Response, name: string): string {
  return (
    response.headers
      .getSetCookie()
      .find((line) => line.startsWith(name + "="))
      ?.split(";")[0] ?? ""
  );
}
async function login(run: ReturnType<typeof runtime>["run"]) {
  const response = await run(verifyPath, "POST", otp);
  expect(response.status).toBe(200);
  expect(await response.text()).not.toContain(refreshFirst);
  const sealedCookie = response.headers
    .getSetCookie()
    .find((line) => line.startsWith(CUSTOMER_SESSION_COOKIE));
  expect(sealedCookie).toMatch(/HttpOnly; Secure; SameSite=Lax/);
  expect(sealedCookie).not.toContain(refreshFirst);
  return [cookie(response, CUSTOMER_SESSION_COOKIE), cookie(response, CSRF_COOKIE)].join("; ");
}

describe("reservation BFF contract", () => {
  const path = "/api/v2/reservations";
  const detail = `/api/v2/me/reservations/${id}`;
  const key = "10000000-0000-4000-8000-000000000003";
  const pickupNonce = "10000000-0000-4000-8000-000000000004";
  const requestBody = { bagId: other, quantity: 2 };
  const headers = { "Idempotency-Key": key };
  const reservation = {
    customer_id: id,
    id,
    bag_id: other,
    quantity: 2,
    store_id: other,
    bag_title: "Synthetic bag",
    store_name: "Synthetic store",
    pickup_address: "Synthetic address",
    customer_display_name: profile.full_name,
    unit_price_vnd: 30000,
    total_price_vnd: 60000,
    pickup_code: "CBT-123456789ABC",
    qr_nonce: pickupNonce,
    pickup_starts_at: "2027-01-15T10:00:00Z",
    pickup_ends_at: "2027-01-15T11:00:00Z",
    pickup_day: "2027-01-15",
    created_at: "2027-01-15T09:00:00Z",
    status: "confirmed",
    cancelled_at: null,
    cancel_reason: "internal field",
  };

  it("adds authoritative reservation timing to the public catalog without private fields", async () => {
    const { run } = runtime({
      reservations: (rpc) => {
        expect(rpc).toContain("/rest/v1/catalog_reservation_bags_v1?");
        return Response.json([
          {
            id: other,
            store_id: id,
            title: "Synthetic bag",
            original_price: 80000,
            min_value: 70000,
            rescue_price: 30000,
            stock: 0,
            pickup_window: "17:00",
            opens_at: reservation.created_at,
            closes_at: reservation.pickup_ends_at,
            active_date: reservation.pickup_day,
            created_at: null,
            availability: "sold_out",
            reservationOpensAt: reservation.created_at,
            reservationClosesAt: "2027-01-15T09:45:00Z",
            pickupStartsAt: reservation.pickup_starts_at,
            pickupEndsAt: reservation.pickup_ends_at,
            staff_pin: "private",
          },
        ]);
      },
    });
    const response = await run("/api/v2/catalog/bags");
    expect(response.status).toBe(200);
    const { items } = await response.json();
    expect(items[0]).toMatchObject({
      availability: "sold_out",
      reservationClosesAt: "2027-01-15T09:45:00Z",
    });
    expect(items[0]).not.toHaveProperty("staff_pin");
  });

  it("requires a CUSTOMER session, matching CSRF and an idempotency UUID", async () => {
    const rpc = vi.fn(() => Response.json({}));
    const { run } = runtime({ reservations: rpc });
    expect((await run(path, "POST", requestBody, "", true, headers)).status).toBe(401);
    const jar = await login(run);
    const badCsrf = await run(path, "POST", requestBody, jar, true, {
      ...headers,
      "X-CSRF-Token": "wrong",
    });
    expect(await badCsrf.json()).toEqual({ error: { code: "CSRF_REJECTED" } });
    expect((await run(path, "POST", requestBody, jar)).status).toBe(400);
    expect((await run(path, "POST", { ...requestBody, price: 1 }, jar, true, headers)).status).toBe(
      400,
    );
    expect(rpc).not.toHaveBeenCalled();
  });

  it("derives one stable ticket from the committed row and returns the same identity on replay", async () => {
    let replayed = false;
    const { run } = runtime({
      reservations: (rpc, init) => {
        expect(rpc).toBe("/rest/v1/rpc/create_reservation_v1");
        expect(JSON.parse(String(init.body))).toEqual({
          p_bag_id: other,
          p_quantity: 2,
          p_idempotency_key: key,
        });
        expect(new Headers(init.headers).get("authorization")).toMatch(/^Bearer /);
        const response = Response.json({ reservation, replayed });
        replayed = true;
        return response;
      },
    });
    const jar = await login(run);
    const first = await run(path, "POST", requestBody, jar, true, headers);
    const second = await run(path, "POST", requestBody, jar, true, headers);
    expect([first.status, second.status]).toEqual([201, 200]);
    const created = await first.json();
    expect(created).toMatchObject({
      ok: true,
      replayed: false,
      reservation: {
        id,
        pickup_code: reservation.pickup_code,
        qr_expires_at: "2027-01-15T11:30:00.000Z",
      },
    });
    expect(created.reservation.qr_url).toMatch(
      /^https:\/\/app\.example\.test\/pickup\/verify#v1\.[\w-]+\.[\w-]{43}$/,
    );
    expect(created.reservation).not.toHaveProperty("customer_id");
    expect(created.reservation).not.toHaveProperty("qr_nonce");
    expect(created.reservation).not.toHaveProperty("cancel_reason");
    expect(await second.json()).toEqual({ ...created, replayed: true });
  });

  it.each([
    "PROFILE_REQUIRED",
    "INTAKE_UNAVAILABLE",
    "STOCK_UNAVAILABLE",
    "DAILY_QUOTA_EXCEEDED",
    "IDEMPOTENCY_CONFLICT",
    "CANCEL_WINDOW_CLOSED",
  ])("maps %s without SQL details", async (message) => {
    const { run } = runtime({
      reservations: () =>
        Response.json({ code: "P0001", message, details: "private" }, { status: 400 }),
    });
    const jar = await login(run);
    const response = await run(path, "POST", requestBody, jar, true, headers);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: { code: message } });
  });

  it.each([
    { label: "no body", body: undefined },
    { label: "a zero-byte body stream", body: emptyPostBody },
  ])("cancels with $label, removes usable ticket material and hides missing detail", async ({ body }) => {
    const cancelled = { ...reservation, status: "cancelled", cancelled_at: "2027-01-15T09:30:00Z" };
    const { run } = runtime({
      reservations: (rpc) => {
        if (rpc.endsWith("/create_reservation_v1"))
          return Response.json({ reservation: cancelled, replayed: true });
        if (rpc.endsWith("/cancel_reservation_v1")) return Response.json(cancelled);
        return Response.json([]);
      },
    });
    const jar = await login(run);
    const response = await run(detail + "/cancel", "POST", body, jar);
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.reservation).toMatchObject({
      id,
      status: "cancelled",
      pickup_code: null,
      qr_url: null,
    });
    expect(await (await run(path, "POST", requestBody, jar, true, headers)).json()).toEqual({
      ...payload,
      replayed: true,
    });
    const missing = await run(detail, "GET", undefined, jar);
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: { code: "RESERVATION_NOT_FOUND" } });
  });

  it("rejects invalid cancellation bodies, CSRF, and anonymous callers before the cancellation RPC", async () => {
    const { run, transport } = runtime({ reservations: () => Response.json({}) });
    const cancelPath = detail + "/cancel";
    expect((await run(cancelPath, "POST")).status).toBe(401);
    const jar = await login(run);
    const csrfFailure = await run(cancelPath, "POST", emptyPostBody, jar, true, {
      "X-CSRF-Token": "wrong",
    });
    expect(csrfFailure.status).toBe(403);
    expect(await csrfFailure.json()).toEqual({ error: { code: "CSRF_REJECTED" } });
    for (const body of [{}, "unexpected"]) {
      const response = await run(cancelPath, "POST", body, jar);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: { code: "BAD_REQUEST" } });
    }
    expect(transport.mock.calls.some(([url]) => url.endsWith("/cancel_reservation_v1"))).toBe(false);
  });

  it("fails closed when upstream returns another customer's reservation", async () => {
    const { run } = runtime({
      reservations: () => Response.json([{ ...reservation, customer_id: other }]),
    });
    const jar = await login(run);
    const response = await run(detail, "GET", undefined, jar);
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: { code: "RESERVATION_UNAVAILABLE" } });
  });
});

describe("customer authentication and profile", () => {
  it("keeps routes disabled by default and starts email OTP only when enabled", async () => {
    const { run, transport } = runtime();
    const path = "/api/v2/auth/otp/start";
    expect((await run(path, "POST", { email: verifiedEmail }, "", false)).status).toBe(404);
    expect(transport).not.toHaveBeenCalled();
    expect((await run(path, "POST", { email: " CUSTOMER@EXAMPLE.TEST " })).status).toBe(202);
    expect(
      (await runtime({ providerUnavailable: true }).run(path, "POST", { email: verifiedEmail }))
        .status,
    ).toBe(502);
  });

  it("opens the staging customer flow only with the explicit flag", async () => {
    const staging = runtime({ appEnvironment: "staging" });
    const path = "/api/v2/auth/otp/start";
    expect((await staging.run(path, "POST", { email: verifiedEmail }, "", false)).status).toBe(404);
    expect(staging.transport).not.toHaveBeenCalled();
    expect((await staging.run(path, "POST", { email: verifiedEmail })).status).toBe(202);
    const jar = await login(staging.run);
    expect((await staging.run(profilePath, "GET", undefined, jar)).status).toBe(200);
    expect((await staging.run("/api/v2/auth/access", "GET", undefined, jar)).status).toBe(401);
  });

  it.each(["false", "TRUE", true])("keeps staging disabled for flag value %j", async (flag) => {
    const { run, transport } = runtime({ appEnvironment: "staging", flag });
    const response = await run("/api/v2/auth/otp/start", "POST", { email: verifiedEmail });
    expect(response.status).toBe(404);
    expect(transport).not.toHaveBeenCalled();
  });

  it.each(["production", "unknown", ""])(
    "denies invalid BFF environment %j even with the flag",
    async (appEnvironment) => {
      const { run, transport } = runtime({ appEnvironment });
      const response = await run("/api/v2/auth/otp/start", "POST", { email: verifiedEmail });
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: { code: "CONFIG_UNAVAILABLE" } });
      expect(transport).not.toHaveBeenCalled();
    },
  );

  it.each([
    [{ grant: "admin" } as const, 403],
    [{ grant: "owner" } as const, 403],
    [{ authzFailure: true }, 503],
    [{ consentEmail: false }, 401],
    [{ anonymous: true }, 401],
    [{ refuseOtp: true }, 401],
    [{ missingHook: true }, 502],
  ])("denies disallowed or invalid provider sessions", async (options, status) => {
    const response = await runtime(options).run(verifyPath, "POST", otp);
    expect(response.status).toBe(status);
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it("refreshes an expired access JWT without exposing tokens or authenticating privileged routes", async () => {
    const { run, advance } = runtime();
    const jar = await login(run);
    expect(
      (await (await run("/api/v2/auth/session", "GET", undefined, jar)).json()).authenticated,
    ).toBe(true);
    expect((await run("/api/v2/auth/access", "GET", undefined, jar)).status).toBe(401);
    const legacyCookie = jar.replace(CUSTOMER_SESSION_COOKIE, SESSION_COOKIE);
    expect((await run("/api/v2/auth/access", "GET", undefined, legacyCookie)).status).toBe(401);
    advance(61);
    expect((await run(profilePath, "GET", undefined, jar)).status).toBe(401);
    const refreshed = await run(refreshPath, "POST", emptyPostBody, jar);
    expect(refreshed.status).toBe(200);
    expect(await refreshed.text()).not.toContain(refreshNext);
    expect(cookie(refreshed, CUSTOMER_SESSION_COOKIE)).not.toBe(jar.split(";")[0]);
    const latest = [
      cookie(refreshed, CUSTOMER_SESSION_COOKIE),
      cookie(refreshed, CSRF_COOKIE),
    ].join("; ");
    const logout = await run("/api/v2/auth/logout", "POST", emptyPostBody, latest);
    expect(logout.status).toBe(200);
    expect(cookie(logout, CUSTOMER_SESSION_COOKIE)).toBe(`${CUSTOMER_SESSION_COOKIE}=`);
    advance(7 * 24 * 60 * 60);
    expect((await run(refreshPath, "POST", undefined, latest)).status).toBe(401);
  });

  it.each([refreshPath, "/api/v2/auth/logout"])(
    "rejects a JSON object before calling Auth on %s",
    async (path) => {
      const { run, transport } = runtime();
      const response = await run(path, "POST", {});
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: { code: "BAD_REQUEST" } });
      expect(transport).not.toHaveBeenCalled();
    },
  );

  it("rejects a different subject on refresh and requires CSRF for profile writes", async () => {
    const { run } = runtime({ wrongRefreshSubject: true });
    const jar = await login(run);
    expect((await run(refreshPath, "POST", undefined, jar)).status).toBe(401);
    const crossOrigin = await handleApiRequest(
      new Request(origin + profilePath, {
        method: "PUT",
        headers: { Origin: "https://other.example.test", Cookie: jar },
      }),
      { environment: env, transport: vi.fn<Transport>() },
    );
    expect(crossOrigin.status).toBe(403);
  });

  it("fails closed when the provider rejects a refresh and revokes an expired access session on logout", async () => {
    const rejected = runtime({ rejectRefresh: true });
    const rejectedJar = await login(rejected.run);
    const response = await rejected.run(refreshPath, "POST", undefined, rejectedJar);
    expect(response.status).toBe(401);
    expect(response.headers.getSetCookie()).toEqual([]);

    const { run, advance, transport } = runtime();
    const jar = await login(run);
    advance(61);
    expect((await run("/api/v2/auth/logout", "POST", undefined, jar)).status).toBe(200);
    expect(transport.mock.calls.map(([url]) => url).slice(-2)).not.toContain(
      provider + "/rest/v1/rpc/get_my_access_v1",
    );
    expect(transport.mock.calls.at(-1)?.[0]).toBe(provider + "/auth/v1/logout?scope=local");
  });

  it("reads and edits only the verified profile without accepting a client-supplied owner", async () => {
    const { run } = runtime();
    const jar = await login(run);
    expect((await run(profilePath)).status).toBe(401);
    expect(await (await run(profilePath, "GET", undefined, jar)).json()).toEqual({ profile });
    const update = { ...profile, full_name: "New Synthetic Name" };
    expect((await run(profilePath, "PUT", { ...update, user_id: other }, jar)).status).toBe(400);
    expect(await (await run(profilePath, "PUT", update, jar)).json()).toEqual({ profile: update });
    expect(await (await run(profilePath, "GET", undefined, jar)).json()).toEqual({
      profile: update,
    });
    const { run: mismatch } = runtime({ mismatch: true });
    const rejected = await mismatch(profilePath, "GET", undefined, jar);
    expect(rejected.status).toBe(502);
    expect(await rejected.json()).toEqual({ error: { code: "PROFILE_UNAVAILABLE" } });
    const { run: missing } = runtime({ profileMissing: true });
    expect(await (await missing(profilePath, "GET", undefined, jar)).json()).toEqual({
      profile: null,
    });
  });
});

describe("customer loyalty BFF", () => {
  const path = "/api/v2/me/loyalty";
  const card = {
    campaignId: other, cardId: null, cycle: 1, stamps: 0,
    stampsRequired: 3, state: "earning", reward: null, updatedAt: null,
  };

  it("defaults to disabled and requires a verified session when enabled", async () => {
    expect((await runtime().run(path, "GET")).status).toBe(404);
    const loyalty = vi.fn(() => Response.json({ customerId: id, ...card }));
    const { run } = runtime({ loyalty });
    expect((await run(path, "GET")).status).toBe(401);
    expect(loyalty).not.toHaveBeenCalled();
  });

  it("uses only the verified session on a non-cacheable read, with Reservations off", async () => {
    const loyalty = vi.fn((init: RequestInit) => {
      expect(init.body).toBe("{}");
      expect(new Headers(init.headers).get("Authorization")).toMatch(/^Bearer /);
      return Response.json({ customerId: id, ...card });
    });
    const { run } = runtime({ loyalty });
    const jar = await login(run);
    const response = await run(path, "GET", undefined, jar);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual(card);
    expect((await run(path + "?customerId=" + other, "GET", undefined, jar)).status).toBe(400);
    expect((await run(path, "POST", {}, jar)).status).toBe(405);
    expect(loyalty).toHaveBeenCalledTimes(1);
  });

  it("returns provisional 3/3 separately without an entitlement", async () => {
    const provisional = {
      ...card, cardId: other, confirmedStamps: 0, pendingStamps: 3, displayedStamps: 3,
      cardRevision: 3, pendingSources: [{ sourceId: other, slots: 3 }],
      lastProvisionalRevocationAt: null, earningOpen: true, confirmationPending: true,
      updatedAt: "2026-11-30T08:00:00Z",
    };
    const { run } = runtime({ loyalty: () => Response.json({ customerId: id, ...provisional }) });
    const jar = await login(run);
    const response = await run(path, "GET", undefined, jar);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(provisional);
    expect((await run(path + "/redeem", "POST", { rewardId: other, bagId: other }, jar)).status).toBe(404);
  });

  it("rejects an inconsistent provisional projection from the RPC", async () => {
    const { run } = runtime({
      loyalty: () => Response.json({ customerId: id, ...card, pendingStamps: 3, displayedStamps: 4 }),
    });
    expect((await run(path, "GET", undefined, await login(run))).status).toBe(502);
  });

  it("rejects an RPC response for a different customer", async () => {
    const { run } = runtime({ loyalty: () => Response.json({ customerId: other, ...card }) });
    const response = await run(path, "GET", undefined, await login(run));
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: { code: "LOYALTY_UNAVAILABLE" } });
  });
});
