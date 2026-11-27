# PR02.2A Authorization foundation and PR-MVP-01 BFF access

PR02.2A is based on PR02.1 commit `2cabd20b6faaf97960a7130c1a92a08780b2eca3`.
PR-MVP-01 extends that policy with a request-bound HTTPS grants adapter and
`GET /api/v2/auth/access`. The five PR02.1 routes retain their current contracts.
Offline tests use synthetic grants and a mock transport.

## Decision rules

The Auth adapter verifies the caller with the provider and marks the returned ID
as verified inside the server process. The immutable marker stays inside the server process.
The access handler verifies the sealed cookie, matches its subject to the provider-verified
ID, and checks expiry after verification and again after the grants lookup.
The policy receives only that identity, a requirement chosen by the server, the current
request signal and a server-owned repository. Request input can select a store ID to check.
The repository must supply the grant for that store. PINs, email, browser state and user
metadata confer no authority. Authorization looks up grants on every call.

| Grant               | Policy actions                                                                                                  |
| ------------------- | --------------------------------------------------------------------------------------------------------------- |
| Store `owner`       | `dashboard.read`, `operations.read`, `inventory.manage`, `bags.configure`, `orders.fulfill` for the exact store |
| Store `staff`       | `operations.read` and `orders.fulfill` for the exact store                                                      |
| `admin.operations`  | This system capability only                                                                                     |
| `finance.reconcile` | This system capability only                                                                                     |
| No active grant     | Denied                                                                                                          |

These actions describe policy decisions. PR-MVP-01 exposes capability discovery only.
Operational data reads and writes, pickup verification, reconciliation and grant management require
separately scoped APIs. `orderFulfillmentRequirement(storeId)` is a server-selected requirement.
The future fulfillment mutation must derive its store from the authoritative order row and check
membership, eligibility and the order's state in the same transaction.

A versioned snapshot requires the verified subject and both lists. Empty lists describe no grants.
Missing, malformed, duplicate, over-limit or wrong-subject snapshots are unavailable in full.
UUIDs are normalized before comparison and deduplication. The cap is 100 store memberships and
two system capabilities. Snapshots, grant records and requirements must be plain records with
their required fields as own data properties. Inherited fields, accessors and sparse grant lists
are rejected. Revoked entries never authorize an action. Missing repository, rejected lookup,
caller abort or the eight-second lookup deadline yield `unavailable`. A known requirement with
absent or revoked grants yields `forbidden`. Invalid requirements fail before lookup. A future HTTP integration
should map unavailable decisions to sanitized `503 AUTHORIZATION_UNAVAILABLE` and denied
privileged operations to `403 FORBIDDEN`. An invalid session must be rejected before authorization.

## GET /api/v2/auth/access

This same-origin, read-only endpoint accepts no query arguments. The caller's sealed session is
the source of the token and identity. Client headers, provider role metadata and browser state
cannot establish permissions. The response contains the verified subject and effective actions
grouped by store, and independent system capabilities. The raw snapshot stays server-side.
For example, a staff member with a separate Finance grant receives this shape:

```json
{
  "subject": "a0000000-0000-4000-8000-000000000001",
  "stores": [
    {
      "storeId": "a1111111-1111-4111-8111-111111111111",
      "actions": ["operations.read", "orders.fulfill"]
    }
  ],
  "system": ["finance.reconcile"]
}
```

- `401 UNAUTHENTICATED` for a missing, invalid or expired session, a provider-anonymous identity
  or a session/provider subject mismatch.
- `403 FORBIDDEN` for a valid snapshot with no active grants, or a forbidden origin.
- `503 AUTHORIZATION_UNAVAILABLE` for a disabled, missing or failed grant source, or an invalid,
  duplicate or wrong-subject grant snapshot. Provider Auth outages retain `502 AUTH_UNAVAILABLE`.

Successful projections use `Cache-Control: private, no-store`. Error responses are also noncacheable.
The endpoint performs no state changes and uses the existing same-origin read checks. Business
mutations must use the existing CSRF checks and also enforce resource authorization in the transaction.

