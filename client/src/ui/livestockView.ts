// What the livestock panel says about the farm (pure: no DOM, no clock), on top of the rules in shared/src/livestock.ts.
import {
  LIVESTOCK_ANIMALS,
  LIVESTOCK_MILL_BATCH,
  LIVESTOCK_MILL_PRICE,
  LIVESTOCK_PIG,
  LIVESTOCK_PORTIONS_PER_CROP,
  LIVESTOCK_PRODUCTS,
  LIVESTOCK_STAGE_LABELS,
  LIVESTOCK_STAGE_LEVELS,
  LIVESTOCK_OLD_YIELD,
  LIVESTOCK_WORKER_MAX,
  getFarmCrop,
  getLivestockAnimal,
  getLivestockBarn,
  livestockBarnCount,
  livestockCareLimit,
  livestockNextPortions,
  livestockStage,
  type LivestockAnimal,
  type LivestockSave,
  type LivestockSpeciesDef,
  type LivestockStep,
  type LivestockWork,
  formatMoney,
  formatMoneyFull,
  formatPrice,
} from "@boba/shared";

/** Sale offers and what is missing: every digit. Listed prices use formatPrice. */
export const money = formatMoneyFull;
const lower = (text: string): string => text.toLocaleLowerCase("vi");

/** "3 giây", "4 phút", "1 giờ 20 phút". */
export function duration(ms: number): string {
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  if (seconds < 60) return `${seconds} giây`;
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return `${minutes} phút`;
  return `${Math.floor(minutes / 60)} giờ${minutes % 60 ? ` ${minutes % 60} phút` : ""}`;
}

/** Growth inside the level, 0..1, counting the meal being eaten (a young animal levels up with every meal). */
export function growth(a: LivestockAnimal, now: number): number {
  if (a.level >= LIVESTOCK_STAGE_LEVELS.old) return 1;
  const def = getLivestockAnimal(a.species)!;
  const eaten = a.eatUntil ? 1 - (a.eatUntil - now) / (def.mealSeconds * 1000) : 0;
  const meals = a.level < LIVESTOCK_STAGE_LEVELS.adult ? 1 : def.mealsPerLevel;
  return Math.min(1, (a.meals + Math.min(1, Math.max(0, eaten))) / meals);
}

export const animalName = (a: Pick<LivestockAnimal, "id" | "species">): string => `${getLivestockAnimal(a.species)!.name} #${a.id}`;

export const stageText = (a: LivestockAnimal): string =>
  LIVESTOCK_STAGE_LABELS[livestockStage(a.level)] + (a.species === "pig" ? ` · ${a.kg} kg` : "");

/** Fed or hungry, and what waits for a worker. `caredFor` = one of the animals the workers can look after. */
export function statusText(a: LivestockAnimal, now: number, caredFor: boolean): string {
  const parts = [a.eatUntil ? `No, ${a.eatUntil > now ? `ăn tiếp sau ${duration(a.eatUntil - now)}` : "sắp ăn tiếp"}` : caredFor ? "Đói, chờ cám" : "Đói, chưa có ai lo"];
  const product = LIVESTOCK_PRODUCTS.find((p) => p.id === getLivestockAnimal(a.species)!.product)!;
  if (a.ready) parts.push(`${a.ready} ${lower(product.name)} chờ thu`);
  if (a.petUntil > now) parts.push("vừa được vuốt ve, giá +5%");
  return parts.join(" · ");
}

