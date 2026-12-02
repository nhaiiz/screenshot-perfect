export function verifyStagingExposure(options: {
  mode: string;
  phase: string;
  accountId?: string;
  token?: string;
  reservationsEnabled?: string;
  emailCron?: string;
  request?: typeof fetch;
}): Promise<void>;
