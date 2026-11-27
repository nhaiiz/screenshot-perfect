import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleApiRequest } from "./handler";
import { apiV2Entry } from "./entry";
import { createAuthAdapter, requireCapability } from "./auth";
import { PRODUCTION_PROJECT_REF, validateConfig } from "./config";
import { ApiError } from "./errors";
import { CSRF_COOKIE, SESSION_COOKIE, readSession, setSession } from "./session";
import { upstream, readJson, type Transport } from "./transport";

// All identities, credentials and URLs below are fictional. No real Auth transport is used.
const project = "abcdefghijklmnopqrst";
const origin = "https://app.example.test";
const supabase = `https://${project}.supabase.co`;
const userId = "10000000-0000-4000-8000-000000000001";
const otherId = "10000000-0000-4000-8000-000000000002";
const now = 1_800_000_000;
const publicKey = "sb_publishable_synthetic_fixture_only_123456";
const password = "synthetic-password-never-used";
const refresh = "SYNTHETIC_REFRESH_MUST_NOT_LEAK";
const secretError = `sensitive ${password} ${publicKey} ${refresh}`;
const policy = {
  productionProjectRefs: [PRODUCTION_PROJECT_REF],
  approvedTargets: [{ environment: "staging", origin: supabase, projectRef: project }],
};
const env = {
  BFF_APP_ENV: "staging",
  BFF_APP_ORIGIN: origin,
  BFF_SUPABASE_URL: supabase,
  BFF_SUPABASE_PROJECT_REF: project,
  BFF_SUPABASE_PUBLISHABLE_KEY: publicKey,
  BFF_SESSION_KEY: Buffer.alloc(32, 7).toString("base64url"),
  BFF_TARGET_POLICY: JSON.stringify(policy),
};
const config = validateConfig(env);
const csrf = "a".repeat(43);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const jwt = (patch: Record<string, unknown> = {}) =>
  [
    { alg: "HS256" },
    {
      sub: userId,
      exp: now + 3600,
      iss: `${supabase}/auth/v1`,
      aud: "authenticated",
      role: "authenticated",
      ...patch,
    },
  ]
    .map((v) => Buffer.from(JSON.stringify(v)).toString("base64url"))
    .join(".") + ".syntheticSignature";
const access = jwt();
const userResponse = () =>
  json({
    id: userId,
    email: "synthetic@example.test",
    user_metadata: { role: "admin", finance: true },
    app_metadata: { role: "admin" },
    staff_pin: "synthetic",
  });