/** Advice on selling, "" while there is nothing to decide. */
export function sellHint(a: LivestockAnimal): string {
  const stage = livestockStage(a.level);
  const { gives, of } = LIVESTOCK_OLD_YIELD;
  if (a.species === "pig") {
    const kept = stage === "old" ? `Đã già. Giữ thì còn đào nấm (${gives}/${of}). ` : "";
    if (stage !== "adult" && stage !== "old") return "";
    if (a.kg < 100) return "Bán lời nhất lúc 100 đến 120 kg";
    if (a.kg <= LIVESTOCK_PIG.fullPriceKg) return `${kept}Đang đúng tầm bán lời nhất`;
    return `${kept}Quá ${LIVESTOCK_PIG.fullPriceKg} kg mỗi kg chỉ thêm ${formatPrice(LIVESTOCK_PIG.extraPricePerKg)}: bán rồi nuôi con mới lời hơn`;
  }
  return stage === "old" ? `Đã già. Bán rồi nuôi con mới lời hơn một chút; giữ thì vẫn cho sản phẩm (${gives}/${of}), không phải làm gì` : "";
}

/** Why this young can't be bought now, "" = it can. */
export function animalBlock(save: LivestockSave, def: LivestockSpeciesDef, wallet: number): string {
  const barn = getLivestockBarn(def.barn)!;
  if (!save.barns.includes(barn.id)) return `Cần ${lower(barn.name)} trước`;
  if (!save.workers.length) return "Cần thuê nhân viên trước";
  if (livestockBarnCount(save, barn.id) >= barn.capacity) return `${barn.name} đã đầy`;
  return shortOf(def.price, wallet);
}
export const shortOf = (price: number, wallet: number): string => (wallet < price ? `Còn thiếu ${money(price - wallet)}` : "");

/** Species that are out of feed with nothing on the way, from the last step of livestockSteps. */
export const outOfFeed = (steps: readonly LivestockStep[]): LivestockSpeciesDef[] => {
  const crops = new Set(steps.flatMap((s) => s.alerts.flatMap((a) => (a.crop ? [a.crop] : []))));
  return LIVESTOCK_ANIMALS.filter((def) => crops.has(def.crop));
};

export const MILL_NAME = "Máy xay cám";
/** The host's way to the mill, on everything that leads to buying it. */
export const millOffer = (): string => `Mua máy xay cám ${formatPrice(LIVESTOCK_MILL_PRICE)}`;
const NO_MILL = "Chưa có máy xay cám";
const HOST_BUYS = "chủ trại mua được";

/** What a step lacks; several crops at once are told together instead of one sentence each. `host` = the reader can buy. */
export function alertText(alerts: LivestockStep["alerts"], host: boolean): string {
  const eaters = (list: LivestockStep["alerts"]) => LIVESTOCK_ANIMALS.filter((def) => list.some((a) => a.crop === def.crop)).map((def) => lower(def.name)).join(", ");
  const gone = alerts.filter((a) => a.code === "no_crop");
  const kept = alerts.filter((a) => a.code === "crop_kept");
  return [
    ...alerts.filter((a) => !a.crop).map((a) => (a.code !== "no_mill" ? a.text : host ? `${NO_MILL}, nông sản chưa thành cám được` : `${NO_MILL}, chỉ ${HOST_BUYS}`)),
    ...(gone.length > 1 ? [`Hết nông sản làm cám cho ${eaters(gone)}`] : gone.map((a) => a.text)),
    ...(kept.length > 1 ? [`Nông sản cho ${eaters(kept)} đang bị giữ lại hết, hạ mức giữ`] : kept.map((a) => a.text)),
  ].join(". ");
}

/** The same for the one line of a phone: a few words, the place it leads to tells the rest. */
export function shortAlert(alerts: LivestockStep["alerts"], host: boolean): string {
  const has = (code: string) => alerts.some((a) => a.code === code);
  if (has("no_mill")) return host ? millOffer() : `${NO_MILL}, ${HOST_BUYS}`;
  if (has("too_few_workers")) return "Thiếu nhân viên";
  const eaters = (code: string) => LIVESTOCK_ANIMALS.filter((def) => alerts.some((a) => a.code === code && a.crop === def.crop)).map((def) => lower(def.name)).join(", ");
  if (has("no_crop")) return `Hết cám: ${eaters("no_crop")}`;
  if (has("crop_kept")) return `Giữ nhiều quá: ${eaters("crop_kept")}`;
  return alertText(alerts, host);
}

