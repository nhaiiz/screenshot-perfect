export function selectActiveDeploymentVersion(input: unknown): {
  deploymentId: string;
  versionId: string;
  createdOn: string;
};

export function verifyBaselineVersion(options: {
  version: unknown;
  baselineSha?: string;
  expectedBagImagesEnabled?: string;
  deploymentId?: string;
  versionId?: string;
}): {
  deploymentId: string;
  versionId: string;
  workersTag: string;
  failedPredicates: string[];
};
