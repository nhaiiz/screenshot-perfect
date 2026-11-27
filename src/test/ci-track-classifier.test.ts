import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { classifyFiles } from "../../scripts/ci/classify-changes.mjs";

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

  it("classifies ordinary BFF business logic and routes as Standard Track", () => {
    const result = classifyFiles([
      "src/server/api-v2/catalog.ts",
      "src/routes/explore.tsx",
      "src/lib/marketplace/checkout.ts",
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

  it("enforces deploy workflow credential isolation, SHA immutability, and no input interpolation in run blocks", () => {
    const repoRoot = resolve(__dirname, "../..");
    const ciYaml = readFileSync(resolve(repoRoot, ".github/workflows/ci.yml"), "utf8");
    const deployYaml = readFileSync(
      resolve(repoRoot, ".github/workflows/deploy-staging.yml"),
      "utf8",
    );

    // CI workflow must never touch Cloudflare credentials
    expect(ciYaml).not.toMatch(/CLOUDFLARE_API_TOKEN|CLOUDFLARE_ACCOUNT_ID/);
    expect(ciYaml).toMatch(/permissions:\s*\n\s*contents:\s*read/);

    // Deploy workflow must be manual dispatch only, with validate-and-build isolated from Cloudflare secrets
    expect(deployYaml).toMatch(/workflow_dispatch:/);
    expect(deployYaml).not.toMatch(/\bon:\s*\n\s*(push|pull_request):/);
    expect(deployYaml).toMatch(/validate-and-build:/);
    expect(deployYaml).toMatch(/deploy:\s*\n\s*name:.*\n\s*needs:\s*validate-and-build/);

    const [validateJob] = deployYaml.split(/\n  deploy:/);
    expect(validateJob).not.toMatch(/CLOUDFLARE_API_TOKEN|CLOUDFLARE_ACCOUNT_ID/);
    const deployJob = deployYaml.slice(validateJob!.length);
    expect(deployJob).not.toMatch(/actions\/checkout|bun install|npm run/);

    // Prevent shell injection via direct ${{ inputs.* }} inside run blocks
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
    expect(deployYaml).toMatch(/Playwright Browser Regression \(Isolated Fixtures\)/);
    expect(deployYaml).toMatch(/refs\/heads\/main/);
    expect(deployYaml).not.toMatch(/supabase\s+db\s+push|supabase\s+migration\s+up|psql\s+-f/i);
  });
});
