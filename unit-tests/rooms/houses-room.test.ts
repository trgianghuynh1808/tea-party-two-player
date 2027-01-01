// Several houses through a real server with SDK clients: a client that knows them, and one from before (no JoinOptions.houses).
// Not part of `npm run test:unit`; run: node --import tsx --test unit-tests/rooms/houses-room.test.ts
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client, type Room } from "@colyseus/sdk";
import {
  HOUSE, HOUSES, HOUSE_ENTRY_SPAWN, HOUSE_WALLS_OFF, LANDING_GAP, LIVESTOCK, ROOM_NAME, SMALL_HOUSE_ROOM, YARD_SPAWN, areaOf, canStayInRoom, houseDoor, houseRoom, houseSlotAt, usernameKey, type HouseResultEvent,
} from "../../shared/src/index.ts";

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
  data = await mkdtemp(path.join(tmpdir(), "boba-houses-"));
  const probe = createServer().listen(0);
  await new Promise((r) => probe.once("listening", r));
  const { port } = probe.address() as AddressInfo;
  await new Promise((r) => probe.close(r));
  base = `http://localhost:${port}`;
  const env: NodeJS.ProcessEnv = { ...process.env, PORT: String(port), DATA_DIR: data, DEBUG_WARP: "1", EVENTS_DEFAULT: "off", EVENTS_RECORD: "" };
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
const me = (room: Room) => (room.state as any)?.players?.get(room.sessionId);

test("full-size rooms while everybody knows them, the small room of house #1 while somebody doesn't", async () => {
  const [small, big] = [HOUSES[0], HOUSES[HOUSES.length - 1]];
  await player("Chu Nha", {
    money: big.price * 3,
    house: { kind: big.id, cx: 16, cy: 12, paid: 1 },
    decorations: [[100, 200], [2000, 1500]].map(([x, y]) => ({ kind: "chair", x: HOUSE.x + x, y, rotation: 0 })),
  });
  await player("Khach Cu", {});
  const options = (username: string) => ({ username, deviceId: username, livestock: true });
  const host = await new Client(base).create(ROOM_NAME, { ...options("Chu Nha"), houses: true });
  const answers: HouseResultEvent[] = [];
  host.onMessage("house_result", (e: HouseResultEvent) => answers.push(e));
  host.onMessage("*", () => {});
  const state = await until("state", () => (host.state as any)?.houses?.list?.length && (host.state as any));
  assert.deepEqual([state.houses.enabled, state.houses.rooms, state.houses.list.length], [true, true, 4]);
  const room0 = houseRoom(0, big.id);
  const chairs = () => [...state.decorations].map((d: any) => [d.x, d.y]);
  assert.deepEqual(chairs(), [[room0.x + 100, 200], [room0.x + 2000, 1500]]);

  // A second house, in through its door, a chair far from the first screen.
  host.send("house_action", { action: "buy", kind: small.id, slot: 1, cx: 34, cy: 12 });
  await until("bought", () => answers.length);
  assert.deepEqual(answers[0], { action: "buy", ok: true, amount: -small.price, slot: 1 });
  const second = { kind: small.id, cx: 34, cy: 12 };
  const mat = houseDoor(second)!;
  host.send("debug_warp", { x: mat.outsideSpawn.x, y: mat.enter.top + 10 });
  host.send("use_door");
  await until("inside house 2", () => houseSlotAt(me(host)) === 1);
  const room1 = houseRoom(1, small.id);
  assert.deepEqual([me(host).x, me(host).y], [room1.entry.x, room1.entry.y]);
  host.send("buy_decoration", { kind: "chair", x: room1.x + 1100, y: 700 });
  await until("chair", () => state.decorations.length === 3);

  // Walking stays inside the walls of this house.
  await new Promise((r) => setTimeout(r, 300));
  host.send("debug_warp", { x: room1.x + 1170, y: 400 });
  const at = await until("warped", () => me(host).x === room1.x + 1170 && me(host));
  host.send("position", { x: room1.x + 1195, y: 400, direction: "right", teleportSeq: at.teleportSeq });
  await until("stopped by the wall", () => me(host).x > room1.x + 1170 && me(host).x < room1.x + 1195);

  // Somebody with an older game joins: only house #1, in the room they know; the host comes out of house #2.
  const guest = await new Client(base).joinById(host.roomId, options("Khach Cu"));
  guest.onMessage("*", () => {});
  await until("small rooms", () => !state.houses.rooms);
  assert.equal(areaOf(me(host)), "yard");
  assert.deepEqual(chairs(), [[HOUSE.x + 100, 200]]);
  const door = houseDoor(state.house)!;
  guest.send("debug_warp", { x: door.outsideSpawn.x, y: door.enter.top + 10 });
  guest.send("use_door");
  await until("guest inside", () => me(guest)?.x === HOUSE_ENTRY_SPAWN.x && me(guest).y === HOUSE_ENTRY_SPAWN.y);
  guest.send("debug_warp", { x: mat.outsideSpawn.x, y: mat.enter.top + 10 });
  guest.send("use_door");
  host.send("debug_warp", HOUSE_ENTRY_SPAWN);
  await until("host in the small room", () => me(host).x === HOUSE_ENTRY_SPAWN.x);
  assert.equal(areaOf(me(guest)), "yard", "house #2 stays shut");
  host.send("move_decoration", { id: state.decorations[0].id, x: HOUSE.x + 200, y: 220 });
  await until("moved", () => chairs()[0][0] === HOUSE.x + 200);
  host.send("move_decoration", { id: state.decorations[0].id, x: HOUSE.x + 640, y: 220 }); // past the small room
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual(chairs(), [[HOUSE.x + 200, 220]]);

  // They leave: everything is back, and the host stands on the same spot of the big room.
  await guest.leave();
  await until("full-size rooms", () => state.houses.rooms);
  assert.deepEqual([me(host).x, me(host).y], [room0.x + 300, 290]);
  assert.deepEqual(chairs().sort((a, b) => a[0] - b[0]), [[room0.x + 200, 220], [room0.x + 2000, 1500], [room1.x + 1100, 700]]);

  // A smaller house #1 sells what it can't hold and brings the host back to the door.
  host.send("debug_warp", { x: room0.x + 2500, y: 1600 });
  await until("far corner", () => me(host).x === room0.x + 2500);
  answers.length = 0;
  host.send("house_action", { action: "swap", slot: 0, from: big.id, kind: small.id, cx: 16, cy: 12 });
  const swapped = await until("swapped", () => answers[0]);
  assert.equal(swapped.ok, true);
  assert.equal(swapped.furniture?.count, 1);
  const entry = houseRoom(0, small.id).entry;
  await until("at the door", () => me(host).x === entry.x && me(host).y === entry.y);

  // Standing where the smaller room has its doormat: not on it, their game would walk them out.
  const swap = async (from: string, kind: string) => {
    answers.length = 0;
    host.send("house_action", { action: "swap", slot: 0, from, kind, cx: 16, cy: 12 });
    assert.equal((await until(`swapped for ${kind}`, () => answers[0])).ok, true);
  };
  await swap(small.id, HOUSES[1].id);
  host.send("debug_warp", { x: entry.x, y: room0.y + 785 });
  await until("on the spot", () => me(host).y === room0.y + 785);
  await swap(HOUSES[1].id, small.id);
  await until("off the doormat", () => me(host).x === entry.x && me(host).y === entry.y);
  await host.leave();
});

