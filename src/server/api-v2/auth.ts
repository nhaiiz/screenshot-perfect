import { z } from "zod";
import type { ApiConfig } from "./config";
import { ApiError } from "./errors";
import { readJson, upstream, type Transport } from "./transport";

const userSchema = z.object({ id: z.string().uuid(), is_anonymous: z.boolean().optional() });
const loginSchema = z.object({
  access_token: z.string().min(1).max(12_000),
  expires_in: z.number().int().positive(),
  token_type: z.literal("bearer"),
});

export interface Identity {
  readonly id: string;
}

const verifiedIdentity: unique symbol = Symbol("verifiedAuthIdentity");
export type VerifiedIdentity = Identity & { readonly [verifiedIdentity]: true };

export function isVerifiedIdentity(identity: unknown): identity is VerifiedIdentity {
  return (
    typeof identity === "object" &&
    identity !== null &&
    Object.hasOwn(identity, verifiedIdentity) &&
    (identity as Partial<VerifiedIdentity>)[verifiedIdentity] === true
  );
}
export interface LoginSession {
  readonly accessToken: string;
  readonly expiresAt: number;
  readonly user: Identity;
}

/** Fresh, stateless adapter per request. No SDK persistence or refresh timers. */
export function createAuthAdapter(
  config: ApiConfig,
  transport: Transport,
  now: () => number,
  signal?: AbortSignal,
) {
  const headers = { apikey: config.publicKey, "Content-Type": "application/json" };
  async function user(accessToken: string): Promise<VerifiedIdentity> {
    return upstream(
      transport,
      `${config.supabaseUrl}/auth/v1/user`,
      {
        method: "GET",
        headers: { ...headers, Authorization: `Bearer ${accessToken}` },
        signal: signal ?? null,
      },
      "AUTH_UNAVAILABLE",
      async (response, upstreamSignal) => {
        if ([401, 403].includes(response.status)) throw new ApiError(401, "UNAUTHENTICATED");
        if (!response.ok) throw new ApiError(502, "AUTH_UNAVAILABLE");
        const value = userSchema.parse(await readJson(response, 65_536, upstreamSignal));
        if (value.is_anonymous === true) throw new ApiError(401, "UNAUTHENTICATED");
        const identity = Object.defineProperty({ id: value.id }, verifiedIdentity, { value: true });
        return Object.freeze(identity) as VerifiedIdentity;
      },
    );
  }
  return {
    user,
    async login(email: string, password: string): Promise<LoginSession> {
      const startedAt = now();
      const tokens = await upstream(
        transport,
        `${config.supabaseUrl}/auth/v1/token?grant_type=password`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({ email, password }),
          signal: signal ?? null,
        },
        "AUTH_UNAVAILABLE",
        async (response, upstreamSignal) => {
          if ([400, 401, 403].includes(response.status)) throw new ApiError(401, "UNAUTHENTICATED");
          if (response.status === 429) throw new ApiError(429, "RATE_LIMITED");
          if (!response.ok) throw new ApiError(502, "AUTH_UNAVAILABLE");
          // Zod strips refresh_token, provider user metadata and every other field.
          return loginSchema.parse(await readJson(response, 65_536, upstreamSignal));
        },
      );
      const verified = await user(tokens.access_token);
      // Parsing below only bounds expiry/identity AFTER Auth has verified the token.
      // It is not a substitute for cryptographic/token verification.
      try {
        const parts = tokens.access_token.split(".");
        if (parts.length !== 3 || !parts.every((p) => /^[A-Za-z0-9_-]+$/.test(p)))
          throw new Error();
        const encoded = parts[1];
        if (!encoded) throw new Error();
        const claims = z
          .object({
            sub: z.literal(verified.id),
            exp: z.number().int(),
            iss: z.literal(`${config.supabaseUrl}/auth/v1`),
            aud: z.union([
              z.literal("authenticated"),
              z.array(z.string()).refine((v) => v.includes("authenticated")),
            ]),
            role: z.literal("authenticated"),
            nbf: z.number().optional(),
          })
          .parse(JSON.parse(atob(encoded.replace(/-/g, "+").replace(/_/g, "/"))));
        const expiresAt = Math.min(startedAt + 3600, startedAt + tokens.expires_in, claims.exp);
        if (expiresAt <= now() || (claims.nbf !== undefined && claims.nbf > now()))
          throw new Error();
        return { accessToken: tokens.access_token, expiresAt, user: verified };
      } catch {
        throw new ApiError(502, "AUTH_UNAVAILABLE");
      }
    },
    async logout(accessToken: string): Promise<void> {
      await upstream(
        transport,
        `${config.supabaseUrl}/auth/v1/logout?scope=local`,
        {
          method: "POST",
          headers: { ...headers, Authorization: `Bearer ${accessToken}` },
          signal: signal ?? null,
        },
        "AUTH_UNAVAILABLE",
        (response) => {
          if (!response.ok && ![401, 403].includes(response.status))
            throw new ApiError(502, "AUTH_UNAVAILABLE");
        },
      );
    },
  };
}

export type PrivilegedCapability = "admin" | "store_owner" | "store_staff" | "finance";
export function requireCapability(_identity: Identity, _capability: PrivilegedCapability): never {
  // A verified Auth identity is not authorization. No capability provider exists yet.
  throw new ApiError(403, "FORBIDDEN");
}
