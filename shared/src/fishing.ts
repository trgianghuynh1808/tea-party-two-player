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
/** Fish always swimming in the pond for one or two players; a caught one is replaced right away. */
export const FISH_COUNT = 10;
/** The same for this many players: 3 more for each further one (all their names must still be readable). */
export const fishCountFor = (players: number) => FISH_COUNT + 3 * Math.max(0, players - 2);
/** The hook falls straight down at this speed (px/s). */
export const HOOK_SPEED = 160;
/** A hook this close to a fish's centre always touches it, whatever its shape. */
export const HOOK_RADIUS = 18;

// Touch areas: the body as drawn, so a hook seen going through a fish always counts as touching it.

/** Visible body of a species in world px from the fish's centre, nose to the right: vertical slices `FISH_SLICE` wide. */
export interface FishBody {
  /** x of the first slice's left edge. */
  left: number;
  /** [top, bottom] of each slice, tail to nose; covers every frame of the swim strip. */
  slices: readonly (readonly [number, number])[];
}

export const FISH_SLICE = 4;
/** Half the size of the drawn hook, added around the body. */
export const HOOK_PAD = 6;

/** Measured from the opaque pixels of assets/fish/<id>_swim.png at display scale; unit-tests/fish-hit.test.ts checks
 *  the table and prints the right line for a changed strip. Edges that fall between two px are rounded outwards. */
export const FISH_BODIES: Readonly<Record<string, FishBody>> = {
  ca_ro: { left: -27, slices: [[-7, 11], [-7, 11], [-5, 11], [-11, 15], [-11, 15], [-7, 9], [-11, 9], [-13, 13], [-13, 13], [-11, 11], [-5, 9], [-3, 9], [-1, 7], [1, 5]] },
  ca_chep: { left: -30, slices: [[2, 10], [-2, 14], [-4, 16], [-6, 12], [-8, 12], [-12, 12], [-12, 10], [-14, 8], [-14, 8], [-14, 12], [-12, 12], [-8, 10], [-8, 6], [-6, 6], [-4, 4]] },
  ca_thu: { left: -28, slices: [[-14, 14], [-14, 14], [-10, 10], [-14, 6], [-14, 14], [-10, 12], [-8, 8], [-12, 8], [-12, 12], [-10, 10], [-8, 6], [-6, 6], [-6, 4], [-4, 4]] },
  ca_tre: { left: -34, slices: [[-5, 11], [-7, 13], [-7, 13], [-9, 11], [-11, 15], [-11, 15], [-9, 13], [-15, 13], [-15, 13], [-13, 13], [-7, 13], [-7, 13], [-5, 13], [-3, 11], [-3, 5], [-3, 7], [-5, 11]] },
  ca_bon: { left: -30, slices: [[-10, 10], [-12, 12], [-10, 10], [-10, 8], [-16, 14], [-24, 18], [-24, 22], [-22, 24], [-18, 20], [-16, 18], [-14, 14], [-12, 14], [-8, 12], [-6, 10], [-4, 6]] },
  ca_he: { left: -27, slices: [[-12, 14], [-12, 14], [-10, 12], [-12, 12], [-16, 16], [-14, 12], [-12, 10], [-12, 14], [-10, 14], [-8, 12], [-6, 10], [-4, 10], [-2, 10], [2, 8]] },
  luon: { left: -48, slices: [[-9, 9], [-11, 11], [-11, 11], [-11, 11], [-13, 13], [-13, 13], [-13, 13], [-13, 13], [-13, 13], [-13, 13], [-13, 13], [-13, 13], [-13, 13], [-13, 13], [-13, 13], [-13, 13], [-11, 11], [-11, 11], [-11, 11], [-11, 11], [-11, 11], [-11, 11], [-9, 9], [-9, 9]] },
  ca_tram: { left: -30, slices: [[-12, 14], [-12, 14], [-10, 12], [-8, 10], [-14, 14], [-16, 16], [-14, 14], [-14, 12], [-12, 10], [-10, 10], [-10, 10], [-8, 10], [-8, 10], [-6, 8], [-2, 8]] },
  ca_loc: { left: -46, slices: [[-10, 14], [-14, 14], [-14, 14], [-12, 10], [-8, 8], [-10, 12], [-16, 16], [-16, 16], [-14, 14], [-14, 12], [-10, 14], [-8, 14], [-8, 14], [-8, 10], [-8, 14], [-8, 14], [-8, 10], [-8, 10], [-6, 8], [-6, 8], [-6, 8], [-4, 6], [-2, 6]] },
  ca_nuc: { left: -26, slices: [[-12, 10], [-12, 10], [-10, 8], [-14, 12], [-16, 16], [-22, 22], [-22, 22], [-26, 26], [-22, 22], [-22, 22], [-24, 24], [-20, 20], [-20, 20], [-10, 12]] },
  ca_koi: { left: -30, slices: [[-11, 11], [-11, 11], [-9, 9], [-11, 9], [-13, 13], [-15, 15], [-13, 11], [-13, 9], [-13, 13], [-9, 13], [-9, 11], [-7, 9], [-7, 9], [-5, 9], [-3, 5]] },
  ca_duoi: { left: -39, slices: [[-1, 7], [-1, 7], [-1, 7], [-3, 7], [-3, 5], [-3, 5], [-1, 3], [-7, 7], [-9, 9], [-13, 13], [-19, 19], [-23, 23], [-33, 33], [-37, 37], [-31, 31], [-13, 13], [-7, 7], [-7, 7], [-3, 3], [-1, 1]] },
  ca_mat_trang: { left: -29, slices: [[-9, 13], [-11, 17], [-13, 37], [-39, 39], [-39, 39], [-39, 37], [-39, 39], [-37, 39], [-15, 19], [-15, 17], [-13, 17], [-13, 15], [-11, 13], [-9, 9], [-5, -1]] },
  ca_rong: { left: -46, slices: [[-12, 18], [-14, 18], [-14, 16], [-10, 12], [-6, 16], [-6, 16], [-8, 16], [-8, 12], [-8, 12], [-14, 12], [-14, 12], [-10, 14], [-8, 12], [-8, 12], [-8, 14], [-6, 14], [-6, 12], [-6, 12], [-4, 10], [-4, 10], [-2, 8], [2, 4], [4, 6]] },
  ca_map: { left: -59, slices: [[-22, -6], [-22, -2], [-18, 26], [-14, 26], [-8, 24], [-2, 22], [0, 18], [-2, 18], [-6, 24], [-8, 22], [-4, 18], [-6, 18], [-4, 20], [-6, 22], [-6, 20], [-14, 18], [-22, 16], [-22, 16], [-18, 16], [-14, 22], [-10, 22], [-8, 20], [-8, 18], [-6, 14], [-6, 14], [-4, 12], [-4, 12], [-2, 10], [0, 8], [2, 6]] },
  nang_tien_ca: { left: -29, slices: [[12, 32], [13, 32], [-13, 31], [-28, 30], [-30, 31], [-31, 31], [-31, 31], [-31, 30], [-29, 28], [-26, 24], [-23, 12], [-20, 12], [-20, 10], [-16, 9]] },
  chang_tien_ca: { left: -26, slices: [[13, 25], [15, 26], [-25, 30], [-26, 31], [-29, 32], [-29, 32], [-30, 32], [-30, 32], [-28, 32], [-26, 26], [-19, 13], [-22, 0], [-22, -3], [-15, -9]] },
};

