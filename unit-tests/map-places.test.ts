// The map: its list of places, where people land and when they can't go (shared/src/mapPlaces.ts, BobaShopRoom).
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  ALL_STATIONS, BUILD_TILE, DECORATION_CATALOG, FARM, FARM_BUILD_COL0, FARM_BUILD_COLS, FARM_BUILD_ROW0, FARM_BUILD_ROWS, GamePhase, HOUSES, INTERACT_RANGE,
  LIVESTOCK_BARNS, MINIGAME, MINIGAME_ENTER_ZONE, MINIGAME_PROTOCOL, PLAYER_RADIUS, areaOf, bedSpots, canBuildCell, cellRect, distanceToBox, doorAt, doorsWith,
  farmLandSpot, findInteractTarget, houseDoor, houseFrontCells, houseName, houseRoom, houseSlotAt, inRect, mapLanding, mapPlaces, planTravel, resolveCollisions, samePlace, seatSpots,
  FARM_ENTRY_SPAWN, LANDING_GAP, footprintBox, landingNear, stepMovement,
  tileKey, travelBlockedReason, type MapPlace, type MapWorld, type PlacedDecoration,
} from "../shared/src/index.ts";

const SPOTS = [[16, 12], [34, 12], [16, 28], [34, 28]];
const houseAt = (slot: number, kind = HOUSES[slot * 4].id) => ({ kind, cx: SPOTS[slot][0], cy: SPOTS[slot][1], paid: 1 });
const BED = DECORATION_CATALOG.find((d) => d.role === "bed" && d.layer === "object")!;
const CHAIR = DECORATION_CATALOG.find((d) => d.kind === "chair")!;
const plots = (lands: number[]) => Array.from({ length: 24 }, (_, id) => ({ id, owned: lands.includes(Math.floor(id / 6)) }));

interface Setup { tiles?: [string, string][]; walls?: [string, string][]; decorations?: PlacedDecoration[]; houses?: number; rooms?: boolean; bare?: boolean }
/** Everything bought, unless `bare`. */
function world({ tiles = [], walls = [], decorations = [], houses = 4, rooms = true, bare = false }: Setup = {}): MapWorld {
  return {
    tiles: new Map(tiles),
    decorations,
    houses: { list: Array.from({ length: houses }, (_, slot) => houseAt(slot)), rooms, walls: new Map(walls) },
    farm: { plots: plots(bare ? [] : [0, 1, 2, 3]), workers: bare ? 0 : 1, birds: bare ? 0 : 1 },
    livestock: { barns: bare ? [] : LIVESTOCK_BARNS.map((b) => b.id), hasMill: !bare },
    minigame: true,
  };
}
const walks = (w: MapWorld, p: { x: number; y: number }) => {
  const at = resolveCollisions(p, w.tiles, w.houses, !!w.livestock, w.minigame);
  return Math.hypot(at.x - p.x, at.y - p.y) < 0.01;
};
/** Can somebody walk from `from` onto a doormat or, in the yard, onto the street? An own walk, apart from the code under test. */
function getsOut(w: MapWorld, from: { x: number; y: number }): boolean {
  const doors = doorsWith(w.houses, !!w.livestock);
  const yard = areaOf(from) === "yard";
  const STEP = yard ? 8 : 2; // the restaurant's kitchen has lanes exactly as wide as a player
  const exit = doors.find((d) => d.inside === areaOf(from) && (d.house === undefined || d.house === houseSlotAt(from)))?.exit;
  const goal = yard || !exit ? { x: -100, y: 1400 } : { x: (exit.left + exit.right) / 2, y: (exit.top + exit.bottom) / 2 };
  const far = ([i, j]: number[]) => Math.hypot(from.x + i * STEP - goal.x, from.y + j * STEP - goal.y);
  const seen = new Set<string>();
  const queue = [[0, 0]];
  while (queue.length) {
    const [i, j] = queue.pop()!;
    const p = { x: from.x + i * STEP, y: from.y + j * STEP };
    if (seen.has(`${i},${j}`) || !samePlace(p, from) || !walks(w, p)) continue;
    seen.add(`${i},${j}`);
    if (yard ? p.x < -20 : doorAt(p, 0, doors)) return true;
    queue.push(...[[i + 1, j], [i, j + 1], [i, j - 1], [i - 1, j]].sort((a, b) => far(b) - far(a))); // nearest to the exit is tried first
  }
  return false;
}
function check(w: MapWorld, place: MapPlace) {
  const plan = planTravel(place.id, w);
  assert.ok(plan.ok, `${place.id}: ${!plan.ok && plan.reason}`);
  const at = plan.landing;
  const what = `${place.id} at ${at.x},${at.y}`;
  assert.equal(areaOf(at), place.area, what);
  assert.equal(place.area === "house" ? houseSlotAt(at) : undefined, place.area === "house" ? place.house : undefined, what);
  assert.ok(walks(w, at), `${what}: stuck`);
  assert.equal(doorAt(at, 24, doorsWith(w.houses, true)), undefined, `${what}: on a doormat`);
  assert.ok(!inRect(at, MINIGAME_ENTER_ZONE, 24), what);
  assert.ok(distanceToBox(at, place.box) <= place.reach, `${what}: too far`);
  assert.ok(getsOut(w, at), `${what}: shut in`);
  if (["station", "bed", "seat"].includes(place.kind)) {
    const target = findInteractTarget(at, [], bedSpots(w.decorations, w.tiles.entries()), at.direction, seatSpots(w.decorations, w.tiles.entries()));
    const id = target?.type === "station" ? target.def.id : target?.type === "bed" ? target.bed.id : target?.type === "seat" ? target.seat.id : "";
    assert.equal(`${target?.type}:${id}`, place.id, `${what}: the action key`);
    assert.ok(place.reach < INTERACT_RANGE);
  }
  return at;
}

