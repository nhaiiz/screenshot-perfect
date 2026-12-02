import { pathToFileURL } from "node:url";

const canonical = "https://staging.vuangonvuahoi.id.vn";
const workersDev = "https://vnvh-staging.namhair14.workers.dev";
const accessOrigin = "https://tight-glitter-478c.cloudflareaccess.com";

export async function verifyStagingExposure({
  mode, phase, accountId, token, reservationsEnabled = "false", emailCron = "false", request = globalThis.fetch,
}) {
  if (!["private", "public_beta"].includes(mode) || !["before", "after"].includes(phase) ||
      !["true", "false"].includes(reservationsEnabled) ||
      !["true", "false"].includes(emailCron) || (mode !== "public_beta" && emailCron === "true")) {
    throw new Error("Invalid Staging exposure check");
  }
  const get = (url, headers) => request(url, {
    headers, redirect: "manual", signal: AbortSignal.timeout(12_000),
  });
  if (mode === "private") {
    for (const origin of [canonical, workersDev]) {
      const response = await get(origin);
      const location = response.headers.get("location");
      if (response.status !== 302 || !location?.startsWith(accessOrigin + "/cdn-cgi/access/login/")) {
        throw new Error("Expected private Cloudflare Access redirect from " + origin);
      }
    }
    return;
  }
  if (!/^[a-f0-9]{32}$/.test(accountId ?? "") || !token) {
    throw new Error("Missing Cloudflare read access for Public Beta verification");
  }
  const api = "https://api.cloudflare.com/client/v4/accounts/" + accountId + "/workers/scripts/vnvh-staging";
  const cloudflare = async (suffix) => {
    const response = await get(api + suffix, { Authorization: "Bearer " + token });
    if (!response.ok) throw new Error("Cloudflare configuration read failed: " + suffix);
    const data = await response.json();
    if (data?.success !== true) throw new Error("Cloudflare configuration not verified: " + suffix);
    return data.result;
  };
  const subdomain = await cloudflare("/subdomain");
  if (subdomain?.enabled !== false || subdomain?.previews_enabled !== false) {
    throw new Error("Disable both workers.dev and Worker preview URLs before Public Beta");
  }
  const schedules = await cloudflare("/schedules");
  const expectedSchedules = emailCron === "true" ? ["*/2 * * * *"] : [];
  if (!Array.isArray(schedules?.schedules) ||
      JSON.stringify(schedules.schedules.map((item) => item.cron)) !== JSON.stringify(expectedSchedules)) {
    throw new Error("Unexpected Cron configuration on vnvh-staging");
  }
  const alternate = await get(workersDev);
  if (![403, 404, 410].includes(alternate.status)) {
    throw new Error("Unexpected workers.dev response while alternate routes are disabled");
  }
  const home = await get(canonical);
  if (home.status !== 200 || !home.headers.get("content-type")?.startsWith("text/html")) {
    throw new Error("Expected public HTTPS application HTML at the canonical Staging origin");
  }

  const session = await get(canonical + "/api/v2/auth/session");
  const sessionData = await session.json();
  const cookie = session.headers.getSetCookie().find((value) => value.startsWith("__Host-cbt-csrf="));
  if (session.status !== 200 || sessionData?.authenticated !== false ||
      !/^[A-Za-z0-9_-]{43}$/.test(sessionData?.csrfToken ?? "") ||
      !cookie || cookie.split(";")[0] !== "__Host-cbt-csrf=" + sessionData.csrfToken ||
      !/;\s*Path=\/(?:;|$)/i.test(cookie) || !/;\s*Secure(?:;|$)/i.test(cookie) ||
      !/;\s*HttpOnly(?:;|$)/i.test(cookie) || !/;\s*SameSite=Lax(?:;|$)/i.test(cookie) ||
      /;\s*Domain=/i.test(cookie)) {
    throw new Error("Anonymous session or secure CSRF cookie verification failed");
  }
  if (phase === "before") return;
  for (const path of ["/api/v2/catalog/stores", "/api/v2/catalog/bags"]) {
    const response = await get(canonical + path);
    if (response.status !== 200 || !Array.isArray((await response.json())?.items)) {
      throw new Error("Public catalog verification failed: " + path);
    }
  }
  const expectedReservationsCheck = reservationsEnabled === "true"
    ? ["/api/v2/me/reservations", 401, "UNAUTHENTICATED"]
    : ["/api/v2/me/reservations", 404, "NOT_FOUND"];
  for (const [path, status, code] of [
    ["/api/v2/me/profile", 401, "UNAUTHENTICATED"],
    expectedReservationsCheck,
  ]) {
    const response = await get(canonical + path);
    if (response.status !== status || (await response.json())?.error?.code !== code) {
      throw new Error("Public Beta access verification failed: " + path);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await verifyStagingExposure({
      mode: process.env.STAGING_MODE,
      phase: process.argv[2],
      accountId: process.env.CLOUDFLARE_ACCOUNT_ID,
      token: process.env.CLOUDFLARE_API_TOKEN,
      reservationsEnabled: process.env.EXPECTED_RESERVATIONS_ENABLED ?? "false",
      emailCron: process.env.RESERVATION_EMAIL_CRON ?? "false",
    });
    console.log("Verified Staging exposure: " + process.env.STAGING_MODE + " (" + process.argv[2] + ")");
  } catch {
    // Upstream exception details may contain URL or response metadata. Log no secrets or bodies.
    console.error("Staging exposure verification failed. Check Access, alternate URLs, Cron and protected API responses.");
    process.exitCode = 1;
  }
}
