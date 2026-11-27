# TASK09A.5 — historical catalog postcondition fix

> **Current status — 2026-11-17:** The corrected migration was subsequently applied
> to staging and the operator recorded 12/12 integration PASS plus post-checks.
> See the [closure report](../../../docs/PR01-staging-security-closure.md).
> The explanation and retry sequence below preserve the original TASK09A.5 context,
> when execution had not yet occurred. They do not authorize replay, a new test,
> production changes, merge or deployment.

## Exact failing condition

The previous hash 4cd9b0cef9e3715ab575fac4c051396068609c27700bffc098403c857fe7e0ff
raised `Catalog projection/definition mismatch` only in the catalog check combining
output-name comparison with normalized pg_get_viewdef text equality. The same
artifact creates explicit column lists identical to expected_columns. With that
exact artifact/full transaction, the brittle definition comparison is the relevant
failure path: its expected text forces a base-table prefix on each column, while
PostgreSQL may deparse an equivalent view without those prefixes. Actual server
pg_get_viewdef output was NOT supplied, so we do not claim to have observed its
exact rendered string or to have reproduced the remote run locally.

The old normalization removed whitespace/schema prefixes, not every valid SQL
rendering distinction. Example equivalent renderings `SELECT stores.id FROM stores`
and `SELECT id FROM stores` were treated differently. pg_get_viewdef is useful for
human diagnostics, not an exact-text security contract.

## What changed / what did not

Migration and ACL suite now verify:

- exact output column names/order AND fixed approved PostgreSQL types/typmods;
- matching base-column type/typmod/collation and direct-column updatability metadata;
- the view remains a simple auto-updatable projection (metadata only, NOT granted
  write access); direct-expression outputs and non-updatable joins/aggregations fail;
- exactly one _RETURN rule, no other relation or recorded function dependencies;
- referenced base-column numbers exactly match the approved public fields. Store
  bank_info/staff_pin and any additional base field dependency fail closed.

No pg_get_viewdef equality remains. This is a security contract for approved outputs,
single-base direct projections and dependency boundaries, not a proof of equivalence
of arbitrary SQL (for example predicates using only approved fields). View CREATE
statements are UNCHANGED and contain no such predicates. Owner postgres, exact
security_barrier options, owner-rights semantics, RLS, SELECT-only effective access,
base/RPC privilege postconditions, all revocations and rollback are unchanged.

The ACL suite still has 123 completion checkpoints (the projection checkpoint now
contains catalog checks). Its pinned hash is refreshed; RLS suite/count/hash unchanged.
No suite approval was silently reused. No database query or integration attempt
ran during that original fix-preparation task; later execution is recorded separately.

## New hashes

- migration: `7e8d49a13bb03e863268615f805531cc5f2324238b950faeaed9216f74e57ab8`
- actor assertions: `8ea83eeac5b923fbc593b3291c254ab45448d2299ba6ab24cab227e5ce335c84`
- RLS assertions (unchanged): `c523ae80abe6007f3a3b5eb52cca02c31d2cf5c6662a1fab837b97cf21b652e8`

## Historical checks before retrying the then-failed migration

1. Operator confirms the failed transaction did not commit: approved pre-migration
   SELECTs should show six legacy policies, absent catalog views, original grants
   and the same 16-row counts/digests. SQL Editor success/failure history alone is
   not a substitute for current state. If session is aborted, resolve/rollback it
   through the approved operator procedure first.
2. Stop on drift or ambiguous commit outcome; no partial retry, IF EXISTS bypass,
   baseline reapply or blind deletion. Failed atomic PR01 should leave data intact.
3. Review new diff/hash, renew approval for corrected migration on the verified
   staging endpoint, keep app/jobs/concurrent writers isolated.
4. Execute only the entire corrected migration after approval, not now. Then review
   post-migration metadata/digests. At that stage integration still awaited separate
   approval and the new actor-suite hash; the later completed run is in the closure
   report. This historical sequence is not authorization for another run.

Static SQL/PLpgSQL parsing and local unit tests cannot establish runtime catalog
results. The corrected guard required subsequent approved staging confirmation;
that later confirmation and integration PASS are now recorded in the closure report.
No frontend/business workflow, production configuration, managed roles or AGENTS.md
was changed. No deployment/commit/push occurred during the original preparation task.
