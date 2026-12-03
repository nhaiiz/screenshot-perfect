import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const VITE_HOST = "127.0.0.1";
const VITE_PORT = Number(process.env.FIXTURE_TARGET_PORT || 4173);
const DEMO_PORT = Number(process.env.FIXTURE_LISTEN_PORT || 4174);

export const SENSITIVE_ENV_PREFIXES = [
  "VITE_",
  "BFF_",
  "SUPABASE_",
  "POSTHOG_",
  "CLOUDFLARE_",
  "WRANGLER_",
  "RESEND_",
  "SMTP_",
  "EMAIL_",
  "VIETQR_",
  "LOVABLE_",
  "DATABASE_",
  "POSTGRES_",
  "PG",
  "NITRO_",
];

export function createIsolatedDemoEnv(
  sourceEnv = process.env,
  {
    emptyEnvDir = "",
    vitePort = VITE_PORT,
    demoPort = DEMO_PORT,
  } = {}
) {
  const env = {};
  for (const [key, value] of Object.entries(sourceEnv)) {
    if (value === undefined) continue;
    const upperKey = key.toUpperCase();
    const isSensitive = SENSITIVE_ENV_PREFIXES.some((prefix) => upperKey.startsWith(prefix));
    if (!isSensitive) {
      env[key] = value;
    }
  }

  env.VITE_DEMO_MODE = "true";
  env.VITE_APP_ENV = "demo";
  env.DEMO_ISOLATED = "1";
  env.FIXTURE_TARGET_PORT = String(vitePort);
  env.FIXTURE_LISTEN_PORT = String(demoPort);
  if (emptyEnvDir) {
    env.DEMO_VITE_ENV_DIR = emptyEnvDir;
  }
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

  const emptyEnvDir = fs.mkdtempSync(path.join(os.tmpdir(), "vnvh-demo-env-"));
  const env = createIsolatedDemoEnv(process.env, { emptyEnvDir });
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
  const cleanupTempDir = () => {
    try {
      fs.rmSync(emptyEnvDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup error
    }
  };

  const shutdown = (code = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    terminateChild(fixtureProc);
    terminateChild(viteProc);
    cleanupTempDir();
    process.exit(code);
  };

  process.on("SIGINT", () => shutdown(0));
  process.on("SIGTERM", () => shutdown(0));
  process.on("SIGHUP", () => shutdown(0));
  process.on("exit", () => {
    terminateChild(fixtureProc);
    terminateChild(viteProc);
    cleanupTempDir();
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
    await waitForReady(`http://${VITE_HOST}:${DEMO_PORT}/api/v2/demo/status`);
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
  console.log(`  Admin Demo: http://${VITE_HOST}:${DEMO_PORT}/admin`);
  console.log("  Isolation:  Loopback-only, .env ignored, fail-closed APIs");
  console.log("  Stop:       Press Ctrl+C to stop both servers cleanly");
  console.log("=================================================================");
  console.log("");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
