// Rooms of 5 through a real server (own port, own temporary data folder) with SDK clients, no browser.
// Not part of `npm run test:unit`; run: node --import tsx --test unit-tests/rooms/five-players-room.test.ts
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
  areaOf, ARRIVAL_SPAWN_POINTS, CARRY_REACH, doorAt, doorsWith, GamePhase, HOUSES, houseDoor, houseRoom, housesOf, houseSlotAt, JoinError, LANDING_GAP, mapLanding, mapPlaces, mapWorldOf, MAX_PLAYERS, Messages,
  PLAYER_COLORS, PLAYER_SPEED, POND_ENTRY_SPAWN, resolveCollisions, ROOM_NAME, ROOMS_PATH, samePlace, ServerEvents, SHOP_ENTRY_SPAWN, usernameKey, YARD, YARD_SPAWN,
  type DoorDef, type InviteResultEvent, type JoinOptions, type MapTravelResultEvent, type RoomsResponse,
} from "../../shared/src/index.ts";

const root = path.resolve(import.meta.dirname, "../..");
const SHIFT_SECONDS = 4;
const FULL = "Phòng đã đủ người";
let server: ChildProcess;
let data = "";
let base = "";
let log = "";
const open = new Set<Room>();

async function until<T>(what: string, get: () => T | Promise<T>, ms = 15_000): Promise<NonNullable<T>> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await get();
    if (value) return value as NonNullable<T>;
    if (Date.now() > end) assert.fail(`timed out: ${what}\n${log.slice(-1500)}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}

before(async () => {
  data = await mkdtemp(path.join(tmpdir(), "boba-five-"));
  for (const kind of ["users", "shops"]) await mkdir(path.join(data, kind), { recursive: true });
  const probe = createServer().listen(0);
  await new Promise((r) => probe.once("listening", r));
  const { port } = probe.address() as AddressInfo;
  await new Promise((r) => probe.close(r));
  base = `http://localhost:${port}`;
  const env: NodeJS.ProcessEnv = {
    ...process.env, PORT: String(port), DATA_DIR: data, DEBUG_WARP: "1", EVENTS_DEFAULT: "off", EVENTS_RECORD: "", SHIFT_SECONDS: String(SHIFT_SECONDS),
  };
  for (const name of ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "NODE_TEST_CONTEXT"]) delete env[name];
  server = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], { cwd: path.join(root, "server"), env, stdio: ["ignore", "pipe", "pipe"] });
  for (const out of [server.stdout!, server.stderr!]) out.on("data", (d) => (log += d));
  await until("server up", () => fetch(`${base}/health`).then((r) => r.ok, () => false), 60_000);
});
after(async () => {
  for (const room of open) await room.leave().catch(() => {});
  if (server && server.exitCode === null) {
    const gone = new Promise((r) => server.once("exit", r));
    server.kill();
    const timer = setTimeout(() => server.kill("SIGKILL"), 20_000);
    await gone;
    clearTimeout(timer);
  }
  await rm(data, { recursive: true, force: true });
});

let seq = 0;
/** A new name with a character and an empty shop, or this one. */
async function newPlayer(shop: object = {}): Promise<string> {
  const name = `Ban ${++seq}`;
  const id = `u_${createHash("sha256").update(usernameKey(name)).digest("hex").slice(0, 32)}`;
  const at = "2026-01-01T00:00:00.000Z";
  await writeFile(path.join(data, "users", `${id}.json`), JSON.stringify({ version: 1, name, key: usernameKey(name), shopId: id, characterId: "potion_boy", createdAt: at, lastSeenAt: at }));
  await writeFile(path.join(data, "shops", `${id}.json`), JSON.stringify({ version: 1, money: 0, decorations: [], ...shop }));
  return name;
}

const OLD: Partial<JoinOptions> = { bigRoom: undefined };
async function enter(username: string, roomId?: string, more: Partial<JoinOptions> = {}): Promise<Room> {
  const options = { username, deviceId: username, livestock: true, houses: true, houseWalls: true, bigRoom: true, ...more };
  const client = new Client(base);
  const room: Room = roomId ? await client.joinById(roomId, options) : await client.create(ROOM_NAME, options);
  open.add(room);
  room.onMessage("*", () => {});
  await until(`${username} in the room`, () => me(room));
  return room;
}
const me = (room: Room): any => (room.state as any)?.players?.get(room.sessionId);
const people = (room: Room): any[] => [...(room.state as any).players.values()];
async function seats(room: Room, count: number, limit: number) {
  await until(`${count} players, room for ${limit}`, () => people(room).length === count && (room.state as any).maxPlayers === limit);
}
/** Gone without "Rời", and the SDK doesn't come back by itself: the seat is kept. */
async function drop(room: Room) {
  room.reconnection.enabled = false;
  open.delete(room);
  await room.leave(false);
}
async function leave(room: Room) {
  open.delete(room);
  await room.leave();
}
const refused = (join: Promise<Room>, message: string | RegExp) =>
  assert.rejects(join, (e: any) => {
    assert.equal(e.code, JoinError.ROOM_FULL);
    if (typeof message === "string") assert.equal(e.message, message);
    else assert.match(e.message, message);
    return true;
  });