/** Whether a hook at (dx, dy) from the centre of a `species` fish facing `dir` touches it. */
export function hookTouches(species: string, dir: number, dx: number, dy: number): boolean {
  if (Math.hypot(dx, dy) <= HOOK_RADIUS) return true;
  const body = FISH_BODIES[species];
  if (!body) return false;
  const x = dir >= 0 ? dx : -dx;
  return body.slices.some(([top, bottom], i) => {
    const left = body.left + i * FISH_SLICE;
    const outX = Math.max(left - x, 0, x - left - FISH_SLICE);
    const outY = Math.max(top - dy, 0, dy - bottom);
    return Math.hypot(outX, outY) <= HOOK_PAD;
  });
}

/** Longest step (px) between two checked points of a sweep: thinner than any body plus its padding. */
const SWEEP_STEP = 2;

/**
 * Follow the hook from one tick to the next, `from` and `to` being its positions relative to the fish's centre
 * (so the fish's own move counts too). Returns the first point that touches the fish, undefined for none.
 */
export function sweepTouch(
  species: string,
  dir: number,
  from: { x: number; y: number },
  to: { x: number; y: number },
): { x: number; y: number } | undefined {
  const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / SWEEP_STEP));
  for (let i = 0; i <= steps; i++) {
    const x = from.x + ((to.x - from.x) * i) / steps;
    const y = from.y + ((to.y - from.y) * i) / steps;
    if (hookTouches(species, dir, x, y)) return { x, y };
  }
  return undefined;
}

/** Where a fish's mouth is, from its centre with the nose to the right (undefined for a VIP, who stays upright on the hook). */
export function fishMouth(species: string): { x: number; y: number } | undefined {
  const body = FISH_BODIES[species];
  if (!body || getFish(species)?.vip) return undefined;
  const [top, bottom] = body.slices[body.slices.length - 1];
  return { x: body.left + body.slices.length * FISH_SLICE - 2, y: (top + bottom) / 2 };
}

/** Seconds a fish takes to turn around on screen; while it turns, the side it just left still counts as touched. */
export const FISH_TURN_SECONDS = 0.2;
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
