import { spawn, type ChildProcess } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";
import { expect } from "@playwright/test";

// Servers of one test's own: for tests that restart the server, or switch on an event (its gifts and snow would reach
// the players of every spec file running on the shared e2e server).

export interface OwnServer {
  url: string;
  stop: () => Promise<void>;
}

export const OWN_ADMIN_TOKEN = "test-admin-token";

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });
}

/** Run a process until `stop`; resolves once `url + readyPath` answers. */
async function start(cwd: string, args: string[], env: NodeJS.ProcessEnv, url: string, readyPath: string): Promise<OwnServer> {
  const child: ChildProcess = spawn(process.execPath, args, { cwd: path.resolve(cwd), env: { ...process.env, ...env }, stdio: "ignore" });
  const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
  const stop = async () => {
    child.kill("SIGTERM");
    const kill = setTimeout(() => child.kill("SIGKILL"), 20_000);
    await exited;
    clearTimeout(kill);
  };
  try {
    await expect.poll(() => fetch(url + readyPath).then((r) => r.ok, () => false), { timeout: 40_000 }).toBe(true);
  } catch (err) {
    await stop();
    throw err;
  }
  return { url, stop };
}

/**
 * A game server with its data in `dataDir` and Noel running, Tet off; `productionEvents` leaves out that config: a new
 * server then does what production does. `stop` ends it the way a deploy does (SIGTERM). Pass the `port` of a stopped
 * one to start it again at the same address (the events stay as they were).
 */
export async function startOwnServer(dataDir: string, port?: number, { productionEvents = false } = {}): Promise<OwnServer & { port: number }> {
  if (!productionEvents) {
    await mkdir(path.join(dataDir, "events"), { recursive: true });
    const config = JSON.stringify({ noel: { enabled: true }, tet: { enabled: false } });
    await writeFile(path.join(dataDir, "events", "config.json"), config, { flag: "wx" }).catch((err: NodeJS.ErrnoException) => {
      if (err.code !== "EEXIST") throw err;
    });
  }
  const usedPort = port ?? (await freePort());
  const env = {
    ADMIN_TOKEN: OWN_ADMIN_TOKEN,
    PORT: String(usedPort),
    DATA_DIR: dataDir,
    DEBUG_WARP: "1",
    EVENTS_DEFAULT: "",
    EVENTS_RECORD: "",
    UPSTASH_REDIS_REST_URL: "",
    UPSTASH_REDIS_REST_TOKEN: "",
  };
  // On Node 20 (production runs 24) Colyseus crashes on a reconnecting player for want of a global WebSocket.
  const flags = typeof globalThis.WebSocket === "undefined" ? ["--experimental-websocket"] : [];
  const server = await start("server", [...flags, "--import", "tsx", "src/index.ts"], env, `http://localhost:${usedPort}`, "/health");
  return { ...server, port: usedPort };
}

/** A client dev server that plays on `serverUrl`. */
export async function startOwnClient(serverUrl: string): Promise<OwnServer> {
  const port = await freePort();
  const vite = path.resolve("node_modules/vite/bin/vite.js");
  return start("client", [vite], { CLIENT_PORT: String(port), VITE_SERVER_URL: serverUrl }, `http://localhost:${port}`, "/");
}
