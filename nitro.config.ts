import { defineConfig } from "nitro/config";

export default defineConfig({
  plugins: ["./src/server/reservation-email-schedule.ts"],
  rollupConfig: {
    plugins: [
      {
        name: "b01-photon-compiled-module",
        transform(code, id) {
          if (!id.replaceAll("\\", "/").endsWith("/@cf-wasm/photon/dist/workerd.js")) return;
          // Photon supplies its own wasm-bindgen imports. Keep this asset as a
          // compiled module so Nitro does not instantiate it with empty imports.
          return code.replace("./lib/photon_rs_bg.wasm", "./lib/photon_rs_bg.wasm?module");
        },
      },
    ],
  },
});
