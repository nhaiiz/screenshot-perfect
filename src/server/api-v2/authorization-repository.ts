import type { VerifiedIdentity } from "./auth";

/** Server-owned source. Any future adapter must bind credentials to the current request. */
export interface AuthorizationRepository {
  /** Return the caller's raw versioned snapshot for subject and schema validation by the policy. */
  readOwnAccess(identity: VerifiedIdentity, signal: AbortSignal): Promise<unknown>;
}
