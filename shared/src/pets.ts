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
  /** Pets drawn from the shared atlas (PET_ATLAS), each with its own home (stepPetLife). Omit for the old cats. */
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
  /** Below the heart row: the pets' empty homes, one per row number, as big as the catalog pictures (home and pet). */
  homeWidth: 60,
  homeHeight: 60,
} as const;

/** Top-left corner (px) of a pet's home in PET_ATLAS. */
export const petHomeAt = (row: number) => ({
  x: PET_ATLAS.margin + row * (PET_ATLAS.homeWidth + PET_ATLAS.spacing),
  y: PET_ATLAS.margin + (PET_ATLAS.heartRow + 1) * (PET_ATLAS.frameHeight + PET_ATLAS.spacing),
});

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
// Atlas pets: each comes with a home (drawn with it, part of the same piece) and walks around that.
//   petTour      one PET_TOUR_SECONDS round from the porch and back: strolls with short rests, a pure function of
//                (seed, wall clock), so two screens agree without syncing anything
//   stepPetLife  what is drawn: follows the tour while somebody is near, else goes to bed on the porch like Pochi
//                (same rules as stepPet), and catches up with the tour after waking
// Offsets are px from the foot of the home's picture (x right, y down).
// ---------------------------------------------------------------------------------------------------------------

/** Floor the home stands on. Pets walk around it (PET_FOOT_MARGIN). */
export const PET_HOME_FOOT: PetRect = { x: -22, y: -30, w: 44, h: 30 };
/** Where a pet sleeps and starts its rounds: in front of the home, else (no floor there) beside or behind it. */
const PET_PORCHES = [
  { x: 0, y: 8 },
  { x: 30, y: -2 },
  { x: -30, y: -2 },
  { x: 0, y: -38 },
  // Top row of the yard with a building right below: neither in front nor behind, and closer to the back wall.
  { x: 30, y: -14 },
  { x: -30, y: -14 },
];
/** Length (seconds) of one round. */
export const PET_TOUR_SECONDS = 60;
/** Rest (seconds) between two strolls, before the round is stretched to its full length (by a fifth at most). */
export const PET_TOUR_REST_MIN = 2;
export const PET_TOUR_REST_MAX = 3.2;
/** Places a stroll passes before the next rest, and how far apart they are if there is room. */
const STROLL_STOPS = 3;
/** Where there is little room the stops are close together: up to MAX_STOPS then, until the stroll is this long (px). */
const STROLL_PX = 120;
const MAX_STOPS = 9;
const STROLL_MIN_PX = 45;
/** With less room than this it stays put rather than shuffle about. */
const STROLL_WORTH_PX = 12;
/** Share of the rests spent sitting (the others standing). */
const SIT_SHARE = 0.35;
/** Standing still (seconds) before sitting down. */
const SETTLE_SECONDS = 0.5;
/** Hurrying (times the walking speed) back to where the tour is. */
const CATCH_UP = 1.7;
/** Distance (px) pets keep from PetBounds.walls. */
const WALL_MARGIN = 10;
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

/** Room around the home (px offsets of the feet) the pet stays in. */
export interface PetBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  /** Boxes in that room it never walks through (px offsets too), such as a building. */
  walls?: readonly PetRect[];
}

type Point = { x: number; y: number };

interface TourStep {
  from: Point;
  to: Point;
  /** Seconds since the start of the round. */
  start: number;
  end: number;
  sits: boolean;
}

export interface PetTour {
  porch: Point;
  steps: TourStep[];
}

const between = (v: number, min: number, max: number) => Math.max(Math.min(min, 0), Math.min(Math.max(max, 0), v));
const homeBox = (): PetRect => inflate(PET_HOME_FOOT, PET_FOOT_MARGIN);

/** Whether the straight way a-b stays in the room and off its walls (the home itself is routeAround's part). */
function isClear(a: Point, b: Point, bounds?: PetBounds): boolean {
  if (!bounds) return true;
  if (b.x < bounds.minX || b.x > bounds.maxX || b.y < bounds.minY || b.y > bounds.maxY) return false;
  return !bounds.walls?.some((w) => {
    const r = inflate(w, WALL_MARGIN);
    return insideRect(b.x, b.y, r) || segmentHitsRect(a.x, a.y, b.x, b.y, r);
  });
}

const wayAround = (from: Point, to: Point, bounds?: PetBounds) =>
  findRoute(from.x, from.y, to.x, to.y, homeBox(), (a, b) => isClear(a, b, bounds));

