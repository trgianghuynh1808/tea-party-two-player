// The vegetable garden next to the fishing pond: crop catalog, pots, pests, workers and birds.
// Balancing numbers live here so the server (simulation, validation) and the client (labels, prices)
// agree on the rules. Ids are saved in shop files and synced to clients: keep existing ones when editing.

import { HARVEST_EXP } from "./progression.js";
import { scaled } from "./pricing.js";

// ---------------------------------------------------------------- Crops

/** One crop species the garden can grow (each has its own pest; pots are shared, see FARM_POT_PRICE). */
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
  /** Multiplies every growth phase (seed, sprout, mature) of this crop, on top of the pot factor (must be >= 1). */
  growthFactor: number;
  /** Pest that infests this crop's mature plants; caught pests upgrade pots. */
  pestId: string;
  /** Player-facing pest name (Vietnamese). */
  pestName: string;
  /**
   * true for the retired launch crops (task T64): new pots of them are no longer sold, but
   * old gardens keep everything — a pot carrying this species' compatibility marker keeps its
   * seeds sellable (see canUseFarmShopCrop / FarmPotSave.legacySeedSpecies), unless the crop
   * is fully retired (see isFarmSeedRetired), which overrides the marker. Stored seeds can
   * always still be sown, marker or not.
   */
  legacy?: boolean;
}

/** Every crop, new species first (the shop lists them in this order). Ids are saved / synced: keep existing ones when editing. */
export const FARM_CROPS: readonly FarmCropDef[] = [
  { id: "aloe", name: "Nha đam", seedPrice: 5, sellPrice: 12, exp: 5, growthFactor: 1, pestId: "sau_nha_dam", pestName: "Sâu nha đam" },
  { id: "echeveria", name: "Sen đá Echeveria", seedPrice: 10, sellPrice: 26, exp: 9, growthFactor: 1.4, pestId: "sau_echeveria", pestName: "Sâu sen đá Echeveria" },
  { id: "haworthia", name: "Sen đá Haworthia", seedPrice: 14, sellPrice: 36, exp: 12, growthFactor: 1.6, pestId: "sau_haworthia", pestName: "Sâu sen đá Haworthia" },
  { id: "jade-plant", name: "Kim tiền", seedPrice: 42, sellPrice: 110, exp: 30, growthFactor: 2.6, pestId: "sau_kim_tien", pestName: "Sâu kim tiền" },
  { id: "small-succulent", name: "Sen đá nhỏ", seedPrice: 8, sellPrice: 20, exp: 7, growthFactor: 1.2, pestId: "sau_sen_da_nho", pestName: "Sâu sen đá nhỏ" },
  { id: "barrel-cactus", name: "Xương rồng tròn", seedPrice: 24, sellPrice: 64, exp: 19, growthFactor: 2, pestId: "sau_xuong_rong_tron", pestName: "Sâu xương rồng tròn" },
  { id: "saguaro-cactus", name: "Xương rồng saguaro", seedPrice: 70, sellPrice: 190, exp: 48, growthFactor: 3.5, pestId: "sau_saguaro", pestName: "Sâu xương rồng saguaro" },
  { id: "bunny-ear-cactus", name: "Xương rồng thỏ", seedPrice: 32, sellPrice: 84, exp: 24, growthFactor: 2.3, pestId: "sau_xuong_rong_tho", pestName: "Sâu xương rồng thỏ" },
  { id: "christmas-cactus", name: "Xương rồng Noel", seedPrice: 55, sellPrice: 145, exp: 38, growthFactor: 3, pestId: "sau_xuong_rong_noel", pestName: "Sâu xương rồng Noel" },
  { id: "string-of-pearls", name: "Chuỗi ngọc", seedPrice: 18, sellPrice: 48, exp: 15, growthFactor: 1.8, pestId: "sau_chuoi_ngoc", pestName: "Sâu chuỗi ngọc" },
  // Launch crops, kept for old gardens: lookup, ids, prices and saved data stay unchanged.
  { id: "lettuce", name: "Xà lách", seedPrice: 5, sellPrice: 12, exp: 5, growthFactor: 1, pestId: "sau_xa_lach", pestName: "Sâu xà lách", legacy: true },
  { id: "carrot", name: "Cà rốt", seedPrice: 8, sellPrice: 20, exp: 7, growthFactor: 1, pestId: "sau_ca_rot", pestName: "Sâu cà rốt", legacy: true },
];

