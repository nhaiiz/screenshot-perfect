import type { ApiConfig } from "./config";

export function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export function fromBase64url(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
}

export function keyBytes(value: unknown): Uint8Array<ArrayBuffer> | undefined {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(value)) return;
  const bytes = fromBase64url(value);
  if (base64url(bytes) === value) return bytes;
  return undefined;
}

async function qrKey(projectUrl: string, secret: Uint8Array<ArrayBuffer>) {
  const encoder = new TextEncoder();
  const root = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: encoder.encode(projectUrl),
      info: encoder.encode("cbt-pickup-qr-v1"),
    },
    root,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

export async function ticketUrl(config: ApiConfig, nonce: string): Promise<string> {
  const key = await qrKey(config.supabaseUrl, fromBase64url(config.sessionKey));
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(nonce));
  return (
    config.appOrigin + "/pickup/verify#v1." + nonce + "." + base64url(new Uint8Array(signature))
  );
}

export async function verifyTicketToken(
  config: ApiConfig,
  token: string,
  previousKey?: Uint8Array<ArrayBuffer>,
): Promise<string | undefined> {
  const match =
    /^v1\.([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})\.([A-Za-z0-9_-]{43})$/.exec(
      token,
    );
  if (!match?.[1]) return;
  const nonce = match[1];
  const signature = keyBytes(match[2]);
  if (!signature) return;
  const input = new TextEncoder().encode(nonce);
  const current = await qrKey(config.supabaseUrl, fromBase64url(config.sessionKey));
  if (await crypto.subtle.verify("HMAC", current, signature, input)) return nonce;
  if (previousKey) {
    const previous = await qrKey(config.supabaseUrl, previousKey);
    if (await crypto.subtle.verify("HMAC", previous, signature, input)) return nonce;
  }
  return undefined;
}
