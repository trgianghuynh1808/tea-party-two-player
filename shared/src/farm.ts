// The vegetable garden next to the fishing pond: crop catalog, pests, workers and birds.
// Balancing numbers live here so the server (simulation, validation) and the client (labels, prices)
// agree on the rules. Ids are saved in shop files and synced to clients: keep existing ones when editing.

import { HARVEST_EXP } from "./progression.js";
import { scaled } from "./pricing.js";

// ---------------------------------------------------------------- Crops

/** One crop species the garden can grow (each has its own pest, which can be caught and sold). */
export interface FarmCropDef {
  id: string;
  /** Player-facing name (Vietnamese). */
  name: string;
  /** Seed price at the farm shop (must be > 0). */
  seedPrice: number;
  /** Price paid for one harvested vegetable sold from the warehouse (must be > 0). */
  sellPrice: number;
  /** EXP a player earns for harvesting one plant of this crop by hand (must be > 0). */
  exp: number;
  /** Multiplies every growth phase (seed, sprout, mature) of this crop (must be >= 1). */
  growthFactor: number;
  /** Pest that infests this crop's mature plants; caught pests are sold from the warehouse. */
  pestId: string;
  /** Player-facing pest name (Vietnamese). */
  pestName: string;
}

/** Every crop, cheapest first (the shop lists them in this order). Ids are saved / synced: keep existing ones when editing. */
export const FARM_CROPS: readonly FarmCropDef[] = [
  { id: "carrot", name: "Cà rốt", seedPrice: 5, sellPrice: 13, exp: 5, growthFactor: 1, pestId: "sau_carrot", pestName: "Sâu cà rốt" },
  { id: "lettuce", name: "Xà lách", seedPrice: 6, sellPrice: 15, exp: 6, growthFactor: 1, pestId: "sau_lettuce", pestName: "Sâu xà lách" },
  { id: "corn", name: "Bắp", seedPrice: 8, sellPrice: 20, exp: 7, growthFactor: 1.1, pestId: "sau_corn", pestName: "Sâu bắp" },
  { id: "wheat", name: "Lúa mì", seedPrice: 9, sellPrice: 23, exp: 8, growthFactor: 1.2, pestId: "sau_wheat", pestName: "Sâu lúa mì" },
  { id: "potato", name: "Khoai tây", seedPrice: 10, sellPrice: 25, exp: 8, growthFactor: 1.2, pestId: "sau_potato", pestName: "Sâu khoai tây" },
  { id: "sweet-potato", name: "Khoai lang", seedPrice: 12, sellPrice: 30, exp: 10, growthFactor: 1.3, pestId: "sau_sweet_potato", pestName: "Sâu khoai lang" },
  { id: "tomato", name: "Cà chua", seedPrice: 14, sellPrice: 35, exp: 11, growthFactor: 1.3, pestId: "sau_tomato", pestName: "Sâu cà chua" },
  { id: "chili", name: "Ớt", seedPrice: 16, sellPrice: 40, exp: 12, growthFactor: 1.4, pestId: "sau_chili", pestName: "Sâu ớt" },
  { id: "cauliflower", name: "Súp lơ", seedPrice: 18, sellPrice: 45, exp: 14, growthFactor: 1.5, pestId: "sau_cauliflower", pestName: "Sâu súp lơ" },
  { id: "star-apple", name: "Vú sữa", seedPrice: 20, sellPrice: 50, exp: 15, growthFactor: 1.6, pestId: "sau_star_apple", pestName: "Sâu vú sữa" },
  { id: "mushroom", name: "Nấm", seedPrice: 22, sellPrice: 55, exp: 16, growthFactor: 1.7, pestId: "sau_mushroom", pestName: "Sâu nấm" },
  { id: "strawberry", name: "Dâu tây", seedPrice: 24, sellPrice: 60, exp: 18, growthFactor: 1.7, pestId: "sau_strawberry", pestName: "Sâu dâu tây" },
  { id: "cotton", name: "Bông", seedPrice: 26, sellPrice: 65, exp: 19, growthFactor: 1.8, pestId: "sau_cotton", pestName: "Sâu bông" },
  { id: "rice", name: "Lúa gạo", seedPrice: 28, sellPrice: 70, exp: 20, growthFactor: 1.9, pestId: "sau_rice", pestName: "Sâu lúa gạo" },
  { id: "sugarcane", name: "Mía", seedPrice: 30, sellPrice: 75, exp: 22, growthFactor: 2, pestId: "sau_sugarcane", pestName: "Sâu mía" },
  { id: "grape", name: "Nho", seedPrice: 32, sellPrice: 80, exp: 23, growthFactor: 2, pestId: "sau_grape", pestName: "Sâu nho" },
  { id: "plum", name: "Mận", seedPrice: 34, sellPrice: 85, exp: 24, growthFactor: 2.1, pestId: "sau_plum", pestName: "Sâu mận" },
  { id: "peach", name: "Đào", seedPrice: 36, sellPrice: 90, exp: 26, growthFactor: 2.2, pestId: "sau_peach", pestName: "Sâu đào" },
  { id: "rose", name: "Hoa hồng", seedPrice: 38, sellPrice: 95, exp: 27, growthFactor: 2.3, pestId: "sau_rose", pestName: "Sâu hoa hồng" },
  { id: "jasmine", name: "Hoa nhài", seedPrice: 40, sellPrice: 100, exp: 28, growthFactor: 2.3, pestId: "sau_jasmine", pestName: "Sâu hoa nhài" },
  { id: "lemon", name: "Chanh", seedPrice: 42, sellPrice: 105, exp: 29, growthFactor: 2.4, pestId: "sau_lemon", pestName: "Sâu chanh" },
  { id: "banana", name: "Chuối", seedPrice: 45, sellPrice: 113, exp: 31, growthFactor: 2.5, pestId: "sau_banana", pestName: "Sâu chuối" },
  { id: "coconut", name: "Dừa", seedPrice: 48, sellPrice: 120, exp: 33, growthFactor: 2.7, pestId: "sau_coconut", pestName: "Sâu dừa" },
  { id: "rubber-tree", name: "Cây cao su", seedPrice: 52, sellPrice: 130, exp: 36, growthFactor: 2.8, pestId: "sau_rubber_tree", pestName: "Sâu cây cao su" },
  { id: "pineapple", name: "Dứa", seedPrice: 56, sellPrice: 140, exp: 39, growthFactor: 3, pestId: "sau_pineapple", pestName: "Sâu dứa" },
  { id: "watermelon", name: "Dưa hấu", seedPrice: 60, sellPrice: 150, exp: 41, growthFactor: 3.1, pestId: "sau_watermelon", pestName: "Sâu dưa hấu" },
  { id: "cocoa", name: "Ca cao", seedPrice: 65, sellPrice: 163, exp: 45, growthFactor: 3.3, pestId: "sau_cocoa", pestName: "Sâu ca cao" },
  { id: "coffee", name: "Cà phê", seedPrice: 70, sellPrice: 175, exp: 48, growthFactor: 3.5, pestId: "sau_coffee", pestName: "Sâu cà phê" },
];

