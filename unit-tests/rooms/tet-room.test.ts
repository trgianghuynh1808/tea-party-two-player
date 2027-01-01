// Tet through a real server with SDK clients: on by default, no money gift even where the saved config has it on, no Tet orders beside a client from before.
// Not part of `npm run test:unit`; run: node --import tsx --test unit-tests/rooms/tet-room.test.ts
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "@colyseus/sdk";
import { DEFAULT_EVENTS, EVENT_GIFT, ROOM_NAME, TET_ALL_PARTS, TET_SPECIAL_MENU, usernameKey, type EventGiftEvent, type EventsPayload } from "../../shared/src/index.ts";

const ADMIN_TOKEN = "test-admin-token";
const root = path.resolve(import.meta.dirname, "../..");
let server: ChildProcess;
let data = "";
let base = "";
let log = "";
async function until<T>(what: string, get: () => T | Promise<T>, ms = 15_000): Promise<NonNullable<T>> {
  for (const end = Date.now() + ms; ; ) {
    const value = await get();
    if (value) return value;
    if (Date.now() > end) assert.fail(`timed out: ${what}\n${log.slice(-1500)}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}
before(async () => {
  data = await mkdtemp(path.join(tmpdir(), "boba-tet-"));
  // What production saved while Tet still had a money gift: switched on, and sent again twice.
  await mkdir(path.join(data, "events"));
  const saved = { ...DEFAULT_EVENTS, tet: { ...DEFAULT_EVENTS.tet, gift: { ...DEFAULT_EVENTS.tet.gift, enabled: true, round: 3 } } };
  await writeFile(path.join(data, "events", "config.json"), JSON.stringify(saved));
  const probe = createServer().listen(0);
  await new Promise((r) => probe.once("listening", r));
  const { port } = probe.address() as AddressInfo;
  await new Promise((r) => probe.close(r));
  base = `http://localhost:${port}`;
  const env: NodeJS.ProcessEnv = { ...process.env, PORT: String(port), DATA_DIR: data, DEBUG_WARP: "1", ADMIN_TOKEN, EVENTS_DEFAULT: "", EVENTS_RECORD: "" };
  for (const name of ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "NODE_TEST_CONTEXT"]) delete env[name];
  server = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], { cwd: path.join(root, "server"), env, stdio: ["ignore", "pipe", "pipe"] });
  for (const out of [server.stdout!, server.stderr!]) out.on("data", (d) => (log += d));
  await until("server up", () => fetch(`${base}/health`).then((r) => r.ok, () => false), 60_000);
});
after(async () => {
  const gone = new Promise((r) => server.once("exit", r));
  server.kill();
  await gone;
  await rm(data, { recursive: true, force: true });
});

async function player(name: string, save: object) {
  const id = `u_${createHash("sha256").update(usernameKey(name)).digest("hex").slice(0, 32)}`;
  const at = "2026-01-01T00:00:00.000Z";
  for (const [kind, value] of [["users", { version: 1, name, key: usernameKey(name), shopId: id, characterId: "potion_boy", createdAt: at, lastSeenAt: at }], ["shops", { version: 1, money: 0, decorations: [], ...save }]] as const) {
    await mkdir(path.join(data, kind), { recursive: true });
    await writeFile(path.join(data, kind, `${id}.json`), JSON.stringify(value));
  }
}

test("Tet runs in a new room; the menu waits while a client without it is there; a saved money gift pays nothing", async () => {
  await player("Chu Tet", { money: 5000 });
  await player("Khach Cu", {});
  const options = (username: string) => ({ username, deviceId: username, eventGifts: true });
  const host = await new Client(base).create(ROOM_NAME, { ...options("Chu Tet"), tet: true });
  const gifts: EventGiftEvent[] = [];
  const refused: string[] = [];
  host.onMessage(EVENT_GIFT, (e: EventGiftEvent) => gifts.push(e));
  host.onMessage("interact_failed", (e: { reason: string }) => refused.push(e.reason));
  host.onMessage("*", () => {});
  const state = await until("state", () => (host.state as any)?.players?.size && (host.state as any));
  await until("every part", () => state.tetParts === TET_ALL_PARTS);
  assert.equal(state.noelParts, 0);
  // The saved gift is loaded as it was, and can't be sent again.
  const events = async () => ((await (await fetch(`${base}/events`)).json()) as EventsPayload).events;
  assert.deepEqual([(await events()).tet.gift.enabled, (await events()).tet.gift.round], [true, 3]);
  const admin = (method: string, route: string, body: object) =>
    fetch(`${base}/admin/events${route}`, { method, headers: { Authorization: `Bearer ${ADMIN_TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  assert.equal((await admin("POST", "/tet/replay-gift", { round: 3 })).status, 404);
  await new Promise((r) => setTimeout(r, 4500)); // the room looks for gifts every 3 s
  assert.deepEqual(gifts, []);
  assert.equal(state.players.get(host.sessionId).money, 5000);

  host.send("buy_decoration", { kind: "noel_gifts", x: 300, y: 400 });
  await until("Noel refused", () => refused.some((r) => r.includes("Noel")));
  host.send("buy_decoration", { kind: "tet_goat_plush", x: 300, y: 400 });
  await until("Tet piece", () => [...state.decorations].some((d: any) => d.kind === "tet_goat_plush"));

  const guest = await new Client(base).joinById(host.roomId, options("Khach Cu"));
  guest.onMessage("*", () => {});
  await until("no Tet menu", () => state.tetParts === (TET_ALL_PARTS & ~TET_SPECIAL_MENU));
  await guest.leave();
  await until("menu back", () => state.tetParts === TET_ALL_PARTS);

  // The same player does get the Noel gift.
  const before = state.players.get(host.sessionId).money;
  assert.deepEqual(gifts, []);
  assert.equal((await admin("PUT", "", { on: "noel" })).status, 200);
  const gift = await until("Noel gift", () => gifts[0]);
  assert.deepEqual([gift.event, gift.amount], ["noel", DEFAULT_EVENTS.noel.gift.amount]);
  await until("paid", () => state.players.get(host.sessionId).money === before + gift.amount);
  await host.leave();
});
