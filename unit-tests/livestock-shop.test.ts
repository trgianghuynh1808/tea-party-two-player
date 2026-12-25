// The livestock farm in the player's shop: saving, old and broken saves, admin restore, trading,
// failed writes, message limits. The storage is a fake Upstash server.
import assert from "node:assert/strict";
import { afterEach, before, test } from "node:test";
import {
  createCharacter,
  defaultLook,
  emptyFarmSave,
  emptyLivestockSave,
  encodeLivestockSave,
  getLivestockAnimal,
  GIFT_OUTFITS,
  LIVESTOCK_BARNS,
  LIVESTOCK_MILL_PRICE,
  LIVESTOCK_PET_SECONDS,
  LIVESTOCK_WORKER_PRICE,
  livestockRequestId,
  livestockSalePrice,
  type LivestockAction,
  type ShopSave,
} from "../shared/src/index.ts";
import { LivestockLimits } from "../server/src/livestock/limits.ts";
import type { SharedShop as Shop } from "../server/src/shop/SharedShop.ts";

process.env.UPSTASH_REDIS_REST_URL = "http://fake-storage.invalid";
process.env.UPSTASH_REDIS_REST_TOKEN = "test";
let SharedShop: typeof Shop;
let store: typeof import("../server/src/persistence/ShopStore.ts");
before(async () => {
  ({ SharedShop } = await import("../server/src/shop/SharedShop.ts"));
  store = await import("../server/src/persistence/ShopStore.ts");
});

const stored = new Map<string, string>();
let failing = false;
globalThis.fetch = (async (_url: unknown, init: { body: string }) => {
  const [command, key, value] = JSON.parse(init.body) as string[];
  if (command === "SET" && failing) return new Response("{}", { status: 500 });
  if (command === "SET") stored.set(key, value);
  return new Response(JSON.stringify({ result: command === "GET" ? (stored.get(key) ?? null) : "OK" }));
}) as unknown as typeof fetch;

const HOUR = 3_600_000;
const shops: Shop[] = [];
let seq = 0;
const originalError = console.error;
afterEach(async () => {
  failing = false;
  console.error = originalError;
  for (const shop of shops.splice(0)) await shop.discard();
});
const keyOf = (id: string) => `boba:shop:${id}`;
async function open(save?: Partial<ShopSave> | Record<string, unknown>, id = `unit-livestock-${seq++}`): Promise<Shop> {
  if (save) stored.set(keyOf(id), JSON.stringify({ version: 1, money: 0, decorations: [], ...save }));
  const shop = new SharedShop(id);
  shops.push(shop);
  await shop.load();
  return shop;
}
const saved = (shop: Shop) => JSON.parse(stored.get(keyOf(shop.shopId)) ?? "{}");
const must = (shop: Shop, action: LivestockAction, isHost = true) => {
  const result = shop.runLivestockAction(action, isHost);
  assert.ok(result.ok, JSON.stringify(result));
  return result;
};
const coop = LIVESTOCK_BARNS.find((b) => b.id === "coop")!;
const hen = getLivestockAnimal("chicken")!;
/** A small working farm: coop, one worker, mill, `hens` hens. */
function settle(shop: Shop, hens = 2) {
  must(shop, { action: "buy_barn", barn: "coop" });
  must(shop, { action: "hire_worker", look: "braids" });
  must(shop, { action: "buy_mill" });
  must(shop, { action: "buy_animal", species: "chicken", count: hens });
}
const FARM_COST = (hens: number) => coop.price + LIVESTOCK_WORKER_PRICE + LIVESTOCK_MILL_PRICE + hens * hen.price;

test("a save from before the farm opens with an empty one and keeps everything else", async () => {
  const farm = emptyFarmSave(Date.now());
  farm.storage.vegetables = { corn: 12 };
  const shop = await open({ money: 77, rodLevel: 3, farm });
  assert.deepEqual({ ...shop.livestock, processedAt: 0 }, emptyLivestockSave());
  assert.equal(shop.money, 77);
  assert.equal(shop.farm.storage.vegetables.corn, 12);
  shop.earn(1);
  await shop.flush();
  assert.equal(saved(shop).money, 78);
  assert.deepEqual(saved(shop).livestock.animals, []);
});

test("a save with only a wardrobe or only a livestock farm loads, and writing it keeps both", async () => {
  const dressed = await open();
  dressed.wardrobe = createCharacter(dressed.wardrobe, defaultLook("khoa"), { returning: true, gift: GIFT_OUTFITS[0] })!;
  dressed.earn(100_000);
  settle(dressed);
  await dressed.flush();
  const { wardrobe, livestock } = saved(dressed);
  assert.ok(wardrobe.created && livestock.animals.length === 2);

  const clothesOnly = await open({ money: 9, wardrobe });
  assert.deepEqual({ ...clothesOnly.livestock, processedAt: 0 }, emptyLivestockSave());
  const farmOnly = await open({ money: 9, livestock });
  assert.equal(farmOnly.wardrobe.created, false);
  assert.equal(farmOnly.livestock.animals.length, 2);
  for (const shop of [clothesOnly, farmOnly]) {
    shop.earn(1);
    await shop.flush();
  }
  assert.deepEqual(saved(clothesOnly).wardrobe, wardrobe);
  assert.equal(saved(farmOnly).livestock.animals.length, 2);
  // The owner of the farm gets a character later: the farm stays.
  farmOnly.wardrobe = createCharacter(farmOnly.wardrobe, defaultLook("mai"), { returning: true, gift: GIFT_OUTFITS[1] })!;
  farmOnly.earn(1);
  await farmOnly.flush();
  assert.equal(saved(farmOnly).wardrobe.look.base, "mai");
  assert.equal(saved(farmOnly).livestock.animals.length, 2);
});

