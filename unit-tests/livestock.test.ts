// The livestock farm's rules and its shared timeline with the garden (shared/src/livestock.ts, server/src/shop/Farm.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyLivestockAction,
  emptyFarmSave,
  emptyLivestockSave,
  emptyLivestockWork,
  encodeLivestockSave,
  FARM_CROPS,
  farmCropGrowSeconds,
  getFarmCrop,
  getLivestockAnimal,
  getLivestockProduct,
  LIVESTOCK_ANIMALS,
  LIVESTOCK_BARNS,
  LIVESTOCK_FEED_CROPS,
  LIVESTOCK_MAX_EVENTS_PER_TICK,
  LIVESTOCK_MILL_PRICE,
  LIVESTOCK_WORKER_LOOKS,
  LIVESTOCK_WORKER_PRICE,
  livestockPigPrice,
  livestockProductValue,
  livestockSalePrice,
  livestockStage,
  livestockSteps,
  livestockWorkerViews,
  mergeLivestockWork,
  parseLivestockAction,
  parseLivestockSave,
  type FarmSave,
  type LivestockAction,
  type LivestockAnimal,
  type LivestockSave,
  type LivestockSpecies,
  type LivestockWork,
} from "../shared/src/index.ts";
import { advanceFarm, advanceFarmAndLivestock, applyFarmAction } from "../server/src/shop/Farm.ts";

const NOW = 1_800_000_000_000;
const MINUTE = 60_000;
const HOUR = 3_600_000;
const RICH = { money: 10_000_000, isHost: true };
const FULL: [LivestockSpecies, number][] = [["chicken", 6], ["duck", 4], ["goat", 3], ["sheep", 3], ["pig", 4], ["cow", 4]];

const act = (live: LivestockSave, action: LivestockAction, now = live.processedAt) => {
  const result = applyLivestockAction(live, action, now, RICH);
  assert.ok(result.ok, JSON.stringify(result));
  return result;
};

/** A farm opened at `start` with every barn, the mill, these workers and animals. */
function ranch(start: number, workers: number, animals: [LivestockSpecies, number][]): LivestockSave {
  const live = emptyLivestockSave(start);
  for (const barn of LIVESTOCK_BARNS) act(live, { action: "buy_barn", barn: barn.id });
  act(live, { action: "buy_mill" });
  for (let i = 0; i < workers; i++) act(live, { action: "hire_worker", look: LIVESTOCK_WORKER_LOOKS[i] });
  for (const [species, count] of animals) act(live, { action: "buy_animal", species, count });
  return live;
}

/** An empty garden whose warehouse holds `each` of every feed crop. */
function pantry(start: number, each: number): FarmSave {
  const farm = emptyFarmSave(start);
  for (const crop of LIVESTOCK_FEED_CROPS) if (each) farm.storage.vegetables[crop] = each;
  return farm;
}

/** All 24 plots bought, 8 workers, 3 birds and these seeds. */
function busyGarden(farm: FarmSave, seeds: Record<string, number>, workers = 8, birds = 3): FarmSave {
  for (const plot of farm.plots) plot.owned = true;
  for (let i = 0; i < workers; i++) farm.workers.push({ nextActAt: farm.processedAt + i * 700, appearance: "sunflower" });
  for (let i = 0; i < birds; i++) farm.birds.push({ level: 1, nextActAt: farm.processedAt + i * 900 });
  farm.storage.seeds = seeds;
  return farm;
}

/** Portions an animal ate or is eating since it was bought (young and adult levels; pigs under full weight). */
function portionsEaten(a: LivestockAnimal): number {
  const def = getLivestockAnimal(a.species)!;
  let portions = 0;
  for (let level = 1; level <= a.level; level++) {
    const meals = level === a.level ? a.meals + (a.eatUntil ? 1 : 0) : level < 7 ? 1 : def.mealsPerLevel;
    portions += meals * (level < 4 ? 1 : level < 7 ? 2 : 3);
  }
  return portions;
}

/** Everything that must hold at any moment. */
function checkSound(farm: FarmSave, live: LivestockSave): void {
  const whole = (n: number, what: string) => assert.ok(Number.isSafeInteger(n) && n >= 0, `${what} = ${n}`);
  for (const counts of [farm.storage.vegetables, farm.storage.seeds, live.feed, live.keep]) for (const [id, n] of Object.entries(counts)) whole(n, id);
  for (const p of Object.values(live.products)) [p.count, p.value].forEach((n) => whole(n, "product"));
  for (const a of live.animals) {
    for (const field of ["level", "meals", "kg", "trough", "progress", "ready", "readyValue"] as const) whole(a[field], field);
    assert.ok(!a.trough || a.eatUntil, "a full trough only waits behind a meal");
    assert.ok(!a.eatUntil || a.eatUntil >= live.processedAt);
  }
  assert.equal(new Set(live.animals.map((a) => a.id)).size, live.animals.length);
  assert.equal(live.processedAt, farm.processedAt);
}

const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// ---------------------------------------------------------------- Buying

