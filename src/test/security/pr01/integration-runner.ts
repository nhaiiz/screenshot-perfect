/** Explicit opt-in SQL integration runner. Never imported by app or npm test. */
import { readFileSync, existsSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { createHash, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { validateStagingFiles } from '../staging-preflight.ts';
import { preparePsql, callPsql, localRuntime, RunnerFailure, diagnostic, type Runtime, type Progress, type PreparedPsql } from './psql-runtime.ts';

export const actors = ['anon', 'customer-a', 'customer-b', 'store-owner-attempt', 'store-staff-attempt', 'self-promoted-admin-attempt'] as const;
export type Actor = typeof actors[number];
export type Suite = 'acl' | 'rls';
export const suites = {
  acl: { id: 'pr01-acl-v2', count: 123, sha256: '8ea83eeac5b923fbc593b3291c254ab45448d2299ba6ab24cab227e5ce335c84' },
  rls: { id: 'pr01-rls-v2', count: 13, sha256: 'c523ae80abe6007f3a3b5eb52cca02c31d2cf5c6662a1fab837b97cf21b652e8' },
} as const;
export interface IntegrationConfig {
  readonly psqlPath: string;
  readonly host: string;
  readonly port: '5432';
  readonly database: 'postgres';
  readonly username: string;
  readonly password: string;
  readonly rootCertificate: string;
}
export interface Receipt { readonly actor: Actor; readonly suite: Suite; readonly runId: string }
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
function reject(): never { throw new Error('PR01 integration configuration or completion rejected; review staging approval, artifact integrity and suite evidence.'); }
function actorIdentity(actor: Actor) {
  const index = actors.indexOf(actor);
  if (index < 0) return reject();
  return { role: actor === 'anon' ? 'anon' : 'authenticated', sub: actor === 'anon' ? null : `90000000-0000-4000-8000-${String(index).padStart(12, '0')}` };
}
// Pooler routing is trusted operator metadata, never an env-provided allowlist.
function sessionPoolers(policy: unknown): readonly { projectRef: string; host: string }[] {
  if (!policy || typeof policy !== 'object' || Array.isArray(policy)) return reject();
  const record = policy as Record<string, unknown>;
  const entries = record['approvedSessionPoolers'] === undefined ? [] : record['approvedSessionPoolers'];
  if (!Array.isArray(entries)) return reject();
  const seen = new Set<string>();
  return entries.map((entry: unknown) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return reject();
    const item = entry as Record<string, unknown>;
    const ref = item['projectRef'];
    const host = item['host'];
    const targets = record['approvedTargets'];
    const production = record['productionProjectRefs'];
    if (typeof ref !== 'string' || !/^[a-z0-9]{20}$/.test(ref)
        || typeof host !== 'string' || !/^aws-[0-9]+-[a-z]{2}-(?:[a-z]+-)+[0-9]+\.pooler\.supabase\.com$/.test(host)
        || item['port'] !== 5432 || item['database'] !== 'postgres'
        || item['username'] !== `postgres.${ref}` || seen.has(ref)
        || !Array.isArray(production) || production.includes(ref)
        || !Array.isArray(targets) || !targets.some((target: unknown) => {
          if (!target || typeof target !== 'object') return false;
          const approved = target as Record<string, unknown>;
          return approved['environment'] === 'staging' && approved['projectRef'] === ref;
        })) return reject();
    seen.add(ref);
    return { projectRef: ref, host };
  });
}
export function validateIntegrationConfig(envText: string, policy: unknown, migrationText: string, artifacts: Readonly<Record<Suite, string>>): IntegrationConfig {
  const target = validateStagingFiles(envText, policy);
  const values = parseEnv(envText);
  const approvedPoolers = sessionPoolers(policy);
  const mode = values['STAGING_DB_CONNECTION_MODE'] ?? 'direct';
  const port = values['STAGING_DB_PORT'] ?? (mode === 'direct' ? '5432' : '');
  const database = values['STAGING_DB_NAME'] ?? (mode === 'direct' ? 'postgres' : '');
  const username = values['STAGING_DB_USER'] ?? (mode === 'direct' ? 'postgres' : '');
  const host = values['STAGING_DB_HOST'];
  if (port !== '5432' || database !== 'postgres') return reject();
  if (mode === 'direct') {
    if (host !== `db.${target.projectRef}.supabase.co` || username !== 'postgres') return reject();
  } else if (mode === 'session-pooler') {
    if (username !== `postgres.${target.projectRef}`
        || !approvedPoolers.some(entry => entry.projectRef === target.projectRef && entry.host === host)) return reject();
  } else return reject();
  if (values['STAGING_PR01_TESTS_APPROVED'] !== 'yes'
      || values['STAGING_PR01_MIGRATION_SHA256'] !== sha256(migrationText)
      || !values['STAGING_DB_PASSWORD'] || !values['STAGING_DB_SSLROOTCERT'] || !values['STAGING_PSQL_PATH']) return reject();
  for (const suite of ['acl', 'rls'] as const) {
    if (typeof artifacts[suite] !== 'string' || sha256(artifacts[suite]) !== suites[suite].sha256
        || values[`STAGING_PR01_${suite.toUpperCase()}_SHA256`] !== suites[suite].sha256) return reject();
  }
  return Object.freeze({ psqlPath: values['STAGING_PSQL_PATH'], host: host ?? reject(), port, database, username, password: values['STAGING_DB_PASSWORD'], rootCertificate: values['STAGING_DB_SSLROOTCERT'] });
}
export function actorBatch(actor: Actor, assertions: string, runId: string = randomUUID()): string {
  const identity = actorIdentity(actor);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(runId)) return reject();
  // Synthetic JWT context, not real Auth credentials or an implemented role model.
  const claims = JSON.stringify({ role: identity.role, ...(identity.sub ? { sub: identity.sub } : {}), app_metadata: { role: actor }, user_metadata: { role: actor } });
  return `BEGIN;\nSET LOCAL cbt.pr01.completion = '';\nSET LOCAL cbt.pr01.actor = '${actor}';\nSET LOCAL cbt.pr01.run_id = '${runId}';\nSET LOCAL ROLE ${identity.role};\nSET LOCAL request.jwt.claims = '${claims}';\n${assertions}\nROLLBACK;\n`;
}
export function rlsBatch(actor: Actor, assertions: string, runId: string = randomUUID()): string {
  return actorBatch(actor, assertions, runId).replace('BEGIN;\n', 'BEGIN;\nGRANT SELECT ON TABLE public.stores, public.rescue_bags, public.orders, public.bag_requests TO anon, authenticated;\n');
}
export function validateCompletion(output: string, actor: Actor, suite: Suite, runId: string): Receipt {
  const expected = actorIdentity(actor);
  let value: unknown;
  try { value = JSON.parse(output.trim()); } catch { return reject(); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return reject();
  const result = value as Record<string, unknown>;
  if (Object.keys(result).sort().join(',') !== 'actor,assertions,role,run_id,status,sub,suite'
      || result['suite'] !== suites[suite].id || result['actor'] !== actor
      || result['role'] !== expected.role || result['sub'] !== expected.sub
      || result['run_id'] !== runId || result['assertions'] !== suites[suite].count
      || result['status'] !== 'passed') return reject();
  return { actor, suite, runId };
}
export function validateRunCompletion(receipts: readonly Receipt[]): void {
  const expected = actors.flatMap(actor => (['acl', 'rls'] as const).map(suite => `${actor}:${suite}`));
  const keys = receipts.map(r => `${r.actor}:${r.suite}`);
  if (keys.length !== expected.length || new Set(keys).size !== expected.length
      || !expected.every(key => keys.includes(key))
      || new Set(receipts.map(r => r.runId)).size !== expected.length) return reject();
}
/** Uses only an already validated config/preflight; exported for mock-only process tests. */
export function executeAttempts(config: IntegrationConfig, artifacts: Readonly<Record<Suite, string>>,
    prepared: PreparedPsql, progress: Progress, runtime: Runtime = localRuntime): void {
  const receipts: Receipt[] = [];
  progress.phase = 'INTEGRATION';
  for (const actor of actors) {
    for (const suite of ['acl', 'rls'] as const) {
      progress.actor = actor; progress.suite = suite; progress.attempt++;
      const runId = randomUUID();
      const batch = suite === 'acl' ? actorBatch(actor, artifacts[suite], runId) : rlsBatch(actor, artifacts[suite], runId);
      const result = callPsql(prepared, [
        '-X', '--no-password', '--set=ON_ERROR_STOP=1', '--quiet', '--tuples-only', '--no-align',
        '--host', config.host, '--port', config.port, '--dbname', config.database, '--username', config.username,
      ], runtime, batch, {
        PGPASSWORD: config.password, PGSSLMODE: 'verify-full',
        PGSSLROOTCERT: config.rootCertificate, PGCONNECT_TIMEOUT: '10',
      });
      try { receipts.push(validateCompletion(result, actor, suite, runId)); }
      catch { throw new RunnerFailure('RECEIPT_VALIDATION', 'INVALID_RECEIPT'); }
      progress.validated = receipts.length;
    }
  }
  try { validateRunCompletion(receipts); }
  catch { throw new RunnerFailure('RUN_COMPLETION', 'INCOMPLETE_RUN'); }
}
export function main(args: readonly string[] = process.argv.slice(2)): void {
  const progress: Progress = { phase: 'OFFLINE_PREFLIGHT', actor: null, suite: null, attempt: 0, validated: 0 };
  try {
    // Executable-only mode reads no credentials/policy/SQL and cannot call attempts.
    if (args[0] === '--preflight-executable') {
      if (args.length !== 2 || !args[1]) return reject();
      preparePsql(args[1]);
      console.log('PASS: trusted PostgreSQL 17 executable validated OFFLINE; no connection made.');
      return;
    }
    const [envFile, ...extra] = args;
    if (!envFile || extra.length) return reject();
    const migration = readFileSync(new URL('../../../../supabase/migrations/20261116000100_pr01_legacy_access_containment.sql', import.meta.url), 'utf8');
    const policy = JSON.parse(readFileSync(new URL('../../../../supabase/staging/readiness/approved-target.json', import.meta.url), 'utf8'));
    const artifacts = {
      acl: readFileSync(new URL('../../../../supabase/staging/pr01/actor-assertions.sql', import.meta.url), 'utf8'),
      rls: readFileSync(new URL('../../../../supabase/staging/pr01/rls-assertions.sql', import.meta.url), 'utf8'),
    };
    const config = validateIntegrationConfig(readFileSync(envFile, 'utf8'), policy, migration, artifacts);
    if (!existsSync(config.rootCertificate)) return reject();
    const prepared = preparePsql(config.psqlPath);
    executeAttempts(config, artifacts, prepared, progress);
    console.log('PASS: all 6 actors completed both hash-approved suites (12 rollback-only attempts).');
  } catch (error) {
    console.error(diagnostic(error, progress));
    process.exitCode = 1;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
