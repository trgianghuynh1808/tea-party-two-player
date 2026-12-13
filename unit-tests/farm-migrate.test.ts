// Old garden saves (pots, old crop catalog) load without pots / plants / warehouse and without a refund.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseShopSave } from "../server/src/persistence/ShopStore.ts";

const NOW = 1_800_000_000_000;

const oldFarm = () => ({
  plots: Array.from({ length: 24 }, (_, id) => ({
    id,
    owned: id < 6,
    tilled: id < 3,
    pest: id === 0,
    pestCooldownUntil: 0,
    pot: id === 0 ? { level: 1 } : id === 1 ? { level: 3, legacySeedSpecies: "lettuce" } : null,
    crop: id === 0 ? { species: "aloe", phase: "mature", phaseEndsAt: NOW + 5000 } : null,
  })),
  workers: [{ appearance: "sunflower", nextActAt: NOW + 1000 }],
  birds: [{ level: 1, nextActAt: NOW + 1000 }],
  storage: {
    seeds: { echeveria: 3, carrot: 2 },
    vegetables: { lettuce: 4 },
    pests: { aloe: 2 },
  },
  processedAt: NOW,
});

test("old save: pots, old plants and the whole warehouse are dropped, money and land kept", () => {
  const { farm, money } = parseShopSave({ version: 1, money: 77, farm: oldFarm() });
  assert.equal(money, 77);
  assert.ok(farm.plots.every((p) => !("pot" in p)));
  assert.ok(farm.plots.every((p) => p.crop === null && !p.pest));
  assert.deepEqual(farm.storage, { vegetables: {}, seeds: {}, pests: {} });
  assert.deepEqual(farm.plots.filter((p) => p.owned).map((p) => p.id), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(farm.plots.filter((p) => p.tilled).map((p) => p.id), [0, 1, 2]);
  assert.equal(farm.workers.length, 1);
  assert.equal(farm.birds.length, 1);
  assert.equal(farm.cropsV2, true);
});

test("re-reading a migrated save changes nothing", () => {
  const first = parseShopSave({ version: 1, money: 77, farm: oldFarm() });
  const again = parseShopSave(JSON.parse(JSON.stringify(first)));
  assert.deepEqual(again.farm, first.farm);
  assert.equal(again.money, 77);
});

test("a new-format save keeps its new crops and storage", () => {
  const farm = {
    ...oldFarm(),
    cropsV2: true,
    plots: oldFarm().plots.map((p) => ({ ...p, pot: null, crop: p.id === 0 ? { species: "tomato", phase: "mature", phaseEndsAt: NOW + 5000 } : null })),
    storage: { seeds: { tomato: 3 }, vegetables: { carrot: 1 }, pests: { tomato: 2 } },
  };
  const out = parseShopSave({ version: 1, money: 5, farm }).farm;
  assert.equal(out.plots[0].crop?.species, "tomato");
  assert.equal(out.plots[0].pest, true);
  assert.deepEqual(out.storage, { vegetables: { carrot: 1 }, seeds: { tomato: 3 }, pests: { tomato: 2 } });
});
