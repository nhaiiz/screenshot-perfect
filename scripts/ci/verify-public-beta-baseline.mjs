import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const uuidRe = /^[0-9a-f-]{36}$/;

export function selectActiveDeploymentVersion(input) {
  let selected;
  if (Array.isArray(input)) {
    if (input.length === 0) {
      throw new Error("Expected at least one Worker deployment");
    }
    const dated = input.map((item) => {
      const createdOn = item?.created_on;
      const ts = typeof createdOn === "string" ? Date.parse(createdOn) : Number.NaN;
      if (!Number.isFinite(ts) || typeof item?.id !== "string" || item.id.length === 0) {
        throw new Error("Deployment metadata missing valid id or created_on timestamp");
      }
      return { item, ts };
    });
    dated.sort((a, b) => b.ts - a.ts);
    const maxTs = dated[0].ts;
    const latestCandidates = dated.filter((entry) => entry.ts === maxTs);
    if (latestCandidates.length > 1) {
      throw new Error("Ambiguous latest Worker deployment timestamp");
    }
    selected = dated[0].item;
  } else if (input && typeof input === "object") {
    const ts = typeof input.created_on === "string" ? Date.parse(input.created_on) : Number.NaN;
    if (!Number.isFinite(ts) || typeof input.id !== "string" || input.id.length === 0) {
      throw new Error("Deployment metadata missing valid id or created_on timestamp");
    }
    selected = input;
  } else {
    throw new Error("Invalid Worker deployment payload");
  }

  const active = selected.versions;
  if (!Array.isArray(active) || active.length !== 1) {
    throw new Error("Expected a single active Worker version");
  }
  const [entry] = active;
  if (entry?.percentage !== 100 || !uuidRe.test(entry?.version_id ?? "")) {
    throw new Error("Expected single active Worker version at 100% traffic");
  }
  return {
    deploymentId: selected.id,
    versionId: entry.version_id,
    createdOn: selected.created_on,
  };
}

export function verifyBaselineVersion({
  version,
  baselineSha,
  expectedBagImagesEnabled,
  deploymentId = "unknown",
  versionId = "unknown",
}) {
  if (!["true", "false"].includes(expectedBagImagesEnabled ?? "")) {
    throw new Error("EXPECTED_BAG_IMAGES_ENABLED must be true or false");
  }
  const bindings = Array.isArray(version?.resources?.bindings) ? version.resources.bindings : null;
  if (!bindings) {
    throw new Error("Worker version payload missing bindings");
  }
  const vars = Object.fromEntries(
    bindings
      .filter((binding) => binding?.type === "plain_text" && typeof binding?.name === "string")
      .map((binding) => [binding.name, binding.text]),
  );
  const workersTag = version?.annotations?.["workers/tag"] ?? "<missing>";

  const checks = [
    ["workers/tag", workersTag === baselineSha],
    ["BFF_APP_ENV", vars.BFF_APP_ENV === "staging"],
    ["BFF_APP_ORIGIN", vars.BFF_APP_ORIGIN === "https://staging.vuangonvuahoi.id.vn"],
    ["BFF_SUPABASE_PROJECT_REF", vars.BFF_SUPABASE_PROJECT_REF === "hcwojuuunylyevedibsw"],
    ["BFF_SUPABASE_URL", vars.BFF_SUPABASE_URL === "https://hcwojuuunylyevedibsw.supabase.co"],
    ["BFF_RESERVATIONS_ENABLED", ["false", "true"].includes(vars.BFF_RESERVATIONS_ENABLED)],
    ["BFF_RESERVATION_EMAIL_ENABLED", ["false", "true"].includes(vars.BFF_RESERVATION_EMAIL_ENABLED)],
    ["BFF_LOYALTY_ENABLED", [undefined, "false"].includes(vars.BFF_LOYALTY_ENABLED)],
    ["BFF_BAG_IMAGES_ENABLED", (vars.BFF_BAG_IMAGES_ENABLED ?? "false") === expectedBagImagesEnabled],
    [
      "BFF_BAG_IMAGE_SUPABASE_SECRET_KEY",
      vars.BFF_BAG_IMAGES_ENABLED !== "true" ||
        bindings.some(
          (binding) => binding?.type === "secret_text" && binding?.name === "BFF_BAG_IMAGE_SUPABASE_SECRET_KEY",
        ),
    ],
  ];

  const failedPredicates = checks.filter(([, ok]) => !ok).map(([name]) => name);
  const summary = {
    deploymentId,
    versionId,
    workersTag,
    failedPredicates,
  };

  if (failedPredicates.length > 0) {
    throw new Error(
      `Public Beta baseline verification failed: deploymentId=${deploymentId} versionId=${versionId} workersTag=${workersTag} failedPredicates=${JSON.stringify(failedPredicates)}`,
    );
  }
  return summary;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const mode = process.argv[2];
  const stdin = readFileSync(0, "utf8");
  if (mode === "select") {
    const parsed = JSON.parse(stdin);
    const selected = selectActiveDeploymentVersion(parsed);
    process.stdout.write(`${selected.deploymentId} ${selected.versionId}`);
  } else if (mode === "verify") {
    const deploymentId = process.argv[3] || "unknown";
    const versionId = process.argv[4] || "unknown";
    const version = JSON.parse(stdin);
    const result = verifyBaselineVersion({
      version,
      baselineSha: process.env.BASELINE_SHA,
      expectedBagImagesEnabled: process.env.EXPECTED_BAG_IMAGES_ENABLED,
      deploymentId,
      versionId,
    });
    console.log(
      `Verified Public Beta baseline: deploymentId=${result.deploymentId} versionId=${result.versionId} workersTag=${result.workersTag}`,
    );
  } else {
    console.error("Usage: verify-public-beta-baseline.mjs <select|verify>");
    process.exitCode = 1;
  }
}
