// The restaurant's chef NPC (T118), as a pure class: no Colyseus, no timers. BobaShopRoom feeds it a `ChefWorld`
// view every tick and applies the action it returns.
//
// Per job (one glass dish, the most urgent order's first missing one): fetch a glass at the shelf, then per dish part
// either add it straight from its crate or fetch it from the crate and "use" a machine for each cooking step (a
// virtual use: the real machine is never occupied), and finally carry the drink to the table (or the take-away
// counter) of an order still waiting for it. It walks Manhattan-style along the vertical lane `CHEF_LANE_X`.

import {
  CHEF_HOME,
  CHEF_LANE_X,
  CHEF_SPEED,
  EMPTY_HAND,
  PROCESSES,
  RESTAURANT_STATIONS,
  STAFF_PAUSE_SECONDS,
  StationType,
  chefStandPoint,
  chefTableStandPoint,
  getDish,
  isChefDish,
  makeContainer,
  parseFood,
  containerParts,
  type ChefStand,
  type Direction,
  type DishDef,
  type ProcessId,
  type StationDef,
} from "@boba/shared";

/** What the bot may look at each tick. */
export interface ChefWorld {
  /** true only during a restaurant shift. */
  working: boolean;
  /** Every order still running, with the menu ids it still awaits. */
  orders: { id: string; tableId: string; timeLeft: number; pending: string[] }[];
  /** Tables customers sit at: center and footprint height (decoration id -> shape). */
  tables: Map<string, { x: number; y: number; height: number }>;
}

/** The only thing the bot asks the room to change: serve a finished dish to an order. */
export interface ChefServeAction {
  kind: "serve";
  /** "" = take-away counter. */
  tableId: string;
  dishId: string;
}

/** The dish an order is waiting for that the chef is making right now. */
export interface ChefClaim {
  orderId: string;
  dishId: string;
}

interface Point {
  x: number;
  y: number;
}

interface Stop {
  kind: "glass" | "crate" | "process" | "serve";
  /** Mirrors Staff.want while heading to / standing at this stop. */
  want: string;
  point: Point;
  face: Direction;
  /** Seconds spent at the stop before its effect happens. */
  seconds: number;
  /** "crate" stops: the part that goes into the glass here (undefined when only fetching an ingredient). */
  part?: string;
  /** "process" stops: the machine's cooking method. */
  process?: ProcessId;
  /** "serve" stops: the order's table ("" = take-away). */
  tableId?: string;
}

const ARRIVE_EPSILON = 0.5;