test("buying follows the order barn, worker, animal; refusals cost nothing and say why", () => {
  const live = emptyLivestockSave(NOW);
  const refuse = (action: LivestockAction, text: RegExp, ctx = RICH) => {
    const before = structuredClone(live);
    const result = applyLivestockAction(live, action, NOW, ctx);
    assert.ok(!result.ok);
    assert.match(result.reason, text);
    assert.deepEqual(live, before);
  };
  const chicks: LivestockAction = { action: "buy_animal", species: "chicken", count: 2 };
  refuse(chicks, /Hãy mua chuồng gà vịt trước/);
  refuse({ action: "buy_barn", barn: "coop" }, /Không đủ tiền/, { money: LIVESTOCK_BARNS[0].price - 1, isHost: true });
  refuse({ action: "buy_barn", barn: "coop" }, /chủ trại/, { money: 1e9, isHost: false });
  assert.deepEqual(applyLivestockAction(live, { action: "buy_barn", barn: "coop" }, NOW, { money: LIVESTOCK_BARNS[0].price, isHost: true }), { ok: true, money: 0 });
  refuse({ action: "buy_barn", barn: "coop" }, /Đã có/);
  refuse(chicks, /thuê nhân viên/);
  act(live, { action: "hire_worker", look: "braids" });
  assert.equal(act(live, { ...chicks, count: 8 } as LivestockAction).money, RICH.money - 8 * getLivestockAnimal("chicken")!.price);
  refuse({ action: "buy_animal", species: "duck", count: 3 }, /chỉ còn chỗ cho 2 con/);
  assert.match(act(live, { action: "buy_animal", species: "duck", count: 2 }).message!, /lo hết 8 con/);
  refuse(chicks, /đã đầy/);
  act(live, { action: "buy_mill" });
  refuse({ action: "buy_mill" }, /Đã có máy xay/);
  act(live, { action: "hire_worker", look: "leaf_hat" });
  act(live, { action: "hire_worker", look: "pigtails" });
  refuse({ action: "hire_worker", look: "braids" }, /Đã đủ 3/);
  refuse({ action: "sell_products" }, /Chưa có sản phẩm/);
  refuse({ action: "sell_animal", id: 999 }, /Không tìm thấy/);
});

test("actions wait until the farm has caught up", () => {
  const live = ranch(NOW - 1, 1, []);
  const result = applyLivestockAction(live, { action: "buy_animal", species: "cow", count: 1 }, NOW, RICH);
  assert.ok(!result.ok && /đang cập nhật/.test(result.reason));
});

test("untrusted action payloads are narrowed", () => {
  for (const bad of [null, 1, "x", [], {}, { action: "buy_barn", barn: "castle" }, { action: "buy_animal", species: "chicken", count: 0 },
    { action: "buy_animal", species: "chicken", count: 1.5 }, { action: "buy_animal", species: "cow", count: 5 }, { action: "buy_animal", species: "constructor", count: 1 },
    { action: "set_keep", crop: "coffee", amount: 1 }, { action: "set_keep", crop: "corn", amount: -1 }, { action: "sell_animal", id: "1" }, { action: "pet", id: NaN }]) {
    assert.equal(parseLivestockAction(bad), undefined, JSON.stringify(bad));
  }
  assert.deepEqual(parseLivestockAction({ action: "buy_animal", species: "duck", count: 2, money: 5 }), { action: "buy_animal", species: "duck", count: 2 });
  assert.deepEqual(parseLivestockAction({ action: "set_keep", crop: "corn", amount: 0 }), { action: "set_keep", crop: "corn", amount: 0 });
  assert.deepEqual(parseLivestockAction({ action: "pet", id: 3 }), { action: "pet", id: 3 });
});

// ---------------------------------------------------------------- Mill, feeding, keep

test("the mill turns 10 crops into 60 portions in 20 s and stops at two rounds of feed", () => {
  const live = ranch(NOW, 1, [["cow", 1]]);
  const farm = pantry(NOW, 100);
  advanceFarmAndLivestock(farm, live, NOW + 7_000); // starts after 3 s, walks 4 s
  assert.deepEqual(live.mill, { crop: "sugarcane", count: 10, endsAt: NOW + 27_000 });
  assert.equal(farm.storage.vegetables.sugarcane, 90);
  advanceFarmAndLivestock(farm, live, NOW + 26_999);
  assert.deepEqual(live.feed, {});
  advanceFarmAndLivestock(farm, live, NOW + 27_000);
  assert.deepEqual(live.feed, { sugarcane: 60 });
  advanceFarmAndLivestock(farm, live, NOW + 30 * MINUTE);
  assert.equal(farm.storage.vegetables.sugarcane, 90);
  assert.equal(farm.storage.vegetables.corn, 100, "no chicken, no corn feed");
});

test("a short stock is ground in part, but only for animals about to run out", () => {
  const live = ranch(NOW, 1, [["chicken", 1]]);
  const farm = pantry(NOW, 3);
  advanceFarmAndLivestock(farm, live, NOW + 5 * MINUTE);
  assert.equal(farm.storage.vegetables.corn, undefined);
  assert.equal(live.feed.corn + live.animals[0].trough + portionsEaten(live.animals[0]), 18);
});

