// The livestock farm through a real server (own port, own temporary data folder) with SDK clients, no browser.
// Not part of `npm run test:unit`; run: node --import tsx --test unit-tests/rooms/*.test.ts
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client, type Room } from "@colyseus/sdk";
import {
  areaOf, emptyFarmSave, emptyLivestockSave, encodeLivestockSave, getLivestockAnimal, getLivestockBarn, LIVESTOCK, LIVESTOCK_ACTION,
  LIVESTOCK_ENTER_ZONE, LIVESTOCK_ENTRY_SPAWN, LIVESTOCK_EXIT_ZONE, LIVESTOCK_GATE, LIVESTOCK_MILL_PRICE, LIVESTOCK_RESULT, LIVESTOCK_SCENE,
  LIVESTOCK_WORK, LIVESTOCK_WORKER_PRICE, LIVESTOCK_YARD_SPAWN, livestockFromState, ROOM_NAME, usernameKey,
  type FarmSave, type LivestockAction, type LivestockResultEvent, type LivestockSave, type LivestockWorkEvent, type ShopSave,
} from "../../shared/src/index.ts";

const root = path.resolve(import.meta.dirname, "../..");
const HOUR = 3_600_000;
let server: ChildProcess;
let data = "";
let port = 0;
let base = "";
let log = "";
const rooms: Room[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(what: string, get: () => T | Promise<T>, ms = 15_000): Promise<NonNullable<T>> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await get();
    if (value) return value;
    if (Date.now() > end) assert.fail(`timed out: ${what}\n${log.slice(-1500)}`);
    await sleep(25);
  }
}

async function start() {
  const env: NodeJS.ProcessEnv = { ...process.env, PORT: String(port), DATA_DIR: data, DEBUG_WARP: "1", ADMIN_TOKEN: "test", EVENTS_DEFAULT: "off", EVENTS_RECORD: "" };
  for (const name of ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "NODE_TEST_CONTEXT"]) delete env[name];
  server = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], { cwd: path.join(root, "server"), env, stdio: ["ignore", "pipe", "pipe"] });
  for (const out of [server.stdout!, server.stderr!]) out.on("data", (d) => (log += d));
  await until("server up", () => fetch(`${base}/health`).then((r) => r.ok, () => false), 60_000);
}
async function stop() {
  const old = server; // `server` may already be the next one when the timer below runs out
  if (!old || old.exitCode !== null) return;
  const gone = new Promise((r) => old.once("exit", r));
  old.kill();
  const timer = setTimeout(() => old.kill("SIGKILL"), 20_000);
  await gone;
  clearTimeout(timer);
}
before(async () => {
  data = await mkdtemp(path.join(tmpdir(), "boba-livestock-"));
  const probe = createServer().listen(0);
  await new Promise((r) => probe.once("listening", r));
  ({ port } = probe.address() as AddressInfo);
  await new Promise((r) => probe.close(r));
  base = `http://localhost:${port}`;
  await start();
});
after(async () => {
  for (const room of rooms) await room.leave().catch(() => {});
  await stop();
  await rm(data, { recursive: true, force: true });
});

const idOf = (name: string) => `u_${createHash("sha256").update(usernameKey(name)).digest("hex").slice(0, 32)}`;
const file = (kind: "users" | "shops", name: string) => path.join(data, kind, `${idOf(name)}.json`);
const readShop = async (name: string) => JSON.parse(await readFile(file("shops", name), "utf8").catch(() => "null")) as (ShopSave & { livestock: any }) | null;
async function player(name: string, save: Partial<ShopSave>, characterId = "potion_boy") {
  for (const kind of ["users", "shops"]) await mkdir(path.join(data, kind), { recursive: true });
  const at = "2026-01-01T00:00:00.000Z";
  await writeFile(file("users", name), JSON.stringify({ version: 1, name, key: usernameKey(name), shopId: idOf(name), characterId, createdAt: at, lastSeenAt: at }));
  await writeFile(file("shops", name), JSON.stringify({ version: 1, money: 0, decorations: [], ...save }));
}