test("every place can be reached and used at once: nobody is stuck, shut in or on a doormat", () => {
  const room = houseRoom(1, houseAt(1).kind);
  const w = world({
    decorations: [
      { id: "b1", kind: BED.kind, x: room.x + 300, y: 400 },
      { id: "c1", kind: "chair", x: room.x + 700, y: 300 },
      { id: "c2", kind: "chair", x: 400, y: 420 },
    ],
    tiles: [[tileKey(25, 25, "structure"), "decor_chair"]],
  });
  const places = mapPlaces(w);
  assert.equal(new Set(places.map((p) => p.id)).size, places.length);
  for (const place of places) {
    assert.ok(place.label && Number.isFinite(place.x) && Number.isFinite(place.y), place.id);
    check(w, place);
  }
  const has = (...ids: string[]) => ids.forEach((id) => assert.ok(places.some((p) => p.id === id), id));
  has("door:shop", "door:restaurant", "door:pond", "door:farm", "door:livestock", "door:minigame", "dock", "mill", "nest", "workers:farm", "workers:livestock");
  has(...ALL_STATIONS.map((s) => `station:${s.id}`), ...LIVESTOCK_BARNS.map((b) => `barn:${b.id}`), ...[0, 1, 2, 3].flatMap((n) => [`land:${n}`, `door:house:${n}`, `entry:house:${n}`]));
  has("bed:b1", "seat:c1", "seat:c2", "seat:yard:25,25");
});

test("what isn't bought or open is not on the map", () => {
  const ids = (w: MapWorld) => mapPlaces(w).map((p) => p.id);
  const bare = ids(world({ bare: true, houses: 0 }));
  for (const prefix of ["land:", "barn:", "mill", "nest", "workers:farm", "door:house", "entry:house", "bed:", "seat:"]) assert.ok(!bare.some((id) => id.startsWith(prefix)), prefix);
  assert.ok(!ids({ ...world(), livestock: undefined }).some((id) => /livestock|barn|mill/.test(id)));
  assert.ok(!ids({ ...world(), minigame: false }).includes("door:minigame"));
  assert.deepEqual(ids({ ...world({ bare: true }), farm: { plots: plots([2]), workers: 0, birds: 0 } }).filter((id) => id.startsWith("land:")), ["land:2"]);
  // While only the small room is in use, the other houses are shut.
  const small = world({ rooms: false });
  assert.deepEqual(ids(small).filter((id) => id.includes("house")), ["door:house:0", "entry:house:0"]);
  for (const place of mapPlaces(small)) check(small, place);
  for (const id of ["door:house:3", "station:nothing", "", undefined, null, 5, { x: 1, y: 2 }]) assert.equal(planTravel(id, world({ houses: 3 })).ok, false, String(id));
});