export const getFarmCrop = (id: string | undefined): FarmCropDef | undefined =>
  FARM_CROPS.find((c) => c.id === id);

/** Share of a crop's sell price that one caught pest of that crop sells for. */
export const FARM_PEST_SELL_RATIO = 0.4;

/** Price of selling one caught pest of this species (earnings: never multiplied by PRICE_SCALE; unknown species: 0). */
export const farmPestSellPrice = (species: string | undefined): number => {
  const crop = getFarmCrop(species);
  return crop ? Math.max(1, Math.round(crop.sellPrice * FARM_PEST_SELL_RATIO)) : 0;
};

/** Money a whole warehouse is worth when sold at once (vegetables + pests). */
export const farmStorageSellValue = (storage: { vegetables: Record<string, number>; pests: Record<string, number> }): number => {
  let total = 0;
  for (const [species, n] of Object.entries(storage.vegetables)) total += (getFarmCrop(species)?.sellPrice ?? 0) * Math.max(0, n);
  for (const [species, n] of Object.entries(storage.pests)) total += farmPestSellPrice(species) * Math.max(0, n);
  return total;
};

// ---------------------------------------------------------------- Plots, growth

/** The garden has this many lands (ô đất), bought one by one in order from the farm shop. */
export const FARM_LAND_COUNT = 4;
/** Each land holds this many plots (cells; a 3x2 grid). */
export const FARM_CELLS_PER_LAND = 6;
/** The garden has this many plots (cells): FARM_CELLS_PER_LAND per land. A plot id is land * 6 + cell. */
export const FARM_PLOT_COUNT = FARM_LAND_COUNT * FARM_CELLS_PER_LAND;
/** Price of each land by index (must all be > 0). Buying a land unlocks its 6 plots. */
export const FARM_LAND_PRICES: readonly number[] = [40, 60, 90, 130].map(scaled);
/** The land (0..FARM_LAND_COUNT-1) a plot belongs to. */
export const farmLandOf = (plotId: number): number => Math.floor(plotId / FARM_CELLS_PER_LAND);
/** Position of a plot inside its land (0..5): column = cell % 3, row = floor(cell / 3). */
export const farmCellIndex = (plotId: number): number => plotId % FARM_CELLS_PER_LAND;
/** The plot ids of one land, in order. */
export const farmLandPlots = (land: number): number[] =>
  Array.from({ length: FARM_CELLS_PER_LAND }, (_, i) => land * FARM_CELLS_PER_LAND + i);

