# PR01 readiness — historical first-execution preparation

> **Current status — 2026-11-17:** PR01 is applied to staging only. The operator
> recorded 12/12 integration attempts and RLS/ACL/data-integrity post-checks PASS
> at tested commit 5b860f7. See the [closure report](../../../../docs/PR01-staging-security-closure.md).
> PR #1 remains Draft; merge and production deployment are not approved.
> The TASK09A.3 preparation below originally preceded execution. Its old pre-state
> and approval sequence are historical, not the current database state or permission
> to rerun anything. Do not replay the migration on initialized staging.

## Historical TASK09A.3 status: local readiness PASS; execution awaited approval

Only target: cuubuatoi-staging, ref hcwojuuunylyevedibsw,
https://hcwojuuunylyevedibsw.supabase.co. Trusted approval registry is
`supabase/staging/readiness/approved-target.json`. It does not prove a DB connection
identity. Operator must match Dashboard project ref AND DB endpoint immediately
before connecting; shared pooler hostname/database name alone are insufficient.
Production is never part of this procedure. Existing app fallback is unchanged.

Current SHA-256 after TASK09A.5 catalog guard fix (old approvals are superseded):

- Migration `supabase/migrations/20261116000100_pr01_legacy_access_containment.sql`:
  `7e8d49a13bb03e863268615f805531cc5f2324238b950faeaed9216f74e57ab8`
- `supabase/staging/pr01/actor-assertions.sql`:
  `8ea83eeac5b923fbc593b3291c254ab45448d2299ba6ab24cab227e5ce335c84`
- `supabase/staging/pr01/rls-assertions.sql`:
  `c523ae80abe6007f3a3b5eb52cca02c31d2cf5c6662a1fab837b97cf21b652e8`

The migration has one BEGIN/COMMIT, no data INSERT/UPDATE/DELETE/TRUNCATE, no network
connection or database creation/reset. DROP POLICY and REVOKE intentionally replace
permissions. Definer bodies/payment/stock semantics, baseline and seed are unchanged.
Postconditions run before COMMIT and abort on effective-privilege/inheritance,
role attributes/membership, routine overload or catalog metadata/definition mismatch.

## Historical approval gates (no standing authorization)

- Preserve pre-state schema/policy/grant snapshots and seed provenance. Recreate
  staging is the operator's previously accepted recovery strategy; actually doing
  so is a separate authorized action, not automatic rollback.
- Isolate staging: stop app/cron/webhook/security-test traffic and concurrent writers.
  No real notifications/payments. This task does not install network isolation.
- Resolve intended version/history handling before using migration tooling. Do NOT
  link/push/pull/reset/repair or rerun baseline/seed as part of this migration.
- Approval 1: remote SELECTs on the exact staging DB only, to inspect current state.
- Approval 2: apply ONLY the above migration hash to verified staging, accepting the
  intentional breaking restrictions below. This is not approval for integration.
- Approval 3 (separate future task): guarded integration attempts using all three
  hashes and secure credentials. Do not run them during this preparation/execution.

## Historical pre-migration SELECTs and expected pre-state

Run `01-pre-migration.sql` as one SELECT after read approval. Export the complete
single JSON result, not a truncated preview. Requirements:

- Correct selected project/verified endpoint; session role and executing role postgres,
  PostgreSQL major17, UTC, read_only off. SQL context does not prove project ref.
- Four base tables owner postgres/RLS enabled, no catalog_stores/catalog_rescue_bags.
  Expected public relation inventory: four tables plus five indexes, no unknown
  views/sequences/tables. Stop for drift, don't drop unexpected objects.
- Exactly six named legacy policies matching reviewed baseline, exact roles/qualifiers.
- Exactly nine matching function signatures including expiry helper, owner postgres,
  SECURITY DEFINER, search_path public, known legacy EXECUTE ACL. Stop on overloads
  or unexpected routines before CREATE VIEW/permission changes.
- anon/authenticated must be non-superuser/non-BYPASSRLS, have public USAGE, not CREATE,
  not be members of postgres/service_role. Inspect relevant role membership chains;
  provider roles outside client paths may differ, do not blindly change them.
- Raw pre-state table/schema/RPC grants are compared against verified baseline;
  effective inherited surprises abort in migration rather than being auto-repaired.

