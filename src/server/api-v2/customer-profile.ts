import { z } from "zod";
import type { VerifiedIdentity } from "./auth";
import type { ApiConfig } from "./config";
import { ApiError } from "./errors";
import { readJson, upstream, type Transport } from "./transport";

export const customerProfile = z
  .object({
    full_name: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .regex(/^[^\p{Cc}]+$/u),
    contact_phone: z
      .string()
      .trim()
      .regex(/^\+[1-9][0-9]{7,14}$/),
  })
  .strict();
const profileRecord = customerProfile.extend({ user_id: z.string().uuid() }).strict();

export async function ownCustomerProfile(
  config: ApiConfig,
  transport: Transport,
  identity: VerifiedIdentity,
  accessToken: string,
  signal: AbortSignal,
  profile?: z.infer<typeof customerProfile>,
) {
  const rpc = profile ? "upsert_my_customer_profile_v1" : "get_my_customer_profile_v1";
  return upstream(
    transport,
    `${config.supabaseUrl}/rest/v1/rpc/${rpc}`,
    {
      method: "POST",
      headers: {
        apikey: config.publicKey,
        Authorization: "Bearer " + accessToken,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(
        profile ? { p_full_name: profile.full_name, p_contact_phone: profile.contact_phone } : {},
      ),
      signal,
    },
    "PROFILE_UNAVAILABLE",
    async (response, upstreamSignal) => {
      if ([401, 403].includes(response.status)) throw new ApiError(403, "FORBIDDEN");
      if (response.status !== 200) throw new ApiError(502, "PROFILE_UNAVAILABLE");
      const value = await readJson(response, 2_048, upstreamSignal);
      if (value === null && !profile) return null;
      const record = profileRecord.parse(value);
      if (record.user_id !== identity.id) throw new ApiError(502, "PROFILE_UNAVAILABLE");
      return { full_name: record.full_name, contact_phone: record.contact_phone };
    },
  );
}