function authTransport() {
  return vi.fn<Transport>(async (url, init) => {
    if (url === `${supabase}/auth/v1/token?grant_type=password` && init.method === "POST") {
      return json({
        access_token: access,
        refresh_token: refresh,
        token_type: "bearer",
        expires_in: 3600,
      });
    }
    if (url === `${supabase}/auth/v1/user` && init.method === "GET") {
      expect(new Headers(init.headers).get("Authorization")).toBe(`Bearer ${access}`);
      return userResponse();
    }
    if (url === `${supabase}/auth/v1/logout?scope=local` && init.method === "POST") {
      expect(new Headers(init.headers).get("Authorization")).toBe(`Bearer ${access}`);
      return new Response(null, { status: 204 });
    }
    throw new Error("UNEXPECTED_OUTBOUND_TARGET");
  });
}
function request(path: string, init: RequestInit = {}) {
  return new Request(origin + path, init);
}
function mutation(path: string, body?: unknown, jar = `${CSRF_COOKIE}=${csrf}`) {
  return request(path, {
    method: "POST",
    headers: {
      Origin: origin,
      "X-CSRF-Token": csrf,
      Cookie: jar,
      "Content-Type": "application/json",
      "Sec-Fetch-Site": "same-origin",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
function run(req: Request, transport = authTransport(), time = now) {
  return handleApiRequest(req, { environment: env, transport, now: () => time });
}
function cookie(response: Response, name: string): string {
  const found = response.headers.getSetCookie().find((v) => v.startsWith(name + "="));
  if (!found) throw new Error("MISSING_TEST_COOKIE");
  return found.split(";")[0] ?? "";
}
async function login() {
  return run(mutation("/api/v2/auth/login", { email: "customer@example.test", password }));
}
async function sessionCookie() {
  return cookie(await login(), SESSION_COOKIE);
}
const storeFixture = {
  id: userId,
  slug: "fictional-shop",
  name: "Synthetic Shop",
  category: "bakery",
  distance_km: 1.2,
  address: "Fictional address",
  emoji: "S",
  allergens: "Synthetic",
  trust_badge: "Synthetic",
  rating: 4,
  review_count: 0,
  created_at: "2026-01-01T00:00:00Z",
};
const bagFixture = {
  id: otherId,
  store_id: userId,
  title: "Synthetic Bag",
  original_price: 100,
  min_value: 80,
  rescue_price: 40,
  stock: 2,
  pickup_window: "Synthetic window",
  opens_at: "2026-01-01T10:00:00Z",
  closes_at: "2026-01-01T12:00:00Z",
  active_date: "2026-01-01",
  created_at: null,
  availability: "opens_later" as const,
  reservationOpensAt: "2026-01-01T08:30:00Z",
  reservationClosesAt: "2026-01-01T09:45:00Z",
  pickupStartsAt: "2026-01-01T10:00:00Z",
  pickupEndsAt: "2026-01-01T12:00:00Z",
};

beforeEach(() => {
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("UNEXPECTED_REAL_NETWORK");
    }),
  );
});
afterEach(() => {
  // Tests must use injected mocks. Even an accidental real fetch fails the test.
  expect(fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("explicit fail-closed configuration", () => {
  it("accepts only a complete synthetic configuration", () =>
    expect(validateConfig(env)).toEqual(config));
  it.each(Object.keys(env))("rejects missing %s", (name) => {
    const input: Record<string, unknown> = { ...env };
    delete input[name];
    expect(() => validateConfig(input)).toThrow("CONFIG_UNAVAILABLE");
  });
  it.each([
    { BFF_APP_ENV: "production" },
    { BFF_APP_ENV: "preview" },
    { BFF_APP_ORIGIN: "http://app.example.test" },
    { BFF_APP_ORIGIN: `${origin}/path` },
    { BFF_APP_ORIGIN: "https://user:password@app.example.test" },
    { BFF_SUPABASE_URL: `${supabase}.attacker.test` },
    { BFF_SUPABASE_URL: `${supabase}/rest/v1` },
    { BFF_SUPABASE_PROJECT_REF: "zzzzzzzzzzzzzzzzzzzz" },
    { BFF_SUPABASE_PUBLISHABLE_KEY: "sb_secret_synthetic" },
    { BFF_SESSION_KEY: "too-short" },
    { BFF_SESSION_KEY: "b".repeat(43) },
    { BFF_TARGET_POLICY: "{}" },
    { BFF_TARGET_POLICY: JSON.stringify({ ...policy, productionProjectRefs: [] }) },
    {
      BFF_TARGET_POLICY: JSON.stringify({
        ...policy,
        approvedTargets: [...policy.approvedTargets, ...policy.approvedTargets],
      }),
    },
    {
      BFF_TARGET_POLICY: JSON.stringify({
        ...policy,
        productionProjectRefs: [PRODUCTION_PROJECT_REF, project],
      }),
    },
  ])("rejects invalid/contradictory settings %#", (patch) =>
    expect(() => validateConfig({ ...env, ...patch })).toThrow("CONFIG_UNAVAILABLE"),
  );
  it("ignores VITE fallbacks and rejects config before any outbound request", async () => {
    const transport = authTransport();
    const response = await handleApiRequest(request("/api/v2/catalog/stores"), {
      environment: {
        VITE_SUPABASE_URL: supabase,
        VITE_SUPABASE_ANON_KEY: publicKey,
      },
      transport,
    });
    expect(response.status).toBe(503);
    expect(transport).not.toHaveBeenCalled();
    expect(await response.text()).toBe('{"error":{"code":"CONFIG_UNAVAILABLE"}}');
  });
  it("runtime entry fails closed with absent bindings and never fetches", async () => {
    const req = request("/api/v2/catalog/stores");
    Object.defineProperty(req, "runtime", { value: { cloudflare: { env: {} } } });
    expect((await apiV2Entry(req)).status).toBe(503);
  });
});

describe("Origin, CSRF and request boundary", () => {
  it("bootstraps HttpOnly CSRF without Auth calls", async () => {
    const transport = authTransport();
    const response = await run(request("/api/v2/auth/session"), transport);
    const body = await response.json();
    expect(body).toMatchObject({
      authenticated: false,
      user: null,
      capabilities: [],
      expiresAt: null,
    });
    expect(body.csrfToken).toMatch(/^[\w-]{43}$/);
    expect(cookie(response, CSRF_COOKIE)).toBe(`${CSRF_COOKIE}=${body.csrfToken}`);
    expect(transport).not.toHaveBeenCalled();
    expect(response.headers.get("set-cookie")).toContain("Path=/; HttpOnly; Secure; SameSite=Lax");
    expect(response.headers.get("set-cookie")).not.toContain("Domain=");
  });
  it.each(["origin", "x-csrf-token", "cookie"])(
    "rejects missing %s before login transport",
    async (header) => {
      const req = mutation("/api/v2/auth/login", { email: "customer@example.test", password });
      req.headers.delete(header);
      const transport = authTransport();
      expect((await run(req, transport)).status).toBe(403);
      expect(transport).not.toHaveBeenCalled();
    },
  );
  it.each([
    ["origin", `${origin}.attacker.test`],
    ["origin", "null"],
    ["x-csrf-token", "b".repeat(43)],
    ["sec-fetch-site", "same-site"],
    ["sec-fetch-site", "cross-site"],
  ])("rejects hostile %s %#", async (header, value) => {
    const req = mutation("/api/v2/auth/logout");
    req.headers.set(header, value);
    const transport = authTransport();
    expect((await run(req, transport)).status).toBe(403);
    expect(transport).not.toHaveBeenCalled();
  });
  it.each(["cross-site", "same-site"])("rejects session bootstrap from %s", async (site) => {
    expect(
      (await run(request("/api/v2/auth/session", { headers: { "Sec-Fetch-Site": site } }))).status,
    ).toBe(403);
  });
  it("does not trust forwarded Origin/Host headers", async () => {
    const req = mutation("/api/v2/auth/logout");
    req.headers.delete("origin");
    req.headers.set("x-forwarded-host", "app.example.test");
    expect((await run(req)).status).toBe(403);
    expect(
      (await run(new Request("https://other.example.test/api/v2/catalog/stores"))).status,
    ).toBe(403);
  });
  it("rejects duplicate security cookies", async () => {
    const req = request("/api/v2/auth/session", {
      headers: { Cookie: `${CSRF_COOKIE}=${csrf}; ${CSRF_COOKIE}=${csrf}` },
    });
    expect((await run(req)).status).toBe(400);
  });
  it.each([
    "/api/v2/auth/login",
    "/api/v2/auth/logout",
    "/api/v2/auth/session",
    "/api/v2/auth/access",
    "/api/v2/catalog/stores",
    "/api/v2/catalog/bags",
  ])("returns JSON 405 for disallowed methods on %s", async (path) => {
    const response = await run(request(path, { method: "DELETE" }));
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toMatch(/^(POST|GET)$/);
    expect(response.headers.get("content-type")).toContain("application/json");
  });
  it.each(["/api/v2/orders", "/api/v2/auth/login/", "/api/v2/auth/session?token=synthetic"])(
    "rejects unexpected paths/query %#",
    async (path) => {
      expect([400, 404]).toContain((await run(request(path))).status);
    },
  );
  it.each([
    { email: "invalid", password },
    { email: "customer@example.test", password: "" },
    { email: "customer@example.test", password, role: "admin" },
    { email: "customer@example.test", password: "x".repeat(129) },
  ])("rejects invalid credentials body %#", async (body) => {
    const transport = authTransport();
    expect((await run(mutation("/api/v2/auth/login", body), transport)).status).toBe(400);
    expect(transport).not.toHaveBeenCalled();
  });
  it("rejects unsupported content type and oversized bodies", async () => {
    const req = mutation("/api/v2/auth/login", {});
    req.headers.set("Content-Type", "text/plain");
    expect((await run(req)).status).toBe(400);
    const big = mutation("/api/v2/auth/login", {});
    big.headers.set("Content-Length", "5000");
    expect((await run(big)).status).toBe(413);
    expect((await run(mutation("/api/v2/auth/login", { password: "x".repeat(5000) }))).status).toBe(
      413,
    );
  });
});

describe("login request stream", () => {
  function openBody(signal?: AbortSignal, onCancel = vi.fn<() => void | Promise<void>>()) {
    let stream!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        stream = controller;
      },
      cancel: onCancel,
    });
    const init: RequestInit & { duplex: "half" } = {
      method: "POST",
      body,
      duplex: "half",
      ...(signal ? { signal } : {}),
      headers: {
        Origin: origin,
        "X-CSRF-Token": csrf,
        Cookie: `${CSRF_COOKIE}=${csrf}`,
        "Content-Type": "application/json",
      },
    };
    const req = request("/api/v2/auth/login", init);
    const transport = authTransport();
    return {
      req,
      transport,
      onCancel,
      body,
      end: () => stream.close(),
      send: (chunk: string) => stream.enqueue(new TextEncoder().encode(chunk)),
    };
  }

  async function expectFailure(
    result: Promise<Response>,
    fixture: ReturnType<typeof openBody>,
    status: number,
    code: string,
  ) {
    const response = await result;
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: { code } });
    expect(fixture.transport).not.toHaveBeenCalled();
    expect(fixture.body.locked).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  }

  it.each([false, true])(
    "enforces the overall deadline even with ongoing input (%s)",
    async (slow) => {
      vi.useFakeTimers();
      const fixture = openBody();
      const result = run(fixture.req, fixture.transport);
      await vi.advanceTimersByTimeAsync(6000);
      if (slow) fixture.send('{"email":');
      await vi.advanceTimersByTimeAsync(2000);
      await expectFailure(result, fixture, 408, "REQUEST_TIMEOUT");
      expect(fixture.onCancel).toHaveBeenCalledTimes(1);
    },
  );

  it("accepts a complete valid stream within the deadline", async () => {
    vi.useFakeTimers();
    const fixture = openBody();
    const result = run(fixture.req, fixture.transport);
    fixture.send('{"email":"customer@example.test",');
    await vi.advanceTimersByTimeAsync(7999);
    fixture.send(`"password":${JSON.stringify(password)}}`);
    fixture.end();
    expect((await result).status).toBe(200);
    expect(fixture.transport).toHaveBeenCalledTimes(2);
    expect(fixture.body.locked).toBe(false);
    expect(fixture.onCancel).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["before", "during"])("cancels when aborted %s the read", async (when) => {
    vi.useFakeTimers();
    const abort = new AbortController();
    const fixture = openBody(abort.signal);
    const getReader = vi.spyOn(fixture.body, "getReader");
    if (when === "before") abort.abort(new Error(secretError));
    const result = run(fixture.req, fixture.transport);
    if (when === "during") {
      expect(fixture.body.locked).toBe(true);
      abort.abort(new Error(secretError));
    } else {
      expect(getReader).not.toHaveBeenCalled();
    }
    await expectFailure(result, fixture, 400, "REQUEST_ABORTED");
    expect(fixture.onCancel).toHaveBeenCalledTimes(1);
  });

  it.each(["pending", "rejects"])(
    "rejects an oversized stream when cleanup %s",
    async (cleanup) => {
      vi.useFakeTimers();
      const onCancel = vi.fn(() =>
        cleanup === "pending"
          ? new Promise<void>(() => {})
          : Promise.reject(new Error(secretError)),
      );
      const fixture = openBody(undefined, onCancel);
      const result = run(fixture.req, fixture.transport);
      fixture.send("x".repeat(4097));
      await expectFailure(result, fixture, 413, "PAYLOAD_TOO_LARGE");
      expect(onCancel).toHaveBeenCalledTimes(1);
    },
  );

  it("returns on timeout and releases the lock even if cancellation never settles", async () => {
    vi.useFakeTimers();
    const fixture = openBody(
      undefined,
      vi.fn(() => new Promise<void>(() => {})),
    );
    const result = run(fixture.req, fixture.transport);
    await vi.advanceTimersByTimeAsync(8000);
    await expectFailure(result, fixture, 408, "REQUEST_TIMEOUT");
    expect(fixture.onCancel).toHaveBeenCalledTimes(1);
  });

  it("rejects malformed JSON without an upstream call", async () => {
    vi.useFakeTimers();
    const fixture = openBody();
    const result = run(fixture.req, fixture.transport);
    fixture.send("{");
    fixture.end();
    await expectFailure(result, fixture, 400, "BAD_REQUEST");
  });
});

