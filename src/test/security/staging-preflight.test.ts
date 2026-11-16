import { afterEach, describe, expect, it, vi } from 'vitest';
import { validateStagingFiles } from './staging-preflight';

const ref = 's'.repeat(20);
const productionRef = 'p'.repeat(20);
const origin = `https://${ref}.supabase.co`;
const env = `VITE_APP_ENV=staging\nVITE_SUPABASE_URL=${origin}\nVITE_SUPABASE_PROJECT_REF=${ref}\nVITE_SUPABASE_ANON_KEY=sb_publishable_${'x'.repeat(24)}\n`;
const policy = { productionProjectRefs: [productionRef], approvedTargets: [{ environment: 'staging', origin, projectRef: ref }] };
afterEach(() => vi.unstubAllGlobals());

describe('offline staging file preflight', () => {
  it('accepts synthetic explicit configuration without network work', () => {
    const network = vi.fn();
    vi.stubGlobal('fetch', network);
    vi.stubGlobal('WebSocket', network);
    expect(validateStagingFiles(env, policy).projectRef).toBe(ref);
    expect(network).not.toHaveBeenCalled();
  });
  it.each(['development', 'production'])('rejects %s deployment', deployment => {
    expect(() => validateStagingFiles(env.replace('VITE_APP_ENV=staging', `VITE_APP_ENV=${deployment}`), policy)).toThrow('staging only');
  });
  it('rejects production even when labeled staging', () => {
    expect(() => validateStagingFiles(env.replaceAll(ref, productionRef), policy)).toThrow();
  });
  it('does not fall back to process variables', () => {
    vi.stubEnv('VITE_APP_ENV', 'staging');
    expect(() => validateStagingFiles('', policy)).toThrow('explicit env file');
    vi.unstubAllEnvs();
  });
  it.each([null, [], {}, { productionProjectRefs: [123], approvedTargets: [] }, { productionProjectRefs: [productionRef], approvedTargets: [null] }])('rejects invalid JSON policy structure %#', value => {
    expect(() => validateStagingFiles(env, value)).toThrow();
  });
  it('rejects missing approvals and local proxies', () => {
    expect(() => validateStagingFiles(env, { ...policy, approvedTargets: [] })).toThrow();
    const localEnv = env.replace(origin, 'http://localhost:54321').replace(`VITE_SUPABASE_PROJECT_REF=${ref}`, 'VITE_SUPABASE_PROJECT_REF=local-fixture');
    expect(() => validateStagingFiles(localEnv, { ...policy, approvedTargets: [{ environment: 'staging', origin: 'http://localhost:54321', projectRef: 'local-fixture' }] })).toThrow('independent hosted');
  });
  it('rejects lookalikes and inconsistent identities', () => {
    expect(() => validateStagingFiles(env.replace(origin, `${origin}.evil.invalid`), policy)).toThrow();
    expect(() => validateStagingFiles(env, { ...policy, approvedTargets: [{ environment: 'staging', origin, projectRef: 'z'.repeat(20) }] })).toThrow();
  });
});
