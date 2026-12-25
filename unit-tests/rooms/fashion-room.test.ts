// Fashion through a real server (own port, own temporary data folder) with SDK clients, no browser.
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
  DECOR_ROOMS, LEGACY_CHARACTERS, areaOf, tileKey, housesForSale, vietnamDay, FASHION, FASHION_ITEMS, FASHION_RESULT, ROOM_NAME, canPlaceDecoration, decodeLook, defaultLook, equip, scaled, usernameKey,
  type CreateCharacterResponse, type FashionAction, type FashionResultEvent, type PlayerFashionResponse, type ShopSave,
} from "../../shared/src/index.ts";
import { parseShopSave } from "../../server/src/persistence/ShopStore.ts";

const root = path.resolve(import.meta.dirname, "../..");
let server: ChildProcess;
let data = "";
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

before(async () => {
  data = await mkdtemp(path.join(tmpdir(), "boba-fashion-"));
  const probe = createServer().listen(0);
  await new Promise((r) => probe.once("listening", r));
  const { port } = probe.address() as AddressInfo;
  await new Promise((r) => probe.close(r));
  base = `http://localhost:${port}`;
  const env: NodeJS.ProcessEnv = { ...process.env, PORT: String(port), DATA_DIR: data, DEBUG_WARP: "1", ADMIN_TOKEN: "test", EVENTS_DEFAULT: "off", EVENTS_RECORD: "" };
  for (const name of ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "NODE_TEST_CONTEXT"]) delete env[name];
  server = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], { cwd: path.join(root, "server"), env, stdio: ["ignore", "pipe", "pipe"] });
  for (const out of [server.stdout!, server.stderr!]) out.on("data", (d) => (log += d));
  await until("server up", () => fetch(`${base}/health`).then((r) => r.ok, () => false), 60_000);
});
after(async () => {
  for (const room of rooms) await room.leave().catch(() => {});
  if (server && server.exitCode === null) {
    const gone = new Promise((r) => server.once("exit", r));
    server.kill();
    await Promise.race([gone, sleep(20_000).then(() => server.kill("SIGKILL"))]);
  }
  await rm(data, { recursive: true, force: true });
});

const idOf = (name: string) => `u_${createHash("sha256").update(usernameKey(name)).digest("hex").slice(0, 32)}`;
const file = (kind: "users" | "shops", name: string) => path.join(data, kind, `${idOf(name)}.json`);
const read = async (kind: "users" | "shops", name: string) => JSON.parse(await readFile(file(kind, name), "utf8").catch(() => "null"));
/** A player from before fashion: a user record with an old character and a shop save without a wardrobe. */
async function oldPlayer(name: string, save: Partial<ShopSave>, characterId = "maid") {
  for (const kind of ["users", "shops"]) await mkdir(path.join(data, kind), { recursive: true });
  const at = "2026-01-01T00:00:00.000Z";
  await writeFile(file("users", name), JSON.stringify({ version: 1, name, key: usernameKey(name), shopId: idOf(name), characterId, createdAt: at, lastSeenAt: at }));
  await writeFile(file("shops", name), JSON.stringify({ version: 1, money: 0, decorations: [], ...save }));
}
const status = async (name: string) => (await (await fetch(`${base}/player-fashion?username=${encodeURIComponent(name)}`)).json()) as PlayerFashionResponse;
const create = async (username: string, look: unknown, gift?: string) =>
  (await (
    await fetch(`${base}/player-fashion`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, look, gift }) })
  ).json()) as CreateCharacterResponse;

