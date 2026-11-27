import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { actors, actorBatch, rlsBatch, validateIntegrationConfig, suites, validateCompletion, validateRunCompletion, type Receipt } from './integration-runner';
const ref = 's'.repeat(20);
const prod = 'p'.repeat(20);
const migration = '-- synthetic local fixture';
const artifacts = {
  acl: readFileSync('supabase/staging/pr01/actor-assertions.sql', 'utf8'),
  rls: readFileSync('supabase/staging/pr01/rls-assertions.sql', 'utf8'),
};
const hash = createHash('sha256').update(migration).digest('hex');
const policy = { productionProjectRefs: [prod], approvedTargets: [{ environment: 'staging', origin: `https://${ref}.supabase.co`, projectRef: ref }] };
const env = `VITE_APP_ENV=staging\nVITE_SUPABASE_URL=https://${ref}.supabase.co\nVITE_SUPABASE_PROJECT_REF=${ref}\nVITE_SUPABASE_ANON_KEY=sb_publishable_${'x'.repeat(24)}\nSTAGING_PR01_TESTS_APPROVED=yes\nSTAGING_PR01_MIGRATION_SHA256=${hash}\nSTAGING_PR01_ACL_SHA256=${suites.acl.sha256}\nSTAGING_PR01_RLS_SHA256=${suites.rls.sha256}\nSTAGING_DB_HOST=db.${ref}.supabase.co\nSTAGING_PSQL_PATH=/usr/lib/postgresql/17/bin/psql\nSTAGING_DB_PASSWORD=synthetic-only-not-real\nSTAGING_DB_SSLROOTCERT=/synthetic/ca.pem\n`;
afterEach(() => vi.unstubAllGlobals());
describe('PR01 integration safety (offline)', () => {
  it('accepts only explicitly approved staging DB bound to artifact hash', () => {
    const network = vi.fn(); vi.stubGlobal('fetch', network);
    expect(validateIntegrationConfig(env, policy, migration, artifacts).host).toBe(`db.${ref}.supabase.co`);
    expect(network).not.toHaveBeenCalled();
  });
  it.each([
    ['no approval', 'STAGING_PR01_TESTS_APPROVED=yes', 'STAGING_PR01_TESTS_APPROVED=no'],
    ['different DB', `db.${ref}.supabase.co`, `db.${prod}.supabase.co`],
    ['artifact mismatch', hash, '0'.repeat(64)],
    ['no TLS root', 'STAGING_DB_SSLROOTCERT=/synthetic/ca.pem', 'STAGING_DB_SSLROOTCERT='],
    ['no password', 'STAGING_DB_PASSWORD=synthetic-only-not-real', 'STAGING_DB_PASSWORD='],
    ['no executable path', 'STAGING_PSQL_PATH=/usr/lib/postgresql/17/bin/psql', 'STAGING_PSQL_PATH='],
    ['production label', 'VITE_APP_ENV=staging', 'VITE_APP_ENV=production'],
  ])('rejects %s before spawning a DB process', (_name, from, to) => {
    expect(() => validateIntegrationConfig(env.replace(from,to), policy, migration, artifacts)).toThrow();
  });
  it('does not use ambient configuration or allow missing approval policy', () => {
    expect(() => validateIntegrationConfig('', policy, migration, artifacts)).toThrow();
    expect(() => validateIntegrationConfig(env, { ...policy, approvedTargets: [] }, migration, artifacts)).toThrow();
  });
  it('sets up temporary SELECT before non-bypass RLS assertions, with rollback', () => {
    const batch = rlsBatch('customer-a', 'SELECT 1;');
    expect(batch.indexOf('GRANT SELECT')).toBeLessThan(batch.indexOf('SET LOCAL ROLE authenticated'));
    expect(batch.endsWith('ROLLBACK;\n')).toBe(true);
  });
  it('never reflects password into errors', () => {
    try { validateIntegrationConfig(env.replace(hash,'bad'), policy, migration, artifacts); }
    catch (error) { expect(String(error)).not.toContain('synthetic-only-not-real'); return; }
    throw new Error('Expected rejection');
  });
  it.each(actors)('runs %s with a non-bypass effective SQL role and rollback', actor => {
    const batch=actorBatch(actor,'SELECT 1;');
    expect(batch).toContain(`SET LOCAL ROLE ${actor==='anon'?'anon':'authenticated'};`);
    expect(batch).toContain('SET LOCAL request.jwt.claims');
    expect(batch.endsWith('ROLLBACK;\n')).toBe(true);
    expect(batch).not.toContain('SET LOCAL ROLE postgres');
    expect(batch).not.toContain('SET LOCAL ROLE service_role');
  });
});

