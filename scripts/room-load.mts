// How smooth is a room of 2 and of 5 players? One real browser the size of a phone (slowed down CPU) plays with bots (SDK
// clients that move and talk like the game's client does) on a server of its own, everybody over a slow, uneven network.
//
//   node --import tsx scripts/room-load.mts [--rounds 3] [--seconds 20] [--cpu 4] [--players 2,5] [--profile] [--json out.json]
//
// The rounds take turns (2, 5, 2, 5, ...), so whatever else the machine does hits both. Numbers only compare with numbers of
// the same run: run it alone. `--profile` prints what the browser's main thread is busy with instead.
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { connect, createServer, type AddressInfo, type Socket } from "node:net";
import { loadavg, tmpdir } from "node:os";
import path from "node:path";
import { Client, type Room } from "@colyseus/sdk";
import { chromium, type CDPSession, type Page } from "@playwright/test";
import {
  CHAT_PROTOCOL, CHAT_REQUEST, defaultLook, DOCK, GIFT_OUTFITS, Messages, PLAYER_FASHION_PATH, PLAYER_SPEED, POSITION_SEND_INTERVAL_MS, PRESENCE_ROOM_NAME,
} from "../shared/src/index.ts";

const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1];
};
const ROUNDS = Number(arg("rounds", "3"));
const SECONDS = Number(arg("seconds", "20"));
const SLOWER_CPU = Number(arg("cpu", "4"));
const SIZES = arg("players", "2,5").split(",").map(Number);
const PROFILE = process.argv.includes("--profile");
/** One way, ms: a round trip of 150 to 300. */
const DELAY = [75, 150] as const;
const SPRING_NIGHT = 1; // it rains
const PHONE = { width: 844, height: 390 };
const root = path.resolve(import.meta.dirname, "..");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until<T>(what: string, get: () => T | Promise<T>, ms = 60_000): Promise<NonNullable<T>> {
  for (const end = Date.now() + ms; ; await sleep(50)) {
    const value = await get();
    if (value) return value as NonNullable<T>;
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
  }
}
async function freePort(): Promise<number> {
  const probe = createServer().listen(0);
  await new Promise((r) => probe.once("listening", r));
  const { port } = probe.address() as AddressInfo;
  await new Promise((r) => probe.close(r));
  return port;
}

// ---------------------------------------------------------------- Network

/** One player's way to the server: every chunk takes a while, in order, and is counted. */
class SlowLine {
  down = 0;
  up = 0;
  port = 0;
  private readonly sockets = new Set<Socket>();
  private readonly server = createServer({ allowHalfOpen: true }, (near) => {
    const far = connect({ port: target, host: "127.0.0.1", allowHalfOpen: true });
    for (const s of [near, far]) {
      s.setNoDelay(true);
      this.sockets.add(s);
      s.on("error", () => {});
      s.on("close", () => this.sockets.delete(s));
    }
    this.pipe(near, far, (n) => (this.up += n));
    this.pipe(far, near, (n) => (this.down += n));
  });
  async open(port = 0) {
    this.server.listen(port, "127.0.0.1");
    await new Promise((r) => this.server.once("listening", r));
    this.port = (this.server.address() as AddressInfo).port;
    return this;
  }
  private pipe(from: Socket, to: Socket, count: (bytes: number) => void) {
    const waiting: { at: number; run: () => void }[] = [];
    const next = () => {
      // Timers of nearly the same moment may fire the wrong way round: what came first goes first.
      while (waiting.length && waiting[0].at <= performance.now()) waiting.shift()!.run();
      if (waiting.length) setTimeout(next, Math.max(1, waiting[0].at - performance.now()));
    };
    const later = (run: () => void) => {
      const at = Math.max(waiting[waiting.length - 1]?.at ?? 0, performance.now() + DELAY[0] + Math.random() * (DELAY[1] - DELAY[0]));
      waiting.push({ at, run });
      if (waiting.length === 1) setTimeout(next, at - performance.now());
    };
    from.on("data", (chunk) => {
      count(chunk.length);
      later(() => to.writable && to.write(chunk));
    });
    from.on("end", () => later(() => to.end()));
    from.on("close", () => later(() => to.destroy()));
  }
  close() {
    for (const s of this.sockets) s.destroy();
    this.server.close();
  }
}
let target = 0;

