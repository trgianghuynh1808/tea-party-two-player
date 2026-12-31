// The player's house: rules (shared/src/houses.ts), buying / moving / swapping / selling through SharedShop, saves,
// and the room side (doors, who may do it, people inside when it is sold). Storage is a fake Upstash server.
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import {
  DOORS,
  FARM_ENTRY_SPAWN,
  HOUSE,
  HOUSES,
  HOUSE_ENTRY_SPAWN,
  HOUSE_EXIT_ZONE,
  PLAYER_RADIUS,
  BUILD_REFUND_RATE,
  areaOf,
  cellRect,
  doorAt,
  doorsWith,
  getHouse,
  houseCells,
  houseFitsGrid,
  isHouseDoorReachable,
  restoreHouseSpot,
  houseBlocksTile,
  houseDoor,
  houseFrontCells,
  houseRect,
  houseRefund,
  houseSwapSpot,
  parseHouseAction,
  refundFor,
  getDecorationDef,
  isPlayerSeatEnabled,
  resolveCollisions,
  stationsAt,
  YARD_COLS,
  YARD_ROWS,
  type HouseAction,
  type HouseResultEvent,
  type PlacedHouse,
} from "@boba/shared";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import type { SharedShop as Shop } from "../server/src/shop/SharedShop.ts";

process.env.UPSTASH_REDIS_REST_URL = "http://fake-storage.invalid";
process.env.UPSTASH_REDIS_REST_TOKEN = "test";
let SharedShop: typeof Shop;
let store: typeof import("../server/src/persistence/ShopStore.ts");
/** The server's own copy of the catalog: this file runs as CommonJS, so its static import above is another instance. */
let live: typeof import("@boba/shared");
before(async () => {
  live = await import("@boba/shared");
  store = await import("../server/src/persistence/ShopStore.ts");
  ({ SharedShop } = await import("../server/src/shop/SharedShop.ts"));
});

const stored = new Map<string, string>();
globalThis.fetch = (async (_url: unknown, init: { body: string }) => {
  const [command, key, value] = JSON.parse(init.body) as string[];
  if (command === "SET") stored.set(key, value);
  return new Response(JSON.stringify({ result: command === "GET" ? stored.get(key) ?? null : "OK" }));
}) as unknown as typeof fetch;

// Sorted by price, so the tests keep working when the catalog changes.
const byPrice = HOUSES.filter((h) => !h.retired).sort((a, b) => a.price - b.price);
const cheap = byPrice[0];
const dear = byPrice[byPrice.length - 1];
const RICH = dear.price * 3;
const AT = { cx: 25, cy: 14 };
const NOBODY: { x: number; y: number }[] = [];
const nobody = () => false;

let shop: Shop;
let seq = 0;
const opened: Shop[] = [];
async function open(id = `unit-house-${seq++}`): Promise<Shop> {
  const s = new SharedShop(id);
  await s.load();
  opened.push(s);
  return s;
}
beforeEach(async () => {
  shop = await open();
  shop.money = RICH;
});
after(() => Promise.all(opened.map((s) => s.discard())));

const buy = (kind = cheap.id, at = AT): HouseAction => ({ action: "buy", kind, ...at });
const run = (action: HouseAction, people = NOBODY, isHost = true) => shop.runHouseAction(action, isHost, people);
/** The action is refused and neither the money nor the house changes. */
function refused(action: HouseAction, reason: RegExp, people = NOBODY, isHost = true) {
  const before = { money: shop.money, house: shop.house };
  const plan = run(action, people, isHost);
  assert.equal(plan.ok, false);
  assert.match((plan as { reason: string }).reason, reason);
  assert.deepEqual({ money: shop.money, house: shop.house }, before);
}

test("buy: exactly enough money works, one less doesn't", () => {
  shop.money = cheap.price - 1;
  refused(buy(), /Không đủ tiền/);
  shop.money = cheap.price;
  assert.equal(run(buy()).ok, true);
  assert.equal(shop.money, 0);
  assert.deepEqual(shop.house, { kind: cheap.id, ...AT, paid: cheap.price });
});

test("buy: pressing twice pays once, a second house is refused", () => {
  run(buy());
  refused(buy(), /một nhà/);
  refused(buy(dear.id, { cx: 40, cy: 25 }), /một nhà/);
  assert.equal(shop.money, RICH - cheap.price);
});

