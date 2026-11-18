import { z } from "zod";
import { validateEnvironment } from "../../lib/env";
import { ApiError } from "./errors";

// Public project identity, never a credential. PR02.1 is disabled for production.
export const PRODUCTION_PROJECT_REF = "avyotdmwfxwqnjtplxuj";
const policySchema = z
  .object({
    productionProjectRefs: z.array(z.string()),
    approvedTargets: z.array(
      z
        .object({
          environment: z.enum(["development", "staging", "production"]),
          origin: z.string(),
          projectRef: z.string(),
        })
        .strict(),
    ),
  })
  .strict();

export interface ApiConfig {
  readonly environment: "development" | "staging";
  readonly appOrigin: string;
  readonly supabaseUrl: string;
  readonly publicKey: string;
  readonly sessionKey: string;
}

export type ServerEnvironment = Readonly<Record<string, unknown>>;

export function validateConfig(env: ServerEnvironment): ApiConfig {
  try {
    const string = (name: string): string => {
      const value = env[name];
      if (typeof value !== "string" || !value || value !== value.trim()) throw new Error();
      return value;
    };
    const environment = z.enum(["development", "staging"]).parse(string("BFF_APP_ENV"));
    const appOrigin = string("BFF_APP_ORIGIN");
    const app = new URL(appOrigin);
    if (app.origin !== appOrigin || app.protocol !== "https:") throw new Error();
    const policy = policySchema.parse(JSON.parse(string("BFF_TARGET_POLICY")));
    if (!policy.productionProjectRefs.includes(PRODUCTION_PROJECT_REF)) throw new Error();
    const target = validateEnvironment(
      {
        VITE_APP_ENV: environment,
        VITE_SUPABASE_URL: string("BFF_SUPABASE_URL"),
        VITE_SUPABASE_PROJECT_REF: string("BFF_SUPABASE_PROJECT_REF"),
        VITE_SUPABASE_ANON_KEY: string("BFF_SUPABASE_PUBLISHABLE_KEY"),
      },
      policy,
    );
    const sessionKey = string("BFF_SESSION_KEY");
    if (!/^[A-Za-z0-9_-]{43}$/.test(sessionKey)) throw new Error();
    const bytes = atob(sessionKey.replace(/-/g, "+").replace(/_/g, "/") + "=");
    if (btoa(bytes).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_") !== sessionKey)
      throw new Error();
    return {
      environment,
      appOrigin,
      supabaseUrl: target.supabaseUrl,
      publicKey: target.publishableKey,
      sessionKey,
    };
  } catch {
    throw new ApiError(503, "CONFIG_UNAVAILABLE");
  }
}
