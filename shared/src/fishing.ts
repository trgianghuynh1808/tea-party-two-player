// The fishing pond: fish species, rods and reel maths, shared by the server (simulation) and the
// client (labels, colors). Balancing numbers live here so both sides agree (see the task file).

import { scaled } from "./pricing";

/** Rarity rank of a fish, common → mythic. Order matches the rods' bite tables. */
export type FishTier = "common" | "uncommon" | "rare" | "epic" | "mythic" | "vip";

/** Tier order used by rod bite tables and drawings. */
export const FISH_TIERS: readonly FishTier[] = ["common", "uncommon", "rare", "epic", "mythic", "vip"];

/** Vietnamese tier names (player-facing UI). */
export const TIER_LABELS: Record<FishTier, string> = {
  common: "Thường",
  uncommon: "Ít gặp",
  rare: "Hiếm",
  epic: "Sử thi",
  mythic: "Huyền thoại",
  vip: "VIP",
};

export interface FishDef {
  id: string;
  name: string;
  tier: FishTier;
  /** Sold straight into the catcher's own wallet when landed. */
  price: number;
  /** Seconds of continuous holding to land it with a level-1 rod (higher rods reel faster). */
  hold: number;
  /** Swim speed across the water (px/s); rarer fish are faster. */
  speed: number;
  /** Relative chance of being picked when a new fish spawns. */
  weight: number;
  /** VIP fish never spawn from the random pool; the server schedules them (see MERMAID_*). */
  vip?: true;
  /** Emoji shown beside a VIP's name (toasts, pond label). */
  emoji?: string;
}

/** Every species, common → mythic. Ids are saved / synced; keep existing ones when editing. */
export const FISH: readonly FishDef[] = [
  { id: "ca_ro", name: "Cá rô", tier: "common", price: 8, hold: 2, speed: 40, weight: 40 },
  { id: "ca_chep", name: "Cá chép", tier: "common", price: 14, hold: 2.5, speed: 46, weight: 30 },
  { id: "ca_thu", name: "Cá thu", tier: "common", price: 18, hold: 2.5, speed: 50, weight: 30 },
  { id: "ca_tre", name: "Cá trê", tier: "uncommon", price: 25, hold: 3, speed: 55, weight: 12 },
  { id: "ca_bon", name: "Cá bơn", tier: "uncommon", price: 32, hold: 3, speed: 58, weight: 8 },
  { id: "ca_he", name: "Cá hè", tier: "uncommon", price: 40, hold: 3.5, speed: 62, weight: 8 },
  { id: "luon", name: "Lươn", tier: "uncommon", price: 48, hold: 3.5, speed: 66, weight: 8 },
  { id: "ca_tram", name: "Cá trầm", tier: "rare", price: 80, hold: 5, speed: 72, weight: 4 },
  { id: "ca_loc", name: "Cá lóc vàng", tier: "rare", price: 130, hold: 5.5, speed: 80, weight: 3 },
  { id: "ca_nuc", name: "Cá nóc", tier: "rare", price: 150, hold: 5.5, speed: 84, weight: 3 },
  { id: "ca_koi", name: "Cá koi", tier: "epic", price: 300, hold: 7, speed: 92, weight: 2 },
  { id: "ca_duoi", name: "Cá đuối", tier: "epic", price: 380, hold: 7.5, speed: 98, weight: 2 },
  { id: "ca_mat_trang", name: "Cá mặt trăng", tier: "epic", price: 450, hold: 8, speed: 104, weight: 2 },
  { id: "ca_rong", name: "Cá rồng", tier: "mythic", price: 900, hold: 9, speed: 110, weight: 1 },
  { id: "ca_map", name: "Cá mập", tier: "mythic", price: 1200, hold: 10, speed: 118, weight: 1 },
  { id: "nang_tien_ca", name: "Nàng tiên cá", tier: "vip", price: 2500, hold: 10, speed: 70, weight: 0, vip: true, emoji: "🧜‍♀️" },
  { id: "chang_tien_ca", name: "Chàng tiên cá", tier: "vip", price: 3000, hold: 10, speed: 70, weight: 0, vip: true, emoji: "🧜‍♂️" },
];

