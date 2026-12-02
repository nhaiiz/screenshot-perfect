import { definePlugin } from "nitro";
import { dispatchReservationConfirmations } from "./api-v2/reservation-email";

export default definePlugin((app) => {
  app.hooks.hook("cloudflare:scheduled", async (ctx) => {
    const { env, event } = ctx as { env?: unknown; event?: { cron?: unknown } };
    if (typeof event?.cron === "string" && event.cron !== "*/2 * * * *") return;
    if (!env || typeof env !== "object") return;
    try {
      await dispatchReservationConfirmations(
        env as Readonly<Record<string, unknown>>,
        (url, init) => globalThis.fetch(url, init),
      );
    } catch {
      // Never log the provider response, recipient, validation details, or credentials.
      console.warn("[reservation email] Dispatch failed", { code: "EMAIL_UNAVAILABLE" });
    }
  });
});
