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

The testing results below are the recorded operator evidence for commit 5b860f7.
The subsequent read-only source audit reviewed PR01 at
43681ddadd13692044270d1d6db35a65b2f96303; it did not rerun database tests.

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
to the production Supabase project when explicit environment variables are absent.
The new pure environment validators are not integrated into this client. Local,
SSR or preview execution must not be assumed isolated from production by those
validators. Runtime fallback changes require a separate reviewed task.

Applying the PR01 containment migration to production
before implementing compatible secure APIs may break
customer, store and administrative functionality. PR01 does not supply the PR02
secure APIs or customer/store/admin ownership model needed to replace these paths.
A repository merge is not itself a database migration, but external automation
must be checked before any merge or push is approved.

The Lovable Git synchronization and deployment behavior
has not been completely verified.

The read-only GitHub check at head 43681dd returned zero check runs, zero commit
status contexts and zero Actions workflows; the checkout has no .github directory.
The combined status response was pending with no contexts. Neither mergeability
nor local test PASS is CI PASS. External Lovable/hosting automation remains
unverified; the absence of Actions does not establish the absence of deployments.

## Secret-scanning audit (2026-11-17)

Two reported generic-api-key findings were reviewed against their historical source
and the official Gitleaks v8.30.1 rule configuration. Capture values are deliberately
omitted. No scanner suppression or runtime change was made in this audit.

| Finding | Historical location | Classification and evidence | Disposition |
| --- | --- | --- | --- |
| A | fb71f761, supabase/staging/pr01/windows-session-pooler.md:78 | Migration SHA-256 checksum; capture exactly matches the approved PR01 migration artifact hash | False positive; no credential rotation required |
| B | 1d66395a, src/lib/cbt.ts:7 | Supabase publishable-format key passed to the browser client; unchanged in PR01 relative to main at the reviewed base | Not a privileged secret; no rotation required on this finding alone |

The publishable client key is not a service_role/secret key. Its classification does
not verify project ownership, current validity or production RLS/permissions; no
Supabase request was made. The production fallback remains a separate release risk.

The reviewed test patterns are explicit synthetic constants (including privileged-key
negative-test sentinels and synthetic database passwords) or locally generated mock
JWTs with a synthetic signature. They are not evidence of live privileged credentials.
This conclusion is scoped to the reviewed strings, not a guarantee about all possible
secrets in history. Gitleaks was not installed in the audit environment: the full
history scan was not rerun and is not declared clean. The previously reported scan
must not be represented as a zero-findings PASS.

If scanner exceptions are separately approved, use only the verified finding
fingerprints from a redacted scanner report. Do not broadly ignore the document,
cbt.ts, all hashes or all Supabase key prefixes. No secret values should be copied
into an allowlist. A future genuine-secret finding requires a stop and separate
rotation/revocation authorization.

## Pre-merge requirements

- [x] Classify the two reported Gitleaks findings and reviewed synthetic fixtures.
- [x] Verify the 58-file PR scope at 43681dd and review security-relevant changes;
      this was not an exhaustive independent line-by-line audit of every file.
- [ ] Review this documentation-only follow-up before commit/push.
- [ ] Decide whether to record narrow scanner dispositions or separately approve
      fingerprint exceptions; do not claim a clean history scan without evidence.
- [ ] Ensure migration cannot be automatically applied
      to production as an unintended merge side effect.
- [x] Reconcile PR01 runbooks with the staging closure; retain original
      preparation, failed-attempt and patch-transfer procedures as historical only.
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
