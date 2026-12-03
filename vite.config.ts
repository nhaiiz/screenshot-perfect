// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// Never set ssr.external or resolve.external: the Worker has no runtime module resolution, so
// the build fails. Never add compression (compressPublicAssets, vite-plugin-compression):
// hosting already compresses at the edge.
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import type { Plugin } from "vite";

const isIsolatedDemo = process.env["DEMO_ISOLATED"] === "1";
const demoViteEnvDir = process.env["DEMO_VITE_ENV_DIR"];

function demoApiFailClosedPlugin(): Plugin {
  return {
    name: "vnvh-demo-api-fail-closed",
    configureServer(server) {
      server.middlewares.use("/api", (_req, res) => {
        res.statusCode = 404;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(
          JSON.stringify({
            error: {
              code: "DEMO_API_ROUTE_NOT_FOUND",
              message: "Direct API calls on Vite port are blocked in isolated Demo Mode. Use http://127.0.0.1:4174.",
            },
          })
        );
      });
    },
  };
}

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  ...(isIsolatedDemo
    ? {
        vite: {
          ...(demoViteEnvDir ? { envDir: demoViteEnvDir } : {}),
          plugins: [demoApiFailClosedPlugin()],
        },
      }
    : {}),
});
