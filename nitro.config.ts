import { defineConfig } from "nitro/config";

export default defineConfig({
  plugins: ["./src/server/reservation-email-schedule.ts"],
});
