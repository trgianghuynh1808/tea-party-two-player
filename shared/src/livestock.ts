// The livestock farm: catalog, balancing numbers, actions, save parsing and the simulation (pure, no clock, no rng).
// Hired workers do all the work: they grind harvested crops into feed, feed the animals and collect what they give.
// The farm shares one timeline with the garden (see advanceFarmAndLivestock in server/src/shop/Farm.ts), because it
// lives on the garden's harvest. Ids are saved in shop files: keep existing ones when editing.

import { getFarmCrop } from "./farm.js";
import { formatMoneyFull } from "./money.js";
import { scaled } from "./pricing.js";

// ---------------------------------------------------------------- Catalog and balance (the one place to tune)

export type LivestockSpecies = "chicken" | "duck" | "goat" | "sheep" | "pig" | "cow";
export type LivestockBarnId = "coop" | "pen" | "sty" | "cowshed";
export type LivestockProductId = "egg" | "duck_egg" | "goat_milk" | "wool" | "truffle" | "cow_milk";
/** Baby, teen, adult (gives products), old (gives a little less). */
export type LivestockStage = "baby" | "teen" | "adult" | "old";

export interface LivestockBarnDef {
  id: LivestockBarnId;
  name: string;
  price: number;
  capacity: number;
}

export const LIVESTOCK_BARNS: readonly LivestockBarnDef[] = [
  { id: "coop", name: "Chuồng gà vịt", price: scaled(100), capacity: 10 },
  { id: "pen", name: "Chuồng dê cừu", price: scaled(250), capacity: 6 },
  { id: "sty", name: "Chuồng heo", price: scaled(300), capacity: 4 },
  { id: "cowshed", name: "Chuồng bò", price: scaled(400), capacity: 4 },
];

export interface LivestockProductDef {
  id: LivestockProductId;
  name: string;
  /** Sell price of one at the first adult level (earnings: never scaled). */
  price: number;
  /** EXP the owner gets when a worker collects one. */
  exp: number;
}

export const LIVESTOCK_PRODUCTS: readonly LivestockProductDef[] = [
  { id: "egg", name: "Trứng gà", price: 28, exp: 6 },
  { id: "duck_egg", name: "Trứng vịt", price: 37, exp: 8 },
  { id: "goat_milk", name: "Sữa dê", price: 60, exp: 12 },
  { id: "wool", name: "Len", price: 83, exp: 16 },
  { id: "truffle", name: "Nấm truffle", price: 60, exp: 12 },
  { id: "cow_milk", name: "Sữa bò", price: 146, exp: 26 },
];

export interface LivestockSpeciesDef {
  id: LivestockSpecies;
  name: string;
  barn: LivestockBarnId;
  /** The only crop (FARM_CROPS id) its feed is ground from. */
  crop: string;
  /** Price of a baby. */
  price: number;
  /** How long one meal lasts. */
  mealSeconds: number;
  /** Meals per level while adult. */
  mealsPerLevel: number;
  product: LivestockProductId;
  /** Adult meals per product. */
  mealsPerProduct: number;
  /** The product's price rises with the animal's level. */
  levelBonus: boolean;
  /** Sale price when just grown up and when old; absent for pigs, which sell by weight. */
  meat?: { adult: number; old: number };
}

export const LIVESTOCK_ANIMALS: readonly LivestockSpeciesDef[] = [
  { id: "chicken", name: "Gà", barn: "coop", crop: "corn", price: scaled(10), mealSeconds: 240, mealsPerLevel: 6, product: "egg", mealsPerProduct: 1, levelBonus: true, meat: { adult: 160, old: 200 } },
  { id: "duck", name: "Vịt", barn: "coop", crop: "wheat", price: scaled(15), mealSeconds: 300, mealsPerLevel: 6, product: "duck_egg", mealsPerProduct: 1, levelBonus: true, meat: { adult: 230, old: 290 } },
  { id: "goat", name: "Dê", barn: "pen", crop: "carrot", price: scaled(40), mealSeconds: 480, mealsPerLevel: 5, product: "goat_milk", mealsPerProduct: 1, levelBonus: true, meat: { adult: 560, old: 700 } },
  { id: "sheep", name: "Cừu", barn: "pen", crop: "lettuce", price: scaled(50), mealSeconds: 600, mealsPerLevel: 5, product: "wool", mealsPerProduct: 1, levelBonus: true, meat: { adult: 700, old: 880 } },
  { id: "pig", name: "Heo", barn: "sty", crop: "potato", price: scaled(40), mealSeconds: 480, mealsPerLevel: 4, product: "truffle", mealsPerProduct: 3, levelBonus: false },
  { id: "cow", name: "Bò", barn: "cowshed", crop: "sugarcane", price: scaled(100), mealSeconds: 600, mealsPerLevel: 6, product: "cow_milk", mealsPerProduct: 1, levelBonus: true, meat: { adult: 1350, old: 1650 } },
];

/** First level of each stage. Levels come from meals eaten, never from time: a hungry animal just stands still. */
export const LIVESTOCK_STAGE_LEVELS = { baby: 1, teen: 4, adult: 7, old: 15 } as const;
export const LIVESTOCK_MAX_LEVEL = LIVESTOCK_STAGE_LEVELS.old;
export const LIVESTOCK_STAGE_LABELS: Record<LivestockStage, string> = { baby: "Con non", teen: "Choai", adult: "Trưởng thành", old: "Già" };
/** Feed portions of one meal. */
export const LIVESTOCK_MEAL_PORTIONS: Record<LivestockStage, number> = { baby: 1, teen: 2, adult: 3, old: 3 };
/** Price added to a product per adult level above the first. */
export const LIVESTOCK_LEVEL_BONUS = 0.02;
/** Old animals give this many products where an adult gives OLD_YIELD.of. */
export const LIVESTOCK_OLD_YIELD = { gives: 4, of: 5 } as const;
/** A petted animal's products are worth this much more for a while; petting again only restarts the time. */
export const LIVESTOCK_PET_BONUS = 0.05;
export const LIVESTOCK_PET_SECONDS = 3600;
/** Share of the paid price given back for an animal that has not grown up. */
export const LIVESTOCK_RETURN_RATIO = 0.5;

/** Pigs: kg at purchase, kg per meal, and the price per kg (less above fullPriceKg). */
export const LIVESTOCK_PIG = {
  startKg: 10,
  maxKg: 150,
  babyGain: 5,
  teenGain: 8,
  /** Adult gain per meal while under `below` kg. */
  adultGains: [{ below: 100, gain: 6 }, { below: 120, gain: 4 }, { below: Infinity, gain: 2 }],
  pricePerKg: 20,
  fullPriceKg: 120,
  extraPricePerKg: 8,
  /** Portions per meal once at maxKg. */
  fullPortions: 2,
} as const;