The exact server binding `BFF_AUTHORIZATION_RPC_ENABLED=true` enables grant lookups. The default
is disabled. Keep it disabled until the RPC, effective ACL/RLS and the isolated Staging target have
been approved and verified. The adapter uses the configured project's publishable key and the
verified user's session token.

## Schema and HTTPS contract for later approval

The planned application schema `cbt_authz` is private to the trusted database roles. The reviewed
legacy baseline contains no membership or system capability tables. Proposed tables are:

| Table               | Proposed identity and lifecycle                                                                                                                           |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `store_memberships` | `(store_id, user_id)` primary key. Store FK, Auth UUID, constrained `owner`/`staff` role, grant and revocation timestamps and actors. Index by `user_id`. |
| `user_capabilities` | `(user_id, capability)` primary key. Constrained `admin.operations`/`finance.reconcile` capability, grant and revocation timestamps and actors.           |

Agree on Auth/store FK deletion behavior, operator provisioning and append-only audit records
before creating schema. Use no default grants. Active rows have no revocation timestamp.
System grants and store grants remain separate even when held by one user.

The adapter expects `POST /rest/v1/rpc/get_my_access_v1` with an empty JSON object,
the configured project's publishable API key and the verified user's Bearer token taken from
the current server-side session. Its fixed versioned JSON response has the following shape:

```ts
{
  version: 1,
  subject: string, // verified auth.uid() UUID
  stores: Array<{ storeId: string; role: "owner" | "staff"; status: "active" }>,
  system: Array<{
    capability: "admin.operations" | "finance.reconcile";
    status: "active";
  }>;
}
```

The database validates the caller and derives the subject from `auth.uid()`. The RPC has no
target user input and returns only the caller's active grants. It must reject anonymous provider
sessions and oversized results rather than truncate authorization state. The offline policy
also accepts a typed `revoked` entry as an explicitly denied grant for defense in depth and
tests. The policy stops waiting on abort or deadline and ignores late results. Abandoning
the wait does not itself stop underlying I/O. The future adapter must propagate cancellation
to its transport and enforce its own deadline for headers and body. It must validate the
response subject against the identity verified by BFF.
The outbound destination must come from the approved project configuration.

Give `authenticated` EXECUTE on the new self-read function only after review. Its behavior must
be safe for a direct Data API caller. Deny `PUBLIC`/`anon` EXECUTE and direct table grants. For a
`SECURITY DEFINER` implementation, propose a dedicated `NOLOGIN` function owner with narrowly
scoped SELECT permissions, enforced RLS, no `BYPASSRLS`, no table ownership and a fixed search
path. Keep write permissions with a separate audited operator role. Verify default and inherited
ACLs and keep the PR01 view allowlists and all revoked grants unchanged.

## PR02.2B gates

- Obtain approval for the schema and RPC through the Lovable-managed database workflow in
  `AGENTS.md`. Review SQL, effective permissions, owner privileges and rollback separately.
- Approve grant bootstrap, change and revocation operators, audit history, last-owner handling,
  and the exact staff and system capability boundaries. Decide whether self-introspection through
  the Data API is acceptable or a separate backend-only connection is required.
- **PR-MVP-02** Review and provision the Staging schema and self-access RPC. Approve the adapter
  before enabling the binding. Verify two store tenants, direct RPC ACL/RLS, missing and revoked
  grants, and the original PR01 ACLs in a separately authorized isolated test. No Production target
  is approved.
- **PR-MVP-03** Add the scoped transactional business operations and UI integration. Fulfillment
  must independently check the actual order's store, current grant and eligible state before writing.
- Preserve the PR02.1 session policy. Fresh grant checks observe committed revocation on
  subsequent requests. Concurrent or in-flight operations require an explicit authorization
  point. Future business writes must check real resource/store ownership and grant state within
  their transaction. Copied-cookie replay after logout and browser Auth mutation races remain
  documented PR02.1 limitations.
