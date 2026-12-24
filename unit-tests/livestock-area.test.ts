// The livestock farm's place in the world (shared/src/world.ts): its area, gate, walls and door.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  areaOf,
  canBuildCell,
  canPlaceDecoration,
  cellAt,
  cellsForTool,
  doorAt,
  DOORS,
  doorsWith,
  HOUSE,
  inRect,
  LIVESTOCK,
  LIVESTOCK_BLOCKS,
  LIVESTOCK_DOOR,
  LIVESTOCK_ENTER_ZONE,
  LIVESTOCK_ENTRY_SPAWN,
  LIVESTOCK_EXIT_ZONE,
  LIVESTOCK_GATE,
  LIVESTOCK_YARD_SPAWN,
  PLAYER_RADIUS,
  POND_BUILDING,
  resolveCollisions,
  RESTAURANT_BUILDING,
} from "../shared/src/index.ts";
import { LIVESTOCK_LAYOUT } from "../client/src/scenes/livestockFrames.ts";

const same = (a: { x: number; y: number }, b: { x: number; y: number }) => a.x === b.x && a.y === b.y;

test("the farm is its own area, checked before the house", () => {
  assert.equal(areaOf({ x: LIVESTOCK.x, y: 0 }), "livestock");
  assert.equal(areaOf({ x: LIVESTOCK.x + LIVESTOCK.width, y: LIVESTOCK.height }), "livestock");
  assert.equal(areaOf({ x: HOUSE.x + HOUSE.width, y: 200 }), "house");
  assert.equal(areaOf(LIVESTOCK_ENTRY_SPAWN), "livestock");
  assert.equal(areaOf(LIVESTOCK_YARD_SPAWN), "yard");
});

test("nothing can be built or placed in the farm", () => {
  const [from, to] = [cellAt(LIVESTOCK.x, 0), cellAt(LIVESTOCK.x + LIVESTOCK.width - 1, LIVESTOCK.height - 1)];
  for (let cx = from.cx; cx <= to.cx; cx++) for (let cy = from.cy; cy <= to.cy; cy++) assert.ok(!canBuildCell(cx, cy), `${cx},${cy}`);
  for (const tool of ["floor_wood", "wall_wood", "fence", "bench", "erase"]) assert.deepEqual(cellsForTool(tool, from.cx, from.cy, to.cx, to.cy), []);
  assert.ok(!canPlaceDecoration("chair", LIVESTOCK.x + 480, 330, []));
});

test("the gate opens and blocks only for clients that know the farm", () => {
  const mat = { x: (LIVESTOCK_ENTER_ZONE.left + LIVESTOCK_ENTER_ZONE.right) / 2, y: LIVESTOCK_ENTER_ZONE.top + 20 };
  const inside = { x: mat.x, y: LIVESTOCK_GATE.top + 100 };
  assert.ok(!DOORS.includes(LIVESTOCK_DOOR));
  assert.equal(doorAt(mat, 24, doorsWith(undefined)), undefined);
  assert.equal(doorAt(mat, 24, doorsWith(undefined, true))?.door.inside, "livestock");
  assert.ok(same(resolveCollisions(inside), inside));
  assert.ok(!same(resolveCollisions(inside, undefined, undefined, true), inside));
  // The mat can be stood on, and people come out clear of it.
  assert.ok(same(resolveCollisions(mat, undefined, undefined, true), mat));
  assert.equal(doorAt(LIVESTOCK_YARD_SPAWN, 24, doorsWith(undefined, true)), undefined);
  assert.ok(LIVESTOCK_GATE.left - POND_BUILDING.right > 2 * PLAYER_RADIUS && RESTAURANT_BUILDING.left - LIVESTOCK_GATE.right > 2 * PLAYER_RADIUS);
});

/** Grid of the walk check (px). */
const STEP = 2;
/** Everywhere a player gets to on foot from the entry, on that grid (area coordinates "x,y"). */
function reached(step = STEP): Set<string> {
  const start = [LIVESTOCK_ENTRY_SPAWN.x - LIVESTOCK.x, LIVESTOCK_ENTRY_SPAWN.y].map((v) => Math.round(v / step) * step);
  const seen = new Set([start.join()]);
  const queue = [start];
  while (queue.length) {
    const [x, y] = queue.pop()!;
    for (const [nx, ny] of [[x + step, y], [x - step, y], [x, y + step], [x, y - step]]) {
      const p = { x: LIVESTOCK.x + nx, y: ny };
      if (seen.has(`${nx},${ny}`) || !same(resolveCollisions(p), p)) continue;
      seen.add(`${nx},${ny}`);
      queue.push([nx, ny]);
    }
  }
  return seen;
}

test("every pen and the exit can be reached on foot, and nobody is ever stuck", () => {
  assert.ok(same(resolveCollisions(LIVESTOCK_ENTRY_SPAWN), LIVESTOCK_ENTRY_SPAWN));
  assert.equal(doorAt(LIVESTOCK_ENTRY_SPAWN, 24, doorsWith(undefined, true)), undefined);
  const seen = reached();
  /** A reached grid point within `r` px. */
  const near = (x: number, y: number, r: number) => {
    for (let gx = Math.ceil((x - r) / STEP) * STEP; gx <= x + r; gx += STEP)
      for (let gy = Math.ceil((y - r) / STEP) * STEP; gy <= y + r; gy += STEP) if (seen.has(`${gx},${gy}`)) return true;
    return false;
  };
  assert.ok([...seen].some((k) => { const [x, y] = k.split(",").map(Number); return inRect({ x: LIVESTOCK.x + x, y }, LIVESTOCK_EXIT_ZONE); }));
  for (const [home, [x, y]] of Object.entries(LIVESTOCK_LAYOUT.troughs)) assert.ok(near(x, y, 24), home);
  // Put down by whoever carried them (28 px to the right, then pushed out of walls), from anywhere one can stand.
  for (const k of seen) {
    const [x, y] = k.split(",").map(Number);
    if (x % 10 || y % 10) continue;
    let p = { x: LIVESTOCK.x + x + 28, y };
    for (let i = 0; i < 20; i++) p = resolveCollisions(p);
    assert.ok(near(p.x - LIVESTOCK.x, p.y, 4), `closed in: from ${k} to ${p.x - LIVESTOCK.x},${p.y}`);
  }
});

test("the walls match the picture", () => {
  const blocked = (x: number, y: number) => LIVESTOCK_BLOCKS.some((b) => inRect({ x, y }, b));
  for (const [name, x, y] of LIVESTOCK_LAYOUT.fences as unknown as [string, number, number][]) {
    if (name.startsWith("fence_h")) assert.ok(blocked(x + 40, y - 3), `${name} at ${x},${y}`);
    else if (name.startsWith("fence_v")) assert.ok(blocked(x + 4, y + 100), `${name} at ${x},${y}`);
    else assert.ok(!blocked(x + 25, y - 3), `the gate at ${x},${y} is open`);
  }
  for (const [name, x, y] of Object.values(LIVESTOCK_LAYOUT.homes) as unknown as [string, number, number][]) assert.ok(blocked(x, y - 5), name);
  const [millX, millY] = LIVESTOCK_LAYOUT.mill;
  assert.ok(blocked(millX, millY - 5));
  const [, pondX, pondY] = LIVESTOCK_LAYOUT.flat.find(([name]) => name === "pond")!;
  assert.ok(blocked(Number(pondX), Number(pondY)));
});
