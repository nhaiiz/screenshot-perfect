import { afterEach, describe, expect, it, vi } from "vitest";
import { hasAdminAccess, loginAdmin, logoutAdmin } from "./admin-auth";

afterEach(() => vi.unstubAllGlobals());

function mockFetch(...responses: Response[]) {
  const fetch = vi.fn<typeof globalThis.fetch>();
  for (const response of responses) fetch.mockResolvedValueOnce(response);
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

describe("Admin BFF authentication", () => {
  it("sends the CSRF token with same-origin login and verifies the ADMIN grant", async () => {
    const fetch = mockFetch(
      Response.json({ authenticated: false, csrfToken: "test-csrf" }),
      Response.json({ authenticated: true }),
      Response.json({ system: ["admin.operations"] }),
    );

    await loginAdmin(" admin@example.test ", "test-password");
    expect(fetch.mock.calls.map(([path]) => path)).toEqual([
      "/api/v2/auth/session",
      "/api/v2/auth/login",
      "/api/v2/auth/access",
    ]);
    expect(fetch).toHaveBeenNthCalledWith(
      2,
      "/api/v2/auth/login",
      expect.objectContaining({
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": "test-csrf" },
        body: JSON.stringify({ email: "admin@example.test", password: "test-password" }),
      }),
    );
  });

  it.each([
    [401, "CREDENTIALS"],
    [403, "CSRF"],
  ])("maps login HTTP %i without checking access", async (status, code) => {
    const fetch = mockFetch(Response.json({ csrfToken: "test-csrf" }), new Response(null, { status }));
    await expect(loginAdmin("admin@example.test", "test-password")).rejects.toMatchObject({ code });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("does not treat an authenticated account without admin.operations as ADMIN", async () => {
    mockFetch(
      Response.json({ csrfToken: "test-csrf" }),
      Response.json({ authenticated: true }),
      Response.json({ system: ["finance.reconcile"] }),
    );
    await expect(loginAdmin("user@example.test", "test-password")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it.each([401, 403])("denies restoration when the access endpoint returns HTTP %i", async (status) => {
    mockFetch(new Response(null, { status }));
    await expect(hasAdminAccess()).resolves.toBe(false);
  });

  it("fails closed if the access response is invalid", async () => {
    mockFetch(Response.json({ system: "admin.operations" }));
    await expect(hasAdminAccess()).rejects.toMatchObject({ code: "UNAVAILABLE" });
  });

  it("can clear an expired session with the fresh CSRF token and an empty logout body", async () => {
    const fetch = mockFetch(
      Response.json({ error: { code: "UNAUTHENTICATED" }, csrfToken: "fresh-csrf" }, { status: 401 }),
      Response.json({ ok: true }),
    );
    await logoutAdmin();
    expect(fetch).toHaveBeenNthCalledWith(
      2,
      "/api/v2/auth/logout",
      expect.objectContaining({
        method: "POST",
        credentials: "same-origin",
        headers: { "X-CSRF-Token": "fresh-csrf" },
      }),
    );
    expect(fetch.mock.calls[1]?.[1]?.body).toBeUndefined();
  });

  it("does not post credentials without a CSRF token", async () => {
    const fetch = mockFetch(Response.json({ authenticated: false }));
    await expect(loginAdmin("admin@example.test", "test-password")).rejects.toMatchObject({
      code: "UNAVAILABLE",
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
