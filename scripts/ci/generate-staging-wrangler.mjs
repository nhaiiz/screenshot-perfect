import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const outputDir = resolve(process.cwd(), ".output/server");
const targetPath = resolve(outputDir, "wrangler.staging.ci.json");

const bagImagesEnabled = process.env.BFF_BAG_IMAGES_ENABLED ?? "false";
if (bagImagesEnabled !== "true" && bagImagesEnabled !== "false") {
  throw new Error("BFF_BAG_IMAGES_ENABLED must be true or false");
}

const reservationsEnabled = process.env.BFF_RESERVATIONS_ENABLED ?? "false";
if (reservationsEnabled !== "true" && reservationsEnabled !== "false") {
  throw new Error("BFF_RESERVATIONS_ENABLED must be true or false");
}

const mode = process.env.STAGING_MODE ?? "private";
if (!["private", "public_beta"].includes(mode)) {
  throw new Error("STAGING_MODE must be private or public_beta");
}
const allowPublicBetaReservations = process.env.ALLOW_PUBLIC_BETA_RESERVATIONS === "true";
if (mode === "public_beta" && reservationsEnabled !== "false" && !allowPublicBetaReservations) {
  throw new Error("Public Beta deployment requires closed reservation intake");
}

const email = process.env.RESERVATION_EMAIL_ENABLED ?? "false";
const emailCron = process.env.RESERVATION_EMAIL_CRON ?? "false";
const emailNotBefore = process.env.RESERVATION_EMAIL_NOT_BEFORE ?? "";
const utcTimestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
if (![email, emailCron].every((value) => ["false", "true"].includes(value)) ||
    (email === "true" && (mode !== "public_beta" || !utcTimestamp.test(emailNotBefore) ||
      new Date(emailNotBefore).toISOString() !== emailNotBefore.replace("Z", ".000Z"))) ||
    (email === "false" && (emailCron !== "false" || emailNotBefore))) {
  throw new Error("Invalid reservation email release profile");
}

const config = {
  compatibility_date: "2026-11-24",
  main: "index.mjs",
  assets: {
    binding: "ASSETS",
    directory: "../public",
  },
  name: "vnvh-staging",
  workers_dev: mode === "private",
  ...(mode === "public_beta" ? { preview_urls: false } : {}),
  routes: [{ pattern: "staging.vuangonvuahoi.id.vn", custom_domain: true }],
  compatibility_flags: ["nodejs_compat"],
  no_bundle: true,
  ...(emailCron === "true" ? { triggers: { crons: ["*/2 * * * *"] } } : {}),
  rules: [
    {
      type: "ESModule",
      globs: ["**/*.mjs", "**/*.js"],
    },
  ],
  vars: {
    BFF_APP_ENV: "staging",
    BFF_APP_ORIGIN: "https://staging.vuangonvuahoi.id.vn",
    BFF_SUPABASE_URL: "https://hcwojuuunylyevedibsw.supabase.co",
    BFF_SUPABASE_PROJECT_REF: "hcwojuuunylyevedibsw",
    BFF_COOKIE_SECURE: "true",
    BFF_CUSTOMER_AUTH_ENABLED: "true",
    BFF_AUTHORIZATION_RPC_ENABLED: "true",
    BFF_ADMIN_LITE_ENABLED: "true",
    BFF_PICKUP_ENABLED: "true",
    BFF_BAG_IMAGES_ENABLED: bagImagesEnabled,
    BFF_RESERVATIONS_ENABLED: reservationsEnabled,
    BFF_RESERVATION_EMAIL_ENABLED: email,
    ...(email === "true" ? { BFF_RESERVATION_EMAIL_NOT_BEFORE: emailNotBefore } : {}),
    BFF_LOYALTY_ENABLED: "false",
    BFF_TARGET_POLICY: JSON.stringify({
      productionProjectRefs: ["avyotdmwfxwqnjtplxuj"],
      approvedTargets: [
        {
          environment: "staging",
          origin: "https://hcwojuuunylyevedibsw.supabase.co",
          projectRef: "hcwojuuunylyevedibsw",
        },
      ],
    }),
  },
};

mkdirSync(outputDir, { recursive: true });
writeFileSync(targetPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
console.log(`Generated ${targetPath}`);