test("guests can't buy, move, swap or sell", () => {
  refused(buy(), /chủ phòng/, NOBODY, false);
  run(buy());
  refused({ action: "move", cx: 40, cy: 25 }, /chủ phòng/, NOBODY, false);
  refused({ action: "swap", from: cheap.id, kind: dear.id, ...AT }, /chủ phòng/, NOBODY, false);
  refused({ action: "sell", from: cheap.id }, /chủ phòng/, NOBODY, false);
});

test("bad places: shop lot, outside, garden, no room in front, built cells, unknown kind", () => {
  for (const at of [{ cx: 0, cy: 0 }, { cx: 12, cy: 9 }, { cx: -1, cy: 20 }, { cx: YARD_COLS - 1, cy: 20 }, { cx: 112, cy: -20 }]) refused(buy(cheap.id, at), /trong sân/);
  refused(buy(cheap.id, { cx: 25, cy: YARD_ROWS - cheap.h - 1 }), /trong sân/);
  assert.equal(shop.build("floor_wood", AT.cx, AT.cy, AT.cx, AT.cy, 0, nobody), undefined);
  refused(buy(), /đã có đồ xây/);
  shop.build("erase", AT.cx, AT.cy, AT.cx, AT.cy, 0, nobody);
  const front = houseFrontCells({ kind: cheap.id, ...AT })[0];
  shop.build("fence", front.cx, front.cy, front.cx, front.cy, 0, nobody);
  refused(buy(), /Trước cửa/);
  refused(buy("nope"), /kiểu nhà/);
});

test("can't be placed on somebody, nor shut anybody in", () => {
  const rect = houseRect({ kind: cheap.id, ...AT })!;
  refused(buy(), /đang đứng/, [{ x: rect.left - PLAYER_RADIUS + 1, y: rect.top + 20 }]);
  // People in other areas don't matter.
  assert.equal(run(buy(), [FARM_ENTRY_SPAWN, HOUSE_ENTRY_SPAWN, { x: 480, y: 400 }]).ok, true);
  run({ action: "sell", from: cheap.id });

  // A dead end walled on three sides, open at the top; the house would be its lid.
  const { cx, cy } = AT;
  const top = cy + cheap.h + 2;
  const [l, r, b] = [cx - 1, cx + cheap.w, top + 4];
  shop.build("wall_wood", l, cy, l, b, 0, nobody);
  shop.build("wall_wood", r, cy, r, b, 0, nobody);
  shop.build("wall_wood", l, b, r, b, 0, nobody);
  const inside = { x: rect.left + 60, y: cellRect(cx, top + 2).top };
  refused(buy(), /lối/, [inside]);
});

test("the door must be reachable: a closed ring is refused, with a door in it it's fine", () => {
  const ring = [AT.cx - 3, AT.cy - 3, AT.cx + cheap.w + 3, AT.cy + cheap.h + 5] as const;
  shop.build("wall_wood", ...ring, 0, nobody);
  refused(buy(), /Không có lối/);
  shop.build("door", ring[0] + 2, ring[3], ring[0] + 2, ring[3], 0, nobody);
  assert.equal(run(buy()).ok, true);
});

test("move is free, may overlap the old spot, and follows the same rules", () => {
  refused({ action: "move", ...AT }, /chưa có nhà/);
  run(buy());
  const money = shop.money;
  assert.equal(run({ action: "move", cx: AT.cx + 1, cy: AT.cy }).ok, true);
  assert.deepEqual(shop.house, { kind: cheap.id, cx: AT.cx + 1, cy: AT.cy, paid: cheap.price });
  assert.equal(shop.money, money);
  refused({ action: "move", cx: 0, cy: 0 }, /trong sân/);
});

test("swap up and down pays or returns the difference, in one step", () => {
  run(buy());
  const spot = houseSwapSpot(shop.house!, dear.id);
  const up = dear.price - houseRefund(cheap);
  const swapUp: HouseAction = { action: "swap", from: cheap.id, ...spot };
  shop.money = up - 1;
  refused(swapUp, /Không đủ tiền/);
  shop.money = up;
  refused({ ...swapUp, cx: 0, cy: 0 }, /trong sân/);
  assert.equal(run(swapUp).ok, true);
  assert.equal(shop.money, 0);
  assert.equal(shop.house?.kind, dear.id);
  refused(swapUp, /đã thay đổi/); // pressed twice
  assert.equal(run({ action: "swap", from: dear.id, ...houseSwapSpot(shop.house!, cheap.id) }).ok, true);
  assert.equal(shop.money, houseRefund(dear) - cheap.price);
  assert.deepEqual(shop.house, { kind: cheap.id, ...AT, paid: cheap.price });
  refused({ action: "swap", from: cheap.id, kind: cheap.id, ...AT }, /đang có nhà này/);
});

