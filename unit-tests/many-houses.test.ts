// Several houses per yard (shared/src/houses.ts, SharedShop): old saves, buying up to MAX_HOUSES, places, rooms of their
// own size, moving to a smaller one. The room with old and new clients is in rooms/houses-room.test.ts.
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import {
  BUILD_TILE,
  FARM,
  HOUSE,
  HOUSES,
  HOUSE_ROOMS,
  HOUSE_WALL_BOTTOM,
  LIVESTOCK,
  MAX_HOUSES,
  MINIGAME,
  PLAYER_RADIUS,
  POND,
  RESTAURANT,
  YARD,
  areaOf,
  canPlaceDecoration,
  decorRooms,
  doorAt,
  doorsWith,
  freeHouseSlot,
  getDecorationDef,
  houseDoor,
  houseFrontCells,
  housePlaceError,
  houseRect,
  houseRefund,
  houseRoom,
  houseSlotAt,
  housesOf,
  parseHouseAction,
  petHasCompany,
  refundFor,
  resolveCollisions,
  samePlace,
  type HouseAction,
  type HouseSet,
  type PlacedHouse,
} from "@boba/shared";
import type { SharedShop as Shop } from "../server/src/shop/SharedShop.ts";

process.env.UPSTASH_REDIS_REST_URL = "http://fake-storage.invalid";
process.env.UPSTASH_REDIS_REST_TOKEN = "test";
const stored = new Map<string, string>();
globalThis.fetch = (async (_url: unknown, init: { body: string }) => {
  const [command, key, value] = JSON.parse(init.body) as string[];
  if (command === "SET") stored.set(key, value);
  return new Response(JSON.stringify({ result: command === "GET" ? stored.get(key) ?? null : "OK" }));
}) as unknown as typeof fetch;

let SharedShop: typeof Shop;
let store: typeof import("../server/src/persistence/ShopStore.ts");
before(async () => {
  store = await import("../server/src/persistence/ShopStore.ts");
  ({ SharedShop } = await import("../server/src/shop/SharedShop.ts"));
});

const [small, , , , , , middle] = HOUSES;
const big = HOUSES[HOUSES.length - 1];
/** Far enough apart for the biggest house. */
const SPOTS = [{ cx: 16, cy: 12 }, { cx: 32, cy: 12 }, { cx: 16, cy: 26 }, { cx: 32, cy: 26 }, { cx: 46, cy: 26 }];
const CHAIR = "chair";
const chair = getDecorationDef(CHAIR)!;
const nobody = () => false;

let shop: Shop;
let seq = 0;
const opened: Shop[] = [];
async function open(id = `unit-many-${seq++}`): Promise<Shop> {
  const s = new SharedShop(id);
  await s.load();
  opened.push(s);
  return s;
}
const load = (save: object) => {
  const id = `unit-many-${seq++}`;
  stored.set(`boba:shop:${id}`, JSON.stringify(save));
  return open(id);
};
beforeEach(async () => {
  shop = await open();
  shop.money = big.price * 10;
});
after(() => Promise.all(opened.map((s) => s.discard())));

const run = (action: HouseAction, people: { x: number; y: number }[] = []) => shop.runHouseAction(action, true, people);
const buy = (slot: number, kind = small.id, at = SPOTS[slot]): HouseAction => ({ action: "buy", kind, slot, ...at });
function refused(action: HouseAction, reason: RegExp) {
  const state = () => structuredClone({ money: shop.money, houses: shop.houses, pieces: shop.pieces });
  const was = state();
  const plan = run(action);
  assert.equal(plan.ok, false);
  assert.match((plan as { reason: string }).reason, reason);
  assert.deepEqual(state(), was);
}
/** A point in the room of `slot`, from its top-left corner. */
const inRoom = (slot: number, x: number, y: number) => ({ x: HOUSE_ROOMS.x + slot * HOUSE_ROOMS.stride + x, y: HOUSE_ROOMS.y + y });
const set = (list: HouseSet["list"], rooms = true): HouseSet => ({ list, rooms });

