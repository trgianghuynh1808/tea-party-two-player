// Where the animals and workers of the livestock farm stand and walk. Pure rules, no Phaser: the server does not know
// where an animal is, so every client works it out from the same things (the synced farm, the server's clock, the
// animal's id) and both players see the same herd. All coordinates are in the area (0..960, 0..600).

import {
  LIVESTOCK_BARNS,
  getLivestockAnimal,
  livestockStage,
  type LivestockAnimal,
  type LivestockBarnId,
  type Rect,
} from "@boba/shared";
import { LIVESTOCK_LAYOUT } from "./livestockFrames";

export interface Point {
  x: number;
  y: number;
}
const at = (x: number, y: number): Point => ({ x, y });

/** The barns under their names in the pictures' table. */
export const BARN_ART = { coop: "ga_vit", pen: "de_cuu", sty: "heo", cowshed: "bo" } as const satisfies Record<LivestockBarnId, string>;

interface PenPlan {
  /** Feet of the animals stay in here. */
  box: Rect;
  /** Middle of the gate: just inside it, and on the path in front of it. */
  gate: Point;
  outside: Point;
  /** Foot boxes nobody walks through. */
  solid: Rect[];
  /** Places to stand and graze, to sleep at night, and to be milked, shorn or collected from (a worker fits on the left). */
  spots: Point[];
  beds: Point[];
  service: Point[];
  /** Ground in front of the house that gets swept. */
  sweep: Point;
}

const PATH_Y = 332;
const box = (left: number, top: number, right: number, bottom: number): Rect => ({ left, top, right, bottom });
/** Water and hay stand on their foot row. */
const POND = box(376, 208, 500, 267);

export const PEN_PLANS: Record<LivestockBarnId, PenPlan> = {
  coop: {
    box: box(214, 100, 508, 296),
    gate: at(376, 290),
    outside: at(376, PATH_Y),
    solid: [box(205, 80, 319, 178), box(278, 194, 334, 208), box(418, 138, 464, 152), POND],
    spots: [
      at(236, 200), at(228, 244), at(262, 268), at(302, 254), at(342, 238), at(350, 184), at(336, 130), at(384, 122), at(392, 172),
      at(346, 280), at(478, 196), at(492, 158), at(490, 118), at(492, 284), at(432, 188), at(440, 124),
    ],
    beds: [at(234, 194), at(270, 192), at(350, 192), at(244, 220), at(354, 220), at(300, 236), at(262, 250), at(338, 256), at(222, 264), at(388, 192)],
    service: [at(360, 114), at(402, 114), at(444, 114), at(486, 114), at(352, 150), at(394, 152), at(490, 156), at(490, 192), at(352, 186), at(394, 188)],
    sweep: at(262, 200),
  },
  cowshed: {
    box: box(584, 100, 926, 296),
    gate: at(736, 290),
    outside: at(736, PATH_Y),
    solid: [box(560, 80, 717, 212), box(744, 184, 800, 198), box(846, 158, 892, 172), box(858, 100, 904, 120), box(800, 98, 838, 114)],
    spots: [at(612, 262), at(678, 266), at(742, 246), at(808, 272), at(876, 268), at(842, 222), at(906, 214), at(770, 150)],
    beds: [at(606, 262), at(716, 252), at(764, 268), at(814, 232)],
    service: [at(668, 254), at(744, 268), at(822, 254), at(894, 266)],
    sweep: at(640, 236),
  },
  pen: {
    box: box(214, 398, 508, 566),
    gate: at(376, 400),
    outside: at(376, PATH_Y),
    solid: [box(202, 380, 334, 484), box(364, 446, 420, 458), box(448, 430, 494, 442), box(446, 536, 488, 548)],
    spots: [at(240, 518), at(292, 542), at(342, 522), at(392, 552), at(424, 508), at(482, 502), at(352, 416), at(430, 416), at(246, 556), at(350, 486)],
    beds: [at(332, 502), at(302, 530), at(380, 528), at(446, 506), at(420, 552), at(250, 514)],
    service: [at(276, 520), at(352, 528), at(432, 512), at(300, 560), at(398, 560), at(474, 502)],
    sweep: at(268, 508),
  },
  sty: {
    box: box(580, 398, 926, 566),
    gate: at(736, 400),
    outside: at(736, PATH_Y),
    solid: [box(562, 380, 701, 480), box(714, 442, 770, 456), box(878, 412, 924, 426)],
    // Nobody stops at the bottom right: a phone's action button lies over it (and over most of the mud).
    spots: [at(612, 518), at(668, 542), at(726, 522), at(776, 552), at(788, 508), at(800, 422), at(848, 420), at(622, 558)],
    beds: [at(706, 506), at(662, 532), at(752, 538), at(612, 512)],
    service: [at(640, 518), at(704, 544), at(764, 526), at(716, 498)],
    sweep: at(632, 506),
  },
};
/** Ducks swim here. */
export const SWIM_SPOTS: readonly Point[] = [at(408, 240), at(440, 232), at(464, 250), at(430, 258)];
export const inPond = ({ x, y }: Point): boolean => ((x - 438) / 56) ** 2 + ((y - 238) / 25) ** 2 < 1;