test("sell refunds the shared rate once", () => {
  run(buy());
  const money = shop.money;
  refused({ action: "sell", from: dear.id }, /đã thay đổi/);
  assert.equal(run({ action: "sell", from: cheap.id }).ok, true);
  assert.equal(shop.money, money + Math.floor(cheap.price * BUILD_REFUND_RATE));
  assert.equal(shop.house, undefined);
  refused({ action: "sell", from: cheap.id }, /chưa có nhà/);
});

test("parseHouseAction drops malformed payloads", () => {
  for (const bad of [undefined, null, "sell", {}, { action: "sell" }, { action: "buy", kind: cheap.id, cx: 1.5, cy: 2 }, { action: "buy", cx: 1, cy: 2 }, { action: "move", cx: "1", cy: 2 }, { action: "swap", kind: cheap.id, cx: 1, cy: 2 }]) {
    assert.equal(parseHouseAction(bad), undefined);
  }
  assert.deepEqual(parseHouseAction({ action: "move", cx: 1, cy: 2, extra: 1 }), { action: "move", cx: 1, cy: 2 });
});

test("building keeps off the house and its doorway; floors in front are fine", () => {
  run(buy());
  const front = houseFrontCells(shop.house)[0];
  const money = shop.money;
  assert.match(shop.build("floor_wood", AT.cx, AT.cy, AT.cx, AT.cy, 0, nobody)!, /nhà/);
  assert.match(shop.build("fence", front.cx, front.cy, front.cx, front.cy, 0, nobody)!, /nhà/);
  assert.match(shop.build("fence", front.cx, front.cy, front.cx, front.cy, 0, nobody, Object.assign(new SharedShop("unit-guest"), { money: 999 }))!, /nhà/);
  assert.equal(shop.money, money);
  assert.equal(shop.build("floor_wood", front.cx, front.cy, front.cx, front.cy, 0, nobody), undefined);
  assert.equal(shop.build("rock", 45, 30, 45, 30, 0, nobody), undefined);
  assert.match(shop.moveTile(45, 30, front.cx, front.cy, undefined, nobody)!, /nhà/);
  assert.match(shop.moveTile(45, 30, AT.cx, AT.cy, undefined, nobody)!, /nhà/);
  assert.equal(houseBlocksTile(shop.house, AT.cx - 1, AT.cy, "structure"), false);
});

test("walls can't shut the house in, a gap keeps them allowed", () => {
  run(buy());
  const [x0, y0, x1, y1] = [AT.cx - 3, AT.cy - 3, AT.cx + cheap.w + 3, AT.cy + cheap.h + 5];
  const money = shop.money;
  assert.match(shop.build("wall_wood", x0, y0, x1, y1, 0, nobody)!, /lối vào nhà/);
  assert.equal(shop.tiles.size, 0);
  assert.equal(shop.money, money);
  assert.equal(shop.build("wall_wood", x0, y0, x0, y1, 0, nobody), undefined);
  assert.equal(shop.build("wall_wood", x1, y0, x1, y1, 0, nobody), undefined);
  assert.equal(shop.build("wall_wood", x0, y0, x1, y0, 0, nobody), undefined);
  assert.equal(shop.build("wall_wood", x0 + 1, y1, x1 - 2, y1, 0, nobody), undefined);
  assert.match(shop.build("wall_wood", x1 - 1, y1, x1 - 1, y1, 0, nobody)!, /lối vào nhà/);
  assert.equal(shop.build("door", x1 - 1, y1, x1 - 1, y1, 0, nobody), undefined);
});

/** A chair standing inside the house. */
const CHAIR = "chair";
const chairAt = { x: HOUSE.x + 320, y: 240 };
const inHouse = (s: Shop) => s.piecesByVenue().filter((p) => p.venue === "house");

test("furniture inside: needs a house, survives selling, and is there again after buying another", () => {
  const def = getDecorationDef(CHAIR);
  assert.ok(def, "catalog piece used by this test");
  assert.match(shop.buy(CHAIR, chairAt.x, chairAt.y, 0)!, /chưa có nhà/);
  run(buy());
  assert.equal(shop.buy(CHAIR, chairAt.x, chairAt.y, 0), undefined);
  const before = structuredClone(inHouse(shop));
  assert.equal(before.length, 1);
  run({ action: "move", cx: AT.cx + 5, cy: AT.cy });
  run({ action: "sell", from: cheap.id });
  assert.deepEqual(inHouse(shop), before);
  run(buy(dear.id));
  assert.deepEqual(inHouse(shop), before);
  const money = shop.money;
  shop.sell(before[0].id);
  assert.equal(shop.money, money + refundFor(def));
});