test("bought once, paid once, written with the money and read back", async () => {
  const shop = await open({ money: 100_000, farm: { ...emptyFarmSave(Date.now()), storage: { vegetables: { corn: 50 }, seeds: {}, pests: {} } } });
  settle(shop);
  assert.equal(shop.runLivestockAction({ action: "buy_barn", barn: "coop" }, true).ok, false);
  assert.equal(shop.runLivestockAction({ action: "buy_mill" }, true).ok, false);
  assert.equal(shop.money, 100_000 - FARM_COST(2));
  must(shop, { action: "set_keep", crop: "corn", amount: 5 });
  await shop.flush();
  assert.equal(saved(shop).money, shop.money);
  const again = await open(undefined, shop.shopId);
  assert.equal(again.livestock.animals.length, 2);
  assert.equal(again.livestock.keep.corn, 5);
  assert.equal(again.livestock.workers[0].look, "braids");
  assert.equal(again.money, shop.money);
});

test("guests can't trade, only pet, and it costs nobody anything", async () => {
  const shop = await open({ money: 100_000 });
  settle(shop, 1);
  const [money, id] = [shop.money, shop.livestock.animals[0].id];
  const tries: LivestockAction[] = [
    { action: "buy_barn", barn: "pen" }, { action: "hire_worker", look: "leaf_hat" }, { action: "buy_animal", species: "chicken", count: 1 },
    { action: "buy_mill" }, { action: "set_keep", crop: "corn", amount: 3 }, { action: "sell_products" }, { action: "sell_animal", id },
  ];
  for (const action of tries) assert.equal(shop.runLivestockAction(action, false).ok, false, action.action);
  assert.equal(shop.money, money);
  assert.equal(shop.livestock.animals.length, 1);
  must(shop, { action: "pet", id }, false);
  const { petUntil } = shop.livestock.animals[0];
  assert.ok(Math.abs(petUntil - Date.now() - LIVESTOCK_PET_SECONDS * 1000) < 1000);
  assert.equal(shop.money, money);
});

test("selling twice pays once; only real sales count as earned", async () => {
  const shop = await open({ money: 100_000 });
  settle(shop, 2);
  const [young, grown] = shop.livestock.animals;
  const back = livestockSalePrice(young).price;
  let money = shop.money;
  must(shop, { action: "sell_animal", id: young.id });
  assert.equal(shop.runLivestockAction({ action: "sell_animal", id: young.id }, true).ok, false);
  assert.equal(shop.money, (money += back));
  assert.equal(shop.progress.earnedMoney, 0);
  Object.assign(grown, { level: 9, ready: 1, readyValue: 30 });
  const { price } = livestockSalePrice(grown);
  assert.equal(must(shop, { action: "sell_animal", id: grown.id }).exp, 6);
  assert.equal(shop.progress.xp, 6);
  must(shop, { action: "sell_products" });
  assert.equal(shop.runLivestockAction({ action: "sell_products" }, true).ok, false);
  assert.equal(shop.money, money + price + 30);
  assert.equal(shop.progress.earnedMoney, price + 30);
});

test("a day away: the workers went on, EXP once, one summary; nothing is accepted before the farm caught up", async () => {
  const start = Date.now() - 24 * HOUR;
  const farm = emptyFarmSave(start);
  farm.storage.vegetables = { corn: 500 };
  const first = await open({ money: 100_000 });
  settle(first, 6);
  const live = first.livestock;
  live.processedAt = start;
  for (const w of live.workers) w.freeAt = start;
  const shop = await open({ money: 10, farm, livestock: encodeLivestockSave(live) });
  const work = shop.livestockWork!;
  assert.ok(work.collected.egg > 100, JSON.stringify(work));
  assert.equal(shop.progress.xp, work.exp);
  assert.equal(shop.livestock.products.egg!.count, work.collected.egg);
  assert.equal(500 - (shop.farm.storage.vegetables.corn ?? 0), work.milled.corn);
  assert.equal(work.grownUp.chicken, 6);
  const { xp } = shop.progress;
  shop.tickFarm();
  assert.equal(shop.progress.xp, xp);

  // More to catch up than one call does: refused and nothing charged until the next ones are through.
  const behind = await open({ money: 100_000 });
  const week = Date.now() - 7 * 24 * HOUR;
  behind.farm = emptyFarmSave(week);
  for (const plot of behind.farm.plots) plot.owned = true;
  for (let i = 0; i < 8; i++) behind.farm.workers.push({ nextActAt: week, appearance: "sunflower" });
  behind.farm.storage.seeds = { coffee: 5000 };
  behind.livestock = emptyLivestockSave(week);
  assert.equal(behind.runLivestockAction({ action: "buy_barn", barn: "pen" }, true).ok, false);
  assert.equal(behind.money, 100_000);
  assert.deepEqual(behind.livestock.barns, []);
  for (let i = 0; i < 100 && behind.farm.processedAt < Date.now() - 1000; i++) behind.tickFarm();
  must(behind, { action: "buy_barn", barn: "pen" });
});