test("the keep level is never touched, and lowering it feeds the animals", () => {
  const live = ranch(NOW, 2, [["chicken", 4]]);
  const farm = pantry(NOW, 25);
  act(live, { action: "set_keep", crop: "corn", amount: 25 });
  advanceFarmAndLivestock(farm, live, NOW + HOUR);
  assert.equal(farm.storage.vegetables.corn, 25);
  assert.ok(live.animals.every((a) => a.level === 1 && !a.eatUntil));
  assert.deepEqual(livestockSteps(live, farm.storage.vegetables)[3].alerts, [{ code: "crop_kept", crop: "corn", text: "Bắp đang bị giữ lại hết, hạ mức giữ" }]);
  act(live, { action: "set_keep", crop: "corn", amount: 7 });
  advanceFarmAndLivestock(farm, live, NOW + 12 * HOUR);
  assert.equal(farm.storage.vegetables.corn, 7);
  assert.ok(live.animals.every((a) => a.level > 6));
});

test("without a worker, a mill or crops the animals stand still and never die", () => {
  const cases: [LivestockSave, FarmSave, string][] = [];
  const noMill = ranch(NOW, 1, [["goat", 2]]);
  noMill.mill = null;
  cases.push([noMill, pantry(NOW, 50), "no_mill"], [ranch(NOW, 1, [["goat", 2]]), pantry(NOW, 0), "no_crop"]);
  const noWorker = ranch(NOW, 1, [["goat", 2]]);
  noWorker.workers = [];
  cases.push([noWorker, pantry(NOW, 50), "no_worker"]);
  for (const [live, farm, code] of cases) {
    const animals = structuredClone(live.animals);
    advanceFarmAndLivestock(farm, live, NOW + 30 * 24 * HOUR);
    assert.deepEqual(live.animals, animals);
    assert.ok(livestockSteps(live, farm.storage.vegetables).some((s) => s.alerts.some((a) => a.code === code)), code);
  }
});

test("one worker looks after the first 8 animals only", () => {
  const live = ranch(NOW, 1, [["chicken", 10]]);
  const farm = pantry(NOW, 500);
  advanceFarmAndLivestock(farm, live, NOW + 2 * HOUR);
  assert.ok(live.animals.slice(0, 8).every((a) => a.level >= 7));
  assert.ok(live.animals.slice(8).every((a) => a.level === 1 && !a.eatUntil));
  assert.deepEqual(livestockSteps(live, {})[1].alerts.map((a) => a.text), ["Nhân viên lo hết 8 con rồi, thuê thêm"]);
  act(live, { action: "hire_worker", look: "braids" });
  advanceFarmAndLivestock(farm, live, NOW + 4 * HOUR);
  assert.ok(live.animals.every((a) => a.level >= 7));
});

test("the steps lead a new player from the barn to the feed", () => {
  const live = emptyLivestockSave(NOW);
  const missing = () => livestockSteps(live, {}).map((s) => (s.locked ? "locked" : s.done ? "done" : s.alerts[0].code));
  assert.deepEqual(missing(), ["no_barn", "no_worker", "locked", "no_mill"]);
  act(live, { action: "buy_barn", barn: "pen" });
  assert.deepEqual(missing(), ["done", "no_worker", "locked", "no_mill"]);
  act(live, { action: "hire_worker", look: "braids" });
  act(live, { action: "buy_mill" });
  assert.deepEqual(missing(), ["done", "done", "no_animal", "done"]);
  act(live, { action: "buy_animal", species: "goat", count: 1 });
  assert.deepEqual(livestockSteps(live, {})[3].alerts, [{ code: "no_crop", crop: "carrot", text: "Hết cà rốt, dê đang đói" }]);
  assert.deepEqual(livestockSteps(live, { carrot: 1 }).map((s) => s.done), [true, true, true, true]);
});

// ---------------------------------------------------------------- Growing, products, selling

test("levels come from meals: young for 6 meals, then adult, then old for good", () => {
  for (const def of LIVESTOCK_ANIMALS) {
    const live = ranch(NOW, 1, [[def.id, 1]]);
    const farm = pantry(NOW, 5000);
    const total = emptyLivestockWork();
    const stageAt = (meals: number) => {
      mergeLivestockWork(total, advanceFarmAndLivestock(farm, live, NOW + 2 * MINUTE + meals * def.mealSeconds * 1000).livestock);
      return livestockStage(live.animals[0].level);
    };
    const oldAt = 6 + 8 * def.mealsPerLevel;
    assert.deepEqual([stageAt(2), stageAt(3), stageAt(5), stageAt(6), stageAt(oldAt - 1), stageAt(oldAt)], ["baby", "teen", "teen", "adult", "adult", "old"], def.id);
    assert.deepEqual([total.grownUp, total.grownOld], [{ [def.id]: 1 }, { [def.id]: 1 }]);
    const adultMade = Math.floor((8 * def.mealsPerLevel) / def.mealsPerProduct);
    assert.equal(total.collected[def.product] + live.animals[0].ready, adultMade);
    // Old: 4 products where an adult gives 5.
    mergeLivestockWork(total, advanceFarmAndLivestock(farm, live, NOW + 2 * MINUTE + (oldAt + 75) * def.mealSeconds * 1000).livestock);
    const made = total.collected[def.product] + live.animals[0].ready - adultMade;
    assert.ok(Math.abs(made - 60 / def.mealsPerProduct) <= 1, `${def.id}: ${made}`);
    assert.equal(live.animals[0].level, 15);
    assert.equal(total.exp, total.collected[def.product] * getLivestockProduct(def.product)!.exp);
    assert.equal(total.value, live.products[def.product]!.value);
  }
});

