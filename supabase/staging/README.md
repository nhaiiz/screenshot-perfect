# Staging preparation (TASK 08A)

Prepared files only: no Supabase project, SQL, migration, CLI link, database write
or network access is performed. Existing app client/fallback, UI and Lovable
integration are unchanged. This directory is not an initialized CLI project.

## Independent target

Future staging must have its own Supabase project, public and privileged keys,
Auth test users and synthetic data. Never clone production rows/credentials.
Operator must confirm organization, region, costs, project ownership, outbound
integrations and access restrictions before separately approving provisioning.
Do not connect the Lovable production integration to staging as part of this task.

## Offline preflight

Requires Node 24 (current workspace version) for built-in TypeScript transform and
`node:util.parseEnv`; no package install or Supabase CLI invocation is needed.
From repository root, AFTER operator target review:

1. Copy `.env.example` in this directory to `.env.staging.local` beside it.
2. Copy `target-policy.example.json` to `target-policy.local.json` beside it.
3. Operator supplies the exact independent staging project identity and its own
   public key securely. Populate the production project denylist with ALL known
   production refs; refs are identifiers, never production keys. Templates have
   intentionally invalid placeholders. Keep the reviewed policy separate from
   arbitrary user/test inputs. Do not paste keys into command arguments or chat.
4. Run only this offline check:

```sh
node --experimental-transform-types src/test/security/staging-preflight.ts supabase/staging/.env.staging.local supabase/staging/target-policy.local.json
```

This reads only the two named files (does not inherit env values from process,
source shell files, import cbt.ts, create a Supabase client or run CLI/SQL).
It rejects non-staging identity, malformed policy/URL, production, unapproved and
local targets. Output is a static pass/fail, without URLs, refs or key values.
It does NOT authorize provisioning/writes and does NOT verify key ownership,
project existence, network connectivity or actual network isolation.

Missing/invalid file, placeholder, empty registry or inconsistent policy: stop,
obtain operator review and correct local configuration. Never bypass the check.

## Database and synthetic seed readiness

Read `baseline/README.md` for missing SQL and `seed/README.md` for the reproducible
load procedure. `seed/scenarios.json` specifies fixtures, not database rows.
No migration, seed.sql or config.toml is supplied to pretend the missing baseline
is ready. AGENTS.md still governs schema work; approval of schema ownership/scope
is required before a later task can create migrations.

## TASK 08B gates

- Confirm governance approval, independent project ownership/budget and staging
  provisioning approval. Creating a project is a separate external operation.
- Obtain/review exact schema metadata and pin compatible CLI/Postgres versions.
- Review any automatic jobs, webhooks and functions; isolate egress, disable real
  notifications/payments, restrict access to staging's current vulnerable baseline.
- After project creation, configure separate credentials securely and review target
  policy. Run offline preflight. Separately verify DB target before any DB operation.
- Review baseline, backup/restore rehearsal and rollback; obtain explicit approval
  for the exact staging DDL/fixtures. No production operations are included.
- Implement actual HTTP/WebSocket AND runner/SSR isolation before security tests.
  Passing pure preflight is not network interception. Existing frontend can still
  fall back to production: do not run it for staging tests until that is controlled.

Only then prepare/run an approved staging baseline and seed adapter. No such
commands are bundled here; no blanket `--yes`, remote reset, db pull/history repair,
project creation, migration push or automatic connection is part of the script.
