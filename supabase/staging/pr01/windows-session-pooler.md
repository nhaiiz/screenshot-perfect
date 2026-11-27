# PR01: Windows Session Pooler operator reference

> **Current status — 2026-11-17:** PR01 has been applied to staging only. At tested
> commit 5b860f7, the operator recorded all 12 integration attempts and the
> post-integration RLS/ACL/data-integrity checks PASS. See the
> [closure report](../../../docs/PR01-staging-security-closure.md).
> Initial setup, failed-run diagnostics and patch-transfer commands below are
> retained for historical context. Do not execute them to reproduce a completed
> run, recreate removed credentials or reapply old patches. Any future connection
> or integration attempt requires separate explicit approval. PR #1 stays Draft;
> merge and production deployment are not approved.

No migration or integration execution was performed when preparing this guide.
Use Node24 and an operator-trusted PostgreSQL17 installation; PATH lookup is forbidden. Run commands from the repository root, in the same
PowerShell session. No password, API key or connection URI belongs in command args,
console output, screenshots, Git or chat. Do not enable transcripts.

## Reviewed routing

Operator confirmed in Supabase Connect, **Session Pooler**, cuubuatoi-staging:

- Host: `aws-0-ap-southeast-2.pooler.supabase.com`
- Port: `5432` (never `6543`)
- Database: `postgres`
- Username: `postgres.hcwojuuunylyevedibsw`
- API project ref: `hcwojuuunylyevedibsw`
- CA: `C:\Users\hai.postgresql\supabase-staging-ca.crt`

This non-secret tuple is pinned in `../readiness/approved-target.json`. Do not replace
it from ambient env or accept any pooler host by suffix alone. Reconfirm Dashboard
project and mode immediately before execution. Hostname is shared across projects;
username must match the staging ref. Actual connectivity/CA acceptance is not proven
offline. Existing CA must be independently trusted for this hostname; stop on TLS
errors, do not switch to require/prefer or disable verification.

## Trusted executable: credential-free OFFLINE preflight

Confirmed Windows observations: the old runner's `psql` PATH lookup produced ENOENT
with and without SystemRoot; the absolute official executable launched successfully.
This confirms executable resolution failure in that diagnostic. The historical generic
FAILED/BLOCKED output alone cannot prove how far that earlier integration attempt got.
SystemRoot was not shown to cause that ENOENT; it remains an explicitly required
Windows process prerequisite, not a reason to inherit the entire ambient environment.

The runner now requires `STAGING_PSQL_PATH`. The reviewed Windows location is:

```dotenv
STAGING_PSQL_PATH='C:\Program Files\PostgreSQL\17\bin\psql.exe'
```

Only that installation location (case insensitive), or Linux `/usr/bin/psql` and
`/usr/lib/postgresql/17/bin/psql`, is accepted. Realpath must stay in the reviewed
locations; the packaged Linux `/usr/share/postgresql-common/pg_wrapper` is supported.
Relative/UNC/device/temp paths, shell scripts selected by env, arbitrary PATH lookup
and other installation locations fail closed. A different installation needs review.
The file must exist and be regular. Operator must trust the official installation
and its filesystem ACLs; location/version validation is not Authenticode/signature
verification and cannot protect against an administrator replacing a trusted binary.

Run from the updated repository, without a private config file or credentials:

```powershell
$ErrorActionPreference = 'Stop'
$psqlPath = 'C:\Program Files\PostgreSQL\17\bin\psql.exe'
node --experimental-transform-types src/test/security/pr01/integration-runner.ts --preflight-executable "$psqlPath"
if ($LASTEXITCODE -ne 0) { throw 'Executable preflight failed. Stop.' }
```

This mode reads no SQL/config artifacts and only runs `--version` with a 5-second
limit. It cannot enter integration attempts. It validates major17, not an exact
minor version. Windows SystemRoot must be an existing canonical drive-local Windows
directory. Only SystemRoot/WINDIR and a constructed trusted PATH are passed;
ambient PGOPTIONS/PGHOSTADDR/PGSERVICE/OPENSSL_CONF/NODE_OPTIONS are not inherited.
No shell is used and child cwd is the approved executable directory. A future
integration still uses verify-full, the reviewed CA and the unchanged endpoint.

## Configure the existing private env file (offline)

Use the private, access-restricted env file already prepared in TASK09A.6B, outside
the repository. It must already contain staging public key and staging DB password
supplied with hidden prompts, never production credentials. Runner still reads
STAGING_DB_PASSWORD from that file, not ambient PGPASSWORD. Do not create additional
credential copies. This script only updates routing/CA/approval fields, never prints
the file, and leaves execution approval **no**. If the private file was deleted,
repeat the secure credential setup from TASK09A.6B first. The tracked .env.example
contains placeholders only, not usable credentials.

