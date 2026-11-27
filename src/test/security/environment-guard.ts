import {
  EnvironmentValidationError, validateEnvironment,
  type EnvironmentInput, type TargetPolicy, type ValidatedEnvironment,
} from '../../lib/env';

/** Invoke before constructing clients, provisioning fixtures or starting a browser. */
export function preflightSecurityTarget(input: EnvironmentInput, policy: TargetPolicy): ValidatedEnvironment {
  if (input.VITE_APP_ENV === 'production') {
    throw new EnvironmentValidationError('PRODUCTION_TEST_FORBIDDEN', 'Security and integration tests cannot target production.');
  }
  return validateEnvironment(input, policy);
}

/** Future harness contract only. No HTTP or WebSocket interception is installed here. */
export interface BrowserNetworkIsolationContract {
  readonly allowedHttpOrigins: readonly string[];
  readonly allowedWebSocketOrigins: readonly string[];
  readonly blockUnlistedRequests: true;
  readonly blockServiceWorkers: true;
}