test("partition walls: built and walked around by who knows them, hidden while somebody doesn't", async () => {
  const kind = HOUSES[0].id;
  const box = houseRoom(0, kind);
  await player("Chu Tuong", { money: 100_000, house: { kind, cx: 16, cy: 12, paid: 1 } });
  await player("Khach Tuong", { money: 10_000 });
  await player("Khach Nha", {});
  const options = (username: string) => ({ username, deviceId: username, livestock: true, houses: true });
  const host = await new Client(base).create(ROOM_NAME, { ...options("Chu Tuong"), houseWalls: true });
  const refused: string[] = [];
  const listen = (room: Room) => {
    room.onMessage("interact_failed", (e: { reason: string }) => refused.push(e.reason));
    room.onMessage("*", () => {});
  };
  listen(host);
  const state = await until("state", () => (host.state as any)?.houses?.wallsOn && (host.state as any));
  const build = (room: Room, tool: string, x0: number, y0: number, x1 = x0, y1 = y0) => room.send("build_house_walls", { slot: 0, tool, x0, y0, x1, y1 });
  build(host, "house_wall_cream", 0, 10, 29, 10);
  await until("only from inside", () => refused.length === 1);
  host.send("debug_warp", box.entry);
  await until("inside", () => houseSlotAt(me(host)) === 0);
  build(host, "house_wall_cream", 0, 10, 29, 10);
  await until("wall", () => state.houses.walls.size === 30);
  build(host, "house_door", 8, 10);
  await until("door", () => state.houses.walls.get("0:8,10") === "house_door");

  // Reporting a spot inside the wall puts them back in front of it.
  host.send("debug_warp", { x: box.x + 500, y: box.y + 450 });
  const at = await until("at the wall", () => me(host).y === box.y + 450 && me(host));
  await new Promise((r) => setTimeout(r, 200));
  host.send("position", { x: box.x + 500, y: box.y + 430, direction: "up", teleportSeq: at.teleportSeq });
  await until("stopped", () => me(host).y < box.y + 450 && me(host).y >= box.y + 445);

  // A guest who knows walls adds with their own money and can't erase.
  const guest = await new Client(base).joinById(host.roomId, { ...options("Khach Tuong"), houseWalls: true });
  listen(guest);
  await until("guest in", () => me(guest));
  guest.send("debug_warp", box.entry);
  await until("guest inside", () => houseSlotAt(me(guest)) === 0);
  const before = me(guest).money;
  build(guest, "house_wall_wood", 20, 15);
  await until("guest's wall", () => state.houses.walls.size === 31 && me(guest).money < before);
  const said = refused.length;
  build(guest, "erase", 0, 0, 29, 19);
  await until("refused", () => refused.length === said + 1);
  assert.equal(state.houses.walls.size, 31);
  await guest.leave();
  await until("guest gone", () => state.players.size === 1);

  // Somebody whose game has the big rooms but no walls: hidden, not lost. The host walks into the wall's place meanwhile.
  const other = await new Client(base).joinById(host.roomId, options("Khach Nha"));
  listen(other);
  await until("hidden", () => !state.houses.wallsOn && state.houses.walls.size === 0);
  assert.equal(state.houses.rooms, true);
  const quiet = refused.length;
  build(host, "erase", 0, 10);
  await until("not now", () => refused.length === quiet + 1);
  host.send("debug_warp", { x: box.x + 500, y: box.y + 420 });
  await until("on the line", () => me(host).y === box.y + 420);
  await other.leave();
  await until("back", () => state.houses.wallsOn && state.houses.walls.size === 31);
  assert.ok(Math.abs(me(host).y - (box.y + 420)) >= 25, `pushed out of the wall: ${me(host).y - box.y}`);
  await host.leave();
});