test("the room holds everything: any wall piece hangs somewhere, and old positions outside it come back inside or as money", async () => {
  run(buy());
  await shop.flush();
  for (const def of live.DECORATION_CATALOG) {
    const saved = { ...shop.snapshot(), money: 0, decorations: [{ kind: def.kind, x: HOUSE.x + 900, y: def.layer === "wall" ? 50 : 560, rotation: 0 }] };
    await shop.replace(saved);
    assert.equal(inHouse(shop).length, 1, `${def.kind} fits`);
    assert.equal(shop.money, 0);
  }
  // More chairs than the room holds: every one is either there or paid back.
  const chair = live.getDecorationDef(CHAIR)!;
  const many = Array.from({ length: 1500 }, (_, i) => ({ kind: CHAIR, x: HOUSE.x + 20 + (i % 32) * 40, y: 140 + Math.floor(i / 32) * 26, rotation: 0 }));
  await shop.replace({ ...shop.snapshot(), money: 0, decorations: many });
  assert.ok(shop.pieces.length > 200 && shop.pieces.length < 1500);
  assert.equal(shop.money, (1500 - shop.pieces.length) * chair.price);
  // Wall art of the restaurant stays on its wall.
  await shop.replace({ ...shop.snapshot(), decorations: [{ kind: "art_cats", x: live.RESTAURANT.x + 300, y: 60, rotation: 0 }] });
  assert.deepEqual(shop.pieces.map(({ kind, y }) => [kind, y]), [["art_cats", 60]]);
});

test("save round trip keeps the house, the money and the furniture, sold or not", async () => {
  run(buy());
  shop.buy(CHAIR, chairAt.x, chairAt.y, 0);
  await shop.flush();
  const again = await open(shop.shopId);
  assert.deepEqual(again.house, shop.house);
  assert.equal(again.money, shop.money);
  assert.equal(inHouse(again).length, 1);
  run({ action: "sell", from: cheap.id });
  await shop.flush();
  const sold = await open(shop.shopId);
  assert.equal(sold.house, undefined);
  assert.equal(inHouse(sold).length, 1);
});

test("a save carries the house with its price, its furniture, the wardrobe, the event gifts and the day's gift boxes together, and loads with any of them missing", async () => {
  run(buy());
  shop.buy(CHAIR, chairAt.x, chairAt.y, 0);
  shop.claimEventGift("noel", { round: 2, amount: 2000 });
  assert.equal(shop.openGiftBox(20), 1);
  const created = live.createCharacter(shop.wardrobe, { ...live.defaultLook("khoa"), hairColor: "hat_de" }, { returning: true, gift: "kimono" })!;
  shop.setWardrobe(live.saveOutfit(live.applyPurchase(created, "item", "non_noel"), 1));
  const paid = shop.house!.paid! + 7; // not today's price
  await shop.replace({ house: { ...shop.house!, paid } });
  await shop.flush();
  const key = `boba:shop:${shop.shopId}`;
  const saved = JSON.parse(stored.get(key)!) as Record<string, unknown>;
  const boxes = saved.giftBoxDay as { count: number };
  assert.equal(boxes.count, 1);
  const claim = { round: 2, amount: 2000, seen: false };
  assert.deepEqual([saved.house, saved.eventGifts], [{ kind: cheap.id, ...AT, paid }, { noel: claim }]);
  const clothes = saved.wardrobe as { look: { base: string }; owned: string[] };
  assert.equal(clothes.look.base, "khoa");
  assert.deepEqual([...clothes.owned].sort(), ["kimono", "non_noel"]);

  const load = async (change: Record<string, unknown>) => {
    const id = `unit-house-${seq++}`;
    stored.set(`boba:shop:${id}`, JSON.stringify({ ...saved, ...change })); // undefined = the field is missing
    return open(id);
  };
  const { paid: _paid, ...unpriced } = saved.house as PlacedHouse;
  for (const [change, house, furniture, gift] of [
    [{}, saved.house, 1, claim],
    [{ house: undefined }, undefined, 1, claim],
    [{ house: unpriced }, { ...unpriced, paid: cheap.price }, 1, claim],
    [{ decorations: undefined }, saved.house, 0, claim],
    [{ eventGifts: undefined }, saved.house, 1, undefined],
    [{ house: undefined, decorations: undefined, eventGifts: undefined, giftBoxDay: undefined }, undefined, 0, undefined],
    [{ giftBoxDay: undefined }, saved.house, 1, claim],
    [{ wardrobe: undefined }, saved.house, 1, claim],
    [{ wardrobe: undefined, house: undefined, decorations: undefined, eventGifts: undefined, giftBoxDay: undefined }, undefined, 0, undefined],
  ] as const) {
    const s = await load(change);
    const got = s.snapshot();
    assert.equal(s.money, shop.money);
    assert.deepEqual(s.house && { ...s.house, paid: live.housePaid(s.house) }, house);
    assert.equal(inHouse(s).length, furniture);
    assert.deepEqual(got.eventGifts!.noel, gift);
    assert.deepEqual(got.giftBoxDay, "giftBoxDay" in change ? undefined : boxes);
    assert.equal(live.needsCreation(got.wardrobe), "wardrobe" in change);
    if (!("wardrobe" in change)) assert.deepEqual(got.wardrobe, clothes);
  }
});