/** The place in front of the home, or beside it when that is outside the room. */
export const petPorch = (bounds?: PetBounds): Point => PET_PORCHES.find((p) => isClear(p, p, bounds)) ?? PET_PORCHES[0];

/** Round number `round` of a pet. */
export function petTour(seed: number, round: number, def: Pick<PetDef, "roamRadius" | "speed">, bounds?: PetBounds): PetTour {
  const speed = Math.max(1, def.speed);
  let salt = 0;
  const rand = () => hash01(seed * 41 + round * 1009 + salt++);
  const porch = petPorch(bounds);
  const box = homeBox();
  const steps: TourStep[] = [];
  let time = 0;
  const go = (from: Point, to: Point, seconds: number, sits = false) => {
    steps.push({ from, to, start: time, end: time + seconds, sits });
    time += seconds;
  };
  const walk = (from: Point, via: Point[]) => {
    for (const to of via) {
      go(from, to, Math.hypot(to.x - from.x, to.y - from.y) / speed);
      from = to;
    }
  };
  const seconds = (from: Point, via: Point[]) => {
    let px = 0;
    for (const to of via) {
      px += Math.hypot(to.x - from.x, to.y - from.y);
      from = to;
    }
    return px / speed;
  };
  /** Way to somewhere new: the first place far enough, else the farthest of those tried; undefined = nowhere to go. */
  const wander = (from: Point): Point[] | undefined => {
    let best: Point[] | undefined;
    let far = STROLL_WORTH_PX;
    for (let i = 0; i < 40 && (i < 12 || far < STROLL_MIN_PX / 2); i++) {
      const angle = rand() * Math.PI * 2;
      const dist = def.roamRadius * (TARGET_MIN_RATIO + (1 - TARGET_MIN_RATIO) * rand());
      const to = { x: Math.cos(angle) * dist, y: Math.sin(angle) * dist };
      if (bounds) {
        to.x = between(to.x, bounds.minX, bounds.maxX);
        to.y = between(to.y, bounds.minY, bounds.maxY);
      }
      const px = Math.hypot(to.x - from.x, to.y - from.y);
      if (px <= far || insideRect(to.x, to.y, box)) continue;
      const via = wayAround(from, to, bounds);
      if (!via || !wayAround(to, porch, bounds)) continue;
      best = via;
      far = px;
      if (px >= STROLL_MIN_PX) break;
    }
    return best;
  };

  let at = porch;
  for (let left = 40; left > 0; left--) {
    let stroll: Point[] = [];
    let full = false;
    const rest = PET_TOUR_REST_MIN + rand() * (PET_TOUR_REST_MAX - PET_TOUR_REST_MIN);
    for (let stop = 0; stop < STROLL_STOPS || (stop < MAX_STOPS && seconds(at, stroll) * speed < STROLL_PX); stop++) {
      const from = stroll[stroll.length - 1] ?? at;
      const more = wander(from);
      if (!more) break;
      const next = [...stroll, ...more];
      const back = wayAround(next[next.length - 1]!, porch, bounds)!;
      if (time + seconds(at, next) + rest + seconds(next[next.length - 1]!, back) + PET_TOUR_REST_MIN > PET_TOUR_SECONDS) {
        full = true;
        break;
      }
      stroll = next;
    }
    if (!stroll.length) {
      if (full) break;
      continue; // no luck with this one: draw again
    }
    walk(at, stroll);
    at = stroll[stroll.length - 1]!;
    go(at, at, rest, rand() < SIT_SHARE);
  }
  if (at !== porch) walk(at, wayAround(at, porch, bounds) ?? [porch]);
  go(porch, porch, PET_TOUR_REST_MIN, rand() < SIT_SHARE);
  // Stretch it to the full length: every round ends where the next one starts.
  const stretch = PET_TOUR_SECONDS / time;
  for (const s of steps) {
    s.start *= stretch;
    s.end *= stretch;
  }
  return { porch, steps };
}

const petRound = (nowMs: number) => Math.floor(Math.max(0, nowMs) / 1000 / PET_TOUR_SECONDS);

const walkingPose = (at: Point, dx: number, dy: number, t: number, fps: number, old: "left" | "right"): PetLifePose => {
  const upright = Math.abs(dy) > Math.abs(dx);
  const facing = Math.abs(dx) < 1e-6 ? old : dx > 0 ? "right" : "left";
  const first = !upright ? PET_COLUMNS.side : dy > 0 ? PET_COLUMNS.front : PET_COLUMNS.back;
  return { dx: at.x, dy: at.y, moving: true, facing, mode: "walk", column: first + (Math.floor(t * fps) % 4), flip: !upright && facing === "left" };
};