describe("bounded session lifecycle without refresh", () => {
  it("logs in with verified identity, encrypts the token and discards refresh/metadata", async () => {
    const response = await login();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({
      authenticated: true,
      user: { id: userId },
      capabilities: [],
      expiresAt: new Date((now + 3600) * 1000).toISOString(),
      csrfToken: expect.any(String),
    });
    const sealed = cookie(response, SESSION_COOKIE).slice(SESSION_COOKIE.length + 1);
    expect(await readSession(config, sealed, now)).toMatchObject({
      accessToken: access,
      userId,
      expiresAt: now + 3600,
    });
    const exposed = JSON.stringify(body) + response.headers.getSetCookie().join(" ");
    for (const sensitive of [access, refresh, password, publicKey, "user_metadata", "staff_pin"])
      expect(exposed).not.toContain(sensitive);
    for (const value of response.headers.getSetCookie()) {
      expect(value).toContain("HttpOnly; Secure; SameSite=Lax");
      expect(value).not.toContain("Domain=");
    }
    expect(response.headers.getSetCookie().find((v) => v.startsWith(SESSION_COOKIE))).toContain(
      "Max-Age=3600",
    );
  });
  it("rotates encrypted cookie and CSRF on each successful login", async () => {
    const a = await login();
    const b = await login();
    expect(cookie(a, SESSION_COOKIE)).not.toBe(cookie(b, SESSION_COOKIE));
    expect(cookie(a, CSRF_COOKIE)).not.toBe(cookie(b, CSRF_COOKIE));
  });
  it("verifies session with Auth and does not rotate on concurrent GETs", async () => {
    const jar = `${await sessionCookie()}; ${CSRF_COOKIE}=${csrf}`;
    const transport = authTransport();
    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        run(request("/api/v2/auth/session", { headers: { Cookie: jar } }), transport),
      ),
    );
    expect(transport).toHaveBeenCalledTimes(4);
    for (const response of results) {
      expect(response.status).toBe(200);
      expect(response.headers.getSetCookie()).toEqual([]);
      expect(await response.json()).toMatchObject({ user: { id: userId }, capabilities: [] });
    }
    expect(transport.mock.calls.every(([url]) => url === `${supabase}/auth/v1/user`)).toBe(true);
  });
  it("expires without refresh or deleting newer cookies; logout can clear expired cookie", async () => {
    const jar = `${await sessionCookie()}; ${CSRF_COOKIE}=${csrf}`;
    const transport = authTransport();
    const expired = await run(
      request("/api/v2/auth/session", { headers: { Cookie: jar } }),
      transport,
      now + 3600,
    );
    expect(expired.status).toBe(401);
    expect(expired.headers.getSetCookie()).toEqual([]);
    expect(transport).not.toHaveBeenCalled();
    const logout = await run(
      mutation("/api/v2/auth/logout", undefined, jar),
      transport,
      now + 3600,
    );
    expect(logout.status).toBe(200);
    expect(logout.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(transport).not.toHaveBeenCalled();
  });
  it.each(["iv", "ciphertext", "tag"])(
    "rejects a deterministic %s bit flip before Auth",
    async (part) => {
      const sealed = (await sessionCookie()).slice(SESSION_COOKIE.length + 1);
      const [iv, encrypted] = sealed.split(".");
      if (!iv || !encrypted) throw new Error("MISSING_COOKIE_SEGMENT");
      const bytes = Buffer.from(part === "iv" ? iv : encrypted, "base64url");
      // Web Crypto appends the 16-byte GCM tag after the ciphertext.
      const index = part === "tag" ? bytes.length - 1 : 0;
      const byte = bytes[index];
      if (byte === undefined) throw new Error("MISSING_COOKIE_BYTE");
      bytes[index] = byte ^ 1;
      const changed = bytes.toString("base64url");
      const tampered = part === "iv" ? `${changed}.${encrypted}` : `${iv}.${changed}`;
      expect(tampered).not.toBe(sealed);
      const transport = authTransport();
      const response = await run(
        request("/api/v2/auth/session", {
          headers: {
            Cookie: `${SESSION_COOKIE}=${tampered}; ${CSRF_COOKIE}=${csrf}`,
          },
        }),
        transport,
      );
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({
        error: { code: "UNAUTHENTICATED" },
        csrfToken: csrf,
      });
      expect(response.headers.getSetCookie()).toEqual([]);
      expect(transport).not.toHaveBeenCalled();
    },
  );
  it("rejects invalid format, wrong key, AAD mismatch, future and oversized cookies", async () => {
    const sealed = (await sessionCookie()).slice(SESSION_COOKIE.length + 1);
    await expect(readSession(config, "invalid", now)).rejects.toThrow("UNAUTHENTICATED");
    await expect(
      readSession(
        { ...config, sessionKey: Buffer.alloc(32, 8).toString("base64url") },
        sealed,
        now,
      ),
    ).rejects.toThrow();
    await expect(
      readSession({ ...config, appOrigin: "https://other.example.test" }, sealed, now),
    ).rejects.toThrow();
    await expect(
      readSession({ ...config, environment: "development" }, sealed, now),
    ).rejects.toThrow();
    await expect(
      readSession({ ...config, supabaseUrl: "https://other.example.test" }, sealed, now),
    ).rejects.toThrow();
    await expect(readSession(config, sealed, now - 1)).rejects.toThrow();
    await expect(readSession(config, "a".repeat(3801), now)).rejects.toThrow();
  });
  it("fails closed on session subject mismatch and Auth rejection", async () => {
    const jar = `${await sessionCookie()}; ${CSRF_COOKIE}=${csrf}`;
    for (const result of [
      json({ id: otherId }),
      json({ id: userId, is_anonymous: true }),
      json({}, 401),
    ]) {
      const transport = vi.fn<Transport>(async () => result);
      const response = await run(
        request("/api/v2/auth/session", { headers: { Cookie: jar } }),
        transport,
      );
      expect(response.status).toBe(401);
      expect(response.headers.getSetCookie()).toEqual([]);
    }
  });
  it.each(["admin", "store_owner", "store_staff", "finance"] as const)(
    "denies %s even for a verified account",
    (capability) => {
      expect(() => requireCapability({ id: userId }, capability)).toThrow("FORBIDDEN");
    },
  );
  it("can bootstrap CSRF and log out with a corrupt Auth cookie", async () => {
    const transport = authTransport();
    const response = await run(
      request("/api/v2/auth/session", { headers: { Cookie: `${SESSION_COOKIE}=corrupt` } }),
      transport,
    );
    expect(response.status).toBe(401);
    const body = await response.json();
    expect(body.error).toEqual({ code: "UNAUTHENTICATED" });
    expect(response.headers.getSetCookie().every((v) => v.startsWith(CSRF_COOKIE))).toBe(true);
    const req = mutation(
      "/api/v2/auth/logout",
      undefined,
      `${SESSION_COOKIE}=corrupt; ${cookie(response, CSRF_COOKIE)}`,
    );
    req.headers.set("X-CSRF-Token", body.csrfToken);
    expect((await run(req, transport)).status).toBe(200);
    expect(transport).not.toHaveBeenCalled();
  });
  it("logout revokes only this provider session and clears both local security values", async () => {
    const jar = `${await sessionCookie()}; ${CSRF_COOKIE}=${csrf}`;
    const transport = authTransport();
    const response = await run(mutation("/api/v2/auth/logout", undefined, jar), transport);
    expect(response.status).toBe(200);
    expect(transport).toHaveBeenCalledTimes(1);
    expect(transport.mock.calls[0]?.[0]).toBe(`${supabase}/auth/v1/logout?scope=local`);
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(cookie(response, CSRF_COOKIE)).not.toBe(`${CSRF_COOKIE}=${csrf}`);
  });
  it("clears local auth after a failed provider logout, reporting the failure", async () => {
    const jar = `${await sessionCookie()}; ${CSRF_COOKIE}=${csrf}`;
    const transport = vi.fn<Transport>(async () => {
      throw new Error(secretError);
    });
    const response = await run(mutation("/api/v2/auth/logout", undefined, jar), transport);
    expect(response.status).toBe(502);
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(await response.text()).toBe('{"error":{"code":"AUTH_UNAVAILABLE"}}');
    expect(transport).toHaveBeenCalledTimes(1);
  });
  it("logout is idempotent without a session and requires an empty body", async () => {
    const transport = authTransport();
    expect((await run(mutation("/api/v2/auth/logout"), transport)).status).toBe(200);
    expect((await run(mutation("/api/v2/auth/logout", {}), transport)).status).toBe(400);
    expect(transport).not.toHaveBeenCalled();
  });
  it("never issues a cookie above the browser size bound", async () => {
    await expect(
      setSession(
        new Response(),
        config,
        { accessToken: "x".repeat(4000), user: { id: userId }, expiresAt: now + 60 },
        now,
      ),
    ).rejects.toThrow("AUTH_UNAVAILABLE");
  });
});

