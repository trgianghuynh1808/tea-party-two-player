// The tea shop's staff NPC (T117), as a pure class: no Colyseus, no timers. BobaShopRoom feeds it a `StaffWorld`
// view every tick and applies the action it returns.
//
// Per job (one cup): fetch an empty cup at a shelf, "use" each liquid machine of the recipe prefix (a virtual use:
// the real machine is never occupied), stop before the first topping, then carry the cup to an empty counter.
// It walks Manhattan-style along the lane between the machine row and the counter row.

import {
  EMPTY_CUP,
  EMPTY_HAND,
  STAFF_COUNTERS,
  STAFF_HOME,
  STAFF_LANE_Y,
  STAFF_PAUSE_SECONDS,
  STAFF_SPEED,
  STATIONS,
  cupContents,
  makeCup,
  staffNextCup,
  staffStandPoint,
  type Direction,
  type IngredientId,
  type StationDef,
} from "@boba/shared";

/** What the bot may look at each tick. */
export interface StaffWorld {
  /** true only during a tea shop shift. */
  working: boolean;
  /** Drink ids still awaited by every order (see pendingOrderDrinkIds). */
  pendingDrinkIds: string[];
  /** Every counter ("Bàn") in id order; item "" = free. */
  counters: { id: string; item: string }[];
}

/** The only thing the bot asks the room to change: put a cup on a free counter. */
export interface StaffPlaceAction {
  kind: "place";
  counterId: string;
  cup: string;
}

interface Point {
  x: number;
  y: number;
}

interface Stop {
  kind: "cup" | "ingredient" | "counter";
  /** Mirrors Staff.want while heading to / standing at this stop. */
  want: string;
  point: Point;
  /** Seconds spent at the stop before its effect happens. */
  seconds: number;
  face: Direction;
  ingredient?: IngredientId;
  counterId?: string;
}

/** Seconds to wait before looking for a free counter again. */
const COUNTER_RETRY_SECONDS = 0.5;
const ARRIVE_EPSILON = 0.5;

