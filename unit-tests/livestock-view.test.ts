import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyLivestockSave, emptyLivestockWork, getLivestockAnimal, livestockSteps, type LivestockAnimal, type LivestockSpecies } from "../shared/src/index.ts";
import { alertText, animalBlock, duration, feedCropsInStore, growth, outOfFeed, sellAllWarning, sellHint, shortAlert, statusText, workLine, workLines } from "../client/src/ui/livestockView.ts";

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
  assert.equal(alertText([no("corn")]), "Hết corn");
  assert.equal(alertText([{ code: "no_mill", text: "Chưa có máy xay" }, no("corn"), no("carrot")]), "Chưa có máy xay. Hết nông sản làm cám cho gà, dê");
});

test("the one line of a phone says the most urgent thing in a few words", () => {
  const crop = (code: "no_crop" | "crop_kept", id: string) => ({ code, crop: id, text: id });
  assert.equal(shortAlert([crop("no_crop", "corn"), crop("crop_kept", "carrot"), crop("no_crop", "sugarcane")]), "Hết cám: gà, bò");
  assert.equal(shortAlert([crop("crop_kept", "carrot")]), "Giữ nhiều quá: dê");
  assert.equal(shortAlert([{ code: "no_mill", text: "" }, crop("no_crop", "corn")]), "Chưa có máy xay");
  assert.equal(shortAlert([{ code: "too_few_workers", text: "" }]), "Thiếu nhân viên");
});