/** VIP species (never in the random pool; one of them shows up per scheduled appearance). */
export const VIP_FISH: readonly FishDef[] = FISH.filter((f) => f.vip);

export const getFish = (id: string): FishDef | undefined => FISH.find((f) => f.id === id);

// Caught-species log ("sổ cá"): species id -> times landed, kept per username in SharedShop and
// mirrored to clients as a compact string (see Player.caughtLog).

/** Serialise a caught-species record as "id:count,id:count" (FISH order; only integer counts >= 1). */
export function encodeCaught(rec: Record<string, number>): string {
  return FISH.filter((f) => Number.isInteger(rec[f.id]) && rec[f.id] >= 1)
    .map((f) => `${f.id}:${rec[f.id]}`)
    .join(",");
}

/** Parse a caught-species string; unknown ids and counts that are not integers >= 1 are dropped. */
export function parseCaught(s: string): Record<string, number> {
  const rec: Record<string, number> = {};
  if (typeof s !== "string" || !s) return rec;
  for (const part of s.split(",")) {
    const [id, count] = part.split(":");
    const n = Number(count);
    if (getFish(id) && Number.isInteger(n) && n >= 1) rec[id] = n;
  }
  return rec;
}

export interface RodDef {
  /** 1..5. */
  level: number;
  name: string;
  /** Upgrade price (level 1 is the free starting rod). */
  price: number;
  /** Reeling speed multiplier: reelProgress += dt * reel / fish.hold while holding. */
  reel: number;
  /** P(a fish of FISH_TIERS[i] takes the hook when the hook touches it). */
  bite: readonly number[];
  /** Line colour drawn while this rod is out (hex RGB number); distinct per level, readable on water. */
  lineColor: number;
}

export const RODS: readonly RodDef[] = [
  { level: 1, name: "Cần tre", price: scaled(0), reel: 1.0, bite: [1, 0.9, 0.5, 0.25, 0.05], lineColor: 0x3d2c29 },
  { level: 2, name: "Cần gỗ", price: scaled(300), reel: 1.2, bite: [1, 1, 0.65, 0.4, 0.12], lineColor: 0x2e9e44 },
  { level: 3, name: "Cần carbon", price: scaled(900), reel: 1.5, bite: [1, 1, 0.8, 0.6, 0.25], lineColor: 0x1e88e5 },
  { level: 4, name: "Cần hợp kim", price: scaled(2200), reel: 1.9, bite: [1, 1, 0.95, 0.8, 0.5], lineColor: 0x8e44ad },
  { level: 5, name: "Cần vàng", price: scaled(5000), reel: 2.4, bite: [1, 1, 1, 1, 0.85], lineColor: 0xf5b301 },
];

export const getRod = (level: number): RodDef | undefined => RODS.find((r) => r.level === level);

/** Line colour for `rodLevel` (unknown levels fall back to the level-1 colour). */
export const rodLineColor = (level: number) => getRod(level)?.lineColor ?? RODS[0].lineColor;

/** P(a fish of `tier` takes a hook cast with `rodLevel`). */
export function biteChance(rodLevel: number, tier: FishTier): number {
  const rod = getRod(rodLevel);
  const index = FISH_TIERS.indexOf(tier);
  return rod && index >= 0 ? (rod.bite[index] ?? 0) : 0;
}

/** Reel progress gained per second while holding, with `rodLevel` against `fish`. */
export const reelRate = (rodLevel: number, fish: FishDef) => (getRod(rodLevel)?.reel ?? 1) / fish.hold;

/** One fishing session, in seconds (the server env FISH_SECONDS overrides it for tests). */
export const FISH_SECONDS = 600;
/** Fish always swimming in the pond; a caught one is replaced right away. */
export const FISH_COUNT = 10;
/** The hook falls straight down at this speed (px/s). */
export const HOOK_SPEED = 160;
/** A fish this close to the hook may take it. */
export const HOOK_RADIUS = 18;
/** reelProgress starts here once a fish bites. */
export const REEL_START = 0.3;
/** reelProgress lost per second while the player isn't holding. */
export const REEL_DECAY = 0.1;
/** A bite not landed within this many seconds escapes. */
export const REEL_TIMEOUT = 25;