test("a failed write loses nothing: farm and money are stored together by the retry", async () => {
  const shop = await open({ money: 100_000 });
  await shop.flush();
  const before = saved(shop);
  console.error = () => {};
  failing = true;
  settle(shop, 1);
  await shop.flush();
  assert.deepEqual(saved(shop), before); // the old money with the old farm
  assert.ok(shop.hasUnsavedChanges());
  failing = false;
  assert.ok(await shop.flushWithin(5000));
  assert.equal(saved(shop).money, 100_000 - FARM_COST(1));
  assert.equal(saved(shop).livestock.animals.length, 1);
});

test("admin backup and restore: old and broken backups keep the farm, its own backup brings it back", async () => {
  const shop = await open({ money: 100_000 });
  settle(shop, 3);
  const backup = JSON.parse(JSON.stringify(shop.snapshot()));
  assert.equal(backup.livestock.animals.length, 3);
  const events: string[] = [];
  shop.subscribe((e) => events.push(e.type));
  const { livestock: _none, ...old } = backup;
  for (const body of [old, { money: 5 }, { ...backup, livestock: null }, { ...backup, livestock: [] }, { ...backup, livestock: "x" }]) {
    await shop.replace(body);
    assert.equal(shop.livestock.animals.length, 3);
    assert.equal(shop.livestock.workers.length, 1);
  }
  assert.ok(events.includes("livestock"));
  await shop.replace({ livestock: encodeLivestockSave(emptyLivestockSave(Date.now())) });
  assert.equal(shop.livestock.animals.length, 0);
  const { money } = shop;
  await shop.replace({ livestock: backup.livestock });
  assert.equal(shop.livestock.animals.length, 3);
  assert.equal(shop.money, money);
  assert.equal(saved(shop).livestock.animals.length, 3);
});

test("what no longer fits is paid back once, and parts of a newer version survive load, save and restore", async () => {
  const worker = { look: "braids", freeAt: 0 };
  const livestock = { ...encodeLivestockSave(emptyLivestockSave(Date.now())), barns: ["coop", "aviary"], workers: [worker, worker, worker, worker], animals: [{ species: "ostrich", id: 9 }], honey: 4 };
  const shop = await open({ money: 10, livestock });
  assert.equal(shop.money, 10 + LIVESTOCK_WORKER_PRICE);
  shop.earn(1);
  await shop.flush();
  const again = await open(undefined, shop.shopId);
  assert.equal(again.money, 11 + LIVESTOCK_WORKER_PRICE);
  await again.replace({ money: 5 });
  assert.equal(again.money, 5);
  assert.equal(saved(again).livestock.honey, 4);
  assert.deepEqual(saved(again).livestock.barns, ["coop", "aviary"]);
  assert.equal(saved(again).livestock.animals[0].species, "ostrich");
});

test("message limits: bursts are cut, a double click buys once, different purchases pass", () => {
  const limits = new LivestockLimits();
  let now = 1_000_000;
  let passed = 0;
  for (let i = 0; i < 50; i++) if (limits.take("a", now)) passed++;
  assert.equal(passed, 10);
  assert.ok(limits.take("b", now));
  now += 1000;
  passed = 0;
  for (let i = 0; i < 50; i++) if (limits.take("a", now)) passed++;
  assert.equal(passed, 5);

  const buy: LivestockAction = { action: "buy_animal", species: "chicken", count: 1 };
  limits.done("a", buy, now);
  assert.ok(limits.isDoubleClick("a", { ...buy }, now + 100));
  assert.ok(!limits.isDoubleClick("a", { ...buy, species: "duck" }, now + 100));
  assert.ok(!limits.isDoubleClick("b", buy, now + 100));
  assert.ok(!limits.isDoubleClick("a", buy, now + 400));
  limits.done("a", { action: "pet", id: 1 }, now);
  assert.ok(!limits.isDoubleClick("a", { action: "pet", id: 1 }, now));
  limits.forget("a");
  assert.ok(!limits.isDoubleClick("a", buy, now));

  assert.equal(livestockRequestId({ requestId: 7 }), 7);
  for (const bad of [undefined, null, 3, { requestId: "7" }, { requestId: 1.5 }, { requestId: NaN }]) assert.equal(livestockRequestId(bad), undefined);
});
