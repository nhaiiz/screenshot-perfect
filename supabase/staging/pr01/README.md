# PR01 — staging-only legacy access containment (APPLIED TO STAGING)

> **Status update — 2026-11-17**
>
> The reviewed PR01 containment migration has already been
> applied to Supabase Staging `hcwojuuunylyevedibsw`.
>
> Staging integration: 12/12 PASS.
> RLS, ACL and data integrity post-checks: PASS.
>
> Earlier preparation and execution instructions below
> are historical documentation, NOT authorization to rerun
> the migration or integration tests.
>
> Production deployment is NOT approved.
> GitHub PR01 remains Draft and must NOT be merged yet.
>
> See [the staging closure report](../../../docs/PR01-staging-security-closure.md) for the
> evidence, limitations and outstanding release gates.

## Scope / evidence

Prepared under explicit TASK09A authorization; AGENTS.md and baseline/seed unchanged.
Migration: `supabase/migrations/20261116000100_pr01_legacy_access_containment.sql`.
Exact baseline: four broad authenticated ALL policies plus public store/bag SELECT,
CRUD/TRUNCATE/REFERENCES/TRIGGER/MAINTAIN table grants, nine definer functions callable
by PUBLIC/anon/authenticated. No customer owner, store memberships or trusted admin
role model exists. Role labels supplied by a browser are not authorization.

Migration postconditions now check effective table/column/RPC privileges for both
client roles, including inherited/PUBLIC grants, unexpected overloads and privileged
membership. They also require exact catalog names/definitions, postgres ownership,
security_barrier-only options and SELECT-only effective access. Any mismatch aborts
before COMMIT; no managed memberships are rewritten. Projection checks use catalog output names/types/order, compatible direct columns
and rewrite dependencies, not pg_get_viewdef text equality. No sensitive dependency
is permitted. See catalog-runtime-fix.md for the targeted TASK09A.5 change.

Migration removes the six policies, revokes all client table and column privileges
(including TRUNCATE/MAINTAIN), revokes client CREATE on public and EXECUTE on the nine
known RPC/helper signatures. Unknown policy counts abort, missing policy/function
signatures abort transaction. It does not change function bodies or payment/stock
semantics. postgres/service_role remain explicit trusted backend operators, not
customer/admin identities. New views remove provider-default write grants and grant
SELECT only. Public catalog projections intentionally run with postgres owner rights
and security_barrier; client has no base-table privilege. Explicit columns exclude
staff_pin/bank_info/customer_phone. Do not change to invoker views casually.

No global provider default ACL changes: every future object needs explicit grants
review. No new definer function is created, no Auth/membership/ownership is invented.
RLS stays enabled, no policies permit normal client access to underlying tables.

## Expected permissions before / after

| Path | Before | After PR01 |
| --- | --- | --- |
| anon store/bag read | Base SELECT including store secrets | Only catalog views; no sensitive columns |
| authenticated table read/write | All four broadly accessible | Base table/column access denied |
| anon table writes | Grants exist; RLS can deny rows | Privileges revoked, independent deny layer |
| anon/authenticated TRUNCATE | Granted; RLS does not protect it | Denied |
| client legacy RPC/helper | PUBLIC EXECUTE with definer privilege | EXECUTE denied |
| catalog views | Absent | anon/authenticated SELECT only |
| postgres/service backend | Privileged | Still privileged, must never proxy arbitrary client input |
| owner/staff/admin UI users | No real role distinction | No privilege until explicit model/APIs exist |

## Compatibility breaks (staging only)

- `src/components/cbt/customer.tsx:18`: queries stores/rescue_bags directly; must use
  catalog_stores/catalog_rescue_bags in a later approved adapter change. Current UI
  discovery will error after PR01; this task does not change the frontend.
- Customer ordersQuery/reserve/payment-report/Review calls (lines 19,29,45,49) fail
  closed until secure ownership/capability APIs replace them.
- `counter.tsx:15,22,25-27`: PIN dashboard, stock, bag requests and delivery blocked.
- `admin.tsx:14,17,21,23,24`: session login does not grant admin; direct accounting,
  payment/settlement, approvals and onboarding blocked pending authorized commands.
