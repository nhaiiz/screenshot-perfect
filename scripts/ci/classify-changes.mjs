import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const PROTECTED_PATTERNS = [
  /^supabase\//,
  /^src\/lib\/env\.ts$/,
  /^src\/test\/security\//,
  /^src\/server\/api-v2\/(auth|authorization|authorization-repository|customer-profile|session|config|errors|entry|handler|ticket-qr|transport)\.ts$/,
  /^src\/server\/reservation-email-schedule\.ts$/,
  /^nitro\.config\.ts$/,
  /^wrangler.*\.json$/,
  /^package\.json$/,
  /^bun\.lock$/,
  /^\.github\//,
  /^scripts\/ci\//,
];

const STANDARD_PATTERNS = [
  /^src\/server\/api-v2\/(catalog|reservations|interests|pickup|admin-lite|reservation-email)\.ts$/,
  /^src\/server\/api-v2\/.*\.test\.ts$/,
  /^src\/lib\//,
  /^src\/routes\//,
  /^src\/hooks\//,
  /^src\/components\/marketplace-lite\/admin/,
  /^src\/components\/marketplace-lite\/pickup-verify/,
  /^src\/components\/cbt\/(admin|counter)/,
  /^src\/test\//,
  /^vite\.config\.ts$/,
  /^tsconfig\.json$/,
  /^vitest\.config\.ts$/,
  /^playwright\.config\.ts$/,
  /^scripts\/local-dev-fixtures\.mjs$/,
];

const FRONTEND_FAST_PATTERNS = [
  /^src\/components\//,
  /^src\/styles\.css$/,
  /^src\/assets\//,
  /^public\//,
  /^tests\/e2e\//,
  /^docs\//,
];

const E2E_TRIGGER_PATTERNS = [
  /^src\/components\//,
  /^src\/routes\//,
  /^src\/lib\/marketplace\//,
  /^src\/styles\.css$/,
  /^tests\/e2e\//,
  /^playwright\.config\.ts$/,
  /^scripts\/local-dev-fixtures\.mjs$/,
];

export function normalizeRepoPath(filePath) {
  return String(filePath).trim().replace(/\\/g, "/").replace(/^\.\//, "");
}

function classifySingleFile(file) {
  if (PROTECTED_PATTERNS.some((pattern) => pattern.test(file))) {
    return "protected";
  }
  if (STANDARD_PATTERNS.some((pattern) => pattern.test(file))) {
    return "standard";
  }
  if (FRONTEND_FAST_PATTERNS.some((pattern) => pattern.test(file))) {
    return "frontend_fast";
  }
  return "unknown";
}

export function classifyFiles(rawFiles) {
  const files = [...new Set(rawFiles.map(normalizeRepoPath).filter(Boolean))];

  if (files.length === 0) {
    return {
      track: "protected",
      label: "Protected Track (Fail Closed)",
      frontendFastTrack: false,
      runE2e: true,
      files,
      protectedFiles: [],
      unknownFiles: [],
      standardFiles: [],
      reason: "No changed files detected or baseline unavailable; failing closed to Protected Track.",
    };
  }

  const protectedFiles = [];
  const unknownFiles = [];
  const standardFiles = [];

  for (const file of files) {
    const category = classifySingleFile(file);
    if (category === "protected") {
      protectedFiles.push(file);
    } else if (category === "unknown") {
      unknownFiles.push(file);
    } else if (category === "standard") {
      standardFiles.push(file);
    }
  }

  if (protectedFiles.length > 0 || unknownFiles.length > 0) {
    return {
      track: "protected",
      label: "Protected Track",
      frontendFastTrack: false,
      runE2e: true,
      files,
      protectedFiles: [...protectedFiles, ...unknownFiles],
      unknownFiles,
      standardFiles,
      reason:
        unknownFiles.length > 0
          ? "Unknown or ambiguous paths detected; failing closed to Protected Track."
          : "Database, authorization, security, or deployment infrastructure files changed.",
    };
  }

  if (standardFiles.length > 0) {
    return {
      track: "standard",
      label: "Standard Track",
      frontendFastTrack: false,
      runE2e: files.some((file) => E2E_TRIGGER_PATTERNS.some((pattern) => pattern.test(file))),
      files,
      protectedFiles: [],
      unknownFiles: [],
      standardFiles,
      reason: "Ordinary BFF business logic, routes, domain modules, or admin/counter/test config changed.",
    };
  }

  return {
    track: "frontend_fast",
    label: "Frontend Fast Track",
    frontendFastTrack: true,
    runE2e: files.some((file) => E2E_TRIGGER_PATTERNS.some((pattern) => pattern.test(file))),
    files,
    protectedFiles: [],
    unknownFiles: [],
    standardFiles: [],
    reason: "Only customer UI, CSS, assets, E2E tests, or docs changed.",
  };
}

function readChangedFilesFromGit(baseRef, headRef, requireExplicitBase) {
  if (requireExplicitBase) {
    if (!baseRef || !headRef) {
      return [];
    }
    const out = execFileSync("git", ["diff", "--name-only", `${baseRef}..${headRef}`], {
      encoding: "utf8",
    });
    return out.split(/\r?\n/);
  }
  if (baseRef && headRef) {
    const out = execFileSync("git", ["diff", "--name-only", `${baseRef}...${headRef}`], {
      encoding: "utf8",
    });
    return out.split(/\r?\n/);
  }
  const staged = execFileSync("git", ["diff", "--name-only", "--cached"], { encoding: "utf8" });
  const unstaged = execFileSync("git", ["diff", "--name-only"], { encoding: "utf8" });
  const combined = [...staged.split(/\r?\n/), ...unstaged.split(/\r?\n/)].filter(Boolean);
  if (combined.length > 0) return combined;
  const lastCommit = execFileSync("git", ["diff", "--name-only", "HEAD~1", "HEAD"], {
    encoding: "utf8",
  });
  return lastCommit.split(/\r?\n/);
}

function main() {
  const args = process.argv.slice(2);
  let baseRef = process.env.CI_BASE_REF || "";
  let headRef = process.env.CI_HEAD_REF || "";
  let requireExplicitBase = process.env.CI_REQUIRE_BASE === "true";

  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--base" && args[i + 1]) baseRef = args[++i];
    if (args[i] === "--head" && args[i + 1]) headRef = args[++i];
    if (args[i] === "--require-base") requireExplicitBase = true;
  }

  let files = [];
  try {
    files = readChangedFilesFromGit(baseRef, headRef, requireExplicitBase);
  } catch {
    files = [];
  }

  const result = classifyFiles(files);

  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      [
        `track=${result.track}`,
        `label=${result.label}`,
        `frontend_fast_track=${result.frontendFastTrack}`,
        `run_e2e=${result.runE2e}`,
        `protected_count=${result.protectedFiles.length}`,
      ].join("\n") + "\n",
    );
  }

  if (process.env.GITHUB_STEP_SUMMARY) {
    const summary = [
      `## VNVH Release Track Classification: **${result.label}** (\`${result.track}\`)`,
      `- Reason: ${result.reason}`,
      `- Changed files (${result.files.length}): ${result.files.slice(0, 15).map((f) => `\`${f}\``).join(", ") || "none"}`,
      result.protectedFiles.length > 0
        ? `- Protected/Unknown files: ${result.protectedFiles.map((f) => `\`${f}\``).join(", ")}`
        : "",
    ]
      .filter(Boolean)
      .join("\n");
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
  }

  console.log(JSON.stringify(result, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
