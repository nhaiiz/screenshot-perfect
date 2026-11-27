import { describe, expect, it, vi } from "vitest";
import { PRODUCTION_PROJECT_REF } from "./config";
import { handleApiRequest } from "./handler";
import { CSRF_COOKIE } from "./session";
import type { Transport } from "./transport";

const origin = "https://app.example.test";
const projectRef = "abcdefghijklmnopqrst";
const supabase = `https://${projectRef}.supabase.co`;
const secret = "sb_secret_synthetic_fixture_only";
const environment = {
  BFF_APP_ENV: "staging",
  BFF_APP_ORIGIN: origin,
  BFF_SUPABASE_URL: supabase,
  BFF_SUPABASE_PROJECT_REF: projectRef,
  BFF_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_synthetic_fixture_only_123456",
  BFF_SESSION_KEY: Buffer.alloc(32, 7).toString("base64url"),
  BFF_TARGET_POLICY: JSON.stringify({
    productionProjectRefs: [PRODUCTION_PROJECT_REF],
    approvedTargets: [{ environment: "staging", origin: supabase, projectRef }],
  }),
  BFF_INTEREST_SUPABASE_SECRET_KEY: secret,
};
const path = `${origin}/api/v2/interests`;
const token = "a".repeat(43);
const signup = {
  bag_id: "10000000-0000-4000-8000-000000000001",
  email: " Visitor+test@Example.Test ",
  contact_consent: true,
};
function post(body: unknown = signup, headerOverrides: Record<string, string> = {}): Request {
  return new Request(path, {
    method: "POST",
    headers: {
      Origin: origin,
      Cookie: `${CSRF_COOKIE}=${token}`,
      "X-CSRF-Token": token,
      "Content-Type": "application/json",
      ...headerOverrides,
    },
    body: JSON.stringify(body),
  });
}

describe("public interest signup", () => {
  it("uses the server-only RPC without requiring login and returns the same receipt for a retry", async () => {
    const transport = vi.fn<Transport>(async () => Response.json("accepted"));
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await handleApiRequest(post(), { environment, transport });
      expect(response.status).toBe(200);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(await response.json()).toEqual({ ok: true });
    }
    expect(transport).toHaveBeenCalledTimes(2);
    for (const [url, init] of transport.mock.calls) {
      expect(url).toBe(`${supabase}/rest/v1/rpc/create_interest_signup_v1`);
      expect(init).toMatchObject({ method: "POST", credentials: "omit", redirect: "manual" });
      const headers = new Headers(init.headers);
      expect(headers.get("apikey")).toBe(secret);
      expect(headers.get("Authorization")).toBeNull();
      expect(headers.get("Cookie")).toBeNull();
      expect(JSON.parse(String(init.body))).toEqual({
        p_bag_id: signup.bag_id,
        p_email: "visitor+test@example.test",
        p_contact_consent: true,
      });
    }
  });

  it.each([
    { ...signup, bag_id: "invalid" },
    { ...signup, email: "not-an-email" },
    { ...signup, contact_consent: undefined },
    { ...signup, contact_consent: false },
    { ...signup, user_id: "unexpected" },
  ])("rejects invalid signup input before contacting the database", async (body) => {
    const transport = vi.fn<Transport>();
    const response = await handleApiRequest(post(body), { environment, transport });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: { code: "BAD_REQUEST" } });
    expect(transport).not.toHaveBeenCalled();
  });

  it("rejects reads, cross-origin writes and oversized bodies before contacting the database", async () => {
    const transport = vi.fn<Transport>();
    const deps = { environment, transport };
    expect((await handleApiRequest(new Request(path), deps)).status).toBe(405);
    expect(
      (await handleApiRequest(post(signup, { Origin: "https://other.test" }), deps)).status,
    ).toBe(403);
    expect(
      (await handleApiRequest(post({ ...signup, email: "x".repeat(4096) }), deps)).status,
    ).toBe(413);
    expect(transport).not.toHaveBeenCalled();
  });

  it.each([
    ["bag_unavailable", 404, "BAG_UNAVAILABLE", null],
    ["rate_limited", 429, "RATE_LIMITED", "60"],
  ])("maps %s to a safe response", async (result, status, code, retryAfter) => {
    const response = await handleApiRequest(post(), {
      environment,
      transport: async () => Response.json(result),
    });
    expect(response.status).toBe(status);
    expect(response.headers.get("Retry-After")).toBe(retryAfter);
    expect(await response.json()).toEqual({ error: { code } });
  });

  it("fails closed when the server key is missing", async () => {
    const transport = vi.fn<Transport>();
    const response = await handleApiRequest(post(), {
      environment: { ...environment, BFF_INTEREST_SUPABASE_SECRET_KEY: undefined },
      transport,
    });
    expect(response.status).toBe(503);
    expect(transport).not.toHaveBeenCalled();
  });

  it.each(["http", "unexpected receipt", "network"])(
    "does not acknowledge a %s failure or expose PII in logs, headers or errors",
    async (failure) => {
      const sample = `${signup.email} ${secret}`;
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const response = await handleApiRequest(post(), {
          environment,
          transport: async () => {
            if (failure === "network") throw new Error(sample);
            return Response.json({ email: sample }, { status: failure === "http" ? 500 : 200 });
          },
        });
        expect(response.status).toBe(502);
        expect(await response.json()).toEqual({ error: { code: "INTEREST_UNAVAILABLE" } });
        expect(JSON.stringify([...response.headers])).not.toContain(secret);
        expect(log).not.toHaveBeenCalled();
        expect(warn.mock.calls).toEqual(
          failure === "network" ? [["[BFF transport] Fetch failed", { code: "INTEREST_UNAVAILABLE" }]] : [],
        );
        expect(error).not.toHaveBeenCalled();
      } finally {
        log.mockRestore();
        warn.mockRestore();
        error.mockRestore();
      }
    },
  );
});