const restingPose = (at: Point, facing: "left" | "right", seed: number, t: number, sits: boolean): PetLifePose => {
  const still = { dx: at.x, dy: at.y, moving: false, facing };
  const blink = (t + hash01(seed) * BLINK_EVERY_SECONDS) % BLINK_EVERY_SECONDS < BLINK_SECONDS;
  const calm = Math.floor(t / CALM_FRAME_SECONDS) % 2;
  if (sits) return { ...still, mode: "sit", column: blink ? PET_COLUMNS.sitBlink : PET_COLUMNS.sit + calm, flip: false };
  return { ...still, mode: "stand", column: blink ? PET_COLUMNS.standBlink : PET_COLUMNS.side, flip: facing === "left" };
};

/**
 * Where an awake pet is on its tour at wall-clock `nowMs`; the same seed, time and bounds give the same pose on every
 * screen. `tour` = that round, if the caller kept it.
 */
export function petLifePose(
  seed: number,
  nowMs: number,
  def: Pick<PetDef, "roamRadius" | "speed" | "fps">,
  bounds?: PetBounds,
  tour = petTour(seed, petRound(nowMs), def, bounds),
): PetLifePose {
  const t = Math.max(0, nowMs) / 1000;
  const local = t - petRound(nowMs) * PET_TOUR_SECONDS;
  let facing: "left" | "right" = "right";
  for (const s of tour.steps) {
    const dx = s.to.x - s.from.x;
    const dy = s.to.y - s.from.y;
    const walks = dx !== 0 || dy !== 0;
    if (local < s.end || s === tour.steps[tour.steps.length - 1]) {
      if (!walks) return restingPose(s.to, facing, seed, t, s.sits && local - s.start >= SETTLE_SECONDS);
      const k = (local - s.start) / (s.end - s.start);
      return walkingPose({ x: s.from.x + dx * k, y: s.from.y + dy * k }, dx, dy, t, def.fps, facing);
    }
    if (Math.abs(dx) >= 1e-6) facing = dx > 0 ? "right" : "left";
  }
  return restingPose(tour.porch, facing, seed, t, false);
}

/** What stepPetLife remembers of one pet; start with initPetLife(). */
export interface PetLifeState {
  /** Where it is (px offsets); undefined until the first step. */
  at?: Point;
  facing: "left" | "right";
  lastMs: number;
  /** Seconds since it last had company. */
  idleSeconds: number;
  /** Seconds of company while in bed. */
  companySeconds: number;
  /** In bed or on the way there. */
  sleepy: boolean;
  /** Seconds left standing after waking up. */
  wakeLeft: number;
  tour?: { key: string; value: PetTour };
}

export const initPetLife = (): PetLifeState => ({ facing: "right", lastMs: 0, idleSeconds: 0, companySeconds: 0, sleepy: false, wakeLeft: 0 });

/** Longest gap (seconds) a pet walks through; after a longer one (hidden tab) it is simply where it should be. */
const MAX_STEP_SECONDS = 1;