/** Growth phases of one crop: "sown" = planted, waiting for water; the rest grow after watering. */
export type FarmCropPhase = "sown" | "seed" | "sprout" | "mature" | "ripe";

/** Seconds of each growth segment after watering: seed → sprout → mature → ripe. */
export const FARM_GROWTH_SECONDS = { seed: 5, sprout: 5, mature: 20 } as const;

/** Player-facing phase names (Vietnamese). */
export const FARM_PHASE_LABELS: Record<FarmCropPhase, string> = {
  sown: "Đã gieo, chờ tưới",
  seed: "Hạt",
  sprout: "Cây non",
  mature: "Trưởng thành",
  ripe: "Chín, thu hoạch được",
};

/** After a pest is caught, the plot grows no new pest for this long (seconds). */
export const FARM_PEST_RESPAWN_SECONDS = 4;

/** Seconds of one growing phase of a species, (unknown species: factor 1). */
export const farmGrowthSeconds = (species: string | undefined, phase: "seed" | "sprout" | "mature"): number =>
  FARM_GROWTH_SECONDS[phase] * (getFarmCrop(species)?.growthFactor ?? 1);

/** Total seconds from watering to ripe for a crop (shown in the seed shop). */
export const farmCropGrowSeconds = (crop: FarmCropDef): number =>
  Math.round((FARM_GROWTH_SECONDS.seed + FARM_GROWTH_SECONDS.sprout + FARM_GROWTH_SECONDS.mature) * crop.growthFactor);

/** EXP of one hand harvest of this species (unknown species fall back to HARVEST_EXP). */
export const farmCropExp = (species: string | undefined): number => getFarmCrop(species)?.exp ?? HARVEST_EXP;

/** Seconds of one growing phase (progress bars use this on both sides). */
export const farmPhaseSeconds = (phase: FarmCropPhase, species?: string): number =>
  farmGrowthSeconds(species, phase === "seed" ? "seed" : phase === "sprout" ? "sprout" : "mature");

// ---------------------------------------------------------------- Birds

/** A farm bird look: the host picks one when buying, like a worker's look. All looks cost and work the same. */
export interface FarmBirdDef {
  /** Look number 1..FARM_BIRD_MAX_LEVEL: 1 = Chim lửa (fire), 2 = Chim Băng (ice). */
  level: number;
  name: string;
}

export const FARM_BIRDS: readonly FarmBirdDef[] = [
  { level: 1, name: "Chim lửa" },
  { level: 2, name: "Chim Băng" },
];

/** Price of any bird at the farm shop. */
export const FARM_BIRD_PRICE = scaled(900);
/** Catch interval in seconds, the same for every bird. */
export const FARM_BIRD_CATCH_SECONDS = 5;

/** Number of bird looks (valid `level` values are 1..this). */
export const FARM_BIRD_MAX_LEVEL = FARM_BIRDS.length;
/** Most birds a whole garden can own. */
export const FARM_BIRD_MAX = 3;

export const getFarmBird = (level: number): FarmBirdDef | undefined => FARM_BIRDS.find((b) => b.level === level);

// ---------------------------------------------------------------- Workers

/** What a hired worker does on a trip; every worker can do all four tasks. */
export type FarmWorkerTask = "till" | "sow" | "water" | "harvest";

/** Task order for display. */
export const FARM_WORKER_TASKS: readonly FarmWorkerTask[] = ["till", "sow", "water", "harvest"];

/** Player-facing task names (Vietnamese). */
export const FARM_WORKER_TASK_LABELS: Record<FarmWorkerTask, string> = {
  till: "Sới đất",
  sow: "Gieo hạt",
  water: "Tưới nước",
  harvest: "Thu hoạch",
};

