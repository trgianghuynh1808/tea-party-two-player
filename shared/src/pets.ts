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
  /** Pet house (a cage the cat lives in): sleeping spot and the cage's floor footprint. Omit for the old free-roaming pets. */
  house?: PetHouseDef;
  /** Pets drawn from the shared atlas (PET_ATLAS): they also sit, nap and blink (petLifePose). Omit for the old cats. */
  life?: PetLifeDef;
}

export interface PetLifeDef {
  /** Row of the pet in PET_ATLAS. */
  row: number;
  /** Height (px) of the pet standing, for its touch area and hearts. */
  tall: number;
}

/** One picture for every atlas pet and the hearts, made by client/assets-src/pets/draw_pets.py (change both together). */
export const PET_ATLAS = {
  sheet: "assets/decor/pets/pets.png",
  frameWidth: 48,
  frameHeight: 44,
  margin: 1,
  spacing: 2,
  columns: 20,
  /** The heart animation: its row and number of frames. */
  heartRow: 7,
  heartFrames: 6,
} as const;

/** First column of each pose in a pet's row. */
export const PET_COLUMNS = { side: 0, front: 4, back: 8, standBlink: 12, sit: 13, sitBlink: 15, sleepRight: 16, sleepLeft: 18 } as const;

/** PetDef of an atlas pet. */
export const atlasPet = (row: number, tall: number, speed: number, fps: number): PetDef => ({
  sheet: PET_ATLAS.sheet,
  frames: 4,
  frameWidth: PET_ATLAS.frameWidth,
  frameHeight: PET_ATLAS.frameHeight,
  fps,
  roamRadius: PET_ROAM_RADIUS,
  speed,
  idleFrame: 0,
  life: { row, tall },
});

