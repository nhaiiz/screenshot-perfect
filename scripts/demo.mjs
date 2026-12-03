import { spawn } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const VITE_HOST = "127.0.0.1";
const VITE_PORT = Number(process.env.FIXTURE_TARGET_PORT || 4173);
const DEMO_PORT = Number(process.env.FIXTURE_LISTEN_PORT || 4174);

const SENSITIVE_OR_HOSTED_ENV_KEYS = [
  "VITE_SUPABASE_URL",
  "VITE_SUPABASE_ANON_KEY",
  "VITE_SUPABASE_PROJECT_REF",
  "VITE_POSTHOG_KEY",
  "VITE_POSTHOG_HOST",
  "VITE_APP_ENV",
  "VITE_ANALYTICS_ENV",
  "VITE_VIETQR_BANK",
  "VITE_VIETQR_ACCOUNT",
  "VITE_VIETQR_NAME",
  "BFF_APP_ENV",
  "BFF_APP_ORIGIN",
  "BFF_SUPABASE_URL",
  "BFF_SUPABASE_PROJECT_REF",
  "BFF_SUPABASE_PUBLISHABLE_KEY",
  "BFF_SESSION_KEY",
  "BFF_TARGET_POLICY",
  "SUPABASE_URL",
  "SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "CLOUDFLARE_API_TOKEN",
];

function createIsolatedDemoEnv() {
  const env = { ...process.env };
  for (const key of SENSITIVE_OR_HOSTED_ENV_KEYS) {
    delete env[key];
  }
  env.VITE_DEMO_MODE = "true";
  env.VITE_APP_ENV = "demo";
  env.DEMO_ISOLATED = "1";
  env.FIXTURE_TARGET_PORT = String(VITE_PORT);
  env.FIXTURE_LISTEN_PORT = String(DEMO_PORT);
  return env;
}

function checkPortAvailable(host, port) {
  return new Promise((resolve) => {
    const tester = net.createServer();
    tester.once("error", () => resolve(false));
    tester.once("listening", () => {
      tester.close(() => resolve(true));
    });
    tester.listen(port, host);
  });
}

async function waitForReady(url, timeoutMs = 45000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Retry until ready
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function terminateChild(proc) {
  if (!proc || proc.killed || proc.exitCode !== null) return;
  try {
    if (process.platform === "win32" && proc.pid) {
      spawn("taskkill", ["/pid", String(proc.pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      proc.kill("SIGTERM");
    }
  } catch {
    // Ignore cleanup errors
  }
}

async function main() {
  const viteFree = await checkPortAvailable(VITE_HOST, VITE_PORT);
  if (!viteFree) {
    console.error(
      `[vnvh-demo] Port ${VITE_HOST}:${VITE_PORT} is already in use. Stop the conflicting process or set FIXTURE_TARGET_PORT.`
    );
    process.exit(1);
  }

  const demoFree = await checkPortAvailable(VITE_HOST, DEMO_PORT);
  if (!demoFree) {
    console.error(
      `[vnvh-demo] Port ${VITE_HOST}:${DEMO_PORT} is already in use. Stop the conflicting process or set FIXTURE_LISTEN_PORT.`
    );
    process.exit(1);
  }

  const env = createIsolatedDemoEnv();
  const viteBin = path.join(rootDir, "node_modules", "vite", "bin", "vite.js");
  const fixtureScript = path.join(rootDir, "scripts", "local-dev-fixtures.mjs");

  const viteProc = spawn(
    process.execPath,
    [viteBin, "dev", "--host", VITE_HOST, "--port", String(VITE_PORT), "--strictPort"],
    { cwd: rootDir, env, stdio: "inherit" }
  );

  const fixtureProc = spawn(process.execPath, [fixtureScript], {
    cwd: rootDir,
    env,
    stdio: "inherit",
  });

  let shuttingDown = false;
  const shutdown = (code = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    terminateChild(fixtureProc);
    terminateChild(viteProc);
    process.exit(code);
  };

  process.on("SIGINT", () => shutdown(0));
  process.on("SIGTERM", () => shutdown(0));
  process.on("SIGHUP", () => shutdown(0));
  process.on("exit", () => {
    terminateChild(fixtureProc);
    terminateChild(viteProc);
  });

  viteProc.on("exit", (code) => {
    if (!shuttingDown) {
      console.error(`[vnvh-demo] Vite server exited unexpectedly (code=${code ?? "null"}).`);
      shutdown(code && code !== 0 ? code : 1);
    }
  });

  fixtureProc.on("exit", (code) => {
    if (!shuttingDown) {
      console.error(`[vnvh-demo] Fixture server exited unexpectedly (code=${code ?? "null"}).`);
      shutdown(code && code !== 0 ? code : 1);
    }
  });

  try {
    await waitForReady(`http://${VITE_HOST}:${VITE_PORT}/`);
    await waitForReady(`http://${VITE_HOST}:${DEMO_PORT}/api/v2/catalog/bags`);
  } catch (err) {
    console.error(`[vnvh-demo] Startup failed: ${err instanceof Error ? err.message : String(err)}`);
    shutdown(1);
    return;
  }

  console.log("");
  console.log("=================================================================");
  console.log("  Vừa Ngon Vừa Hời — Isolated Local Demo Ready");
  console.log(`  URL:        http://${VITE_HOST}:${DEMO_PORT}`);
  console.log("  Demo Login: Email bất kỳ (vd: demo@example.com) + OTP 123456");
  console.log("  Admin Demo: http://127.0.0.1:" + DEMO_PORT + "/admin");
  console.log("  Isolation:  Loopback-only, no .env, zero external requests");
  console.log("  Stop:       Press Ctrl+C to stop both servers cleanly");
  console.log("=================================================================");
  console.log("");
}

main();