interface Seat { room: Room; ask(action: FashionAction): Promise<FashionResultEvent> }
async function enter(username: string, roomId?: string): Promise<Seat> {
  const client = new Client(base);
  const options = { username, deviceId: username };
  const room: Room = roomId ? await client.joinById(roomId, options) : await client.create(ROOM_NAME, options);
  rooms.push(room);
  const answers = new Map<number, FashionResultEvent>();
  room.onMessage("*", (type, message) => {
    if (type === FASHION_RESULT) answers.set((message as FashionResultEvent).requestId!, message as FashionResultEvent);
  });
  let seq = 0;
  return {
    room,
    ask: (action) => {
      const requestId = ++seq;
      room.send(FASHION, { ...action, requestId });
      return until(`answer to ${action.action}`, () => answers.get(requestId));
    },
  };
}
const playerIn = (room: Room, name: string) => [...((room.state as any)?.players?.values() ?? [])].find((p: any) => p.name === name) as any;

test("old player: asked again until done, one gift, everything else identical in the save", async () => {
  const name = "Cu Mot";
  const spots = DECOR_ROOMS.flatMap(({ floor }) => {
    for (let y = floor.minY; y <= floor.maxY; y += 20)
      for (let x = floor.minX; x <= floor.maxX; x += 20) if (canPlaceDecoration("chair", x, y, [])) return [{ kind: "chair", x, y, rotation: 1 }];
    return [];
  });
  assert.ok(spots.length > 0);
  assert.ok(spots.some((s) => areaOf(s) === "house"));
  const save = parseShopSave({
    version: 1, money: 54_321, rodLevel: 4, caught: { ca_ro: 3 }, decorations: spots, tiles: { [tileKey(4, 20, "floor")]: "path_dirt" },
    house: { kind: housesForSale()[0].id, cx: 25, cy: 14, paid: 123 }, eventGifts: { noel: { round: 1, amount: 2000, seen: true } },
    giftBoxDay: { day: vietnamDay(Date.now()), count: 3 }, progress: { xp: 900, shopShifts: 5, earnedMoney: 777 },
    farm: { cropsV2: true, plots: Array.from({ length: 24 }, (_, id) => ({ id, owned: id < 12, tilled: id < 4 })), storage: { seeds: { carrot: 2 } } },
  });
  assert.equal(save.house!.paid, 123);
  assert.ok(save.eventGifts!.noel && save.giftBoxDay && Object.keys(save.tiles!).length);
  const { wardrobe: _none, ...before } = save;
  await oldPlayer(name, before);

  assert.deepEqual(await status(name), { created: false, returning: true });
  assert.equal((await create(name, defaultLook("mai"))).error, "invalid"); // no gift picked
  assert.deepEqual(await status(name), { created: false, returning: true });
  // Two tabs / a double click at the same moment.
  const both = await Promise.all([create(name, defaultLook("mai"), "kimono"), create(name, defaultLook("mai"), "gau")]);
  assert.deepEqual(both.map((r) => r.ok).sort(), [false, true]);
  assert.equal(both.find((r) => !r.ok)!.error, "created");

  const saved = await until("wardrobe on disk", async () => ((await read("shops", name))?.wardrobe ? read("shops", name) : undefined));
  assert.equal(saved.wardrobe.owned.length, 1);
  for (const [field, value] of Object.entries(JSON.parse(JSON.stringify(before)))) {
    const strip = (v: any) => (field === "farm" || field === "livestock" ? { ...v, processedAt: 0 } : v); // their clocks run on
    assert.deepEqual(strip(saved[field]), strip(value), field);
  }
  assert.equal((await read("users", name)).characterId, "maid");
});

test("a shop saved before user records existed: a returning player, not stuck in the creator", async () => {
  const name = "Rất cũ";
  await mkdir(path.join(data, "shops"), { recursive: true });
  await writeFile(file("shops", name), JSON.stringify({ version: 1, money: 321, decorations: [] }));
  assert.deepEqual(await status(name), { created: false, returning: true });
  const res = await create(name, defaultLook("mai"), "ao_dai_trang");
  assert.equal(res.ok, true);
  const saved = await until("saved", async () => { const s = await read("shops", name); return s?.wardrobe?.created ? s : null; });
  assert.equal(saved.money, 321);
});

