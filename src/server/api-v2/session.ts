import { z } from "zod";
import type { ApiConfig } from "./config";
import type { LoginSession } from "./auth";
import { ApiError } from "./errors";

export const SESSION_COOKIE = "__Host-cbt-session";
export const CSRF_COOKIE = "__Host-cbt-csrf";
const flags = "Path=/; HttpOnly; Secure; SameSite=Lax";
const payloadSchema = z
  .object({
    v: z.literal(1),
    accessToken: z.string().min(1),
    userId: z.string().uuid(),
    issuedAt: z.number().int(),
    expiresAt: z.number().int(),
  })
  .strict();
export type Session = z.infer<typeof payloadSchema>;

function encode(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}
function decode(value: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error();
  return Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
}
function additionalData(config: ApiConfig): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(
    `cbt-session-v1|${config.environment}|${config.appOrigin}|${config.supabaseUrl}`,
  );
}
async function key(config: ApiConfig): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", decode(config.sessionKey), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}
export function randomCsrf(): string {
  return encode(crypto.getRandomValues(new Uint8Array(32)));
}

export function cookies(request: Request): Map<string, string> {
  const raw = request.headers.get("cookie") ?? "";
  if (raw.length > 16_384) throw new ApiError(400, "BAD_REQUEST");
  const result = new Map<string, string>();
  for (const item of raw.split(";")) {
    const separator = item.indexOf("=");
    if (separator < 0) continue;
    const name = item.slice(0, separator).trim();
    if (name !== SESSION_COOKIE && name !== CSRF_COOKIE) continue;
    if (result.has(name)) throw new ApiError(400, "BAD_REQUEST");
    result.set(name, item.slice(separator + 1).trim());
  }
  return result;
}

export function csrfCookie(response: Response, value: string): void {
  response.headers.append("Set-Cookie", `${CSRF_COOKIE}=${value}; ${flags}; Max-Age=3600`);
}
export function csrfValue(value: string | undefined): value is string {
  return value !== undefined && /^[A-Za-z0-9_-]{43}$/.test(value);
}
export function verifyMutation(
  request: Request,
  config: ApiConfig,
  jar: Map<string, string>,
): void {
  const site = request.headers.get("sec-fetch-site");
  if (
    request.headers.get("origin") !== config.appOrigin ||
    (site !== null && site !== "same-origin")
  ) {
    throw new ApiError(403, "CSRF_REJECTED");
  }
  const cookie = jar.get(CSRF_COOKIE);
  const header = request.headers.get("x-csrf-token");
  if (!csrfValue(cookie) || !header || header.length !== cookie.length)
    throw new ApiError(403, "CSRF_REJECTED");
  let difference = 0;
  for (let i = 0; i < cookie.length; i++) difference |= cookie.charCodeAt(i) ^ header.charCodeAt(i);
  if (difference !== 0) throw new ApiError(403, "CSRF_REJECTED");
}

export async function setSession(
  response: Response,
  config: ApiConfig,
  login: LoginSession,
  now: number,
): Promise<void> {
  const payload: Session = {
    v: 1,
    accessToken: login.accessToken,
    userId: login.user.id,
    issuedAt: now,
    expiresAt: login.expiresAt,
  };
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: additionalData(config) },
    await key(config),
    new TextEncoder().encode(JSON.stringify(payload)),
  );
  const value = `${encode(iv)}.${encode(new Uint8Array(encrypted))}`;
  // Fail rather than issue a silently truncated browser cookie; never split tokens into JS storage.
  if (value.length > 3_800) throw new ApiError(502, "AUTH_UNAVAILABLE");
  const maxAge = Math.min(3600, login.expiresAt - now);
  if (maxAge <= 0) throw new ApiError(401, "UNAUTHENTICATED");
  response.headers.append(
    "Set-Cookie",
    `${SESSION_COOKIE}=${value}; ${flags}; Max-Age=${maxAge}; Expires=${new Date(login.expiresAt * 1000).toUTCString()}`,
  );
}

export async function readSession(
  config: ApiConfig,
  value: string | undefined,
  now: number,
): Promise<Session | null> {
  if (value === undefined) return null;
  try {
    if (value.length > 3_800) throw new Error();
    const parts = value.split(".");
    const [iv, ciphertext] = parts;
    if (parts.length !== 2 || !iv || !ciphertext || decode(iv).length !== 12) throw new Error();
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: decode(iv), additionalData: additionalData(config) },
      await key(config),
      decode(ciphertext),
    );
    const session = payloadSchema.parse(JSON.parse(new TextDecoder().decode(plaintext)));
    if (
      session.issuedAt > now ||
      session.expiresAt <= now ||
      session.expiresAt - session.issuedAt > 3600
    )
      throw new Error();
    return session;
  } catch {
    throw new ApiError(401, "UNAUTHENTICATED");
  }
}

export function clearSession(response: Response): void {
  response.headers.append(
    "Set-Cookie",
    `${SESSION_COOKIE}=; ${flags}; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`,
  );
}