export type MillCode = "none" | "grinding" | "coming" | "no_worker" | "no_animal" | "no_crop" | "crop_kept" | "enough" | "busy";
export interface MillStatus {
  code: MillCode;
  /** What the mill does, or why it rests. */
  text: string;
  /** What the host can do about it, "" = nothing. */
  todo: string;
  /** Milliseconds until the batch is ready (only while grinding). */
  left?: number;
}

/**
 * What the feed mill is doing. The reasons to rest follow the mill part of `nextTrip` in shared/src/livestock.ts:
 * only animals that are looked after count, feed for two rounds of meals is enough, and a part batch is only ground
 * when the feed does not cover the next round.
 */
export function millStatus(save: LivestockSave, vegetables: Record<string, number>, now: number): MillStatus {
  const { mill, workers, animals: herd } = save;
  const cropName = (crop: string) => lower(getFarmCrop(crop)?.name ?? "nông sản");
  if (!mill) return { code: "none", text: NO_MILL, todo: millOffer() };
  if (mill.endsAt) {
    const left = Math.max(0, mill.endsAt - now);
    const text = `Đang xay ${mill.count} ${cropName(mill.crop)} thành ${mill.count * LIVESTOCK_PORTIONS_PER_CROP} phần cám, ${left ? `còn ${duration(left)}` : "sắp xong"}`;
    return { code: "grinding", text, todo: "", left };
  }
  const carrier = workers.find((w) => w.trip && !w.trip.done && w.trip.task === "mill");
  if (carrier) return { code: "coming", text: `Nhân viên đang mang ${cropName(carrier.trip!.crop ?? "")} tới máy`, todo: "" };
  if (!workers.length) return { code: "no_worker", text: "Đang nghỉ: chưa có nhân viên để xay", todo: "Thuê nhân viên ở Cửa hàng" };
  if (!herd.length) return { code: "no_animal", text: "Đang nghỉ: chưa có con vật nào cần cám", todo: "Mua con giống ở Cửa hàng" };

  const cared = herd.slice(0, livestockCareLimit(save));
  const low = LIVESTOCK_ANIMALS.flatMap((def) => {
    // The portions of a hungry animal are those of its size now, which is what the rule counts.
    const need = cared.filter((a) => a.species === def.id).reduce((sum, a) => sum + livestockNextPortions({ ...a, eatUntil: 0 }), 0);
    const rounds = need ? (save.feed[def.crop] ?? 0) / need : Infinity;
    if (rounds >= 2) return [];
    const stock = vegetables[def.crop] ?? 0;
    return [{ def, rounds, stock, ready: stock - (save.keep[def.crop] ?? 0) >= (rounds < 1 ? 1 : LIVESTOCK_MILL_BATCH) }];
  });
  const next = low.filter((l) => l.ready).sort((a, b) => a.rounds - b.rounds)[0];
  if (next) return { code: "busy", text: `Đang nghỉ: nhân viên bận việc khác, xong sẽ tới xay ${cropName(next.def.crop)}`, todo: "" };

  const short = low.filter((l) => l.rounds < 1);
  const names = (list: typeof low) => list.map(({ def }) => cropName(def.crop)).join(", ");
  const eaters = (list: typeof low) => list.map(({ def }) => `${cropName(def.crop)} cho ${lower(def.name)}`).join(", ");
  const gone = short.filter((l) => !l.stock);
  const kept = short.filter((l) => l.stock);
  if (short.length) {
    return {
      code: gone.length ? "no_crop" : "crop_kept",
      text: `Đang nghỉ: ${[...(gone.length ? [`thiếu ${eaters(gone)}`] : []), ...(kept.length ? [`đang giữ lại hết ${eaters(kept)}`] : [])].join("; ")}`,
      todo: [...(gone.length ? [`Trồng ${names(gone)} ở vườn rồi thu hoạch`] : []), ...(kept.length ? [`Hạ mức giữ lại của ${names(kept)}`] : [])].join(". "),
    };
  }
  return {
    code: "enough",
    text: low.length
      ? `Đang nghỉ: đã đủ cám cho bữa tới. Xay thêm khi kho dư từ ${LIVESTOCK_MILL_BATCH} ${low.map(({ def }) => cropName(def.crop)).join(" hoặc ")}`
      : "Đang nghỉ: đã đủ cám, vơi bớt sẽ tự xay tiếp",
    todo: "",
  };
}

