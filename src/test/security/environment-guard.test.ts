import { afterEach, describe, expect, it, vi } from 'vitest';
import { validateEnvironment, type EnvironmentInput, type TargetPolicy } from '../../lib/env';
import { preflightSecurityTarget } from './environment-guard';

// Synthetic project identities and keys only. No actual environment is read.
const stageRef = 's'.repeat(20);
const prodRef = 'p'.repeat(20);
const stageUrl = `https://${stageRef}.supabase.co`;
const prodUrl = `https://${prodRef}.supabase.co`;
const publicKey = `sb_publishable_${'x'.repeat(24)}`;
const input: EnvironmentInput = {
  VITE_APP_ENV: 'staging', VITE_SUPABASE_URL: stageUrl,
  VITE_SUPABASE_PROJECT_REF: stageRef, VITE_SUPABASE_ANON_KEY: publicKey,
};
const policy: TargetPolicy = {
  productionProjectRefs: [prodRef],
  approvedTargets: [
    { environment: 'staging', origin: stageUrl, projectRef: stageRef },
    { environment: 'production', origin: prodUrl, projectRef: prodRef },
    { environment: 'development', origin: 'http://127.0.0.1:54321', projectRef: 'local-fixture' },
  ],
};
afterEach(() => vi.unstubAllGlobals());
const jwt = (role: string, ref?: string) => {
  const encode = (data: object) => btoa(JSON.stringify(data)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ role, ...(ref ? { ref } : {}) })}.synthetic_signature`;
};

describe('pure environment validation', () => {
  it('accepts an exact staging approval and normalizes a root slash', () => {
    expect(validateEnvironment({ ...input, VITE_SUPABASE_URL: `${stageUrl}/` }, policy))
      .toEqual({ environment: 'staging', supabaseUrl: stageUrl, projectRef: stageRef, publishableKey: publicKey });
  });
  it.each(['development', 'staging'])('fails closed for missing configuration in %s', appEnv => {
    expect(() => validateEnvironment({ VITE_APP_ENV: appEnv }, policy)).toThrow();
    expect(() => validateEnvironment({ ...input, VITE_APP_ENV: appEnv, VITE_SUPABASE_ANON_KEY: '' }, policy)).toThrow();
  });
  it.each(['', 'test', 'preview', 'Production'])('rejects ambiguous environment %j', env => {
    expect(() => validateEnvironment({ ...input, VITE_APP_ENV: env }, policy)).toThrow();
  });
  it('requires explicit environment and project identity', () => {
    expect(() => validateEnvironment({}, policy)).toThrow();
    expect(() => validateEnvironment({ ...input, VITE_SUPABASE_PROJECT_REF: '' }, policy)).toThrow();
  });
  it.each(['development', 'staging'])('denies known production in %s', env => {
    expect(() => validateEnvironment({ ...input, VITE_APP_ENV: env, VITE_SUPABASE_URL: prodUrl, VITE_SUPABASE_PROJECT_REF: prodRef }, policy))
      .toThrow('Production targets are forbidden');
  });
  it('rejects mismatched hostname/project ref and environment approval', () => {
    expect(() => validateEnvironment({ ...input, VITE_SUPABASE_PROJECT_REF: prodRef }, policy)).toThrow();
    expect(() => validateEnvironment({ ...input, VITE_APP_ENV: 'development' }, policy)).toThrow();
    expect(() => validateEnvironment({ ...input, VITE_APP_ENV: 'production' }, policy)).toThrow();
  });
  it.each([
    'not-a-url', '//example.invalid', `${stageUrl}.evil.invalid`,
    `https://evil-${stageRef}.supabase.co`, `${stageUrl}:444`,
    stageUrl.replace('https:', 'http:'), `${stageUrl}/rest/v1`,
    `${stageUrl}?token=sensitive`, `${stageUrl}#secret`,
    `https://user:password@${stageRef}.supabase.co`,
    ` ${stageUrl}`, `${stageUrl}/../`, 'https://staging.example.invalid',
  ])('rejects malformed, lookalike or unsupported URL %j', url => {
    expect(() => validateEnvironment({ ...input, VITE_SUPABASE_URL: url }, policy)).toThrow();
  });
  it('requires trusted allowlist and production registry', () => {
    expect(() => validateEnvironment(input, { ...policy, approvedTargets: [] })).toThrow('allowlist');
    expect(() => validateEnvironment(input, { ...policy, productionProjectRefs: [] })).toThrow('denylist');
  });
  it('rejects a syntactically valid but unapproved hosted project', () => {
    const ref = 'u'.repeat(20);
    expect(() => validateEnvironment({ ...input, VITE_SUPABASE_URL: `https://${ref}.supabase.co`, VITE_SUPABASE_PROJECT_REF: ref }, policy)).toThrow();
  });
  it('rejects contradictory and duplicate approvals', () => {
    expect(() => validateEnvironment(input, { ...policy, approvedTargets: [...policy.approvedTargets, { environment: 'development', origin: stageUrl, projectRef: stageRef }] })).toThrow();
    expect(() => validateEnvironment(input, { ...policy, approvedTargets: [{ environment: 'staging', origin: prodUrl, projectRef: prodRef }] })).toThrow();
  });
  it('only allows the exact approved local instance and port', () => {
    const local = { ...input, VITE_APP_ENV: 'development', VITE_SUPABASE_URL: 'http://127.0.0.1:54321', VITE_SUPABASE_PROJECT_REF: 'local-fixture' };
    expect(validateEnvironment(local, policy).projectRef).toBe('local-fixture');
    expect(() => validateEnvironment({ ...local, VITE_SUPABASE_URL: 'http://127.0.0.1:54322' }, policy)).toThrow();
    expect(() => validateEnvironment({ ...local, VITE_SUPABASE_URL: 'http://localhost:54321' }, policy)).toThrow();
    expect(() => validateEnvironment({ ...local, VITE_SUPABASE_URL: 'http://127.0.0.1' }, policy)).toThrow();
  });
  it('accepts legacy anon format and rejects privileged/mismatched keys', () => {
    expect(validateEnvironment({ ...input, VITE_SUPABASE_ANON_KEY: jwt('anon', stageRef) }, policy).publishableKey).toBe(jwt('anon', stageRef));
    for (const key of [jwt('service_role', stageRef), jwt('anon', prodRef), 'sb_secret_synthetic_only', 'placeholder', '']) {
      expect(() => validateEnvironment({ ...input, VITE_SUPABASE_ANON_KEY: key }, policy)).toThrow();
    }
  });
  it('documents production opt-in without any fallback', () => {
    expect(validateEnvironment({ ...input, VITE_APP_ENV: 'production', VITE_SUPABASE_URL: prodUrl, VITE_SUPABASE_PROJECT_REF: prodRef }, policy).environment).toBe('production');
    expect(() => validateEnvironment({ VITE_APP_ENV: 'production' }, policy)).toThrow();
  });
  it('does not mutate input or policy', () => {
    const before = JSON.stringify({ input, policy });
    validateEnvironment(input, policy);
    expect(JSON.stringify({ input, policy })).toBe(before);
  });
  it('never reflects keys or URL credentials into errors', () => {
    const sensitiveKey = 'sb_secret_never_echo_this';
    for (const overrides of [
      { VITE_SUPABASE_ANON_KEY: sensitiveKey },
      { VITE_SUPABASE_URL: `https://user:sensitive-password@${stageRef}.supabase.co` },
      { VITE_APP_ENV: sensitiveKey },
    ]) {
      let message = '';
      try { validateEnvironment({ ...input, ...overrides }, policy); } catch (e) { message = String(e); }
      expect(message).not.toBe('');
      expect(message).not.toContain(sensitiveKey);
      expect(message).not.toContain('sensitive-password');
      expect(message).not.toContain(publicKey);
    }
  });
});