/** The workers' door, where each of them waits for work, and the steps at the mill. */
export const WORKER_DOOR = at(76, 156);
export const WORKER_WAIT: readonly Point[] = [at(76, 166), at(42, 178), at(76, 206)];
export const SCALE = at(LIVESTOCK_LAYOUT.scale[0], LIVESTOCK_LAYOUT.scale[1]);
export const MILL = at(LIVESTOCK_LAYOUT.mill[0], LIVESTOCK_LAYOUT.mill[1]);
export const TRUCK = at(LIVESTOCK_LAYOUT.truck[0], LIVESTOCK_LAYOUT.truck[1]);
export const troughOf = (barn: LivestockBarnId): Point => {
  const [x, y] = LIVESTOCK_LAYOUT.troughs[BARN_ART[barn]];
  return at(x, y);
};

// ---------------------------------------------------------------- Chance without a dice

/** 0 <= n < 1, always the same for the same numbers. */
export function chance(...seeds: number[]): number {
  let h = 0x811c9dc5;
  for (const s of seeds) {
    h = Math.imul(h ^ (s | 0), 0x01000193);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h ^= h >>> 13;
  }
  return (h >>> 0) / 4294967296;
}

// ---------------------------------------------------------------- Who stands where

/** A place of its own (0..capacity - 1) for every animal of a barn; it stays the same while others come and go. */
export function seatsOf(animals: readonly LivestockAnimal[]): Map<number, number> {
  const seats = new Map<number, number>();
  for (const { id: barn, capacity } of LIVESTOCK_BARNS) {
    const taken = new Set<number>();
    for (const a of animals) {
      if (getLivestockAnimal(a.species)?.barn !== barn) continue;
      let seat = a.id % capacity;
      for (let i = 0; i < capacity && taken.has(seat); i++) seat = (seat + 1) % capacity;
      taken.add(seat);
      seats.set(a.id, seat);
    }
  }
  return seats;
}

/** Everybody moves on to another place once per slot, each at a time of its own. */
export const ROAM_SLOT_MS = 24_000;
const ROAM_SPREAD_MS = 14_000;
const shuffles = new Map<LivestockBarnId, { slot: number; order: number[] }[]>();

