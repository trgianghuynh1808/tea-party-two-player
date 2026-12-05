// The tea shop's staff NPC (T117, reworked in T123), as a pure class: no Colyseus, no timers. BobaShopRoom feeds it a
// `StaffWorld` view every tick and applies the action it returns.
//
// Per job (one whole drink, the most urgent order's first missing one): fetch an empty cup at a shelf, "use" the machine
// of every recipe step (toppings included; a virtual use: the real machine is never occupied), then carry the finished
// drink to the table (or the delivery counter) of an order still waiting for it.
// It walks Manhattan-style along the lane between the machine row and the counter row.

import {
  EMPTY_CUP,
  EMPTY_HAND,
  STAFF_HOME,
  STAFF_LANE_Y,
  STAFF_PAUSE_SECONDS,
  STAFF_SPEED,
  STATIONS,
  cupContents,
  getDrink,
  makeCup,
  staffDeliveryStandPoint,
  staffStandPoint,
  staffTableStandPoint,
  type Direction,
  type DrinkDef,
  type IngredientId,
  type StaffStand,
  type StationDef,
} from "@boba/shared";

/** What the bot may look at each tick. */
export interface StaffWorld {
  /** true only during a tea shop shift. */
  working: boolean;
  /** Every order still running, with the drink ids it still awaits. */
  orders: { id: string; tableId: string; timeLeft: number; pending: string[] }[];
  /** Tables customers sit at: center and footprint height (decoration id -> shape). */
  tables: Map<string, { x: number; y: number; height: number }>;
}

/** The only thing the bot asks the room to change: serve a finished drink to an order. */
export interface StaffServeAction {
  kind: "serve";
  /** "" = delivery counter (take-away). */
  tableId: string;
  drinkId: string;
}

/** The drink an order is waiting for that the bot is making right now. */
export interface StaffClaim {
  orderId: string;
  drinkId: string;
}

interface Point {
  x: number;
  y: number;
}

interface Stop {
  kind: "cup" | "ingredient" | "serve";
  /** Mirrors Staff.want while heading to / standing at this stop. */
  want: string;
  point: Point;
  /** Seconds spent at the stop before its effect happens. */
  seconds: number;
  face: Direction;
  ingredient?: IngredientId;
  /** "serve" stops: the order's table ("" = delivery counter). */
  tableId?: string;
}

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
  /** The order drink being made, or null when idle (BobaShopRoom marks it in Order.staffMask). */
  claim: StaffClaim | null = null;

  private drink: DrinkDef | undefined;
  private stops: Stop[] = [];
  private index = 0;
  private path: Point[] = [];
  private pause = 0;

  /** Back home with empty hands and no job. */
  reset() {
    this.x = STAFF_HOME.x;
    this.y = STAFF_HOME.y;
    this.direction = "down";
    this.cancelJob();
    this.path = [];
  }

  get busy() {
    return this.stops.length > 0;
  }

  tick(dt: number, world: StaffWorld): StaffServeAction | null {
    if (!world.working) {
      this.reset();
      return null;
    }

    if (!this.busy) {
      const next = this.nextDrink(world);
      if (next) this.startJob(next.drink, next.orderId, world);
      else {
        if (this.path.length === 0 && distance(this, STAFF_HOME) > ARRIVE_EPSILON) this.path = this.route(STAFF_HOME);
        this.walk(dt);
        return null;
      }
    }

    if (!this.busy) return null;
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

  /** The first missing drink of the most urgent order (tables that no longer exist are skipped). */
  private nextDrink(world: StaffWorld): { drink: DrinkDef; orderId: string } | undefined {
    const orders = [...world.orders].sort((a, b) => a.timeLeft - b.timeLeft);
    for (const order of orders) {
      if (order.tableId && !world.tables.has(order.tableId)) continue;
      for (const id of order.pending) {
        const drink = getDrink(id);
        if (drink) return { drink, orderId: order.id };
      }
    }
    return undefined;
  }

  private startJob(drink: DrinkDef, orderId: string, world: StaffWorld) {
    const stops: Stop[] = [];
    const shelf = this.nearestShelf();
    const shelfStand = staffStandPoint(shelf);
    stops.push({
      kind: "cup",
      want: "cup",
      point: shelfStand,
      seconds: STAFF_PAUSE_SECONDS,
      face: shelf.x < shelfStand.x ? "left" : "right",
    });
    for (const ingredient of drink.steps) {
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
    stops.push({ kind: "serve", want: "serve", point: { x: 0, y: 0 }, seconds: STAFF_PAUSE_SECONDS, face: "down" });
    this.drink = drink;
    this.claim = { orderId, drinkId: drink.id };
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
    if (stop.kind === "serve" && !this.aimServe(stop, world)) {
      this.cancelJob();
      return;
    }
    this.path = this.route(stop.point);
    this.pause = stop.seconds;
  }

  /** Aim the serve stop at the most urgent order that still awaits the drink. false when no order awaits it any more. */
  private aimServe(stop: Stop, world: StaffWorld): boolean {
    const drinkId = (this.drink as DrinkDef).id;
    let target: { id: string; tableId: string } | undefined;
    let best = Infinity;
    for (const o of world.orders) {
      if (!o.pending.includes(drinkId)) continue;
      if (o.tableId && !world.tables.has(o.tableId)) continue;
      if (o.timeLeft < best) {
        best = o.timeLeft;
        target = o;
      }
    }
    if (!target) return false;
    stop.tableId = target.tableId;
    this.claim = { orderId: target.id, drinkId };
    const table = world.tables.get(target.tableId);
    const stand: StaffStand = table ? staffTableStandPoint(table) : staffDeliveryStandPoint();
    stop.point = { x: stand.x, y: stand.y };
    stop.face = stand.face;
    return true;
  }

  private finishStop(world: StaffWorld): StaffServeAction | null {
    const stop = this.stops[this.index];
    if (stop.kind === "serve") return this.serve(stop, world);

    if (stop.kind === "cup") this.held = EMPTY_CUP;
    else this.held = makeCup([...cupContents(this.held), stop.ingredient as IngredientId]);
    this.index++;
    this.beginStop(world);
    return null;
  }

  private serve(stop: Stop, world: StaffWorld): StaffServeAction | null {
    const drink = this.drink as DrinkDef;
    const tableId = stop.tableId as string;
    const stillAwaited =
      world.orders.some((o) => o.tableId === tableId && o.pending.includes(drink.id)) && (tableId === "" || world.tables.has(tableId));
    if (stillAwaited) {
      const action: StaffServeAction = { kind: "serve", tableId, drinkId: drink.id };
      this.cancelJob();
      return action;
    }
    // Someone served this drink meanwhile: go to another order awaiting it, or drop the cup.
    if (!this.aimServe(stop, world)) {
      this.cancelJob();
      return null;
    }
    this.path = this.route(stop.point);
    this.pause = 0;
    return null;
  }

  /** Empty hands, no job. */
  private cancelJob() {
    this.held = EMPTY_HAND;
    this.want = "";
    this.claim = null;
    this.drink = undefined;
    this.stops = [];
    this.index = 0;
    this.pause = 0;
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