test("every old character, and every trace of an earlier visit, makes a returning player", async () => {
  for (const { id } of LEGACY_CHARACTERS) {
    const name = `Cu ${id.slice(0, 12)}`;
    await oldPlayer(name, {}, id);
    assert.deepEqual(await status(name), { created: false, returning: true }, id);
  }
  const plots = Array.from({ length: 24 }, (_, id) => ({ id, owned: id < 6 }));
  const traces: [string, unknown][] = [
    ["money", 5], ["rodLevel", 2], ["caught", { ca_ro: 1 }], ["farm", { cropsV2: true, plots }], ["progress", { xp: 15 }],
    ["tiles", { [tileKey(4, 20, "floor")]: "path_dirt" }], ["house", { kind: housesForSale()[0].id, cx: 25, cy: 14 }],
  ];
  for (const [field, value] of [...traces, ["nothing", 0] as const]) {
    const name = `Dau ${field}`;
    await writeFile(file("shops", name), JSON.stringify({ version: 1, money: 0, decorations: [], [field]: value }));
    assert.deepEqual(await status(name), { created: false, returning: field !== "nothing" }, field);
  }
});

test("new player: no record from looking, no gift, can join without an old character", async () => {
  const name = "Moi Hai";
  assert.deepEqual(await status(name), { created: false, returning: false });
  assert.equal(await read("users", name), null);
  const made = await create(name, defaultLook("tuan"), "kimono");
  assert.equal(made.ok, true);
  assert.equal(made.look!.items.bo, undefined);
  assert.equal((await status(name)).returning, false);
  const { room } = await enter(name);
  const me = await until("own player", () => playerIn(room, name));
  assert.equal(me.gender, "male"); // for older clients
  assert.equal(decodeLook(me.look).base, "tuan");
});

test("two players: buy once, dress up, seen by the other, own wallet, kept after a lost connection", async () => {
  const [host, guest] = ["Chu Ba", "Khach Ba"];
  await oldPlayer(host, { money: 40_000 });
  await oldPlayer(guest, { money: 40_000 }, "young_master");
  await create(host, defaultLook("mai"), "kimono");
  await create(guest, defaultLook("khoa"), "vest_trang");
  const a = await enter(host);
  const b = await enter(guest, a.room.roomId);
  const seen = (room: Room, name: string) => decodeLook(playerIn(room, name)?.look).items;
  await until("guest's own gift seen by the host", () => playerIn(a.room, guest) && seen(a.room, guest).bo === "vest_trang");
  assert.equal(seen(b.room, host).bo, "kimono");

  const price = scaled(FASHION_ITEMS.ao_tim.price);
  const buy = { action: "buy", kind: "item", id: "ao_tim" } as const;
  const twice = await Promise.all([b.ask(buy), b.ask(buy)]);
  assert.deepEqual(twice.map((r) => r.error), [undefined, "owned"]);
  await until("guest paid once", () => playerIn(a.room, guest).money === 40_000 - price);
  assert.equal(playerIn(a.room, host).money, 40_000);
  assert.equal((await a.ask({ action: "wear", look: equip(defaultLook("mai"), "ao_tim") })).error, "failed"); // the guest's shirt
  const hiem = Object.values(FASHION_ITEMS).find((i) => i.rarity === "hiem" && !i.event)!;
  assert.equal((await b.ask({ action: "buy", kind: "item", id: hiem.id })).error, "money");

  const look = equip(twice[0].wardrobe.look, "ao_tim");
  assert.equal((await b.ask({ action: "wear", look })).ok, true);
  await until("host sees the shirt", () => seen(a.room, guest).ao === "ao_tim" && !seen(a.room, guest).bo);

  // The connection dies right after a purchase was sent: paid and kept, and the same look comes back.
  b.room.reconnection.enabled = false;
  await b.ask({ action: "save_outfit", index: 0 });
  b.room.send(FASHION, { action: "buy", kind: "item", id: "ao_sao" });
  await sleep(150);
  (b.room.connection as any).transport.ws.terminate?.() ?? b.room.connection.close();
  await until("guest offline", () => playerIn(a.room, guest).online === false);
  const saved = await until("purchase on disk", async () => {
    const s = await read("shops", guest);
    return s?.wardrobe?.owned.includes("ao_sao") ? s : undefined;
  });
  assert.equal(saved.money, 40_000 - price - scaled(FASHION_ITEMS.ao_sao.price));
  const back = await enter(guest, a.room.roomId);
  const again = await back.ask(buy); // a retry after the lost answer costs nothing
  assert.equal(again.error, "owned");
  assert.ok(again.wardrobe.outfits[0]);
  assert.equal(seen(back.room, guest).ao, "ao_tim");
  assert.equal(playerIn(back.room, guest).money, saved.money);
});

