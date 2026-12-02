import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";

// The operator provides configuration only through stdin. No CLI secrets.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL?.endsWith(".ts") && specifier.startsWith(".") && !/\.[a-z]+$/i.test(specifier)) {
      return nextResolve(specifier + ".ts", context);
    }
    return nextResolve(specifier, context);
  },
});

try {
  const {
    reservationId, recipient, cutoff, sessionKey, publishableKey, databaseKey, resendKey,
  } = JSON.parse(readFileSync(0, "utf8"));
  const projectRef = "hcwojuuunylyevedibsw";
  const upstream = "https://" + projectRef + ".supabase.co";
  const { dispatchReservationConfirmations } = await import("../../src/server/api-v2/reservation-email.ts");
  const result = await dispatchReservationConfirmations({
    BFF_APP_ENV: "staging",
    BFF_APP_ORIGIN: "https://staging.vuangonvuahoi.id.vn",
    BFF_SUPABASE_URL: upstream,
    BFF_SUPABASE_PROJECT_REF: projectRef,
    BFF_SUPABASE_PUBLISHABLE_KEY: publishableKey,
    BFF_SESSION_KEY: sessionKey,
    BFF_TARGET_POLICY: JSON.stringify({
      productionProjectRefs: ["avyotdmwfxwqnjtplxuj"],
      approvedTargets: [{ environment: "staging", origin: upstream, projectRef }],
    }),
    BFF_RESERVATION_EMAIL_ENABLED: "true",
    BFF_RESERVATION_EMAIL_NOT_BEFORE: cutoff,
    BFF_EMAIL_SUPABASE_SECRET_KEY: databaseKey,
    BFF_RESEND_API_KEY: resendKey,
    BFF_RESERVATION_EMAIL_FROM: "reservations@mail.vuangonvuahoi.id.vn",
  }, (url, init) => globalThis.fetch(url, init), { reservationId, recipient });
  if (result !== "sent") throw new Error("Email smoke not confirmed");
  console.log("EMAIL_SMOKE=ACCEPTED_AND_RECORDED");
} catch {
  console.error("EMAIL_SMOKE=STOP; inspect the approved job before any retry");
  process.exitCode = 1;
}
