# TASK08B.4 — execution checklist (NO remote operation authorized yet)

## Target and immutable artifacts

Operator-approved project: cuubuatoi-staging; ref `hcwojuuunylyevedibsw`;
API URL `https://hcwojuuunylyevedibsw.supabase.co`.
`approved-target.json` records this exact approval and the known production denylist
from the existing repository. No key/credential is stored. Offline identity comparison
passed, but no project existence, DB endpoint, credentials or connectivity was checked.
No local env file exists, so the full key-bearing preflight has NOT run.

SHA-256 (recompute immediately before approved execution):

- baseline/reviewed/baseline.sql:
  `3ecf6bc059b97a523e460a086438db9897d4a25bdf994faf6e574e2dbdcfcdce`
- seed/synthetic-seed.sql:
  `af7f64249f8260ff497936c2c81da7e8c0ebac7694e046036aa66d792ebcefbf`

Both artifacts remain unchanged. Seed header's reference to pending constraints/ACLs
is historical: those components now exist; execution/provider validation remains pending.
Baseline has exactly one outer BEGIN/COMMIT and matches components in this order:
00 prerequisites -> 05 provider ACL preconditions -> 10 tables/indexes -> 15 constraints
-> 20 functions -> 30 legacy policies/function grants -> 35 complete table grants ->
40 application Realtime. Do not execute both baseline.sql and individual components.
Seed has its own separate transaction, only after baseline verification/seed approval.

## Approval gate 1: read-only remote verification

All prepared SQL is SELECT-only; NONE has been executed. Obtain separate permission
before any remote query. Operator must first select the approved project in Dashboard,
check its project reference, and compare the DB connection endpoint from that same
project's Connect panel. Direct host normally includes `db.<ref>.supabase.co`; pooler
hosts may be shared and require matching the project-specific username from Connect.
Do not invent endpoint/username, print connection strings or paste passwords into chat.
SQL current_database()/current_user do NOT uniquely prove a Supabase project identity.
A display name, API URL check, generic database name `postgres`, IP address or an
arbitrary session GUC is not sufficient DB identity proof.

Read credentials through existing secure settings. Populate ignored staging env with
explicit staging values only; no production key. Use exact reviewed policy file:

```
node --experimental-transform-types src/test/security/staging-preflight.ts supabase/staging/.env.staging.local supabase/staging/readiness/approved-target.json
```

This is offline only, not permission to connect/write, not proof of key ownership,
and not network isolation. The DB service target must be verified independently.

After remote-read approval, run 01-context-and-platform.sql one SELECT at a time:
expected postgres major 17, intended execution role normally postgres, writable session,
USAGE/CREATE privileges and managed infrastructure. No four application tables or
named business functions may exist; any unexpected public object requires review.
Check extension list against source metadata and provider requirements; the app needs
core UUID/PLpgSQL, not blind installation of vault/storage/internal roles. Publication
must have compatible settings and operator must have permission to ALTER it; role
membership alone isn't a comprehensive permission proof.

Run 02-precondition-comparison.sql. EVERY passes value must be true, not null/error.
It compares exact baseline schema/default ACL expectations without changing anything.
Do not run this freshness check again as a success test after baseline: tables then
exist by design.

## Would a fresh project pass?

UNKNOWN until approved SELECTs run. Fresh does not imply production-compatible:
Postgres major could differ, public/extensions owners/ACLs or grantors may differ,
dashboard_user/managed roles may differ, or default ACL records may include extra
entries/global grants. Baseline demands exactly six global/public default records,
exact source privileges/grantors (array order ignored), and matching publication
flags. A legitimately fresh project can fail. Do not revoke managed grants, edit
baseline or suppress checks merely to pass. Export differences and obtain reviewed
compatibility decision; changed SQL requires a NEW hash and approval.

## Approval gate 2: backup, isolation, DDL

Before writes, operator checks Dashboard backup/restore availability, retention/PITR,
permissions and recovery destination; record evidence without customer data/secrets.
A backup listing is not a restore rehearsal. Separately approve a restore rehearsal
on disposable isolated infrastructure, or approve a documented recreate-staging
recovery plan where restore isn't available. Do not assume platform snapshot exists.
Capture pre-change catalog/ACL exports. No production backup is imported to staging.