// Reel minigame (simulated server-side in updateHookReel, drawn by the fishing panel):
// a pointer rises while holding / falls while released, and only counts while inside a safe
// zone that drifts back and forth and jerks to a new spot every now and then.

/** Safe-zone tuning per tier: zoneWidth = share of the reel bar, zoneSpeed = drift (bar/s), jerkEvery = seconds between jerks. */
export interface ReelDifficulty {
  zoneWidth: number;
  zoneSpeed: number;
  jerkEvery: number;
}

/** Rarer fish: narrower zone, faster drift, more frequent jerks — softened so rare+ fish stay catchable. */
export const REEL_DIFFICULTY: Record<FishTier, ReelDifficulty> = {
  common: { zoneWidth: 0.6, zoneSpeed: 0.1, jerkEvery: 8 },
  uncommon: { zoneWidth: 0.5, zoneSpeed: 0.14, jerkEvery: 7 },
  rare: { zoneWidth: 0.42, zoneSpeed: 0.18, jerkEvery: 6 },
  epic: { zoneWidth: 0.36, zoneSpeed: 0.22, jerkEvery: 5 },
  mythic: { zoneWidth: 0.3, zoneSpeed: 0.26, jerkEvery: 4 },
  // The mermaid uses the duet minigame instead; these values are only a fallback.
  vip: { zoneWidth: 0.3, zoneSpeed: 0.26, jerkEvery: 4 },
};

/** Difficulty for `tier` with `rodLevel`; higher rods widen the zone a little (5% per level above 1). */
export const reelDifficulty = (tier: FishTier, rodLevel: number): ReelDifficulty => {
  const base = REEL_DIFFICULTY[tier];
  return { ...base, zoneWidth: base.zoneWidth * (1 + 0.05 * (rodLevel - 1)) };
};

/** Reel pointer rise per second while holding. */
export const REEL_POS_RISE = 0.6;
/** Reel pointer fall per second while released. */
export const REEL_POS_FALL = 0.6;

// Mermaid VIP fish: appears now and then, stays a while, caught with the "bắt nhịp" duet
// minigame (simulated server-side, see updateHookDuet) instead of the reel bar.

/** Seconds between mermaid appearances: random in [MIN, MAX]. */
export const MERMAID_APPEAR_MIN = 50;
export const MERMAID_APPEAR_MAX = 100;
/** Seconds the mermaid stays in the pond before diving away. */
export const MERMAID_STAY = 40;
/** Beats in one duet. */
export const DUET_BEATS = 6;
/** Seconds from the bite to the first beat centre. */
export const DUET_FIRST_BEAT = 1.5;
/** Seconds between beat centres. */
export const DUET_BEAT_GAP = 1.1;
/** A press within ± this many seconds of a beat centre is a hit. */
export const DUET_WINDOW = 0.3;
/** Hits needed to land the mermaid. */
export const DUET_HITS_NEEDED = 4;
/** Missed beats after which the mermaid leaves. */
export const DUET_MAX_MISSES = 3;
/** Client: the shrinking ring starts this many seconds before a beat. */
export const DUET_LEAD = 1.0;

/** Pick a species for a new fish, weighted (common 40/30/30, uncommon 12/8/8/8, rare 4/3/3, epic 2/2/2, mythic 1/1; VIP fish have weight 0 and are never picked). */
export function pickFishSpecies(rng: () => number = Math.random): FishDef {
  const pool = FISH.filter((f) => !f.vip);
  const total = pool.reduce((sum, f) => sum + f.weight, 0);
  let roll = rng() * total;
  for (const f of pool) {
    roll -= f.weight;
    if (roll <= 0) return f;
  }
  return pool[0];
}