/** Move an atlas pet on to `nowMs`. `company` = a player is around (petHasCompany). */
export function stepPetLife(
  state: PetLifeState,
  seed: number,
  nowMs: number,
  company: boolean,
  def: Pick<PetDef, "roamRadius" | "speed" | "fps">,
  bounds?: PetBounds,
  /** Test-only override, like stepPet's. */
  opts?: { sleepAfterSeconds?: number },
): PetLifePose {
  const t = Math.max(0, nowMs) / 1000;
  const gap = state.at ? (nowMs - state.lastMs) / 1000 : 0;
  const jump = !state.at || gap < 0 || gap > MAX_STEP_SECONDS;
  const dt = Math.max(0, gap);
  state.lastMs = nowMs;

  state.idleSeconds = company ? 0 : state.idleSeconds + dt;
  state.companySeconds = company && state.sleepy ? state.companySeconds + dt : 0;
  if (state.sleepy && company && state.companySeconds >= petWakeDelay(seed)) {
    state.sleepy = false;
    state.wakeLeft = PET_WAKE_SECONDS;
  } else if (!state.sleepy && state.idleSeconds >= (opts?.sleepAfterSeconds ?? petSleepAfter(seed))) {
    state.sleepy = true;
  }

  const round = petRound(nowMs);
  const key = `${seed} ${round}${bounds ? ` ${bounds.minX} ${bounds.maxX} ${bounds.minY} ${bounds.maxY} ${bounds.walls?.map((w) => `${w.x},${w.y},${w.w},${w.h}`) ?? ""}` : ""}`;
  if (state.tour?.key !== key) state.tour = { key, value: petTour(seed, round, def, bounds) };
  const tour = state.tour.value;

  if (state.at && state.wakeLeft > 0) {
    state.wakeLeft -= dt;
    return restingPose(state.at, state.facing, seed, t, false);
  }
  const wanted = state.sleepy ? undefined : petLifePose(seed, nowMs, def, bounds, tour);
  const to = wanted ? { x: wanted.dx, y: wanted.dy } : tour.porch;
  const via = jump ? undefined : wayAround(state.at!, to, bounds);
  if (via) {
    let budget = Math.max(1, def.speed) * dt * (state.sleepy ? 1 : CATCH_UP);
    let at = state.at!;
    for (const next of via) {
      const dx = next.x - at.x;
      const dy = next.y - at.y;
      const d = Math.hypot(dx, dy);
      if (d > budget + 1e-6) {
        state.at = { x: at.x + (dx / d) * budget, y: at.y + (dy / d) * budget };
        const pose = walkingPose(state.at, dx, dy, t, def.fps, state.facing);
        state.facing = pose.facing;
        return pose;
      }
      budget -= d;
      at = next;
    }
  }
  state.at = to;
  if (wanted) {
    state.facing = wanted.facing;
    return wanted;
  }
  const first = state.facing === "left" ? PET_COLUMNS.sleepLeft : PET_COLUMNS.sleepRight;
  return { dx: to.x, dy: to.y, moving: false, facing: state.facing, mode: "sleep", column: first + (Math.floor(t / CALM_FRAME_SECONDS) % 2), flip: false };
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
//   roam -> (no company for PET_SLEEP_AFTER_SECONDS or a little more) -> go_sleep -> sleep
//   sleep/go_sleep -> (company, see petHasCompany) -> wake -> roam
// ---------------------------------------------------------------------------------------------------------------

/** Seconds without company before a pet goes to sleep. */
export const PET_SLEEP_AFTER_SECONDS = 20;
/** Each pet takes up to this much longer (seconds) to fall asleep, and to wake up: they don't all do it at once. */
export const PET_SLEEP_SPREAD_SECONDS = 8;
export const PET_WAKE_SPREAD_SECONDS = 1.5;
export const petSleepAfter = (seed: number) => PET_SLEEP_AFTER_SECONDS + PET_SLEEP_SPREAD_SECONDS * hash01(seed * 5 + 2);
export const petWakeDelay = (seed: number) => PET_WAKE_SPREAD_SECONDS * hash01(seed * 7 + 3);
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
  /** Seconds since it last had company, and of company while sleeping. */
  idleSeconds: number;
  companySeconds: number;
  seed: number;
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

export type PetRect = { x: number; y: number; w: number; h: number };

const inflate = (r: PetRect, m: number): PetRect => ({ x: r.x - m, y: r.y - m, w: r.w + 2 * m, h: r.h + 2 * m });
const insideRect = (x: number, y: number, r: PetRect) => x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h;

/** True when the segment a-b passes through the open interior of r (Liang-Barsky). */
function segmentHitsRect(ax: number, ay: number, bx: number, by: number, r: PetRect): boolean {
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
const routeAround = (fx: number, fy: number, tx: number, ty: number, box: PetRect) => findRoute(fx, fy, tx, ty, box) ?? [{ x: tx, y: ty }];

/** Like routeAround, using only stretches that are `clear`; undefined = there is no way. */
function findRoute(
  fx: number,
  fy: number,
  tx: number,
  ty: number,
  box: PetRect,
  clear: (a: Point, b: Point) => boolean = () => true,
): Point[] | undefined {
  if (!segmentHitsRect(fx, fy, tx, ty, box) && clear({ x: fx, y: fy }, { x: tx, y: ty })) return [{ x: tx, y: ty }];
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
    for (let i = 0; i + 1 < pts.length; i++) if (segmentHitsRect(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y, box) || !clear(pts[i], pts[i + 1])) return;
    let total = 0;
    for (let i = 0; i + 1 < pts.length; i++) total += len(pts[i], pts[i + 1]);
    if (total < bestLen) {
      bestLen = total;
      best = [...via, to];
    }
  };
  for (const c of corners) consider([c]);
  for (const a of corners) for (const b of corners) if (a !== b) consider([a, b]);
  return best;
}

/** Floor footprint of the house inflated by the walking margin. */
const houseBox = (house: PetHouseDef): PetRect => inflate(house.foot, PET_FOOT_MARGIN);

/** Where the cat sleeps when something stands in front of its cage: beside or behind it. */
const cageSides = ({ foot }: PetHouseDef): Point[] => {
  const gap = 2 * PET_FOOT_MARGIN;
  return [
    { x: foot.x + foot.w + gap, y: foot.y + foot.h - 10 },
    { x: foot.x - gap, y: foot.y + foot.h - 10 },
    { x: foot.x + foot.w / 2, y: foot.y - gap },
  ];
};

/** A random roam target: inside the roam radius, outside the cage footprint (with margin). */
export function pickRoamTarget(rand: () => number, house: PetHouseDef, radius = PET_ROAM_RADIUS, reachable: (to: Point) => boolean = () => true): Point {
  const box = houseBox(house);
  for (let i = 0; i < 30; i++) {
    const angle = rand() * Math.PI * 2;
    const dist = radius * (TARGET_MIN_RATIO + (1 - TARGET_MIN_RATIO) * rand());
    const x = Math.cos(angle) * dist;
    const y = Math.sin(angle) * dist;
    if (!insideRect(x, y, box) && reachable({ x, y })) return { x, y };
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
    companySeconds: 0,
    seed,
    restLeft: PET_ROAM_REST_MIN,
    path: [],
    rng: seed | 0,
  };
}

/**
 * Advance the cat by `dtMs`. `company` = a player is around (petHasCompany). Mutates `state` and returns the pose to draw (offset from the placed spot).
 */
export function stepPet(
  state: PetState,
  dtMs: number,
  company: boolean,
  def: Pick<PetDef, "roamRadius" | "speed"> & { house: PetHouseDef },
  /** `sleepAfterSeconds` is a test-only override of the idle time before sleeping (e2e must not wait 20 s). */
  opts?: {
    sleepAfterSeconds?: number;
    /** Boxes (px offsets) it walks around: the player's house may stand right beside the cage. */
    walls?: readonly PetRect[];
  },
): PetHousePose {
  const dt = Math.max(0, Math.min(dtMs, 1000)) / 1000;
  const house = def.house;
  const box = houseBox(house);
  const rand = () => nextRand(state);
  let moving = false;
  const open = opts?.walls?.length ? { minX: -Infinity, maxX: Infinity, minY: -Infinity, maxY: Infinity, walls: opts.walls } : undefined;
  const isOpen = (p: Point) => !open || isClear(p, p, open);
  const front = { x: house.sleep.dx, y: house.sleep.dy };
  const bed = [front, ...cageSides(house)].find(isOpen) ?? front;
  const wayTo = (to: Point) => (open ? findRoute(state.dx, state.dy, to.x, to.y, box, (a, b) => isClear(a, b, open)) : routeAround(state.dx, state.dy, to.x, to.y, box));
  // Its spot was built over, or it starts there: out of the wall.
  if (!isOpen({ x: state.dx, y: state.dy })) {
    state.dx = bed.x;
    state.dy = bed.y;
    state.path = [];
  }

  state.companySeconds = company && (state.mode === "sleep" || state.mode === "go_sleep") ? state.companySeconds + dt : 0;
  if (company) state.idleSeconds = 0;
  else state.idleSeconds += dt;

  if ((state.mode === "sleep" || state.mode === "go_sleep") && company && state.companySeconds >= petWakeDelay(state.seed)) {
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
    if (state.path.length === 0) state.path = wayTo(bed) ?? [bed];
    if (walk()) {
      state.dx = bed.x;
      state.dy = bed.y;
      state.mode = "sleep";
    }
  } else {
    // roam
    if (state.idleSeconds >= (opts?.sleepAfterSeconds ?? petSleepAfter(state.seed))) {
      state.mode = "go_sleep";
      state.path = wayTo(bed) ?? [bed];
      if (walk()) {
        state.dx = bed.x;
        state.dy = bed.y;
        state.mode = "sleep";
      }
    } else if (state.path.length > 0) {
      if (walk()) state.restLeft = PET_ROAM_REST_MIN + rand() * (PET_ROAM_REST_MAX - PET_ROAM_REST_MIN);
    } else {
      state.restLeft -= dt;
      if (state.restLeft <= 0) {
        const t = pickRoamTarget(rand, house, def.roamRadius, open && ((to) => !!wayTo(to)));
        state.path = wayTo(t) ?? wayTo(bed) ?? [bed];
      }
    }
  }
  return { dx: state.dx, dy: state.dy, moving, facing: state.facing, mode: state.mode };
}