test("product prices follow level and petting, which does not stack", () => {
  const live = ranch(NOW, 1, [["cow", 1], ["pig", 1]]);
  const [cow, pig] = live.animals;
  const priceAt = (a: LivestockAnimal, level: number) => livestockProductValue({ ...a, level }, NOW);
  assert.deepEqual([priceAt(cow, 7), priceAt(cow, 8), priceAt(cow, 14), priceAt(cow, 15)], [146, 149, 166, 166]);
  assert.deepEqual([priceAt(pig, 7), priceAt(pig, 14)], [60, 60]);
  for (let i = 0; i < 3; i++) assert.ok(applyLivestockAction(live, { action: "pet", id: cow.id }, NOW, { money: 0, isHost: false }).ok);
  assert.equal(priceAt(cow, 7), 153);
  assert.equal(livestockProductValue({ ...cow, level: 7 }, NOW + HOUR), 146);
});

test("pigs sell by weight, the others by age, young ones give half back", () => {
  assert.deepEqual([67, 103, 120, 123, 150].map(livestockPigPrice), [1340, 2060, 2400, 2424, 2640]);
  const live = ranch(NOW, 1, [["pig", 1]]);
  const farm = pantry(NOW, 500);
  const weights: number[] = [];
  for (const meals of [3, 6, 9, 15, 45]) {
    advanceFarmAndLivestock(farm, live, NOW + 2 * MINUTE + meals * 8 * MINUTE);
    weights.push(live.animals[0].kg);
  }
  assert.deepEqual(weights, [25, 49, 67, 103, 150]);
  const pig = live.animals[0];
  const products = live.products.truffle!.count + pig.ready;
  const sale = act(live, { action: "sell_animal", id: pig.id });
  assert.deepEqual([sale.money - RICH.money, sale.earned, sale.sold!.kg], [2640, 2640, 150]);
  assert.equal(live.animals.length, 0);
  assert.equal(live.products.truffle!.count, products);
  live.products.truffle!.value = 12_345;
  assert.equal(act(live, { action: "sell_products" }).message, "Đã bán hết sản phẩm: +$12,345");
  const chick = ranch(NOW, 1, [["chicken", 1]]);
  const back = act(chick, { action: "sell_animal", id: 1 });
  assert.deepEqual([back.money - RICH.money, back.earned], [getLivestockAnimal("chicken")!.price / 2, undefined]);
  const cow = { ...pig, species: "cow" as const, level: 7 };
  assert.deepEqual([livestockSalePrice(cow).price, livestockSalePrice({ ...cow, level: 11 }).price, livestockSalePrice({ ...cow, level: 15 }).price], [1350, 1500, 1650]);
});

test("selling an animal while its feed is on the way gives the feed back", () => {
  const live = ranch(NOW, 1, [["cow", 1]]);
  const farm = pantry(NOW, 10);
  let t = NOW;
  while (live.workers[0].trip?.task !== "feed") advanceFarmAndLivestock(farm, live, (t += 1000));
  assert.equal(live.feed.sugarcane, 59);
  act(live, { action: "sell_animal", id: 1 });
  advanceFarmAndLivestock(farm, live, t + MINUTE);
  assert.equal(live.feed.sugarcane, 60);
});

test("the game never sells an animal by itself", () => {
  const live = ranch(NOW, 3, FULL);
  advanceFarmAndLivestock(pantry(NOW, 1000), live, NOW + 7 * 24 * HOUR);
  assert.equal(live.animals.length, 24);
});

test("workers show who does what with which tool", () => {
  const live = ranch(NOW, 3, FULL);
  const farm = pantry(NOW, 5000);
  const seen = new Set<string>();
  for (let t = NOW; t < NOW + 3 * HOUR; t += 1000) {
    advanceFarmAndLivestock(farm, live, t);
    const views = livestockWorkerViews(live.workers, t);
    const targets = views.filter((v) => v.phase === "going").map((v) => v.animal ?? v.barn ?? v.task);
    assert.equal(new Set(targets).size, targets.length, "two workers never head for the same thing");
    for (const v of views) {
      assert.ok(v.since <= t && t < v.until);
      assert.equal(v.animal !== undefined, ["feed", "collect", "weigh"].includes(v.task));
      seen.add(`${v.task}:${v.tool}:${v.phase}`);
    }
  }
  for (const job of ["mill:crate", "feed:feed_bag", "collect:basket", "collect:milk_pail", "collect:shears", "weigh:scale", "sweep:broom"]) {
    for (const phase of ["going", "working", "returning"]) assert.ok(seen.has(`${job}:${phase}`), `${job}:${phase}`);
  }
});

// ---------------------------------------------------------------- One timeline with the garden