```powershell
$ErrorActionPreference = 'Stop'
node --version
# Do not use bare psql; run the executable-only preflight above first.
$pr01EnvFile = Read-Host 'Absolute path to existing private PR01 env file'
if (-not (Test-Path -LiteralPath $pr01EnvFile -PathType Leaf)) { throw 'Missing private config.' }
$pr01CA = 'C:\Users\hai.postgresql\supabase-staging-ca.crt'
if (-not (Test-Path -LiteralPath $pr01CA -PathType Leaf)) { throw 'Missing trusted CA.' }
$updates = [ordered]@{
    STAGING_PSQL_PATH = "'C:\Program Files\PostgreSQL\17\bin\psql.exe'"
    STAGING_DB_CONNECTION_MODE = 'session-pooler'
    STAGING_DB_HOST = 'aws-0-ap-southeast-2.pooler.supabase.com'
    STAGING_DB_PORT = '5432'
    STAGING_DB_NAME = 'postgres'
    STAGING_DB_USER = 'postgres.hcwojuuunylyevedibsw'
    STAGING_DB_SSLROOTCERT = "'$pr01CA'"
    STAGING_PR01_TESTS_APPROVED = 'no'
}
try {
    $text = [IO.File]::ReadAllText($pr01EnvFile)
    foreach ($item in $updates.GetEnumerator()) {
        $pattern = '(?m)^' + [regex]::Escape($item.Key) + '=.*$'
        $matchesCount = [regex]::Matches($text, $pattern).Count
        if ($matchesCount -gt 1) { throw 'Duplicate configuration field.' }
        $line = $item.Key + '=' + $item.Value
        if ($matchesCount -eq 1) {
            $text = [regex]::Replace($text, $pattern, $line)
        } else {
            $text += "`n" + $line + "`n"
        }
    }
    [IO.File]::WriteAllText($pr01EnvFile, $text, [Text.UTF8Encoding]::new($false))
} finally { $text = $null }
```

## Verify hashes and application target (offline)

Do not change approved hashes or convert SQL line endings to force a pass. Stop on
any mismatch. These commands make no database connection:

```powershell
$hashes = [ordered]@{
    'supabase/migrations/20261116000100_pr01_legacy_access_containment.sql' = '7e8d49a13bb03e863268615f805531cc5f2324238b950faeaed9216f74e57ab8'
    'supabase/staging/pr01/actor-assertions.sql' = '8ea83eeac5b923fbc593b3291c254ab45448d2299ba6ab24cab227e5ce335c84'
    'supabase/staging/pr01/rls-assertions.sql' = 'c523ae80abe6007f3a3b5eb52cca02c31d2cf5c6662a1fab837b97cf21b652e8'
}
foreach ($item in $hashes.GetEnumerator()) {
    if ((Get-FileHash -LiteralPath $item.Key -Algorithm SHA256).Hash.ToLowerInvariant() -cne $item.Value) {
        throw "Artifact mismatch: $($item.Key)"
    }
    Write-Host "PASS SHA-256: $($item.Key)"
}
node --experimental-transform-types src/test/security/staging-preflight.ts "$pr01EnvFile" supabase/staging/readiness/approved-target.json
if ($LASTEXITCODE -ne 0) { throw 'Offline target preflight failed.' }
```

Application preflight checks target policy/public key format, not DB routing, password
validity, actual DB state or network isolation. Full runner validation follows below.

## Separate approval, full offline runner validation, then STOP

Prerequisites: migration already applied at approved hash; verified post-state and
16 unchanged synthetic records; trusted CA; no app/cron/webhook/concurrent writers;
no real integrations; recovery plan. Obtain separate approval for the **12 integration
attempts**, not just migration or code changes. Do not run the following approval
step without it. Never auto-retry a failed attempt.