/** The feed mill: one crop at a time. */
export const LIVESTOCK_MILL_PRICE = scaled(150);
export const LIVESTOCK_MILL_BATCH = 10;
export const LIVESTOCK_PORTIONS_PER_CROP = 6;
export const LIVESTOCK_MILL_SECONDS = 20;

export const LIVESTOCK_WORKER_PRICE = scaled(150);
export const LIVESTOCK_WORKER_MAX = 3;
export const LIVESTOCK_ANIMALS_PER_WORKER = 8;
/** A new worker starts after this long. */
export const LIVESTOCK_WORKER_START_SECONDS = 3;
export const LIVESTOCK_WORKER_WALK_SECONDS = 4;
export const LIVESTOCK_WORKER_REST_SECONDS = 2;

export type LivestockTask = "feed" | "mill" | "collect" | "weigh" | "sweep";
/** What the worker holds. */
export type LivestockTool = "crate" | "feed_bag" | "basket" | "milk_pail" | "shears" | "scale" | "broom";
export const LIVESTOCK_TASK_LABELS: Record<LivestockTask, string> = { feed: "Cho ăn", mill: "Xay cám", collect: "Thu sản phẩm", weigh: "Cân heo", sweep: "Dọn chuồng" };
/** Seconds of work at the spot. */
export const LIVESTOCK_WORK_SECONDS: Record<LivestockTool, number> = { crate: LIVESTOCK_MILL_SECONDS, feed_bag: 2, basket: 2, milk_pail: 5, shears: 6, scale: 4, broom: 5 };
/** Pigs are weighed every this many meals. Only for show, like sweeping. */
export const LIVESTOCK_WEIGH_MEALS = 4;
/** A barn is swept after this many meals per place in it. */
export const LIVESTOCK_SWEEP_MEALS_PER_PLACE = 3;

/** Worker looks (the three people of the design sheet); all cost and work the same. */
export type LivestockWorkerLook = "braids" | "leaf_hat" | "pigtails";
export const LIVESTOCK_WORKER_LOOKS: readonly LivestockWorkerLook[] = ["braids", "leaf_hat", "pigtails"];
export const LIVESTOCK_WORKER_LOOK_LABELS: Record<LivestockWorkerLook, string> = { braids: "Tóc bím", leaf_hat: "Nón lá", pigtails: "Tóc buộc hai bên" };

/** Highest amount of a crop the player can keep out of the mill. */
export const LIVESTOCK_KEEP_MAX = 9999;
/**
 * Most simulated events per advance, so one catch-up never blocks the server for long. A full farm with
 * feed for a whole week needs two calls; what is left always continues on the next one.
 */
export const LIVESTOCK_MAX_EVENTS_PER_TICK = 100_000;

const byId = <T extends { id: string }>(list: readonly T[]): ReadonlyMap<string, T> => new Map(list.map((d) => [d.id, d]));
const SPECIES = byId(LIVESTOCK_ANIMALS);
const BARNS = byId(LIVESTOCK_BARNS);
const PRODUCTS = byId(LIVESTOCK_PRODUCTS);
export const getLivestockAnimal = (id: string | undefined): LivestockSpeciesDef | undefined => SPECIES.get(id ?? "");
export const getLivestockBarn = (id: string | undefined): LivestockBarnDef | undefined => BARNS.get(id ?? "");
export const getLivestockProduct = (id: string | undefined): LivestockProductDef | undefined => PRODUCTS.get(id ?? "");
/** The crops that can become feed, in catalog order. */
export const LIVESTOCK_FEED_CROPS: readonly string[] = LIVESTOCK_ANIMALS.map((s) => s.crop);

// ---------------------------------------------------------------- Save shape

/** One animal. All times are absolute unix ms. */
export interface LivestockAnimal {
  /** Stable, unique in this farm. */
  id: number;
  species: LivestockSpecies;
  /** 1..LIVESTOCK_MAX_LEVEL. */
  level: number;
  /** Meals eaten on this level. */
  meals: number;
  /** Pigs only (0 for the others). */
  kg: number;
  /** End of the meal being eaten; 0 = hungry, nothing happens until it is fed. */
  eatUntil: number;
  /** Portions waiting in the trough for the next meal (0 = empty). */
  trough: number;
  /** Progress to the next product, in steps of LIVESTOCK_OLD_YIELD. */
  progress: number;
  /** Products waiting for a worker, and what they will sell for. */
  ready: number;
  readyValue: number;
  /** The petting bonus lasts until here. */
  petUntil: number;
  /** Pigs: meals since the last weighing. */
  unweighed: number;
  /** What the player paid. */
  paid: number;
}

export interface LivestockTrip {
  task: LivestockTask;
  tool: LivestockTool;
  /** The animal (feed, collect, weigh). */
  animal?: number;
  /** The barn to sweep. */
  barn?: LivestockBarnId;
  /** What is carried: feed portions of this crop (feed) or the crop itself (mill). 0 once delivered. */
  crop?: string;
  carry: number;
  departAt: number;
  /** Arrives and does the task. */
  workAt: number;
  /** Turns back home. */
  doneAt: number;
  returnAt: number;
  /** The task is done; the trip stays for drawing until the next one replaces it. */
  done: boolean;
}

export interface LivestockWorker {
  look: LivestockWorkerLook;
  /** Can take the next job from here on. */
  freeAt: number;
  trip?: LivestockTrip;
}

export interface LivestockSave {
  version: 1;
  barns: LivestockBarnId[];
  /** Meals eaten in each barn since it was last swept. */
  dirt: Partial<Record<LivestockBarnId, number>>;
  /** In buying order: the first LIVESTOCK_ANIMALS_PER_WORKER per worker are looked after. */
  animals: LivestockAnimal[];
  nextId: number;
  workers: LivestockWorker[];
  /** null = not bought; `endsAt` 0 = idle, else it is grinding `count` of `crop`. */
  mill: { crop: string; count: number; endsAt: number } | null;
  /** Portions of feed by crop. */
  feed: Record<string, number>;
  /** Crops the mill must leave in the warehouse. */
  keep: Record<string, number>;
  /** Collected products waiting to be sold: how many, and their total price. */
  products: Partial<Record<LivestockProductId, { count: number; value: number }>>;
  /** Simulated up to here. */
  processedAt: number;
  /** Parts written by a newer version of the game: kept untouched and written back. */
  unknown?: { fields: Record<string, unknown>; animals: unknown[]; barns: unknown[] };
}

export const emptyLivestockSave = (now = 0): LivestockSave => ({
  version: 1,
  barns: [],
  dirt: {},
  animals: [],
  nextId: 1,
  workers: [],
  mill: null,
  feed: {},
  keep: {},
  products: {},
  processedAt: now,
});