Run `02-synthetic-records.sql` immediately before execution under the same UTC
configuration. Expected four rows: stores2, rescue_bags5, orders6, bag_requests3,
total16. Retain all four SHA-256 digests as pre-state. These digests detect changed
IDs/row content as well as counts; they are not anonymization and should stay in
restricted staging evidence, not logs/Git. Only use this on verified synthetic
staging, never production. The data are operator-reported; this task hasn't read DB.

## Historical first-application sequence — do not replay on current staging

1. Recompute migration hash from the exact local file. Confirm current pre-state,
   isolated target and no concurrent activity. Stop on any mismatch/UNKNOWN.
2. In SQL Editor on hcwojuuunylyevedibsw, open a new query and paste the ENTIRE
   unchanged migration file. Do not prepend BEGIN or SET ROLE, do not select a
   partial block, do not use baseline/seed SQL. Run ONCE as postgres.
   If an approved psql route is used instead, use independently verified TLS/service
   config, `-X --set=ON_ERROR_STOP=1 --file=<exact migration path>`, no credentials in
   command arguments and no automatic target selection. No runner is supplied here.
3. Require successful commit; save a sanitized outcome. Success is not completion
   of security testing. Do not run integration-runner.ts or actor SQL manually.
4. Under post-read approval run `03-post-migration.sql` and repeat
   `02-synthetic-records.sql` with the same UTC timezone and no concurrent writes.

## Expected post-migration result

`03-post-migration.sql` is SELECT-only, one JSON result:

- All 64 base_table_privileges allowed=false (2 actors x4 tables x8 privileges).
- All 32 base_column_privileges false (includes REFERENCES).
- Catalog SELECT true for both actors; other 28 table privileges false. All 12
  catalog column-write privilege checks false.
- Exactly two catalog views, owner postgres, relkind v, options exactly
  {security_barrier=true}; security_invoker isn't enabled. Columns/order AND
  definitions must match migration's explicit SELECTs: stores12 fields/bags12 fields,
  no staff_pin/bank_info/customer_phone, expressions or additional joins/filters.
- Exactly nine legacy routine signatures, postgres owner, definer mode; all 18
  effective EXECUTE checks false. Check inventory count too: zero returned rows
  must never be treated as proof that permissions are correct.
- Both client role attribute/membership/CREATE checks false.
- Four base RLS flags true, owner postgres, policy_count=0; no client row policies.
  This proves deny-all RLS CONFIGURATION, not runtime enforcement with real actors.
  Operator metadata inspection is not a non-bypass actor test; its direct counts
  prove fixture state only.
  At the preparation stage, runtime RLS/ACL suites were unrun. The subsequent
  approved 12/12 PASS is recorded separately in the closure report; these metadata
  queries alone are not runtime evidence.

Repeat synthetic snapshot: counts still 2/5/6/3 and each digest EXACTLY equals its
pre-state. Any change means FAIL/INVESTIGATE; do not explain it away as expected
migration activity. The migration contains no row changes. Don't call business RPCs
for verification (get_orders_by_ids can clean up holds). No raw PII/PIN output.

## Intentional compatibility breaks

Current frontend still targets base tables/RPCs: discovery requires a later adapter
change to catalog views; checkout/order lookup/payment report/rating, PIN counter/
stock/delivery/requests and authenticated admin direct writes will fail closed.
No owner/staff/admin model is invented. postgres/service_role stay backend-only.
Production UI/hosting are unchanged: this SQL must NEVER be run against production.
The migration is containment, not replacement customer/store/admin APIs.

## Stop and recover

Any failed query, hash mismatch, unfamiliar target, unexpected objects/memberships,
fixture count/digest mismatch or postcondition error: STOP. No automatic retry,
policy restoration, disabling checks or edited SQL to force success.
A statement/postcondition error aborts the single transaction; rollback before further
work in the same interactive session. Stop-on-error psql exits and connection close
rolls back uncommitted work. On lost connection outcome is UNKNOWN: re-verify target
and inspect pre/post metadata before retry; an already committed migration must not
be replayed (DROP POLICY/CREATE VIEW are intentionally non-idempotent).
Do not rerun baseline against the now-populated schema. Prefer reviewed forward-fix
or temporary functional restriction. Any recreate/restore or reverse-permission SQL
requires explicit approval for verified disposable staging. Never reopen broad ALL/
PUBLIC access as automatic rollback. For a future separately authorized operation
where migration committed but tests are not approved, report that specific untested state. The recorded PR01 staging
run is already complete; this historical contingency does not supersede it.