test("animals only eat what is already harvested", () => {
  const live = ranch(NOW, 1, [["chicken", 1]]);
  const farm = busyGarden(emptyFarmSave(NOW), { corn: 6 }, 1, 0);
  const total = emptyLivestockWork();
  const harvestedBy = NOW + farmCropGrowSeconds(getFarmCrop("corn")!) * 1000;
  let first = 0;
  for (let t = NOW + 1000; !first; t += 1000) {
    mergeLivestockWork(total, advanceFarmAndLivestock(farm, live, t).livestock);
    if (total.milled.corn) first = t;
  }
  assert.ok(first > harvestedBy);
  const jump = ranch(NOW, 1, [["chicken", 1]]);
  const jumpFarm = busyGarden(emptyFarmSave(NOW), { corn: 6 }, 1, 0);
  advanceFarmAndLivestock(jumpFarm, jump, first);
  assert.deepEqual(jump, live);
});

test("the garden runs exactly as before, with an empty or a busy livestock farm", () => {
  for (const each of [0, 200]) {
    const alone = busyGarden(pantry(NOW, 200), { carrot: 30, corn: 20, coffee: 9 });
    const empty = structuredClone(alone);
    const busy = structuredClone(alone);
    const none = emptyLivestockSave();
    const live = ranch(NOW, 3, each ? FULL : [["chicken", 2]]);
    for (const at of [MINUTE, 5 * MINUTE, HOUR, 5 * HOUR]) {
      const harvested = advanceFarm(alone, NOW + at);
      assert.deepEqual(advanceFarmAndLivestock(empty, none, NOW + at), { harvested, livestock: emptyLivestockWork() });
      assert.deepEqual(advanceFarmAndLivestock(busy, live, NOW + at).harvested, harvested);
      assert.deepEqual(empty, alone);
      assert.deepEqual({ ...busy, storage: { ...busy.storage, vegetables: {} } }, { ...alone, storage: { ...alone.storage, vegetables: {} } });
    }
  }
});

test("after a long absence new seeds and new animals start now, not in the past", () => {
  for (const hours of [1, 24, 7 * 24]) {
    const start = NOW - hours * HOUR;
    const live = ranch(start, 3, [["chicken", 2]]);
    const farm = busyGarden(emptyFarmSave(start), {});
    advanceFarmAndLivestock(farm, live, NOW);
    checkSound(farm, live);
    assert.ok(applyFarmAction(farm, { action: "buy_seed", species: "corn", count: 6 }, NOW, RICH).ok);
    act(live, { action: "buy_animal", species: "chicken", count: 1 });
    const after = advanceFarmAndLivestock(farm, live, NOW + 1000);
    assert.deepEqual(after, { harvested: [], livestock: emptyLivestockWork() });
    let first = 0;
    for (let s = 2; !first; s++) if (advanceFarmAndLivestock(farm, live, NOW + s * 1000).harvested.length) first = s;
    assert.ok(first >= farmCropGrowSeconds(getFarmCrop("corn")!));
    assert.ok(live.animals.every((a) => a.level === 1));
  }
});

test("second by second and in one go give the same result, whatever the player does (many seeds)", () => {
  for (let seed = 1; seed <= 30; seed++) {
    const rng = seeded(seed);
    const pick = (n: number) => Math.floor(rng() * n);
    const live = ranch(NOW, 1 + pick(3), FULL.map(([s, n]): [LivestockSpecies, number] => [s, pick(n + 1)]).filter(([, n]) => n > 0));
    const farm = busyGarden(pantry(NOW, pick(3) * 15), Object.fromEntries(LIVESTOCK_FEED_CROPS.map((c) => [c, pick(40)])), pick(9), pick(4));
    const steps = { farm: structuredClone(farm), live: structuredClone(live), work: emptyLivestockWork(), harvested: [] as string[] };
    const jump = { farm, live, work: emptyLivestockWork(), harvested: [] as string[] };
    const run = (side: typeof jump, t: number) => {
      const { harvested, livestock } = advanceFarmAndLivestock(side.farm, side.live, t);
      side.harvested.push(...harvested);
      mergeLivestockWork(side.work, livestock);
    };
    let t = NOW;
    for (let part = 0; part < 5; part++) {
      const until = t + (60 + pick(1800)) * 1000;
      for (let s = t + 1000; s <= until; s += 1000) run(steps, s);
      run(jump, (t = until));
      assert.deepEqual(jump, steps, `seed ${seed}`);
      checkSound(jump.farm, jump.live);
      const crop = LIVESTOCK_FEED_CROPS[pick(6)];
      const id = 1 + pick(24);
      const action = ([
        { action: "set_keep", crop, amount: pick(20) }, { action: "sell_products" }, { action: "sell_animal", id }, { action: "pet", id },
        { action: "buy_animal", species: LIVESTOCK_ANIMALS[pick(6)].id, count: 1 },
      ] as LivestockAction[])[pick(5)];
      assert.deepEqual(applyLivestockAction(jump.live, action, t, RICH), applyLivestockAction(steps.live, action, t, RICH));
      const sellAll = pick(4) === 0;
      for (const side of [jump, steps]) if (sellAll) applyFarmAction(side.farm, { action: "sell_all" }, t, RICH);
    }
  }
});