test("client from before fashion: joins and plays, every character can do every action", async () => {
  const [host, guest] = ["Cu Bon", "Cu Nam"];
  await oldPlayer(host, { money: 100 }, "maid");
  await oldPlayer(guest, { money: 100 }, "schoolboy");
  const a = await enter(host);
  const b = await enter(guest, a.room.roomId);
  const me = await until("host", () => playerIn(b.room, host));
  const other = await until("guest", () => playerIn(b.room, guest));
  assert.deepEqual([me.character, me.gender, decodeLook(me.look).base], ["maid", "female", "mai"]);
  assert.equal(decodeLook(other.look).base, "khoa");
  assert.equal((await a.ask({ action: "buy", kind: "item", id: "ao_tim" })).error, "failed");
  for (const [message, field] of [["dance", "dancing"], ["tantrum", "tantrum"], ["sleep", "sleeping"]] as const) {
    a.room.send(message);
    await until(message, () => me[field]);
  }
  for (const [message, field] of [["carry", "carrying"], ["cradle", "carryArms"], ["hug", "hugWith"], ["kiss", "kissWith"]] as const) {
    const [seqA, seqB] = [me.teleportSeq, other.teleportSeq];
    a.room.send("debug_warp", { x: 300, y: 400 });
    b.room.send("debug_warp", { x: 330, y: 400 });
    // Both warps must be over: one arriving later would end a hug.
    await until("side by side", () => me.teleportSeq > seqA && other.teleportSeq > seqB);
    a.room.send(message);
    await until(message, () => me[field]);
    a.room.send(message);
    await until(`${message} over`, () => !me[field]);
  }
});

test("Christmas clothes are on sale only while the event runs; what was bought stays", async () => {
  const name = "Noel Sau";
  await oldPlayer(name, { money: 5_000_000 });
  await create(name, defaultLook("linh"), "kimono");
  const { room, ask } = await enter(name);
  await until("own player", () => playerIn(room, name));
  const setNoel = async (enabled: boolean) => {
    const res = await fetch(`${base}/admin/events/noel`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: "Bearer test" },
      body: JSON.stringify({ enabled, startAt: null, endAt: null }),
    });
    assert.equal(res.status, 200);
  };
  const [hat, other] = Object.values(FASHION_ITEMS).filter((i) => i.event === "noel" && (i.slot === "mu" || i.slot === "co")).sort((a) => (a.slot === "mu" ? -1 : 1));
  const buy = (id: string) => ask({ action: "buy", kind: "item", id });

  assert.deepEqual((await ask({ action: "get" })).activeEvents, []);
  assert.equal((await buy(hat.id)).ok, false);
  await setNoel(true);
  assert.deepEqual((await ask({ action: "get" })).activeEvents, ["noel"]);
  const bought = await buy(hat.id);
  assert.equal(bought.ok, true);
  await setNoel(false);
  assert.equal((await buy(other.id)).ok, false);
  const worn = await ask({ action: "wear", look: equip(bought.wardrobe.look, hat.id) });
  assert.equal(worn.ok, true);
  assert.ok(worn.wardrobe.owned.includes(hat.id));
  assert.equal(worn.wardrobe.look.items.mu, hat.id);
});