```powershell
$ack = Read-Host 'After separate approval and isolation, type APPROVE PR01 STAGING TESTS'
if ($ack -cne 'APPROVE PR01 STAGING TESTS') { throw 'Not approved.' }
try {
    $text = [IO.File]::ReadAllText($pr01EnvFile)
    $pattern = '(?m)^STAGING_PR01_TESTS_APPROVED=no\r?$'
    if ([regex]::Matches($text, $pattern).Count -ne 1) { throw 'Invalid approval state.' }
    $text = [regex]::Replace($text, $pattern, 'STAGING_PR01_TESTS_APPROVED=yes')
    [IO.File]::WriteAllText($pr01EnvFile, $text, [Text.UTF8Encoding]::new($false))
} finally { $text = $null }

# Import validators only; this does NOT invoke the runner main or psql.
@'
import { readFileSync, existsSync } from 'node:fs';
import { validateIntegrationConfig } from './src/test/security/pr01/integration-runner.ts';
import { preparePsql } from './src/test/security/pr01/psql-runtime.ts';
try {
  const config = validateIntegrationConfig(
    readFileSync(process.argv[2], 'utf8'),
    JSON.parse(readFileSync('supabase/staging/readiness/approved-target.json', 'utf8')),
    readFileSync('supabase/migrations/20261116000100_pr01_legacy_access_containment.sql', 'utf8'),
    {
      acl: readFileSync('supabase/staging/pr01/actor-assertions.sql', 'utf8'),
      rls: readFileSync('supabase/staging/pr01/rls-assertions.sql', 'utf8'),
    }
  );
  if (!existsSync(config.rootCertificate)) throw new Error();
  preparePsql(config.psqlPath); // Local --version only, never SQL or a connection.
  console.log('PASS: full runner configuration validated OFFLINE; no connection made.');
} catch {
  console.error('BLOCKED: offline runner configuration rejected.');
  process.exitCode = 1;
}
'@ | node --experimental-transform-types --input-type=module - "$pr01EnvFile"
if ($LASTEXITCODE -ne 0) { throw 'Full offline preflight failed; do not execute.' }
```

**Stop here for review.** Nothing above executes a database query.

## Historical integration command — future reuse requires separate approval

```powershell
try {
    node --experimental-transform-types src/test/security/pr01/integration-runner.ts "$pr01EnvFile"
    if ($LASTEXITCODE -ne 0) { throw 'Integration FAIL/BLOCKED; stop without retry.' }
} finally {
    Remove-Item -LiteralPath $pr01EnvFile -Force
}
```

Expected success: `PASS: all 6 actors completed both hash-approved suites (12 rollback-only attempts).`
No success/partial/skipped output is sufficient. 123+13 checkpoints per actor,
816 total. Stop on generic FAIL/BLOCKED, preserve only sanitized diagnostics, do not
print config, credentials, raw psql errors or assertion result data. If stopping before
execution, delete the private env file yourself with `Remove-Item -LiteralPath
$pr01EnvFile -Force`. File removal is not a guarantee of secure disk erasure.

The runner enforces TLS verify-full and this CA, with no ambient PGOPTIONS,
PGSERVICE or PGHOSTADDR. Session Pooler supports the transaction-local role/claims
used here; the subsequent approved staging run exercised that tested configuration.
This remains SQL actor testing,
not real Auth login, API/E2E coverage or complete network isolation. There is no
fallback to production, transaction mode, direct mode or weaker TLS.

## Safe failure diagnostics and retry gate

Failures emit one fixed prefix `PR01 FAILED/BLOCKED` and a JSON object containing
only stage/category, phase, actor/suite from fixed lists, attempt (0..12) and validated
receipt count (0..12). No exception message, raw stdout/stderr, SQL rows, URI, executable
path, credentials or environment objects are logged. Unexpected exceptions default
to CONFIG_VALIDATION/REJECTED. These diagnostics do not turn any failure into PASS.

| Stage | Meaning / next safe action |
| --- | --- |
| CONFIG_VALIDATION | Configuration, trusted installation, version or Windows prerequisites rejected; inspect locally |
| EXECUTABLE_NOT_FOUND | Trusted executable could not be inspected; verify installation locally |
| PROCESS_SPAWN | Spawn/other process failure, or OUTPUT_LIMIT if identified; stop without retry |
| PROCESS_TIMEOUT | Local version check (5s) or integration process (30s) timed out; stop, do not retry |
| CONNECTION_OR_SQL_FAILURE | Exception with numeric process status; see fixed category mapping below, never assume an RLS bug |
| RECEIPT_VALIDATION | Process returned, but strict completion evidence failed; do not filter output or relax evidence |
| RUN_COMPLETION | Full 6x2 receipt set rejected; no passing security claim |

TASK09A.14H maps numeric psql exit statuses to fixed categories only:

| Internal status (never logged) | Diagnostic category | Interpretation |
| --- | --- | --- |
| 1 | PSQL_CLIENT_FAILURE | Client fatal error; underlying cause remains unknown |
| 2 | PSQL_CONNECTION_FAILURE | Connection/startup/lost connection; may occur after SQL ran, not proof of TLS or password failure |
| 3 | PSQL_SCRIPT_FAILURE | Script error with ON_ERROR_STOP; may be setup SQL or an assertion, not a specific failed check |
| Any other numeric value | PSQL_EXIT_OTHER | Unknown process exit; never treated as success |

An independently identified timeout, output limit (ENOBUFS or
ERR_CHILD_PROCESS_STDIO_MAXBUFFER), or spawn error takes precedence over this mapping.
Output limits use PROCESS_SPAWN/OUTPUT_LIMIT; process time/buffer limits are unchanged.
Unknown errors remain fail-closed. The exception and numeric status are discarded;
only the fixed category is retained. No raw stdout/stderr, SQLSTATE, exception message,
SQL, environment or credentials are printed. No SQL artifacts or connection controls
change. Status3 does not identify which assertion failed; status2 does not prove
that the server never executed SQL. Old PROCESS_EXIT records cannot be reclassified
retrospectively because their numeric statuses were not retained.

