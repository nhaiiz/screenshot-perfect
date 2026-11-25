const authPath = "/api/v2/auth";

export class AdminAuthError extends Error {
  constructor(readonly code: "CREDENTIALS" | "FORBIDDEN" | "CSRF" | "UNAVAILABLE") {
    super(code);
  }
}

function request(path: string, init?: RequestInit) {
  return fetch(authPath + path, {
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    ...init,
  });
}

async function csrfToken() {
  const response = await request("/session");
  const data = await response.json();
  // The BFF also returns a token with expired-session errors so the user can sign in again.
  if (typeof data?.csrfToken !== "string" || !data.csrfToken) {
    throw new AdminAuthError("UNAVAILABLE");
  }
  return data.csrfToken as string;
}

export async function hasAdminAccess(signal?: AbortSignal): Promise<boolean> {
  const response = await request("/access", signal ? { signal } : undefined);
  if (response.status === 401 || response.status === 403) return false;
  if (!response.ok) throw new AdminAuthError("UNAVAILABLE");
  const data = await response.json();
  if (!Array.isArray(data?.system)) throw new AdminAuthError("UNAVAILABLE");
  return data.system.includes("admin.operations");
}

export async function loginAdmin(email: string, password: string): Promise<void> {
  const response = await request("/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-CSRF-Token": await csrfToken() },
    body: JSON.stringify({ email: email.trim(), password }),
  });
  if (response.status === 401) throw new AdminAuthError("CREDENTIALS");
  if (response.status === 403) throw new AdminAuthError("CSRF");
  if (!response.ok) throw new AdminAuthError("UNAVAILABLE");
  if (!(await hasAdminAccess())) throw new AdminAuthError("FORBIDDEN");
}

export async function logoutAdmin(): Promise<void> {
  const response = await request("/logout", {
    method: "POST",
    headers: { "X-CSRF-Token": await csrfToken() },
  });
  if (!response.ok) throw new AdminAuthError("UNAVAILABLE");
}
