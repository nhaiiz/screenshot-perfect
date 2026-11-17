# PR01 — Staging Security Containment Closure

Date: 2026-11-17
Project: Cuu Bua Toi 2.0
Repository: nhaiiz/screenshot-perfect
Tested commit: 5b860f7
Staging Supabase ref: hcwojuuunylyevedibsw

## Decision

STAGING SECURITY GATE: PASS
GITHUB MERGE: PENDING
PRODUCTION DEPLOYMENT: NOT APPROVED

This report records staging evidence only. It does not
authorize a merge, migration replay, production deployment,
database restore or application release.

## Security scope

PR01 contains legacy access to:

- public.stores
- public.rescue_bags
- public.orders
- public.bag_requests

All four tables have RLS enabled and zero policies.

Direct client table and column access was revoked for
anon and authenticated roles.

EXECUTE permission was revoked for nine legacy RPCs.

Two catalog views expose approved public projections:
- public.catalog_stores
- public.catalog_rescue_bags

## Verified testing evidence

- Typecheck: PASS
- Local Vitest: 219/219 PASS
- Frontend build: PASS
- SSR build: PASS
- Nitro/Cloudflare build: PASS
- Integration: 12/12 rollback-only attempts PASS
- Actors: 6
- Suites: ACL and RLS
- Post-check RLS: 4/4 PASS
- Post-check client SELECT denial: 8/8 PASS
- Post-check row counts: 4/4 MATCH
- Post-check SHA-256 data digests: 4/4 MATCH
- Private integration configuration: removed
- Post-check read-only PostgreSQL session: closed

Verified staging row counts:
- stores: 2
- rescue_bags: 5
- orders: 6
- bag_requests: 3

## Data integrity qualification

The four data digests matched the most recent baseline
recorded before the successful integration run.

No pre-failure digest is available for the earlier failed
integration attempt. Historical integrity across that
earlier event remains UNKNOWN.

## Backup and recovery limitations

The existing staging archive checksum was verified.
pg_restore --list successfully inspected its contents.

A complete restore drill has NOT been performed.

The archive must NOT be represented as a complete
Supabase platform backup covering Auth, Storage and
all managed services.

No automatic recovery or restore is authorized.

## Compatibility and release risks

The current frontend still contains direct legacy table
and RPC calls.

The current application client also contains a fallback
to the production Supabase project.

Applying the PR01 containment migration to production
before implementing compatible secure APIs may break
customer, store and administrative functionality.

The Lovable Git synchronization and deployment behavior
has not been completely verified.

No GitHub CI workflow run was returned during the
initial PR review. Local test PASS is not a CI PASS.

Secret-pattern screening found three matches in test
files. Test-fixture context was identified, but provenance
of every credential-like string has not been fully verified.

## Pre-merge requirements

- [ ] Finish credential and secret-fixture review.
- [ ] Review the exact proposed GitHub PR diff.
- [ ] Ensure migration cannot be automatically applied
      to production as an unintended merge side effect.
- [ ] Reconcile staging runbooks that still say NOT APPLIED.
- [ ] Verify CI or document the independent review gate.
- [ ] Approve merge separately from production deployment.

## Final assessment

PR01 has passed the scoped staging security containment
checks, including all 12 integration attempts and the
post-integration database verification.

The PR should remain Draft until the outstanding
pre-merge requirements have been reviewed.

No production security or deployment readiness claim
is made by this report.