/** Hiring one worker (host-only transaction). */
export const FARM_WORKER_HIRE_PRICE = scaled(150);
/** Most workers a whole garden can hire. */
export const FARM_WORKER_MAX = 8;
/** What a free worker looks for first: the first task in this order that has a plot to work on. */
export const FARM_WORKER_JOB_ORDER: readonly FarmWorkerTask[] = ["harvest", "water", "sow", "till"];
/** Delay before a newly hired or idle worker checks for work. */
export const FARM_WORKER_ACT_SECONDS = 6;
export const FARM_WORKER_OUTBOUND_SECONDS = 4;
export const FARM_WORKER_WORK_SECONDS = 0.8;
export const FARM_WORKER_RETURN_SECONDS = 5;
export const FARM_WORKER_REST_SECONDS = 2;
/** Birds fly faster than workers: seconds to the plot and back to the nest (hovering uses FARM_WORKER_WORK_SECONDS). */
export const FARM_BIRD_OUTBOUND_SECONDS = 2;
export const FARM_BIRD_RETURN_SECONDS = 2.5;

/** At most this many seeds per purchase (payload cap). */
export const FARM_SEED_BUY_MAX = 100;

/**
 * At most this many simulated events per advanceFarm call, so one catch-up never blocks the server for long.
 * Idle checks don't count (they are skipped in one jump): only a huge seed stock can reach this. Until the
 * garden has caught up, farm actions are refused (see SharedShop.runFarmAction).
 */
export const FARM_MAX_EVENTS_PER_TICK = 20_000;

// ---------------------------------------------------------------- Save shapes

/** A crop growing on a plot. Deadlines are absolute unix ms. */
export interface FarmCropSave {
  /** Crop id (see FARM_CROPS). */
  species: string;
  /** "sown" waits for watering; the other phases advance through absolute deadlines. */
  phase: FarmCropPhase;
  /** When this phase ends (unix ms; 0 while "sown"). */
  phaseEndsAt: number;
}

export interface FarmPlotSave {
  /** Plot index 0..FARM_PLOT_COUNT-1 (stable: prices and the UI are ordered by it). */
  id: number;
  /** false until the host buys the plot at the farm shop. */
  owned: boolean;
  /** Set by tilling, cleared by harvesting. */
  tilled: boolean;
  crop: FarmCropSave | null;
  /** true while a pest sits on the crop (it only appears during the "mature" phase). */
  pest: boolean;
  /** unix ms before which no new pest may appear on this plot (cooldown after a catch). */
  pestCooldownUntil: number;
}

/** The look a hired worker can have: chosen by the host at hire, then stable forever after. */
export type FarmWorkerAppearance = "sunflower" | "mushroom";

/** Every worker look a hire can choose. */
export const FARM_WORKER_APPEARANCES: readonly FarmWorkerAppearance[] = ["sunflower", "mushroom"];

/** Player-facing look names (Vietnamese). */
export const FARM_WORKER_APPEARANCE_LABELS: Record<FarmWorkerAppearance, string> = {
  sunflower: "Hoa hướng dương",
  mushroom: "Nấm",
};

/**
 * The look a worker saved without one gets (saves from before appearances existed): deterministic
 * per task, so an old save loads the same appearance every time.
 */
export const farmWorkerAppearanceFor = (task: FarmWorkerTask): FarmWorkerAppearance =>
  task === "till" || task === "water" ? "sunflower" : "mushroom";

/**
 * One hired worker's current trip: leaves the house, does its task on one plot, walks back. Absent
 * while the worker is free at home. `nextActAt` always names the trip's next event milestone:
 * `workAt` before the task, `returnAt` once the task is done (or skipped).
 */
export interface FarmWorkerTripSave {
  /** The plot the worker is headed to / working on. */
  plotId: number;
  /** When it leaves the house (unix ms). */
  departAt: number;
  /** When it does its task on the plot (unix ms). */
  workAt: number;
  /** When it is back home (unix ms). */
  returnAt: number;
}

/** One bought bird: its species, its next event deadline and the trip in progress. */
export interface FarmBirdSave {
  /** Look 1..FARM_BIRD_MAX_LEVEL (see FARM_BIRDS). */
  level: number;
  /** Next idle check or in-flight milestone (absolute unix ms). */
  nextActAt: number;
  /** The trip in progress (absent while the bird is idle at the nest). */
  trip?: FarmWorkerTripSave;
}

/** One hired worker: its look, its next event deadline and the trip in progress (with the task of that trip). */
export interface FarmWorkerSave {
  /** The task of the trip in progress; absent while the worker is free at home. */
  task?: FarmWorkerTask;
  /** Next event deadline (absolute unix ms): a free worker's next check, or the trip's next milestone. */
  nextActAt: number;
  /** The look it was hired with; kept across trips, players and reloads. */
  appearance: FarmWorkerAppearance;
  /** The trip in progress (absent while the worker is at home). */
  trip?: FarmWorkerTripSave;
}