test("somebody with a game from before several houses: no walls to see or to pay for, and all of them back when they leave", async () => {
  const kind = HOUSES[0].id;
  const box = houseRoom(0, kind);
  await player("Chu Vach", { money: 100_000, house: { kind, cx: 16, cy: 12, paid: 1 } });
  await player("Khach Xua", {});
  const options = (username: string) => ({ username, deviceId: username, livestock: true });
  const host = await new Client(base).create(ROOM_NAME, { ...options("Chu Vach"), houses: true, houseWalls: true });
  const refused: string[] = [];
  host.onMessage("interact_failed", (e: { reason: string }) => refused.push(e.reason));
  host.onMessage("*", () => {});
  const state = await until("state", () => (host.state as any)?.houses?.wallsOn && (host.state as any));
  const build = (tool: string, x0: number, y0: number, x1 = x0, y1 = y0) => host.send("build_house_walls", { slot: 0, tool, x0, y0, x1, y1 });
  host.send("debug_warp", box.entry);
  await until("inside", () => houseSlotAt(me(host)) === 0);
  build("house_wall_wood", 0, 5, 29, 5);
  await until("wall", () => state.houses.walls.size === 30);
  build("house_door", 8, 5);
  await until("door", () => state.houses.walls.get("0:8,5") === "house_door");
  const built = Object.fromEntries(state.houses.walls.entries());

  const old = await new Client(base).joinById(host.roomId, options("Khach Xua"));
  old.onMessage("*", () => {});
  await until("small room", () => !state.houses.rooms);
  assert.deepEqual([state.houses.wallsOn, state.houses.walls.size], [false, 0], "hidden along with the big rooms");
  const { money } = me(host);
  build("house_wall_wood", 2, 7, 5, 7);
  await until("refused", () => refused.length === 1);
  assert.equal(refused[0], HOUSE_WALLS_OFF);
  build("erase", 0, 0, 29, 19);
  await until("refused again", () => refused.length === 2);
  assert.deepEqual([me(host).money, state.houses.walls.size], [money, 0]);

  // The host stands where the wall comes back.
  host.send("debug_warp", { x: HOUSE.x + 500, y: HOUSE.y + 220 });
  await until("on the line", () => me(host).x === HOUSE.x + 500 && me(host).y === HOUSE.y + 220);
  await old.leave();
  await until("back", () => state.houses.rooms && state.houses.wallsOn && state.houses.walls.size === 30);
  assert.deepEqual(Object.fromEntries(state.houses.walls.entries()), built);
  assert.equal(houseSlotAt(me(host)), 0);
  assert.ok(Math.abs(me(host).y - (box.y + 220)) >= 25, `pushed out of the wall: ${me(host).y - box.y}`);
  assert.equal(me(host).money, money);
  build("house_wall_wood", 20, 8);
  await until("building works again", () => state.houses.walls.size === 31 && me(host).money < money);
  await host.leave();
});