/** Crops in the garden's warehouse that the farm's animals eat. */
export function feedCropsInStore(species: Iterable<string>, vegetables: (crop: string) => number): { crop: string; count: number; def: LivestockSpeciesDef }[] {
  const owned = new Set(species);
  return LIVESTOCK_ANIMALS.filter((def) => owned.has(def.id) && vegetables(def.crop) > 0).map((def) => ({ crop: def.crop, count: vegetables(def.crop), def }));
}
/** The garden's warning before selling everything, "" = no animal needs any of it. */
export function sellAllWarning(needed: ReturnType<typeof feedCropsInStore>): string {
  if (!needed.length) return "";
  const crops = needed.map(({ crop, count }) => `${count} ${lower(getFarmCrop(crop)!.name)}`).join(", ");
  return `⚠️ Trong kho có ${crops} để làm cám cho ${needed.map(({ def }) => lower(def.name)).join(", ")}. Bán hết là bán cả phần này.`;
}

const countList = (counts: Record<string, number>, nameOf: (id: string) => string | undefined): string =>
  Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .map(([id, n]) => `${n} ${lower(nameOf(id) ?? id)}`)
    .join(", ");
const animals = (counts: Record<string, number>): string => countList(counts, (id) => getLivestockAnimal(id)?.name);
const products = (counts: Record<string, number>): string => countList(counts, (id) => LIVESTOCK_PRODUCTS.find((p) => p.id === id)?.name);
const crops = (counts: Record<string, number>): string => countList(counts, (id) => getFarmCrop(id)?.name);
const any = (counts: Record<string, number>): boolean => Object.keys(counts).length > 0;

/** The workers' news, one line per kind; `host` = the reader is the one who got the EXP. */
export function workLines(work: LivestockWork, host: boolean): string[] {
  return [
    ...(any(work.collected) ? [`🧺 Thu ${products(work.collected)}, đáng ${formatMoney(work.value)}`] : []),
    ...(work.exp ? [`✨ +${work.exp.toLocaleString("vi-VN")} EXP${host ? "" : " cho chủ trại"}`] : []),
    ...(any(work.milled) ? [`⚙️ Xay cám từ ${crops(work.milled)}`] : []),
    ...(any(work.grownUp) ? [`🌱 Đã lớn: ${animals(work.grownUp)}`] : []),
    ...(any(work.grownOld) ? [`👵 Đã già: ${animals(work.grownOld)}`] : []),
  ];
}
/** The same for the running log: EXP first, on one line. */
export const workLine = (work: LivestockWork, host: boolean): string => {
  const parts = [
    ...(any(work.collected) ? [`thu ${products(work.collected)}`] : []),
    ...(any(work.milled) ? [`xay ${crops(work.milled)}`] : []),
    ...(any(work.grownUp) ? [`${animals(work.grownUp)} đã lớn`] : []),
    ...(any(work.grownOld) ? [`${animals(work.grownOld)} đã già`] : []),
  ].join(", ");
  return work.exp ? `+${work.exp} EXP${host ? "" : " cho chủ"} · ${parts}` : `Vừa ${parts}`;
};

export const careText = (save: LivestockSave): string =>
  save.workers.length ? `Lo được ${livestockCareLimit(save)} con, đang có ${save.animals.length}` : `Thuê tối đa ${LIVESTOCK_WORKER_MAX} người`;
