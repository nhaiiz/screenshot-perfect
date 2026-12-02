import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { classifyFiles } from "../../scripts/ci/classify-changes.mjs";
import { validateTarArchiveListings } from "../../scripts/ci/validate-bundle-archive.mjs";
import { verifyStagingExposure } from "../../scripts/ci/verify-staging-exposure.mjs";
import {
  selectActiveDeploymentVersion,
  verifyBaselineVersion,
} from "../../scripts/ci/verify-public-beta-baseline.mjs";

describe("CI release track classifier", () => {
  it("classifies customer UI and stylesheet changes as Frontend Fast Track", () => {
    const result = classifyFiles([
      "src/components/marketplace-lite/dinner-ticket.css",
      "src/components/marketplace-lite/marketplace.test.tsx",
    ]);
    expect(result.track).toBe("frontend_fast");
    expect(result.frontendFastTrack).toBe(true);
    expect(result.runE2e).toBe(true);
    expect(result.protectedFiles).toEqual([]);
  });

  it("classifies ordinary BFF business logic, routes, and Admin/Counter components as Standard Track", () => {
    const result = classifyFiles([
      "src/server/api-v2/catalog.ts",
      "src/routes/_admin.admin.tsx",
      "src/routes/operations.tsx",
      "src/components/marketplace-lite/admin-inventory.tsx",
      "src/components/marketplace-lite/pickup-verify.tsx",
      "src/components/cbt/counter.tsx",
    ]);
    expect(result.track).toBe("standard");
    expect(result.frontendFastTrack).toBe(false);
    expect(result.runE2e).toBe(true);
    expect(result.protectedFiles).toEqual([]);
  });

  it("classifies database, authorization, security, and deploy workflow changes as Protected Track", () => {
    const result = classifyFiles([
      "src/components/marketplace-lite/dinner-ticket.css",
      "src/server/api-v2/authorization.ts",
      "supabase/staging/readiness/gate.sql",
      ".github/workflows/deploy-staging.yml",
    ]);
    expect(result.track).toBe("protected");
    expect(result.frontendFastTrack).toBe(false);
    expect(result.protectedFiles).toEqual([
      "src/server/api-v2/authorization.ts",
      "supabase/staging/readiness/gate.sql",
      ".github/workflows/deploy-staging.yml",
    ]);
  });

  it("fails closed to Protected Track on unknown, ambiguous, or empty file lists", () => {
    const unknownResult = classifyFiles([
      "src/components/marketplace-lite/dinner-ticket.css",
      "unexpected-top-level/script.sh",
    ]);
    expect(unknownResult.track).toBe("protected");
    expect(unknownResult.unknownFiles).toEqual(["unexpected-top-level/script.sh"]);

    const emptyResult = classifyFiles([]);
    expect(emptyResult.track).toBe("protected");
    expect(emptyResult.frontendFastTrack).toBe(false);
  });

  it("enforces deploy workflow hardening, CI job identity, Access failure gate, and non-interactive rollback", () => {
    const repoRoot = resolve(__dirname, "../..");
    const ciYaml = readFileSync(resolve(repoRoot, ".github/workflows/ci.yml"), "utf8");
    const deployYaml = readFileSync(
      resolve(repoRoot, ".github/workflows/deploy-staging.yml"),
      "utf8",
    ).replaceAll("\r\n", "\n");

    expect(ciYaml).not.toMatch(/CLOUDFLARE_API_TOKEN|CLOUDFLARE_ACCOUNT_ID/);
    expect(ciYaml).toMatch(/permissions:\s*\n\s*contents:\s*read/);

    expect(deployYaml).toMatch(/workflow_dispatch:/);
    expect(deployYaml).not.toMatch(/\bon:\s*\n\s*(push|pull_request):/);
    expect(deployYaml).toMatch(/validate-and-build:/);
    expect(deployYaml).toMatch(/deploy:\s*\n\s*name:.*\n\s*needs:\s*validate-and-build/);

    const [validateJob] = deployYaml.split(/\n  deploy:/);
    expect(validateJob).not.toMatch(/CLOUDFLARE_API_TOKEN|CLOUDFLARE_ACCOUNT_ID/);
    const deployJob = deployYaml.slice(validateJob!.length);
    expect(deployJob).not.toMatch(/bun install|npm run/);
    expect(deployJob.match(/uses: actions\/checkout/g)).toHaveLength(1);
    expect(deployJob).toContain('ref: ${{ github.sha }}\n          persist-credentials: false');

    const lines = deployYaml.split(/\r?\n/);
    const runLines: string[] = [];
    let runIndent = -1;
    for (const line of lines) {
      const multiMatch = /^(\s*)run:\s*\|\s*$/.exec(line);
      if (multiMatch) {
        runIndent = multiMatch[1]!.length;
        continue;
      }
      const singleMatch = /^\s*run:\s*(?!\|)(.+)$/.exec(line);
      if (singleMatch) {
        runIndent = -1;
        runLines.push(singleMatch[1]!);
        continue;
      }
      if (runIndent >= 0) {
        if (line.trim() === "") continue;
        const indent = /^(\s*)/.exec(line)![1]!.length;
        if (indent > runIndent) {
          runLines.push(line);
        } else {
          runIndent = -1;
        }
      }
    }
    expect(runLines.join("\n")).not.toMatch(/\$\{\{\s*inputs\./);
    expect(deployYaml).toMatch(/allow_protected_deploy/);
    expect(deployYaml).toMatch(/\^\[0-9a-f\]\{40\}\$/);
    expect(deployYaml).toMatch(/wrangler@4\.168\.0/);
    expect(deployYaml).toMatch(/--yes/);
    expect(deployYaml).toMatch(/Playwright Browser Regression \(Isolated Fixtures\)/);
    expect(deployYaml).toMatch(/\/actions\/runs\/\$\{run\.id\}\/jobs/);
    expect(deployYaml).toMatch(/refs\/heads\/main/);
    expect(deployJob.indexOf("verify-staging-exposure.mjs before")).toBeLessThan(deployJob.indexOf("wrangler@4.168.0 rollback"));
    expect(deployJob.indexOf("verify-staging-exposure.mjs after")).toBeGreaterThan(deployJob.indexOf("versions deploy"));
    expect(deployYaml).toMatch(/sha256sum -c/);
    expect(deployYaml).not.toMatch(/supabase\s+db\s+push|supabase\s+migration\s+up|psql\s+-f/i);
  });

  it("supports clean tar archive packaging and extraction round trip without Cloudflare credentials", () => {
    const workDir = mkdtempSync(join(tmpdir(), "vnvh-artifact-roundtrip-"));
    try {
      const srcOutput = join(workDir, ".output");
      const serverDir = join(srcOutput, "server");
      const publicDir = join(srcOutput, "public");
      mkdirSync(serverDir, { recursive: true });
      mkdirSync(publicDir, { recursive: true });
      writeFileSync(join(serverDir, "index.mjs"), "export default {};\n", "utf8");
      writeFileSync(join(publicDir, "robots.txt"), "User-agent: *\n", "utf8");
      writeFileSync(
        join(serverDir, "wrangler.staging.ci.json"),
        JSON.stringify({ name: "vnvh-staging", vars: { BFF_APP_ENV: "staging" } }),
        "utf8",
      );

      const archivePath = join(workDir, "bundle.tar.gz");
      execFileSync("tar", ["-czf", archivePath, "-C", srcOutput, "."]);
      const listing = execFileSync("tar", ["-tzf", archivePath], { encoding: "utf8" });
      expect(listing).toMatch(/server\/index\.mjs/);
      expect(listing).toMatch(/server\/wrangler\.staging\.ci\.json/);
      expect(listing).toMatch(/public\/robots\.txt/);

      const extractDir = join(workDir, "extracted");
      mkdirSync(extractDir, { recursive: true });
      execFileSync("tar", ["-xzf", archivePath, "-C", extractDir]);
      expect(existsSync(join(extractDir, "server", "index.mjs"))).toBe(true);
      expect(existsSync(join(extractDir, "server", "wrangler.staging.ci.json"))).toBe(true);
      expect(existsSync(join(extractDir, "public", "robots.txt"))).toBe(true);
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
  });

  it("accepts real Nitro [...].mjs filenames and rejects traversal, absolute paths, and unsafe links", () => {
    const validPaths = [
      "./",
      "./server/",
      "./server/index.mjs",
      "./server/wrangler.staging.ci.json",
      "./server/_libs/@tanstack/react-router+[...].mjs",
      "./server/_libs/@radix-ui/react-switch+[...].mjs",
      "./public/",
      "./public/assets/index.js",
    ].join("\n");
    const validVerbose = validPaths
      .split("\n")
      .map((p) => (p.endsWith("/") ? `drwxr-xr-x 0 0 0 Nov 27 20:00 ${p}` : `-rw-r--r-- 0 0 12 Nov 27 20:00 ${p}`))
      .join("\n");

    expect(validateTarArchiveListings(validPaths, validVerbose)).toEqual({
      entryCount: 8,
      hasServerEntry: true,
      hasWranglerConfig: true,
      hasPublicDir: true,
    });

    // Reject actual parent-directory traversal
    expect(() =>
      validateTarArchiveListings(
        `${validPaths}\n../secret.txt`,
        `${validVerbose}\n-rw-r--r-- 0 0 10 Nov 27 20:00 ../secret.txt`,
      ),
    ).toThrow(/traversal/i);

    expect(() =>
      validateTarArchiveListings(
        `${validPaths}\nserver/../../secret.txt`,
        `${validVerbose}\n-rw-r--r-- 0 0 10 Nov 27 20:00 server/../../secret.txt`,
      ),
    ).toThrow(/traversal/i);

    // Reject absolute paths
    expect(() =>
      validateTarArchiveListings(
        `${validPaths}\n/etc/passwd`,
        `${validVerbose}\n-rw-r--r-- 0 0 10 Nov 27 20:00 /etc/passwd`,
      ),
    ).toThrow(/Absolute path/i);

    // Reject symlinks and hardlinks
    expect(() =>
      validateTarArchiveListings(
        `${validPaths}\n./server/link.mjs`,
        `${validVerbose}\nlrwxrwxrwx 0 0 0 Nov 27 20:00 ./server/link.mjs -> /etc/passwd`,
      ),
    ).toThrow(/Unsafe archive entry type/i);

    expect(() =>
      validateTarArchiveListings(
        `${validPaths}\n./server/hardlink.mjs`,
        `${validVerbose}\nhrwxr-xr-x 0 0 0 Nov 27 20:00 ./server/hardlink.mjs link to ./server/index.mjs`,
      ),
    ).toThrow(/Unsafe archive entry type/i);

    // Ensure deploy-staging.yml no longer uses naive grep -E '(^/|\.\.)'
    const deployYaml = readFileSync(
      resolve(__dirname, "../../.github/workflows/deploy-staging.yml"),
      "utf8",
    );
    expect(deployYaml).not.toMatch(/grep\s+-E\s+['"]\(\^\/\|\\\.\\\.\)['"]/);
    expect(deployYaml).toMatch(/tar -tvzf/);
    expect(deployYaml).toMatch(/--no-same-owner --no-same-permissions/);
    expect(deployYaml).toMatch(/wrangler@4\.168\.0 versions upload/);
    expect(deployYaml).toMatch(/wrangler@4\.168\.0 versions deploy "\$\{UPLOADED_VERSION_ID\}@100"/);
    expect(deployYaml).not.toMatch(/wrangler@4\.168\.0 deploy\b/);
    expect(deployYaml).not.toMatch(/wrangler(?:@[^\s]+)?\s+triggers\s+deploy/);
    expect(deployYaml).toMatch(/VITE_ANALYTICS_ENV:\s*staging/);
    expect(deployYaml).toMatch(/VITE_POSTHOG_HOST:\s*https:\/\/us\.i\.posthog\.com/);
    expect(deployYaml).toMatch(/VITE_POSTHOG_KEY:\s*\$\{\{\s*secrets\.VITE_POSTHOG_KEY\s*\}\}/);
    expect(deployYaml).toMatch(/phx_\*/);
    const ciYaml = readFileSync(
      resolve(__dirname, "../../.github/workflows/ci.yml"),
      "utf8",
    );
    expect(ciYaml).not.toMatch(/VITE_POSTHOG_KEY/);
  });


  it("persists the staged media flag and compares it with the exact artifact value", () => {
    const repoRoot = resolve(__dirname, "../..");
    const deploy = readFileSync(resolve(repoRoot, ".github/workflows/deploy-staging.yml"), "utf8");
    expect(deploy).toContain("vars.BFF_BAG_IMAGES_ENABLED || 'false'");
    expect(deploy).toContain("BFF_BAG_IMAGES_ENABLED: ${{ steps.validate_sha.outputs.bag_images_enabled }}");
    expect(deploy).toContain("EXPECTED_BAG_IMAGES_ENABLED: ${{ needs.validate-and-build.outputs.bag_images_enabled }}");
    expect(deploy).toContain('cfg.vars.BFF_LOYALTY_ENABLED === "false"');
    expect(deploy).toContain("cfg.vars.BFF_BAG_IMAGES_ENABLED === process.env.EXPECTED_BAG_IMAGES_ENABLED");
    expect(deploy).toContain('[ "$BAG_IMAGES_ENABLED" = "true" ]');
    const temp = mkdtempSync(join(tmpdir(), "vnvh-media-flag-"));
    try {
      const script = resolve(repoRoot, "scripts/ci/generate-staging-wrangler.mjs");
      const env = { ...process.env };
      delete env["BFF_BAG_IMAGES_ENABLED"];
      const readFlag = () => JSON.parse(readFileSync(resolve(temp, ".output/server/wrangler.staging.ci.json"), "utf8")).vars.BFF_BAG_IMAGES_ENABLED;
      execFileSync(process.execPath, [script], { cwd: temp, env });
      expect(readFlag()).toBe("false");
      const config = JSON.parse(readFileSync(resolve(temp, ".output/server/wrangler.staging.ci.json"), "utf8"));
      expect(config.vars.BFF_LOYALTY_ENABLED).toBe("false");
      execFileSync(process.execPath, [script], { cwd: temp, env: { ...env, BFF_BAG_IMAGES_ENABLED: "true" } });
      expect(readFlag()).toBe("true");
      expect(() => execFileSync(process.execPath, [script], {
        cwd: temp, env: { ...env, BFF_BAG_IMAGES_ENABLED: "unexpected" }, stdio: "pipe",
      })).toThrow(/must be true or false/);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });

  it("validates the controlled Staging reservations input and requires approval even for the same SHA", () => {
    const workflow = readFileSync(resolve(__dirname, "../../.github/workflows/deploy-staging.yml"), "utf8")
      .replaceAll("\r\n", "\n");
    expect(workflow).toMatch(/enable_staging_reservations:\n[^\n]+\n\s+type: boolean\n\s+required: false\n\s+default: false/);
    expect(workflow).toContain("INPUT_RESERVATIONS_ENABLED: ${{ inputs.enable_staging_reservations }}");
    expect(workflow).toContain("reservations_enabled: ${{ steps.validate_sha.outputs.reservations_enabled }}");
    expect(workflow).toContain("BFF_RESERVATIONS_ENABLED: ${{ steps.validate_sha.outputs.reservations_enabled }}");
    expect(workflow).toContain("EXPECTED_RESERVATIONS_ENABLED: ${{ needs.validate-and-build.outputs.reservations_enabled }}");

    const runBlock = (id: string) => {
      const source = workflow.split("        id: " + id + "\n")[1]?.split("\n      - name: ")[0];
      const program = source?.split("        run: |\n")[1];
      if (!program) throw new Error("Missing workflow run block: " + id);
      return program;
    };
    const gitBash = resolve(process.env["ProgramFiles"] ?? "C:/Program Files", "Git/bin/bash.exe");
    const bash = process.platform === "win32" && existsSync(gitBash) ? gitBash : "bash";
    const temp = mkdtempSync(join(tmpdir(), "vnvh-reservations-workflow-"));
    const sha = "a".repeat(40);
    try {
      const output = join(temp, "workflow-output.txt");
      const run = (program: string, values: Record<string, string>) => {
        writeFileSync(output, "");
        const result = spawnSync(bash, ["-c", 'export PATH="/usr/bin:$PATH"\n' + program], {
          cwd: temp,
          encoding: "utf8",
          env: {
            ...process.env,
            GITHUB_OUTPUT: "workflow-output.txt",
            WORKFLOW_REF: "refs/heads/main",
            INPUT_COMMIT_SHA: sha,
            INPUT_CONFIRM_TARGET: "vnvh-staging",
            INPUT_BASELINE_SHA: "",
            INPUT_ROLLBACK_VERSION_ID: "",
            INPUT_BAG_IMAGES_ENABLED: "false",
            INPUT_STAGING_MODE: "private",
            INPUT_EMAIL_ENABLED: "false",
            INPUT_EMAIL_CRON: "false",
            INPUT_EMAIL_NOT_BEFORE: "",
            STAGING_MODE: "private",
            ...values,
          },
        });
        if (result.error) throw result.error;
        return { ...result, outputs: readFileSync(output, "utf8") };
      };

      const validate = runBlock("validate_sha");
      for (const value of ["false", "true"]) {
        const result = run(validate, { INPUT_RESERVATIONS_ENABLED: value });
        expect(result.status).toBe(0);
        expect(result.outputs).toContain("reservations_enabled=" + value);
      }
      for (const value of ["", "True", "yes"]) {
        const result = run(validate, { INPUT_RESERVATIONS_ENABLED: value });
        expect(result.status).toBe(1);
        expect(result.stdout).toContain("enable_staging_reservations must be true or false");
        expect(result.outputs).not.toContain("reservations_enabled=");
      }
      expect(run(validate, { INPUT_RESERVATIONS_ENABLED: "true", INPUT_CONFIRM_TARGET: "production" }).status).toBe(1);
      expect(run(validate, {
        INPUT_RESERVATIONS_ENABLED: "true",
        INPUT_ROLLBACK_VERSION_ID: "00000000-0000-4000-8000-000000000001",
      }).stdout).toContain("Leave enable_staging_reservations=false");

      expect(workflow).toMatch(/staging_mode:\n[^\n]+\n\s+type: choice[\s\S]*?default: private/);
      const publicBeta = { INPUT_STAGING_MODE: "public_beta", INPUT_RESERVATIONS_ENABLED: "false", INPUT_BASELINE_SHA: sha };
      expect(run(validate, publicBeta).outputs).toContain("staging_mode=public_beta");
      expect(run(validate, { ...publicBeta, INPUT_BASELINE_SHA: "" }).status).toBe(1);
      const email = {
        INPUT_EMAIL_ENABLED: "true",
        INPUT_EMAIL_NOT_BEFORE: "2026-12-02T03:00:00Z",
        INPUT_EMAIL_CRON: "true",
      };
      expect(run(validate, { ...publicBeta, ...email }).outputs).toContain("reservation_email_cron=true");
      expect(run(validate, { ...email, INPUT_RESERVATIONS_ENABLED: "false" }).status).toBe(1);
      expect(run(validate, { ...publicBeta, ...email, INPUT_EMAIL_NOT_BEFORE: "" }).status).toBe(1);
      expect(run(validate, { ...publicBeta, INPUT_EMAIL_CRON: "true" }).status).toBe(1);
      expect(run(validate, { ...publicBeta, INPUT_RESERVATIONS_ENABLED: "true" }).status).toBe(1);
      expect(run(validate, { ...publicBeta, INPUT_RESERVATIONS_ENABLED: "true", INPUT_ALLOW_PROTECTED: "true" }).status).toBe(0);
      expect(run(validate, { ...publicBeta, INPUT_STAGING_MODE: "public" }).status).toBe(1);
      expect(run(validate, { ...publicBeta, WORKFLOW_REF: "refs/heads/feat/l01-commercial-release" }).status).toBe(1);

      // Simulate an already trusted same-SHA baseline. An ordinary diff grants no activation approval.
      const classify = "git() { return 0; }\n" +
        'node() { echo "track=frontend_fast" >> "$GITHUB_OUTPUT"; }\n' + runBlock("classify");
      const sameSha = { TARGET_SHA: sha, EXPLICIT_BASELINE: sha, BAG_IMAGES_ENABLED: "false", ROLLBACK_ID: "" };
      const inactive = run(classify, { ...sameSha, RESERVATIONS_ENABLED: "false", ALLOW_PROTECTED: "false" });
      expect(inactive.status).toBe(0);
      expect(inactive.outputs).toContain("track=frontend_fast");
      const denied = run(classify, { ...sameSha, RESERVATIONS_ENABLED: "true", ALLOW_PROTECTED: "false" });
      expect(denied.status).toBe(1);
      expect(denied.stdout).toContain("allow_protected_deploy=true");
      const approved = run(classify, { ...sameSha, RESERVATIONS_ENABLED: "true", ALLOW_PROTECTED: "true" });
      expect(approved.status).toBe(0);
      expect(approved.outputs).toContain("track=protected");
      const beta = { ...sameSha, STAGING_MODE: "public_beta", RESERVATIONS_ENABLED: "false" };
      expect(run(classify, { ...beta, ALLOW_PROTECTED: "false" }).status).toBe(1);
      expect(run(classify, { ...beta, ALLOW_PROTECTED: "false", ROLLBACK_ID: "rollback" }).status).toBe(1);
      expect(run(classify, { ...beta, ALLOW_PROTECTED: "true" }).outputs).toContain("track=protected");
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });

  it("validates the reservations flag independently against the generated Staging artifact", () => {
    const root = resolve(__dirname, "../..");
    const workflow = readFileSync(resolve(root, ".github/workflows/deploy-staging.yml"), "utf8")
      .replaceAll("\r\n", "\n");
    const verifier = [...workflow.matchAll(/node -e '([\s\S]*?)\n {10}'/g)]
      .map((match) => match[1])
      .find((script) => script?.includes("const cfg = JSON.parse("));
    if (!verifier) throw new Error("Missing independent Staging artifact verifier");
    const temp = mkdtempSync(join(tmpdir(), "vnvh-reservations-artifact-"));
    const env: NodeJS.ProcessEnv = { ...process.env, BFF_BAG_IMAGES_ENABLED: "true" };
    delete env["BFF_RESERVATIONS_ENABLED"];
    delete env["STAGING_MODE"];
    delete env["RESERVATION_EMAIL_ENABLED"];
    delete env["RESERVATION_EMAIL_NOT_BEFORE"];
    delete env["RESERVATION_EMAIL_CRON"];
    try {
      const generator = resolve(root, "scripts/ci/generate-staging-wrangler.mjs");
      const file = join(temp, ".output/server/wrangler.staging.ci.json");
      const generate = (value?: string) => execFileSync(process.execPath, [generator], {
        cwd: temp,
        stdio: "pipe",
        env: value === undefined ? env : { ...env, BFF_RESERVATIONS_ENABLED: value },
      });
      const verify = (expected: string, mode = "private", email = "false", cutoff = "", cron = "false") => spawnSync(process.execPath, ["-e", verifier], {
        cwd: temp,
        encoding: "utf8",
        env: { ...env, EXPECTED_STAGING_MODE: mode, EXPECTED_RESERVATIONS_ENABLED: expected,
          EXPECTED_BAG_IMAGES_ENABLED: "true", EXPECTED_EMAIL_ENABLED: email,
          EXPECTED_EMAIL_NOT_BEFORE: cutoff, EXPECTED_EMAIL_CRON: cron },
      });

      generate();
      expect(JSON.parse(readFileSync(file, "utf8")).vars.BFF_RESERVATIONS_ENABLED).toBe("false");
      expect(verify("false").status).toBe(0);
      expect(verify("true").status).toBe(1);
      generate("true");
      const enabled = JSON.parse(readFileSync(file, "utf8"));
      expect(enabled.vars).toMatchObject({
        BFF_RESERVATIONS_ENABLED: "true", BFF_BAG_IMAGES_ENABLED: "true",
        BFF_LOYALTY_ENABLED: "false", BFF_RESERVATION_EMAIL_ENABLED: "false",
      });
      expect(enabled.triggers).toBeUndefined();
      expect(verify("true").status).toBe(0);
      expect(verify("false").status).toBe(1);
      expect(() => generate("yes")).toThrow(/BFF_RESERVATIONS_ENABLED must be true or false/);
      enabled.vars.BFF_RESERVATIONS_ENABLED = "yes";
      writeFileSync(file, JSON.stringify(enabled));
      expect(verify("yes").status).toBe(1);
      const generateBeta = (extra: Record<string, string> = {}) =>
        execFileSync(process.execPath, [generator], {
          cwd: temp, stdio: "pipe", env: { ...env, STAGING_MODE: "public_beta", ...extra },
        });
      generateBeta();
      expect(verify("false", "public_beta").status).toBe(0);
      expect(verify("false", "private").status).toBe(1);
      const beta = JSON.parse(readFileSync(file, "utf8"));
      expect(beta).toMatchObject({ workers_dev: false, preview_urls: false, vars: {
        BFF_BAG_IMAGES_ENABLED: "true", BFF_LOYALTY_ENABLED: "false", BFF_RESERVATION_EMAIL_ENABLED: "false",
      } });
      beta.preview_urls = true;
      writeFileSync(file, JSON.stringify(beta));
      expect(verify("false", "public_beta").status).toBe(1);
      beta.preview_urls = false;
      beta.vars.BFF_RESERVATIONS_ENABLED = "true";
      writeFileSync(file, JSON.stringify(beta));
      expect(verify("true", "public_beta").status).toBe(0);
      expect(verify("false", "public_beta").status).toBe(1);
      expect(() => generateBeta({ BFF_RESERVATIONS_ENABLED: "true" })).toThrow(/closed reservation intake/);
      generateBeta({ BFF_RESERVATIONS_ENABLED: "true", ALLOW_PUBLIC_BETA_RESERVATIONS: "true" });
      expect(verify("true", "public_beta").status).toBe(0);
      expect(() => generateBeta({ STAGING_MODE: "unknown" })).toThrow(/STAGING_MODE/);
      const cutoff = "2026-12-02T03:00:00Z";
      const email = { RESERVATION_EMAIL_ENABLED: "true", RESERVATION_EMAIL_NOT_BEFORE: cutoff };
      generateBeta(email);
      expect(verify("false", "public_beta", "true", cutoff).status).toBe(0);
      expect(verify("false", "public_beta", "true", cutoff, "true").status).toBe(1);
      generateBeta({ ...email, RESERVATION_EMAIL_CRON: "true" });
      expect(verify("false", "public_beta", "true", cutoff, "true").status).toBe(0);
      expect(verify("false", "public_beta", "true", "2026-12-02T04:00:00Z", "true").status).toBe(1);
      expect(() => generateBeta({ RESERVATION_EMAIL_CRON: "true" })).toThrow(/email release profile/);
      expect(() => generateBeta({ ...email, RESERVATION_EMAIL_NOT_BEFORE: "2026-02-30T03:00:00Z" })).toThrow();
      enabled.vars.BFF_RESERVATIONS_ENABLED = "true";
      enabled.vars.BFF_APP_ENV = "production";
      writeFileSync(file, JSON.stringify(enabled));
      expect(verify("true").status).toBe(1);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });

  it("validates a real Cloudflare Nitro build archive containing [...].mjs chunks", () => {
    const repoRoot = resolve(__dirname, "../..");
    const outputDir = resolve(repoRoot, ".output");
    if (!existsSync(resolve(outputDir, "server", "index.mjs"))) {
      const npmBin = process.platform === "win32" ? "npm.cmd" : "npm";
      execFileSync(npmBin, ["run", "build"], {
        cwd: repoRoot,
        shell: process.platform === "win32",
        env: { ...process.env, NITRO_PRESET: "cloudflare_module" },
      });
    }
    if (!existsSync(resolve(outputDir, "server", "wrangler.staging.ci.json"))) {
      execFileSync("node", ["scripts/ci/generate-staging-wrangler.mjs"], { cwd: repoRoot });
    }
    expect(existsSync(resolve(outputDir, "server", "index.mjs"))).toBe(true);

    const workDir = mkdtempSync(join(tmpdir(), "vnvh-real-cf-archive-"));
    try {
      const archivePath = join(workDir, "real-bundle.tar.gz");
      execFileSync("tar", ["-czf", archivePath, "-C", outputDir, "."]);
      const pathsListing = execFileSync("tar", ["-tzf", archivePath], { encoding: "utf8" });
      const verboseListing = execFileSync("tar", ["-tvzf", archivePath], { encoding: "utf8" });

      expect(pathsListing).toMatch(/\[\.\.\.\]\.mjs/);
      const result = validateTarArchiveListings(pathsListing, verboseListing);
      expect(result.hasServerEntry).toBe(true);
      expect(result.hasWranglerConfig).toBe(true);
      expect(result.hasPublicDir).toBe(true);
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
  }, 120_000);
});

describe("Public Beta exposure verification", () => {
  const options = {
    mode: "public_beta", phase: "after", accountId: "a".repeat(32), token: "fixture",
  };
  const canonical = "https://staging.vuangonvuahoi.id.vn";
  function publicResponses(overrides: Record<string, () => Response> = {}) {
    const responses: Record<string, () => Response> = {
      "/subdomain": () => Response.json({ success: true, result: { enabled: false, previews_enabled: false } }),
      "/schedules": () => Response.json({ success: true, result: { schedules: [] } }),
      "alternate": () => new Response(null, { status: 404 }),
      "/": () => new Response("<html>", { headers: { "content-type": "text/html" } }),
      "/api/v2/auth/session": () => Response.json({ authenticated: false, csrfToken: "a".repeat(43) }, {
        headers: { "Set-Cookie": "__Host-cbt-csrf=" + "a".repeat(43) + "; Path=/; Secure; HttpOnly; SameSite=Lax" },
      }),
      "/api/v2/catalog/stores": () => Response.json({ items: [] }),
      "/api/v2/catalog/bags": () => Response.json({ items: [] }),
      "/api/v2/me/profile": () => Response.json({ error: { code: "UNAUTHENTICATED" } }, { status: 401 }),
      "/api/v2/me/reservations": () => Response.json({ error: { code: "NOT_FOUND" } }, { status: 404 }),
      ...overrides,
    };
    return async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const headers = new Headers(init?.headers);
      expect(init?.redirect).toBe("manual");
      expect(headers.has("Authorization")).toBe(url.hostname === "api.cloudflare.com");
      const key = url.hostname === "api.cloudflare.com" ? "/" + url.pathname.split("/").at(-1) :
        url.origin === canonical ? url.pathname : "alternate";
      const resolveResponse = responses[key];
      if (!resolveResponse) throw new Error("Unexpected fixture request: " + key);
      return resolveResponse();
    };
  }

  it("preserves exact Access checks for both private hosts", async () => {
    const gate = "https://tight-glitter-478c.cloudflareaccess.com/cdn-cgi/access/login/fixture";
    const checked: string[] = [];
    const request = async (input: RequestInfo | URL) => {
      checked.push(String(input));
      return Response.redirect(gate, 302);
    };
    await expect(verifyStagingExposure({ ...options, mode: "private", request })).resolves.toBeUndefined();
    expect(checked).toEqual([canonical, "https://vnvh-staging.namhair14.workers.dev"]);
    await expect(verifyStagingExposure({
      ...options, mode: "private", request: async () => Response.redirect("https://example.test", 302),
    })).rejects.toThrow("Expected private Cloudflare Access");
  });

  it("checks anonymous public catalog, secure cookies and closed Reservations", async () => {
    await expect(verifyStagingExposure({ ...options, request: publicResponses() })).resolves.toBeUndefined();
    await expect(verifyStagingExposure({ ...options, request: publicResponses({
      "/api/v2/me/reservations": () => Response.json({ items: [] }),
    }) })).rejects.toThrow("Public Beta access verification failed");
    await expect(verifyStagingExposure({ ...options, request: publicResponses({
      "/api/v2/auth/session": () => Response.json({ authenticated: false, csrfToken: "a".repeat(43) }, {
        headers: { "Set-Cookie": "__Host-cbt-csrf=" + "a".repeat(43) + "; Path=/; HttpOnly; SameSite=Lax" },
      }),
    }) })).rejects.toThrow("secure CSRF cookie");
  });

  it("accepts only the approved hosted email schedule when explicitly selected", async () => {
    const valid = publicResponses({
      "/schedules": () => Response.json({ success: true, result: { schedules: [{ cron: "*/2 * * * *" }] } }),
    });
    await expect(verifyStagingExposure({ ...options, emailCron: "true", request: valid })).resolves.toBeUndefined();
    await expect(verifyStagingExposure({ ...options, emailCron: "true", request: publicResponses() })).rejects.toThrow("Cron");
    await expect(verifyStagingExposure({ ...options, request: valid })).rejects.toThrow("Cron");
  });

  it("stops before traffic changes on an exposed preview, Cron, alternate response or Access challenge", async () => {
    const checks: [string, () => Response, string][] = [
      ["/subdomain", () => Response.json({ success: true, result: { enabled: false, previews_enabled: true } }), "preview URLs"],
      ["/schedules", () => Response.json({ success: true, result: { schedules: [{ cron: "* * * * *" }] } }), "Cron"],
      ["alternate", () => new Response("application"), "workers.dev response"],
      ["/", () => Response.redirect("https://example.test", 302), "public HTTPS"],
    ];
    for (const [key, response, expected] of checks) {
      await expect(verifyStagingExposure({
        ...options, phase: "before", request: publicResponses({ [key]: response }),
      })).rejects.toThrow(expected);
    }
  });
});

describe("Public Beta active deployment baseline verification", () => {
  const mkDeployment = (id: string, createdOn: string, versionId: string, percentage = 100) => ({
    id,
    created_on: createdOn,
    versions: [{ version_id: versionId, percentage }],
  });
  const oldVer = "11111111-1111-4111-8111-111111111111";
  const midVer = "22222222-2222-4222-8222-222222222222";
  const newVer = "9098a5db-97a5-4c78-9b74-7df5c6fc9d1c";
  const sha = "7ac2b42e4a0cf4077a503fe7f0f2aa7b8c9cea9f";

  it("selects the latest deployment across ascending, descending, unordered lists and status objects", () => {
    const oldest = mkDeployment("dep-old", "2026-12-01T00:00:00Z", oldVer);
    const middle = mkDeployment("dep-mid", "2026-12-01T12:00:00Z", midVer);
    const newest = mkDeployment("dep-new", "2026-12-02T03:00:00Z", newVer);

    expect(selectActiveDeploymentVersion([oldest, middle, newest])).toMatchObject({
      deploymentId: "dep-new",
      versionId: newVer,
    });
    expect(selectActiveDeploymentVersion([newest, middle, oldest])).toMatchObject({
      deploymentId: "dep-new",
      versionId: newVer,
    });
    expect(selectActiveDeploymentVersion([middle, newest, oldest])).toMatchObject({
      deploymentId: "dep-new",
      versionId: newVer,
    });
    expect(selectActiveDeploymentVersion(newest)).toMatchObject({
      deploymentId: "dep-new",
      versionId: newVer,
    });
  });

  it("fails closed on empty, invalid-timestamp, ambiguous-latest, and split-traffic deployments", () => {
    expect(() => selectActiveDeploymentVersion([])).toThrow(/at least one/);
    expect(() =>
      selectActiveDeploymentVersion([mkDeployment("dep-bad", "not-a-timestamp", newVer)]),
    ).toThrow(/created_on/);
    expect(() =>
      selectActiveDeploymentVersion([
        mkDeployment("dep-a", "2026-12-02T03:00:00Z", oldVer),
        mkDeployment("dep-b", "2026-12-02T03:00:00Z", newVer),
      ]),
    ).toThrow(/Ambiguous/);
    expect(() =>
      selectActiveDeploymentVersion({
        id: "dep-split",
        created_on: "2026-12-02T03:00:00Z",
        versions: [
          { version_id: oldVer, percentage: 50 },
          { version_id: newVer, percentage: 50 },
        ],
      }),
    ).toThrow(/single active/);
    expect(() =>
      selectActiveDeploymentVersion(mkDeployment("dep-partial", "2026-12-02T03:00:00Z", newVer, 90)),
    ).toThrow(/100% traffic/);
  });

  it("enforces all baseline predicates and logs sanitized failed predicate names without secrets", () => {
    const validVersion = {
      annotations: { "workers/tag": sha },
      resources: {
        bindings: [
          { type: "plain_text", name: "BFF_APP_ENV", text: "staging" },
          { type: "plain_text", name: "BFF_APP_ORIGIN", text: "https://staging.vuangonvuahoi.id.vn" },
          { type: "plain_text", name: "BFF_SUPABASE_PROJECT_REF", text: "hcwojuuunylyevedibsw" },
          { type: "plain_text", name: "BFF_SUPABASE_URL", text: "https://hcwojuuunylyevedibsw.supabase.co" },
          { type: "plain_text", name: "BFF_RESERVATIONS_ENABLED", text: "false" },
          { type: "plain_text", name: "BFF_RESERVATION_EMAIL_ENABLED", text: "false" },
          { type: "plain_text", name: "BFF_LOYALTY_ENABLED", text: "false" },
          { type: "plain_text", name: "BFF_BAG_IMAGES_ENABLED", text: "true" },
          { type: "secret_text", name: "BFF_BAG_IMAGE_SUPABASE_SECRET_KEY", text: "SUPER_SECRET_DO_NOT_LOG" },
        ],
      },
    };

    expect(
      verifyBaselineVersion({
        version: validVersion,
        baselineSha: sha,
        expectedBagImagesEnabled: "true",
        deploymentId: "dep-new",
        versionId: newVer,
      }),
    ).toEqual({
      deploymentId: "dep-new",
      versionId: newVer,
      workersTag: sha,
      failedPredicates: [],
    });

    const badVersion = {
      annotations: { "workers/tag": "0".repeat(40) },
      resources: {
        bindings: [
          { type: "plain_text", name: "BFF_APP_ENV", text: "staging" },
          { type: "plain_text", name: "BFF_APP_ORIGIN", text: "https://staging.vuangonvuahoi.id.vn" },
          { type: "plain_text", name: "BFF_SUPABASE_PROJECT_REF", text: "hcwojuuunylyevedibsw" },
          { type: "plain_text", name: "BFF_SUPABASE_URL", text: "https://hcwojuuunylyevedibsw.supabase.co" },
          { type: "plain_text", name: "BFF_RESERVATIONS_ENABLED", text: "false" },
          { type: "plain_text", name: "BFF_RESERVATION_EMAIL_ENABLED", text: "false" },
          { type: "plain_text", name: "BFF_LOYALTY_ENABLED", text: "true" },
          { type: "plain_text", name: "BFF_BAG_IMAGES_ENABLED", text: "true" },
          { type: "secret_text", name: "OTHER_SECRET", text: "TOP_SECRET_VALUE_999" },
        ],
      },
    };

    let caught = "";
    try {
      verifyBaselineVersion({
        version: badVersion,
        baselineSha: sha,
        expectedBagImagesEnabled: "true",
        deploymentId: "dep-new",
        versionId: newVer,
      });
    } catch (error) {
      caught = error instanceof Error ? error.message : String(error);
    }
    expect(caught).toContain("deploymentId=dep-new");
    expect(caught).toContain(`versionId=${newVer}`);
    expect(caught).toContain('failedPredicates=["workers/tag","BFF_LOYALTY_ENABLED","BFF_BAG_IMAGE_SUPABASE_SECRET_KEY"]');
    expect(caught).not.toContain("TOP_SECRET_VALUE_999");
  });
});