- Customer account signup must not be enabled as a way to restore admin access.
- Realtime clients lose base-table visibility; use tested authorized transport later.
- cbt.ts, UI, fallback/hosting and production behavior are unchanged by repo-only work.

## SQL integration runner — explicit opt-in, NOT run by npm test

Requires Node24, a trusted absolute STAGING_PSQL_PATH to an operator-installed psql17, a verified provider root CA file, separate
staging credentials in ignored local file, approved-target.json and migration hash.
The original runner implementation task installed no dependencies and created no
project or connection. Later operator staging execution is recorded in the closure
report; it is not authorization for any additional run.
Copy `.env.example` here to `.env.pr01.local` and supply values through approved
secure configuration, never chat or CLI args. Read staging-preflight runbook first.
The approved target remains cuubuatoi-staging / hcwojuuunylyevedibsw.

Future command ONLY after separate integration-test approval:

```
node --experimental-transform-types src/test/security/pr01/integration-runner.ts supabase/staging/pr01/.env.pr01.local
```

STAGING_PR01_TESTS_APPROVED must be yes and STAGING_PR01_MIGRATION_SHA256 must equal
reviewed SQL SHA-256. STAGING_PR01_ACL_SHA256 and STAGING_PR01_RLS_SHA256
must match BOTH the actual assertion files and the reviewed hashes pinned in runner
suite metadata. A modified, empty or substituted suite is rejected before psql, even
if someone supplies its new hash only in env. Changing approved suites needs code
review and refreshed explicit approval of all affected hashes. API target passes existing validator/production denylist;
Direct mode still requires db.<approved-ref>.supabase.co:5432, database postgres,
username postgres. Explicit session-pooler mode requires all four DB routing fields
and an exact reviewed approvedSessionPoolers entry in approved-target.json. The
operator confirmed aws-0-ap-southeast-2.pooler.supabase.com:5432, database postgres,
username postgres.hcwojuuunylyevedibsw in Supabase Connect for cuubuatoi-staging.
Port 6543 / transaction-pooler, missing session fields, lookalike hosts, other project
usernames and unregistered endpoints fail closed. There is no automatic fallback.
See windows-session-pooler.md for configuration and offline preflight commands.
The runner first checks the trusted regular executable/realpath and local --version (major17).
No PATH search or shell is used. See windows-session-pooler.md for executable-only
offline preflight, fixed diagnostics and patch transfer. Windows explicitly requires
a canonical SystemRoot; only constructed trusted process paths are passed.
psql uses verify-full/root CA, no startup rc, no interactive password and a minimal
environment (no ambient PGOPTIONS/PGSERVICE/PGHOSTADDR). Missing configuration fails
before DB process creation; script never applies migration/seed or creates actors.
Public-key format validation isn't proof of key ownership or DB project existence.

The broker uses postgres for role setup and a temporary SELECT grant fixture inside
a separate rollback-only RLS batch. All assertions run as
anon/authenticated and check current_user is neither superuser nor BYPASSRLS. No
RLS assertion is made with postgres or service_role as effective role. JWT contexts
have synthetic UUIDs/role labels: these are SQL authorization tests, NOT verification
of Supabase Auth signatures, real account login, actual owner/staff membership or
frontend behavior. Owner/staff/admin labels deliberately test escalation attempts.
Until a role model exists all authenticated labels must be denied base/RPC access.

Six actors each execute two suites (12 attempts total). The ACL/catalog suite has
123 runtime assertion checkpoints; the RLS suite has 13 (816 across all actors).
Each suite checks the exact effective role, synthetic subject and actor claim labels.
A fresh per-attempt UUID and cleared transaction-local completion state prevent stale
evidence reuse. Completion JSON is written only at the end of the checked DO block,
after the exact counter is reached. The trailing SELECT only reads that state; it
cannot manufacture success when the DO block is skipped. Runner requires exact suite,
actor, role, subject, nonce, assertion count and passed status, then verifies the full
6x2 receipt set before printing any success. Missing/multiple/marker-only output,
partial count, unknown fields, replay or duplicate actor/suite are failures.

