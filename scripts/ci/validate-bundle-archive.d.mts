export interface ArchiveValidationResult {
  entryCount: number;
  hasServerEntry: boolean;
  hasWranglerConfig: boolean;
  hasPublicDir: boolean;
}

export function validateTarArchiveListings(
  pathsListing: string,
  verboseListing: string,
): ArchiveValidationResult;