const SHELVES = STATIONS.filter((s) => s.type === "cup_shelf");
const MACHINES = new Map(STATIONS.filter((s) => s.ingredient).map((s) => [s.ingredient as IngredientId, s]));

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export class StaffBot {
  x: number = STAFF_HOME.x;
  y: number = STAFF_HOME.y;
  direction: Direction = "down";
  held: string = EMPTY_HAND;
  want: string = "";

  private stops: Stop[] = [];
  private index = 0;
  private path: Point[] = [];
  private pause = 0;

  /** Back home with empty hands and no job. */
  reset() {
    this.x = STAFF_HOME.x;
    this.y = STAFF_HOME.y;
    this.direction = "down";
    this.held = EMPTY_HAND;
    this.want = "";
    this.stops = [];
    this.index = 0;
    this.path = [];
    this.pause = 0;
  }

  get busy() {
    return this.stops.length > 0;
  }

  tick(dt: number, world: StaffWorld): StaffPlaceAction | null {
    if (!world.working) {
      this.reset();
      return null;
    }

    if (!this.busy) {
      const cup = staffNextCup(
        world.pendingDrinkIds,
        world.counters.map((c) => c.item),
        "",
      );
      if (cup) this.startJob(cup, world);
      else {
        this.want = "";
        if (this.path.length === 0 && distance(this, STAFF_HOME) > ARRIVE_EPSILON) this.path = this.route(STAFF_HOME);
        this.walk(dt);
        return null;
      }
    }

    if (this.path.length > 0) {
      this.walk(dt);
      if (this.path.length > 0) return null;
    }
    this.direction = this.stops[this.index].face;

    this.pause -= dt;
    if (this.pause > 0) return null;
    return this.finishStop(world);
  }

  // ---------------------------------------------------------------- Jobs

  private startJob(cup: string, world: StaffWorld) {
    const stops: Stop[] = [];
    const shelf = this.nearestShelf();
    stops.push({
      kind: "cup",
      want: "cup",
      point: staffStandPoint(shelf),
      seconds: STAFF_PAUSE_SECONDS,
      face: shelf.x < staffStandPoint(shelf).x ? "left" : "right",
    });
    for (const ingredient of cupContents(cup)) {
      const machine = MACHINES.get(ingredient) as StationDef;
      stops.push({
        kind: "ingredient",
        want: ingredient,
        point: staffStandPoint(machine),
        seconds: Math.max(machine.processSeconds ?? 0, STAFF_PAUSE_SECONDS),
        face: "up",
        ingredient,
      });
    }
    stops.push({ kind: "counter", want: "counter", point: { x: 0, y: 0 }, seconds: STAFF_PAUSE_SECONDS, face: "down" });
    this.stops = stops;
    this.index = 0;
    this.beginStop(world);
  }

  private nearestShelf(): StationDef {
    return SHELVES.reduce((best, s) => (distance(this, staffStandPoint(s)) < distance(this, staffStandPoint(best)) ? s : best));
  }

  private beginStop(world: StaffWorld) {
    const stop = this.stops[this.index];
    this.want = stop.want;
    if (stop.kind === "counter") this.pickCounter(stop, world);
    this.path = this.route(stop.point);
    this.pause = stop.seconds;
  }

  /** Aim the carry stop at the free counter nearest to where the staff member stands; keep the old one if none is free. */
  private pickCounter(stop: Stop, world: StaffWorld) {
    const free = world.counters.filter((c) => c.item === EMPTY_HAND);
    const options = free.length > 0 ? free : world.counters;
    let best: StationDef | undefined;
    for (const c of options) {
      const def = STAFF_COUNTERS.find((d) => d.id === c.id);
      if (def && (!best || Math.abs(def.x - this.x) < Math.abs(best.x - this.x))) best = def;
    }
    if (!best) return;
    stop.counterId = best.id;
    stop.point = staffStandPoint(best);
  }

  private finishStop(world: StaffWorld): StaffPlaceAction | null {
    const stop = this.stops[this.index];
    switch (stop.kind) {
      case "cup":
        this.held = EMPTY_CUP;
        break;
      case "ingredient":
        this.held = makeCup([...cupContents(this.held), stop.ingredient as IngredientId]);
        break;
      case "counter":
        return this.placeCup(stop, world);
    }
    this.index++;
    this.beginStop(world);
    return null;
  }

  private placeCup(stop: Stop, world: StaffWorld): StaffPlaceAction | null {
    const target = world.counters.find((c) => c.id === stop.counterId);
    if (target && target.item === EMPTY_HAND) {
      const action: StaffPlaceAction = { kind: "place", counterId: target.id, cup: this.held };
      this.held = EMPTY_HAND;
      this.want = "";
      this.stops = [];
      this.index = 0;
      return action;
    }
    // Someone used the counter meanwhile: go to another free one, or wait holding the cup.
    const before = stop.counterId;
    this.pickCounter(stop, world);
    const free = world.counters.some((c) => c.item === EMPTY_HAND);
    this.path = this.route(stop.point);
    this.pause = free && stop.counterId !== before ? 0 : COUNTER_RETRY_SECONDS;
    return null;
  }

  // ---------------------------------------------------------------- Movement

  /** Waypoints to `to`: up/down to the lane, along the lane, then up/down to the stand point. */
  private route(to: Point): Point[] {
    const points: Point[] = [];
    let at: Point = { x: this.x, y: this.y };
    const add = (p: Point) => {
      if (distance(at, p) > ARRIVE_EPSILON) {
        points.push(p);
        at = p;
      }
    };
    if (Math.abs(at.x - to.x) > ARRIVE_EPSILON) {
      add({ x: at.x, y: STAFF_LANE_Y });
      add({ x: to.x, y: STAFF_LANE_Y });
    }
    add({ x: to.x, y: to.y });
    return points;
  }

  private walk(dt: number) {
    let budget = STAFF_SPEED * dt;
    while (budget > 0 && this.path.length > 0) {
      const next = this.path[0];
      const dx = next.x - this.x;
      const dy = next.y - this.y;
      const dist = Math.hypot(dx, dy);
      if (Math.abs(dx) >= Math.abs(dy)) this.direction = dx < 0 ? "left" : "right";
      else this.direction = dy < 0 ? "up" : "down";
      if (dist <= budget) {
        this.x = next.x;
        this.y = next.y;
        this.path.shift();
        budget -= dist;
      } else {
        this.x += (dx / dist) * budget;
        this.y += (dy / dist) * budget;
        budget = 0;
      }
    }
  }
}
