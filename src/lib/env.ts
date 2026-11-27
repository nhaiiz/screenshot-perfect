/** Pure validation only: no environment reads, client creation or network access. */
export type AppEnvironment = 'development' | 'staging' | 'production';
export interface EnvironmentInput {
  readonly VITE_APP_ENV?: string;
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_SUPABASE_PROJECT_REF?: string;
}
export interface ApprovedTarget {
  readonly environment: AppEnvironment;
  readonly origin: string;
  /** Hosted project ref, or a unique operator-assigned local instance identity. */
  readonly projectRef: string;
}
export interface TargetPolicy {
  /** Trusted operator configuration, not values supplied by a test request. */
  readonly productionProjectRefs: readonly string[];
  readonly approvedTargets: readonly ApprovedTarget[];
}
export interface ValidatedEnvironment {
  readonly environment: AppEnvironment;
  readonly supabaseUrl: string;
  readonly publishableKey: string;
  readonly projectRef: string;
}
export class EnvironmentValidationError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = 'EnvironmentValidationError';
  }
}
function fail(code: string, message: string): never {
  throw new EnvironmentValidationError(code, message);
}
function environment(value: string | undefined): AppEnvironment {
  if (value !== 'development' && value !== 'staging' && value !== 'production') {
    fail('ENVIRONMENT_REQUIRED', 'Set VITE_APP_ENV explicitly to development, staging or production.');
  }
  return value;
}
function target(value: string): { origin: string; hostedRef: string | null } {
  let url: URL;
  try { url = new URL(value); } catch {
    return fail('INVALID_URL', 'Configure a valid absolute Supabase origin.');
  }
  // Reject normalization tricks, credentials, paths, query parameters and fragments.
  if (value !== url.origin && value !== `${url.origin}/`) {
    fail('INVALID_URL', 'Supabase URL must be a canonical origin without credentials, path, query or fragment.');
  }
  const hosted = /^([a-z0-9]{20})\.supabase\.co$/.exec(url.hostname);
  if (hosted && url.protocol === 'https:' && !url.port) {
    return { origin: url.origin, hostedRef: hosted[1] ?? null };
  }
  if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
      && url.protocol === 'http:' && url.port) {
    return { origin: url.origin, hostedRef: null };
  }
  return fail('UNSUPPORTED_HOST', 'Use an approved HTTPS Supabase project or an explicitly approved loopback origin and port.');
}
function validateKey(value: string | undefined, projectRef: string): string {
  if (!value || value.trim() !== value) {
    return fail('KEY_REQUIRED', 'Set VITE_SUPABASE_ANON_KEY to a public publishable or legacy anon key.');
  }
  // Format only: this proves neither project ownership nor cryptographic validity.
  if (/^sb_publishable_[A-Za-z0-9_-]{16,}$/.test(value)) return value;
  // Legacy JWT inspection is structural only, NOT signature verification.
  try {
    const parts = value.split('.');
    if (parts.length !== 3 || !parts.every(p => /^[A-Za-z0-9_-]+$/.test(p))) throw new Error();
    const decode = (part: string) => JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')));
    const header: unknown = decode(parts[0] ?? '');
    const payload: unknown = decode(parts[1] ?? '');
    if (!header || typeof header !== 'object' || !('alg' in header) || header.alg !== 'HS256'
        || !payload || typeof payload !== 'object' || !('role' in payload) || payload.role !== 'anon') throw new Error();
    if ('ref' in payload && payload.ref !== projectRef) throw new Error();
    return value;
  } catch {
    return fail('INVALID_PUBLIC_KEY', 'Use a public publishable key or matching legacy anon JWT; privileged keys are forbidden.');
  }
}
/** Validate every registration, including entries unrelated to the requested target. */
function validatePolicy(policy: TargetPolicy): readonly ApprovedTarget[] {
  if (!policy.productionProjectRefs.length
      || policy.productionProjectRefs.some(ref => !/^[a-z0-9]{20}$/.test(ref))) {
    fail('PRODUCTION_REGISTRY_REQUIRED', 'Supply the trusted production project denylist before validation.');
  }
  if (!policy.approvedTargets.length) fail('ALLOWLIST_REQUIRED', 'Supply an explicitly approved target allowlist.');
  if (new Set(policy.productionProjectRefs).size !== policy.productionProjectRefs.length) {
    fail('INVALID_POLICY', 'Production project registry contains duplicate identities.');
  }
  const origins = new Set<string>();
  const identities = new Set<string>();
  return policy.approvedTargets.map(entry => {
    const approved = target(entry.origin);
    environment(entry.environment);
    if (!/^[a-z0-9_-]{3,64}$/.test(entry.projectRef)
        || (approved.hostedRef !== null && approved.hostedRef !== entry.projectRef)
        || (policy.productionProjectRefs.includes(entry.projectRef) !== (entry.environment === 'production'))) {
      fail('INVALID_POLICY', 'Approved target policy contains inconsistent identities.');
    }
    if (origins.has(approved.origin) || identities.has(entry.projectRef)) {
      fail('INVALID_POLICY', 'Approved origins and project identities must each have exactly one registration.');
    }
    origins.add(approved.origin);
    identities.add(entry.projectRef);
    return { ...entry, origin: approved.origin };
  });
}
export function validateEnvironment(input: EnvironmentInput, policy: TargetPolicy): ValidatedEnvironment {
  const approvedTargets = validatePolicy(policy);
  const appEnvironment = environment(input.VITE_APP_ENV);
  if (!input.VITE_SUPABASE_URL) fail('URL_REQUIRED', 'Set VITE_SUPABASE_URL explicitly; no fallback is available.');
  if (!input.VITE_SUPABASE_PROJECT_REF || !/^[a-z0-9_-]{3,64}$/.test(input.VITE_SUPABASE_PROJECT_REF)) {
    fail('PROJECT_REQUIRED', 'Set VITE_SUPABASE_PROJECT_REF to the approved project or local instance identity.');
  }
  const parsed = target(input.VITE_SUPABASE_URL);
  const projectRef = input.VITE_SUPABASE_PROJECT_REF;
  if (parsed.hostedRef !== null && parsed.hostedRef !== projectRef) {
    fail('PROJECT_MISMATCH', 'Supabase hostname and configured project identity disagree.');
  }
  const isProduction = policy.productionProjectRefs.includes(projectRef);
  if (isProduction && appEnvironment !== 'production') {
    fail('PRODUCTION_FORBIDDEN', 'Production targets are forbidden in development and staging.');
  }
  if (appEnvironment === 'production' && !isProduction) {
    fail('ENVIRONMENT_MISMATCH', 'Production requires a registered production project identity.');
  }
  const matches = approvedTargets.filter(entry => entry.origin === parsed.origin);
  if (matches.length !== 1) fail('UNAPPROVED_TARGET', 'Target origin must have exactly one explicit approval.');
  const approved = matches[0];
  if (!approved || approved.environment !== appEnvironment || approved.projectRef !== projectRef) {
    fail('ENVIRONMENT_MISMATCH', 'Environment, origin and project identity must match the approved target.');
  }
  return Object.freeze({
    environment: appEnvironment,
    supabaseUrl: parsed.origin,
    projectRef,
    publishableKey: validateKey(input.VITE_SUPABASE_ANON_KEY, projectRef),
  });
}
