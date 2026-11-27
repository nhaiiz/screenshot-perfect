# TASK08B.1 — artifact review and readiness

The operator reports a separate project named `cuubuatoi-staging`. Its actual ref,
DB endpoint, current contents and credentials have NOT been verified. No remote
connection or SQL execution occurred. Display name is not target identity proof.

## What is executable vs what is validated

- `verified-components.sql`: ordinary PostgreSQL transaction containing only the
  four confirmed RLS enable statements and confirmed CRUD grants. It requires
  existing reviewed relations and Supabase roles. It is NOT a standalone baseline,
  security fix, complete ACL snapshot, or idempotent installer. No database engine
  has parsed or executed it. On a blank database it fails; do not apply it there.
- `extract-missing-metadata.sql`: numbered read-only system catalog SELECTs for
  operator extraction after approval. No production rows or keys are selected.
  Definitions/expressions can contain sensitive literals: inspect privately first.
- No CREATE TABLE, CREATE POLICY, extension install, RPC body, seed INSERT or
  migration is fabricated. Missing required column/type/default/FK definitions
  prevent safe creation of insertable seed rows. Existing `seed/scenarios.json`
  remains the specification for a later verified adapter, not runnable seed SQL.

Evidence is TASK04's operator-supplied summary: four named tables, RLS enabled,
CRUD grants to anon/authenticated, broad authenticated ALL policies, eight definer
RPCs and release function. Names of policies, exact types, function signatures,
constraints/index definitions and extension versions were NOT supplied as SQL.
Task06 schema drafts are future proposals, not evidence of current production DDL.
Do not replay the known broad policies using invented policy names.

## Exact missing source / read-only extraction

Run each numbered SELECT separately via the authorized operator's SQL Editor;
Codex does not need credentials. Export results by section as CSV/JSON. Record
Postgres version, extraction time, schema scope and any permission errors. Never
paste whole Dashboard logs or share raw sensitive function/default literals.
If application schemas beyond public appear, review scope and extract those too.

Sections 01–06: actual table/column definitions, all constraints/indexes, complete
policy set (including restrictive policies), FORCE flags, schema/table/column/
sequence ACLs, default privileges and memberships. Counts do not reconstruct DDL.
Sections 07–08: full overloads and definitions of get_orders_by_ids,
reserve_rescue_bag, mark_order_pending, rate_order, store_get_dashboard,
store_deliver_order, store_update_stock, store_submit_bag_request,
release_expired_holds and all helper dependencies. Review function-level settings
inside definitions; search_path alone is not a complete settings inventory.
Sections 09–12: triggers/auth-storage customizations, views, types, sequences,
extensions/memberships, publications and history presence. Composite/range types,
foreign tables, partitions or additional schemas require follow-up extraction if
inventory reveals them. Provider-managed schemas are not blindly replayed.

Outside SQL: export a non-secret manifest of external schedulers/Edge Functions,
Auth/Storage settings, outbound services and required jobs. Do not dump cron job
commands or Vault values automatically; they may contain secrets. No pg_cron does
not prove release_expired_holds is unscheduled.

Redacted definitions cannot be treated as executable baseline. Retain full source
securely under owner control and review how to represent secret bindings without
changing application behavior. No raw sensitive export is added to this repo.

## Approval gates before applying anything to staging

1. Operator confirms exact staging project ref AND actual DB endpoint independently
   of the API URL, separate credentials, current schema contents and ownership.
2. Run existing offline staging preflight using reviewed local configuration and
   complete production denylist. Passing it is not DB verification or write approval.
3. Approve governance exception/handover scope under current AGENTS.md; no migrations
   directory or AGENTS change is included here.
4. Supply/review missing SQL. Compose complete dependency-ordered baseline and seed
   adapter in a NEW reviewed task; hash artifacts and validate on an isolated engine
   only after separately approving SQL execution. This task forbids all SQL runs.
5. Review backup/restore rehearsal, staging access restrictions, disabled outbound
   payment/notification effects and isolation of the vulnerable current baseline.
6. Explicitly approve target ref, exact SQL artifact hashes, DDL/seed scope, execution
   window and rollback. No generic approval inferred from project creation.
7. Apply only the complete approved baseline, not this partial fragment alone. Verify
   objects/ACL parity and synthetic fixture invariants. No production history repair,
   db pull, reset, link or migration push is authorized by these preparation files.

Until steps 1–6 are met: BLOCKED for database initialization, not baseline-ready.
Rollback must not restore broad production access as a default security recovery.
