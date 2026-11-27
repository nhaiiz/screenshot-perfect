/** Offline CLI. Reads only the two explicitly named local files; never process env. */
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { pathToFileURL } from 'node:url';
import { EnvironmentValidationError, validateEnvironment, type TargetPolicy, type ValidatedEnvironment } from '../../lib/env.ts';

function invalid(message: string): never {
  throw new EnvironmentValidationError('STAGING_CONFIG_INVALID', message);
}
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
export function parseStagingPolicy(value: unknown): TargetPolicy {
  if (!record(value) || !Array.isArray(value['productionProjectRefs'])
      || !value['productionProjectRefs'].every((ref: unknown) => typeof ref === 'string')
      || !Array.isArray(value['approvedTargets'])) {
    return invalid('Policy must provide productionProjectRefs and approvedTargets arrays.');
  }
  const productionProjectRefs: string[] = value['productionProjectRefs'];
  const approvedTargets = value['approvedTargets'].map((entry: unknown) => {
    if (!record(entry) || entry['environment'] !== 'staging'
        || typeof entry['origin'] !== 'string' || typeof entry['projectRef'] !== 'string') {
      return invalid('Staging policy entries must contain staging environment, origin and projectRef.');
    }
    return { environment: 'staging' as const, origin: entry['origin'], projectRef: entry['projectRef'] };
  });
  return { productionProjectRefs, approvedTargets };
}
export function validateStagingFiles(envText: string, policyValue: unknown): ValidatedEnvironment {
  const values = parseEnv(envText);
  const required = (key: string): string => {
    const value = values[key];
    if (!value) return invalid('The explicit env file must contain all four required application variables.');
    return value;
  };
  const input = {
    VITE_APP_ENV: required('VITE_APP_ENV'),
    VITE_SUPABASE_URL: required('VITE_SUPABASE_URL'),
    VITE_SUPABASE_PROJECT_REF: required('VITE_SUPABASE_PROJECT_REF'),
    VITE_SUPABASE_ANON_KEY: required('VITE_SUPABASE_ANON_KEY'),
  };
  if (input.VITE_APP_ENV !== 'staging') return invalid('This preflight accepts staging only.');
  const result = validateEnvironment(input, parseStagingPolicy(policyValue));
  if (!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(result.supabaseUrl)) {
    return invalid('Staging requires an approved independent hosted Supabase project, not a local proxy.');
  }
  return result;
}
function main(): void {
  try {
    const args = process.argv.slice(2);
    if (args.length !== 2 || !args[0] || !args[1]) {
      invalid('Usage: staging-preflight.ts <explicit-env-file> <reviewed-policy-json>');
    }
    validateStagingFiles(readFileSync(args[0], 'utf8'), JSON.parse(readFileSync(args[1], 'utf8')));
    console.log('PASS: staging configuration validated offline. No connection made; no provisioning, writes or migrations authorized.');
  } catch (error) {
    console.error(error instanceof EnvironmentValidationError
      ? `${error.code}: ${error.message}`
      : 'STAGING_PREFLIGHT_FAILED: Unable to read or parse the explicit configuration files.');
    process.exitCode = 1;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