test("old and damaged saves: no house, money untouched", () => {
  assert.equal(store.parseShopSave({ version: 1, money: 70, decorations: [] }).house, null);
  for (const house of ["x", {}, { kind: "nope", cx: 1, cy: 1 }]) {
    const save = store.parseShopSave({ version: 1, money: 70, decorations: [], house });
    assert.equal(save.house, null);
    assert.equal(save.money, 70);
  }
});

test("restoring a backup: missing keeps the house, null removes it, a bad spot moves it, no room refunds it", async () => {
  run(buy());
  const house: PlacedHouse = { kind: cheap.id, ...AT, paid: cheap.price };
  await shop.replace({ money: 5 });
  assert.deepEqual(shop.house, house);
  await shop.replace({ house: null });
  assert.equal(shop.house, undefined);
  await shop.replace({ house });
  assert.deepEqual(shop.house, house);
  await shop.replace({ house: { kind: dear.id, cx: "1", cy: 1 } }); // no readable cell: the current one stays
  assert.deepEqual(shop.house, house);
  await shop.replace({ house: { kind: cheap.id, cx: 0, cy: 0 } });
  assert.equal(shop.house?.kind, cheap.id);
  assert.notDeepEqual(shop.house, { kind: cheap.id, cx: 0, cy: 0 });
  const tiles: Record<string, string> = {};
  for (let cy = 0; cy < YARD_ROWS; cy++) for (let cx = 0; cx < YARD_COLS; cx++) tiles[`f:${cx},${cy}`] = "floor_wood";
  await shop.replace({ money: 5, house, tiles });
  assert.equal(shop.house, undefined);
  assert.equal(shop.money, 5 + cheap.price);
});

/** Not cells of the yard; on the biggest ones `n + 1 === n`, so counting up from them never ends. */
const BAD_COORDS = [2 ** 53, 2 ** 53 - 1, -(2 ** 53), 1e300, -1e300, Number.MAX_VALUE, NaN, Infinity, -Infinity, 1.5, -1, YARD_COLS, YARD_ROWS + YARD_COLS];
/** Runs `fn` and fails when it took 50 ms or more (the server serves every room from one thread). */
function quick<T>(what: string, fn: () => T): T {
  const start = performance.now();
  const result = fn();
  const ms = performance.now() - start;
  assert.ok(ms < 50, `${what} took ${ms.toFixed(1)} ms`);
  return result;
}

test("coordinates outside the grid are refused at once, for every house action", () => {
  for (const bad of BAD_COORDS) {
    for (const at of [{ cx: bad, cy: AT.cy }, { cx: AT.cx, cy: bad }, { cx: bad, cy: bad }]) {
      // On the yard's 40 rows / 60 columns a bad column can still be a fine row and the other way round.
      const label = JSON.stringify([String(at.cx), String(at.cy)]);
      for (const kind of [cheap.id, dear.id]) {
        assert.equal(quick(`fits ${label}`, () => houseFitsGrid({ kind, ...at })), false, label);
        quick(`cells ${label}`, () => [houseCells({ kind, ...at }), houseFrontCells({ kind, ...at })]);
      }
      for (const payload of [{ action: "buy", kind: cheap.id, ...at }, { action: "move", ...at }, { action: "swap", from: cheap.id, kind: dear.id, ...at }]) {
        if (payload.action !== "buy" && !shop.house) shop.house = { kind: cheap.id, ...AT };
        if (payload.action === "buy") shop.house = undefined;
        const action = quick(`parse ${label}`, () => parseHouseAction(payload));
        if (!action) continue; // not whole numbers: dropped before the rules see it
        quick(`${payload.action} ${label}`, () => refused(action, /trong sân/));
      }
    }
  }
});