test("furniture everywhere: still next to the thing, not on top of furniture when there is free floor", () => {
  const decorations: PlacedDecoration[] = [];
  for (let x = 120; x < 900; x += 70) for (let y = 190; y < 560; y += 110) decorations.push({ id: `c${x},${y}`, kind: "chair", x, y });
  const w = world({ decorations });
  for (const place of mapPlaces(w).filter((p) => p.area === "shop" && p.kind !== "seat")) {
    const at = check(w, place);
    assert.ok(!decorations.some((d) => Math.abs(d.x - at.x) < CHAIR.width / 2 && Math.abs(d.y - at.y) < CHAIR.height / 2), `${place.id} on a chair`);
  }
});

test("walls and fences of the players: never inside them or behind them", () => {
  // The whole yard full of props, except what a house needs free.
  const open = new Set([0, 1, 2, 3].flatMap((slot) => houseFrontCells(houseAt(slot))).map((c) => `${c.cx},${c.cy}`));
  const ring = (x0: number, y0: number, x1: number, y1: number) => {
    const cells: [string, string][] = [];
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) if ((cx === x0 || cx === x1 || cy === y0 || cy === y1) && canBuildCell(cx, cy) && !open.has(`${cx},${cy}`)) cells.push([tileKey(cx, cy, "structure"), "wall_brick"]);
    return cells;
  };
  // House 1 walled in completely: refused. The same with a gap: fine.
  const { cx, cy } = houseAt(1);
  const shut = ring(cx - 2, cy - 2, cx + 12, cy + 10);
  const closed = planTravel("door:house:1", world({ tiles: shut }));
  assert.equal(closed.ok, false);
  const gap = world({ tiles: shut.slice(1).filter(([key]) => key !== tileKey(cx + 4, cy + 10, "structure")) });
  check(gap, mapPlaces(gap).find((p) => p.id === "door:house:1")!);
  // A garden land fenced in all around: next to the fence, outside.
  const land = farmLandSpot(0);
  const fence: [string, string][] = [];
  for (let c = FARM_BUILD_COL0; c < FARM_BUILD_COL0 + FARM_BUILD_COLS; c++) {
    for (let r = FARM_BUILD_ROW0; r < FARM_BUILD_ROW0 + FARM_BUILD_ROWS; r++) {
      const box = cellRect(c, r);
      const beside = box.right > land.x - 240 && box.left < land.x + 240 && box.bottom > land.y - 160 && box.top < land.y + 160;
      if (beside && canBuildCell(c, r)) fence.push([tileKey(c, r, "structure"), "fence"]);
    }
  }
  const garden = world({ tiles: fence });
  assert.ok(fence.length > 5 && fence.every(([key]) => key));
  for (const place of mapPlaces(garden).filter((p) => p.area === "farm")) {
    const plan = planTravel(place.id, garden);
    if (plan.ok) check(garden, place);
    else assert.equal(place.id, "land:0");
  }
  // Every free cell of the garden is a wall: only what can't be built on is left, and that must still do for the way in.
  const full: [string, string][] = [];
  for (let c = FARM_BUILD_COL0; c < FARM_BUILD_COL0 + FARM_BUILD_COLS; c++) for (let r = FARM_BUILD_ROW0; r < FARM_BUILD_ROW0 + FARM_BUILD_ROWS; r++) if (canBuildCell(c, r)) full.push([tileKey(c, r, "structure"), "wall_wood"]);
  const packed = world({ tiles: full });
  for (const place of mapPlaces(packed).filter((p) => p.area === "farm")) {
    const at = mapLanding(place, packed);
    if (at) assert.ok(walks(packed, at), place.id);
  }
  assert.ok(mapLanding(mapPlaces(packed).find((p) => p.id === "entry:farm")!, packed));
  assert.ok(FARM.x % BUILD_TILE === 0);
});

test("house names: numbered once the yard has more than one, the same for the door and the way in", () => {
  const label = HOUSES[0].label;
  assert.equal(houseName([houseAt(0)], 0), label);
  assert.equal(houseName([undefined, undefined, houseAt(2)], 2), HOUSES[8].label);
  assert.equal(houseName([houseAt(0), houseAt(1, HOUSES[0].id)], 1), `${label} (nhà 2)`);
  assert.equal(houseName([houseAt(0), houseAt(1)], 0), `${label} (nhà 1)`);
  const places = mapPlaces(world({ houses: 3 }));
  const name = houseName([houseAt(0), houseAt(1), houseAt(2)], 2);
  assert.equal(places.find((p) => p.id === "door:house:2")!.label, name);
  assert.equal(places.find((p) => p.id === "entry:house:2")!.label, `Trong ${name}`);
});