export const getFarmCrop = (id: string | undefined): FarmCropDef | undefined =>
  FARM_CROPS.find((c) => c.id === id);

/**
 * true for the crop whose seeds are retired for good (task T67): the shop never sells its seeds
 * again, even in an old garden that still holds the species' marker pot.
 * Stored seeds can still be sown, its plants tended and its vegetables sold.
 */
export const isFarmSeedRetired = (crop: FarmCropDef): boolean => crop.id === "lettuce";

/**
 * Whether the shop may still sell this crop's seeds: every current crop qualifies, a legacy one
 * only while the garden still holds a pot carrying its compatibility marker — a fully retired
 * crop (isFarmSeedRetired) never qualifies, marker or not. This rules the seed SHOP only:
 * seeds already in the shared store can always be sown (workers pick them up on their own).
 */
export const canUseFarmShopCrop = (crop: FarmCropDef, hasLegacyPot: boolean): boolean =>
  !isFarmSeedRetired(crop) && (!crop.legacy || hasLegacyPot);

// ---------------------------------------------------------------- Plots, pots, growth

/** The garden has this many lands (ô đất), bought one by one in order from the farm shop. */
export const FARM_LAND_COUNT = 4;
/** Each land holds this many plots (cells, one small pot each; a 3x2 grid). */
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
/** Price of one pot at the farm shop (must be > 0): pots are shared, any crop grows in any of them. */
export const FARM_POT_PRICE = scaled(20);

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

/** Pots: level 1..3. Higher levels grow the same crop faster (duration multiplier, index = level - 1). */
export const FARM_POT_MAX_LEVEL = 3;
export const FARM_POT_GROWTH_FACTOR: readonly number[] = [1, 0.8, 0.6];

/** Growth duration multiplier of a pot level (unknown levels fall back to 1). */
export const farmPotFactor = (level: number): number =>
  Number.isInteger(level) && level >= 1 && level <= FARM_POT_MAX_LEVEL ? FARM_POT_GROWTH_FACTOR[level - 1] : 1;

/** P(success) of upgrading a pot TO the given level (2 or 3). Each attempt spends the whole pest
 * recipe of FARM_POT_UPGRADE_COST; a failed attempt still loses those pests, the pot never drops a level. */
export const FARM_POT_UPGRADE_CHANCE: Readonly<Record<number, number>> = { 2: 0.65, 3: 0.35 };

/** P(success) of upgrading to `toLevel` (undefined = no such upgrade step). */
export const farmPotUpgradeChance = (toLevel: number): number | undefined =>
  Number.isInteger(toLevel) ? FARM_POT_UPGRADE_CHANCE[toLevel] : undefined;

/** One ingredient of a pot upgrade: `count` stored pests of the crop species `species`. */
export interface FarmPotUpgradeIngredient {
  species: string;
  count: number;
}

/** Pest recipe of upgrading a pot TO the given level (fixed per target level, any crop on the plot). */
export const FARM_POT_UPGRADE_COST: Readonly<Record<number, readonly FarmPotUpgradeIngredient[]>> = {
  2: [
    { species: "aloe", count: 3 },
    { species: "small-succulent", count: 2 },
  ],
  3: [
    { species: "echeveria", count: 3 },
    { species: "barrel-cactus", count: 2 },
    { species: "jade-plant", count: 1 },
  ],
};

/** Pest recipe of upgrading to `toLevel` (undefined = no such upgrade step). */
export const farmPotUpgradeCost = (toLevel: number): readonly FarmPotUpgradeIngredient[] | undefined =>
  Number.isInteger(toLevel) ? FARM_POT_UPGRADE_COST[toLevel] : undefined;

/** After a pest is caught, the plot grows no new pest for this long (seconds). */
export const FARM_PEST_RESPAWN_SECONDS = 4;

/** Seconds of one growing phase of a species, before the pot's speed factor (unknown species: factor 1). */
export const farmGrowthSeconds = (species: string | undefined, phase: "seed" | "sprout" | "mature"): number =>
  FARM_GROWTH_SECONDS[phase] * (getFarmCrop(species)?.growthFactor ?? 1);

/** Total seconds from watering to ripe for a crop in a level-1 pot (shown in the seed shop). */
export const farmCropGrowSeconds = (crop: FarmCropDef): number =>
  Math.round((FARM_GROWTH_SECONDS.seed + FARM_GROWTH_SECONDS.sprout + FARM_GROWTH_SECONDS.mature) * crop.growthFactor);

