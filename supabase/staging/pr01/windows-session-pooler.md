# PR01: Windows Session Pooler setup (TASK09A.6C)

No migration or integration execution was performed when preparing this guide.
Use Node24 and psql17 in PATH. Run commands from the repository root, in the same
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
psql --version
$pr01EnvFile = Read-Host 'Absolute path to existing private PR01 env file'
if (-not (Test-Path -LiteralPath $pr01EnvFile -PathType Leaf)) { throw 'Missing private config.' }
$pr01CA = 'C:\Users\hai.postgresql\supabase-staging-ca.crt'
if (-not (Test-Path -LiteralPath $pr01CA -PathType Leaf)) { throw 'Missing trusted CA.' }
$updates = [ordered]@{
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
  console.log('PASS: full runner configuration validated OFFLINE; no connection made.');
} catch {
  console.error('BLOCKED: offline runner configuration rejected.');
  process.exitCode = 1;
}
'@ | node --experimental-transform-types --input-type=module - "$pr01EnvFile"
if ($LASTEXITCODE -ne 0) { throw 'Full offline preflight failed; do not execute.' }
```

**Stop here for review.** Nothing above executes a database query.

## Future execution only after all gates (NOT run during this task)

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
used here; actual deployment compatibility is UNRUN. This is SQL actor testing,
not real Auth login, API/E2E coverage or complete network isolation. There is no
fallback to production, transaction mode, direct mode or weaker TLS.
