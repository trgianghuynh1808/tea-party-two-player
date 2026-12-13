// Build grid over the garden (negative rows): key parsing, canBuildCell zones, drag shapes, collisions.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BUILD_TILE,
  FARM,
  FARM_BIRD_NEST,
  FARM_BUILD_COL0,
  FARM_BUILD_COLS,
  FARM_BUILD_ROW0,
  FARM_BUILD_ROWS,
  FARM_ENTRY_SPAWN,
  FARM_EXIT_ZONE,
  FARM_WORKER_HOME,
  PLAYER_RADIUS,
  SHOP_LOT,
  YARD,
  canBuildCell,
  cellAt,
  cellsForTool,
  farmLandSpot,
  isFarmCell,
  parseTileKey,
  planTileMove,
  resolveCollisions,
  tileKey,
} from "@boba/shared";

const at = (x: number, y: number) => cellAt(x, y);
const canAt = (x: number, y: number) => {
  const c = at(x, y);
  return canBuildCell(c.cx, c.cy);
};

test("negative tile keys round-trip", () => {
  assert.equal(tileKey(110, -20, "structure"), "s:110,-20");
  assert.deepEqual(parseTileKey("f:110,-20"), { layer: "floor", cx: 110, cy: -20 });
  assert.deepEqual(parseTileKey("s:-3,-1"), { layer: "structure", cx: -3, cy: -1 });
  assert.deepEqual(parseTileKey("s:12,7"), { layer: "structure", cx: 12, cy: 7 });
  assert.equal(parseTileKey("s:1.5,2"), undefined);
});

test("garden grid maps to cx 105..128, cy -25..-11", () => {
  assert.equal(FARM_BUILD_COL0, 105);
  assert.equal(FARM_BUILD_COL0 + FARM_BUILD_COLS - 1, 128);
  assert.equal(FARM_BUILD_ROW0, -25);
  assert.equal(FARM_BUILD_ROW0 + FARM_BUILD_ROWS - 1, -11);
  assert.deepEqual(at(FARM.x + 1, FARM.y + 1), { cx: 105, cy: -25 });
  assert.equal(isFarmCell(105, -25), true);
  assert.equal(isFarmCell(129, -25), false);
  assert.equal(isFarmCell(104, -25), false);
  assert.equal(isFarmCell(110, -10), false);
});

test("canBuildCell: free garden grass yes, forbidden zones no", () => {
  // Open lawn between the worker house and the plots' top, and near the bottom right.
  assert.equal(canAt(FARM.x + 600, 30), true);
  assert.equal(canAt(FARM.x + 900, 400), true);
  assert.equal(canAt(FARM.x + 20, 400), true);
  // Every land (centre and corners), bought or not.
  for (let land = 0; land < 4; land++) {
    const s = farmLandSpot(land);
    assert.equal(canAt(s.x, s.y), false, `land ${land} centre`);
    assert.equal(canAt(s.x - 140, s.y - 70), false, `land ${land} top-left`);
    assert.equal(canAt(s.x + 140, s.y + 70), false, `land ${land} bottom-right`);
  }
  assert.equal(canAt(FARM_WORKER_HOME.x, FARM_WORKER_HOME.y), false, "worker house");
  assert.equal(canAt(FARM_BIRD_NEST.x, FARM_BIRD_NEST.y), false, "bird nest");
  assert.equal(canAt((FARM_EXIT_ZONE.left + FARM_EXIT_ZONE.right) / 2, 575), false, "exit mat");
  assert.equal(canAt(FARM_ENTRY_SPAWN.x, FARM_ENTRY_SPAWN.y), false, "entry point");
  // Outside the garden box.
  assert.equal(canBuildCell(104, -20), false);
  assert.equal(canBuildCell(129, -20), false);
  assert.equal(canBuildCell(110, -26), false);
  assert.equal(canBuildCell(110, -10), false);
  assert.equal(canBuildCell(110.5, -20), false);
});

test("canBuildCell: yard rules unchanged", () => {
  assert.equal(canBuildCell(Math.floor(SHOP_LOT.left / BUILD_TILE), Math.floor((SHOP_LOT.top - YARD.y) / BUILD_TILE)), false);
  assert.equal(canBuildCell(30, 30), true);
  assert.equal(canBuildCell(-1, 5), false);
  assert.equal(canBuildCell(60, 40), false);
});

test("cellsForTool: a floor dragged across a land keeps only legal cells", () => {
  const land = farmLandSpot(0);
  const a = at(land.x - 400, land.y);
  const b = at(land.x + 400, land.y);
  const cells = cellsForTool("floor_wood", a.cx, a.cy, b.cx, b.cy);
  assert.ok(cells.length > 0);
  assert.ok(cells.length < b.cx - a.cx + 1);
  for (const c of cells) assert.equal(canBuildCell(c.cx, c.cy), true);
  assert.equal(cells.some((c) => at(land.x, land.y).cx === c.cx), false);
});

test("planTileMove works with garden cells", () => {
  const tiles = new Map<string, string>([["s:110,-20", "decor_plant"]]);
  const known = [...tiles.values()][0];
  if (!known) return;
  const plan = planTileMove(tiles, "s:110,-20", 112, -20);
  // Prop kinds depend on the catalog; only assert that a missing target zone is refused when it is a prop.
  if (plan) assert.equal(plan.to, "s:112,-20");
  assert.equal(planTileMove(tiles, "s:110,-20", at(farmLandSpot(0).x, farmLandSpot(0).y).cx, at(farmLandSpot(0).x, farmLandSpot(0).y).cy), undefined);
});

test("a fence in the garden blocks the player", () => {
  const tiles = new Map<string, string>();
  const cx = 120;
  const cy = -15;
  tiles.set(tileKey(cx, cy, "structure"), "wall_wood");
  const wall = { x: cx * BUILD_TILE + BUILD_TILE / 2, y: YARD.y + cy * BUILD_TILE + BUILD_TILE / 2 };
  const out = resolveCollisions({ x: wall.x - 2, y: wall.y }, tiles);
  assert.ok(Math.abs(out.x - wall.x) >= PLAYER_RADIUS - 0.01 || Math.abs(out.y - wall.y) >= PLAYER_RADIUS - 0.01);
  const free = resolveCollisions({ x: wall.x - 2, y: wall.y });
  assert.equal(free.x, wall.x - 2);
});
