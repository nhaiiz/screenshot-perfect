import { z } from "zod";
import type { ApiConfig, ServerEnvironment } from "./config";
import { ApiError, errorResponse, jsonResponse } from "./errors";
import { readJson, upstream, type Transport } from "./transport";

export const interestSignup = z
  .object({
    bag_id: z.string().uuid(),
    email: z.string().trim().toLowerCase().email().max(254),
    contact_consent: z.literal(true),
  })
  .strict();

export async function submitInterest(
  signup: z.infer<typeof interestSignup>,
  config: ApiConfig,
  environment: ServerEnvironment,
  transport: Transport,
  signal: AbortSignal,
): Promise<Response> {
  const key = environment["BFF_INTEREST_SUPABASE_SECRET_KEY"];
  if (typeof key !== "string" || !/^sb_secret_[A-Za-z0-9_-]+$/.test(key))
    throw new ApiError(503, "INTEREST_UNAVAILABLE");

  const result = await upstream(
    transport,
    `${config.supabaseUrl}/rest/v1/rpc/create_interest_signup_v1`,
    {
      method: "POST",
      headers: { apikey: key, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        p_bag_id: signup.bag_id,
        p_email: signup.email,
        p_contact_consent: signup.contact_consent,
      }),
      signal,
    },
    "INTEREST_UNAVAILABLE",
    async (response, upstreamSignal) => {
      if (response.status !== 200) throw new ApiError(502, "INTEREST_UNAVAILABLE");
      return readJson(response, 256, upstreamSignal);
    },
  );

  switch (result) {
    case "accepted":
      return jsonResponse({ ok: true });
    case "bag_unavailable":
      throw new ApiError(404, "BAG_UNAVAILABLE");
    case "rate_limited": {
      const response = errorResponse(new ApiError(429, "RATE_LIMITED"));
      response.headers.set("Retry-After", "60");
      return response;
    }
    default:
      throw new ApiError(502, "INTEREST_UNAVAILABLE");
  }
}
