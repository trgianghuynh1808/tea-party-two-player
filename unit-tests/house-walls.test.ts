// Partition walls in the houses (shared/src/houseWalls.ts, SharedShop.buildHouseWalls): where they may stand, nobody shut in,
// prices and refunds, saves. The room with old and new clients is in rooms/houses-room.test.ts.
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import {
  ERASE_TOOL, HOUSES, PLAYER_RADIUS, PLAYER_SPEED, canPlaceDecoration, getHouseWall, houseCellRect, houseDoorLook, houseRoom,
  houseWallKey, houseWallMask, houseWallRefund, houseWallsOf, houseWayOut, isHouseWallCell, parseHouseWallKey, stepMovement, type HouseSet,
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
before(async () => {
  ({ SharedShop } = await import("../server/src/shop/SharedShop.ts"));
});
const opened: Shop[] = [];
after(() => Promise.all(opened.map((s) => s.discard())));
let seq = 0;
async function load(save?: object): Promise<Shop> {
  const id = `unit-walls-${seq++}`;
  if (save) stored.set(`boba:shop:${id}`, JSON.stringify(save));
  const s = new SharedShop(id);
  await s.load();
  opened.push(s);
  return s;
}

const small = HOUSES[0];
const big = HOUSES[HOUSES.length - 1];
const CREAM = "house_wall_cream";
const WOOD = "house_wall_wood";
const DOOR = "house_door";
const price = (kind: string) => getHouseWall(kind)!.price;
const refund = (kind: string) => houseWallRefund(getHouseWall(kind)!);
const room = houseRoom(0, small.id); // 30 x 20 cells, floor from row 2
const START = 10_000_000;
let shop: Shop;
beforeEach(async () => {
  shop = await load({ version: 1, money: START, decorations: [], house: { kind: small.id, cx: 16, cy: 12 } });
});
const mid = (cx: number, cy: number) => ({ x: room.x + cx * 40 + 20, y: room.y + cy * 40 + 20 });
const build = (tool: string, x0: number, y0: number, x1 = x0, y1 = y0, people: { x: number; y: number }[] = [room.entry], payer?: Shop) =>
  shop.buildHouseWalls(0, tool, x0, y0, x1, y1, people, payer);
const kindAt = (cx: number, cy: number) => shop.houseWalls.get(houseWallKey(0, cx, cy));
const houses = (s = shop): HouseSet => ({ list: s.houses, rooms: true, walls: s.houseWalls });

test("a wall across the room with a door: people get through the door and nowhere else", () => {
  assert.match(build(CREAM, 0, 10, 29, 10, [room.entry, mid(5, 5)])!, /nhốt/, "somebody is behind it");
  assert.equal(shop.houseWalls.size, 0);
  assert.equal(shop.money, START);
  assert.equal(build(CREAM, 0, 10, 29, 10), undefined);
  assert.equal(shop.houseWalls.size, 30);
  assert.equal(shop.money, START - 30 * price(CREAM));
  const walk = (cx: number) => {
    let p = mid(cx, 14);
    for (let i = 0; i < 200; i++) p = stepMovement(p, 0, -1, 0.05, undefined, houses());
    return p.y;
  };
  assert.ok(walk(8) > mid(8, 10).y);
  assert.equal(build(DOOR, 8, 10), undefined);
  assert.equal(shop.money, START - 30 * price(CREAM) - price(DOOR) + refund(CREAM));
  assert.equal(walk(8), room.y + 90, "through the door up to the back wall");
  assert.ok(walk(12) > mid(12, 10).y);
  assert.ok(PLAYER_SPEED * 0.05 < 16 + 2 * PLAYER_RADIUS);
  assert.match(build(CREAM, 8, 10, 8, 10, [room.entry, mid(3, 4)])!, /nhốt/, "the only door");
  assert.equal(kindAt(8, 10), DOOR);
});

test("no wall on people, furniture, the way out or outside the floor; no furniture on a wall", () => {
  assert.equal(build(CREAM, 0, 1), "Không xây được ở đây");
  assert.equal(build(CREAM, 30, 5), "Không xây được ở đây");
  for (const [cx, cy] of [[14, 19], [15, 19], [15, 17]]) assert.equal(isHouseWallCell(room, cx, cy), false);
  assert.equal(isHouseWallCell(room, 13, 19), true);
  assert.match(build(CREAM, 5, 5, 5, 5, [mid(5, 5)])!, /người/);
  const chair = mid(5, 5);
  assert.equal(shop.buy("chair", chair.x, chair.y, 0), undefined);
  const before = shop.money;
  assert.match(build(CREAM, 5, 5)!, /đồ/);
  assert.equal(shop.money, before);
  assert.match(build(CREAM, 3, 5, 8, 5)!, /đồ/, "the rest of the line is built, and the player is told");
  assert.deepEqual([kindAt(4, 5), kindAt(5, 5), kindAt(6, 5)], [CREAM, undefined, CREAM]);
  const id = shop.pieces[0].id;
  const wall = mid(4, 5);
  assert.equal(shop.move(id, wall.x, wall.y, undefined), "Không đặt được ở đây");
  assert.equal(shop.buy("chair", wall.x, wall.y, 0), "Không đặt được ở đây");
  assert.equal(canPlaceDecoration("chair", wall.x, wall.y, [], undefined, 0, false, houses()), false);
  assert.equal(canPlaceDecoration("chair", wall.x, wall.y + 60, [], undefined, 0, false, houses()), true);
  assert.equal(build(CREAM, NaN, 5), "Không xây được ở đây");
  assert.equal(build("wall_wood", 9, 9), "Không có loại này");
  assert.equal(shop.buildHouseWalls(1, CREAM, 5, 5, 5, 5, []), "Sân này chưa có nhà");
});

test("doors only in a horizontal wall, with both sides kept open", () => {
  assert.match(build(DOOR, 5, 5)!, /tường ngang/);
  build(CREAM, 5, 4, 5, 8);
  assert.match(build(DOOR, 5, 6)!, /tường ngang/, "vertical");
  build(WOOD, 10, 6, 14, 6);
  assert.equal(build(DOOR, 12, 6), undefined);
  assert.equal(houseDoorLook(shop.houseWalls, 0, 12, 6), WOOD);
  assert.match(build(CREAM, 12, 7)!, /cửa/);
  assert.match(build(DOOR, 13, 6)!, /tường ngang/, "no double doors");
  assert.equal(houseWallMask(shop.houseWalls, 0, 13, 6), 2 | 8);
});

test("no solid 2x2 block; a drag two cells thick is a line", () => {
  assert.equal(build(CREAM, 3, 5, 8, 6), undefined);
  assert.deepEqual([shop.houseWalls.size, kindAt(3, 5), kindAt(3, 6)], [6, CREAM, undefined]);
  assert.match(build(CREAM, 3, 6, 8, 6)!, /khối/);
  assert.equal(shop.houseWalls.size, 6);
  assert.equal(build(CREAM, 3, 7, 5, 9), undefined);
  assert.equal(shop.houseWalls.size, 14, "outline of 3 x 3");
});

test("erasing and replacing refund like in the yard; guests only add", async () => {
  build(CREAM, 3, 5, 6, 5);
  const guest = await load({ version: 1, money: 1000, decorations: [] });
  let host = shop.money;
  assert.match(build(ERASE_TOOL, 3, 5, 6, 5, [], guest)!, /chủ phòng/);
  assert.match(build(WOOD, 3, 5, 3, 5, [], guest)!, /trống/);
  assert.equal(build(WOOD, 10, 5, 10, 5, [], guest), undefined);
  assert.deepEqual([guest.money, shop.money], [1000 - price(WOOD), host]);
  assert.match(build(WOOD, 12, 3, 12, 18, [], await load())!, /Không đủ tiền/);
  assert.equal(build(WOOD, 3, 5), undefined);
  assert.equal(shop.money, (host += refund(CREAM) - price(WOOD)));
  assert.equal(build(ERASE_TOOL, 0, 0, 29, 19), undefined);
  assert.equal(shop.money, host + 3 * refund(CREAM) + 2 * refund(WOOD));
  assert.equal(shop.houseWalls.size, 0);
});

test("a smaller house gives back the walls it has no room for, and those in its new way in", async () => {
  shop = await load({
    version: 1, money: START, decorations: [], house: { kind: big.id, cx: 16, cy: 12, paid: 0 },
    houseWalls: { "0:3,5": CREAM, "0:60,5": WOOD, "0:15,18": CREAM, "2:4,4": WOOD },
  });
  assert.equal(shop.houseWalls.size, 4);
  const people = [{ x: 200, y: 1400 }];
  const plan = shop.runHouseAction({ action: "swap", slot: 0, from: big.id, kind: small.id, cx: 16, cy: 12 }, true, people);
  assert.ok(plan.ok, JSON.stringify(plan));
  assert.deepEqual(plan.walls, { keys: ["0:60,5", "0:15,18"], refund: refund(WOOD) + refund(CREAM) });
  assert.equal(shop.money, START - small.price + refund(WOOD) + refund(CREAM));
  assert.deepEqual([...shop.houseWalls.keys()], ["0:3,5", "2:4,4"]);
  // Sold: they wait for the next house, like the furniture.
  shop.runHouseAction({ action: "sell", slot: 0, from: small.id }, true, people);
  assert.equal(shop.houseWalls.size, 2);
});

test("saves: written and read back, old ones without walls, unreadable and misplaced ones", async () => {
  build(CREAM, 3, 5, 6, 5);
  const saved = shop.snapshot();
  assert.deepEqual(saved.houseWalls, { "0:3,5": CREAM, "0:4,5": CREAM, "0:5,5": CREAM, "0:6,5": CREAM });
  assert.deepEqual([...(await load(saved)).houseWalls], [...shop.houseWalls]);
  const { houseWalls: _none, ...old } = saved;
  assert.equal((await load(old)).houseWalls.size, 0);
  await shop.replace(old);
  assert.equal(shop.houseWalls.size, 4, "a backup from before walls keeps them");
  const chair = mid(4, 5);
  const odd = await load({
    ...old, money: 0, decorations: [{ kind: "chair", ...chair, rotation: 0 }],
    houseWalls: { "0:4,5": CREAM, "0:9,5": WOOD, "0:29,60": WOOD, "9:1,5": CREAM, "0:03,5": CREAM, "0:7,5": "fence", "0:8,5": 3 },
  });
  assert.deepEqual([...odd.houseWalls.keys()], ["0:9,5"]);
  assert.equal(odd.money, price(CREAM) + price(WOOD), "full price for the ones on the chair and outside the room");
  assert.equal(odd.pieces.length, 1);
  assert.equal(parseHouseWallKey("0:-1,5"), undefined);
});

test("whoever ends up shut in is let out; hidden walls block nothing", () => {
  build(CREAM, 3, 4, 8, 9); // a closed room, nobody inside
  const inside = mid(5, 6);
  const out = houseWayOut(inside, houses(), PLAYER_RADIUS)!;
  const r = houseCellRect(room, 5, 6);
  assert.ok(out && (out.x < r.left - 40 || out.x > r.right + 40 || out.y < r.top - 40 || out.y > r.bottom + 40));
  assert.equal(houseWayOut(out, houses(), PLAYER_RADIUS), undefined);
  assert.equal(houseWayOut(room.entry, houses(), PLAYER_RADIUS), undefined);
  assert.equal(houseWallsOf({ ...houses(), rooms: false }), undefined);
  assert.equal(build(CREAM, 5, 6, 5, 6, [inside, room.entry]), "Có người đang đứng ở đó");
  assert.equal(build(ERASE_TOOL, 5, 4), undefined);
  assert.equal(houseWayOut(inside, houses(), PLAYER_RADIUS), undefined, "a gap in the wall is a way out");
});