test("the big room shrinks around the people inside: they stay in the house, wherever they stood, sat or lay", async () => {
  const kind = HOUSES[HOUSES.length - 1].id;
  const box = houseRoom(0, kind);
  await player("Chu Lau Dai", {
    money: 0,
    house: { kind, cx: 16, cy: 12, paid: 1 },
    decorations: [["bed_red_2", 1500, 900], ["chair", 2500, 300], ["chair", 200, 220]].map(([k, x, y]) => ({ kind: k, x: HOUSE.x + Number(x), y, rotation: 0 })),
  });
  await player("Khach Lau Dai", {});
  const options = (username: string) => ({ username, deviceId: username, livestock: true });
  const host = await new Client(base).create(ROOM_NAME, { ...options("Chu Lau Dai"), houses: true });
  host.onMessage("*", () => {});
  const state = await until("state", () => (host.state as any)?.houses?.rooms && (host.state as any));
  assert.equal(state.decorations.length, 3);
  const spot = () => [me(host).x, me(host).y];
  const small = [HOUSE_ENTRY_SPAWN.x, HOUSE_ENTRY_SPAWN.y];
  const back = [box.x + HOUSE_ENTRY_SPAWN.x - HOUSE.x, box.y + HOUSE_ENTRY_SPAWN.y - HOUSE.y];
  /** Somebody with an older game comes and goes; where the host is meanwhile and afterwards. */
  const visit = async () => {
    const old = await new Client(base).joinById(host.roomId, options("Khach Lau Dai"));
    old.onMessage("*", () => {});
    await until("small room", () => !state.houses.rooms);
    await new Promise((r) => setTimeout(r, 200)); // sleepers and sitters are looked after in the next tick
    const during = spot();
    await old.leave();
    await until("big room", () => state.houses.rooms);
    await new Promise((r) => setTimeout(r, 200));
    return [during, spot()];
  };
  const warp = async (x: number, y: number) => {
    host.send("debug_warp", { x, y });
    await until(`at ${x},${y}`, () => me(host).x === x && me(host).y === y);
  };

  // Past the small room: the livestock farm, the yard and the mini games have their boxes there. (300,420) and (300,345): below and on
  // its doormat, where their game would walk them out.
  for (const [x, y] of [[820, 220], [1400, 900], [1400, 1700], [2700, 1700], [2700, 200], [300, 420], [300, 345]]) {
    await warp(box.x + x, box.y + y);
    assert.deepEqual(await visit(), [small, back], `from ${x},${y}`);
  }
  // Inside the small room: the same spot of it.
  await warp(box.x + 400, box.y + 200);
  assert.deepEqual(await visit(), [[HOUSE.x + 400, HOUSE.y + 200], [box.x + 400, box.y + 200]]);

  // On furniture that gets hidden: up, and in the house. On furniture that stays: still on it.
  for (const [x, y, id] of [[1500, 960, "bedId"], [2500, 340, "seatId"]] as const) {
    await warp(box.x + x, box.y + y);
    host.send("interact");
    await until(id, () => me(host)[id]);
    assert.deepEqual(await visit(), [small, back], id);
    assert.deepEqual([me(host).bedId, me(host).seatId], ["", ""]);
  }
  await warp(box.x + 200, box.y + 260);
  host.send("interact");
  await until("sitting", () => me(host).seatId);
  const seat = spot();
  assert.deepEqual(await visit(), [[seat[0] - box.x + HOUSE.x, seat[1] - box.y + HOUSE.y], seat]);
  assert.ok(me(host).seatId, "still sitting");

  // Whoever isn't in a house stays where they are.
  host.send("interact");
  await until("up", () => !me(host).seatId);
  for (const [x, y] of [[LIVESTOCK.x + 77, 430], [YARD_SPAWN.x, YARD_SPAWN.y], [480, 400]]) {
    await warp(x, y);
    assert.deepEqual(await visit(), [[x, y], [x, y]]);
  }
  await host.leave();
});