interface Seat { room: Room; got: { type: string; message: any }[]; me(): any; live(): LivestockSave; ask(action: LivestockAction | object): Promise<LivestockResultEvent> }
/** `livestock: false` = a client from before the farm. */
async function enter(username: string, { roomId, livestock = true }: { roomId?: string; livestock?: boolean } = {}): Promise<Seat> {
  const options = { username, deviceId: username, ...(livestock ? { livestock: true } : {}) };
  const client = new Client(base);
  const room: Room = roomId ? await client.joinById(roomId, options) : await client.create(ROOM_NAME, options);
  rooms.push(room);
  const got: Seat["got"] = [];
  room.onMessage("*", (type, message) => got.push({ type: String(type), message }));
  const me = () => (room.state as any)?.players?.get(room.sessionId);
  await until(`${username} in the room`, me);
  let seq = 0;
  return {
    room, got, me,
    live: () => livestockFromState((room.state as any).livestock),
    ask: (action) => {
      const requestId = ++seq;
      room.send(LIVESTOCK_ACTION, { ...action, requestId });
      return until(`answer to ${JSON.stringify(action)}`, () => got.find((m) => m.type === LIVESTOCK_RESULT && m.message.requestId === requestId)?.message);
    },
  };
}
const middle = (z: { left: number; right: number; top: number; bottom: number }) => ({ x: (z.left + z.right) / 2, y: (z.top + z.bottom) / 2 });
async function warp(seat: Seat, to: { x: number; y: number }) {
  const seq = seat.me().teleportSeq;
  seat.room.send("debug_warp", to);
  await until("warped", () => seat.me().teleportSeq > seq);
}
async function goIn(seat: Seat) {
  await warp(seat, middle(LIVESTOCK_ENTER_ZONE));
  seat.room.send("use_door");
  await until("in the farm", () => areaOf(seat.me()) === "livestock");
}
const admin = async (method: string, url: string, body?: unknown) => {
  const res = await fetch(`${base}/admin/users/${url}`, { method, headers: { "Content-Type": "application/json", Authorization: "Bearer test" }, ...(body ? { body: JSON.stringify(body) } : {}) });
  assert.equal(res.status, 200, url);
  return (await res.json()) as any;
};
/** A garden with crops in the warehouse and a farm with hens, both last run at `at`. */
function farms(at: number, hens: number, corn: number): { farm: FarmSave; livestock: Record<string, unknown> } {
  const farm = emptyFarmSave(at);
  farm.storage.vegetables = { corn };
  const live = emptyLivestockSave(at);
  live.barns = ["coop"];
  live.mill = { crop: "", count: 0, endsAt: 0 };
  live.workers = [{ look: "braids", freeAt: at }];
  for (let id = 1; id <= hens; id++) {
    live.animals.push({ id, species: "chicken", level: 1, meals: 0, kg: 0, eatUntil: 0, trough: 0, progress: 0, ready: 0, readyValue: 0, petUntil: 0, unweighed: 0, paid: 10 });
  }
  live.nextId = hens + 1;
  return { farm, livestock: encodeLivestockSave(live) };
}

const COOP = getLivestockBarn("coop")!.price;
const HEN = getLivestockAnimal("chicken")!.price;