// ---------------------------------------------------------------- Bots

const LINES = ["Mang giùm mình ly trà đào ra bàn số 2 với", "Ê cá mập kìa, thả câu nhanh lên!", "Ai rảnh vô bếp phụ mình một tay nha", "Mưa quá trời luôn, vô tiệm đi mấy bạn ơi"];

interface Ground {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
/** Free of stations and buildings, and in one view. */
const STREET: Ground = { left: -400, right: 60, top: 1420, bottom: 1560 };
const SHOP: Ground = { left: 130, right: 700, top: 390, bottom: 500 };
const PIER: Ground = { left: DOCK.left + 120, right: DOCK.right - 120, top: 100, bottom: 130 };

class Bot {
  private ground?: Ground;
  private way = 1;
  private at = { x: 0, y: 0 };
  private talks = false;
  private fishes = false;
  private timers: ReturnType<typeof setInterval>[] = [];
  private walkedAt = 0;
  private constructor(readonly name: string, private readonly nr: number, readonly room: Room, private readonly presence: Room) {
    for (const r of [room, presence]) r.onMessage("*", () => {});
    this.timers.push(setInterval(() => this.walk(), POSITION_SEND_INTERVAL_MS));
    setTimeout(() => this.timers.push(setInterval(() => this.talks && this.say(), 4000)), nr * 500);
    this.timers.push(setInterval(() => this.fish(), 400));
  }
  static async join(name: string, nr: number, roomId: string, port: number) {
    const client = new Client(`http://localhost:${port}`);
    const who = { username: name, deviceId: name };
    const room: Room = await client.joinById(roomId, { ...who, bigRoom: true, livestock: true, houses: true, houseWalls: true, tet: true });
    const presence: Room = await client.joinOrCreate(PRESENCE_ROOM_NAME, { ...who, chat: CHAT_PROTOCOL });
    return new Bot(name, nr, room, presence);
  }
  private get me(): any {
    return (this.room.state as any)?.players?.get(this.room.sessionId);
  }
  async goTo(ground: Ground) {
    this.ground = undefined;
    await until("bot in the room", () => this.me);
    const seq = this.me.teleportSeq;
    this.at = { x: ground.left + ((ground.right - ground.left) * (this.nr + 0.5)) / 5, y: ground.top + ((ground.bottom - ground.top) * this.nr) / 4 };
    this.room.send("debug_warp", this.at);
    await until("bot warped", () => this.me.teleportSeq > seq);
    this.walkedAt = performance.now();
    this.ground = ground;
  }
  does({ talks = false, fishes = false, walks = true }) {
    this.talks = talks;
    this.fishes = fishes;
    if (!walks) this.ground = undefined;
    if (talks) this.say();
  }
  private say() {
    this.presence.send(CHAT_REQUEST, { action: "say", text: LINES[this.nr % LINES.length] });
  }
  /** To and fro without a stop: whenever they are drawn standing, something is late. */
  private walk() {
    const now = performance.now();
    const dt = Math.min(0.2, (now - this.walkedAt) / 1000);
    this.walkedAt = now;
    if (!this.ground) return;
    this.at.x += this.way * PLAYER_SPEED * dt;
    if (this.at.x > this.ground.right || this.at.x < this.ground.left) {
      this.way = this.at.x > this.ground.right ? -1 : 1;
      this.at.x = Math.max(this.ground.left, Math.min(this.ground.right, this.at.x));
    }
    this.room.send(Messages.Position, { ...this.at, direction: this.way > 0 ? "right" : "left", teleportSeq: this.me.teleportSeq });
  }
  private reeling = false;
  private fish() {
    if (!this.fishes || !this.me) return;
    const { hookState } = this.me;
    if (hookState === "") this.room.send(Messages.Cast);
    else if (hookState !== "drop" && hookState !== "rise") this.room.send(Messages.Reel, { holding: (this.reeling = !this.reeling) });
  }
  async leave() {
    for (const t of this.timers) clearInterval(t);
    await Promise.all([this.room.leave(), this.presence.leave()].map((p) => p.catch(() => {})));
  }
}

// ---------------------------------------------------------------- What is measured

interface FrameNumbers {
  fps: number;
  /** ms between two frames. */
  p95: number;
  longest: number;
  over33: number;
  over50: number;
  over100: number;
  longTasks: number;
  /** For the graphics chip, per frame: the same on every machine. */
  drawCalls: number;
  vertices: number;
  /** Of the walking bots as drawn: share of the time they stood still for want of news, and leaps per minute and bot. */
  standing: number;
  leaps: number;
}

/** Runs in the page. */
function watchFrames({ ms, speed, watch }: { ms: number; speed: number; watch: boolean }): Promise<FrameNumbers> {
  const game = (window as any).__GAME__;
  const others: string[] = watch ? [...game.state.players.keys()].filter((id: string) => id !== game.room.sessionId) : [];
  const last = new Map<string, { x: number; y: number; still: number }>();
  const gaps: number[] = [];
  const drawn = (window as any).__DRAWN__;
  const [calls, vertices] = [drawn.calls, drawn.vertices];
  let longTasks = 0;
  let still = 0;
  let leaps = 0;
  const tasks = new PerformanceObserver((list) => (longTasks += list.getEntries().length));
  tasks.observe({ type: "longtask" });
  return new Promise((resolve) => {
    const from = performance.now();
    let before = from;
    const frame = (now: number) => {
      const gap = now - before;
      before = now;
      if (gap > 0) gaps.push(gap);
      for (const id of others) {
        const p = game.playerRender(id);
        if (!p) continue;
        const old = last.get(id);
        const went = old ? Math.hypot(p.x - old.x, p.y - old.y) : 0;
        const slow = old && went < speed * (gap / 1000) * 0.15 ? old.still + gap : 0;
        // Turning round looks like standing for a moment: only what lasts counts.
        if (slow > 80) still += old!.still > 80 ? gap : slow;
        if (old && went > speed * (gap / 1000) * 2 + 12) leaps++;
        last.set(id, { x: p.x, y: p.y, still: slow });
      }
      if (now - from < ms) return void requestAnimationFrame(frame);
      tasks.disconnect();
      gaps.sort((a, b) => a - b);
      const sum = gaps.reduce((a, b) => a + b, 0);
      const over = (limit: number) => gaps.filter((g) => g > limit).length;
      const all = Math.max(1, others.length);
      resolve({
        fps: (gaps.length * 1000) / sum, p95: gaps[Math.floor(gaps.length * 0.95)], longest: gaps[gaps.length - 1],
        over33: over(34), over50: over(50), over100: over(100), longTasks,
        drawCalls: (drawn.calls - calls) / gaps.length, vertices: (drawn.vertices - vertices) / gaps.length,
        standing: (100 * still) / sum / all, leaps: (leaps * 60_000) / sum / all,
      });
    };
    requestAnimationFrame(frame);
  });
}

type Numbers = Record<string, number>;
const results: { scene: string; players: number; round: number; numbers: Numbers }[] = [];

async function mainThread(cdp: CDPSession): Promise<{ task: number; script: number }> {
  const { metrics } = await cdp.send("Performance.getMetrics");
  const of = (name: string) => metrics.find((m) => m.name === name)!.value * 1000;
  return { task: of("TaskDuration"), script: of("ScriptDuration") };
}

// ---------------------------------------------------------------- One round

async function playRound(browser: Awaited<ReturnType<typeof chromium.launch>>, server: ChildProcess, page_url: string, browserPort: number, players: number, round: number) {
  const tag = `${round}${players}${Math.random().toString(36).slice(2, 6)}`;
  const myLine = await new SlowLine().open(browserPort);
  const lines = [myLine];
  const bots: Bot[] = [];
  const errors: string[] = [];
  const context = await browser.newContext({ viewport: PHONE, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  try {
    const create = async (username: string, base: "mai" | "linh" | "khoa" | "tuan", i: number) => {
      const res = await fetch(`http://localhost:${target}${PLAYER_FASHION_PATH}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, look: defaultLook(base), gift: GIFT_OUTFITS[i % GIFT_OUTFITS.length] }),
      });
      if (!res.ok) throw new Error(`no character: ${await res.text()}`);
    };
    const host = `May that ${tag}`;
    await create(host, "linh", 0);
    const page: Page = await context.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript("globalThis.__name = (f) => f"); // tsx wraps the functions sent to the page in it
    await page.addInitScript(() => {
      const drawn = ((window as any).__DRAWN__ = { calls: 0, vertices: 0 });
      for (const proto of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype] as any[]) {
        const { drawElements, drawArrays } = proto;
        proto.drawElements = function (...args: any[]) {
          drawn.calls++;
          drawn.vertices += args[1];
          return drawElements.apply(this, args);
        };
        proto.drawArrays = function (...args: any[]) {
          drawn.calls++;
          drawn.vertices += args[2];
          return drawArrays.apply(this, args);
        };
      }
    });
    await page.addInitScript(() => (Element.prototype.requestFullscreen = () => Promise.reject(new Error("off"))));
    await page.goto(`${page_url}/?test=1`);
    await page.locator("#username-input").fill(host);
    await page.locator("#name-form button[type=submit]").click();
    await page.locator("#create-btn").click({ timeout: 60_000 });
    await page.waitForFunction(() => !!(window as any).__GAME__ && document.querySelector<HTMLElement>("#game-loading")!.hidden, undefined, { timeout: 60_000 });
    const roomId = await page.evaluate(() => (window as any).__GAME__.room.roomId as string);
    const send = (type: string, payload?: unknown) => page.evaluate(([t, p]) => (window as any).__GAME__.send(t, p), [type, payload] as const);
    const go = async (ground: Ground) => {
      const at = { x: (ground.left + ground.right) / 2, y: ground.bottom };
      await send("debug_warp", at);
      await Promise.all(bots.map((b) => b.goTo(ground)));
    };
    const cdp = await context.newCDPSession(page);
    await cdp.send("Performance.enable");
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: SLOWER_CPU });
    await send(Messages.DebugWeather, { slot: SPRING_NIGHT });
    /** Our own player walks to and fro. */
    let walking = true;
    const legs = (async () => {
      for (let key = "KeyD"; walking; key = key === "KeyD" ? "KeyA" : "KeyD") {
        await page.keyboard.down(key);
        await sleep(900);
        await page.keyboard.up(key);
      }
    })();
    legs.catch(() => {});

    const measure = async (scene: string, watch: boolean, meanwhile?: () => Promise<void>) => {
      await sleep(4000); // pictures loaded, umbrellas out
      for (const line of lines) line.down = line.up = 0;
      if (PROFILE) {
        await cdp.send("Profiler.enable");
        await cdp.send("Profiler.start");
      }
      const was = await mainThread(cdp);
      server.send("start");
      const from = performance.now();
      const [frames] = await Promise.all([page.evaluate(watchFrames, { ms: SECONDS * 1000, speed: PLAYER_SPEED, watch }), meanwhile?.()]);
      const wall = performance.now() - from;
      const answer = new Promise<any>((done) => {
        const hear = (message: any) => {
          if (!message?.tick) return; // tsx talks on this line too
          server.off("message", hear);
          done(message);
        };
        server.on("message", hear);
      });
      server.send("stop");
      const now = await mainThread(cdp);
      const host = await answer;
      if (PROFILE) printProfile(`${scene}, ${players} players`, (await cdp.send("Profiler.stop")).profile);
      const count = (frames.fps * wall) / 1000;
      const numbers: Numbers = {
        ...frames,
        mainPercent: (100 * (now.task - was.task)) / wall, scriptPerFrame: (now.script - was.script) / count,
        downKBs: myLine.down / 1.024 / wall, upKBs: myLine.up / 1.024 / wall,
        serverOutKBs: lines.reduce((n, l) => n + l.down, 0) / 1.024 / wall,
        tickMean: host.tick.mean, tickP99: host.tick.p99, tickMax: host.tick.max, patchMean: host.patch.mean, patchP99: host.patch.p99,
        serverCpu: host.cpuPercent, lateP99: host.lateP99, rssMb: host.rssMb, load: loadavg()[0],
      };
      results.push({ scene, players, round, numbers });
      console.log(`round ${round}, ${players} players, ${scene}: ${Object.entries(numbers).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(" · ")}`);
    };

    await go(STREET);
    await measure("the others come in", false, async () => {
      for (let i = 0; i < players - 1; i++) {
        const line = await new SlowLine().open();
        lines.push(line);
        const name = `Ban may ${i} ${tag}`;
        await create(name, (["mai", "khoa", "tuan", "linh"] as const)[i % 4], i + 1);
        const bot = await Bot.join(name, i, roomId, line.port);
        bots.push(bot);
        await bot.goTo(STREET);
        await sleep(1000);
      }
    });
    await page.waitForFunction((n) => (window as any).__GAME__.state.players.size === n, players);
    await measure("walk in the rain", true);
    for (const bot of bots) bot.does({ talks: true });
    // Our own words come from a second tab of ours: what counts is one more bubble on the screen.
    const mine: Room = await new Client(`http://localhost:${target}`).joinOrCreate(PRESENCE_ROOM_NAME, { username: host, deviceId: "mine", chat: CHAT_PROTOCOL });
    mine.onMessage("*", () => {});
    const speak = setInterval(() => mine.send(CHAT_REQUEST, { action: "say", text: LINES[3] }), 4000);
    await measure("walk and everybody talks", true);
    const bubbles = await page.locator(".chat-bubble").count();
    if (bubbles !== players) console.log(`  (${bubbles} bubbles on the screen)`);
    for (const bot of bots) bot.does({});
    await send(Messages.StartShift, { venue: "shop" });
    await page.waitForFunction(() => (window as any).__GAME__.state.phase === "playing");
    await go(SHOP);
    await measure("tea shop shift", true);
    await page.waitForFunction(() => (window as any).__GAME__.state.phase === "ended"); // no fishing before that
    await go(PIER);
    await send(Messages.StartFishing);
    for (const bot of bots) bot.does({ talks: true, fishes: true, walks: false });
    await page.evaluate(() => {
      const game = (window as any).__GAME__;
      (window as any).__FISH__ = setInterval(() => {
        const { hookState } = game.state.players.get(game.room.sessionId);
        if (hookState === "") game.send("cast");
      }, 400);
    });
    await measure("fish and talk in the rain", false);
    await page.evaluate(() => clearInterval((window as any).__FISH__));
    clearInterval(speak);
    walking = false;
    await legs;
    await mine.leave().catch(() => {});
    if (errors.length) throw new Error(`page errors: ${errors.join(" | ")}`);
  } finally {
    await Promise.all(bots.map((b) => b.leave()));
    await context.close();
    for (const line of lines) line.close();
  }
}

/** Where the main thread's time goes: by function, with everything it calls. */
function printProfile(title: string, profile: any) {
  const nodes = new Map<number, any>(profile.nodes.map((n: any) => [n.id, n]));
  const parent = new Map<number, number>();
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const self = new Map<string, number>();
  const whole = new Map<string, number>();
  profile.samples.forEach((id: number, i: number) => {
    const us = profile.timeDeltas[i];
    const seen = new Set<string>();
    for (let n: number | undefined = id; n !== undefined; n = parent.get(n)) {
      const { functionName, url, lineNumber } = nodes.get(n).callFrame;
      const name = `${functionName || "(anonymous)"} ${url.split("/").pop()}:${lineNumber + 1}`;
      if (n === id) self.set(name, (self.get(name) ?? 0) + us);
      if (!seen.has(name)) whole.set(name, (whole.get(name) ?? 0) + us);
      seen.add(name);
    }
  });
  const total = profile.timeDeltas.reduce((a: number, b: number) => a + b, 0);
  const list = (m: Map<string, number>, n: number) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `  ${((100 * v) / total).toFixed(1).padStart(5)}%  ${k}`).join("\n");
  console.log(`\n== ${title}: self\n${list(self, 22)}\n== with callees\n${list(whole, 60)}`);
}

// ---------------------------------------------------------------- Run

const data = await mkdtemp(path.join(tmpdir(), "boba-load-"));
const children: ChildProcess[] = [];
const run = (cwd: string, args: string[], env: NodeJS.ProcessEnv, ipc = false) => {
  const child = spawn(process.execPath, args, { cwd: path.join(root, cwd), env: { ...process.env, ...env }, stdio: ["ignore", "ignore", "inherit", ...(ipc ? ["ipc" as const] : [])] });
  children.push(child);
  return child;
};
try {
  target = await freePort();
  const [browserPort, clientPort] = [await freePort(), await freePort()];
  const vite = path.join(root, "node_modules/vite/bin/vite.js");
  const dist = path.join(data, "dist");
  const build = run("client", [vite, "build", "--outDir", dist, "--emptyOutDir", "--logLevel", "error", ...(PROFILE ? ["--minify", "false"] : [])], { VITE_SERVER_URL: `http://localhost:${browserPort}` });
  if ((await new Promise((r) => build.once("exit", r))) !== 0) throw new Error("the client did not build");
  const server = run("server", ["--import", path.join(root, "scripts/room-load-probe.mjs"), "--import", "tsx", "src/index.ts"], {
    PORT: String(target), DATA_DIR: data, DEBUG_WARP: "1", EVENTS_DEFAULT: "off", EVENTS_RECORD: "", FISH_TEST: "", FISH_SECONDS: "", SHIFT_SECONDS: String(SECONDS + 10), UPSTASH_REDIS_REST_URL: "", UPSTASH_REDIS_REST_TOKEN: "",
  }, true);
  run("client", [vite, "preview", "--outDir", dist, "--port", String(clientPort), "--strictPort", "--logLevel", "error"], {});
  const url = `http://localhost:${clientPort}`;
  for (const at of [`http://localhost:${target}/health`, url]) await until(at, () => fetch(at).then((r) => r.ok, () => false));
  const browser = await chromium.launch({ args: arg("browser-args", "").split(" ").filter(Boolean) });
  try {
    const probe = await browser.newPage();
    console.log("drawn by:", await probe.evaluate(() => {
      const gl = document.createElement("canvas").getContext("webgl");
      return gl ? gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info")?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) : "no WebGL";
    }), "· load", loadavg().map((n) => n.toFixed(1)).join(" "), "· CPU slowed", SLOWER_CPU, "times");
    await probe.close();
    for (let round = 1; round <= ROUNDS; round++) for (const players of SIZES) await playRound(browser, server, url, browserPort, players, round);
  } finally {
    await browser.close();
  }
  const scenes = [...new Set(results.map((r) => r.scene))];
  const keys = Object.keys(results[0].numbers);
  for (const scene of scenes) {
    console.log(`\n### ${scene}\n| | ${SIZES.map((n) => `${n} players`).join(" | ")} |\n|---|${SIZES.map(() => "---|").join("")}`);
    for (const key of keys) {
      const cells = SIZES.map((n) => {
        const values = results.filter((r) => r.scene === scene && r.players === n).map((r) => r.numbers[key]);
        const mean = values.reduce((a, b) => a + b, 0) / values.length;
        return `${mean.toFixed(2)} (${Math.min(...values).toFixed(2)}–${Math.max(...values).toFixed(2)})`;
      });
      console.log(`| ${key} | ${cells.join(" | ")} |`);
    }
  }
  const out = arg("json", "");
  if (out) await writeFile(out, JSON.stringify(results, null, 1));
} finally {
  for (const child of children) child.kill("SIGKILL");
  await rm(data, { recursive: true, force: true });
}
process.exit(0);
