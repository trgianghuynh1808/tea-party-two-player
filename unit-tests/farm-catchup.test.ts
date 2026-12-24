// The garden catches up with the time it was closed before anything new is planted (server/src/shop/Farm.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  emptyFarmSave,
  FARM_BIRD_CATCH_SECONDS,
  FARM_CROPS,
  FARM_WORKER_ACT_SECONDS,
  farmCropExp,
  farmGrowthSeconds,
  type FarmSave,
} from "../shared/src/index.ts";
import { advanceFarm, applyFarmAction } from "../server/src/shop/Farm.ts";
import { SharedShop } from "../server/src/shop/SharedShop.ts";

const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;
const GROW_SECONDS = (["seed", "sprout", "mature"] as const).reduce((sum, p) => sum + farmGrowthSeconds("carrot", p), 0);
const HOST = { money: 1000, isHost: true };

/** A garden left at `start` with one tilled land, idle workers and idle birds. */
function garden(start: number, workers: number, birds: number): FarmSave {
  const farm = emptyFarmSave(start);
  for (const plot of farm.plots.slice(0, 6)) {
    plot.owned = true;
    plot.tilled = true;
  }
  for (let i = 0; i < workers; i++) farm.workers.push({ nextActAt: start + i * 700, appearance: "sunflower" });
  for (let i = 0; i < birds; i++) farm.birds.push({ level: 1, nextActAt: start + i * 900 });
  return farm;
}

/** Plants in every phase plus seeds in the store: work for everyone. */
function plant(farm: FarmSave, start: number): void {
  const phases = ["sown", "seed", "sprout", "mature", "ripe"] as const;
  phases.forEach((phase, i) => {
    farm.plots[i].crop = { species: FARM_CROPS[i].id, phase, phaseEndsAt: phase === "sown" ? 0 : start + 3000 * i };
  });
  farm.storage.seeds = { carrot: 7, coffee: 3 };
}

for (const [workers, birds] of [[1, 0], [2, 0], [8, 3], [3, 1]]) {
  for (const hours of [8, 24, 7 * 24]) {
    test(`${workers} workers / ${birds} birds away ${hours} h: seeds bought on return need their full growth time`, () => {
      const farm = garden(NOW - hours * HOUR, workers, birds);
      const started = performance.now();
      assert.deepEqual(advanceFarm(farm, NOW), []);
      const elapsed = performance.now() - started;
      assert.ok(elapsed < 200, `catch-up took ${elapsed} ms`);
      assert.equal(farm.processedAt, NOW);
      for (const w of farm.workers) assert.ok(w.nextActAt > NOW && w.nextActAt <= NOW + FARM_WORKER_ACT_SECONDS * 1000);
      for (const b of farm.birds) assert.ok(b.nextActAt > NOW && b.nextActAt <= NOW + FARM_BIRD_CATCH_SECONDS * 1000);

      assert.ok(applyFarmAction(farm, { action: "buy_seed", species: "carrot", count: 6 }, NOW, HOST).ok);
      let harvests = 0;
      let first = 0;
      for (let s = 1; s <= 600 && harvests < 6; s++) {
        harvests += advanceFarm(farm, NOW + s * 1000).length;
        if (harvests && !first) first = s;
      }
      assert.equal(harvests, 6);
      assert.ok(first >= GROW_SECONDS, `first harvest after ${first} s, growth takes ${GROW_SECONDS} s`);
    });
  }
}

test("one long catch-up ends exactly like ticking in small steps", () => {
  for (const [workers, birds] of [[0, 0], [0, 2], [1, 0], [2, 0], [3, 1], [8, 3]]) {
    for (const step of [100, 1000]) {
      const start = NOW - HOUR / 4;
      const jump = garden(start, workers, birds);
      plant(jump, start);
      const steps = structuredClone(jump);
      const jumpHarvests = advanceFarm(jump, NOW);
      const stepHarvests: string[] = [];
      for (let t = start + step; t <= NOW; t += step) stepHarvests.push(...advanceFarm(steps, t));
      assert.deepEqual(jump, steps);
      assert.deepEqual(jumpHarvests, stepHarvests);
      if (workers) assert.equal(jumpHarvests.length, 15);
    }
  }
});

test("a plant watered by hand on return grows at normal speed", () => {
  const farm = garden(NOW - 24 * HOUR, 8, 3);
  advanceFarm(farm, NOW);
  farm.plots[0].crop = { species: "carrot", phase: "sown", phaseEndsAt: 0 };
  assert.ok(applyFarmAction(farm, { action: "water", plot: 0 }, NOW, HOST).ok);
  advanceFarm(farm, NOW + farmGrowthSeconds("carrot", "seed") * 1000);
  assert.equal(farm.plots[0].crop?.phase, "sprout");
});

test("the owner gets each offline harvest's EXP once, and an action catches the garden up first", () => {
  const now = Date.now();
  const shop = new SharedShop("unit-farm-catchup");
  shop.farm = garden(now - 24 * HOUR, 3, 1);
  plant(shop.farm, now - 24 * HOUR);
  shop.money = 100;
  const exp = [0, 1, 2, 3, 4].reduce((sum, i) => sum + farmCropExp(FARM_CROPS[i].id), 0) + 7 * farmCropExp("carrot") + 3 * farmCropExp("coffee");
  try {
    assert.ok(shop.runFarmAction({ action: "buy_seed", species: "carrot", count: 1 }, true).ok);
    assert.equal(shop.progress.harvests, 15);
    assert.equal(shop.progress.xp, exp);
    assert.ok(shop.farm.processedAt >= now);
    shop.tickFarm(now);
    shop.tickFarm();
    assert.equal(shop.progress.xp, exp);
    assert.equal(shop.farm.storage.seeds.carrot, 1);
  } finally {
    shop.discard(); // never written to storage
  }
});

test("while a huge backlog is still being caught up, actions are refused and nothing is charged", () => {
  const now = Date.now();
  const shop = new SharedShop("unit-farm-backlog");
  shop.farm = garden(now - 7 * 24 * HOUR, 8, 3);
  shop.farm.storage.seeds = { coffee: 5000 };
  shop.money = 100;
  try {
    const refused = shop.runFarmAction({ action: "buy_seed", species: "carrot", count: 1 }, true);
    assert.equal(refused.ok, false);
    assert.equal(shop.money, 100);
    assert.equal(shop.farm.storage.seeds.carrot, undefined);
    for (let i = 0; i < 100 && shop.farm.processedAt < now; i++) shop.tickFarm();
    assert.equal(shop.progress.harvests, 5000);
    assert.ok(shop.runFarmAction({ action: "buy_seed", species: "carrot", count: 1 }, true).ok);
  } finally {
    shop.discard();
  }
});