test("rooms grow with the price, from 1200x800 to 2800x1800, in whole cells", () => {
  assert.deepEqual([small.room, middle.room, big.room], [{ width: 1200, height: 800 }, { width: 1800, height: 1200 }, { width: 2800, height: 1800 }]);
  const byPrice = [...HOUSES].sort((a, b) => a.price - b.price);
  byPrice.forEach(({ room }, i) => {
    assert.ok(room.width % BUILD_TILE === 0 && room.height % BUILD_TILE === 0);
    if (i) assert.ok(room.width > byPrice[i - 1].room.width && room.height > byPrice[i - 1].room.height);
    assert.ok(room.width <= HOUSE_ROOMS.maxWidth && room.height <= HOUSE_ROOMS.maxHeight);
  });
});

test("the rooms lie outside every other area, and apart from each other", () => {
  for (const box of [HOUSE, FARM, POND, LIVESTOCK, MINIGAME, RESTAURANT, YARD]) assert.ok(box.x + box.width < HOUSE_ROOMS.x - 400);
  for (let slot = 0; slot < MAX_HOUSES; slot++) {
    const room = houseRoom(slot, big.id);
    for (const [x, y] of [[0, 0], [big.room.width, 0], [0, big.room.height], [big.room.width, big.room.height]]) {
      assert.equal(areaOf({ x: room.x + x, y: room.y + y }), "house");
      assert.equal(houseSlotAt({ x: room.x + x, y: room.y + y }), slot);
    }
  }
  assert.equal(areaOf({ x: MINIGAME.x + MINIGAME.width, y: 100 }), "minigame");
  assert.equal(areaOf({ x: 100, y: YARD.y }), "yard");
  assert.equal(houseSlotAt({ x: HOUSE.x + 10, y: 100 }), 0);
  assert.equal(samePlace(inRoom(0, 100, 200), inRoom(1, 100, 200)), false);
  assert.equal(petHasCompany(inRoom(1, 100, 200), [inRoom(0, 100, 200)]), false);
  assert.equal(petHasCompany(inRoom(1, 100, 200), [inRoom(1, 900, 700)]), true);
});

test("an old save opens as house #1 with all its furniture where it stood, no money lost, and stays readable for it", async () => {
  const at = (kind: string, x: number, y: number, rotation = 0) => ({ kind, x: HOUSE.x + x, y, rotation });
  const old = {
    version: 1,
    money: 4321,
    decorations: [at(CHAIR, 20, 104), at(CHAIR, 580, 340), at("sofa_lilac", 300, 240), at("art_cats", 300, 50), { kind: CHAIR, x: 480, y: 400, rotation: 0 }],
    house: { kind: big.id, ...SPOTS[0], paid: 777 },
  };
  assert.ok(old.decorations.every((d) => canPlaceDecoration(d.kind, d.x, d.y, [], undefined, d.rotation)), "a layout the old room allowed");
  const s = await load(old);
  assert.equal(s.money, 4321);
  assert.deepEqual(s.houses.filter(Boolean), [old.house]);
  assert.deepEqual(s.pieces.slice(0, 4).map(({ kind, x, y }) => ({ kind, x, y })), old.decorations.slice(0, 4).map(({ kind, x, y }) => ({ kind, ...inRoom(0, x - HOUSE.x, y) })));
  assert.ok(s.pieces.slice(0, 4).every((p) => houseSlotAt(p) === 0));
  // Written back the same, so nothing drifts from save to save.
  const saved = s.snapshot();
  assert.deepEqual([saved.house, saved.houses, saved.decorations], [old.house, [], old.decorations]);
  // Without a house the furniture waits for the next one.
  const homeless = await load({ ...old, house: null });
  assert.deepEqual(homeless.snapshot().decorations, old.decorations);
  assert.equal(homeless.money, 4321);
});

