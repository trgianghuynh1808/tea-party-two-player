// Price scale rules: spending prices are x10, earnings are unchanged. Runs with the default scale (no env override).
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BUILD_TILES,
  DECORATION_CATALOG,
  DECORATION_REFUND_RATE,
  DRINKS,
  FARM_BIRD_PRICE,
  FARM_CROPS,
  FARM_LAND_PRICES,
  FARM_POT_PRICE,
  FARM_WORKER_HIRE_PRICE,
  FAST_SERVICE_TIP,
  FISH,
  MISSED_ORDER_PENALTY,
  PRICE_SCALE,
  RODS,
  refundFor,
} from "@boba/shared";

test("PRICE_SCALE defaults to 10", () => {
  assert.equal(PRICE_SCALE, 10);
});

test("garden and rod prices are scaled", () => {
  assert.deepEqual([...FARM_LAND_PRICES], [400, 600, 900, 1300]);
  assert.equal(FARM_POT_PRICE, 200);
  assert.equal(FARM_WORKER_HIRE_PRICE, 1500);
  assert.equal(FARM_BIRD_PRICE, 9000);
  assert.deepEqual(RODS.map((r) => r.price), [0, 3000, 9000, 22000, 50000]);
});

test("every furniture and build tile price is a positive multiple of 10", () => {
  for (const d of DECORATION_CATALOG) {
    assert.ok(d.price >= 10 && d.price % 10 === 0, `${d.kind} price ${d.price}`);
  }
  for (const t of BUILD_TILES) {
    assert.ok(t.price >= 10 && t.price % 10 === 0, `${t.kind} price ${t.price}`);
  }
  const tile = (kind: string) => BUILD_TILES.find((t) => t.kind === kind)?.price;
  assert.equal(tile("floor_wood"), 20);
  assert.equal(tile("door"), 150);
});

test("earnings are not scaled", () => {
  assert.equal(DRINKS.find((d) => d.id === "milk_tea_pearl")?.price, 30);
  assert.equal(FISH.find((f) => f.id === "ca_ro")?.price, 8);
  const aloe = FARM_CROPS.find((c) => c.id === "aloe");
  assert.equal(aloe?.seedPrice, 5);
  assert.equal(aloe?.sellPrice, 12);
  assert.equal(FAST_SERVICE_TIP, 5);
  assert.equal(MISSED_ORDER_PENALTY, 10);
});

test("decoration refund is half of the scaled price", () => {
  assert.equal(DECORATION_REFUND_RATE, 0.5);
  for (const d of DECORATION_CATALOG) {
    assert.equal(refundFor(d), Math.floor(d.price / 2), d.kind);
  }
});