test("nothing is lost or made up: every crop and portion is accounted for", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const rng = seeded(seed);
    const seeds = Object.fromEntries(LIVESTOCK_FEED_CROPS.map((c) => [c, Math.floor(rng() * 120)]));
    const live = ranch(NOW, 3, FULL);
    const farm = busyGarden(pantry(NOW, 12), { ...seeds });
    const work = emptyLivestockWork();
    const harvested: string[] = [];
    for (const minutes of [rng() * 30, 60, 60 + rng() * 60, 180]) {
      const done = advanceFarmAndLivestock(farm, live, NOW + Math.floor(minutes * MINUTE));
      harvested.push(...done.harvested);
      mergeLivestockWork(work, done.livestock);
      checkSound(farm, live);
      const carried = (task: string, crop: string) => live.workers.reduce((sum, { trip }) => sum + (trip?.task === task && trip.crop === crop ? trip.carry : 0), 0);
      for (const def of LIVESTOCK_ANIMALS) {
        const { crop } = def;
        const own = live.animals.filter((a) => a.species === def.id);
        const milled = work.milled[crop] ?? 0;
        assert.equal(12 + harvested.filter((c) => c === crop).length, (farm.storage.vegetables[crop] ?? 0) + milled, crop);
        const inMill = carried("mill", crop) + (live.mill!.crop === crop ? live.mill!.count : 0);
        const eaten = own.reduce((sum, a) => sum + portionsEaten(a) + a.trough, 0);
        assert.equal((milled - inMill) * 6, (live.feed[crop] ?? 0) + carried("feed", crop) + eaten, crop);
        assert.equal(live.products[def.product]?.count ?? 0, work.collected[def.product] ?? 0);
      }
    }
  }
});

/** CPU time of this process, in ms: waiting for a busy machine does not count. */
function cpuMs(run: () => void): number {
  const before = process.cpuUsage();
  run();
  const { user, system } = process.cpuUsage(before);
  return (user + system) / 1000;
}

/** Work that never changes, of the kind the catch-up does (small lists, sums per kind, a minimum): how fast the machine is right now. */
function yardstick(): void {
  let total = 0;
  for (let round = 0; round < 25_000; round++) {
    const list = Array.from({ length: 24 }, (_, i) => ({ at: (i * 7919 + round) % 1000, kind: `k${i % 6}` }));
    const sums: Record<string, number> = {};
    for (const { kind, at } of list.filter((x) => x.at > 100)) sums[kind] = (sums[kind] ?? 0) + at;
    let least = Infinity;
    for (const sum of Object.values(sums)) least = Math.min(least, sum);
    total += least;
  }
  assert.ok(total > 0);
}

/**
 * A week of a full farm and garden costs 1.7 to 1.9 yardsticks, on an idle machine (110 ms) as with 30 other busy
 * processes (CPU time alone doubles there). Reaching this limit takes code that is really slower.
 */
const WEEK_LIMIT = 2.4;

test("a full farm and garden catch up a week without costing more than they should", () => {
  let week = Infinity;
  let yard = Infinity;
  // Taken in turns, the best of each: both meet the same machine.
  for (let round = 0; round < 6; round++) {
    yard = Math.min(yard, cpuMs(yardstick));
    const live = ranch(NOW - 7 * 24 * HOUR, 3, FULL);
    // Enough crops that the animals eat all week; the garden sows and harvests 600 plants on top.
    const farm = busyGarden(pantry(NOW - 7 * 24 * HOUR, 8000), Object.fromEntries(LIVESTOCK_FEED_CROPS.map((c) => [c, 100])));
    const work = emptyLivestockWork();
    let harvests = 0;
    const spent = cpuMs(() => {
      while (farm.processedAt < NOW) {
        const done = advanceFarmAndLivestock(farm, live, NOW);
        harvests += done.harvested.length;
        mergeLivestockWork(work, done.livestock);
      }
    });
    checkSound(farm, live);
    assert.equal(harvests, 600);
    assert.ok(work.collected.egg > 10_000);
    week = Math.min(week, spent);
  }
  const cost = week / yard;
  console.log(`one week: ${cost.toFixed(2)} yardsticks (${week.toFixed(0)} / ${yard.toFixed(0)} ms CPU)`);
  assert.ok(cost < WEEK_LIMIT, `${cost.toFixed(2)} yardsticks`);
});

test("a backlog over the event caps continues call by call without losing or repeating anything", () => {
  const start = NOW - 21 * 24 * HOUR;
  const farm = busyGarden(pantry(start, 20_000), { corn: 7000 });
  const live = ranch(start, 3, FULL);
  const slices = { farm: structuredClone(farm), live: structuredClone(live) };
  const total = emptyLivestockWork();
  const sliced = emptyLivestockWork();
  let calls = 0;
  let harvests = 0;
  while (farm.processedAt < NOW) {
    const before = farm.processedAt;
    const done = advanceFarmAndLivestock(farm, live, NOW);
    harvests += done.harvested.length;
    mergeLivestockWork(total, done.livestock);
    assert.ok(farm.processedAt > before);
    checkSound(farm, live);
    calls++;
  }
  assert.ok(calls > 2, `${LIVESTOCK_MAX_EVENTS_PER_TICK} events should not cover three weeks`);
  assert.equal(harvests, 7000);
  for (let t = start; slices.farm.processedAt < NOW;) {
    t = Math.min(NOW, t + 6 * HOUR);
    do mergeLivestockWork(sliced, advanceFarmAndLivestock(slices.farm, slices.live, t).livestock);
    while (slices.farm.processedAt < t);
  }
  assert.deepEqual(slices, { farm, live });
  assert.deepEqual(sliced, total);
});