test("a saved house with impossible coordinates gets a new spot, and keeps what was paid", async () => {
  for (const bad of [2 ** 53, -(2 ** 53), 1e300, -1, 1.5, "1", null, undefined]) {
    const save = store.parseShopSave({ version: 1, money: 70, decorations: [], house: { kind: cheap.id, cx: bad, cy: 14, paid: 123 } });
    assert.equal(save.house?.paid, 123);
    const s = await open();
    stored.set(`boba:shop:${s.shopId}`, JSON.stringify(save));
    const again = await open(s.shopId);
    assert.equal(again.money, 70);
    assert.ok(again.house && houseFitsGrid(again.house), String(bad));
    assert.equal(again.house.kind, cheap.id);
    assert.equal(again.house.paid, 123);
  }
});

test("a saved house behind closed walls moves to where people can walk; it stays when everything is closed", () => {
  const house: PlacedHouse = { kind: cheap.id, ...AT, paid: 5 };
  const s = new SharedShop("unit-walls");
  s.money = 1e6;
  assert.equal(s.build("wall_wood", AT.cx - 3, AT.cy - 3, AT.cx + cheap.w + 3, AT.cy + cheap.h + 5, 0, nobody), undefined);
  const moved = restoreHouseSpot(house, s.tiles, PLAYER_RADIUS)!;
  assert.notDeepEqual(moved, house);
  assert.equal(moved.paid, 5);
  assert.equal(isHouseDoorReachable(s.tiles, moved, PLAYER_RADIUS), true);
  // The shop's lot (13 x 11 cells) and the street beside it (x < 0) walled off: no spot can be reached.
  assert.equal(s.build("wall_wood", 0, 11, 0, YARD_ROWS - 1, 0, nobody), undefined);
  assert.equal(s.build("wall_wood", 13, 0, 13, 11, 0, nobody), undefined);
  assert.equal(s.build("wall_wood", 0, 11, 13, 11, 0, nobody), undefined);
  assert.equal(isHouseDoorReachable(s.tiles, moved, PLAYER_RADIUS), false);
  assert.deepEqual(restoreHouseSpot(house, s.tiles, PLAYER_RADIUS), house);
  void s.discard();
});

/** Another catalog price for the time of `fn` (a new release or PRICE_SCALE). */
async function atPrice(id: string, price: number, fn: () => void | Promise<void>) {
  const def = live.getHouse(id)!;
  const old = def.price;
  def.price = price;
  try {
    await fn();
  } finally {
    def.price = old;
  }
}

test("refunds and swaps go by the price paid, not by today's catalog", async () => {
  const [paid, half] = [cheap.price, Math.floor(cheap.price * BUILD_REFUND_RATE)];
  run(buy());
  for (const price of [paid * 10, Math.floor(paid / 10)]) {
    await atPrice(cheap.id, price, async () => {
      run({ action: "move", cx: AT.cx + 1, cy: AT.cy });
      await shop.flush();
      const again = await open(shop.shopId);
      const money = again.money;
      const swapped = await open();
      swapped.money = dear.price;
      swapped.house = again.house;
      assert.equal(again.runHouseAction({ action: "sell", from: cheap.id }, true, NOBODY).ok, true);
      assert.equal(again.money, money + half);
      const plan = swapped.runHouseAction({ action: "swap", from: cheap.id, ...houseSwapSpot(swapped.house!, dear.id) }, true, NOBODY);
      assert.equal(plan.ok && plan.amount, half - dear.price);
      assert.equal(swapped.house?.paid, dear.price);
      // No room left when the shop loads: everything paid comes back.
      const tiles = Object.fromEntries(Array.from({ length: YARD_ROWS * YARD_COLS }, (_, i) => [`f:${i % YARD_COLS},${Math.floor(i / YARD_COLS)}`, "floor_wood"]));
      await swapped.replace({ money: 1, house: { kind: cheap.id, ...AT, paid }, tiles });
      assert.equal(swapped.house, undefined);
      assert.equal(swapped.money, 1 + paid);
      // Saves without the price (or with a broken one) use the catalog's.
      for (const broken of [undefined, null, "9", -1]) {
        const save = store.parseShopSave({ version: 1, money: 0, decorations: [], house: { kind: cheap.id, ...AT, paid: broken } });
        assert.deepEqual(save.house, { kind: cheap.id, ...AT });
        assert.equal(live.housePaid(save.house), price);
      }
      const old = await open();
      old.house = { kind: cheap.id, ...AT };
      assert.equal(old.runHouseAction({ action: "sell", from: cheap.id }, true, NOBODY).ok, true);
      assert.equal(old.money, Math.floor(price * BUILD_REFUND_RATE));
    });
  }
});