/** Warehouse counts, all keyed by crop id. */
export interface FarmStorageSave {
  /** Harvested vegetables waiting to be sold. */
  vegetables: Record<string, number>;
  /** Seeds ready to sow. */
  seeds: Record<string, number>;
  /** Caught pests, sold from the warehouse. */
  pests: Record<string, number>;
}

/** The whole garden, saved per host with their shop. All timestamps are absolute unix ms. */
export interface FarmSave {
  plots: FarmPlotSave[];
  storage: FarmStorageSave;
  workers: FarmWorkerSave[];
  /** Bought birds, at most FARM_BIRD_MAX; each flies its own trips. */
  birds: FarmBirdSave[];
  /** The garden's simulated time is processed up to here (see advanceFarm). */
  processedAt: number;
  /**
   * Marks a save written with the 28-crop, potless catalog. Saves without it are older: their
   * plants and warehouse are dropped on load (ids like carrot / lettuce changed meaning).
   */
  cropsV2?: true;
}

/** A fresh garden: every plot (all lands) unbought, empty storage, no workers, no birds. */
export function emptyFarmSave(now = 0): FarmSave {
  return {
    plots: Array.from({ length: FARM_PLOT_COUNT }, (_, id) => ({
      id,
      owned: false,
      tilled: false,
      crop: null,
      pest: false,
      pestCooldownUntil: 0,
    })),
    storage: { vegetables: {}, seeds: {}, pests: {} },
    workers: [],
    birds: [],
    processedAt: now,
    cropsV2: true,
  };
}

/** The plot with this id (undefined = out of range). */
export const farmPlotAt = (save: FarmSave, id: number): FarmPlotSave | undefined =>
  save.plots.find((p) => p.id === id);

// ---------------------------------------------------------------- Actions (client -> server)

/**
 * One farm action (see Messages.FarmAction). Transactions (buying, hiring, selling) are
 * host-only; tending (till / sow / water / harvest / catch_pest) is open to every player in the garden.
 * Sowing picks the crop: one seed of that species leaves the shared store and grows on the tilled plot.
 */
export type FarmAction =
  | { action: "buy_land"; land: number }
  | { action: "buy_seed"; species: string; count: number }
  | { action: "till"; plot: number }
  | { action: "sow"; plot: number; species: string }
  | { action: "water"; plot: number }
  | { action: "harvest"; plot: number }
  | { action: "catch_pest"; plot: number }
  | { action: "hire_worker"; appearance: FarmWorkerAppearance }
  | { action: "buy_bird"; level: number }
  | { action: "sell_all" };

/** Narrow an untrusted payload to a valid FarmAction (ids / tasks / counts checked against the catalog). */
export function parseFarmAction(payload: unknown): FarmAction | undefined {
  if (typeof payload !== "object" || payload === null) return undefined;
  const p = payload as Record<string, unknown>;
  const validPlot = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v < FARM_PLOT_COUNT;
  const validCrop = (v: unknown): v is string => typeof v === "string" && !!getFarmCrop(v);
  const validBuyCount = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= FARM_SEED_BUY_MAX;
  switch (p.action) {
    case "buy_land":
      return typeof p.land === "number" && Number.isInteger(p.land) && p.land >= 0 && p.land < FARM_LAND_COUNT
        ? { action: "buy_land", land: p.land }
        : undefined;
    case "buy_seed":
      return validCrop(p.species) && validBuyCount(p.count)
        ? { action: "buy_seed", species: p.species, count: p.count }
        : undefined;
    case "sow":
      return validPlot(p.plot) && validCrop(p.species)
        ? { action: "sow", plot: p.plot, species: p.species }
        : undefined;
    case "till":
    case "water":
    case "harvest":
    case "catch_pest":
      return validPlot(p.plot) ? { action: p.action, plot: p.plot } : undefined;
    case "hire_worker": {
      const appearance = FARM_WORKER_APPEARANCES.find((a) => a === p.appearance);
      return appearance ? { action: "hire_worker", appearance } : undefined;
    }
    case "buy_bird":
      return typeof p.level === "number" && Number.isInteger(p.level) && p.level >= 1 && p.level <= FARM_BIRD_MAX_LEVEL
        ? { action: "buy_bird", level: p.level }
        : undefined;
    case "sell_all":
      return { action: "sell_all" };
    default:
      return undefined;
  }
}
