// The mini games' place in the world (shared/src/world.ts): their area and the gate on the street.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  areaOf,
  ARRIVAL_SPAWN_POINTS,
  canBuildCell,
  canPlaceDecoration,
  cellAt,
  cellsForTool,
  CLIMB_HEIGHT,
  CLIMB_WIDTH,
  doorAt,
  DOORS,
  doorsWith,
  FARM,
  inRect,
  isFarmCell,
  LIVESTOCK,
  LIVESTOCK_DOOR,
  MINIGAME,
  MINIGAME_ENTER_ZONE,
  MINIGAME_GATE,
  miniGameGateViewShift,
  MINIGAME_YARD_SPAWNS,
  OUTDOOR,
  PLAYER_RADIUS,
  resolveCollisions,
  YARD,
  WORLD_HEIGHT,
  type Rect,
} from "../shared/src/index.ts";
import { giftBoxSpots } from "../server/src/noelExtras/giftBoxes.ts";
import { NOEL_LAYOUT } from "../client/src/noel/noelLayout.ts";

const same = (a: { x: number; y: number }, b: { x: number; y: number }) => a.x === b.x && a.y === b.y;
const grow = (r: Rect, by: number): Rect => ({ left: r.left - by, top: r.top - by, right: r.right + by, bottom: r.bottom + by });
const meet = (a: Rect, b: Rect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
/** The gate, its mat and where people come out. */
const LOT: Rect = { left: MINIGAME_GATE.left, right: MINIGAME_GATE.right, top: MINIGAME_GATE.top, bottom: MINIGAME_YARD_SPAWNS[0].y + PLAYER_RADIUS };

test("T4: the mini games are their own area, checked before the livestock farm", () => {
  assert.equal(areaOf({ x: MINIGAME.x, y: 0 }), "minigame");
  assert.equal(areaOf({ x: MINIGAME.x + CLIMB_WIDTH, y: CLIMB_HEIGHT }), "minigame");
  assert.equal(areaOf({ x: LIVESTOCK.x, y: 100 }), "livestock");
  assert.equal(areaOf({ x: LIVESTOCK.x + LIVESTOCK.width, y: LIVESTOCK.height }), "livestock");
  for (const p of MINIGAME_YARD_SPAWNS) assert.equal(areaOf(p), "yard");
  // The game moves people there, not the walking rules.
  for (const p of [{ x: MINIGAME.x, y: 0 }, { x: MINIGAME.x + 700, y: 590 }]) assert.ok(same(resolveCollisions(p), p));
});

test("T4: the gate covers no door, spawn point, build cell or Noel piece", () => {
  const room = grow(LOT, PLAYER_RADIUS);
  for (const door of [...DOORS, LIVESTOCK_DOOR]) {
    assert.ok(!meet(room, door.enter), door.inside);
    assert.ok(!inRect(door.outsideSpawn, room), door.inside);
  }
  for (const p of ARRIVAL_SPAWN_POINTS) assert.ok(!inRect(p, room));
  assert.ok(room.right < YARD.x && room.left > OUTDOOR.x && room.bottom < OUTDOOR.y + OUTDOOR.height);
  for (let x = LOT.left; x <= LOT.right; x += 20) {
    for (let y = LOT.top; y <= LOT.bottom; y += 20) {
      const { cx, cy } = cellAt(x, y);
      assert.ok(!canBuildCell(cx, cy) && !isFarmCell(cx, cy), `${cx},${cy}`);
    }
  }
  // The street's signs and hints end above y 1480, the Noel pieces stand by their feet.
  assert.ok(MINIGAME_GATE.top >= YARD.y + 480 + 2 * PLAYER_RADIUS);
  for (const piece of NOEL_LAYOUT.yard.standing) assert.ok(!inRect(piece, room), piece.art);
});

test("T4: nothing can be built or placed in the course", () => {
  const [from, to] = [cellAt(MINIGAME.x, 0), cellAt(MINIGAME.x + MINIGAME.width - 1, MINIGAME.height - 1)];
  for (let cx = from.cx; cx <= to.cx; cx++) for (let cy = from.cy; cy <= to.cy; cy++) assert.ok(!canBuildCell(cx, cy), `${cx},${cy}`);
  for (const tool of ["floor_wood", "fence", "bench", "erase"]) assert.deepEqual(cellsForTool(tool, from.cx, from.cy, to.cx, to.cy), []);
  for (const x of [100, 480, 1000]) assert.ok(!canPlaceDecoration("chair", MINIGAME.x + x, 330, []));
  assert.ok(FARM.x < MINIGAME.x);
});

test("T4: the gate blocks unless told it is not there; its mat and the way out are free and no door", () => {
  const mat = { x: (MINIGAME_ENTER_ZONE.left + MINIGAME_ENTER_ZONE.right) / 2, y: MINIGAME_ENTER_ZONE.top + 20 };
  const inside = { x: mat.x, y: MINIGAME_GATE.top + 100 };
  assert.ok(!same(resolveCollisions(inside), inside));
  assert.ok(!same(resolveCollisions(inside, undefined, undefined, true, true), inside));
  assert.ok(same(resolveCollisions(inside, undefined, undefined, true, false), inside));
  for (const p of [mat, ...MINIGAME_YARD_SPAWNS]) {
    assert.ok(same(resolveCollisions(p), p));
    assert.equal(doorAt(p, 24, doorsWith(undefined, true)), undefined);
  }
  for (const p of MINIGAME_YARD_SPAWNS) assert.ok(!inRect(p, MINIGAME_ENTER_ZONE, 24));
});

test("T10: people coming out stand in two rows beside the way to the mat, with the gate's sign in view", () => {
  const [first, second] = MINIGAME_YARD_SPAWNS;
  assert.ok(first.y - second.y >= 26); // a name on a phone is about this high
  for (const p of MINIGAME_YARD_SPAWNS) {
    assert.ok(p.x + PLAYER_RADIUS < MINIGAME_ENTER_ZONE.left || p.x - PLAYER_RADIUS > MINIGAME_ENTER_ZONE.right);
    // The camera has the player in the middle; the sign's board starts 34 px below the gate's top.
    assert.ok(p.y - WORLD_HEIGHT / 2 <= MINIGAME_GATE.top + 34);
  }
});

test("T18: the whole gate is in view on the mat and on the way up to it, elsewhere the view is as always", () => {
  const door = (MINIGAME_GATE.left + MINIGAME_GATE.right) / 2;
  for (const x of [door - 150, door, door + 150]) {
    for (let y = MINIGAME_GATE.bottom; y <= MINIGAME_GATE.bottom + 160; y += 10) {
      const top = y - miniGameGateViewShift({ x, y }, WORLD_HEIGHT) - WORLD_HEIGHT / 2;
      assert.ok(top <= MINIGAME_GATE.top - 10 && top + WORLD_HEIGHT > y + 100, `${x},${y}`);
    }
  }
  // Walking up, the view never turns back.
  for (let y = MINIGAME_GATE.bottom + 500; y > MINIGAME_GATE.bottom; y -= 5) {
    const top = (at: number) => at - miniGameGateViewShift({ x: door, y: at }, WORLD_HEIGHT);
    assert.ok(top(y - 5) <= top(y) + 1e-6, `${y}`);
  }
  const elsewhere = [...ARRIVAL_SPAWN_POINTS, ...[...DOORS, LIVESTOCK_DOOR].map((d) => d.outsideSpawn), { x: YARD.x, y: MINIGAME_GATE.bottom }, { x: door, y: MINIGAME_GATE.bottom + 360 }];
  for (const p of elsewhere) assert.equal(miniGameGateViewShift(p, WORLD_HEIGHT), 0);
});

test("T4: no gift box falls on the gate, its mat or the way out", () => {
  const spots = giftBoxSpots(new Map());
  assert.ok(spots.some((p) => p.x < MINIGAME_GATE.left - 40 && p.y > MINIGAME_GATE.top) && spots.some((p) => p.x > MINIGAME_GATE.right + 40 && p.x < YARD.x));
  assert.deepEqual(spots.filter((p) => inRect(p, grow(LOT, 30))), []);
});