test("a retired house can be moved and sold, not bought; loading keeps it", async () => {
  run(buy());
  await shop.flush();
  live.getHouse(cheap.id)!.retired = true;
  try {
    const again = await open(shop.shopId);
    assert.deepEqual(again.house, shop.house);
    assert.equal(run({ action: "move", cx: AT.cx + 1, cy: AT.cy }).ok, true);
    const money = shop.money;
    assert.equal(run({ action: "sell", from: cheap.id }).ok, true);
    assert.equal(shop.money, money + houseRefund(cheap));
    refused(buy(), /kiểu nhà/);
  } finally {
    delete live.getHouse(cheap.id)!.retired;
  }
});

test("furniture inside can't be sold or moved while the yard has no house", () => {
  run(buy());
  shop.buy(CHAIR, chairAt.x, chairAt.y, 0);
  run({ action: "sell", from: cheap.id });
  const before = { money: shop.money, pieces: structuredClone(shop.pieces) };
  const { id } = shop.pieces[0];
  assert.match(shop.sell(id)!, /chưa có nhà/);
  assert.match(shop.move(id, chairAt.x + 40, chairAt.y, undefined)!, /chưa có nhà/);
  assert.match(shop.move(id, 480, 400, undefined)!, /chưa có nhà/);
  assert.deepEqual({ money: shop.money, pieces: shop.pieces }, before);
  run(buy());
  assert.equal(shop.sell(id), undefined);
  assert.equal(shop.pieces.length, 0);
});

test("can't be placed with somebody on its new doormat", () => {
  const door = houseDoor({ kind: cheap.id, ...AT })!;
  const x = door.outsideSpawn.x;
  for (const y of [door.enter.top + 1, door.enter.top + 20, door.enter.bottom]) refused(buy(), /đang đứng/, [{ x, y }]);
  assert.equal(run(buy(), [door.outsideSpawn]).ok, true);
  assert.equal(run({ action: "move", ...AT }, [door.outsideSpawn]).ok, true);
});

test("area, collisions and doors follow the house", () => {
  const house: PlacedHouse = { kind: cheap.id, ...AT };
  assert.equal(areaOf(HOUSE_ENTRY_SPAWN), "house");
  assert.equal(areaOf(FARM_ENTRY_SPAWN), "farm");
  assert.deepEqual(stationsAt(HOUSE_ENTRY_SPAWN), []);
  assert.deepEqual(resolveCollisions({ x: HOUSE.x - 50, y: 700 }), { x: HOUSE.x + PLAYER_RADIUS, y: HOUSE.height - PLAYER_RADIUS });
  const rect = houseRect(house)!;
  const inside = { x: rect.left + 5, y: rect.top + 60 };
  assert.deepEqual(resolveCollisions(inside), inside);
  assert.equal(resolveCollisions(inside, undefined, house).x, rect.left - PLAYER_RADIUS);

  const door = houseDoor(house)!;
  const mat = { x: door.outsideSpawn.x, y: rect.bottom + 20 };
  assert.equal(doorAt(mat, 24), undefined);
  assert.equal(doorAt(mat, 24, doorsWith(house))?.outside, true);
  assert.equal(doorAt(door.outsideSpawn, 24, doorsWith(house)), undefined);
  assert.equal(doorAt({ x: HOUSE_EXIT_ZONE.left + 40, y: HOUSE.height - 18 }, 0, doorsWith(house))?.outside, false);
  assert.equal(doorAt(HOUSE_ENTRY_SPAWN, 24, doorsWith(house)), undefined);
  assert.equal(doorsWith({ kind: "", cx: 0, cy: 0 }), DOORS);
  assert.equal(doorsWith(undefined), DOORS);
  const seat = { id: "a", kind: CHAIR, ...chairAt, sit: chairAt, slots: [chairAt], depth: 0 };
  assert.equal(isPlayerSeatEnabled(seat, "playing"), true);
  for (const h of HOUSES) assert.equal(getHouse(h.id), h);
});