// ---------------------------------------------------------------- Rules

export const livestockStage = (level: number): LivestockStage =>
  level >= LIVESTOCK_STAGE_LEVELS.old ? "old" : level >= LIVESTOCK_STAGE_LEVELS.adult ? "adult" : level >= LIVESTOCK_STAGE_LEVELS.teen ? "teen" : "baby";

const mealsForLevel = (def: LivestockSpeciesDef, level: number): number => (level < LIVESTOCK_STAGE_LEVELS.adult ? 1 : def.mealsPerLevel);

/** Portions of one meal at this size. */
const portionsAt = (species: LivestockSpecies, level: number, kg: number): number =>
  species === "pig" && kg >= LIVESTOCK_PIG.maxKg ? LIVESTOCK_PIG.fullPortions : LIVESTOCK_MEAL_PORTIONS[livestockStage(level)];

const kgAfterMeal = (level: number, kg: number): number => {
  const stage = livestockStage(level);
  const gain =
    stage === "baby" ? LIVESTOCK_PIG.babyGain
    : stage === "teen" ? LIVESTOCK_PIG.teenGain
    : LIVESTOCK_PIG.adultGains.find((g) => kg < g.below)!.gain;
  return Math.min(LIVESTOCK_PIG.maxKg, kg + gain);
};

const levelsUp = (def: LivestockSpeciesDef, a: LivestockAnimal): boolean => a.level < LIVESTOCK_MAX_LEVEL && a.meals + 1 >= mealsForLevel(def, a.level);

/** Portions the next meal takes (the one after the meal being eaten). */
export function livestockNextPortions(a: LivestockAnimal): number {
  if (!a.eatUntil) return portionsAt(a.species, a.level, a.kg);
  const level = a.level + (levelsUp(SPECIES.get(a.species)!, a) ? 1 : 0);
  return portionsAt(a.species, level, a.species === "pig" ? kgAfterMeal(a.level, a.kg) : a.kg);
}

/** Growth inside the current level, 0..1 (1 at the last level). */
export const livestockLevelProgress = (a: LivestockAnimal): number =>
  a.level >= LIVESTOCK_MAX_LEVEL ? 1 : Math.min(1, a.meals / mealsForLevel(SPECIES.get(a.species)!, a.level));

/** What one product of this animal sells for when made at `at`. */
export function livestockProductValue(a: LivestockAnimal, at: number): number {
  const def = SPECIES.get(a.species)!;
  // Old animals keep the price of the last adult level.
  const steps = def.levelBonus ? Math.max(0, Math.min(a.level, LIVESTOCK_MAX_LEVEL - 1) - LIVESTOCK_STAGE_LEVELS.adult) : 0;
  return Math.round(PRODUCTS.get(def.product)!.price * (1 + LIVESTOCK_LEVEL_BONUS * steps) * (a.petUntil > at ? 1 + LIVESTOCK_PET_BONUS : 1));
}

export const livestockPigPrice = (kg: number): number =>
  Math.min(kg, LIVESTOCK_PIG.fullPriceKg) * LIVESTOCK_PIG.pricePerKg + Math.max(0, kg - LIVESTOCK_PIG.fullPriceKg) * LIVESTOCK_PIG.extraPricePerKg;

/** What selling this animal pays now: "return" gives back part of the price of one not grown up, "meat" is a real sale. */
export function livestockSalePrice(a: LivestockAnimal): { price: number; kind: "return" | "meat" } {
  if (a.level < LIVESTOCK_STAGE_LEVELS.adult) return { price: Math.floor(a.paid * LIVESTOCK_RETURN_RATIO), kind: "return" };
  const meat = SPECIES.get(a.species)!.meat;
  if (!meat) return { price: livestockPigPrice(a.kg), kind: "meat" };
  const grown = (a.level - LIVESTOCK_STAGE_LEVELS.adult) / (LIVESTOCK_STAGE_LEVELS.old - LIVESTOCK_STAGE_LEVELS.adult);
  return { price: Math.round(meat.adult + (meat.old - meat.adult) * grown), kind: "meat" };
}

/** How many animals the workers can look after. */
export const livestockCareLimit = (save: LivestockSave): number => save.workers.length * LIVESTOCK_ANIMALS_PER_WORKER;
export const livestockBarnCount = (save: LivestockSave, barn: LivestockBarnId): number =>
  save.animals.filter((a) => SPECIES.get(a.species)!.barn === barn).length;
export const livestockProductsValue = (save: LivestockSave): number =>
  Object.values(save.products).reduce((sum, p) => sum + p.value, 0);

const add = (counts: Record<string, number>, key: string, n: number): void => {
  counts[key] = (counts[key] ?? 0) + n;
};

// ---------------------------------------------------------------- Actions

export type LivestockAction =
  | { action: "buy_barn"; barn: LivestockBarnId }
  | { action: "hire_worker"; look: LivestockWorkerLook }
  | { action: "buy_animal"; species: LivestockSpecies; count: number }
  | { action: "buy_mill" }
  | { action: "set_keep"; crop: string; amount: number }
  | { action: "sell_products" }
  | { action: "sell_animal"; id: number }
  | { action: "pet"; id: number };

const isInt = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

/** Narrow an untrusted payload to a valid action. */
export function parseLivestockAction(payload: unknown): LivestockAction | undefined {
  if (!isRecord(payload)) return undefined;
  const p = payload;
  switch (p.action) {
    case "buy_barn": {
      const barn = LIVESTOCK_BARNS.find((b) => b.id === p.barn);
      return barn && { action: "buy_barn", barn: barn.id };
    }
    case "hire_worker": {
      const look = LIVESTOCK_WORKER_LOOKS.find((l) => l === p.look);
      return look && { action: "hire_worker", look };
    }
    case "buy_animal": {
      const def = LIVESTOCK_ANIMALS.find((s) => s.id === p.species);
      return def && isInt(p.count, 1, BARNS.get(def.barn)!.capacity) ? { action: "buy_animal", species: def.id, count: p.count } : undefined;
    }
    case "set_keep":
      return typeof p.crop === "string" && LIVESTOCK_FEED_CROPS.includes(p.crop) && isInt(p.amount, 0, LIVESTOCK_KEEP_MAX)
        ? { action: "set_keep", crop: p.crop, amount: p.amount }
        : undefined;
    case "buy_mill":
    case "sell_products":
      return { action: p.action };
    case "sell_animal":
    case "pet":
      return isInt(p.id, 1, Number.MAX_SAFE_INTEGER) ? { action: p.action, id: p.id } : undefined;
    default:
      return undefined;
  }
}

