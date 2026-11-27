import path from "node:path";

/**
 * Validates archive entries from `tar -tzf` and `tar -tvzf` outputs.
 * Allows consecutive dots inside filenames (e.g. Nitro's `react-router+[...].mjs`)
 * while rejecting actual parent-directory traversal (`..` segments), absolute paths,
 * backslashes, and unsafe archive entry types (symlinks, hardlinks, devices).
 */
export function validateTarArchiveListings(pathsListing, verboseListing) {
  const pathLines = String(pathsListing)
    .split(/\r?\n/)
    .map((line) => line.replace(/\r$/, ""))
    .filter((line) => line.length > 0);

  const verboseLines = String(verboseListing)
    .split(/\r?\n/)
    .map((line) => line.replace(/\r$/, ""))
    .filter((line) => line.length > 0);

  if (pathLines.length === 0 || verboseLines.length === 0) {
    throw new Error("Archive listing is empty.");
  }

  for (const vLine of verboseLines) {
    const typeChar = vLine[0];
    if (typeChar !== "-" && typeChar !== "d") {
      throw new Error(`Unsafe archive entry type '${typeChar}' (symlinks/hardlinks/devices forbidden): ${vLine}`);
    }
  }

  let hasServerEntry = false;
  let hasWranglerConfig = false;
  let hasPublicDir = false;

  for (const entry of pathLines) {
    if (entry.includes("\0") || entry.includes("\\")) {
      throw new Error(`Unsafe control or backslash character in archive entry: ${entry}`);
    }
    if (entry.startsWith("/")) {
      throw new Error(`Absolute path forbidden in archive entry: ${entry}`);
    }

    const segments = entry.split("/");
    if (segments.includes("..")) {
      throw new Error(`Parent-directory traversal segment '..' forbidden in archive entry: ${entry}`);
    }

    const stripped = entry.replace(/^\.\//, "");
    const normalized = path.posix.normalize(stripped);
    if (normalized === ".." || normalized.startsWith("../") || normalized.startsWith("/")) {
      throw new Error(`Archive entry escapes destination root: ${entry}`);
    }

    if (normalized === "server/index.mjs") hasServerEntry = true;
    if (normalized === "server/wrangler.staging.ci.json") hasWranglerConfig = true;
    if (normalized === "public" || normalized.startsWith("public/")) hasPublicDir = true;
  }

  if (!hasServerEntry || !hasWranglerConfig || !hasPublicDir) {
    throw new Error(
      `Archive missing required Staging bundle files (index=${hasServerEntry}, config=${hasWranglerConfig}, public=${hasPublicDir}).`,
    );
  }

  return {
    entryCount: pathLines.length,
    hasServerEntry,
    hasWranglerConfig,
    hasPublicDir,
  };
}
