// Pure rule tests for the 24-plot garden (no pots) (4 lands x 6 plots). No browser, no randomness.
import assert from "node:assert/strict";
import { test } from "node:test";
import { FARM_CROPS, FARM_LAND_PRICES, emptyFarmSave, farmPestSellPrice, getFarmCrop, parseFarmAction, type FarmSave } from "@boba/shared";
import { advanceFarm, applyFarmAction } from "../server/src/shop/Farm.ts";

const NOW = 1_800_000_000_000;
const host = (money: number) => ({ money, isHost: true });

const farmWithLands = (lands: number): FarmSave => {
  const farm = emptyFarmSave(NOW);
  for (let i = 0; i < lands * 6; i++) farm.plots[i].owned = true;
  return farm;
};

test("buy_seed takes 1 to 100 whole seeds at once and charges for each", () => {
  const buy = (count: unknown) => parseFarmAction({ action: "buy_seed", species: "carrot", count });
  for (const count of [1, 10, 50, 100]) assert.deepEqual(buy(count), { action: "buy_seed", species: "carrot", count });
  for (const count of [101, 0, -1, -50, 1.5, 99.5, NaN, Infinity, "10", null, undefined]) assert.equal(buy(count), undefined, String(count));

  const farm = emptyFarmSave(NOW);
  const total = getFarmCrop("carrot")!.seedPrice * 100;
  const lot = { action: "buy_seed", species: "carrot", count: 100 } as const;
  assert.equal(applyFarmAction(farm, lot, NOW, host(total - 1)).ok, false);
  assert.deepEqual(farm.storage.seeds, {});
  assert.deepEqual(applyFarmAction(farm, lot, NOW, host(total + 3)), { ok: true, money: 3 });
  assert.deepEqual(farm.storage.seeds, { carrot: 100 });
});

test("buy_land opens the 6 plots of the land and refuses a wrong order", () => {
  const farm = emptyFarmSave(NOW);
  const skip = applyFarmAction(farm, { action: "buy_land", land: 1 }, NOW, host(1000));
  assert.equal(skip.ok, false);
  assert.ok(farm.plots.every((p) => !p.owned));

  const first = applyFarmAction(farm, { action: "buy_land", land: 0 }, NOW, host(1000));
  assert.deepEqual(first, { ok: true, money: 1000 - FARM_LAND_PRICES[0] });
  assert.deepEqual(farm.plots.filter((p) => p.owned).map((p) => p.id), [0, 1, 2, 3, 4, 5]);

  assert.equal(applyFarmAction(farm, { action: "buy_land", land: 0 }, NOW, host(1000)).ok, false);
  assert.equal(applyFarmAction(farm, { action: "buy_land", land: 1 }, NOW, { money: 1, isHost: true }).ok, false);
  assert.equal(applyFarmAction(farm, { action: "buy_land", land: 1 }, NOW, { money: 1000, isHost: false }).ok, false);
});

test("a tilled owned plot can be sown without any pot", () => {
  const farm = farmWithLands(1);
  farm.storage.seeds.carrot = 1;
  const untilled = applyFarmAction(farm, { action: "sow", plot: 0, species: "carrot" }, NOW, host(0));
  assert.equal(untilled.ok, false);
  assert.equal(applyFarmAction(farm, { action: "till", plot: 0 }, NOW, host(0)).ok, true);
  assert.equal(applyFarmAction(farm, { action: "sow", plot: 0, species: "carrot" }, NOW, host(0)).ok, true);
  assert.equal(farm.plots[0].crop?.species, "carrot");
  assert.equal(farm.storage.seeds.carrot, 0);
  // A plot of a land that is not owned cannot be sown.
  farm.plots[6].tilled = true;
  farm.storage.seeds.carrot = 1;
  assert.equal(applyFarmAction(farm, { action: "sow", plot: 6, species: "carrot" }, NOW, host(0)).ok, false);
  // Watering starts growth with the plain growth factor.
  assert.equal(applyFarmAction(farm, { action: "water", plot: 0 }, NOW, host(0)).ok, true);
  assert.equal(farm.plots[0].crop?.phase, "seed");
});

test("the catalog has 28 crops, cheapest first, each with its own pest", () => {
  assert.equal(FARM_CROPS.length, 28);
  const prices = FARM_CROPS.map((c) => c.seedPrice);
  assert.deepEqual(prices, [...prices].sort((a, b) => a - b));
  assert.equal(new Set(FARM_CROPS.map((c) => c.pestId)).size, 28);
  assert.equal(new Set(FARM_CROPS.map((c) => c.id)).size, 28);
});

