// Pure rule tests for the 24-plot garden (4 lands x 6 plots). No browser, no randomness.
import assert from "node:assert/strict";
import { test } from "node:test";
import { FARM_LAND_PRICES, FARM_POT_PRICE, emptyFarmSave, farmPotUpgradeCost, type FarmSave } from "@boba/shared";
import { advanceFarm, applyFarmAction } from "../server/src/shop/Farm.ts";
import { parseShopSave } from "../server/src/persistence/ShopStore.ts";

const NOW = 1_800_000_000_000;
const host = (money: number) => ({ money, isHost: true });

const farmWithLands = (lands: number): FarmSave => {
  const farm = emptyFarmSave(NOW);
  for (let i = 0; i < lands * 6; i++) farm.plots[i].owned = true;
  return farm;
};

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

test("buy_pot only takes the lowest-id owned plot without a pot", () => {
  const farm = farmWithLands(1);
  assert.equal(applyFarmAction(farm, { action: "buy_pot", plot: 3 }, NOW, host(1000)).ok, false);
  assert.equal(applyFarmAction(farm, { action: "buy_pot", plot: 6 }, NOW, host(1000)).ok, false);
  assert.ok(farm.plots.every((p) => !p.pot));

  assert.deepEqual(applyFarmAction(farm, { action: "buy_pot", plot: 0 }, NOW, host(1000)), { ok: true, money: 1000 - FARM_POT_PRICE });
  assert.equal(applyFarmAction(farm, { action: "buy_pot", plot: 0 }, NOW, host(1000)).ok, false);
  assert.equal(applyFarmAction(farm, { action: "buy_pot", plot: 2 }, NOW, host(1000)).ok, false);
  assert.equal(applyFarmAction(farm, { action: "buy_pot", plot: 1 }, NOW, host(1000)).ok, true);
});

test("upgrade_pot goes in turn: lowest level first, lowest id within a level", () => {
  const farm = farmWithLands(1);
  farm.plots[0].pot = { level: 2 };
  farm.plots[1].pot = { level: 1 };
  farm.plots[2].pot = { level: 1 };
  const cost = farmPotUpgradeCost(2) ?? [];
  assert.ok(cost.length > 0);
  for (const c of cost) farm.storage.pests[c.species] = c.count * 5;
  const stock = JSON.stringify(farm.storage.pests);

  // Higher level or a later id at the lowest level: refused, stock untouched.
  for (const plot of [0, 2]) {
    const refused = applyFarmAction(farm, { action: "upgrade_pot", plot }, NOW, host(0), () => 0);
    assert.equal(refused.ok, false);
    assert.match((refused as { reason: string }).reason, /cấp thấp hơn/);
  }
  assert.equal(JSON.stringify(farm.storage.pests), stock);
  assert.deepEqual(farm.plots.map((p) => p.pot?.level ?? 0).slice(0, 3), [2, 1, 1]);

  // The lowest id at the lowest level is accepted (rng 0 always succeeds), then plot 2 is next.
  assert.equal(applyFarmAction(farm, { action: "upgrade_pot", plot: 1 }, NOW, host(0), () => 0).ok, true);
  assert.equal(farm.plots[1].pot?.level, 2);
  assert.equal(applyFarmAction(farm, { action: "upgrade_pot", plot: 0 }, NOW, host(0), () => 0).ok, false);
  assert.equal(applyFarmAction(farm, { action: "upgrade_pot", plot: 2 }, NOW, host(0), () => 0).ok, true);
});

test("an old 4-plot save opens with plots at ids 0, 6, 12, 18 and trips renumbered", () => {
  const trip = (plotId: number) => ({ plotId, departAt: NOW - 3000, workAt: NOW + 1000, returnAt: NOW + 6800 });
  const old = {
    version: 1,
    money: 10,
    farm: {
      plots: Array.from({ length: 4 }, (_, id) => ({
        id,
        owned: id < 3,
        tilled: id === 1,
        pest: false,
        pestCooldownUntil: 0,
        pot: id === 2 ? { level: 2 } : null,
        crop: null,
      })),
      workers: [{ appearance: "sunflower", nextActAt: NOW + 1000, task: "till", trip: trip(2) }],
      birds: [{ level: 1, nextActAt: NOW + 1000, trip: trip(3) }],
      storage: { seeds: {}, vegetables: {}, pests: {} },
      processedAt: NOW,
    },
  };
  const { farm, money } = parseShopSave(old);
  assert.equal(money, 10);
  assert.equal(farm.plots.length, 24);
  assert.equal(farm.plots[12].pot?.level, 2);
  assert.equal(farm.plots[6].tilled, true);
  assert.deepEqual(farm.plots.filter((p) => p.owned).map((p) => p.id), Array.from({ length: 18 }, (_, i) => i));
  assert.deepEqual(farm.plots.filter((p) => p.pot).map((p) => p.id), [12]);
  assert.equal(farm.workers[0].trip?.plotId, 12);
  assert.equal(farm.birds[0].trip?.plotId, 18);

  // Re-reading the migrated save keeps it as it is (24 plots are never renumbered again).
  const again = parseShopSave(JSON.parse(JSON.stringify({ ...old, farm }))).farm;
  assert.equal(again.plots[12].pot?.level, 2);
  assert.equal(again.workers[0].trip?.plotId, 12);
});

test("two workers and two birds take different plots of the same land", () => {
  const farm = farmWithLands(1);
  for (const id of [0, 1]) Object.assign(farm.plots[id], { tilled: true });
  farm.plots[0].crop = { species: "aloe", phase: "ripe", phaseEndsAt: NOW - 1000 };
  farm.plots[1].crop = { species: "aloe", phase: "ripe", phaseEndsAt: NOW - 1000 };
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
    birdFarm.plots[id].pot = { level: 1 };
    birdFarm.plots[id].crop = { species: "aloe", phase: "mature", phaseEndsAt: NOW + 600_000 };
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
