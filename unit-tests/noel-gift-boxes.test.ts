// Noel gift boxes (T29): where they fall, who gets them, the daily limit and what is saved. The storage is a fake Upstash server.
import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import {
  GIFT_BOX_DAILY_LIMIT,
  GIFT_BOX_LIFETIME_SECONDS,
  GIFT_BOX_MAX,
  GIFT_BOX_MAX_MONEY,
  GIFT_BOX_MAX_SECONDS,
  GIFT_BOX_MIN_MONEY,
  NOEL_ACTIVE,
  NOEL_ALL_PARTS,
  TET_ALL_PARTS,
  TET_GIFT_BOXES,
  giftBoxEvent,
  HOUSES,
  PLAYER_RADIUS,
  cellRect,
  houseBox,
  houseDoor,
  houseRect,
  yardReach,
  resolveCollisions,
  sanitizeGiftBoxDay,
  tileKey,
  vietnamDay,
  type GiftBoxTakenEvent,
  type PlacedHouse,
} from "@boba/shared";
import type { GiftBox } from "@boba/shared/schema";
import { GiftBoxField, giftBoxSpots } from "../server/src/noelExtras/giftBoxes.ts";
import type { SharedShop as Shop } from "../server/src/shop/SharedShop.ts";

process.env.UPSTASH_REDIS_REST_URL = "http://fake-storage.invalid";
process.env.UPSTASH_REDIS_REST_TOKEN = "test";
let SharedShop: typeof Shop;
let mergeShopSave: typeof import("../server/src/persistence/ShopStore.ts").mergeShopSave;
before(async () => {
  ({ SharedShop } = await import("../server/src/shop/SharedShop.ts"));
  ({ mergeShopSave } = await import("../server/src/persistence/ShopStore.ts"));
});
const stored = new Map<string, string>();
globalThis.fetch = (async (_url: unknown, init: { body: string }) => {
  const [command, key, value] = JSON.parse(init.body) as string[];
  if (command === "SET") stored.set(key, value);
  return new Response(JSON.stringify({ result: command === "GET" ? (stored.get(key) ?? null) : "OK" }));
}) as unknown as typeof fetch;

const inCell = (p: { x: number; y: number }, cx: number, cy: number) => {
  const r = cellRect(cx, cy);
  return p.x >= r.left && p.x < r.right && p.y >= r.top && p.y < r.bottom;
};

test("boxes fall on open ground a player can walk to", () => {
  const spots = giftBoxSpots(new Map());
  assert.ok(spots.length > 500);
  for (const p of spots) assert.deepEqual(resolveCollisions(p), p);
  assert.ok(spots.some((p) => p.x < 0) && spots.some((p) => p.x > 1500), "the street and the building ground");
});

test("no box inside a player's house (even with a door), behind fences, on or beside anything built", () => {
  const tiles = new Map<string, string>();
  /** Walls round cells 20..28 x 20..28; `door` = with a way in. */
  const ring = (kind: string, from: number, to: number, cy0: number) => {
    for (let i = from; i <= to; i++) {
      for (const [cx, cy] of [[i, cy0], [i, cy0 + 8], [from, cy0 + i - from], [to, cy0 + i - from]]) tiles.set(tileKey(cx, cy, "structure"), kind);
    }
  };
  const inside = (cx0: number, cy0: number) => giftBoxSpots(tiles).filter((p) => inCell(p, cx0 + 4, cy0 + 4) || inCell(p, cx0 + 3, cy0 + 4));
  assert.ok(inside(20, 20).length > 0, "open ground before");
  ring("wall_brick", 20, 28, 20);
  tiles.set(tileKey(24, 28, "structure"), "door");
  assert.deepEqual(inside(20, 20), [], "house with a door");
  ring("fence", 36, 44, 20);
  assert.deepEqual(inside(36, 20), [], "fenced in");
  tiles.set(tileKey(50, 20, "structure"), "tree_round_m");
  tiles.set(tileKey(50, 26, "floor"), "floor_wood");
  const spots = giftBoxSpots(tiles);
  assert.ok(!spots.some((p) => inCell(p, 50, 20) || inCell(p, 50, 19) || inCell(p, 51, 21) || inCell(p, 50, 26)));
  assert.ok(spots.some((p) => inCell(p, 53, 20)));
});