describe('hash approval and suite completeness', () => {
  const runId = '11111111-1111-4111-8111-111111111111';
  const evidence = {
    suite: suites.acl.id, actor: 'customer-a', role: 'authenticated',
    sub: '90000000-0000-4000-8000-000000000001', run_id: runId,
    assertions: suites.acl.count, status: 'passed',
  };
  it.each(['acl','rls'] as const)('rejects missing/modified/marker-only %s artifact even with updated env hash', suite => {
    for (const text of ['', "SELECT 'PR01_ACTOR_PASS';", artifacts[suite]+'\n-- modified']) {
      const approvedEnv=env.replace(suites[suite].sha256,createHash('sha256').update(text).digest('hex'));
      expect(() => validateIntegrationConfig(approvedEnv, policy, migration, { ...artifacts, [suite]: text })).toThrow();
    }
  });
  it.each(['acl','rls'] as const)('requires separate approval of %s suite hash', suite => {
    expect(() => validateIntegrationConfig(env.replace(suites[suite].sha256,''),policy,migration,artifacts)).toThrow();
  });
  it('accepts complete evidence bound to exact actor, suite and fresh run', () => {
    expect(validateCompletion(JSON.stringify(evidence),'customer-a','acl',runId)).toEqual({actor:'customer-a',suite:'acl',runId});
  });
  it.each(actors)('validates both suite identities for actual actor context %s', actor => {
    const index=actors.indexOf(actor);
    for (const suite of ['acl','rls'] as const) {
      const result={suite:suites[suite].id,actor,role:actor==='anon'?'anon':'authenticated',
        sub:actor==='anon'?null:`90000000-0000-4000-8000-${String(index).padStart(12,'0')}`,
        run_id:runId,assertions:suites[suite].count,status:'passed'};
      expect(validateCompletion(JSON.stringify(result),actor,suite,runId)).toEqual({actor,suite,runId});
      const other=actor==='customer-a'?'customer-b':'customer-a';
      expect(() => validateCompletion(JSON.stringify(result),other,suite,runId)).toThrow();
    }
  });
  it.each(['', 'PR01_ACTOR_PASS', '{}', 'null', '[]', JSON.stringify(evidence)+'\n'+JSON.stringify(evidence)])('rejects missing, marker-only or multiple completion output %#', text => {
    expect(() => validateCompletion(text,'customer-a','acl',runId)).toThrow();
  });
  it.each([
    { assertions: 0 }, { assertions: suites.acl.count-1 }, { assertions: '123' },
    { suite: suites.rls.id }, { actor: 'customer-b' }, { role: 'postgres' },
    { sub: null }, { run_id: 'stale' }, { status: 'skipped' }, { skipped: 1 },
  ])('rejects partial execution or mismatched completion %#', patch => {
    expect(() => validateCompletion(JSON.stringify({...evidence,...patch}),'customer-a','acl',runId)).toThrow();
  });
  it('clears ambient completion and binds actor/run before assertions, keeping rollback', () => {
    const batch=actorBatch('customer-a','SELECT 1;',runId);
    expect(batch).toContain("SET LOCAL cbt.pr01.completion = '';");
    expect(batch.indexOf('cbt.pr01.run_id')).toBeLessThan(batch.indexOf('SELECT 1;'));
    expect(batch.endsWith('ROLLBACK;\n')).toBe(true);
    expect(() => actorBatch('anon','SELECT 1;',"'; COMMIT; --")).toThrow();
  });
  const receipts: Receipt[] = actors.flatMap((actor,i)=>(['acl','rls'] as const).map((suite,j)=>({actor,suite,runId:`attempt-${i}-${j}`})));
  it('requires all six actors and two suites without duplicate/replayed attempts', () => {
    expect(() => validateRunCompletion(receipts)).not.toThrow();
    expect(() => validateRunCompletion(receipts.slice(1))).toThrow();
    const first=receipts[0];
    if (!first) throw new Error('Missing fixture receipt');
    expect(() => validateRunCompletion([...receipts,first])).toThrow();
    expect(() => validateRunCompletion(receipts.map((r,i)=>i===1?{...r,runId:first.runId}:r))).toThrow();
    expect(() => validateRunCompletion(receipts.map((r,i)=>i===1?first:r))).toThrow();
  });
});