async function listed(roomId: string) {
  const { rooms } = (await (await fetch(`${base}${ROOMS_PATH}`)).json()) as RoomsResponse;
  const room = rooms.find((r) => r.id === roomId);
  return [room?.players.length, room?.maxPlayers];
}

async function fullRoom(hostShop: object = {}) {
  const names = [await newPlayer(hostShop)];
  for (let i = 1; i < MAX_PLAYERS; i++) names.push(await newPlayer());
  const rooms = [await enter(names[0])];
  for (const name of names.slice(1)) rooms.push(await enter(name, rooms[0].roomId));
  await seats(rooms[0], MAX_PLAYERS, MAX_PLAYERS);
  return { names, rooms };
}

/** Everybody on a spot of their own, at least `gap` apart, free, off the doormats, and the server lets each walk away. */
async function standApart(rooms: Room[], area: string, gap = 60) {
  const state = rooms[0].state as any;
  const doors = doorsWith(housesOf(state), true);
  const spots = rooms.map((room) => ({ x: me(room).x as number, y: me(room).y as number }));
  for (const [i, p] of spots.entries()) {
    assert.equal(areaOf(p), area);
    assert.deepEqual(resolveCollisions(p, state.tiles, housesOf(state), true), p, `spot ${i} of ${area} is free`);
    assert.ok(!doorAt(p, 24, doors), `spot ${i} of ${area} is on a doormat`);
    for (const q of spots.slice(i + 1)) assert.ok(samePlace(p, q) && Math.hypot(p.x - q.x, p.y - q.y) >= gap, `${area}: ${JSON.stringify([p, q])}`);
  }
  const step = PLAYER_SPEED / 10;
  for (const [i, room] of rooms.entries()) {
    // Away to a side where nothing stands, and back.
    const side = [step, -step].find((dx) => { const to = { x: spots[i].x + dx, y: spots[i].y }; return resolveCollisions(to, state.tiles, housesOf(state), true).x === to.x; });
    assert.ok(side, `spot ${i} of ${area}: no way to either side`);
    for (const [dx, direction] of [[side, "right"], [0, "left"]] as const) {
      const to = { x: spots[i].x + dx, y: spots[i].y };
      await new Promise((r) => setTimeout(r, 150)); // earns the way
      room.send(Messages.Position, { ...to, direction, teleportSeq: me(room).teleportSeq });
      await until(`player ${i} walks ${direction} in ${area}`, () => Math.abs(me(room).x - to.x) < 0.01 && Math.abs(me(room).y - to.y) < 0.01);
    }
  }
}

test("5 get in with a color and a spot each, in the yard, the tea shop and the restaurant; the 6th is refused", { timeout: 90_000 }, async () => {
  const { rooms } = await fullRoom();
  const [host] = rooms;
  assert.deepEqual(people(host).map((p) => p.colorIndex).sort(), [0, 1, 2, 3, 4]);
  assert.equal(new Set(PLAYER_COLORS).size, MAX_PLAYERS);
  assert.deepEqual(await listed(host.roomId), [5, 5]);
  await standApart(rooms, "yard");

  const sixth = await newPlayer();
  await refused(enter(sixth, host.roomId), FULL);
  await refused(enter(sixth, host.roomId, OLD), FULL);
  const answer = new Promise<InviteResultEvent>((r) => host.onMessage(ServerEvents.InviteResult, r));
  host.send(Messages.InvitePlayer, { target: sixth });
  assert.deepEqual(await answer, { target: sixth, ok: false, reason: FULL });

  for (const venue of ["shop", "restaurant"]) {
    host.send(Messages.StartShift, { venue });
    await until(`${venue} shift`, () => rooms.every((r) => (r.state as any).phase === GamePhase.Playing && areaOf(me(r)) === venue));
    await standApart(rooms, venue);
    await until("closing time", () => (host.state as any).phase === GamePhase.Ended);
  }
});