const GLASS_SHELF = RESTAURANT_STATIONS.find((s) => s.type === StationType.Shelf && s.container === "glass") as StationDef;
const DELIVERY = RESTAURANT_STATIONS.find((s) => s.type === StationType.DeliveryCounter) as StationDef;

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export class ChefBot {
  x: number = CHEF_HOME.x;
  y: number = CHEF_HOME.y;
  direction: Direction = "down";
  held: string = EMPTY_HAND;
  want: string = "";
  /** The order dish being made, or null when idle (BobaShopRoom marks it in Order.staffMask). */
  claim: ChefClaim | null = null;

  private dish: DishDef | undefined;
  private stops: Stop[] = [];
  private index = 0;
  private path: Point[] = [];
  private pause = 0;

  /** Back home with empty hands and no job. */
  reset() {
    this.x = CHEF_HOME.x;
    this.y = CHEF_HOME.y;
    this.direction = "down";
    this.cancelJob();
    this.path = [];
  }

  get busy() {
    return this.stops.length > 0;
  }

  tick(dt: number, world: ChefWorld): ChefServeAction | null {
    if (!world.working) {
      this.reset();
      return null;
    }

    if (!this.busy) {
      const next = this.nextDish(world);
      if (next) this.startJob(next.dish, next.orderId, world);
      else {
        if (this.path.length === 0 && distance(this, CHEF_HOME) > ARRIVE_EPSILON) this.path = this.route(CHEF_HOME);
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

  /** The first missing glass dish of the most urgent order (tables that no longer exist are skipped). */
  private nextDish(world: ChefWorld): { dish: DishDef; orderId: string } | undefined {
    const orders = [...world.orders].sort((a, b) => a.timeLeft - b.timeLeft);
    for (const order of orders) {
      if (order.tableId && !world.tables.has(order.tableId)) continue;
      for (const id of order.pending) {
        const dish = getDish(id);
        if (dish && isChefDish(dish)) return { dish, orderId: order.id };
      }
    }
    return undefined;
  }

  private startJob(dish: DishDef, orderId: string, world: ChefWorld) {
    const stops: Stop[] = [];
    const stand = (def: StationDef) => chefStandPoint(def);
    const shelf = stand(GLASS_SHELF);
    stops.push({ kind: "glass", want: "glass", point: shelf, face: shelf.face, seconds: STAFF_PAUSE_SECONDS });
    for (const part of dish.parts) {
      const parsed = parseFood(part);
      if (!parsed) continue;
      const crate = RESTAURANT_STATIONS.find((s) => s.type === StationType.Crate && s.food === parsed.food);
      if (!crate) continue;
      const crateStand = stand(crate);
      const last = parsed.steps.length - 1;
      stops.push({
        kind: "crate",
        want: `food:${parsed.food}`,
        point: crateStand,
        face: crateStand.face,
        seconds: STAFF_PAUSE_SECONDS,
        part: parsed.steps.length === 0 ? part : undefined,
      });
      parsed.steps.forEach((process, i) => {
        stops.push({
          kind: "process",
          want: `process:${process}`,
          point: { x: 0, y: 0 },
          face: "right",
          seconds: Math.max(PROCESSES[process].seconds, STAFF_PAUSE_SECONDS),
          process,
          // The glass takes the finished part once its last step is done.
          part: i === last ? part : undefined,
        });
      });
    }
    stops.push({ kind: "serve", want: "serve", point: { x: 0, y: 0 }, face: "down", seconds: STAFF_PAUSE_SECONDS });
    this.dish = dish;
    this.claim = { orderId, dishId: dish.id };
    this.stops = stops;
    this.index = 0;
    this.beginStop(world);
  }

  private beginStop(world: ChefWorld) {
    const stop = this.stops[this.index];
    this.want = stop.want;
    if (stop.kind === "process") this.pickMachine(stop);
    if (stop.kind === "serve" && !this.aimServe(stop, world)) {
      this.cancelJob();
      return;
    }
    this.path = this.route(stop.point);
    this.pause = stop.seconds;
  }

  /** Aim a process stop at the nearest machine with that cooking method. */
  private pickMachine(stop: Stop) {
    let best: StationDef | undefined;
    for (const s of RESTAURANT_STATIONS) {
      if (s.type !== StationType.Cooker || s.process !== stop.process) continue;
      if (!best || distance(this, chefStandPoint(s)) < distance(this, chefStandPoint(best))) best = s;
    }
    if (!best) return;
    const stand = chefStandPoint(best);
    stop.point = { x: stand.x, y: stand.y };
    stop.face = stand.face;
  }

  /** Aim the serve stop at the most urgent order that still awaits the dish. false when no order awaits it any more. */
  private aimServe(stop: Stop, world: ChefWorld): boolean {
    const dishId = (this.dish as DishDef).id;
    let target: { id: string; tableId: string } | undefined;
    let best = Infinity;
    for (const o of world.orders) {
      if (!o.pending.includes(dishId)) continue;
      if (o.tableId && !world.tables.has(o.tableId)) continue;
      if (o.timeLeft < best) {
        best = o.timeLeft;
        target = o;
      }
    }
    if (target === undefined) return false;
    stop.tableId = target.tableId;
    this.claim = { orderId: target.id, dishId };
    const table = world.tables.get(target.tableId);
    const stand: ChefStand = table ? chefTableStandPoint(table) : chefStandPoint(DELIVERY);
    stop.point = { x: stand.x, y: stand.y };
    stop.face = stand.face;
    return true;
  }

  private finishStop(world: ChefWorld): ChefServeAction | null {
    const stop = this.stops[this.index];
    if (stop.kind === "serve") return this.serve(stop, world);

    if (stop.kind === "glass") this.held = makeContainer("glass", []);
    if (stop.part !== undefined) this.held = makeContainer("glass", [...containerParts(this.held), stop.part]);
    this.index++;
    this.beginStop(world);
    return null;
  }

  private serve(stop: Stop, world: ChefWorld): ChefServeAction | null {
    const dish = this.dish as DishDef;
    const tableId = stop.tableId as string;
    const stillAwaited =
      world.orders.some((o) => o.tableId === tableId && o.pending.includes(dish.id)) && (tableId === "" || world.tables.has(tableId));
    if (stillAwaited) {
      const action: ChefServeAction = { kind: "serve", tableId, dishId: dish.id };
      this.cancelJob();
      return action;
    }
    // Someone served this dish meanwhile: go to another order awaiting it, or drop the glass.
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
    this.dish = undefined;
    this.stops = [];
    this.index = 0;
  }

  // ---------------------------------------------------------------- Movement

  /** Waypoints to `to`: along the lane, up/down it, then to the stand point. */
  private route(to: Point): Point[] {
    const points: Point[] = [];
    let at: Point = { x: this.x, y: this.y };
    const add = (p: Point) => {
      if (distance(at, p) > ARRIVE_EPSILON) {
        points.push(p);
        at = p;
      }
    };
    add({ x: CHEF_LANE_X, y: at.y });
    add({ x: CHEF_LANE_X, y: to.y });
    add({ x: to.x, y: to.y });
    return points;
  }

  private walk(dt: number) {
    let budget = CHEF_SPEED * dt;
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