Actor tests exercise real SELECT/INSERT/UPDATE/DELETE/TRUNCATE attempts and
column privileges including REFERENCES, exact view owner/options/projection, cross-customer order IDs, actual revoked RPC invocation, grants
for all nine definer functions, positive catalog reads, absent sensitive fields and
view writes. Only permission-denied SQLSTATE is accepted for forbidden operations;
other errors fail. Positive reads require the approved seed's 2 stores and 5 bags.
Each actor also runs a separate deny-all RLS batch: SELECT is temporarily granted
by the broker, then non-bypass actor SELECTs must return zero rows. This distinguishes
RLS enforcement from ACL denial; the grant fixture is rolled back, not persisted.
All batches use BEGIN/ROLLBACK. If an operation unexpectedly succeeds the assertion
throws and connection close/rollback prevents persistent mutation. Tests are still
potentially disruptive attempts: no concurrent app/writers; never run on production.

This is NOT a claim of network isolation: no browser interception, OS firewall,
HTTP/WS or SSR isolation is implemented. Runner's only intended network destination
is the reviewed direct or Session Pooler staging endpoint; egress controls remain operator responsibility.
Fixed allowlisted stage/category/attempt/validated diagnostics replace the generic error.
Raw psql errors/rows/passwords are not emitted; failed runs are FAIL/BLOCKED, not
passed/skipped. No default auto-skip conceals failed preflight. Real Auth/API/E2E
coverage requires separate approved provisioning and endpoint work.

## Historical first-application gates and recovery

The migration referenced by this runbook has already been applied to staging. Do not replay its original
first-application sequence against that project. Any future read, integration run,
rebuild or recovery requires its own explicit approval; production remains excluded.

1. Review migration hash and exact SQL, backup current staging schema/data/ACLs and
   role/default privileges; confirm staging identity directly and isolate egress.
2. Confirm reconstruct/restore plan and synthetic fixtures. Keep snapshots of six
   dropped policies and grants; baseline is not a rollback script for populated DB.
3. Resolve existing unmanaged migration history/governance before using CLI; a file
   under migrations is not permission to db push/link/repair or replay baseline.
4. Obtain explicit approval for applying ONLY this migration to staging. It is one
   transaction; errors rollback. On unknown commit outcome inspect catalog first.
5. Separately approve integration attempts, secure credentials and artifact hash;
   run the guarded runner only after migration. Report all six actors and assertions.
6. Post-check catalogue/ACLs and fixture integrity; production remains untouched.

Rollback: prefer forward-fix or temporarily disable impacted flows. Do not restore
broad ALL policies/PUBLIC RPC execution as an automatic recovery. If staging must
be rebuilt, obtain separate permission for its verified target and approved baseline/
seed; no remote reset/truncate/rebuild script is supplied. Any reverse-permission SQL
needs explicit security approval. Transaction rollback cannot undo a committed change
and Git revert does not revert a DB. Monitor denied operations, unexpected privilege
changes, function exposure and failing catalog positive controls without logging PII.

## Local checks / limitations

Run npm run typecheck and npm test (offline safety/helper tests only). Static SQL and
PL/pgSQL parsing alone does not prove runtime permissions. The operator subsequently
completed all 12 approved staging integration attempts and post-checks, as recorded
in the closure report at tested commit 5b860f7. The earlier implementation-only
no-execution statements are historical, not the current staging status. No new
execution is authorized here, and the current legacy customer/store/admin workflows
are not claimed functional on hardened staging.

## Session Pooler isolation

Session Pooler retains a database session for a client connection. Each of the 12
attempts still creates a fresh psql connection and runs one BEGIN/ROLLBACK batch.
SET LOCAL ROLE, synthetic JWT claims and completion state are scoped to that
transaction; success rolls back explicitly, SQL errors stop psql and disconnect
without COMMIT. No session-level SET ROLE, persistent role state, prepared statement,
backend PID affinity or reuse between actors is required. The broker login remains
postgres.<project-ref> at the pooler; suites assert the effective SQL current_user
is anon/authenticated, not the broker. Completion receipts still bind each actor,
subject and fresh nonce. The recorded staging run exercised provider role-switching
and TLS for the tested configuration. This does not prove every future installation
or network path works; a future run needs separate approval and must not bypass a
failed assertion.
TLS verify-full authenticates the exact pooler hostname with the operator's trusted
CA, not a project-specific hostname. The shared hostname alone does not prove
project identity: trusted registration + exact project-qualified username + Dashboard
confirmation bind routing. Do not substitute hostaddr, disable TLS or use port 6543.