test("farmPestSellPrice is 40% of the sell price, at least 1", () => {
  const carrot = getFarmCrop("carrot")!;
  assert.equal(farmPestSellPrice("carrot"), Math.max(1, Math.round(carrot.sellPrice * 0.4)));
  assert.equal(farmPestSellPrice("coffee"), Math.round(getFarmCrop("coffee")!.sellPrice * 0.4));
  assert.ok(FARM_CROPS.every((c) => farmPestSellPrice(c.id) >= 1));
  assert.equal(farmPestSellPrice("nope"), 0);
});

test("sell_all pays vegetables and pests, clears the warehouse, host only", () => {
  const farm = farmWithLands(1);
  farm.storage.vegetables = { carrot: 3, coffee: 1 };
  farm.storage.pests = { carrot: 2, corn: 5 };
  farm.storage.seeds = { carrot: 4 };
  const expected =
    3 * getFarmCrop("carrot")!.sellPrice + getFarmCrop("coffee")!.sellPrice + 2 * farmPestSellPrice("carrot") + 5 * farmPestSellPrice("corn");
  assert.equal(applyFarmAction(farm, { action: "sell_all" }, NOW, { money: 5, isHost: false }).ok, false);
  assert.equal(farm.storage.vegetables.carrot, 3);
  const res = applyFarmAction(farm, { action: "sell_all" }, NOW, host(100));
  assert.equal(res.ok && res.money, 100 + expected);
  assert.deepEqual(farm.storage.vegetables, {});
  assert.deepEqual(farm.storage.pests, {});
  assert.deepEqual(farm.storage.seeds, { carrot: 4 });
  assert.equal(applyFarmAction(farm, { action: "sell_all" }, NOW, host(100)).ok, false);
  // The message shows every digit, also above $10,000.
  farm.storage.vegetables = { carrot: 12_347 };
  const big = applyFarmAction(farm, { action: "sell_all" }, NOW, host(0));
  const earned = 12_347 * getFarmCrop("carrot")!.sellPrice;
  assert.ok(earned > 10_000);
  assert.equal(big.ok && big.message, `Đã bán hết kho: +$${earned.toLocaleString("en-US")}`);
});

test("catching a pest adds it to storage.pests[species]", () => {
  const farm = farmWithLands(1);
  farm.plots[0].tilled = true;
  farm.plots[0].crop = { species: "corn", phase: "mature", phaseEndsAt: NOW + 600_000 };
  farm.plots[0].pest = true;
  assert.equal(applyFarmAction(farm, { action: "catch_pest", plot: 0 }, NOW, host(0)).ok, true);
  assert.equal(farm.storage.pests.corn, 1);
  assert.equal(farm.plots[0].pest, false);
});

test("two workers and two birds take different plots of the same land", () => {
  const farm = farmWithLands(1);
  for (const id of [0, 1]) Object.assign(farm.plots[id], { tilled: true });
  farm.plots[0].crop = { species: "carrot", phase: "ripe", phaseEndsAt: NOW - 1000 };
  farm.plots[1].crop = { species: "carrot", phase: "ripe", phaseEndsAt: NOW - 1000 };
  farm.workers = [
    { nextActAt: NOW + 1000, appearance: "sunflower" },
    { nextActAt: NOW + 1000, appearance: "sunflower" },
  ];
  advanceFarm(farm, NOW + 1500);
  const targets = farm.workers.map((w) => w.trip?.plotId);
  assert.deepEqual([...targets].sort(), [0, 1]);

  const birdFarm = farmWithLands(1);
  for (const id of [2, 3]) {
    birdFarm.plots[id].tilled = true;
    birdFarm.plots[id].crop = { species: "carrot", phase: "mature", phaseEndsAt: NOW + 600_000 };
    birdFarm.plots[id].pest = true;
  }
  birdFarm.birds = [
    { level: 1, nextActAt: NOW + 1000 },
    { level: 1, nextActAt: NOW + 1000 },
  ];
  advanceFarm(birdFarm, NOW + 1500);
  const birdTargets = birdFarm.birds.map((b) => b.trip?.plotId);
  assert.deepEqual([...birdTargets].sort(), [2, 3]);
});
