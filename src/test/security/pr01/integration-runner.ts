/** Explicit opt-in SQL integration runner. Never imported by app or npm test. */
import { readFileSync, existsSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { validateStagingFiles } from '../staging-preflight.ts';

export const actors = ['anon', 'customer-a', 'customer-b', 'store-owner-attempt', 'store-staff-attempt', 'self-promoted-admin-attempt'] as const;
export type Actor = typeof actors[number];
export type Suite = 'acl' | 'rls';
export const suites = {
  acl: { id: 'pr01-acl-v2', count: 123, sha256: '8ea83eeac5b923fbc593b3291c254ab45448d2299ba6ab24cab227e5ce335c84' },
  rls: { id: 'pr01-rls-v2', count: 13, sha256: 'c523ae80abe6007f3a3b5eb52cca02c31d2cf5c6662a1fab837b97cf21b652e8' },
} as const;
export interface IntegrationConfig {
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
      || !values['STAGING_DB_PASSWORD'] || !values['STAGING_DB_SSLROOTCERT']) return reject();
  for (const suite of ['acl', 'rls'] as const) {
    if (typeof artifacts[suite] !== 'string' || sha256(artifacts[suite]) !== suites[suite].sha256
        || values[`STAGING_PR01_${suite.toUpperCase()}_SHA256`] !== suites[suite].sha256) return reject();
  }
  return Object.freeze({ host: host ?? reject(), port, database, username, password: values['STAGING_DB_PASSWORD'], rootCertificate: values['STAGING_DB_SSLROOTCERT'] });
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
function main(): void {
  try {
    const [envFile, ...extra] = process.argv.slice(2);
    if (!envFile || extra.length) return reject();
    const migration = readFileSync(new URL('../../../../supabase/migrations/20261116000100_pr01_legacy_access_containment.sql', import.meta.url), 'utf8');
    const policy = JSON.parse(readFileSync(new URL('../../../../supabase/staging/readiness/approved-target.json', import.meta.url), 'utf8'));
    const artifacts = {
      acl: readFileSync(new URL('../../../../supabase/staging/pr01/actor-assertions.sql', import.meta.url), 'utf8'),
      rls: readFileSync(new URL('../../../../supabase/staging/pr01/rls-assertions.sql', import.meta.url), 'utf8'),
    };
    const config = validateIntegrationConfig(readFileSync(envFile, 'utf8'), policy, migration, artifacts);
    if (!existsSync(config.rootCertificate)) return reject();
    const receipts: Receipt[] = [];
    for (const actor of actors) {
      for (const suite of ['acl', 'rls'] as const) {
        const runId = randomUUID();
        const batch = suite === 'acl' ? actorBatch(actor, artifacts[suite], runId) : rlsBatch(actor, artifacts[suite], runId);
        const result = execFileSync('psql', [
          '-X', '--no-password', '--set=ON_ERROR_STOP=1', '--quiet', '--tuples-only', '--no-align',
          '--host', config.host, '--port', config.port, '--dbname', config.database, '--username', config.username,
        ], {
          input: batch, encoding: 'utf8', timeout: 30000, stdio: ['pipe', 'pipe', 'pipe'],
          env: {
            PATH: process.env['PATH'] ?? '/usr/bin:/bin', PGPASSWORD: config.password,
            PGSSLMODE: 'verify-full', PGSSLROOTCERT: config.rootCertificate, PGCONNECT_TIMEOUT: '10',
          },
        });
        // Nonzero psql exit/SQL error throws before any completion is accepted.
        receipts.push(validateCompletion(result, actor, suite, runId));
      }
    }
    validateRunCompletion(receipts);
    console.log('PASS: all 6 actors completed both hash-approved suites (12 rollback-only attempts).');
  } catch {
    console.error('PR01 INTEGRATION FAILED OR BLOCKED. No passing security claim; inspect sanitized staging diagnostics through the approved operator flow.');
    process.exitCode = 1;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
