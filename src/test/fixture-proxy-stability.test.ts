import { spawn, type ChildProcess } from "node:child_process";
import http from "node:http";
import net from "node:net";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

function getFreePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolvePort(port)));
    });
    srv.on("error", reject);
  });
}

async function waitForProxy(port: number, child: ChildProcess, timeoutMs = 10_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (child.exitCode !== null) {
      throw new Error(`Fixture proxy exited early with code ${child.exitCode}`);
    }
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/v2/catalog/bags`);
      if (res.ok) return;
    } catch {
      // retry until listening
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("Fixture proxy did not become ready in time");
}

describe("Fixture proxy stability under abrupt disconnects", () => {
  const children: ChildProcess[] = [];
  const servers: http.Server[] = [];

  afterEach(async () => {
    for (const child of children.splice(0)) {
      if (child.exitCode === null) child.kill("SIGTERM");
    }
    for (const srv of servers.splice(0)) {
      srv.closeAllConnections?.();
      await new Promise<void>((resolveClose) => srv.close(() => resolveClose()));
    }
  });

  it("survives abrupt WebSocket ECONNRESET and HTTP mid-stream disconnects without crashing or leaking", async () => {
    const targetPort = await getFreePort();
    const listenPort = await getFreePort();
    let upstreamUpgradeClosed = false;

    const upstream = http.createServer((req, res) => {
      if (req.url === "/slow") {
        res.writeHead(200, { "content-type": "text/plain" });
        res.write("chunk-1\n");
        const timer = setTimeout(() => {
          if (!res.destroyed && !res.writableEnded) res.end("chunk-2\n");
        }, 2_000);
        res.on("close", () => clearTimeout(timer));
        return;
      }
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("ok");
    });

    upstream.on("upgrade", (_req, socket) => {
      socket.resume();
      socket.on("end", () => socket.end());
      socket.on("error", () => {
        // expected when proxy tears down upstream socket
      });
      socket.on("close", () => {
        upstreamUpgradeClosed = true;
      });
      socket.write(
        "HTTP/1.1 101 Switching Protocols\r\n" +
          "Upgrade: websocket\r\n" +
          "Connection: Upgrade\r\n\r\n",
      );
    });

    await new Promise<void>((resolveListen) => upstream.listen(targetPort, "127.0.0.1", resolveListen));
    servers.push(upstream);

    const scriptPath = resolve(__dirname, "../../scripts/local-dev-fixtures.mjs");
    const proxy = spawn(process.execPath, [scriptPath], {
      env: {
        ...process.env,
        FIXTURE_TARGET_PORT: String(targetPort),
        FIXTURE_LISTEN_PORT: String(listenPort),
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    children.push(proxy);

    let stderr = "";
    proxy.stderr?.on("data", (d) => {
      stderr += d.toString();
    });

    await waitForProxy(listenPort, proxy);

    // 1. Abruptly reset an active WebSocket upgrade connection (triggers ECONNRESET on server socket)
    await new Promise<void>((resolveWs, rejectWs) => {
      const client = net.connect(listenPort, "127.0.0.1", () => {
        client.write(
          "GET / HTTP/1.1\r\n" +
            `Host: 127.0.0.1:${listenPort}\r\n` +
            "Upgrade: websocket\r\n" +
            "Connection: Upgrade\r\n" +
            "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n" +
            "Sec-WebSocket-Version: 13\r\n\r\n",
        );
      });
      client.on("data", () => {
        client.resetAndDestroy();
        resolveWs();
      });
      client.on("error", rejectWs);
    });

    const deadline = Date.now() + 2_000;
    while (!upstreamUpgradeClosed && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(proxy.exitCode).toBeNull();
    expect(upstreamUpgradeClosed).toBe(true);

    // 2. Abruptly reset an active HTTP streaming request mid-response
    await new Promise<void>((resolveHttp, rejectHttp) => {
      const client = net.connect(listenPort, "127.0.0.1", () => {
        client.write(`GET /slow HTTP/1.1\r\nHost: 127.0.0.1:${listenPort}\r\n\r\n`);
      });
      client.on("data", () => {
        client.resetAndDestroy();
        resolveHttp();
      });
      client.on("error", rejectHttp);
    });

    await new Promise((r) => setTimeout(r, 150));
    expect(proxy.exitCode).toBeNull();

    // 3. Subsequent HTTP requests continue succeeding cleanly
    const res = await fetch(`http://127.0.0.1:${listenPort}/health-check`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("ok");
    expect(stderr).toBe("");
  });
});
