export function verifyStagingExposure(options: {
  mode: string;
  phase: string;
  accountId?: string;
  token?: string;
  request?: typeof fetch;
}): Promise<void>;