describe("authenticated access projection", () => {
  const accessPath = "/api/v2/auth/access";
  const storeId = "10000000-0000-4000-8000-000000000003";
  const otherStore = "10000000-0000-4000-8000-000000000004";
  const enabledEnv = { ...env, BFF_AUTHORIZATION_RPC_ENABLED: "true" };
  const snapshot = {
    version: 1,
    subject: userId,
    stores: [{ storeId, role: "staff", status: "active" }],
    system: [],
  };
  const authUrl = supabase + "/auth/v1/user";
  const rpcUrl = supabase + "/rest/v1/rpc/get_my_access_v1";

  function grantTransport(grants: () => Response, auth: () => Response = userResponse) {
    return vi.fn<Transport>(async (url, init) => {
      expect(new Headers(init.headers).get("Authorization")).toBe("Bearer " + access);
      if (url === authUrl && init.method === "GET") return auth();
      expect(url).toBe(rpcUrl);
      expect(init.method).toBe("POST");
      expect(new Headers(init.headers).get("apikey")).toBe(publicKey);
      expect(init.body).toBe("{}");
      expect(init.cache).toBe("no-store");
      expect(init.redirect).toBe("manual");
      expect(init.credentials).toBe("omit");
      return grants();
    });
  }

  async function accessRequest() {
    return request(accessPath, { headers: { Cookie: await sessionCookie() } });
  }

  function runAccess(req: Request, transport: Transport, time = now) {
    return handleApiRequest(req, { environment: enabledEnv, transport, now: () => time });
  }

  it.each(["missing", "corrupt", "expired"])(
    "rejects a %s session before transport",
    async (kind) => {
      const transport = vi.fn<Transport>();
      const req = kind === "expired" ? await accessRequest() : request(accessPath);
      if (kind === "corrupt") req.headers.set("Cookie", SESSION_COOKIE + "=corrupt");
      const response = await runAccess(req, transport, kind === "expired" ? now + 3600 : now);
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: { code: "UNAUTHENTICATED" } });
      expect(transport).not.toHaveBeenCalled();
    },
  );

  it.each([
    { id: userId, is_anonymous: true },
    { id: otherId, is_anonymous: false },
  ])(
    "rejects a provider-anonymous or mismatched identity before the grants call %#",
    async (user) => {
      const transport = grantTransport(
        () => json(snapshot),
        () => json(user),
      );
      const response = await runAccess(await accessRequest(), transport);
      expect(response.status).toBe(401);
      expect(transport.mock.calls.map(([url]) => url)).toEqual([authUrl]);
    },
  );

  it("keeps the grant RPC off by default and ignores a client opt-in header", async () => {
    const req = await accessRequest();
    req.headers.set("BFF_AUTHORIZATION_RPC_ENABLED", "true");
    const transport = grantTransport(() => json(snapshot));
    const response = await run(req, transport);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: { code: "AUTHORIZATION_UNAVAILABLE" } });
    expect(transport.mock.calls.map(([url]) => url)).toEqual([authUrl]);
  });

  it("projects only effective capabilities and uses the sealed token despite client claims", async () => {
    const req = await accessRequest();
    req.headers.set("Authorization", "Bearer forged");
    req.headers.set("X-Role", "owner");
    req.headers.set("X-Store-Id", otherStore);
    const transport = grantTransport(() =>
      json({
        ...snapshot,
        stores: [...snapshot.stores, { storeId: otherStore, role: "owner", status: "revoked" }],
        system: [
          { capability: "finance.reconcile", status: "active" },
          { capability: "admin.operations", status: "revoked" },
        ],
      }),
    );
    const response = await runAccess(req, transport);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("vary")).toBe("Cookie, Origin");
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(await response.json()).toEqual({
      subject: userId,
      stores: [{ storeId, actions: ["operations.read", "orders.fulfill"] }],
      system: ["finance.reconcile"],
    });
    expect(transport.mock.calls.map(([url]) => url)).toEqual([authUrl, rpcUrl]);
  });

  const nativeSnapshots = [
    {
      payload: process.env["CBT_PR02_NATIVE_OWNER"],
      subject: "a0000000-0000-4000-8000-000000000001",
      store: "10000000-0000-4000-8000-000000000001",
      actions: [
        "dashboard.read",
        "operations.read",
        "inventory.manage",
        "bags.configure",
        "orders.fulfill",
      ],
      system: [],
    },
    {
      payload: process.env["CBT_PR02_NATIVE_STAFF"],
      subject: "a0000000-0000-4000-8000-000000000002",
      store: "10000000-0000-4000-8000-000000000002",
      actions: ["operations.read", "orders.fulfill"],
      system: ["finance.reconcile"],
    },
  ];

  it.runIf(nativeSnapshots.some(({ payload }) => payload !== undefined)).each(nativeSnapshots)(
    "accepts native PostgreSQL snapshot for $subject through the BFF adapter",
    async ({ payload, subject, store, actions, system }) => {
      expect(payload).toBeTruthy();
      const token = jwt({ sub: subject });
      const sealed = new Response();
      await setSession(
        sealed,
        config,
        { user: { id: subject }, accessToken: token, expiresAt: now + 3600 },
        now,
      );
      const req = request(accessPath, { headers: { Cookie: cookie(sealed, SESSION_COOKIE) } });
      const transport = vi.fn<Transport>(async (url, init) => {
        expect(new Headers(init.headers).get("Authorization")).toBe(`Bearer ${token}`);
        if (url === authUrl) return json({ id: subject, is_anonymous: false });
        expect(url).toBe(rpcUrl);
        expect(init.method).toBe("POST");
        expect(init.body).toBe("{}");
        return new Response(payload, { headers: { "Content-Type": "application/json" } });
      });
      const response = await runAccess(req, transport);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        subject,
        stores: [{ storeId: store, actions }],
        system,
      });
      expect(transport.mock.calls.map(([url]) => url)).toEqual([authUrl, rpcUrl]);
    },
  );

  it.each([
    { stores: [], system: [] },
    {
      stores: [{ storeId, role: "staff", status: "revoked" }],
      system: [{ capability: "admin.operations", status: "revoked" }],
    },
  ])("returns 403 for a verified user with no active grants %#", async (grants) => {
    const response = await runAccess(
      await accessRequest(),
      grantTransport(() => json({ ...snapshot, ...grants })),
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: { code: "FORBIDDEN" } });
  });

  it.each([
    ["RPC outage", () => json({ details: secretError }, 503)],
    ["RPC absent", () => json({ details: secretError }, 404)],
    ["database size rejection", () => json({ code: "54000", details: secretError }, 500)],
    [
      "rejected transport",
      () => {
        throw new Error(secretError);
      },
    ],
    ["invalid JSON", () => new Response(secretError)],
    ["different snapshot subject", () => json({ ...snapshot, subject: otherId })],
    ["malformed grant role", () => json({ ...snapshot, stores: [{ storeId, role: "admin" }] })],
    [
      "unsupported capability",
      () => json({ ...snapshot, system: [{ capability: "finance.payout", status: "active" }] }),
    ],
    [
      "conflicting grants for the same store",
      () =>
        json({
          ...snapshot,
          stores: [...snapshot.stores, { storeId, role: "owner", status: "revoked" }],
        }),
    ],
  ] as const)("fails closed with a sanitized 503 for %s", async (_label, grants) => {
    const response = await runAccess(await accessRequest(), grantTransport(grants));
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ error: { code: "AUTHORIZATION_UNAVAILABLE" } });
  });

  it.each(["userId", "role", "storeId"])("rejects a client-selected %s query", async (field) => {
    const req = request(accessPath + "?" + field + "=" + otherId, {
      headers: { Cookie: await sessionCookie() },
    });
    const transport = vi.fn<Transport>();
    expect((await runAccess(req, transport)).status).toBe(400);
    expect(transport).not.toHaveBeenCalled();
  });

  it("rejects a cross-site capability read before the Auth or grant calls", async () => {
    const req = await accessRequest();
    req.headers.set("Sec-Fetch-Site", "cross-site");
    const transport = vi.fn<Transport>();
    expect((await runAccess(req, transport)).status).toBe(403);
    expect(transport).not.toHaveBeenCalled();
  });

  it("rejects a session expiring while the grant source responds", async () => {
    let time = now;
    const req = await accessRequest();
    const transport = grantTransport(() => {
      time += 3600;
      return json(snapshot);
    });
    const response = await handleApiRequest(req, {
      environment: enabledEnv,
      transport,
      now: () => time,
    });
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: { code: "UNAUTHENTICATED" } });
  });
});