/** EXP of one hand harvest of this species (unknown species fall back to HARVEST_EXP). */
export const farmCropExp = (species: string | undefined): number => getFarmCrop(species)?.exp ?? HARVEST_EXP;

/** Seconds of one growing phase with a pot's speed factor (progress bars use this on both sides). */
export const farmPhaseSeconds = (phase: FarmCropPhase, potLevel: number, species?: string): number =>
  farmGrowthSeconds(species, phase === "seed" ? "seed" : phase === "sprout" ? "sprout" : "mature") * farmPotFactor(potLevel);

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
export const FARM_SEED_BUY_MAX = 20;

/** At most this many simulated events per advanceFarm call, so catch-up stays bounded. */
export const FARM_MAX_EVENTS_PER_TICK = 500;

// ---------------------------------------------------------------- Save shapes

/** The pot standing on a plot: just its level — any crop grows in any pot (the seed picks the species). */
export interface FarmPotSave {
  /** 1..FARM_POT_MAX_LEVEL; a plot holds a pot iff this is > 0. */
  level: number;
  /**
   * Only on pots saved before pots were split from crops (T68), and only when their species is
   * retired (`legacy`): the marker keeps that crop's seeds sellable — unless the crop is fully
   * retired (isFarmSeedRetired). Always absent on new pots.
   */
  legacySeedSpecies?: string;
}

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
  /** Set by tilling, cleared by harvesting (the plot keeps its pot). */
  tilled: boolean;
  pot: FarmPotSave | null;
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
  /** Caught pests, spent on pot upgrades. */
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
}

/** A fresh garden: every plot (all lands) unbought, empty storage, no workers, no birds. */
export function emptyFarmSave(now = 0): FarmSave {
  return {
    plots: Array.from({ length: FARM_PLOT_COUNT }, (_, id) => ({
      id,
      owned: false,
      tilled: false,
      pot: null,
      crop: null,
      pest: false,
      pestCooldownUntil: 0,
    })),
    storage: { vegetables: {}, seeds: {}, pests: {} },
    workers: [],
    birds: [],
    processedAt: now,
  };
}

/** The plot with this id (undefined = out of range). */
export const farmPlotAt = (save: FarmSave, id: number): FarmPlotSave | undefined =>
  save.plots.find((p) => p.id === id);

// ---------------------------------------------------------------- Actions (client -> server)

/**
 * One farm action (see Messages.FarmAction). Transactions (buying, hiring, selling, pot upgrades) are
 * host-only; tending (till / sow / water / harvest / catch_pest) is open to every player in the garden.
 * Sowing picks the crop: one seed of that species leaves the shared store and grows in the plot's pot.
 */
export type FarmAction =
  | { action: "buy_land"; land: number }
  | { action: "buy_pot"; plot: number }
  | { action: "buy_seed"; species: string; count: number }
  | { action: "till"; plot: number }
  | { action: "sow"; plot: number; species: string }
  | { action: "water"; plot: number }
  | { action: "harvest"; plot: number }
  | { action: "catch_pest"; plot: number }
  | { action: "upgrade_pot"; plot: number }
  | { action: "hire_worker"; appearance: FarmWorkerAppearance }
  | { action: "buy_bird"; level: number }
  | { action: "sell"; species: string; count: number };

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
    case "buy_pot":
      return validPlot(p.plot) ? { action: "buy_pot", plot: p.plot } : undefined;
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
    case "upgrade_pot":
      return validPlot(p.plot) ? { action: p.action, plot: p.plot } : undefined;
    case "hire_worker": {
      const appearance = FARM_WORKER_APPEARANCES.find((a) => a === p.appearance);
      return appearance ? { action: "hire_worker", appearance } : undefined;
    }
    case "buy_bird":
      return typeof p.level === "number" && Number.isInteger(p.level) && p.level >= 1 && p.level <= FARM_BIRD_MAX_LEVEL
        ? { action: "buy_bird", level: p.level }
        : undefined;
    case "sell":
      return validCrop(p.species) && Number.isInteger(p.count) && (p.count as number) >= 1
        ? { action: "sell", species: p.species, count: p.count as number }
        : undefined;
    default:
      return undefined;
  }
}