const ROOM_TEST = "room: only the host trades, everybody uses the door, selling brings people inside out";
// The schema classes need the server's tsconfig (experimental decorators), which only a new process can switch to.
const SERVER_TSCONFIG = join("server", "tsconfig.json");
const inChild = process.env.TSX_TSCONFIG_PATH === SERVER_TSCONFIG;
test(`${ROOM_TEST} (own process)`, { skip: inChild }, async () => {
  const { NODE_TEST_CONTEXT: _parentRunner, ...env } = process.env;
  const args = ["--import", "tsx", "--test", "--test-reporter=tap", `--test-name-pattern=^${ROOM_TEST}$`, join("unit-tests", "houses.test.ts")];
  const { stdout } = await promisify(execFile)(process.execPath, args, { env: { ...env, TSX_TSCONFIG_PATH: SERVER_TSCONFIG } });
  assert.match(stdout, /# pass 1\n/);
});
test(ROOM_TEST, { skip: !inChild }, async () => {
  const { BobaShopRoom } = await import("../server/src/rooms/BobaShopRoom.ts");
  const { Player } = await import("@boba/shared/schema");
  const room = new BobaShopRoom();
  const internals = room as unknown as {
    hostKey: string;
    hostShop: Shop;
    sessionNames: Map<string, string>;
    mirrorShop(): void;
    onShopEvent(event: unknown): void;
    messages: Record<string, (client: unknown, payload?: unknown) => void>;
  };
  internals.hostKey = "host";
  internals.hostShop = shop;
  internals.sessionNames.set("H", "host").set("G", "guest");
  const results: HouseResultEvent[] = [];
  const client = (sessionId: string) => ({ sessionId, send: (type: string, e: HouseResultEvent) => type === "house_result" && results.push(e) });
  const add = (id: string) => {
    const player = new Player();
    Object.assign(player, { x: 240, y: 1370 });
    room.state.players.set(id, player);
    return player;
  };
  const [host, guest] = [add("H"), add("G")];
  internals.mirrorShop();
  shop.subscribe((e) => internals.onShopEvent(e));
  assert.equal(room.state.house.enabled, true);
  assert.equal(room.state.house.kind, "");

  internals.messages.house_action(client("G"), buy());
  assert.equal(results.at(-1)?.ok, false);
  internals.messages.house_action(client("H"), buy());
  assert.deepEqual(results.at(-1), { action: "buy", ok: true, amount: -cheap.price });
  assert.equal(room.state.house.kind, cheap.id);
  assert.equal(room.state.house.paid, cheap.price);

  const door = houseDoor(room.state.house)!;
  Object.assign(guest, { x: door.outsideSpawn.x, y: door.enter.top + 20 });
  internals.messages.use_door(client("G"));
  assert.deepEqual({ x: guest.x, y: guest.y }, HOUSE_ENTRY_SPAWN);
  // Guests may furnish it by the same rules as the shop (seat id below = the piece the guest sits on).
  shop.buy(CHAIR, chairAt.x, chairAt.y, 0);
  Object.assign(guest, { seatId: shop.pieces[0].id, ...chairAt });
  const seqBefore = guest.teleportSeq;
  internals.messages.house_action(client("H"), { action: "sell", from: cheap.id });
  assert.equal(results.at(-1)?.amount, houseRefund(cheap));
  assert.deepEqual({ x: guest.x, y: guest.y, seat: guest.seatId }, { ...door.outsideSpawn, seat: "" });
  assert.equal(guest.teleportSeq, seqBefore + 1);
  assert.deepEqual({ x: host.x, y: host.y }, { x: 240, y: 1370 });
  assert.equal(room.state.decorations.length, 1);

  // Sold again while the guest carries the host around in it: both come out together, nobody keeps a pose.
  for (const pose of ["carry", "cradle", "sleep", "bed"] as const) {
    internals.messages.house_action(client("H"), buy());
    assert.equal(results.at(-1)?.ok, true, pose);
    Object.assign(guest, HOUSE_ENTRY_SPAWN);
    Object.assign(host, HOUSE_ENTRY_SPAWN);
    if (pose === "sleep") host.sleeping = guest.sleeping = true;
    else if (pose === "bed") Object.assign(guest, { bedId: "deco_x" });
    else {
      Object.assign(guest, { carrying: "H", carryArms: pose === "cradle" });
      host.carriedBy = "G";
    }
    internals.messages.house_action(client("H"), { action: "sell", from: cheap.id });
    assert.equal(results.at(-1)?.ok, true, pose);
    for (const p of [host, guest]) {
      assert.equal(areaOf(p), "yard", pose);
      assert.ok(Math.hypot(p.x - door.outsideSpawn.x, p.y - door.outsideSpawn.y) < 80, pose);
      assert.deepEqual([p.sleeping, p.bedId, p.seatId], [false, "", ""], pose);
    }
    Object.assign(guest, { x: 240, y: 1370, carrying: "", carryArms: false });
    Object.assign(host, { x: 240, y: 1370, carriedBy: "" });
  }
});