test("coming back with an older game deep in the big room, next to a friend: both stay in the house", async () => {
  const kind = HOUSES[HOUSES.length - 1].id;
  const box = houseRoom(0, kind);
  await player("Chu Quay Lai", { house: { kind, cx: 16, cy: 12, paid: 1 } });
  await player("Ban Quay Lai", {});
  const options = (username: string) => ({ username, deviceId: username, livestock: true });
  for (const hold of ["carry", "hug", "kiss"]) {
    const host = await new Client(base).create(ROOM_NAME, { ...options("Chu Quay Lai"), houses: true });
    host.onMessage("*", () => {});
    const friend = await new Client(base).joinById(host.roomId, { ...options("Ban Quay Lai"), houses: true });
    friend.onMessage("*", () => {});
    const state = await until("state", () => (host.state as any)?.players?.size === 2 && (host.state as any));
    host.send("debug_warp", { x: box.x + 2700, y: box.y + 200 });
    friend.send("debug_warp", { x: box.x + 2730, y: box.y + 200 });
    await until("both inside", () => [...state.players.values()].every((p: any) => p.x >= box.x + 2700));
    host.send(hold);
    await until(hold, () => me(host).carrying || me(host).hugWith || me(host).kissWith);
    const again = await new Client(base).joinById(host.roomId, options("Ban Quay Lai"));
    again.onMessage("*", () => {});
    await until("small room", () => !state.houses.rooms && state.players.size === 2);
    const both = [...state.players.values()] as any[];
    for (const p of both) assert.deepEqual([p.carrying, p.carriedBy, p.hugWith, p.kissWith], ["", "", "", ""], hold);
    // One at the way in, the other beside them in the small room.
    const at = both.map((p) => Math.hypot(p.x - HOUSE_ENTRY_SPAWN.x, p.y - HOUSE_ENTRY_SPAWN.y)).sort((a, b) => a - b);
    assert.ok(at[0] === 0 && at[1] >= LANDING_GAP && at[1] < 2 * LANDING_GAP && both.every((p) => canStayInRoom(p, SMALL_HOUSE_ROOM)), `${hold}: ${at}`);
    await again.leave();
    await until("big room", () => state.houses.rooms);
    assert.equal(houseSlotAt(me(host)), 0);
    await host.leave();
  }
});

test("the map: a client goes into a house and back out to the shop's counter over the network; old clients are left alone", async () => {
  const kind = HOUSES[0].id;
  await player("Chu Ban Do", { house: { kind, cx: 16, cy: 12, paid: 1 } });
  await player("Khach Ban Do", {});
  const options = (username: string) => ({ username, deviceId: username, livestock: true });
  const host = await new Client(base).create(ROOM_NAME, { ...options("Chu Ban Do"), houses: true });
  const answers: { id: string; ok: boolean; reason?: string }[] = [];
  host.onMessage("map_travel_result", (e) => answers.push(e));
  host.onMessage("*", () => {});
  const state = await until("state", () => (host.state as any)?.houses?.rooms && (host.state as any));
  assert.equal(state.mapTravel, true);
  host.send("map_travel", { id: "entry:house:0" });
  await until("inside", () => houseSlotAt(me(host)) === 0);
  assert.deepEqual(answers, [{ id: "entry:house:0", ok: true }]);
  // Somebody with an older game sees the host come and go, and hears nothing about the map.
  const old = await new Client(base).joinById(host.roomId, options("Khach Ban Do"));
  const heard: string[] = [];
  old.onMessage("*", (type) => heard.push(String(type)));
  await until("small room", () => !state.houses.rooms);
  host.send("map_travel", { id: "station:black_tea" });
  await until("at the machine", () => areaOf(me(host)) === "shop");
  await until("the friend sees it", () => (old.state as any)?.players?.get(host.sessionId)?.y === me(host).y);
  host.send("map_travel", { id: "entry:house:0" });
  await until("in the small room", () => me(host).x === HOUSE_ENTRY_SPAWN.x);
  assert.ok(!heard.some((type) => type.startsWith("map_")));
  // Too many at once: every message is answered all the same.
  answers.length = 0;
  for (let i = 0; i < 12; i++) host.send("map_travel", { id: "door:shop" });
  await until("all answered", () => answers.length === 12);
  assert.ok(answers.some((a) => a.ok) && answers.some((a) => !a.ok));
  await old.leave();
  await host.leave();
});