Historical TASK09A.14H patch-transfer note (superseded by the committed runner;
do not reapply): that update was not an integration retry approval. The then-required
step was to apply/review the minimal
`pr01-exit-status-diagnostics.patch` and verify its separate manifest/preimage hashes;
then run typecheck, unit tests and git diff --check offline. At that preparation
stage, Windows commit 7e1607b was not available in cloud: matching reviewed source bytes, not assuming
matching commit IDs, established the patch preimage. Do not reapply the older 12B
or 12D patches. There is no automatic retry or new connection in patch application.
Before any future execution, separately approve the exact staging attempt and
reconfirm target, CA, artifact hashes, isolation and backup. Never enable raw logging.

`phase=OFFLINE_PREFLIGHT` means no integration subprocess was started. Its process
failure may be the local `--version` check. `phase=INTEGRATION` means an attempt was
prepared; spawn failure does not prove a connection. Connection/SQL failure and
receipt failure mean a connection may have occurred. `validated` counts accepted
receipts only, not all server work. The runner never retries or advances after a
failure. Every attempt retains BEGIN/SET LOCAL ROLE/ROLLBACK. On failure it relies on
transaction abort/disconnect; timeout cleanup on the remote pooler cannot be proven
from this local log. Do not assume a connection loss means no SQL ran. Keep staging
isolated until any separately approved inspection is complete.

Share only this fixed diagnostic record after reviewing it. Never enable raw exception
logging or send console history, config contents, password or raw database errors.
Before any future attempt: review the updated code, rerun offline checks, recreate the
deleted private config using hidden prompts and restricted ACLs, verify staging state,
isolation/backup and all three hashes, then obtain separate explicit retry approval.
Approval of this code change is NOT approval of another database connection.

## Historical transfer of uncommitted changes (TASK09A.12B)

The patch workflow below targeted the old fb71f76 checkout before these runner
changes were committed. It is not the update procedure for current PR01. Do not
apply it to 5b860f7 or later commits; preserve unrelated work and stop on mismatch.

A Git bundle contains committed objects only. The bundle referenced by this
historical procedure ended at fb71f76. The then-uncommitted update was transferred
using `pr01-windows-diagnostics.patch` and its SHA-256 from the review response.
That patch included exactly seven
runner/test/template/guide files, not credentials, SQL artifacts or AGENTS.md.
Download it using Save as in a supported Codex client. Use the existing NEW
screenshot-perfect clone, never cuubuoitoi / nhaiiz/ten-app.

```powershell
# Run inside the screenshot-perfect clone at the original reviewed commit.
$ErrorActionPreference = 'Stop'
$patch = Join-Path $env:USERPROFILE 'Downloads\pr01-windows-diagnostics.patch'
$expectedPatchHash = Read-Host 'Paste the reviewed PATCH SHA-256 from the Codex report'
if ((Get-FileHash -LiteralPath $patch -Algorithm SHA256).Hash.ToLowerInvariant() -cne $expectedPatchHash) {
    throw 'Patch hash mismatch. Stop.'
}
$branch = git branch --show-current
if ($LASTEXITCODE -ne 0 -or $branch -cne 'chore/pr01-staging-test-setup') { throw 'Wrong branch.' }
$head = git rev-parse HEAD
if ($LASTEXITCODE -ne 0 -or $head -cne 'fb71f761d150679ae9fb0c9d0aaa589a246b1303') { throw 'Wrong base.' }
$dirty = git status --porcelain
if ($LASTEXITCODE -ne 0 -or $dirty) { throw 'Worktree is not clean. Preserve work and stop.' }
git -c core.autocrlf=false apply --check "$patch"
if ($LASTEXITCODE -ne 0) { throw 'Patch check failed. Do not force.' }
git -c core.autocrlf=false apply "$patch"
if ($LASTEXITCODE -ne 0) { throw 'Patch application failed. Stop.' }
git diff --check
if ($LASTEXITCODE -ne 0) { throw 'Whitespace check failed.' }
npm run typecheck
if ($LASTEXITCODE -ne 0) { throw 'Typecheck failed.' }
npm test
if ($LASTEXITCODE -ne 0) { throw 'Unit tests failed.' }
git status --short
```

Recheck the three SQL hashes with the earlier hash block, then run only the executable
preflight. No commit, push, SQL or integration command is included in this transfer.
If apply fails, stop; do not reset/clean or overwrite existing work. To back out before
other edits, the same patch can be checked/applied with `git apply --reverse` after
review; this is not a database rollback. Do not restore the old runner and retry.