/** The barn's spots in the order of this slot (the last two slots are kept: animals change over one by one). */
function spotOrder(barn: LivestockBarnId, slot: number): number[] {
  let kept = shuffles.get(barn);
  if (!kept) shuffles.set(barn, (kept = []));
  const known = kept.find((k) => k.slot === slot);
  if (known) return known.order;
  const order = PEN_PLANS[barn].spots.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(chance(slot, i, barn.length) * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  kept.push({ slot, order });
  if (kept.length > 2) kept.shift();
  return order;
}

export type AnimalAct = "stand" | "front" | "graze" | "eat" | "sleep" | "nest" | "swim" | "wait" | "hungry";
export interface AnimalGoal extends Point {
  act: AnimalAct;
  /** Which way it looks once there. */
  left: boolean;
}

/** How long an animal is seen at the trough at the start of a meal (a meal itself lasts minutes). */
export const EAT_SHOW_MS = 22_000;
/** Room at the trough: side and row of each place; the others eat grass. */
const TROUGH_ROWS = [8, 8, -5, -5, 20, 20];
const REACH: Record<string, number> = { chicken: 24, duck: 24, goat: 36, sheep: 36, pig: 36, cow: 46 };
const AGE_REACH = { baby: 0.78, teen: 0.88, adult: 1, old: 1 };

export interface HerdMoment {
  /** Server clock (unix ms). */
  now: number;
  night: boolean;
  seat: number;
  /** Ducks: place among the ducks, and how many there are. */
  duck?: { index: number; count: number };
}

function atTrough(a: LivestockAnimal, barn: LivestockBarnId, seat: number): AnimalGoal | undefined {
  if (seat >= TROUGH_ROWS.length) return undefined;
  const trough = troughOf(barn);
  const right = seat % 2 === 1;
  const reach = REACH[a.species] * AGE_REACH[livestockStage(a.level)];
  return { x: Math.round(trough.x + (right ? reach : -reach)), y: trough.y + TROUGH_ROWS[seat], act: "eat", left: right };
}

/** What an animal nobody works with does now. */
export function animalGoal(a: LivestockAnimal, { now, night, seat, duck }: HerdMoment): AnimalGoal {
  const def = getLivestockAnimal(a.species)!;
  const { barn } = def;
  const plan = PEN_PLANS[barn];
  if (night) return { ...plan.beds[seat], act: "sleep", left: chance(a.id, 5) < 0.5 };
  if (barn === "coop" && a.ready > 0) return { ...plan.service[seat], act: "nest", left: false };
  if (!a.eatUntil) {
    const goal = atTrough(a, barn, seat);
    if (goal) return { ...goal, act: "hungry" };
  } else {
    const eaten = now - (a.eatUntil - def.mealSeconds * 1000);
    if (eaten >= 0 && eaten < EAT_SHOW_MS) {
      const goal = atTrough(a, barn, seat);
      if (goal) return goal;
    }
  }
  const slot = Math.floor((now - chance(a.id, 1) * ROAM_SPREAD_MS) / ROAM_SLOT_MS);
  const left = chance(a.id, slot, 2) < 0.5;
  if (duck) {
    // The ducks take turns in the water.
    const turn = (duck.index + slot) % Math.max(duck.count, 6);
    if (turn < SWIM_SPOTS.length) return { ...SWIM_SPOTS[turn], act: "swim", left };
  }
  const order = spotOrder(barn, slot);
  const mood = chance(a.id, slot, 3);
  const act: AnimalAct = !a.eatUntil ? "hungry" : mood < 0.4 ? "graze" : mood < 0.72 ? "stand" : mood < 0.9 ? "front" : "sleep";
  return { ...plan.spots[order[seat % order.length]], act, left };
}

// ---------------------------------------------------------------- Walking

const inside = (p: Point, r: Rect): boolean => p.x > r.left && p.x < r.right && p.y > r.top && p.y < r.bottom;

/** Whether the straight line from a to b goes through a box. */
export function crosses(a: Point, b: Point, r: Rect): boolean {
  let from = 0;
  let to = 1;
  for (const [start, delta, low, high] of [[a.x, b.x - a.x, r.left, r.right], [a.y, b.y - a.y, r.top, r.bottom]]) {
    if (delta === 0) {
      if (start <= low || start >= high) return false;
      continue;
    }
    const [t1, t2] = [(low - start) / delta, (high - start) / delta];
    from = Math.max(from, Math.min(t1, t2));
    to = Math.min(to, Math.max(t1, t2));
  }
  return from < to;
}

/** The way on foot inside a pen, around its house, troughs and pond; ends at `to`. */
export function penRoute(barn: LivestockBarnId, from: Point, to: Point, swims = false): Point[] {
  const plan = PEN_PLANS[barn];
  // Whatever one of the ends stands in (a spot right at the trough) is not in the way.
  const solid = plan.solid.filter((r) => !(swims && r === POND) && !inside(from, r) && !inside(to, r));
  const free = (a: Point, b: Point) => !solid.some((r) => crosses(a, b, r));
  if (free(from, to)) return [to];
  const nodes = [from, ...plan.spots, ...plan.beds, plan.gate, to];
  const cost = nodes.map((_, i) => (i ? Infinity : 0));
  const before = nodes.map(() => -1);
  const open = new Set(nodes.keys());
  while (open.size) {
    let best = -1;
    for (const i of open) if (best < 0 || cost[i] < cost[best]) best = i;
    open.delete(best);
    if (cost[best] === Infinity || best === nodes.length - 1) break;
    for (const i of open) {
      const length = cost[best] + Math.hypot(nodes[i].x - nodes[best].x, nodes[i].y - nodes[best].y);
      if (length < cost[i] && free(nodes[best], nodes[i])) {
        cost[i] = length;
        before[i] = best;
      }
    }
  }
  const route: Point[] = [];
  for (let i = nodes.length - 1; i > 0; i = before[i]) {
    route.unshift(nodes[i]);
    if (before[i] < 0) return [to];
  }
  return route;
}

/** From the workers' door to a place in a pen, along the paths. */
export const workerRoute = (barn: LivestockBarnId, to: Point, from = WORKER_DOOR): Point[] => {
  const { gate, outside } = PEN_PLANS[barn];
  return [from, at(76, PATH_Y), outside, gate, ...penRoute(barn, gate, to)];
};
export const millRoute = (to: Point, from = WORKER_DOOR): Point[] => [from, at(76, 256), to];

export type Heading = "left" | "right" | "up" | "down";
export const headingOf = (dx: number, dy: number): Heading => (Math.abs(dx) * 1.2 >= Math.abs(dy) ? (dx < 0 ? "left" : "right") : dy < 0 ? "up" : "down");

export const lengthOf = (route: readonly Point[]): number =>
  route.reduce((sum, p, i) => (i ? sum + Math.hypot(p.x - route[i - 1].x, p.y - route[i - 1].y) : 0), 0);

/** The point `distance` px along a route, and which way one walks there. */
export function along(route: readonly Point[], distance: number): Point & { heading: Heading } {
  let left = Math.max(0, distance);
  let heading: Heading = "down";
  for (let i = 1; i < route.length; i++) {
    const [a, b] = [route[i - 1], route[i]];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (!length) continue;
    heading = headingOf(b.x - a.x, b.y - a.y);
    if (left <= length) return { x: a.x + ((b.x - a.x) * left) / length, y: a.y + ((b.y - a.y) * left) / length, heading };
    left -= length;
  }
  return { ...route[route.length - 1], heading };
}

// ---------------------------------------------------------------- Weighing a pig (the scale stands outside the pens)

/** Share of the way out after which the worker has the pig on the rope, and of the way home after which it is back in. */
export const WEIGH_PICKUP = 0.55;
export const WEIGH_RETURN = 0.4;
const STY = PEN_PLANS.sty;
/** The pig stands on the scale, the worker on its left (WORK_SPOTS.scale, job "can"). */
const PIG_WAY = [STY.gate, at(736, 340), at(SCALE.x - 8, SCALE.y - 10)];
const LEAD_WAY = [at(736, 372), at(736, 350), at(SCALE.x - 64, SCALE.y - 2)];
const FETCH_WAY = [WORKER_DOOR, at(76, PATH_Y), at(700, PATH_Y), LEAD_WAY[0]];

export interface WeighMoment {
  worker: Point & { heading: Heading };
  /** Undefined while the pig walks by itself (to the gate, or back in its pen). */
  pig?: Point & { heading: Heading };
}

/** Both of them while going out (`p` 0..1) or coming home. */
export function weighMoment(phase: "going" | "returning", p: number): WeighMoment {
  const on = (way: readonly Point[], share: number) => along(way, lengthOf(way) * Math.min(1, Math.max(0, share)));
  if (phase === "going") {
    if (p < WEIGH_PICKUP) return { worker: on(FETCH_WAY, p / WEIGH_PICKUP) };
    const share = (p - WEIGH_PICKUP) / (1 - WEIGH_PICKUP);
    return { worker: on(LEAD_WAY, share), pig: on(PIG_WAY, share) };
  }
  if (p < WEIGH_RETURN) {
    const share = p / WEIGH_RETURN;
    return { worker: on([...LEAD_WAY].reverse(), share), pig: on([...PIG_WAY].reverse(), share) };
  }
  return { worker: on([...FETCH_WAY].reverse(), (p - WEIGH_RETURN) / (1 - WEIGH_RETURN)) };
}

// ---------------------------------------------------------------- To the truck

/** From a pen's gate to the back of the truck. */
export const truckRoute = (barn: LivestockBarnId): Point[] => [PEN_PLANS[barn].gate, PEN_PLANS[barn].outside, at(118, PATH_Y), at(118, 466), at(166, 484)];
/** Where whoever brought the animal waves goodbye. */
export const GOODBYE = at(172, 476);
/** Out through the opening in the fence at the bottom left. */
export const TRUCK_ROAD: readonly Point[] = [TRUCK, at(104, 540), at(66, 600), at(56, 680)];