test("with every kind of house in the yard: no box in it, behind it or before its door, and all can be walked to", () => {
  const tiles = new Map<string, string>();
  for (const { id, w } of HOUSES) {
    const house: PlacedHouse = { kind: id, cx: 30, cy: 12 };
    // Fences from its sides to the yard's top edge: the house itself closes the place behind it.
    tiles.clear();
    for (let cy = 0; cy <= 12; cy++) for (const cx of [29, 30 + w]) tiles.set(tileKey(cx, cy, "structure"), "fence");
    const [rect, picture, door] = [houseRect(house)!, houseBox(house)!, houseDoor(house)!];
    const reach = yardReach(tiles, house, PLAYER_RADIUS);
    const spots = giftBoxSpots(tiles, house);
    assert.ok(spots.length > 500, id);
    for (const p of spots) {
      const inside = (r: typeof rect) => p.x + 32 > r.left && p.x - 32 < r.right && p.y > r.top && p.y - 64 < r.bottom;
      assert.ok(!inside(rect) && !inside(picture) && !inside(door.enter), `${id} ${p.x},${p.y}`);
      assert.deepEqual(resolveCollisions(p, tiles, house), p);
      if (p.x >= 0) assert.ok(reach(p), `${id} ${p.x},${p.y} can't be reached`);
    }
    assert.ok(!spots.some((p) => p.x > rect.left && p.x < rect.right && p.y < rect.top), `${id}: the closed yard behind it`);
  }
});

type TestPlayer = { name: string; x: number; y: number; online: boolean; carriedBy: string; bedId: string; seatId: string };
let state: { house?: PlacedHouse; noelParts: number; tetParts: number; tiles: Map<string, string>; players: Map<string, TestPlayer>; giftBoxes: Map<string, GiftBox> };
let events: GiftBoxTakenEvent[];
let refused: string[];
let opened: Record<string, number>;
let field: GiftBoxField;
const AT = { x: 700, y: 1700 };
const join = (id: string, x: number, y: number) => {
  const p: TestPlayer = { name: id.toUpperCase(), x, y, online: true, carriedBy: "", bedId: "", seatId: "" };
  state.players.set(id, p);
  return p;
};
beforeEach(() => {
  state = { noelParts: NOEL_ALL_PARTS, tetParts: 0, tiles: new Map(), players: new Map(), giftBoxes: new Map() };
  events = [];
  refused = [];
  opened = {};
  field = new GiftBoxField(state, {
    makeBox: (at) => at as GiftBox,
    pay: (id) => ((opened[id] ?? 0) >= GIFT_BOX_DAILY_LIMIT ? undefined : (opened[id] = (opened[id] ?? 0) + 1)),
    taken: (e) => events.push(e),
    refused: (id) => refused.push(id),
  });
});

test("two players on the same box: one gets it, the nearer one", () => {
  join("a", AT.x + 20, AT.y);
  join("b", AT.x + 10, AT.y);
  field.drop(AT);
  field.tick(0.02);
  field.tick(0.02);
  assert.equal(events.length, 1);
  assert.equal(events[0].by, "b");
  assert.deepEqual(opened, { b: 1 });
  assert.ok(events[0].amount >= GIFT_BOX_MIN_MONEY && events[0].amount <= GIFT_BOX_MAX_MONEY && events[0].amount % 5 === 0);
  assert.equal(state.giftBoxes.size, 0);
});

test("someone who had all of today's boxes is told once and leaves it to the other player", () => {
  join("a", AT.x, AT.y);
  opened.a = GIFT_BOX_DAILY_LIMIT;
  field.drop(AT);
  for (let i = 0; i < 5; i++) field.tick(0.02);
  assert.deepEqual([refused, events, state.giftBoxes.size], [["a"], [], 1]);
  join("b", AT.x + 30, AT.y);
  field.tick(0.02);
  assert.equal(events[0].by, "b");
});

test("carried, lying, sitting and disconnected players pick up nothing", () => {
  for (const change of [{ carriedBy: "x" }, { bedId: "x" }, { seatId: "x" }, { online: false }]) {
    Object.assign(join("a", AT.x, AT.y), change);
    field.drop(AT);
    field.tick(0.02);
    assert.equal(events.length, 0, JSON.stringify(change));
  }
});

test("at most three boxes, spread out near the player, gone after a while and at once when switched off", () => {
  const me = join("a", 700, 1700);
  for (let t = 0; t < 4 * GIFT_BOX_MAX_SECONDS && state.giftBoxes.size < GIFT_BOX_MAX; t++) field.tick(1);
  assert.equal(state.giftBoxes.size, GIFT_BOX_MAX);
  assert.equal(field.drop(), false);
  const boxes = [...state.giftBoxes.values()];
  for (const b of boxes) {
    const d = Math.hypot(b.x - me.x, b.y - me.y);
    assert.ok(d >= 160 && d <= 800, `${d}`);
    for (const c of boxes) assert.ok(b === c || Math.hypot(b.x - c.x, b.y - c.y) >= 200);
  }
  state.noelParts = NOEL_ACTIVE;
  field.tick(0.02);
  assert.equal(state.giftBoxes.size, 0);
  assert.equal(field.drop(AT), false);

  state.noelParts = NOEL_ALL_PARTS;
  field.drop({ x: 1500, y: 2000 });
  const id = [...state.giftBoxes.keys()][0];
  for (let t = 0; t <= GIFT_BOX_LIFETIME_SECONDS; t++) field.tick(1);
  assert.ok(!state.giftBoxes.has(id));
});