export type LivestockActionResult =
  | {
      ok: true;
      /** The wallet after the action. */
      money: number;
      message?: string;
      /** Money that counts as earned (sales, not the refund of a young animal). */
      earned?: number;
      /** EXP of products picked up on the way (selling an animal that still had some). */
      exp?: number;
      /** The animal that just left, for the truck. */
      sold?: { id: number; species: LivestockSpecies; level: number; kg: number; price: number };
    }
  | { ok: false; reason: string };

const crowded = (save: LivestockSave): string =>
  save.workers.length < LIVESTOCK_WORKER_MAX
    ? `Nhân viên lo hết ${livestockCareLimit(save)} con rồi, thuê thêm`
    : `Nhân viên chỉ lo được ${livestockCareLimit(save)} con`;

/**
 * Apply one action at `now`. Everything is checked before anything changes, so a refused action leaves the save and
 * the wallet untouched. The farm must have caught up first (advanceFarmAndLivestock): nothing is bought in the past.
 */
export function applyLivestockAction(
  save: LivestockSave,
  action: LivestockAction,
  now: number,
  ctx: { money: number; isHost: boolean },
): LivestockActionResult {
  const fail = (reason: string): LivestockActionResult => ({ ok: false, reason });
  if (action.action !== "pet" && !ctx.isHost) return fail("Chỉ chủ trại mới được làm việc này");
  if (save.processedAt < now) return fail("Trại đang cập nhật, thử lại sau giây lát");
  const { money } = ctx;
  switch (action.action) {
    case "buy_barn": {
      const barn = BARNS.get(action.barn);
      if (!barn) return fail("Không có loại chuồng này");
      if (save.barns.includes(barn.id)) return fail(`Đã có ${barn.name.toLocaleLowerCase("vi")} rồi`);
      if (money < barn.price) return fail("Không đủ tiền");
      save.barns.push(barn.id);
      return { ok: true, money: money - barn.price };
    }
    case "hire_worker": {
      if (!LIVESTOCK_WORKER_LOOKS.includes(action.look)) return fail("Không có nhân viên này");
      if (save.workers.length >= LIVESTOCK_WORKER_MAX) return fail(`Đã đủ ${LIVESTOCK_WORKER_MAX} nhân viên`);
      if (money < LIVESTOCK_WORKER_PRICE) return fail("Không đủ tiền");
      save.workers.push({ look: action.look, freeAt: now + LIVESTOCK_WORKER_START_SECONDS * 1000 });
      return { ok: true, money: money - LIVESTOCK_WORKER_PRICE };
    }
    case "buy_animal": {
      const def = SPECIES.get(action.species);
      if (!def) return fail("Không có con giống này");
      const barn = BARNS.get(def.barn)!;
      if (!isInt(action.count, 1, barn.capacity)) return fail("Số lượng không hợp lệ");
      if (!save.barns.includes(barn.id)) return fail(`Hãy mua ${barn.name.toLocaleLowerCase("vi")} trước`);
      if (!save.workers.length) return fail("Hãy thuê nhân viên trước, không thì không ai cho ăn");
      const room = barn.capacity - livestockBarnCount(save, barn.id);
      if (room <= 0) return fail(`${barn.name} đã đầy`);
      if (action.count > room) return fail(`${barn.name} chỉ còn chỗ cho ${room} con`);
      const total = def.price * action.count;
      if (money < total) return fail("Không đủ tiền");
      for (let i = 0; i < action.count; i++) {
        save.animals.push({
          id: save.nextId++, species: def.id, level: 1, meals: 0, kg: def.id === "pig" ? LIVESTOCK_PIG.startKg : 0,
          eatUntil: 0, trough: 0, progress: 0, ready: 0, readyValue: 0, petUntil: 0, unweighed: 0, paid: def.price,
        });
      }
      return { ok: true, money: money - total, ...(save.animals.length > livestockCareLimit(save) ? { message: crowded(save) } : {}) };
    }
    case "buy_mill":
      if (save.mill) return fail("Đã có máy xay rồi");
      if (money < LIVESTOCK_MILL_PRICE) return fail("Không đủ tiền");
      save.mill = { crop: "", count: 0, endsAt: 0 };
      return { ok: true, money: money - LIVESTOCK_MILL_PRICE };
    case "set_keep":
      if (!LIVESTOCK_FEED_CROPS.includes(action.crop)) return fail("Nông sản này không dùng làm cám");
      if (!isInt(action.amount, 0, LIVESTOCK_KEEP_MAX)) return fail("Mức giữ lại không hợp lệ");
      if (action.amount) save.keep[action.crop] = action.amount;
      else delete save.keep[action.crop];
      return { ok: true, money };
    case "sell_products": {
      const total = livestockProductsValue(save);
      if (total <= 0) return fail("Chưa có sản phẩm nào để bán");
      save.products = {};
      return { ok: true, money: money + total, earned: total, message: `Đã bán hết sản phẩm: +${formatMoneyFull(total)}` };
    }
    case "sell_animal": {
      const index = save.animals.findIndex((a) => a.id === action.id);
      if (index < 0) return fail("Không tìm thấy con vật này");
      const [a] = save.animals.splice(index, 1);
      const { price, kind } = livestockSalePrice(a);
      // Nothing is lost: the full trough goes back to the store and waiting products are picked up.
      if (a.trough) add(save.feed, SPECIES.get(a.species)!.crop, a.trough);
      const exp = pickUp(save, a);
      return {
        ok: true, money: money + price, ...(kind === "meat" ? { earned: price } : {}), ...(exp ? { exp } : {}),
        message: kind === "meat" ? `Đã bán ${SPECIES.get(a.species)!.name.toLocaleLowerCase("vi")}: +${formatMoneyFull(price)}` : `Đã trả giống: +${formatMoneyFull(price)}`,
        sold: { id: a.id, species: a.species, level: a.level, kg: a.kg, price },
      };
    }
    case "pet": {
      const a = save.animals.find((one) => one.id === action.id);
      if (!a) return fail("Không tìm thấy con vật này");
      a.petUntil = now + LIVESTOCK_PET_SECONDS * 1000;
      return { ok: true, money };
    }
  }
}

/** Move an animal's waiting products to the store. Returns their EXP. */
function pickUp(save: LivestockSave, a: LivestockAnimal): number {
  if (!a.ready) return 0;
  const product = PRODUCTS.get(SPECIES.get(a.species)!.product)!;
  const stock = (save.products[product.id] ??= { count: 0, value: 0 });
  stock.count += a.ready;
  stock.value += a.readyValue;
  const exp = product.exp * a.ready;
  a.ready = 0;
  a.readyValue = 0;
  return exp;
}

// ---------------------------------------------------------------- Simulation

