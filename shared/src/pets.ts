// Pet decorations (T1): a pet roams around its placed spot. The walk is a pure function of (seed, time), so every
// client draws the same pose and nothing is synced. Visual only: the pet never blocks placement or players.

/** Artwork and roaming rules of a pet decoration. */
export interface PetDef {
  /** Run sheet under client/public/ (frames in one row, no leading "/"). */
  sheet: string;
  frames: number;
  frameWidth: number;
  frameHeight: number;
  /** Run animation speed while moving. */
  fps: number;
  /** Max distance (px) from the placed spot. */
  roamRadius: number;
  /** Walking speed in px per second. */
  speed: number;
  /** Frame of the sheet shown while standing still. */
  idleFrame: number;
}

export const PET_ROAM_RADIUS = 80;
export const PET_SPEED = 28;
/** Standing time (seconds) at the start of the cycle (at home) and at the far point. */
export const PET_REST_HOME_SECONDS = 4;
export const PET_REST_FAR_SECONDS = 3;
/** Share of the roam radius that targets stay inside (keeps the pet off the very edge). */
const TARGET_MIN_RATIO = 0.35;

export interface PetPose {
  /** Offset from the placed spot, px. */
  dx: number;
  dy: number;
  moving: boolean;
  /** Direction the pet looks at (the sheet faces right). */
  facing: "left" | "right";
}

/** Stable positive seed from a decoration id. */
export function petSeedOf(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic 0..1 from an integer. */
function hash01(n: number): number {
  let h = (n | 0) ^ 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Target of cycle `cycle`: a point inside the roam radius. */
function targetOf(seed: number, cycle: number, radius: number): { x: number; y: number } {
  const angle = hash01(seed * 31 + cycle * 7 + 1) * Math.PI * 2;
  const dist = radius * (TARGET_MIN_RATIO + (1 - TARGET_MIN_RATIO) * hash01(seed * 17 + cycle * 13 + 5));
  return { x: Math.cos(angle) * dist, y: Math.sin(angle) * dist };
}

/**
 * Pose of a pet at wall-clock `nowMs`. Cycle: rest at home (0, 0), walk to this cycle's target, rest, walk back to
 * exactly (0, 0). The cycle length depends on the target distance, so cycles are laid out from time 0 deterministically
 * using a fixed slot length (the longest possible cycle); the pet stands at home for the rest of a slot.
 */
export function petPose(seed: number, nowMs: number, def: Pick<PetDef, "roamRadius" | "speed">): PetPose {
  const radius = def.roamRadius;
  const speed = Math.max(1, def.speed);
  const slot = PET_REST_HOME_SECONDS + PET_REST_FAR_SECONDS + (2 * radius) / speed;
  const t = Math.max(0, nowMs) / 1000;
  const cycle = Math.floor(t / slot);
  let local = t - cycle * slot;
  const target = targetOf(seed, cycle, radius);
  const dist = Math.hypot(target.x, target.y);
  const walk = dist / speed;
  let facing: "left" | "right" = target.x >= 0 ? "right" : "left";

  if (local < PET_REST_HOME_SECONDS) return { dx: 0, dy: 0, moving: false, facing: hash01(seed + cycle) < 0.5 ? "left" : "right" };
  local -= PET_REST_HOME_SECONDS;
  if (local < walk) {
    const k = local / walk;
    return { dx: target.x * k, dy: target.y * k, moving: true, facing };
  }
  local -= walk;
  if (local < PET_REST_FAR_SECONDS) return { dx: target.x, dy: target.y, moving: false, facing };
  local -= PET_REST_FAR_SECONDS;
  facing = target.x >= 0 ? "left" : "right";
  if (local < walk) {
    const k = 1 - local / walk;
    return { dx: target.x * k, dy: target.y * k, moving: true, facing };
  }
  // Home again for the rest of the slot.
  return { dx: 0, dy: 0, moving: false, facing };
}