test("buying two to four houses; the fifth is refused; each has its own furniture and survives a save", async () => {
  for (let slot = 0; slot < MAX_HOUSES; slot++) {
    assert.equal(freeHouseSlot(set(shop.houses)), slot);
    const money = shop.money;
    assert.equal(run(buy(slot, HOUSES[slot].id)).ok, true);
    assert.equal(shop.money, money - HOUSES[slot].price);
    refused(buy(slot, HOUSES[slot].id, SPOTS[4]), slot === MAX_HOUSES - 1 ? /tối đa 4/ : /đã thay đổi/); // pressed twice
    const spot = inRoom(slot, 1000, 700);
    assert.equal(shop.buy(CHAIR, spot.x, spot.y, 0), undefined);
  }
  assert.equal(freeHouseSlot(set(shop.houses)), undefined);
  for (const slot of [undefined, 4, -1]) refused({ action: "buy", kind: small.id, ...SPOTS[4], slot }, /tối đa 4/);
  await shop.flush();
  const again = await open(shop.shopId);
  assert.deepEqual(again.houses, shop.houses);
  assert.deepEqual(again.pieces.map(({ x, y }) => ({ x, y })), shop.pieces.map(({ x, y }) => ({ x, y })));
  assert.equal(again.money, shop.money);
  // One slot is sold: its furniture stays for the next house there, the others are untouched.
  const money = shop.money;
  assert.equal(run({ action: "sell", from: HOUSES[1].id, slot: 1 }).ok, true);
  assert.equal(shop.money, money + houseRefund(HOUSES[1]));
  assert.deepEqual(shop.houses.map(Boolean), [true, false, true, true]);
  assert.equal(shop.pieces.length, MAX_HOUSES);
  assert.match(shop.buy(CHAIR, inRoom(1, 200, 200).x, 200, 0)!, /chưa có nhà/);
  assert.equal(freeHouseSlot(set(shop.houses)), 1);
  refused({ action: "sell", from: HOUSES[1].id, slot: 1 }, /chưa có nhà/);
});

test("houses don't stand on each other, on the ground before a door, or in the only way to one", () => {
  run(buy(0));
  const { cx, cy } = SPOTS[0];
  refused(buy(1, small.id, { cx: cx + 1, cy }), /nhà khác/);
  const front = houseFrontCells({ kind: small.id, cx, cy })[0];
  refused(buy(1, small.id, { cx, cy: front.cy }), /chừa lối/);
  refused(buy(1, small.id, { cx, cy: cy - small.h - 1 }), /chắn/);
  assert.equal(run(buy(1, small.id, { cx: cx + small.w, cy })).ok, true, "side by side is fine");
  refused({ action: "move", slot: 1, cx: cx + 1, cy }, /nhà khác/);
  assert.equal(run({ action: "move", slot: 1, cx: cx + small.w + 1, cy }).ok, true, "over its own old spot");

  // House 0 in a yard walled in but for a gap; a house on the gap would shut it.
  run({ action: "sell", from: small.id, slot: 1 });
  const [x0, y0, x1, y1] = [cx - 3, cy - 2, cx + small.w + 3, cy + small.h + 4];
  for (const wall of [[x0, y0, x0, y1], [x1, y0, x1, y1], [x0, y0, x1, y0], [x0 + 1, y1, x0 + 1, y1], [x0 + 4, y1, x1, y1]]) {
    assert.equal(shop.build("wall_wood", wall[0], wall[1], wall[2], wall[3], 0, nobody), undefined);
  }
  refused(buy(1, small.id, { cx: x0 + 1, cy: y1 + 1 }), /lối vào nhà khác/);
  assert.match(shop.build("wall_wood", x0 + 2, y1, x0 + 3, y1, 0, nobody)!, /lối vào nhà/);
});

test("building keeps off every house", () => {
  run(buy(0));
  run(buy(1));
  const { cx, cy } = SPOTS[1];
  assert.match(shop.build("floor_wood", cx, cy, cx, cy, 0, nobody)!, /nhà/);
  assert.match(shop.build("wall_wood", cx - 2, cy - 2, cx + small.w + 1, cy + small.h + 3, 0, nobody)!, /lối vào nhà/);
});