describe('explicit staging Session Pooler (offline)', () => {
  const host = 'aws-0-ap-southeast-2.pooler.supabase.com';
  const entry = { projectRef: ref, host, port: 5432, database: 'postgres', username: `postgres.${ref}` };
  const poolerPolicy = { ...policy, approvedSessionPoolers: [entry] };
  const poolerEnv = env.replace(`STAGING_DB_HOST=db.${ref}.supabase.co`, `STAGING_DB_HOST=${host}`)
    + `STAGING_DB_CONNECTION_MODE=session-pooler\nSTAGING_DB_PORT=5432\nSTAGING_DB_NAME=postgres\nSTAGING_DB_USER=postgres.${ref}\n`;
  it('accepts only the complete reviewed session routing tuple without network calls', () => {
    const network = vi.fn(); vi.stubGlobal('fetch', network);
    expect(validateIntegrationConfig(poolerEnv, poolerPolicy, migration, artifacts)).toMatchObject({
      host, port: '5432', database: 'postgres', username: `postgres.${ref}`,
      rootCertificate: '/synthetic/ca.pem',
    });
    expect(network).not.toHaveBeenCalled();
  });
  it.each([
    ['transaction port', 'STAGING_DB_PORT=5432', 'STAGING_DB_PORT=6543'],
    ['transaction mode', 'STAGING_DB_CONNECTION_MODE=session-pooler', 'STAGING_DB_CONNECTION_MODE=transaction-pooler'],
    ['missing mode', 'STAGING_DB_CONNECTION_MODE=session-pooler\n', ''],
    ['missing port', 'STAGING_DB_PORT=5432\n', ''],
    ['missing database', 'STAGING_DB_NAME=postgres\n', ''],
    ['missing username', `STAGING_DB_USER=postgres.${ref}\n`, ''],
    ['generic username', `STAGING_DB_USER=postgres.${ref}`, 'STAGING_DB_USER=postgres'],
    ['production username', `STAGING_DB_USER=postgres.${ref}`, `STAGING_DB_USER=postgres.${prod}`],
    ['other database', 'STAGING_DB_NAME=postgres', 'STAGING_DB_NAME=template1'],
    ['other region', host, 'aws-0-eu-west-1.pooler.supabase.com'],
    ['lookalike suffix', host, host+'.evil.invalid'],
    ['URL instead of host', host, 'https://'+host],
    ['IP address', host, '127.0.0.1'],
    ['host address override', host, host+' hostaddr=127.0.0.1'],
    ['missing approval', 'STAGING_PR01_TESTS_APPROVED=yes', 'STAGING_PR01_TESTS_APPROVED=no'],
    ['missing CA', 'STAGING_DB_SSLROOTCERT=/synthetic/ca.pem', 'STAGING_DB_SSLROOTCERT='],
    ['production environment', 'VITE_APP_ENV=staging', 'VITE_APP_ENV=production'],
  ])('rejects %s', (_label, from, to) => {
    expect(() => validateIntegrationConfig(poolerEnv.replace(from,to),poolerPolicy,migration,artifacts)).toThrow();
  });
  it('requires an independently trusted pooler registration', () => {
    expect(() => validateIntegrationConfig(poolerEnv,policy,migration,artifacts)).toThrow();
    expect(() => validateIntegrationConfig(poolerEnv,{...poolerPolicy,productionProjectRefs:[ref]},migration,artifacts)).toThrow();
  });
  it.each([
    { host: 'aws-0-ap-southeast-2.pooler.supabase.com.evil.invalid' },
    { host: 'https://aws-0-ap-southeast-2.pooler.supabase.com' },
    { port: 6543 }, { port: '5432' }, { database: 'template1' },
    { username: 'postgres' }, { username: `postgres.${prod}` }, { projectRef: prod },
  ])('rejects contradictory trusted pooler entry %# even for direct connections', patch => {
    const invalid = {...poolerPolicy,approvedSessionPoolers:[{...entry,...patch}]};
    expect(() => validateIntegrationConfig(poolerEnv,invalid,migration,artifacts)).toThrow();
    expect(() => validateIntegrationConfig(env,invalid,migration,artifacts)).toThrow();
  });
  it('rejects duplicate registrations and malformed registry', () => {
    for (const registry of [[entry,entry],null,{},'untrusted']) {
      expect(() => validateIntegrationConfig(poolerEnv,{...poolerPolicy,approvedSessionPoolers:registry},migration,artifacts)).toThrow();
    }
  });
  it('preserves direct defaults but rejects explicit direct routing contradictions', () => {
    expect(validateIntegrationConfig(env,policy,migration,artifacts)).toMatchObject({port:'5432',database:'postgres',username:'postgres'});
    for (const value of ['STAGING_DB_PORT=6543','STAGING_DB_NAME=other',`STAGING_DB_USER=postgres.${ref}`,'STAGING_DB_CONNECTION_MODE=']) {
      expect(() => validateIntegrationConfig(env+value+'\n',policy,migration,artifacts)).toThrow();
    }
  });
  it('keeps all actor setup transaction-local in both suites for pooled sessions', () => {
    for (const actor of actors) {
      for (const batch of [actorBatch(actor,'SELECT 1;'),rlsBatch(actor,'SELECT 1;')]) {
        expect(batch.startsWith('BEGIN;\n')).toBe(true);
        expect(batch).toContain(`SET LOCAL ROLE ${actor==='anon'?'anon':'authenticated'};`);
        expect(batch).toContain('SET LOCAL request.jwt.claims');
        expect(batch).toContain('SET LOCAL cbt.pr01.completion');
        expect(batch.endsWith('ROLLBACK;\n')).toBe(true);
        expect(batch).not.toMatch(/\nSET ROLE /);
      }
    }
  });
});