// ---------------------------------------------------------------- Balance

test("income matches the design table (thiet-ke.md) and stays below the garden", () => {
  const hours = 3;
  let extra = 0;
  let exp = 0;
  for (const [species, count, sold, base] of [
    ["chicken", 6, 449, 299], ["duck", 4, 475, 337], ["goat", 3, 482, 433], ["sheep", 3, 533, 488], ["cow", 4, 937, 712],
  ] as const) {
    const def = getLivestockAnimal(species)!;
    const live = ranch(NOW, 3, FULL);
    const farm = pantry(NOW, 5000);
    // Grown up plus a margin; then count what the whole adult life makes.
    const from = NOW + 7 * def.mealSeconds * 1000;
    const until = from + 8 * def.mealsPerLevel * def.mealSeconds * 1000;
    advanceFarmAndLivestock(farm, live, from);
    const before = { value: live.products[def.product]?.value ?? 0, crops: farm.storage.vegetables[def.crop] };
    const work = advanceFarmAndLivestock(farm, live, until).livestock;
    const each = 3_600_000 / (until - from) / count;
    const perHour = (live.products[def.product]!.value - before.value) * each;
    const cropsPerHour = (before.crops - farm.storage.vegetables[def.crop]) * each;
    const gain = perHour - cropsPerHour * getFarmCrop(def.crop)!.sellPrice;
    console.log(`${species}: $${perHour.toFixed(0)}/h (table ${sold}), extra $${gain.toFixed(0)}/h (table ${base})`);
    assert.ok(Math.abs(perHour / sold - 1) < 0.05, `${species} sells ${perHour}/h`);
    assert.ok(Math.abs(gain / base - 1) < 0.08, `${species} gains ${gain}/h`);
    extra += gain * count;
    exp += work.collected[def.product] * getLivestockProduct(def.product)!.exp * each * count;
  }
  // Pigs sold at 103 kg, two hours old.
  const live = ranch(NOW, 1, [["pig", 4]]);
  const farm = pantry(NOW, 500);
  let t = NOW;
  while (live.animals.some((a) => a.kg < 103)) advanceFarmAndLivestock(farm, live, (t += 1000));
  const potatoes = live.animals.length * live.animals.reduce((sum, a) => sum + portionsEaten(a), 0) / 6 / 4;
  const income = live.animals.reduce((sum, a) => sum + livestockSalePrice(a).price - 400, 0) + 4 * 60 * 3 - potatoes * 25;
  const pigs = income / ((t - NOW) / HOUR);
  console.log(`pigs: $${(pigs / 4).toFixed(0)}/h each (table 845), full farm extra $${(extra + pigs).toFixed(0)}/h, EXP ${exp.toFixed(0)}/h`);
  assert.ok(Math.abs(pigs / 4 / 845 - 1) < 0.08);

  // The garden at full speed: 24 plots of the best crop, 8 workers.
  const garden = busyGarden(emptyFarmSave(NOW), { coffee: 5000 });
  let harvests = 0;
  for (let i = 1; i <= hours * 60; i++) harvests += advanceFarm(garden, NOW + i * MINUTE).length;
  const coffee = getFarmCrop("coffee")!;
  const gardenMoney = (harvests / hours) * (coffee.sellPrice - coffee.seedPrice);
  const gardenExp = (harvests / hours) * coffee.exp;
  console.log(`garden: $${gardenMoney.toFixed(0)}/h, EXP ${gardenExp.toFixed(0)}/h`);
  assert.ok(extra + pigs < gardenMoney / 2);
  assert.ok(exp < gardenExp / 4);
  // Per dollar of sales the animals never teach more than the cheapest crops do.
  const best = Math.max(...FARM_CROPS.map((c) => c.exp / c.sellPrice));
  for (const def of LIVESTOCK_ANIMALS) assert.ok(getLivestockProduct(def.product)!.exp / getLivestockProduct(def.product)!.price < best);
});

// ---------------------------------------------------------------- Saves

test("a save survives JSON at any moment and goes on as if nothing happened", () => {
  const live = ranch(NOW, 3, FULL);
  const farm = busyGarden(pantry(NOW, 40), { corn: 30, wheat: 30 });
  act(live, { action: "set_keep", crop: "potato", amount: 5 });
  for (let i = 1; i <= 400; i++) {
    const t = NOW + i * 37_000;
    advanceFarmAndLivestock(farm, live, t);
    if (i % 50 === 0) act(live, { action: "pet", id: 1 + (i % 24) });
    if (i === 200) act(live, { action: "sell_animal", id: 3 });
    const read = parseLivestockSave(JSON.parse(JSON.stringify(encodeLivestockSave(live))), t);
    assert.equal(read.refund, 0);
    assert.deepEqual(read.livestock, live);
  }
});