test("two players: only the host trades, both see it, the guest pets; kept after leaving, coming back and a restart", async () => {
  const [host, guest] = ["Chu Trai", "Khach Trai"];
  await player(host, { money: 100_000, farm: farms(Date.now(), 0, 60).farm });
  await player(guest, { money: 100_000 }, "bat_girl");
  const a = await enter(host);
  const b = await enter(guest, { roomId: a.room.roomId });
  assert.equal((a.room.state as any).livestock.enabled, true);
  assert.equal((await a.ask({ action: "buy_barn", barn: "coop" })).ok, false); // not in the farm yet
  await goIn(a);
  await goIn(b);
  assert.deepEqual([a.me().x, a.me().y], [LIVESTOCK_ENTRY_SPAWN.x, LIVESTOCK_ENTRY_SPAWN.y]);

  for (const bad of [{}, { action: "feed", id: 1 }, { action: "collect" }, { action: "buy_animal", species: "chicken", count: -3 }]) {
    const answer = await a.ask(bad);
    assert.deepEqual([answer.ok, answer.action], [false, undefined], JSON.stringify(bad));
  }
  await sleep(1500); // the limit on messages refills
  assert.equal((await b.ask({ action: "buy_barn", barn: "coop" })).ok, false);
  // A double click: both messages arrive, one is paid.
  const twice = await Promise.all([a.ask({ action: "buy_barn", barn: "coop" }), a.ask({ action: "buy_barn", barn: "coop" })]);
  assert.deepEqual(twice.map((r) => r.ok), [true, false]);
  const workers = await Promise.all([a.ask({ action: "hire_worker", look: "leaf_hat" }), a.ask({ action: "hire_worker", look: "leaf_hat" })]);
  assert.deepEqual(workers.map((r) => r.ok), [true, false]);
  assert.equal((await a.ask({ action: "buy_animal", species: "chicken", count: 2 })).ok, true);
  assert.equal((await a.ask({ action: "buy_mill" })).ok, true);
  const paid = COOP + LIVESTOCK_WORKER_PRICE + LIVESTOCK_MILL_PRICE + 2 * HEN;
  await until("both see two hens and the wallet", () => b.live().animals.length === 2 && playerMoney(b, host) === 100_000 - paid);
  assert.equal(playerMoney(a, guest), 100_000);
  await sleep(1500);

  const [first, second] = b.live().animals.map((x) => x.id);
  for (const action of [{ action: "sell_animal", id: first }, { action: "sell_products" }, { action: "set_keep", crop: "corn", amount: 5 }, { action: "buy_animal", species: "chicken", count: 1 }]) {
    assert.equal((await b.ask(action)).ok, false, action.action);
  }
  assert.equal((await b.ask({ action: "pet", id: first })).ok, true);
  await until("host sees the petting", () => a.got.find((m) => m.type === LIVESTOCK_SCENE && m.message.type === "petted" && m.message.by === b.room.sessionId && m.message.id === first));
  await until("synced petting", () => a.live().animals[0].petUntil > Date.now());

  // The worker grinds corn and feeds the hens without anybody asking.
  await until("a hen eats", () => b.live().animals.some((x) => x.eatUntil > 0), 60_000);
  assert.ok((b.room.state as any).farm.vegetables.get("corn") <= 50);

  assert.equal((await a.ask({ action: "sell_animal", id: second })).ok, true);
  const sold = await until("guest sees the sale", () => b.got.find((m) => m.type === LIVESTOCK_SCENE && m.message.type === "sold")?.message);
  assert.deepEqual([sold.id, sold.species, sold.price], [second, "chicken", Math.floor(HEN / 2)]);
  const money = 100_000 - paid + Math.floor(HEN / 2);
  await until("one hen left", () => b.live().animals.length === 1);

  await b.room.leave();
  await a.room.leave();
  const saved = await until("on disk", async () => { const s = await readShop(host); return s?.livestock?.animals.length === 1 && s; });
  assert.equal(saved.money, money);

  const back = await enter(host);
  assert.equal(back.live().animals.length, 1);
  assert.equal(back.me().money, money);
  await goIn(back);
  assert.equal((await back.ask({ action: "set_keep", crop: "corn", amount: 7 })).ok, true);
  await stop(); // right after the change, before the usual save delay
  await start();
  const again = await enter(host);
  assert.equal(again.live().keep.corn, 7);
  assert.equal(again.live().workers[0].look, "leaf_hat");
  assert.equal(again.me().money, money);
});
const playerMoney = (seat: Seat, name: string) => [...((seat.room.state as any).players.values() as Iterable<any>)].find((p) => p.name === name)?.money;

test("a day away: one summary with the EXP already given, and the farm can be used right away", async () => {
  const name = "Vang Nha";
  await player(name, { money: 100_000, ...farms(Date.now() - 24 * HOUR, 6, 500) });
  const a = await enter(name);
  const work: LivestockWorkEvent = await until("summary", () => a.got.find((m) => m.type === LIVESTOCK_WORK)?.message, 20_000);
  assert.equal(work.away, true);
  assert.ok(work.collected.egg > 100, JSON.stringify(work));
  assert.equal(work.grownUp.chicken, 6);
  assert.ok(a.me().xp >= work.exp && work.exp > 0);
  assert.equal(a.live().products.egg!.count, work.collected.egg);
  await goIn(a);
  const { value } = a.live().products.egg!;
  const sales = await Promise.all([a.ask({ action: "sell_products" }), a.ask({ action: "sell_products" })]);
  assert.deepEqual(sales.map((r) => r.ok), [true, false]);
  await until("paid once", () => a.me().money === 100_000 + value);
  assert.equal(a.got.filter((m) => m.type === LIVESTOCK_WORK && m.message.away).length, 1);
});

