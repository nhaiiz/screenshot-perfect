# Staging application baseline — complete for supplied metadata scope

Current entrypoint: `baseline.sql`, an atomic concatenation of the ordered reviewed
components below (one BEGIN/COMMIT). Execute EITHER that file OR individual components,
never both. Nothing has been executed. Historical TASK08B1 and SUPPLEMENTAL-review
notes describe earlier incomplete snapshots, superseded by this readiness report.
No migration/CLI link or deployment operation is bundled.

## Scope and exact order

1. 00-prerequisites.sql: require core UUID support and absent application relations.
2. 05-platform-acl-preconditions.sql: require PostgreSQL 17 and exact supplied public/
   extensions schema owners/ACLs and six global/public default-ACL records. Compare
   role names/privileges/grantors independent of array ordering. No platform role,
   ownership or default privilege is changed. If staging differs: STOP for review.
3. 10-tables-and-indexes.sql: 4 tables, 52 columns, source defaults/nullability/types,
   postgres ownership and 5 exact unique indexes.
4. 15-constraints.sql: attach 4 PKs/1 unique to supplied backing indexes; 4 exact FKs.
5. 20-functions.sql: release helper first, then 8 business functions. Source bodies
   unchanged; only line endings/statement terminators normalized. Legacy postgres
   owner, SECURITY DEFINER/search_path preserved, no silent authorization fixes.
6. 30-legacy-rls-and-known-grants.sql: 6 exact policies, RLS enabled/not forced,
   supplied function grants, preliminary table grants.
7. 35-known-table-grants.sql: normalize full table ACLs from 02-complete-acls.csv;
   privileges include INSERT/SELECT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER/MAINTAIN
   for postgres, anon, authenticated, service_role. No explicit column grants exist.
8. 40-application-realtime.sql: require compatible provider publication settings,
   then add only bags/orders/requests with exact supplied column lists. No stores
   membership or provider realtime message partitions are invented.
9. Separately approved `supabase/staging/seed/synthetic-seed.sql` transaction.

The atomic file permits missing tables at start and fails on incompatible provider
ACLs before creating them. Runtime failure rolls back its application DDL, not an
already committed seed or externally managed state. Do not rerun on non-empty schema.
Individual components are separately transactional and need their own partial-failure
recovery plan if an operator deliberately chooses that route.

## Managed dependencies and remaining execution prerequisites

Production reports PostgreSQL 17.11, pg_stat_statements 1.11, pgcrypto 1.3, plpgsql
1.0, supabase_vault 0.3.2, uuid-ossp 1.1. Application definitions require core
UUID generation and PL/pgSQL; no additional CREATE EXTENSION is invented. Provider
infrastructure, roles, auth/storage and realtime schemas must exist on fresh hosted
Supabase. Managed storage triggers from metadata are not replayed. Source OIDs are
not portable and are not used as target identities. Staging provider compatibility
has NOT been checked remotely; operator must resolve any drift before execution.

Complete for the supplied application-object scope does not mean a full physical
production clone. No production rows, Auth users, secrets, Storage objects, cron
commands or provider internals are imported. External scheduler/notification/payment
behavior still needs a non-secret deployment inventory and must be disabled/mocked
for staging. Public/default ACL checks intentionally abort rather than silently
rewriting privileges on provider-managed objects, including supabase_admin defaults.

## Safety and approval

Legacy permissive ALL policies, public EXECUTE, broad table grants and insecure RPC
behavior are preserved for characterization. TRUNCATE is NOT protected by RLS;
MAINTAIN is also explicitly present. Do not expose staging to untrusted users and do
not call this a security hardening baseline. PR01 remains separate.

Before execution: independently verify actual staging DB endpoint/project identity,
not merely display name or API URL; run offline preflight with trusted production
registry; approve schema governance scope, baseline hash, backup/restore/rollback,
staging restrictions and exact DDL window. Preflight is not network isolation.
A mismatch in platform preconditions is a blocker, not permission to bypass checks.
Never apply this fresh-schema baseline to production or use history repair/reset.

Seed is separate, one-shot on empty tables, with fictional labels, stable UUIDs,
run-time generated PINs/codes and transaction-relative timestamps. It creates no
Auth roles/users/passwords. Non-phone contact labels intentionally do not satisfy
frontend phone input validation. No bank data is provided; existing frontend payment
fallback must still be blocked/mocked. Legacy order reads can expire hold fixtures.
Same-session seed acknowledgement is only operator intent, not target verification.

## Validation status

SQL and PL/pgSQL static parsing only; no database execution. These checks cannot
prove provider permissions, object resolution, concurrency, or effective runtime
access. Real DB validation requires separate approval in an isolated environment.
Metadata hashes/provenance and atomic SQL hash are in ../metadata-provenance.json.