const at = (room: Room) => ({ x: me(room).x as number, y: me(room).y as number });
/** One after the other; the first one (nobody else is there) lands on `usual`. */
async function arrive(rooms: Room[], usual: { x: number; y: number }, go: (room: Room) => void | Promise<void>) {
  for (const [i, room] of rooms.entries()) {
    const seq = me(room).teleportSeq;
    await go(room);
    await until(`number ${i + 1} arrives near ${JSON.stringify(usual)}`, () => me(room).teleportSeq > seq && samePlace(me(room), usual));
    if (!i) assert.deepEqual(at(room), { x: usual.x, y: usual.y });
  }
}
/** Onto the middle of the mat, and through the door. */
const through = (door: DoorDef, side: "enter" | "exit") => async (room: Room) => {
  const mat = door[side];
  const seq = me(room).teleportSeq;
  room.send("debug_warp", { x: (mat.left + mat.right) / 2, y: (mat.top + mat.bottom) / 2 });
  await until("on the mat", () => me(room).teleportSeq > seq);
  room.send(Messages.UseDoor);
  await until("through the door", () => me(room).teleportSeq > seq + 1);
};

test("5 arrive at the same place one by one: by door, map, to fish and in a house, each on a spot of their own", { timeout: 120_000 }, async () => {
  const house = { kind: HOUSES[0].id, cx: 16, cy: 12, paid: 1 };
  const { rooms } = await fullRoom({ house, decorations: [{ kind: "chair", x: SHOP_ENTRY_SPAWN.x + 50, y: SHOP_ENTRY_SPAWN.y, rotation: 0 }] });
  const state = rooms[0].state as any;
  const doors = doorsWith(housesOf(state), true);
  assert.equal(doors.length, 6);
  for (const door of doors) {
    await arrive(rooms, door.insideSpawn, through(door, "enter"));
    await standApart(rooms, door.inside, LANDING_GAP);
    await arrive(rooms, door.outsideSpawn, through(door, "exit"));
    await standApart(rooms, "yard", LANDING_GAP);
  }

  for (const id of ["door:shop", "station:trash", "dock", "entry:farm", "entry:livestock", "entry:house:0"]) {
    const place = mapPlaces(mapWorldOf(state)).find((p) => p.id === id)!;
    await arrive(rooms, mapLanding(place, mapWorldOf(state))!, async (room) => {
      await new Promise((r) => setTimeout(r, 500)); // the rate limit
      const answer = new Promise<MapTravelResultEvent>((r) => room.onMessage(ServerEvents.MapTravelResult, r));
      room.send(Messages.MapTravel, { id });
      assert.deepEqual(await answer, { id, ok: true });
    });
    await standApart(rooms, place.area, LANDING_GAP);
  }
  assert.ok(rooms.every((room) => houseSlotAt(me(room)) === 0));

  await arrive(rooms, POND_ENTRY_SPAWN, (room) => room.send(Messages.StartFishing));
  await standApart(rooms, "pond", LANDING_GAP);
  for (const room of rooms) {
    room.send(Messages.Cast);
    await until("the hook is out", () => me(room).hookState && Math.abs(me(room).hookX - me(room).x) < 0.01);
  }
});