describe("Auth upstream validation", () => {
  it.each([400, 401, 403, 429, 500, 302])(
    "sanitizes login failure %i without retry",
    async (status) => {
      const transport = vi.fn<Transport>(async () => json({ error: secretError }, status));
      const response = await run(
        mutation("/api/v2/auth/login", { email: "customer@example.test", password }),
        transport,
      );
      expect(response.status).toBe(
        status === 429 ? 429 : status < 500 && status >= 400 ? 401 : 502,
      );
      expect(await response.text()).not.toContain(secretError);
      expect(transport).toHaveBeenCalledTimes(1);
    },
  );
  it.each([
    { exp: now },
    { nbf: now + 60 },
    { sub: otherId },
    { iss: "https://other.example.test/auth/v1" },
    { aud: "other" },
    { role: "service_role" },
  ])("rejects token inconsistency %# after Auth check", async (claims) => {
    const transport = vi
      .fn<Transport>()
      .mockResolvedValueOnce(
        json({ access_token: jwt(claims), token_type: "bearer", expires_in: 3600 }),
      )
      .mockResolvedValueOnce(userResponse());
    await expect(
      createAuthAdapter(config, transport, () => now).login("customer@example.test", password),
    ).rejects.toThrow("AUTH_UNAVAILABLE");
  });
  it("caps lifetime at the shortest of provider/JWT/60 minutes", async () => {
    for (const [expiresIn, exp, expected] of [
      [100, now + 1000, now + 100],
      [1000, now + 50, now + 50],
      [7200, now + 7200, now + 3600],
    ]) {
      const transport = vi
        .fn<Transport>()
        .mockResolvedValueOnce(
          json({ access_token: jwt({ exp }), token_type: "bearer", expires_in: expiresIn }),
        )
        .mockResolvedValueOnce(userResponse());
      expect(
        (
          await createAuthAdapter(config, transport, () => now).login(
            "customer@example.test",
            password,
          )
        ).expiresAt,
      ).toBe(expected);
    }
  });
  it("never logs provider exceptions and always returns no-store JSON", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const transport = vi.fn<Transport>(async () => {
      throw new Error(secretError);
    });
    const response = await run(
      mutation("/api/v2/auth/login", { email: "customer@example.test", password }),
      transport,
    );
    expect(log).not.toHaveBeenCalled();
    expect(await response.text()).toBe('{"error":{"code":"AUTH_UNAVAILABLE"}}');
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("pragma")).toBe("no-cache");
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("catalog projections and query constraints", () => {
  const approvedFields = {
    stores: [
      "id",
      "slug",
      "name",
      "category",
      "distance_km",
      "address",
      "emoji",
      "allergens",
      "trust_badge",
      "rating",
      "review_count",
      "created_at",
    ],
    bags: [
      "id",
      "store_id",
      "title",
      "original_price",
      "min_value",
      "rescue_price",
      "stock",
      "pickup_window",
      "opens_at",
      "closes_at",
      "active_date",
      "created_at",
      "availability",
      "reservationOpensAt",
      "reservationClosesAt",
      "pickupStartsAt",
      "pickupEndsAt",
    ],
  };
  it.each(["stores", "bags"] as const)(
    "reads only approved %s view, never forwards cookies/tokens",
    async (kind) => {
      const fixture = kind === "stores" ? storeFixture : bagFixture;
      const transport = vi.fn<Transport>(async () =>
        json([
          {
            ...fixture,
            staff_pin: "SENSITIVE",
            bank_info: "SENSITIVE",
            customer_phone: "SENSITIVE",
          },
        ]),
      );
      const response = await run(
        request(`/api/v2/catalog/${kind}?limit=2&offset=0`, {
          headers: { Cookie: "anything=secret", Authorization: "Bearer secret" },
        }),
        transport,
      );
      expect(response.status).toBe(200);
      const payload = await response.json();
      const publicFixture = kind === "stores" ? { ...fixture, publicEligible: true } : fixture;
      expect(Object.keys(payload.items[0])).toEqual(Object.keys(publicFixture));
      expect(payload).toEqual({
        items: [publicFixture],
        pagination: { limit: 2, offset: 0, returned: 1 },
      });
      const call = transport.mock.calls[0];
      if (!call) throw new Error("MISSING_CALL");
      const [url, init] = call;
      const parsed = new URL(url);
      expect(parsed.pathname).toBe(
        `/rest/v1/${kind === "stores" ? "catalog_stores" : "catalog_reservation_bags_v1"}`,
      );
      expect(parsed.searchParams.get("select")).toBe(approvedFields[kind].join(","));
      expect(new Headers(init.headers).get("authorization")).toBeNull();
      expect(new Headers(init.headers).get("cookie")).toBeNull();
      expect(init.method).toBe("GET");
      expect(init.redirect).toBe("manual");
      expect(init.credentials).toBe("omit");
    },
  );
  it("returns scheduled opens_later bags from catalog_reservation_bags_v1 even when BFF_RESERVATIONS_ENABLED is false, while keeping reservation endpoints disabled", async () => {
    const transport = vi.fn<Transport>(async () => json([bagFixture]));
    const offEnv = { ...env, BFF_RESERVATIONS_ENABLED: "false" };
    const catalogRes = await handleApiRequest(
      request("/api/v2/catalog/bags?limit=20&offset=0"),
      { environment: offEnv, transport, now: () => now },
    );
    expect(catalogRes.status).toBe(200);
    const body = await catalogRes.json();
    expect(body.items).toEqual([bagFixture]);
    expect(new URL(transport.mock.calls[0]![0]).pathname).toBe(
      "/rest/v1/catalog_reservation_bags_v1",
    );

    const jar = `${CSRF_COOKIE}=${csrf}; ${await sessionCookie()}`;
    const createRes = await handleApiRequest(
      request("/api/v2/reservations", {
        method: "POST",
        headers: {
          Origin: origin,
          "X-CSRF-Token": csrf,
          Cookie: jar,
          "Content-Type": "application/json",
          "Sec-Fetch-Site": "same-origin",
          "Idempotency-Key": userId,
        },
        body: JSON.stringify({ bagId: otherId, quantity: 1 }),
      }),
      { environment: offEnv, transport, now: () => now },
    );
    expect(createRes.status).toBe(404);
    expect(await createRes.json()).toEqual({ error: { code: "NOT_FOUND" } });

    const listRes = await handleApiRequest(
      request("/api/v2/me/reservations", { headers: { Cookie: jar } }),
      { environment: offEnv, transport, now: () => now },
    );
    expect(listRes.status).toBe(404);
  });
  it.each(["bags", "stores"])("looks up a single %s projection by exact UUID", async (kind) => {
    const transport = vi.fn<Transport>(async () => json([]));
    const response = await run(request(`/api/v2/catalog/${kind}?id=${userId}&limit=1`), transport);
    expect(response.status).toBe(200);
    const search = new URL(transport.mock.calls[0]![0]).searchParams;
    expect(search.get("id")).toBe(`eq.${userId}`);
    expect(search.get("limit")).toBe("1");
    expect((await run(request(`/api/v2/catalog/${kind}?id=bad`), transport)).status).toBe(400);
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("passes validated filters as fixed equality parameters", async () => {
    const transport = vi.fn<Transport>(async () => json([]));
    expect(
      (await run(request("/api/v2/catalog/stores?category=bakery&slug=fictional-shop"), transport))
        .status,
    ).toBe(200);
    expect(new URL(transport.mock.calls[0]?.[0] ?? "").searchParams.get("slug")).toBe(
      "eq.fictional-shop",
    );
    expect(
      (
        await run(
          request(`/api/v2/catalog/bags?store_id=${userId}&active_date=2026-01-01`),
          transport,
        )
      ).status,
    ).toBe(200);
    expect(new URL(transport.mock.calls[1]?.[0] ?? "").searchParams.get("active_date")).toBe(
      "eq.2026-01-01",
    );
  });
  it.each([
    "limit=0",
    "limit=51",
    "limit=-1",
    "limit=2.5",
    "limit=01",
    "offset=-1",
    "offset=10000",
    "limit=1&limit=2",
    "select=staff_pin",
    "or=(id.neq.null)",
    "category=unknown",
    "slug=x%2Cy",
    "__proto__=x",
    "constructor=x",
  ])("rejects invalid store query %s before transport", async (query) => {
    const transport = authTransport();
    expect((await run(request(`/api/v2/catalog/stores?${query}`), transport)).status).toBe(400);
    expect(transport).not.toHaveBeenCalled();
  });
  it.each([
    "store_id=invalid",
    "active_date=0000-01-01",
    "active_date=10000-01-01",
    "active_date=2026-13-01",
    "active_date=2026-01-00",
    "active_date=2026-04-31",
    "active_date=1900-02-29",
    "active_date=2026-02-30",
    "active_date=2026-1-1",
    "category=bakery",
  ])("rejects invalid bag query %s", async (query) => {
    const transport = authTransport();
    expect((await run(request(`/api/v2/catalog/bags?${query}`), transport)).status).toBe(400);
    expect(transport).not.toHaveBeenCalled();
  });
  it.each(["0001-01-01", "2000-02-29", "2026-04-30", "9999-12-31"])(
    "accepts calendar date %s",
    async (date) => {
      const transport = vi.fn<Transport>(async () => json([]));
      expect(
        (await run(request(`/api/v2/catalog/bags?active_date=${date}`), transport)).status,
      ).toBe(200);
      expect(transport).toHaveBeenCalledTimes(1);
      expect(new URL(transport.mock.calls[0]?.[0] ?? "").searchParams.get("active_date")).toBe(
        `eq.${date}`,
      );
    },
  );
  it.each([
    null,
    {},
    [{ ...storeFixture, id: "invalid" }],
    [{ ...storeFixture, rating: 7 }],
    [{ ...storeFixture, name: null }],
  ])("rejects malformed upstream data %#", async (data) => {
    expect(
      (
        await run(
          request("/api/v2/catalog/stores"),
          vi.fn<Transport>(async () => json(data)),
        )
      ).status,
    ).toBe(502);
  });
  it("rejects over-limit page and sanitizes upstream status", async () => {
    expect(
      (
        await run(
          request("/api/v2/catalog/stores?limit=1"),
          vi.fn<Transport>(async () => json([storeFixture, storeFixture])),
        )
      ).status,
    ).toBe(502);
    const response = await run(
      request("/api/v2/catalog/bags"),
      vi.fn<Transport>(async () => json({ message: secretError }, 403)),
    );
    expect(await response.text()).toBe('{"error":{"code":"CATALOG_UNAVAILABLE"}}');
  });
});

describe("transport controls", () => {
  it.each(["pending", "rejects", "throws"])(
    "preserves a controlled upstream error when response cleanup %s",
    async (behavior) => {
      vi.useFakeTimers();
      const providerResponse = new Response("discarded", { status: 500 });
      const body = providerResponse.body;
      if (!body) throw new Error("MISSING_TEST_BODY");
      const cancel = vi.spyOn(body, "cancel").mockImplementation(() => {
        if (behavior === "throws") throw new Error(secretError);
        if (behavior === "rejects") return Promise.reject(new Error(secretError));
        return new Promise<void>(() => {});
      });
      const transport = vi.fn<Transport>().mockResolvedValue(providerResponse);
      const response = await run(request("/api/v2/catalog/stores"), transport);
      expect(response.status).toBe(502);
      expect(await response.json()).toEqual({ error: { code: "CATALOG_UNAVAILABLE" } });
      expect(cancel).toHaveBeenCalledTimes(1);
      expect(transport).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it("times out waiting for headers even if transport ignores abort and discards a late response", async () => {
    vi.useFakeTimers();
    let resolveHeaders!: (response: Response) => void;
    const transport = vi.fn<Transport>(
      () =>
        new Promise((resolve) => {
          resolveHeaders = resolve;
        }),
    );
    const task = run(request("/api/v2/catalog/stores"), transport);
    await vi.advanceTimersByTimeAsync(8000);
    expect((await task).status).toBe(502);
    expect(transport.mock.calls[0]?.[1].signal?.aborted).toBe(true);
    const cancel = vi.fn(() => new Promise<void>(() => {}));
    resolveHeaders(new Response(new ReadableStream({ cancel })));
    await vi.advanceTimersByTimeAsync(0);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("shares one eight-second deadline between late headers and a stalled Auth body", async () => {
    vi.useFakeTimers();
    const cancel = vi.fn(() => new Promise<void>(() => {}));
    const body = new ReadableStream<Uint8Array>({ cancel });
    const transport = vi.fn<Transport>(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve(new Response(body)), 7000);
        }),
    );
    const task = run(
      mutation("/api/v2/auth/login", { email: "customer@example.test", password }),
      transport,
    );
    await vi.advanceTimersByTimeAsync(7999);
    expect(body.locked).toBe(true);
    expect(cancel).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    const response = await task;
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: { code: "AUTH_UNAVAILABLE" } });
    expect(transport.mock.calls[0]?.[1].signal?.aborted).toBe(true);
    expect(transport).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(body.locked).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops a pending response read on client abort and observes rejected cleanup", async () => {
    vi.useFakeTimers();
    const abort = new AbortController();
    const cancel = vi.fn(() => Promise.reject(new Error(secretError)));
    const body = new ReadableStream<Uint8Array>({ cancel });
    const transport = vi.fn<Transport>().mockResolvedValue(new Response(body));
    const task = run(request("/api/v2/catalog/bags", { signal: abort.signal }), transport);
    await vi.advanceTimersByTimeAsync(0);
    expect(body.locked).toBe(true);
    abort.abort(new Error(secretError));
    const response = await task;
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: { code: "CATALOG_UNAVAILABLE" } });
    expect(transport.mock.calls[0]?.[1].signal?.aborted).toBe(true);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(body.locked).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("preserves the response-size cap without waiting for cancellation", async () => {
    vi.useFakeTimers();
    const cancel = vi.fn(() => new Promise<void>(() => {}));
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(1_048_577));
      },
      cancel,
    });
    const transport = vi.fn<Transport>().mockResolvedValue(new Response(body));
    const response = await run(request("/api/v2/catalog/bags"), transport);
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: { code: "CATALOG_UNAVAILABLE" } });
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(body.locked).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("returns successful public JSON and clears the deadline", async () => {
    vi.useFakeTimers();
    const transport = vi.fn<Transport>().mockResolvedValue(json([bagFixture]));
    const response = await run(request("/api/v2/catalog/bags"), transport);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      items: [bagFixture],
      pagination: { limit: 20, offset: 0, returned: 1 },
    });
    expect(transport.mock.calls[0]?.[1]).toMatchObject({
      redirect: "manual",
      credentials: "omit",
      cache: "no-store",
    });
    expect(transport.mock.calls[0]?.[1].signal?.aborted).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("completes logout even if cancellation of its unused provider body never settles", async () => {
    const jar = `${CSRF_COOKIE}=${csrf}; ${await sessionCookie()}`;
    const cancel = vi.fn(() => new Promise<void>(() => {}));
    const transport = vi
      .fn<Transport>()
      .mockResolvedValue(new Response(new ReadableStream({ cancel })));
    const response = await run(mutation("/api/v2/auth/logout", undefined, jar), transport);
    expect(response.status).toBe(200);
    expect(
      response.headers.getSetCookie().some((value) => value.startsWith(`${SESSION_COOKIE}=;`)),
    ).toBe(true);
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("aborts timeout without retries or raw diagnostics", async () => {
    vi.useFakeTimers();
    const transport = vi.fn<Transport>(
      async (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(new Error(secretError)));
        }),
    );
    const task = upstream(
      transport,
      `${supabase}/auth/v1/user`,
      {},
      "AUTH_UNAVAILABLE",
      async (response) => response,
    );
    const check = expect(task).rejects.toEqual(new ApiError(502, "AUTH_UNAVAILABLE"));
    await vi.advanceTimersByTimeAsync(8000);
    await check;
    expect(transport).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("rejects every 3xx before consuming it and logs only sanitized diagnostics", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const consume = vi.fn();
    try {
      for (let status = 300; status < 400; status++) {
        const cancel = vi.fn();
        const body = status === 304 ? null : new ReadableStream({ cancel });
        const transport = vi.fn<Transport>().mockResolvedValue(
          new Response(body, { status, headers: { Location: secretError } }),
        );
        await expect(upstream(transport, supabase, {}, "AUTH_UNAVAILABLE", consume)).rejects.toEqual(
          new ApiError(502, "AUTH_UNAVAILABLE"),
        );
        expect(transport).toHaveBeenCalledTimes(1);
        expect(cancel).toHaveBeenCalledTimes(body ? 1 : 0);
        expect(warn).toHaveBeenLastCalledWith("[BFF transport] Redirect rejected", {
          code: "AUTH_UNAVAILABLE",
          status,
        });
      }
      expect(consume).not.toHaveBeenCalled();

      const transport = vi.fn<Transport>().mockRejectedValue(new TypeError(secretError));
      await expect(upstream(transport, supabase, {}, "AUTH_UNAVAILABLE", consume)).rejects.toEqual(
        new ApiError(502, "AUTH_UNAVAILABLE"),
      );
      expect(warn).toHaveBeenLastCalledWith("[BFF transport] Fetch failed", {
        code: "AUTH_UNAVAILABLE",
      });
      expect(JSON.stringify(warn.mock.calls)).not.toContain(secretError);
    } finally {
      warn.mockRestore();
    }
  });
  it("bounds streamed JSON and rejects invalid JSON without leaking the body", async () => {
    await expect(readJson(new Response("x".repeat(100)), 10)).rejects.toThrow("RESPONSE_LIMIT");
    const response = await run(
      request("/api/v2/catalog/stores"),
      vi.fn<Transport>(async () => new Response(secretError)),
    );
    expect(await response.text()).toBe('{"error":{"code":"CATALOG_UNAVAILABLE"}}');
  });
});