test("client from before the farm: no gate, no messages, never taken inside, even when carried", async () => {
  const [host, guest] = ["Moi Sau", "Cu Sau"];
  await player(host, { money: 1000, ...farms(Date.now() - HOUR, 2, 60) }, "potion_boy");
  await player(guest, { money: 1000 }, "bat_girl");
  const a = await enter(host);
  const b = await enter(guest, { roomId: a.room.roomId, livestock: false });
  // The street is open where the others see a gate, and its mat does nothing.
  const inGate = { x: LIVESTOCK_GATE.left + 60, y: LIVESTOCK_GATE.bottom - 40 };
  const walk = (seat: Seat, y: number) => seat.room.send("position", { x: inGate.x, y, direction: "up", teleportSeq: seat.me().teleportSeq });
  await warp(b, { x: inGate.x, y: LIVESTOCK_GATE.bottom + 30 });
  walk(b, inGate.y);
  await until("walked through", () => b.me().y === inGate.y);
  await warp(a, { x: inGate.x, y: LIVESTOCK_GATE.bottom + 30 });
  const { teleportSeq } = a.me();
  walk(a, inGate.y);
  await until("held back by the gate", () => a.me().teleportSeq > teleportSeq && a.me().y > LIVESTOCK_GATE.bottom);
  await warp(b, middle(LIVESTOCK_ENTER_ZONE));
  b.room.send("use_door");
  b.room.send(LIVESTOCK_ACTION, { action: "pet", id: 1, requestId: 1 });
  await sleep(300);
  assert.equal(areaOf(b.me()), "yard");

  // Carried to the gate: put down in front of it, the carrier goes in alone.
  await warp(a, middle(LIVESTOCK_ENTER_ZONE));
  a.room.send("carry");
  await until("carried", () => b.me().carriedBy === a.room.sessionId);
  a.room.send("use_door");
  await until("the carrier is in", () => areaOf(a.me()) === "livestock");
  await until("put down", () => !b.me().carriedBy && !a.me().carrying);
  await sleep(200);
  assert.equal(areaOf(b.me()), "yard");
  assert.ok(Math.hypot(b.me().x - LIVESTOCK_YARD_SPAWN.x, b.me().y - LIVESTOCK_YARD_SPAWN.y) < 120);
  assert.equal((await a.ask({ action: "pet", id: 1 })).ok, true);
  await until("summary for the host", () => a.got.some((m) => m.type === LIVESTOCK_WORK), 20_000);
  assert.deepEqual(b.got.filter((m) => m.type.startsWith("livestock")), []);
  assert.ok(b.room.connection.isOpen);

  // The host refreshes and gets an old page: not left in a place it can't show.
  const old = await enter(host, { roomId: a.room.roomId, livestock: false });
  assert.deepEqual([old.me().x, old.me().y], [LIVESTOCK_YARD_SPAWN.x, LIVESTOCK_YARD_SPAWN.y]);
});

test("both know the farm: carried in and out together; walls hold", async () => {
  const [host, guest] = ["Cong Vao", "Duoc Cong"];
  await player(host, { money: 0 }, "potion_boy");
  await player(guest, { money: 0 }, "bat_girl");
  const a = await enter(host);
  const b = await enter(guest, { roomId: a.room.roomId });
  await warp(b, middle(LIVESTOCK_ENTER_ZONE));
  await warp(a, middle(LIVESTOCK_ENTER_ZONE));
  a.room.send("cradle");
  await until("in the arms", () => b.me().carriedBy === a.room.sessionId);
  a.room.send("use_door");
  await until("both in", () => areaOf(a.me()) === "livestock" && areaOf(b.me()) === "livestock");
  a.room.send("position", { x: LIVESTOCK.x + 77, y: 330, direction: "up", teleportSeq: a.me().teleportSeq });
  await until("walks with the friend", () => a.me().y === 330 && b.me().y === 330);
  await warp(a, middle(LIVESTOCK_EXIT_ZONE));
  a.room.send("use_door");
  await until("both out", () => areaOf(a.me()) === "yard" && areaOf(b.me()) === "yard");
  a.room.send("cradle");
  await until("down", () => !b.me().carriedBy);
  await goIn(a);
  await warp(a, { x: LIVESTOCK.x + 300, y: 330 });
  const { teleportSeq } = a.me();
  // One step (positions come every 50 ms).
  a.room.send("position", { x: LIVESTOCK.x + 300, y: 318, direction: "up", teleportSeq });
  await until("stopped by the fence", () => a.me().teleportSeq > teleportSeq && a.me().y >= 328);
});

test("admin: the backup holds the farm, an old backup keeps it, an open room follows a restore", async () => {
  const name = "Sao Luu";
  await player(name, { money: 500, ...farms(Date.now(), 3, 0) });
  const a = await enter(name);
  const url = encodeURIComponent(name);
  const backup = (await admin("GET", url)).shop;
  assert.equal(backup.livestock.animals.length, 3);
  const info = (await admin("GET", `${url}/decorations`)).livestock;
  assert.deepEqual([info.animals, info.workers, info.mill, info.species[0].name], [3, 1, true, "Gà"]);
  const { livestock: _none, ...old } = backup;
  assert.equal((await admin("PUT", `${url}/shop`, old)).livestock.animals, 3);
  assert.equal(a.live().animals.length, 3);
  await admin("PUT", `${url}/shop`, { livestock: { ...backup.livestock, animals: [] } });
  await until("room follows", () => a.live().animals.length === 0);
  await admin("PUT", `${url}/shop`, { livestock: backup.livestock });
  await until("brought back", () => a.live().animals.length === 3);
  assert.equal((await readShop(name))!.livestock.animals.length, 3);
});