test("arriving where somebody stands: carried along, a house sold with people in it, a new player, and a client from before", { timeout: 90_000 }, async () => {
  const house = { kind: HOUSES[0].id, cx: 16, cy: 12, paid: 1 };
  const rooms = [await enter(await newPlayer({ house }))];
  for (let i = 1; i < 4; i++) rooms.push(await enter(await newPlayer(), rooms[0].roomId));
  const [host, a, b, c] = rooms;
  const state = host.state as any;
  const shop = doorsWith(housesOf(state), true)[0];

  // Whoever is carried is not in their carrier's way, and comes to the same spot.
  await lineUp([a, b], [0, 40]);
  a.send(Messages.Carry);
  await until("carried", () => me(b).carriedBy === a.sessionId);
  await through(shop, "enter")(a);
  await until("both inside", () => samePlace(me(b), SHOP_ENTRY_SPAWN));
  assert.deepEqual([at(a), at(b)], [SHOP_ENTRY_SPAWN, SHOP_ENTRY_SPAWN]);
  a.send(Messages.Carry);
  await until("put down", () => !me(b).carriedBy);

  // The house goes while all four are in it: they come out in front of it, side by side.
  const door = houseDoor(house, houseRoom(0, house.kind))!;
  await arrive(rooms, door.insideSpawn, through(door, "enter"));
  host.send("house_action", { action: "sell", slot: 0, from: house.kind });
  await until("out", () => rooms.every((room) => areaOf(me(room)) === "yard"));
  await standApart(rooms, "yard", LANDING_GAP);

  // c waits where the next new player would appear.
  const spot = ARRIVAL_SPAWN_POINTS[4];
  c.send("debug_warp", spot);
  await until("c waits", () => me(c).x === spot.x && me(c).y === spot.y);
  const next = await enter(await newPlayer(), host.roomId);
  assert.equal(me(next).colorIndex, 4);
  await standApart([c, next], "yard", LANDING_GAP);

  // Two with an older game: the same, and nobody is pulled back when they walk on.
  const old = [await enter(await newPlayer(), undefined, { ...OLD, houses: undefined, houseWalls: undefined, livestock: undefined })];
  old.push(await enter(await newPlayer(), old[0].roomId, { ...OLD, houses: undefined, houseWalls: undefined, livestock: undefined }));
  await arrive(old, SHOP_ENTRY_SPAWN, through(shop, "enter"));
  await standApart(old, "shop", LANDING_GAP);
  await arrive(old, YARD_SPAWN, through(shop, "exit"));
  const seqs = old.map((room) => me(room).teleportSeq);
  await standApart(old, "yard", LANDING_GAP);
  assert.deepEqual(old.map((room) => me(room).teleportSeq), seqs);
});

test("one of 5 drops: the seat is kept, and they come back to the same place and color", { timeout: 60_000 }, async () => {
  const { names, rooms } = await fullRoom();
  const [host] = rooms;
  const was = { x: me(rooms[3]).x, y: me(rooms[3]).y, colorIndex: me(rooms[3]).colorIndex };
  await drop(rooms[3]);
  await until("away", () => people(host).some((p) => p.name === names[3] && !p.online));
  await refused(enter(await newPlayer(), host.roomId), FULL);
  await refused(enter(names[3], host.roomId, OLD), /tải lại trang/);
  const back = await enter(names[3], host.roomId);
  assert.deepEqual({ x: me(back).x, y: me(back).y, colorIndex: me(back).colorIndex }, was);
  await until("online again", () => people(host).length === 5 && people(host).every((p) => p.online));
  assert.equal((host.state as any).maxPlayers, 5);

  // Somebody leaves for good: the next one gets the color and the spot that are free.
  const free = me(rooms[1]).colorIndex;
  await leave(rooms[1]);
  await seats(host, 4, 5);
  const next = await enter(await newPlayer(), host.roomId);
  assert.equal(me(next).colorIndex, free);
  assert.equal(new Set(people(next).map((p) => `${p.x},${p.y}`)).size, 5);
});

test("7 knock at once: exactly 4 join the host", { timeout: 60_000 }, async () => {
  const host = await enter(await newPlayer());
  const names = await Promise.all(Array.from({ length: 7 }, newPlayer));
  const results = await Promise.allSettled(names.map((name) => enter(name, host.roomId)));
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 4);
  for (const r of results) if (r.status === "rejected") assert.deepEqual([r.reason.code, r.reason.message], [JoinError.ROOM_FULL, FULL]);
  await seats(host, 5, 5);
  assert.deepEqual(people(host).map((p) => p.colorIndex).sort(), [0, 1, 2, 3, 4]);
});

test("with an older client in, the room takes 2; without them 5 again", { timeout: 60_000 }, async () => {
  const host = await enter(await newPlayer());
  await seats(host, 1, 5);
  const oldName = await newPlayer();
  const old = await enter(oldName, host.roomId, OLD);
  await seats(host, 2, 2);
  assert.deepEqual(await listed(host.roomId), [2, 2]);
  const third = await newPlayer();
  await refused(enter(third, host.roomId), FULL);

  // Back with the new version (page reloaded): room for the third.
  await drop(old);
  const reloaded = await enter(oldName, host.roomId);
  await seats(host, 2, 5);
  const guest = await enter(third, host.roomId);
  await seats(host, 3, 5);
  await refused(enter(await newPlayer(), host.roomId, OLD), /tải lại trang/);

  await leave(guest);
  await leave(reloaded);
  await seats(host, 1, 5);
  await enter(await newPlayer(), host.roomId, OLD);
  await seats(host, 2, 2);
});