/** What happened during some span, for EXP and the "while you were away" summary. */
export interface LivestockWork {
  /** Product id -> how many were collected. */
  collected: Record<string, number>;
  /** What the collected products sell for. */
  value: number;
  exp: number;
  /** Crop id -> how many were taken from the garden's warehouse for the mill. */
  milled: Record<string, number>;
  /** Species -> how many grew up / became old. */
  grownUp: Record<string, number>;
  grownOld: Record<string, number>;
}

export const emptyLivestockWork = (): LivestockWork => ({ collected: {}, value: 0, exp: 0, milled: {}, grownUp: {}, grownOld: {} });

export const isLivestockWorkEmpty = (w: LivestockWork): boolean =>
  [w.collected, w.milled, w.grownUp, w.grownOld].every((counts) => !Object.keys(counts).length);

/** Add `more` to `into`. */
export function mergeLivestockWork(into: LivestockWork, more: LivestockWork): void {
  into.value += more.value;
  into.exp += more.exp;
  for (const field of ["collected", "milled", "grownUp", "grownOld"] as const) {
    for (const [id, n] of Object.entries(more[field])) add(into[field], id, n);
  }
}

/** Move the farm's whole clock by `ms`, as if it had been paused (its time marker was behind the garden's). */
export function shiftLivestock(save: LivestockSave, ms: number): void {
  save.processedAt += ms;
  if (save.mill?.endsAt) save.mill.endsAt += ms;
  for (const a of save.animals) {
    if (a.eatUntil) a.eatUntil += ms;
    if (a.petUntil) a.petUntil += ms;
  }
  for (const w of save.workers) {
    w.freeAt += ms;
    if (!w.trip) continue;
    for (const field of ["departAt", "workAt", "doneAt", "returnAt"] as const) w.trip[field] += ms;
  }
}

/**
 * Run every event before `until` (or up to it when `inclusive`), in time order, at most `budget` of them. Returns the
 * budget left: 0 = it stopped early. `processedAt` moves to each event, not to `until`: the caller sets it when done.
 *
 * There are no idle checks: a free worker leaves the moment there is a job, and jobs only appear with an event, a
 * harvest or a player's action. So one long run and many short ones give the same result, and an idle farm costs nothing.
 */
export function runLivestock(save: LivestockSave, vegetables: Record<string, number>, until: number, inclusive: boolean, work: LivestockWork, budget: number): number {
  const { animals, workers } = save;
  // The animal whose meal ends first; only looked up again after a meal ended or began.
  let eater: LivestockAnimal | undefined;
  let lookUp = true;
  needsStale = true;
  while (budget > 0) {
    // Same moment: mill, then animals, then arriving workers, then leaving ones; lowest index first.
    let at = save.mill?.endsAt || Infinity;
    let animal: LivestockAnimal | undefined;
    let arriving: LivestockWorker | undefined;
    if (lookUp) {
      eater = undefined;
      for (let i = 0; i < animals.length; i++) {
        const end = animals[i].eatUntil;
        if (end && (!eater || end < eater.eatUntil)) eater = animals[i];
      }
      lookUp = false;
    }
    if (eater && eater.eatUntil < at) {
      at = eater.eatUntil;
      animal = eater;
    }
    let idle: LivestockWorker | undefined;
    for (let i = 0; i < workers.length; i++) {
      const w = workers[i];
      if (!w.trip || w.trip.done) {
        if (!idle || w.freeAt < idle.freeAt) idle = w;
      } else if (w.trip.workAt < at) {
        at = w.trip.workAt;
        arriving = w;
      }
    }
    if (idle) {
      // Every free worker sees the same jobs, so the first one to be free speaks for all.
      const leaveAt = Math.max(idle.freeAt, save.processedAt);
      if (leaveAt < at && (inclusive ? leaveAt <= until : leaveAt < until)) {
        const trip = nextTrip(save, vegetables, leaveAt, work);
        if (trip) {
          idle.trip = trip;
          idle.freeAt = trip.returnAt + LIVESTOCK_WORKER_REST_SECONDS * 1000;
          save.processedAt = leaveAt;
          budget--;
          continue;
        }
      }
    }
    if (inclusive ? at > until : at >= until) return budget;
    lookUp = !!animal || arriving?.trip!.task === "feed";
    if (arriving) arrive(save, arriving.trip!, at, work);
    else if (animal) {
      finishMeal(save, animal, at, work);
      needsStale = true;
    }
    else finishBatch(save);
    save.processedAt = Math.max(save.processedAt, at);
    budget--;
  }
  return 0;
}

function finishBatch(save: LivestockSave): void {
  const mill = save.mill!;
  add(save.feed, mill.crop, mill.count * LIVESTOCK_PORTIONS_PER_CROP);
  save.mill = { crop: "", count: 0, endsAt: 0 };
}

function finishMeal(save: LivestockSave, a: LivestockAnimal, at: number, work: LivestockWork): void {
  const def = SPECIES.get(a.species)!;
  if (a.level >= LIVESTOCK_STAGE_LEVELS.adult) {
    a.progress += a.level >= LIVESTOCK_STAGE_LEVELS.old ? LIVESTOCK_OLD_YIELD.gives : LIVESTOCK_OLD_YIELD.of;
    const needed = LIVESTOCK_OLD_YIELD.of * def.mealsPerProduct;
    if (a.progress >= needed) {
      a.progress -= needed;
      a.ready++;
      a.readyValue += livestockProductValue(a, at);
    }
  }
  if (a.species === "pig") {
    a.kg = kgAfterMeal(a.level, a.kg);
    a.unweighed++;
  }
  if (levelsUp(def, a)) {
    a.level++;
    a.meals = 0;
    if (a.level === LIVESTOCK_STAGE_LEVELS.adult) add(work.grownUp, a.species, 1);
    if (a.level === LIVESTOCK_STAGE_LEVELS.old) add(work.grownOld, a.species, 1);
  } else if (a.level < LIVESTOCK_MAX_LEVEL) {
    a.meals++;
  }
  save.dirt[def.barn] = (save.dirt[def.barn] ?? 0) + 1;
  a.eatUntil = a.trough ? at + def.mealSeconds * 1000 : 0;
  a.trough = 0;
}

/** A worker reaches the spot. The animal may have been sold on the way: then the feed goes back to the store. */
function arrive(save: LivestockSave, trip: LivestockTrip, at: number, work: LivestockWork): void {
  trip.done = true;
  const animal = trip.animal === undefined ? undefined : save.animals.find((a) => a.id === trip.animal);
  switch (trip.task) {
    case "feed":
      if (!animal) add(save.feed, trip.crop!, trip.carry);
      else if (animal.eatUntil) animal.trough += trip.carry;
      else animal.eatUntil = at + SPECIES.get(animal.species)!.mealSeconds * 1000;
      trip.carry = 0;
      return;
    case "mill":
      save.mill = { crop: trip.crop!, count: trip.carry, endsAt: at + LIVESTOCK_MILL_SECONDS * 1000 };
      trip.carry = 0;
      return;
    case "collect": {
      if (!animal?.ready) return;
      const { product } = SPECIES.get(animal.species)!;
      add(work.collected, product, animal.ready);
      work.value += animal.readyValue;
      work.exp += pickUp(save, animal);
      return;
    }
    case "weigh":
      if (animal) animal.unweighed = 0;
      return;
    case "sweep":
      delete save.dirt[trip.barn!];
      return;
  }
}

