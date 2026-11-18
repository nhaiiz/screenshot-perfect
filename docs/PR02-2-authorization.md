# PR02.2A Authorization foundation

This offline change is based on PR02.1 commit `2cabd20b6faaf97960a7130c1a92a08780b2eca3`.
It implements the authorization policy and repository interface. The five PR02.1 routes
retain their current contracts. `/api/v2/auth/access` is unregistered and returns 404.
The test repository lives in the unit tests. There is no runtime grants adapter.

## Decision rules

The existing Auth adapter verifies the caller with the provider and marks the returned ID
as verified inside the server process. The marker is immutable and does not travel through
JSON or object spread. Future handlers must construct the identity within the current request
after checking the sealed cookie, matching its subject to the verified ID and checking expiry.
The policy receives only that identity, a requirement chosen by the server, the current
request signal and a server-owned repository. Request input can select a store ID to check.
The repository must supply the grant for that store. PINs, email, browser state and user
metadata confer no authority. Authorization looks up grants on every call.

| Grant               | Policy actions                                                                                |
| ------------------- | --------------------------------------------------------------------------------------------- |
| Store `owner`       | `dashboard.read`, `operations.read`, `inventory.manage`, `bags.configure` for the exact store |
| Store `staff`       | `operations.read` for the exact store, with an operational projection to be defined           |
| `admin.operations`  | This system capability only                                                                   |
| `finance.reconcile` | This system capability only                                                                   |
| No active grant     | Denied                                                                                        |

These actions describe policy decisions. Operational data reads and writes, pickup verification,
admin onboarding, reconciliation and grant management require separately scoped APIs. A future
resource operation must derive the true store from trusted database rows. A guard can check a
membership for a selected store, but it cannot prove that a bag or order belongs to that store.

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

Proposed self-access operation: `POST /rest/v1/rpc/get_my_access_v1` with an empty JSON object,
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
- Verify the actual Staging schema and runtime in an approved isolated test. Cover two store
  tenants, direct RPC ACL/RLS, missing and revoked grants, and the original PR01 ACLs. Only wire
  a runtime adapter after its source has been reviewed. No Production target is approved.
- Preserve the PR02.1 session policy. Fresh grant checks observe committed revocation on
  subsequent requests. Concurrent or in-flight operations require an explicit authorization
  point. Future business writes must check real resource/store ownership and grant state within
  their transaction. Copied-cookie replay after logout and browser Auth mutation races remain
  documented PR02.1 limitations.