test("missing or broken saves give a working farm", () => {
  for (const bad of [undefined, null, 5, "x", [], {}]) assert.deepEqual(parseLivestockSave(bad), { livestock: emptyLivestockSave(), refund: 0 });
  const junk: unknown[] = [undefined, null, NaN, Infinity, -5, 1.5, 1e300, "7", {}, [], [null, {}], true, "constructor", "__proto__"];
  for (let seed = 1; seed <= 300; seed++) {
    const rng = seeded(seed);
    const live = ranch(NOW, 3, FULL);
    const farm = pantry(NOW, 60);
    advanceFarmAndLivestock(farm, live, NOW + Math.floor(rng() * 4 * HOUR));
    const raw = encodeLivestockSave(structuredClone(live));
    // Replace some values anywhere in the save.
    const spoil = (node: unknown): void => {
      if (!node || typeof node !== "object") return;
      for (const key of Object.keys(node)) {
        const record = node as Record<string, unknown>;
        if (rng() < 0.04) record[key] = junk[Math.floor(rng() * junk.length)];
        else spoil(record[key]);
      }
    };
    spoil(raw);
    const { livestock, refund } = parseLivestockSave(raw, farm.processedAt);
    assert.ok(Number.isSafeInteger(refund) && refund >= 0);
    const again = parseLivestockSave(JSON.parse(JSON.stringify(encodeLivestockSave(livestock))));
    // Kept unknown parts may hold NaN and the like, which JSON turns into null.
    assert.deepEqual({ ...again.livestock, unknown: 0 }, { ...livestock, unknown: 0 }, `seed ${seed}`);
    assert.equal(again.refund, 0);
    advanceFarmAndLivestock(farm, livestock, farm.processedAt + 1);
    checkSound(farm, livestock);
    // Nobody is stuck: with crops at hand every animal under care eats within a few minutes.
    if (!livestock.mill || !livestock.workers.length) continue;
    livestock.keep = {};
    for (const crop of LIVESTOCK_FEED_CROPS) farm.storage.vegetables[crop] = 500;
    advanceFarmAndLivestock(farm, livestock, farm.processedAt + 15 * MINUTE);
    checkSound(farm, livestock);
    assert.ok(livestock.animals.slice(0, livestock.workers.length * 8).every((a) => a.eatUntil), `seed ${seed}`);
  }
});

test("what is over the limits is paid back once", () => {
  const raw = encodeLivestockSave(ranch(NOW, 3, [["pig", 4], ["cow", 1]])) as Record<string, any>;
  raw.workers.push({ look: "braids", freeAt: 0 });
  raw.animals.push({ ...raw.animals[0], id: 50 });
  raw.barns = raw.barns.filter((b: string) => b !== "cowshed");
  const { livestock, refund } = parseLivestockSave(raw);
  assert.equal(refund, LIVESTOCK_WORKER_PRICE + getLivestockAnimal("pig")!.price + getLivestockAnimal("cow")!.price);
  assert.equal(parseLivestockSave(encodeLivestockSave(livestock)).refund, 0);
});

test("parts of a newer version are kept and written back", () => {
  const live = ranch(NOW, 1, [["goat", 2]]);
  const raw = { ...encodeLivestockSave(live), version: 2, ponies: { a: 1 } } as Record<string, any>;
  raw.barns.push("stable");
  raw.animals.push({ id: 9, species: "horse", level: 3 });
  const { livestock, refund } = parseLivestockSave(JSON.parse(JSON.stringify(raw)));
  assert.equal(refund, 0);
  advanceFarmAndLivestock(pantry(NOW, 50), livestock, NOW + HOUR);
  const out = JSON.parse(JSON.stringify(encodeLivestockSave(livestock)));
  assert.deepEqual(out.ponies, { a: 1 });
  assert.ok(out.barns.includes("stable"));
  assert.deepEqual(out.animals[2], { id: 9, species: "horse", level: 3 });
  assert.ok(!("unknown" in out));
  assert.deepEqual(parseLivestockSave(out).livestock, livestock);
});

test("clocks that disagree: an older livestock marker resumes, one from the future is moved back", () => {
  const live = ranch(NOW - 30 * 24 * HOUR, 1, [["chicken", 1]]);
  advanceFarmAndLivestock(pantry(live.processedAt, 10), live, live.processedAt + MINUTE);
  const left = live.animals[0].eatUntil - live.processedAt;
  assert.ok(left > 0);
  const farm = pantry(NOW, 10);
  assert.deepEqual(advanceFarmAndLivestock(farm, live, NOW).livestock, emptyLivestockWork());
  assert.equal(live.animals[0].eatUntil - NOW, left);
  assert.ok(applyLivestockAction(live, { action: "pet", id: 1 }, NOW, RICH).ok);
  const early = parseLivestockSave(encodeLivestockSave(live), NOW - 5 * HOUR).livestock;
  assert.equal(early.processedAt, NOW - 5 * HOUR);
  assert.equal(early.animals[0].eatUntil - early.processedAt, left);
  // A brand-new farm next to an old garden is ready at once.
  const fresh = emptyLivestockSave();
  advanceFarmAndLivestock(pantry(NOW, 0), fresh, NOW);
  assert.ok(applyLivestockAction(fresh, { action: "buy_mill" }, NOW, { money: LIVESTOCK_MILL_PRICE, isHost: true }).ok);
});