const PRODUCT_TOOLS: Record<LivestockProductId, LivestockTool> = {
  egg: "basket", duck_egg: "basket", truffle: "basket", goat_milk: "milk_pail", cow_milk: "milk_pail", wool: "shears",
};

/** A trip with its milestones, which all follow from the departure and the tool. */
export const makeLivestockTrip = (task: LivestockTask, tool: LivestockTool, departAt: number, rest: Partial<LivestockTrip>): LivestockTrip => {
  const workAt = departAt + LIVESTOCK_WORKER_WALK_SECONDS * 1000;
  const doneAt = workAt + LIVESTOCK_WORK_SECONDS[tool] * 1000;
  return { task, tool, carry: 0, departAt, workAt, doneAt, returnAt: doneAt + LIVESTOCK_WORKER_WALK_SECONDS * 1000, done: false, ...rest };
};

/**
 * Portions one round of meals takes, by LIVESTOCK_ANIMALS order. Scratch space of one runLivestock call, only counted
 * again after a meal (animals grow), because counting on every event was the slowest part of a long catch-up.
 */
const roundNeeds = LIVESTOCK_ANIMALS.map(() => 0);
let needsStale = true;
const SPECIES_INDEX = Object.fromEntries(LIVESTOCK_ANIMALS.map((s, i) => [s.id, i])) as Record<LivestockSpecies, number>;

/** Somebody is on the way to this animal. (Not a closure in nextTrip: tsx makes those costly in a hot path.) */
function isTaken(workers: readonly LivestockWorker[], id: number): boolean {
  for (let i = 0; i < workers.length; i++) {
    const trip = workers[i].trip;
    if (trip && !trip.done && trip.animal === id) return true;
  }
  return false;
}

/**
 * The next job of a free worker, or undefined. What it carries leaves the store right here, so two workers never
 * count on the same feed. Order: hungry animals, empty troughs, the mill, products, weighing, sweeping.
 */
function nextTrip(save: LivestockSave, vegetables: Record<string, number>, at: number, work: LivestockWork): LivestockTrip | undefined {
  const { animals, workers, feed } = save;
  const cared = Math.min(animals.length, livestockCareLimit(save));
  let grinding = !save.mill || save.mill.endsAt > 0;
  for (const w of workers) if (w.trip && !w.trip.done && w.trip.task === "mill") grinding = true;

  let toFeed: LivestockAnimal | undefined;
  for (let i = 0; i < cared; i++) {
    const a = animals[i];
    if (a.trough || (toFeed && (a.eatUntil || !toFeed.eatUntil))) continue;
    const stock = feed[SPECIES.get(a.species)!.crop];
    if (stock && stock >= livestockNextPortions(a) && !isTaken(workers, a.id)) toFeed = a;
  }
  if (toFeed) {
    const { crop } = SPECIES.get(toFeed.species)!;
    const carry = livestockNextPortions(toFeed);
    feed[crop] -= carry;
    if (!feed[crop]) delete feed[crop];
    return makeLivestockTrip("feed", "feed_bag", at, { animal: toFeed.id, crop, carry });
  }

  if (!grinding) {
    if (needsStale) {
      roundNeeds.fill(0);
      for (let i = 0; i < cared; i++) roundNeeds[SPECIES_INDEX[animals[i].species]] += portionsAt(animals[i].species, animals[i].level, animals[i].kg);
      needsStale = false;
    }
    let best: string | undefined;
    let bestCount = 0;
    let bestRounds = 2; // enough feed for two rounds of meals: no need to grind more
    for (let i = 0; i < roundNeeds.length; i++) {
      if (!roundNeeds[i]) continue;
      const { crop } = LIVESTOCK_ANIMALS[i];
      const rounds = (feed[crop] ?? 0) / roundNeeds[i];
      if (rounds >= bestRounds) continue;
      const count = Math.min(LIVESTOCK_MILL_BATCH, (vegetables[crop] ?? 0) - (save.keep[crop] ?? 0));
      // A part batch only when the feed does not cover the next round.
      if (count < (rounds < 1 ? 1 : LIVESTOCK_MILL_BATCH)) continue;
      best = crop;
      bestCount = count;
      bestRounds = rounds;
    }
    if (best) {
      vegetables[best] -= bestCount;
      if (!vegetables[best]) delete vegetables[best];
      add(work.milled, best, bestCount);
      return makeLivestockTrip("mill", "crate", at, { crop: best, carry: bestCount });
    }
  }

  let toWeigh: LivestockAnimal | undefined;
  for (let i = 0; i < animals.length; i++) {
    const a = animals[i];
    if (a.ready && !isTaken(workers, a.id)) return makeLivestockTrip("collect", PRODUCT_TOOLS[SPECIES.get(a.species)!.product], at, { animal: a.id });
    if (!toWeigh && a.unweighed >= LIVESTOCK_WEIGH_MEALS && !isTaken(workers, a.id)) toWeigh = a;
  }
  if (toWeigh) return makeLivestockTrip("weigh", "scale", at, { animal: toWeigh.id });
  for (const barn of LIVESTOCK_BARNS) {
    if ((save.dirt[barn.id] ?? 0) < barn.capacity * LIVESTOCK_SWEEP_MEALS_PER_PLACE) continue;
    let swept = false;
    for (const w of workers) if (w.trip && !w.trip.done && w.trip.barn === barn.id) swept = true;
    if (!swept) return makeLivestockTrip("sweep", "broom", at, { barn: barn.id });
  }
  return undefined;
}

// ---------------------------------------------------------------- What the client shows

export interface LivestockWorkerView {
  /** Index in `workers`. */
  worker: number;
  look: LivestockWorkerLook;
  task: LivestockTask;
  tool: LivestockTool;
  animal?: number;
  barn?: LivestockBarnId;
  crop?: string;
  phase: "going" | "working" | "returning";
  /** When this phase started and ends (unix ms). */
  since: number;
  until: number;
}