describe('security target preflight', () => {
  it('accepts approved staging but never production, even explicitly approved', () => {
    expect(preflightSecurityTarget(input, policy).supabaseUrl).toBe(stageUrl);
    expect(() => preflightSecurityTarget({ ...input, VITE_APP_ENV: 'production', VITE_SUPABASE_URL: prodUrl, VITE_SUPABASE_PROJECT_REF: prodRef }, policy)).toThrow('cannot target production');
  });
  it('rejects missing, unapproved and lookalike targets before caller network work', async () => {
    const fetchSpy = vi.fn(() => { throw new Error('Unexpected network'); });
    vi.stubGlobal('fetch', fetchSpy);
    const runFutureHarness = async (config: EnvironmentInput, targetPolicy: TargetPolicy) => {
      const configResult = preflightSecurityTarget(config, targetPolicy);
      await fetch(configResult.supabaseUrl);
    };
    for (const config of [
      {},
      { ...input, VITE_SUPABASE_URL: `${stageUrl}.evil.invalid` },
      { ...input, VITE_SUPABASE_URL: prodUrl, VITE_SUPABASE_PROJECT_REF: prodRef },
    ]) await expect(runFutureHarness(config, policy)).rejects.toThrow();
    await expect(runFutureHarness(input, { ...policy, approvedTargets: [] })).rejects.toThrow();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
  it('never performs network work for successful validation either', () => {
    const network = vi.fn();
    vi.stubGlobal('fetch', network);
    vi.stubGlobal('WebSocket', network);
    preflightSecurityTarget(input, policy);
    expect(network).not.toHaveBeenCalled();
  });
});

describe('whole-policy validation before target matching', () => {
  const unrelatedRef = 'z'.repeat(20);
  const unrelatedOrigin = `https://${unrelatedRef}.supabase.co`;
  const unrelated = { environment: 'staging' as const, origin: unrelatedOrigin, projectRef: unrelatedRef };

  it.each([
    { name: 'exact duplicate unrelated origin', entries: [unrelated, unrelated] },
    { name: 'root slash alias of unrelated origin', entries: [unrelated, { ...unrelated, origin: `${unrelatedOrigin}/` }] },
    { name: 'same origin with different environment', entries: [unrelated, { ...unrelated, environment: 'development' as const }] },
    { name: 'host/project mismatch', entries: [{ ...unrelated, projectRef: 'q'.repeat(20) }] },
    { name: 'same local identity on different ports', entries: [
      { environment: 'development' as const, origin: 'http://localhost:54321', projectRef: 'other-local' },
      { environment: 'development' as const, origin: 'http://localhost:54322', projectRef: 'other-local' },
    ] },
    { name: 'same identity with different environment and origin', entries: [
      unrelated,
      { environment: 'development' as const, origin: 'http://localhost:54323', projectRef: unrelatedRef },
    ] },
    { name: 'production registered as staging', entries: [{ environment: 'staging' as const, origin: 'http://localhost:54323', projectRef: prodRef }] },
    { name: 'production registered as development', entries: [{ environment: 'development' as const, origin: 'http://localhost:54323', projectRef: prodRef }] },
    { name: 'unregistered production identity', entries: [{ ...unrelated, environment: 'production' as const }] },
    { name: 'invalid local identity', entries: [{ environment: 'development' as const, origin: 'http://localhost:54323', projectRef: 'bad identity' }] },
  ])('rejects $name even though the requested staging target is valid', ({ entries }) => {
    const badPolicy = { ...policy, approvedTargets: [...policy.approvedTargets, ...entries] };
    expect(() => validateEnvironment(input, badPolicy)).toThrow();
    expect(() => preflightSecurityTarget(input, badPolicy)).toThrow();
  });
  it.each(['not-a-url', 'https://staging.example.invalid', `${unrelatedOrigin}.evil.invalid`, `${unrelatedOrigin}/rest/v1`])(
    'rejects unrelated malformed or unsupported approved origin %j', origin => {
      expect(() => validateEnvironment(input, { ...policy, approvedTargets: [...policy.approvedTargets, { ...unrelated, origin }] })).toThrow();
    },
  );
  it.each(['', 'invalid-project-ref', 'P'.repeat(20)])('rejects invalid production registry entry %j', ref => {
    expect(() => validateEnvironment(input, { ...policy, productionProjectRefs: [prodRef, ref] })).toThrow();
  });
  it('rejects duplicate production registry identities', () => {
    expect(() => validateEnvironment(input, { ...policy, productionProjectRefs: [prodRef, prodRef] })).toThrow('duplicate identities');
  });
  it('validates the entire policy before reading the requested configuration', () => {
    const badPolicy = { ...policy, approvedTargets: [...policy.approvedTargets, unrelated, unrelated] };
    expect(() => validateEnvironment({}, badPolicy)).toThrow('exactly one registration');
  });
  it('accepts multiple consistent unrelated approvals regardless of ordering', () => {
    for (const approvedTargets of [[unrelated, ...policy.approvedTargets], [...policy.approvedTargets, unrelated]]) {
      expect(validateEnvironment(input, { ...policy, approvedTargets }).supabaseUrl).toBe(stageUrl);
    }
  });
});