test("an older client as the host: 2 players", { timeout: 60_000 }, async () => {
  const host = await enter(await newPlayer(), undefined, OLD);
  await seats(host, 1, 2);
  await enter(await newPlayer(), host.roomId);
  await refused(enter(await newPlayer(), host.roomId), FULL);
});

/** Puts the players in a row on the free street, each this far right of the first. */
async function lineUp(rooms: Room[], xs: number[]) {
  for (const [i, room] of rooms.entries()) {
    const seq = me(room).teleportSeq;
    room.send("debug_warp", { x: -1100 + xs[i], y: YARD.y + 480 });
    await until("warped", () => me(room).teleportSeq > seq);
  }
}
const PAIRS = [
  { message: Messages.Carry, with: (p: any) => p.carrying, back: (p: any) => p.carriedBy },
  { message: Messages.Cradle, with: (p: any) => p.carrying, back: (p: any) => p.carriedBy },
  { message: Messages.Hug, with: (p: any) => p.hugWith, back: (p: any) => p.hugWith },
  { message: Messages.Kiss, with: (p: any) => p.kissWith, back: (p: any) => p.kissWith },
];

test("carry, hold, hug and kiss: the nearest free player, never one who is in a pair", { timeout: 90_000 }, async () => {
  const names = [await newPlayer(), await newPlayer(), await newPlayer(), await newPlayer()];
  const a = await enter(names[0]);
  const [b, c] = [await enter(names[1], a.roomId), await enter(names[2], a.roomId)];
  const seen = (room: Room): any => (a.state as any).players.get(room.sessionId);
  const failed: string[] = [];
  const hear = (room: Room) => room.onMessage(ServerEvents.InteractFailed, (e: { reason: string }) => failed.push(e.reason));
  hear(c);

  for (const pair of PAIRS) {
    // Whoever of the two came into the room first: only the distance counts.
    for (const [near, far] of [[b, c], [c, b]]) {
      await lineUp([a, near, far], [0, 60, -90]);
      a.send(pair.message);
      await until(`${pair.message} with the nearer`, () => pair.with(seen(a)) === near.sessionId && pair.back(seen(near)) === a.sessionId);
      assert.equal(pair.back(seen(far)) || pair.with(seen(far)), "");
      a.send(pair.message);
      await until("let go", () => !pair.with(seen(a)) && !pair.back(seen(near)));
    }
    // c stands beside the pair a + b: nobody is free, and the pair stays one, whatever c presses.
    await lineUp([a, b, c], [0, 50, 90]);
    a.send(pair.message);
    await until("a pair", () => pair.with(seen(a)) === b.sessionId);
    for (const other of PAIRS) {
      failed.length = 0;
      c.send(other.message);
      assert.equal(await until("refused", () => failed[0]), "Người kia đang bận");
    }
    assert.deepEqual([pair.with(seen(a)), pair.back(seen(b))], [b.sessionId, a.sessionId]);
    assert.deepEqual([seen(c).carrying, seen(c).carriedBy, seen(c).hugWith, seen(c).kissWith], ["", "", "", ""]);

    // A fourth one is free, further away than the two: c takes them, and both pairs stand.
    const d = await enter(names[3], a.roomId);
    await lineUp([d], [90 + CARRY_REACH - 5]);
    c.send(pair.message);
    await until("c with d", () => pair.with(seen(c)) === d.sessionId && pair.back(seen(d)) === c.sessionId);
    assert.deepEqual([pair.with(seen(a)), pair.back(seen(b))], [b.sessionId, a.sessionId]);
    // c lets go: only their own pair ends.
    c.send(pair.message);
    await until("c alone", () => !pair.with(seen(c)) && !pair.back(seen(d)));
    assert.deepEqual([pair.with(seen(a)), pair.back(seen(b))], [b.sessionId, a.sessionId]);
    await leave(d);
    a.send(pair.message);
    await until("a alone", () => !pair.with(seen(a)) && !pair.back(seen(b)));
  }

  // The nearest lost connection: the other one. Out of everybody's reach: told so.
  await lineUp([a, b, c], [0, 90, 40]);
  await drop(b);
  await until("b away", () => !seen(b).online);
  await lineUp([a], [60]);
  c.send(Messages.Hug);
  await until("c hugs a", () => seen(c).hugWith === a.sessionId);
  c.send(Messages.Hug);
  await until("let go", () => !seen(c).hugWith);
  await lineUp([c], [60 + CARRY_REACH + 20]);
  failed.length = 0;
  c.send(Messages.Carry);
  assert.match(await until("refused", () => failed[0]), /xa quá/);
});
