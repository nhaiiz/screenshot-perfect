import { z } from "zod";
import type { ApiConfig } from "./config";
import { ApiError } from "./errors";
import { readJson, upstream, type Transport } from "./transport";

const userSchema = z.object({ id: z.string().uuid(), is_anonymous: z.boolean().optional() });
const customerUserSchema = userSchema.extend({
  email: z.string().email().optional(),
  email_confirmed_at: z.string().datetime({ offset: true }).nullish(),
});
const otpDiagnosticCodes = new Set([
  "email_address_invalid",
  "email_address_not_authorized",
  "email_provider_disabled",
  "over_email_send_rate_limit",
  "over_request_rate_limit",
  "signup_disabled",
  "unexpected_failure",
  "validation_failed",
]);

const loginSchema = z.object({
  access_token: z.string().min(1).max(12_000),
  expires_in: z.number().int().positive(),
  token_type: z.literal("bearer"),
});
const customerTokenSchema = loginSchema.extend({ refresh_token: z.string().min(1).max(1024) });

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
export interface CustomerLoginSession extends LoginSession {
  readonly refreshToken: string;
  readonly user: VerifiedIdentity;
}

/** Fresh, stateless adapter per request. No SDK persistence or refresh timers. */
export function createAuthAdapter(
  config: ApiConfig,
  transport: Transport,
  now: () => number,
  signal?: AbortSignal,
) {
  const headers = { apikey: config.publicKey, "Content-Type": "application/json" };
  async function user(
    accessToken: string,
    customer?: { email?: string },
  ): Promise<VerifiedIdentity> {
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
        const raw = await readJson(response, 65_536, upstreamSignal);
        const value = userSchema.parse(raw);
        if (value.is_anonymous === true) throw new ApiError(401, "UNAUTHENTICATED");
        if (customer) {
          const record = customerUserSchema.parse(raw);
          if (
            record.is_anonymous !== false ||
            !record.email ||
            !record.email_confirmed_at ||
            (customer.email !== undefined && record.email.toLowerCase() !== customer.email)
          )
            throw new ApiError(401, "UNAUTHENTICATED");
        }
        const identity = Object.defineProperty({ id: value.id }, verifiedIdentity, { value: true });
        return Object.freeze(identity) as VerifiedIdentity;
      },
    );
  }
  function requestToken<T>(path: string, body: object, schema: z.ZodType<T>): Promise<T> {
    return upstream(
      transport,
      `${config.supabaseUrl}/auth/v1/${path}`,
      { method: "POST", headers, body: JSON.stringify(body), signal: signal ?? null },
      "AUTH_UNAVAILABLE",
      async (response, upstreamSignal) => {
        if (
          [400, 401, 403].includes(response.status) ||
          (response.status === 422 && path !== "token?grant_type=password")
        )
          throw new ApiError(401, "UNAUTHENTICATED");
        if (response.status === 429) throw new ApiError(429, "RATE_LIMITED");
        if (!response.ok) throw new ApiError(502, "AUTH_UNAVAILABLE");
        return schema.parse(await readJson(response, 65_536, upstreamSignal));
      },
    );
  }

  async function verifiedToken(
    tokens: z.infer<typeof loginSchema>,
    startedAt: number,
    customer?: { email?: string },
  ) {
    const verified = await user(tokens.access_token, customer);
    // Parsing below only bounds expiry/identity AFTER Auth has verified the token.
    // It is not a substitute for cryptographic/token verification.
    try {
      const parts = tokens.access_token.split(".");
      if (parts.length !== 3 || !parts.every((p) => /^[A-Za-z0-9_-]+$/.test(p))) throw new Error();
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
          cbt_customer_otp: z.unknown().optional(),
          cbt_email_verified: z.unknown().optional(),
        })
        .parse(JSON.parse(atob(encoded.replace(/-/g, "+").replace(/_/g, "/"))));
      if (customer && (claims.cbt_customer_otp !== true || claims.cbt_email_verified !== true))
        throw new Error();
      const expiresAt = Math.min(startedAt + 3600, startedAt + tokens.expires_in, claims.exp);
      if (expiresAt <= now() || (claims.nbf !== undefined && claims.nbf > now())) throw new Error();
      return { accessToken: tokens.access_token, expiresAt, user: verified };
    } catch {
      throw new ApiError(502, "AUTH_UNAVAILABLE");
    }
  }

  return {
    user,
    async login(email: string, password: string): Promise<LoginSession> {
      const startedAt = now();
      const tokens = await requestToken(
        "token?grant_type=password",
        { email, password },
        loginSchema,
      );
      return verifiedToken(tokens, startedAt);
    },
    async startOtp(email: string): Promise<void> {
      await upstream(
        transport,
        `${config.supabaseUrl}/auth/v1/otp`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({ email, data: {}, create_user: true }),
          signal: signal ?? null,
        },
        "AUTH_UNAVAILABLE",
        async (response, upstreamSignal) => {
          if (!response.ok) {
            let errorCode = "none";
            try {
              if (response.body) {
                const errBody = (await readJson(response, 4096, upstreamSignal)) as {
                  error_code?: unknown;
                };
                if (
                  typeof errBody?.error_code === "string" &&
                  otpDiagnosticCodes.has(errBody.error_code)
                ) {
                  errorCode = errBody.error_code;
                }
              }
            } catch {
              // Non-JSON or unreadable body falls back to none
            }
            console.warn(
              `[BFF Diagnostic] Supabase Auth OTP rejected: status=${response.status}, error_code=${errorCode}`,
            );
          } else {
            console.info(
              `[BFF Diagnostic] Supabase Auth OTP successful: status=${response.status}`,
            );
          }
          if (response.status === 429) throw new ApiError(429, "RATE_LIMITED");
          // Give the same receipt for provider refusals that may reveal account status.
          if (!response.ok && ![400, 403, 422].includes(response.status))
            throw new ApiError(502, "AUTH_UNAVAILABLE");
        },
      );
    },
    async verifyOtp(email: string, code: string): Promise<CustomerLoginSession> {
      const startedAt = now();
      const tokens = await requestToken(
        "verify",
        { email, token: code, type: "email" },
        customerTokenSchema,
      );
      return {
        ...(await verifiedToken(tokens, startedAt, { email })),
        refreshToken: tokens.refresh_token,
      };
    },
    async refreshCustomer(refreshToken: string): Promise<CustomerLoginSession> {
      const startedAt = now();
      const tokens = await requestToken(
        "token?grant_type=refresh_token",
        { refresh_token: refreshToken },
        customerTokenSchema,
      );
      return {
        ...(await verifiedToken(tokens, startedAt, {})),
        refreshToken: tokens.refresh_token,
      };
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
