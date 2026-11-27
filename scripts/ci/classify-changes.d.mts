export interface TrackClassification {
  track: "frontend_fast" | "standard" | "protected";
  label: string;
  frontendFastTrack: boolean;
  runE2e: boolean;
  files: string[];
  protectedFiles: string[];
  unknownFiles: string[];
  standardFiles: string[];
  reason: string;
}

export function normalizeRepoPath(filePath: string): string;
export function classifyFiles(rawFiles: string[]): TrackClassification;