test("partition walls: not into a walled-off corner of a house", () => {
  const room = houseRoom(0, houseAt(0).kind);
  const bed = { id: "far", kind: BED.kind, x: room.x + 200, y: room.y + 200 };
  const line = (gap: number): [string, string][] => Array.from({ length: room.width / BUILD_TILE }, (_, cx): [string, string] => [`0:${cx},9`, "house_wall_cream"]).filter(([key]) => key !== `0:${gap},9`);
  const shut = planTravel("bed:far", world({ decorations: [bed], walls: line(-1) }));
  assert.equal(shut.ok, false);
  const open = world({ decorations: [bed], walls: [...line(20)] });
  const wide = { ...open, houses: { ...(open.houses as object), walls: new Map(line(20).filter(([key]) => key !== "0:21,9")) } as MapWorld["houses"] };
  check(wide, mapPlaces(wide).find((p) => p.id === "bed:far")!);
  check(world({ decorations: [bed], walls: line(-1) }), mapPlaces(world()).find((p) => p.id === "entry:house:0")!);
});

type Spot = { x: number; y: number };
/** getsOut with real steps, sliding along what stands in the way: off the grid, lanes as wide as a player need it. */
function slidesOut(w: MapWorld, from: Spot): boolean {
  if (getsOut(w, from)) return true;
  const doors = doorsWith(w.houses, !!w.livestock);
  const seen = new Set<string>();
  const queue = [from];
  while (queue.length) {
    const p = queue.pop()!;
    const key = `${Math.round(p.x)},${Math.round(p.y)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (areaOf(from) === "yard" ? p.x < -20 : doorAt(p, 0, doors)) return true;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) queue.push(stepMovement(p, dx, dy, 1 / 60, w.tiles, w.houses, !!w.livestock, w.minigame));
  }
  return false;
}
const PEOPLE = 5;
/** `PEOPLE` arrive one after the other where `next` puts them, and all stay. */
function crowd(w: MapWorld, what: string, next: (others: Spot[]) => Spot): Spot[] {
  const spots: Spot[] = [];
  for (let i = 0; i < PEOPLE; i++) {
    const at = next(spots);
    const who = `${what}: number ${i + 1} at ${at.x},${at.y}`;
    assert.ok(walks(w, at), `${who}: stuck`);
    assert.ok(slidesOut(w, at), `${who}: shut in`);
    assert.equal(doorAt(at, 24, doorsWith(w.houses, true)), undefined, `${who}: on a doormat`);
    assert.ok(areaOf(at) !== "yard" || !inRect(at, MINIGAME_ENTER_ZONE, 24), `${who}: on the mini game mat`);
    for (const other of spots) {
      assert.ok(samePlace(at, other), `${who}: another place`);
      assert.ok(Math.hypot(at.x - other.x, at.y - other.y) >= LANDING_GAP, `${who}: on top of ${other.x},${other.y}`);
    }
    if (i) for (const piece of w.decorations) assert.ok(!samePlace(piece, at) || !inRect(at, footprintBox(piece)!), `${who}: on ${piece.id}`);
    spots.push({ x: at.x, y: at.y });
  }
  return spots;
}
const furnished = () => {
  const room = houseRoom(1, houseAt(1).kind);
  return world({
    decorations: [
      { id: "b1", kind: BED.kind, x: room.x + 300, y: 400 },
      { id: "c1", kind: "chair", x: room.entry.x + 50, y: room.entry.y },
      { id: "c2", kind: "chair", x: 430, y: 530 },
      { id: "c3", kind: "chair", x: 530, y: 530 },
    ],
  });
};

test("five go to the same place on the map: a spot each, the first one the usual", () => {
  for (const w of [furnished(), world({ rooms: false })]) {
    for (const place of mapPlaces(w)) {
      const spots = crowd(w, place.id, (others) => {
        const plan = planTravel(place.id, w, others);
        assert.ok(plan.ok, place.id);
        return plan.landing;
      });
      const { x, y } = mapLanding(place, w)!;
      assert.deepEqual(spots[0], { x, y }, place.id);
      // Somebody far away, or in another area, changes nothing.
      assert.deepEqual(mapLanding(place, w, [{ x: x + LANDING_GAP, y }, { x: -1000, y: 2500 }]), mapLanding(place, w), place.id);
    }
  }
});

test("five through the same door, in and out: a spot each, the first one the usual", () => {
  for (const w of [furnished(), world({ rooms: false })]) {
    for (const door of doorsWith(w.houses, true)) {
      for (const spawn of [door.insideSpawn, door.outsideSpawn]) {
        const spots = crowd(w, `${door.inside} ${door.house ?? ""}`, (others) => landingNear(spawn, others, w));
        assert.deepEqual(spots[0], { x: spawn.x, y: spawn.y });
        assert.ok(spots.every((p) => Math.hypot(p.x - spawn.x, p.y - spawn.y) < 200), `${door.inside}: near the door ${JSON.stringify(spots)}`);
      }
    }
  }
});

test("five land between walls: on the side with the way out, never in the wall; no room at all: still let in", () => {
  // A wall right behind the way into house 1: nobody is put behind it.
  const room = houseRoom(0, houseAt(0).kind);
  const row = Math.floor((room.entry.y - room.y) / BUILD_TILE) - 1;
  const walls = Array.from({ length: room.width / BUILD_TILE }, (_, cx): [string, string] => [`0:${cx},${row}`, "house_wall_cream"]);
  const split = world({ walls });
  for (const p of crowd(split, "split room", (others) => landingNear(room.entry, others, split))) assert.ok(p.y > room.y + (row + 1) * BUILD_TILE, JSON.stringify(p));
  // The garden full of walls: only the ground around the way in is left.
  const full: [string, string][] = [];
  for (let c = FARM_BUILD_COL0; c < FARM_BUILD_COL0 + FARM_BUILD_COLS; c++) for (let r = FARM_BUILD_ROW0; r < FARM_BUILD_ROW0 + FARM_BUILD_ROWS; r++) if (canBuildCell(c, r)) full.push([tileKey(c, r, "structure"), "wall_wood"]);
  const packed = world({ tiles: full });
  const spots: Spot[] = [];
  for (let i = 0; i < PEOPLE; i++) spots.push(landingNear(FARM_ENTRY_SPAWN, spots, packed));
  for (const p of spots) assert.ok(walks(packed, p) && areaOf(p) === "farm", JSON.stringify(p));
  assert.equal(new Set(spots.map((p) => `${p.x},${p.y}`)).size, PEOPLE);
  // So crowded that nothing is free: the usual spot, never nowhere.
  const everywhere: Spot[] = [];
  for (let x = 0; x <= 960; x += 12) for (let y = 0; y <= 600; y += 12) everywhere.push({ x, y });
  assert.deepEqual(landingNear({ x: 480, y: 530 }, everywhere, world()), { x: 480, y: 530 });
});

test("when nobody travels: shift, mini game, carried, hook out", () => {
  const free = { x: 240, y: 1370, carriedBy: "", hookState: "" };
  assert.equal(travelBlockedReason(GamePhase.Waiting, free), undefined);
  assert.equal(travelBlockedReason(GamePhase.Ended, free), undefined);
  const reasons = [
    travelBlockedReason(GamePhase.Playing, free),
    travelBlockedReason(GamePhase.Waiting, { ...free, x: MINIGAME.x + 100, y: 300 }),
    travelBlockedReason(GamePhase.Waiting, { ...free, carriedBy: "A" }),
    travelBlockedReason(GamePhase.Waiting, { ...free, hookState: "drop" }),
  ];
  assert.ok(reasons.every(Boolean) && new Set(reasons).size === 4);
});

// The room itself: the schema classes need the server's tsconfig, which only a new process can switch to.
const ROOM_TEST = "room: travel like through a door, for host and guest";
const SERVER_TSCONFIG = path.join(import.meta.dirname, "../server/tsconfig.json");
const inChild = process.env.TSX_TSCONFIG_PATH === SERVER_TSCONFIG;
test(`${ROOM_TEST} (own process)`, { skip: inChild }, async () => {
  const { NODE_TEST_CONTEXT: _context, ...env } = process.env;
  const args = ["--import", "tsx", "--test", "--test-reporter=tap", `--test-name-pattern=^${ROOM_TEST}$`, fileURLToPath(import.meta.url)];
  const { stdout } = await promisify(execFile)(process.execPath, args, { env: { ...env, TSX_TSCONFIG_PATH: SERVER_TSCONFIG } });
  assert.match(stdout, /# pass 1\n/);
});
test(ROOM_TEST, { skip: !inChild }, async () => {
  const { BobaShopRoom } = await import("../server/src/rooms/BobaShopRoom.ts");
  const { Player } = await import("@boba/shared/schema");
  const room = new BobaShopRoom();
  const inside = room as unknown as {
    messages: Record<string, (client: unknown, payload?: unknown) => void>;
    livestockSessions: Set<string>;
    houseSessions: Set<string>;
    miniGames: { add(id: string): void };
    travelLimit: { take(): boolean };
    mirrorHouses(houses: unknown[]): void;
  };
  inside.travelLimit.take = () => true;
  room.state.livestock.enabled = true;
  room.state.houses.rooms = true;
  const person = (id: string) => {
    const player = Object.assign(new Player(), { x: 240, y: 1370 });
    room.state.players.set(id, player);
    inside.houseSessions.add(id);
    inside.livestockSessions.add(id);
    inside.miniGames.add(id);
    return player;
  };
  const [host, guest] = [person("H"), person("G")];
  const sent: [string, any][] = [];
  const go = (sessionId: string, payload: unknown) => {
    sent.length = 0;
    inside.messages.map_travel({ sessionId, send: (type: string, e: unknown) => sent.push([type, e]) }, payload);
    const answers = sent.filter(([type]) => type === "map_travel_result");
    assert.equal(answers.length, 1, "one answer each time");
    return answers[0][1] as { id: string; ok: boolean; reason?: string };
  };
  inside.mirrorHouses([houseAt(0), houseAt(1)]);

  const seq = guest.teleportSeq;
  assert.deepEqual(go("G", { id: "station:black_tea" }), { id: "station:black_tea", ok: true });
  assert.deepEqual([areaOf(guest), guest.direction, guest.teleportSeq], ["shop", "up", seq + 1]);

  // Nonsense, and positions: refused, nobody moves.
  const still = [guest.x, guest.y];
  for (const payload of [undefined, null, {}, { id: 7 }, { id: "x".repeat(500) }, { x: 1, y: 2 }]) assert.equal(go("G", payload).ok, false);
  assert.deepEqual([guest.x, guest.y], still);

  // Asleep in bed, dancing, hugging, something in the hands: up and away, hands as they were.
  Object.assign(host, { bedId: "b", sleeping: true, dancing: true, hugWith: "G", heldItem: "cup" });
  guest.hugWith = "H";
  assert.equal(go("H", { id: "entry:house:1" }).ok, true);
  assert.equal(houseSlotAt(host), 1);
  assert.deepEqual([host.bedId, host.sleeping, host.dancing, host.hugWith, guest.hugWith, host.heldItem], ["", false, false, "", "", "cup"]);

  // House 2 is sold while the map is open.
  inside.mirrorHouses([houseAt(0)]);
  assert.equal(areaOf(host), "yard");
  assert.equal(go("G", { id: "entry:house:1" }).ok, false);
  assert.equal(go("G", { id: "door:house:1" }).ok, false);

  // Carrying: both go; the carried one can't.
  host.carrying = "G";
  guest.carriedBy = "H";
  assert.equal(go("H", { id: "mill" }).ok, false);
  assert.equal(go("H", { id: "entry:livestock" }).ok, true);
  assert.deepEqual([areaOf(host), guest.x, guest.y], ["livestock", host.x, host.y]);
  assert.equal(go("G", { id: "door:shop" }).ok, false);
  // A friend whose game doesn't know the farm stays outside.
  assert.equal(go("H", { id: "door:livestock" }).ok, true);
  inside.livestockSessions.delete("G");
  assert.equal(go("H", { id: "entry:livestock" }).ok, true);
  assert.ok(sent.some(([type]) => type === "notice"));
  assert.deepEqual([areaOf(host), areaOf(guest), host.carrying, guest.carriedBy], ["livestock", "yard", "", ""]);
  assert.equal(go("G", { id: "entry:livestock" }).ok, false);

  // A shift, a line in the water, a mini game.
  room.state.phase = GamePhase.Playing;
  for (const id of ["H", "G"]) assert.match(go(id, { id: "door:shop" }).reason!, /ca/);
  room.state.phase = GamePhase.Ended;
  assert.equal(go("G", { id: "dock" }).ok, true);
  room.state.fishPhase = "fishing";
  guest.hookState = "drop";
  assert.equal(go("G", { id: "door:shop" }).ok, false);
  guest.hookState = "";
  assert.equal(go("G", { id: "door:shop" }).ok, true);
  Object.assign(guest, { x: MINIGAME.x + 100, y: 300 });
  assert.equal(go("G", { id: "door:shop" }).ok, false);
  assert.equal(room.state.minigame.protocol, MINIGAME_PROTOCOL);
  assert.ok(houseDoor(houseAt(0)) && PLAYER_RADIUS);
});