Inventory Edge Functions, scheduled jobs, webhooks/database hooks, Auth emails/SMS,
Storage integrations and payment providers. Disable/route them to test sinks via a
separately approved staging operation; verify existing configuration before doing so.
No production credentials/data, real notifications/payments or automatic app traffic.
No frontend security tests yet: cbt.ts still has production fallback and actual
HTTP/WebSocket/SSR isolation is not implemented. Network restrictions/access control
must isolate staging; keeping a project ref unadvertised is not access control.

Explicit write approval must name project ref AND verified DB service, role, both
artifact hashes (or approve baseline only first), backup/recovery plan, isolated legacy
behavior and execution window. TRUNCATE bypasses RLS; MAINTAIN, broad authenticated
ALL policies and public definer RPCs are reproduced intentionally. Production untouched.

## Exact future execution sequence — DO NOT run now

1. Recompute hashes; repeat target/empty-state checks immediately before writes.
2. Execute entire baseline.sql as a single script with stop-on-error, not selected
   fragments. Do not run migrations/CLI push/pull/reset/link or individual components.
3. Require a successful COMMIT and run 03-post-baseline.sql under read approval.
   Expect 4 tables/52 columns (stores14, bags12, requests10, orders16), owner postgres,
   enabled/non-forced RLS; 4 PK + 1 unique + 4 FK, 5 indexes, 6 policies, 9 functions
   with supplied signatures/security/search_path/grants; 4 exact table ACLs; three
   application publication members. Compare definitions, not just counts. Four row
   counts must all be zero before seed. Confirm schema/default ACLs still match by
   catalog export; don't repeat the preflight freshness predicate as a success check.
4. Obtain separate seed approval if not already explicitly granted. In SAME SESSION,
   set `cbt.staging_seed_approved` to `yes` then execute unchanged seed file; this is
   only an acknowledgement, never a target identity/security check.
5. Require seed COMMIT; run 04-post-seed.sql immediately: stores2/bags5/orders6/requests3;
   orders hold2/pending1/paid1/delivered1/cancelled1; requests one each pending/approved/
   rejected; negative stock, order-store mismatch and amount mismatch counts all zero.
6. Save sanitized execution/result evidence and hashes; do not expose generated PINs,
   pickup codes or contact fields. Do not invoke get_orders_by_ids as a read-only
   check: it calls release_expired_holds and can mutate fixtures.

For an operator using psql with an independently verified libpq service entry named
`cuubuatoi_staging`, future commands AFTER the above approvals, from repo root:

```
psql 'service=cuubuatoi_staging' -X --set=ON_ERROR_STOP=1 --file=supabase/staging/baseline/reviewed/baseline.sql
```

After post-baseline checks and seed approval (separate command/session):

```
psql 'service=cuubuatoi_staging' -X --set=ON_ERROR_STOP=1 --command="SET cbt.staging_seed_approved = 'yes'" --file=supabase/staging/seed/synthetic-seed.sql
```

These are instructions, not executable automation files; no service is configured by
this task. Connection credentials stay in approved secret storage, not CLI arguments.
If using Dashboard instead, run the complete baseline only after ref confirmation.
Do not assume SQL Editor queries share a session for seed acknowledgement; use a
verified same-session runner or obtain an approved procedure, not a modified seed.

## Stop/failure procedure

Wrong/uncertain target, hash mismatch, any failed check, unexpected object/data,
permissions failure, isolation/backup gap: STOP before writes, no auto-retry.
Baseline statement error aborts its outer transaction. A stop-on-error psql process
closes the connection, rolling back uncommitted work. In an interactive session,
explicitly ROLLBACK the aborted transaction before approved catalog checks. Do not
resume at the failed component, add IF EXISTS or disable ACL preconditions.
If connection is lost, outcome may be unknown (including successful commit with
lost acknowledgement). Confirm context and inspect catalog state under read approval
before retry. If full schema committed, do not rerun baseline. If state appears
partial, stop to investigate other sessions/earlier runs; this file is atomic.
Seed failure rolls back its transaction, not the already committed baseline. Recheck
counts; no reset/truncate/delete of existing rows. Unknown seed commit outcome means
inspect first, never blindly rerun. Restore/recreate ONLY verified disposable staging
under separate approval; no production recovery/write operations are authorized.
