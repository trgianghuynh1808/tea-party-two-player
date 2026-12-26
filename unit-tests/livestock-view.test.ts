import assert from "node:assert/strict";
import { test } from "node:test";
import { LIVESTOCK_MILL_PRICE, emptyLivestockSave, emptyLivestockWork, getLivestockAnimal, livestockSteps, makeLivestockTrip, runLivestock, type LivestockAnimal, type LivestockSave, type LivestockSpecies } from "../shared/src/index.ts";
import { alertText, animalBlock, duration, feedCropsInStore, growth, millStatus, money, outOfFeed, sellAllWarning, sellHint, shortAlert, statusText, workLine, workLines } from "../client/src/ui/livestockView.ts";

const NOW = 1_000_000_000;
const animal = (species: LivestockSpecies, more: Partial<LivestockAnimal> = {}): LivestockAnimal => ({
  id: 1, species, level: 1, meals: 0, kg: 0, eatUntil: 0, trough: 0, progress: 0, ready: 0, readyValue: 0, petUntil: 0, unweighed: 0, paid: 0, ...more,
});

test("growth counts the meal being eaten, for young ones a whole level", () => {
  const meal = getLivestockAnimal("chicken")!.mealSeconds * 1000;
  assert.equal(growth(animal("chicken"), NOW), 0);
  assert.equal(growth(animal("chicken", { eatUntil: NOW + meal / 2 }), NOW), 0.5);
  assert.equal(growth(animal("chicken", { level: 7, meals: 3, eatUntil: NOW + meal }), NOW), 0.5);
  assert.equal(growth(animal("chicken", { level: 15 }), NOW), 1);
  assert.equal(growth(animal("chicken", { eatUntil: NOW - 5000 }), NOW), 1, "a late patch never overshoots");
});

test("status and advice", () => {
  assert.match(statusText(animal("duck"), NOW, true), /Đói, chờ cám/);
  assert.match(statusText(animal("duck"), NOW, false), /chưa có ai lo/);
  assert.equal(statusText(animal("duck", { eatUntil: NOW + 90_000, ready: 2 }), NOW, true), "No, ăn tiếp sau 2 phút · 2 trứng vịt chờ thu");
  assert.equal(sellHint(animal("cow", { level: 14 })), "");
  assert.match(sellHint(animal("cow", { level: 15 })), /Đã già.*giữ/);
  assert.equal(sellHint(animal("pig", { level: 5, kg: 40 })), "");
  assert.match(sellHint(animal("pig", { level: 8, kg: 80 })), /100 đến 120/);
  assert.match(sellHint(animal("pig", { level: 9, kg: 112 })), /đúng tầm/);
  assert.match(sellHint(animal("pig", { level: 15, kg: 145 })), /Đã già.*nuôi con mới/);
  assert.equal(duration(4_800_000), "1 giờ 20 phút");
});

test("a young stays locked until its barn and a worker are there", () => {
  const save = emptyLivestockSave();
  const hen = getLivestockAnimal("chicken")!;
  assert.match(animalBlock(save, hen, 1e6), /chuồng gà vịt/);
  save.barns.push("coop");
  assert.match(animalBlock(save, hen, 1e6), /nhân viên/);
  save.workers.push({ look: "braids", freeAt: 0 });
  assert.equal(animalBlock(save, hen, hen.price), "");
  assert.match(animalBlock(save, hen, hen.price - 1), /Còn thiếu \$1/);
  for (let i = 0; i < 10; i++) save.animals.push(animal("chicken", { id: i + 1 }));
  assert.match(animalBlock(save, hen, 1e6), /đã đầy/);
  assert.deepEqual(outOfFeed(livestockSteps(save, {})).map((s) => s.id), ["chicken"]);
  assert.deepEqual(outOfFeed(livestockSteps(save, { corn: 5 })), []);
});

