// Pieces no longer sold (`retired`): the server refuses to sell them, whatever the client asks, and those of old saves
// can still be moved, turned, sold, erased and built over (server/src/shop/SharedShop.ts). The storage is a fake Upstash server.
import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { BUILD_TILES, DECORATION_CATALOG, YARD_COLS, YARD_ROWS, buildRefund, canBuildCell, getBuildTile, getDecorationDef, refundFor, tileKey } from "@boba/shared";
import type { SharedShop as Shop } from "../server/src/shop/SharedShop.ts";

const realFetch = globalThis.fetch;
const RETIRED = DECORATION_CATALOG.filter((d) => d.retired).map((d) => d.kind);
/** Two yard cells next to each other that take buildings. */
const [A, B] = (() => {
  for (let cy = 0; cy < YARD_ROWS; cy++)
    for (let cx = 0; cx < YARD_COLS - 1; cx++) if (canBuildCell(cx, cy) && canBuildCell(cx + 1, cy)) return [{ cx, cy }, { cx: cx + 1, cy }];
  throw new Error("no buildable cells");
})();
const SAVE = {
  version: 1,
  money: 50_000,
  decorations: [{ kind: "pet_house", x: 400, y: 440, rotation: 0 }],
  tiles: { [tileKey(A.cx, A.cy, "structure")]: "decor_pet_house" },
};
const nobody = () => false;

let SharedShop: typeof Shop;
let shop: Shop;
let seq = 0;
before(async () => {
  // The storage backend is picked when the module loads.
  process.env.UPSTASH_REDIS_REST_URL = "http://fake-storage.invalid";
  process.env.UPSTASH_REDIS_REST_TOKEN = "test";
  globalThis.fetch = (async (_url: unknown, init: { body: string }) => {
    const [command] = JSON.parse(init.body) as string[];
    return new Response(JSON.stringify({ result: command === "GET" ? JSON.stringify(SAVE) : "OK" }));
  }) as unknown as typeof fetch;
  ({ SharedShop } = await import("../server/src/shop/SharedShop.ts"));
});
beforeEach(async () => {
  shop = new SharedShop(`unit-retired-${seq++}`);
  await shop.load();
});
afterEach(() => shop.discard());
after(() => void (globalThis.fetch = realFetch));

const build = (tool: string, cx: number, cy: number) => shop.build(tool, cx, cy, cx, cy, 0, nobody);
const tileAt = (cx: number, cy: number) => shop.tiles.get(tileKey(cx, cy, "structure"));

test("no retired piece can be bought or built, and nothing is charged", () => {
  assert.ok(RETIRED.includes("pet_house") && RETIRED.length >= 3);
  for (const kind of RETIRED) assert.match(shop.buy(kind, 600, 440, 0) ?? "", /không còn bán/, kind);
  const tiles = BUILD_TILES.filter((t) => t.retired);
  assert.ok(tiles.length >= 3);
  for (const { kind } of tiles) assert.match(build(kind, B.cx, B.cy) ?? "", /không còn bán/, kind);
  assert.equal(tileAt(B.cx, B.cy), undefined);
  assert.equal(shop.pieces.length, 1);
  assert.equal(shop.money, SAVE.money);
  // The same spots take a piece that is on sale.
  assert.equal(shop.buy("pet_corgi", 600, 440, 0), undefined);
  assert.equal(build("decor_pet_corgi", B.cx, B.cy), undefined);
});

test("a retired piece of an old save moves, turns and sells as before", () => {
  const [piece] = shop.pieces;
  assert.equal(shop.move(piece.id, 500, 460, 1), undefined);
  assert.deepEqual([piece.kind, piece.x, piece.y], ["pet_house", 500, 460]);
  shop.sell(piece.id);
  assert.equal(shop.pieces.length, 0);
  assert.equal(shop.money, SAVE.money + refundFor(getDecorationDef("pet_house")!));
});

test("a retired tile of an old save moves, turns, sells and can be erased", () => {
  const refund = buildRefund(getBuildTile("decor_pet_house")!);
  assert.equal(shop.moveTile(A.cx, A.cy, A.cx, A.cy, 1, nobody), undefined);
  assert.equal(shop.moveTile(A.cx, A.cy, B.cx, B.cy, undefined, nobody), undefined);
  assert.equal(tileAt(B.cx, B.cy), "decor_pet_house");
  assert.equal(shop.sellTile(B.cx, B.cy), undefined);
  assert.equal(shop.money, SAVE.money + refund);
  shop.tiles.set(tileKey(A.cx, A.cy, "structure"), "decor_pet_house");
  assert.equal(build("erase", A.cx, A.cy), undefined);
  assert.equal(tileAt(A.cx, A.cy), undefined);
  assert.equal(shop.money, SAVE.money + 2 * refund);
});