test("a smaller house: what doesn't fit is sold by the usual rule, the rest stays, in one step", () => {
  run(buy(0, big.id));
  run(buy(1, big.id));
  const place = (slot: number, x: number, y: number, kind = CHAIR) => {
    const p = inRoom(slot, x, y);
    assert.equal(shop.buy(kind, p.x, p.y, 0), undefined, `${kind} at ${x},${y}`);
  };
  place(1, 200, 200);
  place(1, small.room.width - 20, small.room.height - 20);
  place(1, small.room.width, 300); // half of it would stand in the wall
  place(1, 2000, 1500);
  place(1, 2000, 50, "art_cats");
  place(0, 2000, 1500); // the other house keeps its own
  const money = shop.money;
  const plan = run({ action: "swap", slot: 1, from: big.id, kind: small.id, ...SPOTS[1] });
  assert.ok(plan.ok);
  const sold = 2 * refundFor(chair) + refundFor(getDecorationDef("art_cats")!);
  assert.deepEqual([plan.furniture.ids.length, plan.furniture.refund], [3, sold]);
  assert.equal(plan.amount, houseRefund(big) - small.price + sold);
  assert.equal(shop.money, money + plan.amount);
  assert.equal(shop.pieces.filter((p) => houseSlotAt(p) === 1).length, 2);
  assert.equal(shop.pieces.filter((p) => houseSlotAt(p) === 0).length, 1);
  // Moving and growing sell nothing.
  assert.equal(run({ action: "move", slot: 1, cx: SPOTS[1].cx + 1, cy: SPOTS[1].cy }).ok, true);
  const grown = run({ action: "swap", slot: 1, from: small.id, kind: big.id, ...SPOTS[1] });
  assert.ok(grown.ok && !grown.furniture.ids.length);
  // Sold, then a smaller house in the same slot: the same rule for what waited there.
  run({ action: "sell", slot: 0, from: big.id });
  const next = run(buy(0));
  assert.ok(next.ok);
  assert.equal(next.amount, refundFor(chair) - small.price);
});

test("people and furniture stay inside the walls of the house they are in", () => {
  const houses = set([{ kind: small.id, ...SPOTS[0] }, { kind: big.id, ...SPOTS[1] }]);
  for (const [slot, { room }] of [[0, small], [1, big]] as const) {
    const far = inRoom(slot, 2900, 1900);
    assert.deepEqual(resolveCollisions(far, undefined, houses), inRoom(slot, room.width - PLAYER_RADIUS, room.height - PLAYER_RADIUS));
    assert.deepEqual(resolveCollisions(inRoom(slot, -50, 0), undefined, houses), inRoom(slot, PLAYER_RADIUS, HOUSE_WALL_BOTTOM));
    const fits = (x: number, y: number) => {
      const p = inRoom(slot, x, y);
      return canPlaceDecoration(CHAIR, p.x, p.y, [], undefined, 0, false, houses);
    };
    assert.equal(fits(room.width - 20, room.height - 20), true);
    assert.equal(fits(room.width, 400), false);
    assert.equal(fits(400, room.height), false);
    assert.equal(fits(400, 40), false);
  }
  assert.deepEqual(decorRooms(houses).map((r) => [r.area, r.house]), [["shop", undefined], ["restaurant", undefined], ["house", 0], ["house", 1]]);
  assert.deepEqual(decorRooms(undefined).map((r) => r.area), ["shop", "restaurant"]);
});

test("furniture can't be put past the walls, nor in a slot without a house", () => {
  run(buy(0));
  const past = inRoom(0, small.room.width + 100, 300);
  assert.match(shop.buy(CHAIR, past.x, past.y, 0)!, /Không đặt được/);
  const none = inRoom(1, 200, 300);
  assert.match(shop.buy(CHAIR, none.x, none.y, 0)!, /chưa có nhà/);
  const ok = inRoom(0, 1100, 700);
  assert.equal(shop.buy(CHAIR, ok.x, ok.y, 0), undefined);
  assert.match(shop.move(shop.pieces[0].id, past.x, past.y, undefined)!, /Không đặt được/);
  assert.match(shop.move(shop.pieces[0].id, none.x, none.y, undefined)!, /chưa có nhà/);
});