/** What each worker does at `now`; workers at home are left out. */
export function livestockWorkerViews(workers: readonly LivestockWorker[], now: number): LivestockWorkerView[] {
  return workers.flatMap(({ look, trip }, worker) => {
    if (!trip || now < trip.departAt || now >= trip.returnAt) return [];
    const [phase, since, until] =
      now < trip.workAt ? (["going", trip.departAt, trip.workAt] as const)
      : now < trip.doneAt ? (["working", trip.workAt, trip.doneAt] as const)
      : (["returning", trip.doneAt, trip.returnAt] as const);
    const { task, tool, animal, barn, crop } = trip;
    return [{ worker, look, task, tool, ...(animal === undefined ? {} : { animal }), ...(barn ? { barn } : {}), ...(crop ? { crop } : {}), phase, since, until }];
  });
}

export type LivestockAlertCode = "no_barn" | "no_worker" | "too_few_workers" | "no_animal" | "no_mill" | "no_crop" | "crop_kept";
export interface LivestockStep {
  id: "barn" | "worker" | "animal" | "feed";
  label: string;
  done: boolean;
  /** An earlier step comes first. */
  locked: boolean;
  /** What is missing, ready to show. */
  alerts: { code: LivestockAlertCode; text: string; crop?: string }[];
}

/** The four steps of the panel, always in this order, with what is still missing on each. */
export function livestockSteps(save: LivestockSave, vegetables: Record<string, number>): LivestockStep[] {
  const { barns, workers, animals, mill } = save;
  const step = (id: LivestockStep["id"], label: string, locked: boolean, alerts: LivestockStep["alerts"]): LivestockStep => ({ id, label, done: !locked && !alerts.length, locked, alerts });
  const feedAlerts: LivestockStep["alerts"] = [];
  if (!mill) feedAlerts.push({ code: "no_mill", text: "Chưa có máy xay, nông sản chưa thành cám được" });
  for (const def of LIVESTOCK_ANIMALS) {
    const own = animals.slice(0, livestockCareLimit(save)).filter((a) => a.species === def.id);
    if (!own.length) continue;
    const { crop } = def;
    const stock = vegetables[crop] ?? 0;
    const round = own.reduce((sum, a) => sum + portionsAt(a.species, a.level, a.kg), 0);
    const onTheWay = mill?.crop === crop || workers.some((w) => w.trip && !w.trip.done && w.trip.task === "mill" && w.trip.crop === crop);
    if (onTheWay || (save.feed[crop] ?? 0) >= round || stock > (save.keep[crop] ?? 0)) continue;
    const cropName = getFarmCrop(crop)?.name ?? crop;
    const hungry = own.some((a) => !a.eatUntil);
    feedAlerts.push(
      stock > 0
        ? { code: "crop_kept", crop, text: `${cropName} đang bị giữ lại hết, hạ mức giữ` }
        : { code: "no_crop", crop, text: `Hết ${cropName.toLocaleLowerCase("vi")}, ${def.name.toLocaleLowerCase("vi")} ${hungry ? "đang" : "sắp"} đói` },
    );
  }
  return [
    step("barn", "Chuồng", false, barns.length ? [] : [{ code: "no_barn", text: "Chưa có chuồng, chưa nuôi được con nào" }]),
    step("worker", "Nhân viên", false,
      !workers.length ? [{ code: "no_worker", text: "Chưa có nhân viên, không ai cho ăn và thu sản phẩm" }]
      : animals.length > livestockCareLimit(save) ? [{ code: "too_few_workers", text: crowded(save) }]
      : []),
    step("animal", "Con giống", !barns.length || !workers.length, animals.length ? [] : [{ code: "no_animal", text: "Chưa có con giống" }]),
    step("feed", "Máy xay và nông sản", false, feedAlerts),
  ];
}

// ---------------------------------------------------------------- Reading and writing saves

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
/** Counts and money in a save stay below this, so sums are always exact. */
const COUNT_MAX = 1e12;
const count = (v: unknown, max = COUNT_MAX): number => (typeof v === "number" && v >= 1 ? Math.min(max, Math.floor(v)) : 0);
/** The latest time a Date can hold. */
const TIME_MAX = 8.64e15;
const time = (v: unknown): number => (typeof v === "number" && v > 0 && v <= TIME_MAX ? v : 0);

const FIELDS = new Set<string>([...Object.keys(emptyLivestockSave()), "unknown"]);
const UNKNOWN_MAX = 100;

const cropCounts = (data: unknown, max = COUNT_MAX): Record<string, number> => {
  const counts: Record<string, number> = {};
  if (isRecord(data)) for (const crop of LIVESTOCK_FEED_CROPS) if (count(data[crop])) counts[crop] = count(data[crop], max);
  return counts;
};

/**
 * The livestock farm from a save. Unreadable parts are dropped or repaired so every rule holds and nothing waits
 * forever; missing data (saves from before the farm) gives an empty one. Animals without a place and workers over the
 * limit are paid back through `refund`. Species, barns and fields of a newer version are kept aside in `unknown`.
 * With `now`, a time marker from the future (a server clock that was wrong) is moved back to it.
 */