/** Pet house geometry, in px relative to the placed spot (x right, y down). */
export interface PetHouseDef {
  /** Where the cat sleeps: right in front of (below) the cage, never on its footprint. */
  sleep: { dx: number; dy: number };
  /** Footprint rectangle of the cage (top-left x, y and size). The cat never walks through it. */
  foot: { x: number; y: number; w: number; h: number };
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

// ---------------------------------------------------------------------------------------------------------------
// Atlas pets: like petPose (a pure function of seed and wall clock, nothing synced), with more to do.
//   each slot: rest at home, walk to a target, rest there, walk back - or, now and then, a nap at home all along
// ---------------------------------------------------------------------------------------------------------------

/** Resting time (seconds) at home at the start of a slot and at the far point. */
export const PET_LIFE_HOME_SECONDS = 7;
export const PET_LIFE_FAR_SECONDS = 6;
/** Share of the slots spent napping, and sitting up (seconds) before and after the nap. */
export const PET_NAP_SHARE = 0.3;
export const PET_NAP_EDGE_SECONDS = 1.5;
/** Share of the rests spent sitting (the others standing). */
const SIT_SHARE = 0.65;
/** Standing still (seconds) before sitting down. */
const SETTLE_SECONDS = 0.5;
const BLINK_EVERY_SECONDS = 3.4;
const BLINK_SECONDS = 0.16;
/** Seconds per frame while sitting or asleep. */
const CALM_FRAME_SECONDS = 0.8;

export type PetLifeMode = "walk" | "stand" | "sit" | "sleep";

export interface PetLifePose extends PetPose {
  mode: PetLifeMode;
  /** Atlas column to draw; side views and naps know left from right, see `flip`. */
  column: number;
  /** Mirror the frame (side views looking left). */
  flip: boolean;
}

/** Room around the home spot (px offsets of the feet) the pet stays in. */
export interface PetBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

const between = (v: number, min: number, max: number) => Math.max(Math.min(min, 0), Math.min(Math.max(max, 0), v));

/** Length (seconds) of one slot of petLifePose. */
export const petLifeSlotSeconds = (def: Pick<PetDef, "roamRadius" | "speed">) =>
  PET_LIFE_HOME_SECONDS + PET_LIFE_FAR_SECONDS + (2 * def.roamRadius) / Math.max(1, def.speed);

/** Pose of an atlas pet at wall-clock `nowMs`; the same seed, time and bounds give the same pose on every screen. */
export function petLifePose(
  seed: number,
  nowMs: number,
  def: Pick<PetDef, "roamRadius" | "speed" | "fps">,
  bounds?: PetBounds,
  /** Where a walk from home to `target` (px offsets) has to stop, for what stands in the way. */
  limit?: (target: { x: number; y: number }) => { x: number; y: number },
): PetLifePose {
  const speed = Math.max(1, def.speed);
  const slot = petLifeSlotSeconds(def);
  const t = Math.max(0, nowMs) / 1000;
  const cycle = Math.floor(t / slot);
  let local = t - cycle * slot;
  const chance = (salt: number) => hash01(seed * 41 + cycle * 11 + salt);
  const calm = Math.floor(t / CALM_FRAME_SECONDS) % 2;
  const blink = (t + hash01(seed) * BLINK_EVERY_SECONDS) % BLINK_EVERY_SECONDS < BLINK_SECONDS;

  const rest = (dx: number, dy: number, facing: "left" | "right", since: number, sits: boolean): PetLifePose => {
    const still = { dx, dy, moving: false, facing };
    if (sits && since >= SETTLE_SECONDS) return { ...still, mode: "sit", column: blink ? PET_COLUMNS.sitBlink : PET_COLUMNS.sit + calm, flip: false };
    return { ...still, mode: "stand", column: blink ? PET_COLUMNS.standBlink : PET_COLUMNS.side, flip: facing === "left" };
  };

  if (chance(3) < PET_NAP_SHARE) {
    const facing = chance(5) < 0.5 ? "left" : "right";
    if (local < PET_NAP_EDGE_SECONDS || local > slot - PET_NAP_EDGE_SECONDS) return rest(0, 0, facing, local, true);
    const first = facing === "left" ? PET_COLUMNS.sleepLeft : PET_COLUMNS.sleepRight;
    return { dx: 0, dy: 0, moving: false, facing, mode: "sleep", column: first + calm, flip: false };
  }

  let target = targetOf(seed, cycle, def.roamRadius);
  if (bounds) {
    target.x = between(target.x, bounds.minX, bounds.maxX);
    target.y = between(target.y, bounds.minY, bounds.maxY);
  }
  if (limit) target = limit(target);
  const walk = Math.hypot(target.x, target.y) / speed;
  const away = target.x >= 0 ? "right" : "left";
  const back = away === "right" ? "left" : "right";
  const stroll = (k: number, sign: 1 | -1): PetLifePose => {
    const upright = Math.abs(target.y) > Math.abs(target.x);
    const facing = sign > 0 ? away : back;
    const first = !upright ? PET_COLUMNS.side : target.y * sign > 0 ? PET_COLUMNS.front : PET_COLUMNS.back;
    return {
      dx: target.x * k,
      dy: target.y * k,
      moving: true,
      facing,
      mode: "walk",
      column: first + (Math.floor(t * def.fps) % 4),
      flip: !upright && facing === "left",
    };
  };

  if (local < PET_LIFE_HOME_SECONDS) return rest(0, 0, away, local, chance(7) < SIT_SHARE);
  local -= PET_LIFE_HOME_SECONDS;
  if (local < walk) return stroll(local / walk, 1);
  local -= walk;
  if (local < PET_LIFE_FAR_SECONDS) return rest(target.x, target.y, away, local, chance(9) < SIT_SHARE);
  local -= PET_LIFE_FAR_SECONDS;
  if (local < walk) return stroll(1 - local / walk, -1);
  return rest(0, 0, back, local - walk, chance(13) < SIT_SHARE);
}

// ---------------------------------------------------------------------------------------------------------------
// Patting (every pet, old ones too): hearts over the pet, for fun only. Any mode, also asleep.
// ---------------------------------------------------------------------------------------------------------------

/** Shortest time between two pats of one player: what the client sends, and what the server lets through. */
export const PET_PAT_MS = 500;
export const PET_PAT_SERVER_MS = 400;

/** Id of a pet standing on a yard / garden cell (a decoration's pet is known by the decoration's id). */
export const petTileId = (cx: number, cy: number) => `tile:${cx},${cy}`;

/** Cell of a petTileId, or undefined for anything else. */
export function parsePetTileId(id: string): { cx: number; cy: number } | undefined {
  const m = /^tile:(-?\d{1,4}),(-?\d{1,4})$/.exec(id);
  return m ? { cx: Number(m[1]), cy: Number(m[2]) } : undefined;
}

// ---------------------------------------------------------------------------------------------------------------
// Pet house cat (client side, nothing synced): a small state machine stepped every frame.
//   roam -> (nobody within PET_SLEEP_IDLE_DIST for PET_SLEEP_AFTER_SECONDS) -> go_sleep -> sleep
//   sleep/go_sleep -> (a player within PET_WAKE_DIST) -> wake -> roam
// ---------------------------------------------------------------------------------------------------------------

/** A player this close (px) wakes the cat up. */
export const PET_WAKE_DIST = 90;
/** While a player is this close (px) the sleep countdown stays at zero. */
export const PET_SLEEP_IDLE_DIST = 150;
/** Seconds without anyone within PET_SLEEP_IDLE_DIST before the cat goes to sleep. */
export const PET_SLEEP_AFTER_SECONDS = 20;
/** Seconds the cat stays put after waking up, before it roams again. */
export const PET_WAKE_SECONDS = 1.2;
/** Standing time (seconds, min..max) between two roam walks. */
export const PET_ROAM_REST_MIN = 1.5;
export const PET_ROAM_REST_MAX = 4;
/** Gap (px) the cat keeps from the cage footprint. */
export const PET_FOOT_MARGIN = 4;

export type PetMode = "roam" | "go_sleep" | "sleep" | "wake";

export interface PetHousePose extends PetPose {
  mode: PetMode;
}

/** Mutable state of one house cat; create with initPetState and pass to stepPet each frame. */
export interface PetState {
  mode: PetMode;
  /** Offset from the placed spot, px. */
  dx: number;
  dy: number;
  facing: "left" | "right";
  /** Seconds since a player was last within PET_SLEEP_IDLE_DIST. */
  idleSeconds: number;
  /** Seconds left standing still (roam rest, or wake). */
  restLeft: number;
  /** Waypoints still to walk (roam target or the way to bed). */
  path: { x: number; y: number }[];
  /** RNG state (mulberry32). */
  rng: number;
}

function nextRand(state: PetState): number {
  state.rng = (state.rng + 0x6d2b79f5) | 0;
  let t = state.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

type Rect = { x: number; y: number; w: number; h: number };

const inflate = (r: Rect, m: number): Rect => ({ x: r.x - m, y: r.y - m, w: r.w + 2 * m, h: r.h + 2 * m });
const insideRect = (x: number, y: number, r: Rect) => x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h;

/** True when the segment a-b passes through the open interior of r (Liang-Barsky). */
function segmentHitsRect(ax: number, ay: number, bx: number, by: number, r: Rect): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = bx - ax;
  const dy = by - ay;
  const clip = (p: number, q: number): boolean => {
    if (p === 0) return q > 0;
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
    return true;
  };
  return clip(-dx, ax - r.x) && clip(dx, r.x + r.w - ax) && clip(-dy, ay - r.y) && clip(dy, r.y + r.h - ay) && t1 - t0 > 1e-9;
}

/** Waypoints from (fx, fy) to (tx, ty) that never cross `box` (corners of the box are used as detours). */
function routeAround(fx: number, fy: number, tx: number, ty: number, box: Rect): { x: number; y: number }[] {
  if (!segmentHitsRect(fx, fy, tx, ty, box)) return [{ x: tx, y: ty }];
  const corners = [
    { x: box.x, y: box.y },
    { x: box.x + box.w, y: box.y },
    { x: box.x + box.w, y: box.y + box.h },
    { x: box.x, y: box.y + box.h },
  ];
  const len = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
  const from = { x: fx, y: fy };
  const to = { x: tx, y: ty };
  let best: { x: number; y: number }[] | undefined;
  let bestLen = Infinity;
  const consider = (via: { x: number; y: number }[]) => {
    const pts = [from, ...via, to];
    for (let i = 0; i + 1 < pts.length; i++) if (segmentHitsRect(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y, box)) return;
    let total = 0;
    for (let i = 0; i + 1 < pts.length; i++) total += len(pts[i], pts[i + 1]);
    if (total < bestLen) {
      bestLen = total;
      best = [...via, to];
    }
  };
  for (const c of corners) consider([c]);
  for (const a of corners) for (const b of corners) if (a !== b) consider([a, b]);
  return best ?? [to];
}

/** Floor footprint of the house inflated by the walking margin. */
const houseBox = (house: PetHouseDef): Rect => inflate(house.foot, PET_FOOT_MARGIN);

/** A random roam target: inside the roam radius, outside the cage footprint (with margin). */
export function pickRoamTarget(rand: () => number, house: PetHouseDef, radius = PET_ROAM_RADIUS): { x: number; y: number } {
  const box = houseBox(house);
  for (let i = 0; i < 30; i++) {
    const angle = rand() * Math.PI * 2;
    const dist = radius * (TARGET_MIN_RATIO + (1 - TARGET_MIN_RATIO) * rand());
    const x = Math.cos(angle) * dist;
    const y = Math.sin(angle) * dist;
    if (!insideRect(x, y, box)) return { x, y };
  }
  return { x: house.sleep.dx, y: house.sleep.dy };
}

/** New cat standing at its bed (asleep), deterministic from `seed`. */
export function initPetState(seed: number, house: PetHouseDef): PetState {
  return {
    mode: "roam",
    dx: house.sleep.dx,
    dy: house.sleep.dy,
    facing: "right",
    idleSeconds: 0,
    restLeft: PET_ROAM_REST_MIN,
    path: [],
    rng: seed | 0,
  };
}

/**
 * Advance the cat by `dtMs`. `nearestPlayerDist` is the distance (px) to the closest player, null/undefined when
 * nobody is around. Mutates `state` and returns the pose to draw (offset from the placed spot).
 */
export function stepPet(
  state: PetState,
  dtMs: number,
  nearestPlayerDist: number | null | undefined,
  def: Pick<PetDef, "roamRadius" | "speed"> & { house: PetHouseDef },
  /** Test-only override of the idle time before sleeping (e2e must not wait 20 s); production passes nothing. */
  opts?: { sleepAfterSeconds?: number },
): PetHousePose {
  const dt = Math.max(0, Math.min(dtMs, 1000)) / 1000;
  const dist = nearestPlayerDist ?? Infinity;
  const house = def.house;
  const box = houseBox(house);
  const rand = () => nextRand(state);
  let moving = false;

  if (dist < PET_SLEEP_IDLE_DIST) state.idleSeconds = 0;
  else state.idleSeconds += dt;

  if ((state.mode === "sleep" || state.mode === "go_sleep") && dist < PET_WAKE_DIST) {
    state.mode = "wake";
    state.restLeft = PET_WAKE_SECONDS;
    state.path = [];
  }

  /** Walk along state.path for this frame; returns true when the path is finished. */
  const walk = (): boolean => {
    let budget = Math.max(1, def.speed) * dt;
    while (state.path.length > 0 && budget > 0) {
      const wp = state.path[0];
      const ddx = wp.x - state.dx;
      const ddy = wp.y - state.dy;
      const d = Math.hypot(ddx, ddy);
      if (d <= budget) {
        state.dx = wp.x;
        state.dy = wp.y;
        budget -= d;
        state.path.shift();
        if (d > 1e-9) moving = true;
      } else {
        state.dx += (ddx / d) * budget;
        state.dy += (ddy / d) * budget;
        budget = 0;
        moving = true;
      }
      if (Math.abs(ddx) > 1e-6) state.facing = ddx > 0 ? "right" : "left";
    }
    return state.path.length === 0;
  };

  if (state.mode === "wake") {
    state.restLeft -= dt;
    if (state.restLeft <= 0) {
      state.mode = "roam";
      state.restLeft = PET_ROAM_REST_MIN + rand() * (PET_ROAM_REST_MAX - PET_ROAM_REST_MIN);
    }
  } else if (state.mode === "sleep") {
    // Stays in bed until a player comes close (handled above).
  } else if (state.mode === "go_sleep") {
    if (state.path.length === 0) state.path = routeAround(state.dx, state.dy, house.sleep.dx, house.sleep.dy, box);
    if (walk()) {
      state.dx = house.sleep.dx;
      state.dy = house.sleep.dy;
      state.mode = "sleep";
    }
  } else {
    // roam
    if (state.idleSeconds >= (opts?.sleepAfterSeconds ?? PET_SLEEP_AFTER_SECONDS)) {
      state.mode = "go_sleep";
      state.path = routeAround(state.dx, state.dy, house.sleep.dx, house.sleep.dy, box);
      if (walk()) {
        state.dx = house.sleep.dx;
        state.dy = house.sleep.dy;
        state.mode = "sleep";
      }
    } else if (state.path.length > 0) {
      if (walk()) state.restLeft = PET_ROAM_REST_MIN + rand() * (PET_ROAM_REST_MAX - PET_ROAM_REST_MIN);
    } else {
      state.restLeft -= dt;
      if (state.restLeft <= 0) {
        const t = pickRoamTarget(rand, house, def.roamRadius);
        state.path = routeAround(state.dx, state.dy, t.x, t.y, box);
      }
    }
  }
  return { dx: state.dx, dy: state.dy, moving, facing: state.facing, mode: state.mode };
}