test("Tet envelopes fall by the Tet switch alone, and switching one event off leaves the other's presents", () => {
  state.noelParts = 0;
  assert.equal(field.drop(AT), false);
  state.tetParts = TET_ALL_PARTS & ~TET_GIFT_BOXES;
  assert.equal(field.drop(AT), false);
  state.tetParts = TET_ALL_PARTS;
  field.drop({ x: 1500, y: 2020 });
  assert.deepEqual([...state.giftBoxes.keys()].map(giftBoxEvent), ["tet"]);
  state.noelParts = NOEL_ALL_PARTS;
  state.tetParts = 0;
  field.tick(0.02);
  assert.equal(state.giftBoxes.size, 0);
  field.drop({ x: 1500, y: 2020 });
  state.tetParts = TET_ALL_PARTS;
  field.tick(0.02);
  assert.deepEqual([...state.giftBoxes.keys()].map(giftBoxEvent), ["noel"]);
  state.noelParts = 0;
  field.tick(0.02);
  assert.equal(state.giftBoxes.size, 0);
  join("a", AT.x, AT.y);
  field.drop(AT);
  field.tick(0.02);
  assert.deepEqual(events.map((e) => e.event), ["tet"]);
});

test("building on a box's place takes it away", () => {
  field.drop({ x: 1500, y: 2020 });
  state.tiles.set(tileKey(37, 25, "structure"), "fence");
  field.tick(0.02);
  assert.equal(state.giftBoxes.size, 0);
});

test("a house put on a box, or its door before it, takes the box away", () => {
  const house: PlacedHouse = { kind: HOUSES[0].id, cx: 30, cy: 20 };
  const { left, right, bottom } = houseRect(house)!;
  for (const at of [{ x: left + 20, y: bottom - 20 }, { x: (left + right) / 2, y: bottom + 20 }]) {
    state.house = undefined;
    field.drop(at);
    field.tick(0.02);
    assert.equal(state.giftBoxes.size, 1);
    state.house = house;
    field.tick(0.02);
    assert.equal(state.giftBoxes.size, 0);
  }
});

test("finding a spot is quick", () => {
  const t = performance.now();
  giftBoxSpots(new Map());
  const ms = performance.now() - t;
  console.log(`giftBoxSpots: ${ms.toFixed(1)} ms`);
  assert.ok(ms < 500, `${ms}`);
});

test("the day is Vietnam's and unreadable counts are dropped", () => {
  assert.equal(vietnamDay(Date.UTC(2026, 11, 24, 16, 59)), "2026-12-24");
  assert.equal(vietnamDay(Date.UTC(2026, 11, 24, 17, 0)), "2026-12-25");
  for (const bad of [undefined, null, 3, {}, { day: "x", count: 1 }, { day: "2026-12-24", count: -1 }, { day: "2026-12-24", count: "8" }]) {
    assert.equal(sanitizeGiftBoxDay(bad), undefined);
  }
});

test("the daily limit is saved with the money, survives a restart and an older backup, and ends with the day", async () => {
  const now = Date.UTC(2026, 11, 24, 5);
  const shop = new SharedShop("unit-gift-box");
  await shop.load();
  for (let i = 1; i <= GIFT_BOX_DAILY_LIMIT; i++) assert.equal(shop.openGiftBox(20, now), i);
  assert.equal(shop.openGiftBox(20, now), undefined);
  assert.equal(shop.money, 20 * GIFT_BOX_DAILY_LIMIT);
  await shop.flush();

  const restarted = new SharedShop("unit-gift-box");
  await restarted.load();
  assert.equal(restarted.money, 20 * GIFT_BOX_DAILY_LIMIT);
  assert.equal(restarted.openGiftBox(20, now), undefined);
  const restored = mergeShopSave({ money: 5, giftBoxDay: { day: "2026-12-24", count: 1 } }, restarted.snapshot());
  assert.equal(restored.giftBoxDay?.count, GIFT_BOX_DAILY_LIMIT);
  assert.equal(restarted.openGiftBox(20, now + 24 * 3_600_000), 1);
  await shop.discard();
  await restarted.discard();
});