export function parseLivestockSave(data: unknown, now?: number): { livestock: LivestockSave; refund: number } {
  const save = emptyLivestockSave();
  let refund = 0;
  if (!isRecord(data)) return { livestock: save, refund };
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  const clock = time(data.processedAt);
  save.processedAt = clock;
  const unknown = {
    fields: Object.fromEntries(Object.entries(data).filter(([key]) => !FIELDS.has(key))),
    animals: [] as unknown[],
    barns: [] as unknown[],
  };

  for (const id of list(data.barns)) {
    const barn = LIVESTOCK_BARNS.find((b) => b.id === id);
    if (!barn) {
      if (typeof id === "string" && !unknown.barns.includes(id)) unknown.barns.push(id);
    } else if (!save.barns.includes(barn.id)) save.barns.push(barn.id);
  }
  if (isRecord(data.dirt)) for (const barn of save.barns) if (count(data.dirt[barn])) save.dirt[barn] = count(data.dirt[barn]);

  const ids = new Set<number>();
  const homeless: LivestockAnimal[] = [];
  const nameless: LivestockAnimal[] = [];
  for (const entry of list(data.animals)) {
    if (!isRecord(entry) || typeof entry.species !== "string") continue;
    const def = SPECIES.get(entry.species);
    if (!def) {
      unknown.animals.push(entry);
      continue;
    }
    const level = Math.max(1, count(entry.level, LIVESTOCK_MAX_LEVEL));
    const meal = def.mealSeconds * 1000;
    const eatUntil = time(entry.eatUntil);
    const ready = count(entry.ready, 1e6);
    const a: LivestockAnimal = {
      id: isInt(entry.id, 1, COUNT_MAX) && !ids.has(entry.id) ? entry.id : 0,
      species: def.id,
      level,
      meals: level >= LIVESTOCK_MAX_LEVEL ? 0 : count(entry.meals, mealsForLevel(def, level) - 1),
      kg: def.id === "pig" ? Math.max(LIVESTOCK_PIG.startKg, count(entry.kg, LIVESTOCK_PIG.maxKg)) : 0,
      eatUntil: eatUntil && Math.min(clock + meal, Math.max(clock, eatUntil)),
      trough: count(entry.trough, LIVESTOCK_MEAL_PORTIONS.adult),
      progress: count(entry.progress, LIVESTOCK_OLD_YIELD.of * def.mealsPerProduct - 1),
      ready,
      readyValue: 0,
      petUntil: Math.min(time(entry.petUntil), clock + LIVESTOCK_PET_SECONDS * 1000),
      unweighed: def.id === "pig" ? count(entry.unweighed) : 0,
      paid: typeof entry.paid === "number" ? count(entry.paid, def.price) : def.price,
    };
    a.readyValue = ready && (count(entry.readyValue, 1e9) || ready * livestockProductValue(a, clock));
    if (!save.barns.includes(def.barn) || livestockBarnCount(save, def.barn) >= BARNS.get(def.barn)!.capacity) {
      homeless.push(a);
      continue;
    }
    save.animals.push(a);
    if (a.id) ids.add(a.id);
    else nameless.push(a);
  }
  save.nextId = Math.max(count(data.nextId), 1, ...[...ids].map((id) => id + 1));
  for (const a of nameless) a.id = save.nextId++;

  save.feed = cropCounts(data.feed);
  save.keep = cropCounts(data.keep, LIVESTOCK_KEEP_MAX);
  // A hungry animal with a full trough would never start: the feed goes back to the store.
  for (const a of save.animals) {
    if (a.eatUntil || !a.trough) continue;
    add(save.feed, SPECIES.get(a.species)!.crop, a.trough);
    a.trough = 0;
  }
  if (isRecord(data.products)) {
    for (const { id, price } of LIVESTOCK_PRODUCTS) {
      const stock = data.products[id];
      if (isRecord(stock) && count(stock.count)) save.products[id] = { count: count(stock.count), value: count(stock.value) || Math.min(COUNT_MAX, count(stock.count) * price) };
    }
  }
  for (const a of homeless) {
    refund += a.paid;
    pickUp(save, a);
  }

  if (isRecord(data.mill)) {
    const { crop, count: loaded, endsAt } = data.mill;
    const running = typeof crop === "string" && LIVESTOCK_FEED_CROPS.includes(crop) && count(loaded) > 0 && time(endsAt) > 0;
    save.mill = running
      ? { crop, count: count(loaded, LIVESTOCK_MILL_BATCH), endsAt: Math.min(clock + LIVESTOCK_MILL_SECONDS * 1000, Math.max(clock, time(endsAt))) }
      : { crop: "", count: 0, endsAt: 0 };
  }

  for (const entry of list(data.workers)) {
    if (!isRecord(entry)) continue;
    if (save.workers.length >= LIVESTOCK_WORKER_MAX) {
      refund += LIVESTOCK_WORKER_PRICE;
      continue;
    }
    const trip = parseTrip(save, entry.trip, clock);
    save.workers.push({
      look: LIVESTOCK_WORKER_LOOKS.find((l) => l === entry.look) ?? LIVESTOCK_WORKER_LOOKS[save.workers.length],
      freeAt: trip ? trip.returnAt + LIVESTOCK_WORKER_REST_SECONDS * 1000 : Math.min(time(entry.freeAt), clock + 60_000),
      ...(trip ? { trip } : {}),
    });
  }

  if (unknown.animals.length || unknown.barns.length || Object.keys(unknown.fields).length) {
    save.unknown = { ...unknown, animals: unknown.animals.slice(0, UNKNOWN_MAX), barns: unknown.barns.slice(0, UNKNOWN_MAX) };
  }
  if (now !== undefined && clock > now) shiftLivestock(save, now - clock);
  return { livestock: save, refund };
}

/** A worker's trip from a save, or undefined; feed carried on an unreadable trip goes back to the store. */
function parseTrip(save: LivestockSave, data: unknown, clock: number): LivestockTrip | undefined {
  if (!isRecord(data)) return undefined;
  const task = (Object.keys(LIVESTOCK_TASK_LABELS) as LivestockTask[]).find((t) => t === data.task);
  const crop = LIVESTOCK_FEED_CROPS.find((c) => c === data.crop);
  const done = data.done === true;
  const carry = done || !crop ? 0 : count(data.carry, task === "mill" ? LIVESTOCK_MILL_BATCH : LIVESTOCK_MEAL_PORTIONS.adult);
  const animal = save.animals.find((a) => a.id === data.animal);
  const barn = LIVESTOCK_BARNS.find((b) => b.id === data.barn)?.id;
  const departAt = time(data.departAt);
  const others = save.workers.flatMap((w) => (w.trip && !w.trip.done ? [w.trip] : []));
  const tool: LivestockTool | undefined =
    task === "feed" ? "feed_bag" : task === "mill" ? "crate" : task === "weigh" ? "scale" : task === "sweep" ? "broom"
    : (Object.keys(LIVESTOCK_WORK_SECONDS) as LivestockTool[]).find((t) => t === data.tool);
  if (task && tool && departAt && departAt <= clock) {
    // The milestones always follow from the departure, so they are rebuilt instead of trusted.
    const animalId = isInt(data.animal, 1, COUNT_MAX) ? data.animal : undefined;
    const trip = makeLivestockTrip(task, tool, departAt, {
      ...(task !== "mill" && task !== "sweep" ? { animal: animalId } : {}),
      ...(task === "sweep" ? { barn } : {}),
      ...(task === "feed" || task === "mill" ? { crop, carry } : {}),
      done,
    });
    const targetOk =
      task === "sweep" ? !!barn && !others.some((t) => t.barn === barn)
      : task === "mill" ? !!crop && (done || (carry > 0 && !!save.mill && !save.mill.endsAt && !others.some((t) => t.task === "mill")))
      : animalId !== undefined && (task !== "feed" || (!!crop && (done || carry > 0))) && (done || !others.some((t) => t.animal === animalId)) &&
        (task !== "feed" || done || !animal || (SPECIES.get(animal.species)!.crop === crop && !animal.trough));
    if (targetOk && (done ? trip.workAt <= clock : trip.workAt >= clock)) return trip;
  }
  if (crop && carry) add(save.feed, crop, task === "mill" ? carry * LIVESTOCK_PORTIONS_PER_CROP : carry);
  return undefined;
}

/** The save as plain JSON data, with the parts of a newer version put back. */
export function encodeLivestockSave(save: LivestockSave): Record<string, unknown> {
  const { unknown, ...known } = save;
  return {
    ...unknown?.fields,
    ...known,
    barns: [...known.barns, ...(unknown?.barns ?? [])],
    animals: [...known.animals, ...(unknown?.animals ?? [])],
  };
}
