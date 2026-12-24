// Player progression (T81): EXP, level and lifetime stats, saved per username with the shop
// (SharedShop) and mirrored into the synced Player. Level and the xp bar are always derived from
// the xp total, never saved.

/** EXP for one finished shift (tea shop or restaurant). */
export const SHIFT_EXP = 20;
/** EXP for one fishing session that landed at least one fish. */
export const FISHING_EXP = 15;
/** Fallback EXP for one garden harvest of an unknown species; known species use their own EXP (farmCropExp). Hired workers' harvests credit the host. */
export const HARVEST_EXP = 5;

/** EXP needed to go from level L to L+1; everyone starts at level 1 with 0 xp. */
export const expForLevel = (level: number) => 50 * level;

/** Highest level the admin portal may set (playing on past it is not capped). */
export const ADMIN_MAX_LEVEL = 999;

/** Smallest xp total that is exactly at `level` (its xp bar is empty): the sum of expForLevel from 1 to level - 1. */
export function minExpForLevel(level: number): number {
  let total = 0;
  for (let l = 1; l < level; l++) total += expForLevel(l);
  return total;
}

/**
 * What is saved of a player's progression: non-negative integers only (level is derived from xp,
 * see levelFromExp). Missing in saves from before the feature existed = all zeros
 * (see parseProgressSave).
 */
export interface ProgressSave {
  /** Total experience points. */
  xp: number;
  /** Finished tea-shop shifts. */
  shopShifts: number;
  /** Finished restaurant shifts. */
  restaurantShifts: number;
  /** Fishing sessions that ended while the player took part (blank-handed included). */
  fishingSessions: number;
  /** Successful hand harvests in the garden. */
  harvests: number;
  /** Total money earned since the feature launched (shift splits, fish, vegetable sales). */
  earnedMoney: number;
}

/** All fields of ProgressSave, in save order. */
export const PROGRESS_FIELDS = ["xp", "shopShifts", "restaurantShifts", "fishingSessions", "harvests", "earnedMoney"] as const;

/** A fresh progression: level 1, nothing played, nothing earned. */
export function emptyProgressSave(): ProgressSave {
  return { xp: 0, shopShifts: 0, restaurantShifts: 0, fishingSessions: 0, harvests: 0, earnedMoney: 0 };
}

/** Clamp an untrusted save value to a non-negative integer (anything unreadable becomes 0). */
const nonNegInt = (v: unknown): number => {
  if (typeof v !== "number" || !Number.isFinite(v)) return 0;
  return Math.max(0, Math.floor(v));
};

/** Progression from a save (old saves have no progress = all zeros). */
export function parseProgressSave(data: unknown): ProgressSave {
  const raw = (data && typeof data === "object" ? data : {}) as Partial<ProgressSave>;
  return {
    xp: nonNegInt(raw.xp),
    shopShifts: nonNegInt(raw.shopShifts),
    restaurantShifts: nonNegInt(raw.restaurantShifts),
    fishingSessions: nonNegInt(raw.fishingSessions),
    harvests: nonNegInt(raw.harvests),
    earnedMoney: nonNegInt(raw.earnedMoney),
  };
}

/** Level and the xp bar inside it, derived only from the xp total. */
export interface LevelInfo {
  /** Current level (starts at 1). */
  level: number;
  /** Xp gained inside the current level. */
  into: number;
  /** Xp the current level needs in total (50 * level). */
  needed: number;
}

/** Level for an xp total: each level L costs 50 * L xp, remainders carry over. */
export function levelFromExp(xp: number): LevelInfo {
  let rest = nonNegInt(xp);
  let level = 1;
  while (rest >= expForLevel(level)) {
    rest -= expForLevel(level);
    level++;
  }
  return { level, into: rest, needed: expForLevel(level) };
}
