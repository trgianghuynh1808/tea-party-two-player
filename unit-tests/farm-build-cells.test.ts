// Build grid over the garden (negative rows): key parsing, canBuildCell zones, drag shapes, collisions.
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import type { SharedShop as Shop } from "../server/src/shop/SharedShop.ts";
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
  isFarmExitReachable,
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

// ---------------------------------------------------------------- The way from the entry point to the exit mat

/** Every column of the row between the upper and the lower lands can be built on: fencing all of it cuts the garden in two. */
const ROW = -17;
const COL0 = FARM_BUILD_COL0;
const COL1 = FARM_BUILD_COL0 + FARM_BUILD_COLS - 1;
const nobody = () => false;

const realFetch = globalThis.fetch;
let SharedShop: typeof Shop;
let shop: Shop;
let seq = 0;
before(async () => {
  // Saves go to a fake Upstash server; the backend is picked when the module loads.
  process.env.UPSTASH_REDIS_REST_URL = "http://fake-storage.invalid";
  process.env.UPSTASH_REDIS_REST_TOKEN = "test";
  globalThis.fetch = (async () => new Response(JSON.stringify({ result: null }))) as unknown as typeof fetch;
  ({ SharedShop } = await import("../server/src/shop/SharedShop.ts"));
});
beforeEach(async () => {
  await shop?.discard();
  shop = new SharedShop(`unit-farm-exit-${seq++}`);
  await shop.load();
  shop.earn(100_000);
});
after(async () => {
  await shop.discard();
  globalThis.fetch = realFetch;
});

const build = (tool: string, x0: number, y0: number, x1 = x0, y1 = y0) => shop.build(tool, x0, y0, x1, y1, 0, nobody);
const hasStructure = (cx: number, cy: number) => shop.tiles.has(tileKey(cx, cy, "structure"));
const fenceRow = (skip?: number) => {
  const tiles = new Map<string, string>();
  for (let cx = COL0; cx <= COL1; cx++) if (cx !== skip) tiles.set(tileKey(cx, ROW, "structure"), "fence");
  return tiles;
};

test("isFarmExitReachable: empty garden, full row, one-cell gap, door", () => {
  assert.equal(isFarmExitReachable(new Map(), PLAYER_RADIUS), true);
  assert.equal(isFarmExitReachable(fenceRow(), PLAYER_RADIUS), false);
  for (const gap of [COL0, COL0 + 7, COL1]) assert.equal(isFarmExitReachable(fenceRow(gap), PLAYER_RADIUS), true, `gap at ${gap}`);
  const door = fenceRow().set(tileKey(COL0 + 7, ROW, "structure"), "door");
  assert.equal(isFarmExitReachable(door, PLAYER_RADIUS), true);
});

test("a 24-cell fence placed cell by cell is refused at the cell that closes it", () => {
  assert.equal(COL1 - COL0 + 1, 24);
  for (let cx = COL0; cx < COL1; cx++) assert.equal(build("fence", cx, ROW), undefined, `cell ${cx}`);
  const money = shop.money;
  assert.match(build("fence", COL1, ROW) ?? "", /lối ra/);
  assert.equal(hasStructure(COL1, ROW), false);
  assert.equal(shop.money, money, "nothing is charged");
  // Any other solid piece closing the gap is refused too; a door is a way through.
  assert.match(build("wall_wood", COL1, ROW) ?? "", /lối ra/);
  assert.equal(build("door", COL1, ROW), undefined);
});

test("a 24-cell fence drawn in one drag leaves the closing cell out and only charges the rest", () => {
  const before = shop.money;
  assert.match(build("fence", COL0, ROW, COL1, ROW) ?? "", /lối ra/);
  const built = [...shop.tiles.values()].filter((k) => k === "fence").length;
  assert.equal(built, 23);
  assert.equal(isFarmExitReachable(shop.tiles, PLAYER_RADIUS), true);
  const paid = before - shop.money;
  assert.equal(build("fence", 40, 30), undefined); // one yard cell, to know the price
  assert.equal(before - paid - shop.money, paid / 23);
});

test("a fence with a way through is built without a message", () => {
  assert.equal(build("fence", COL0, ROW, COL1 - 1, ROW), undefined);
  assert.equal([...shop.tiles.values()].length, 23);
});

test("moving a prop into the last gap is refused and it stays where it was", () => {
  assert.equal(build("fence", COL0, ROW, COL1 - 1, ROW), undefined);
  const spot = { cx: COL1, cy: ROW + 2 };
  assert.equal(canBuildCell(spot.cx, spot.cy), true);
  assert.equal(build("crate", spot.cx, spot.cy), undefined);
  assert.match(shop.moveTile(spot.cx, spot.cy, COL1, ROW, undefined, nobody) ?? "", /lối ra/);
  assert.equal(hasStructure(spot.cx, spot.cy), true);
  assert.equal(hasStructure(COL1, ROW), false);
});

test("an old save that is already closed can still be taken apart", () => {
  for (const [key, kind] of fenceRow()) shop.tiles.set(key, kind);
  shop.tiles.set(tileKey(COL1, ROW, "structure"), "crate");
  assert.equal(isFarmExitReachable(shop.tiles, PLAYER_RADIUS), false);
  assert.equal(build("erase", COL0, ROW), undefined);
  assert.equal(hasStructure(COL0, ROW), false);
  shop.tiles.set(tileKey(COL0, ROW, "structure"), "fence");
  assert.equal(shop.moveTile(COL1, ROW, COL1, ROW + 2, undefined, nobody), undefined);
  shop.tiles.set(tileKey(COL1, ROW, "structure"), "crate");
  assert.equal(shop.sellTile(COL1, ROW), undefined);
  assert.equal(isFarmExitReachable(shop.tiles, PLAYER_RADIUS), true);
});

test("furniture is never dropped over another piece, and the refusal says so", () => {
  assert.equal(build("bench", 30, 30), undefined);
  const money = shop.money;
  assert.match(build("decor_plant", 30, 30) ?? "", /đã có đồ/);
  assert.equal(shop.tiles.get(tileKey(30, 30, "structure")), "bench");
  assert.equal(shop.money, money);
  assert.equal(build("decor_plant", 31, 30), undefined);
  assert.match(shop.moveTile(31, 30, 30, 30, undefined, nobody) ?? "", /đã có đồ/);
  // Tools picked in the panel still replace (with a refund), as before.
  assert.equal(build("barrel", 30, 30), undefined);
  assert.equal(shop.tiles.get(tileKey(30, 30, "structure")), "barrel");
});
