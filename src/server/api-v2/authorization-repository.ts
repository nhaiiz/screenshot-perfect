import { isVerifiedIdentity, type VerifiedIdentity } from "./auth";
import type { ApiConfig } from "./config";
import { ApiError } from "./errors";
import { readJson, upstream, type Transport } from "./transport";

/** Server-owned source. Credentials belong to the current verified request. */
export interface AuthorizationRepository {
  /** Return the caller's raw versioned snapshot for subject and schema validation by the policy. */
  readOwnAccess(identity: VerifiedIdentity, signal: AbortSignal): Promise<unknown>;
}

/** Bind the provider-verified identity and the token from the same sealed session. */
export function createAuthorizationRepository(
  config: ApiConfig,
  transport: Transport,
  identity: VerifiedIdentity,
  sessionToken: string,
): AuthorizationRepository {
  return {
    async readOwnAccess(caller, signal) {
      if (caller !== identity || !isVerifiedIdentity(identity))
        throw new ApiError(503, "AUTHORIZATION_UNAVAILABLE");
      return upstream(
        transport,
        new URL("/rest/v1/rpc/get_my_access_v1", config.supabaseUrl).href,
        {
          method: "POST",
          headers: {
            apikey: config.publicKey,
            Authorization: "Bearer " + sessionToken,
            "Content-Type": "application/json",
          },
          body: "{}",
          signal,
        },
        "AUTHORIZATION_UNAVAILABLE",
        async (response, upstreamSignal) => {
          if (!response.ok) throw new ApiError(503, "AUTHORIZATION_UNAVAILABLE");
          return readJson(response, 65_536, upstreamSignal);
        },
      );
    },
  };
}