test("the garden warns only about crops an owned animal eats", () => {
  const stock: Record<string, number> = { corn: 12, coffee: 5, carrot: 3 };
  const needed = feedCropsInStore(["chicken", "chicken", "duck"], (crop) => stock[crop] ?? 0);
  assert.deepEqual(needed.map((n) => n.crop), ["corn"]);
  assert.match(sellAllWarning(needed), /12 bắp để làm cám cho gà/);
  assert.equal(sellAllWarning([]), "");
});

test("the workers' news", () => {
  const work = { ...emptyLivestockWork(), collected: { egg: 12, wool: 3 }, value: 1585, exp: 120, milled: { corn: 30 }, grownOld: { chicken: 1 } };
  assert.deepEqual(workLines(work, true), ["🧺 Thu 12 trứng gà, 3 len, đáng $1.585", "✨ +120 EXP", "⚙️ Xay cám từ 30 bắp", "👵 Đã già: 1 gà"]);
  assert.match(workLines(work, false)[1], /cho chủ trại/);
  assert.equal(workLine({ ...emptyLivestockWork(), milled: { corn: 10 } }, true), "Vừa xay 10 bắp");
  assert.match(workLine(work, true), /^\+120 EXP · thu 12 trứng gà/);
});

test("many missing crops are one sentence", () => {
  const no = (crop: string) => ({ code: "no_crop" as const, crop, text: `Hết ${crop}` });
  assert.equal(alertText([no("corn")], true), "Hết corn");
  assert.equal(alertText([{ code: "too_few_workers", text: "Thuê thêm" }, no("corn"), no("carrot")], true), "Thuê thêm. Hết nông sản làm cám cho gà, dê");
});

test("the one line of a phone says the most urgent thing in a few words", () => {
  const crop = (code: "no_crop" | "crop_kept", id: string) => ({ code, crop: id, text: id });
  assert.equal(shortAlert([crop("no_crop", "corn"), crop("crop_kept", "carrot"), crop("no_crop", "sugarcane")], true), "Hết cám: gà, bò");
  assert.equal(shortAlert([crop("crop_kept", "carrot")], true), "Giữ nhiều quá: dê");
  assert.equal(shortAlert([{ code: "no_mill", text: "" }, crop("no_crop", "corn")], true), `Mua máy xay cám ${money(LIVESTOCK_MILL_PRICE)}`);
  assert.equal(shortAlert([{ code: "too_few_workers", text: "" }], true), "Thiếu nhân viên");
});

test("a missing mill invites the host to buy it and only informs a guest", () => {
  const alerts = livestockSteps(emptyLivestockSave(), {}).find((s) => s.id === "feed")!.alerts;
  assert.equal(alertText(alerts, true), "Chưa có máy xay cám, nông sản chưa thành cám được");
  assert.equal(shortAlert(alerts, true), `Mua máy xay cám ${money(LIVESTOCK_MILL_PRICE)}`);
  for (const text of [alertText(alerts, false), shortAlert(alerts, false)]) {
    assert.match(text, /^Chưa có máy xay cám, (chỉ )?chủ trại mua được$/);
    assert.ok(!text.includes("$"));
  }
});

/** A farm with a resting mill and one free worker. */
const farm = (species: LivestockSpecies[], more: Partial<LivestockSave> = {}): LivestockSave => ({
  ...emptyLivestockSave(NOW),
  mill: { crop: "", count: 0, endsAt: 0 },
  workers: [{ look: "braids", freeAt: NOW }],
  animals: species.map((s, i) => animal(s, { id: i + 1 })),
  ...more,
});

