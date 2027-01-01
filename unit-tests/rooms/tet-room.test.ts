// Tet through a real server with SDK clients: on by default, its gift paid once, no Tet orders beside a client from before.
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
import { DEFAULT_EVENTS, EVENT_GIFT, EVENT_GIFT_SEEN, ROOM_NAME, TET_ALL_PARTS, TET_SPECIAL_MENU, usernameKey, type EventGiftEvent } from "../../shared/src/index.ts";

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
  const probe = createServer().listen(0);
  await new Promise((r) => probe.once("listening", r));
  const { port } = probe.address() as AddressInfo;
  await new Promise((r) => probe.close(r));
  base = `http://localhost:${port}`;
  const env: NodeJS.ProcessEnv = { ...process.env, PORT: String(port), DATA_DIR: data, DEBUG_WARP: "1", EVENTS_DEFAULT: "", EVENTS_RECORD: "" };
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

test("Tet runs in a new room; the menu waits while a client without it is there; the gift is paid once", async () => {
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
  const gift = await until("gift", () => gifts[0]);
  assert.deepEqual([gift.event, gift.amount], ["tet", DEFAULT_EVENTS.tet.gift.amount]);
  host.send(EVENT_GIFT_SEEN, { event: "tet", round: 1 });
  await until("paid", () => state.players.get(host.sessionId).money === 5000 + gift.amount);

  host.send("buy_decoration", { kind: "noel_gifts", x: 300, y: 400 });
  await until("Noel refused", () => refused.some((r) => r.includes("Noel")));
  host.send("buy_decoration", { kind: "tet_goat_plush", x: 300, y: 400 });
  await until("Tet piece", () => [...state.decorations].some((d: any) => d.kind === "tet_goat_plush"));

  const guest = await new Client(base).joinById(host.roomId, options("Khach Cu"));
  guest.onMessage("*", () => {});
  await until("no Tet menu", () => state.tetParts === (TET_ALL_PARTS & ~TET_SPECIAL_MENU));
  await guest.leave();
  await until("menu back", () => state.tetParts === TET_ALL_PARTS);
  // Rejoining pays nothing more.
  const paid = state.players.get(host.sessionId).money;
  await host.leave();
  const again = await new Client(base).create(ROOM_NAME, { ...options("Chu Tet"), tet: true });
  again.onMessage(EVENT_GIFT, () => assert.fail("paid twice"));
  again.onMessage("*", () => {});
  await until("back", () => (again.state as any)?.tetParts === TET_ALL_PARTS);
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal((again.state as any).players.get(again.sessionId).money, paid);
  await again.leave();
});