test("every house has its own door; with an older client around only the first opens, into the small room", () => {
  const list: (PlacedHouse | undefined)[] = [{ kind: small.id, ...SPOTS[0] }, undefined, { kind: big.id, ...SPOTS[2] }];
  const mat = (i: number) => ({ x: houseDoor(list[i])!.outsideSpawn.x, y: houseRect(list[i])!.bottom + 10 });
  for (const slot of [0, 2]) {
    const door = doorAt(mat(slot), 0, doorsWith(set(list)))!.door;
    assert.equal(door.house, slot);
    assert.equal(houseSlotAt(door.insideSpawn), slot);
    assert.deepEqual(resolveCollisions(door.insideSpawn, undefined, set(list)), door.insideSpawn);
    const exit = { x: (door.exit.left + door.exit.right) / 2, y: door.exit.bottom - PLAYER_RADIUS };
    assert.equal(doorAt(exit, 0, doorsWith(set(list)))?.door.house, slot);
  }
  assert.equal(areaOf(doorAt(mat(0), 0, doorsWith(set(list, false)))!.door.insideSpawn), "house");
  assert.ok(doorAt(mat(0), 0, doorsWith(set(list, false)))!.door.insideSpawn.x < HOUSE.x + HOUSE.width);
  assert.equal(doorAt(mat(2), 0, doorsWith(set(list, false))), undefined);
  const one = list[0]!;
  assert.equal(housesOf({ house: one }), one);
  assert.equal(housesOf({ house: one, houses: { enabled: false, ...set([]) } }), one);
});

test("the client's preview says the same as the server", () => {
  run(buy(0));
  const site = { tiles: shop.tiles, people: [], radius: PLAYER_RADIUS, house: set(shop.houses) };
  const at = { kind: small.id, cx: SPOTS[0].cx + 1, cy: SPOTS[0].cy };
  assert.match(housePlaceError(at, { ...site, slot: 1 })!, /nhà khác/);
  assert.equal(housePlaceError(at, { ...site, slot: 0 }), undefined);
});

test("damaged and foreign saves of more houses", async () => {
  const good = { slot: 2, kind: small.id, ...SPOTS[2], paid: 5 };
  const save = store.parseShopSave({ version: 1, money: 1, decorations: [], houses: [good, { ...good, slot: 2 }, { ...good, slot: "x" }, { ...good, kind: "nope" }, null, { ...good, slot: 9 }] });
  assert.deepEqual(save.houses!.map((h) => h.slot), [1, 2, 3]);
  // All on one spot: they move apart, each keeps its price.
  const s = await load(save);
  assert.deepEqual(s.houses.map((h) => h?.paid), [undefined, 5, 5, 5]);
  assert.equal(new Set(s.houses.filter(Boolean).map((h) => `${h!.cx},${h!.cy}`)).size, 3);
  assert.equal(s.money, 1);
  assert.deepEqual(store.parseShopSave({ version: 1, money: 1, decorations: [], houses: "x" }).houses, []);
  assert.equal(parseHouseAction({ action: "sell", from: small.id, slot: "1" }), undefined);
  assert.deepEqual(parseHouseAction({ action: "sell", from: small.id, slot: 1 }), { action: "sell", from: small.id, slot: 1 });
});

test("restoring a backup from before several houses keeps the other houses and what is in them", async () => {
  run(buy(0));
  run(buy(1));
  const p = inRoom(1, 300, 300);
  shop.buy(CHAIR, p.x, p.y, 0);
  const house = shop.house!;
  await shop.replace({ money: 9, house, decorations: [{ kind: CHAIR, x: HOUSE.x + 100, y: 200, rotation: 0 }] });
  assert.deepEqual(shop.houses.map(Boolean), [true, true, false, false]);
  assert.deepEqual(shop.pieces.map(houseSlotAt), [0, 1]);
  await shop.replace({ houses: [], decorations: [] });
  assert.deepEqual([shop.houses.map(Boolean), shop.pieces.length], [[true, false, false, false], 0]);
});