test("the mill: not bought, grinding, being filled", () => {
  assert.equal(millStatus(farm(["chicken"], { mill: null }), { corn: 5 }, NOW).code, "none");
  const grinding = millStatus(farm(["chicken"], { mill: { crop: "corn", count: 10, endsAt: NOW + 12_000 } }), {}, NOW);
  assert.deepEqual(grinding, { code: "grinding", text: "Đang xay 10 bắp thành 60 phần cám, còn 12 giây", todo: "", left: 12_000 });
  assert.equal(millStatus(farm([], { mill: { crop: "corn", count: 1, endsAt: NOW - 500 } }), {}, NOW).left, 0, "a late patch");
  const coming = farm(["chicken"], { workers: [{ look: "braids", freeAt: 0, trip: makeLivestockTrip("mill", "crate", NOW, { crop: "corn" }) }] });
  assert.deepEqual(millStatus(coming, {}, NOW), { code: "coming", text: "Nhân viên đang mang bắp tới máy", todo: "" });
});

test("the mill rests: nobody to grind, nobody to eat", () => {
  assert.equal(millStatus(farm(["chicken"], { workers: [] }), { corn: 5 }, NOW).code, "no_worker");
  assert.equal(millStatus(farm([]), { corn: 5 }, NOW).code, "no_animal");
});

test("the mill rests: crops missing or kept, by name and by eater", () => {
  const none = millStatus(farm(["chicken", "goat"]), { wheat: 50 }, NOW);
  assert.deepEqual(none, { code: "no_crop", text: "Đang nghỉ: thiếu bắp cho gà, cà rốt cho dê", todo: "Trồng bắp, cà rốt ở vườn rồi thu hoạch" });
  const kept = millStatus(farm(["chicken"], { keep: { corn: 20 } }), { corn: 20 }, NOW);
  assert.deepEqual(kept, { code: "crop_kept", text: "Đang nghỉ: đang giữ lại hết bắp cho gà", todo: "Hạ mức giữ lại của bắp" });
  const both = millStatus(farm(["chicken", "goat"], { keep: { corn: 20 } }), { corn: 20 }, NOW);
  assert.equal(both.code, "no_crop");
  assert.match(both.todo, /Trồng cà rốt.*Hạ mức giữ lại của bắp/);
});

test("the mill rests: enough feed, or the worker is busy", () => {
  assert.equal(millStatus(farm(["chicken"], { feed: { corn: 2 } }), { corn: 50 }, NOW).code, "enough");
  const nextMeal = millStatus(farm(["chicken"], { feed: { corn: 1 } }), { corn: 9 }, NOW);
  assert.equal(nextMeal.code, "enough");
  assert.match(nextMeal.text, /từ 10 bắp/);
  const sweeping = farm(["chicken", "duck"], { feed: { corn: 1 }, workers: [{ look: "braids", freeAt: 0, trip: makeLivestockTrip("sweep", "broom", NOW, { barn: "coop" }) }] });
  const busy = millStatus(sweeping, { corn: 10, wheat: 1 }, NOW);
  assert.equal(busy.code, "busy");
  assert.match(busy.text, /xay lúa mì/, "the emptiest feed goes first");
});

test("the mill's status agrees with what a free worker really does", () => {
  const eating = (species: LivestockSpecies, id: number) => animal(species, { id, eatUntil: NOW + 1e6, trough: 1 }); // nobody to feed
  for (const corn of [0, 1, 9, 10, 25]) for (const keep of [0, 5, 20]) for (const feed of [0, 1, 2, 3, 4]) for (const wheat of [0, 3]) {
    const save = farm([], { animals: [eating("chicken", 1), eating("chicken", 2), eating("duck", 3)], keep: { corn: keep }, feed: { corn: feed } });
    const stock = { corn, wheat };
    const told = millStatus(save, stock, NOW);
    runLivestock(save, { ...stock }, NOW, true, emptyLivestockWork(), 1);
    const trip = save.workers[0].trip;
    const label = JSON.stringify({ corn, keep, feed, wheat, told });
    assert.equal(told.code === "busy", trip?.task === "mill", label);
    if (trip) assert.match(told.text, trip.crop === "corn" ? /xay bắp/ : /xay lúa mì/, label);
  }
});
