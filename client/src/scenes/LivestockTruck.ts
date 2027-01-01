// Selling an animal: a worker fetches it from its pen, leads it to the truck, waves, and the truck drives off with it.
// Only a show: the animal is sold and paid for already. Several sold from one pen go together.

import type Phaser from "phaser";
import { LIVESTOCK, type LivestockBarnId, type LivestockWorkerLook, formatMoneyFull } from "@boba/shared";
import { walkPose } from "../fashion/sceneFashion";
import { WORKER_JOBS } from "./livestockFrames";
import { WORK_SPOTS, animalFrame, animalSpots, hasPose, type AnimalPose, type AnimalSet } from "./livestockArt";
import { GOODBYE, TRUCK, TRUCK_ROAD, WORKER_WAIT, along, headingOf, lengthOf, penRoute, truckRoute, workerRoute, type Heading, type Point } from "./livestockMotion";
import type { SpritePool, WorkerFigure } from "./LivestockPeople";

export interface SoldAnimal extends Point {
  id: number;
  set: AnimalSet;
  barn: LivestockBarnId;
  price: number;
}
interface Passenger extends SoldAnimal {
  route: Point[];
  heading: Heading;
}

type Phase = "idle" | "fetch" | "lead" | "load" | "drive" | "away" | "back";
/** px per second. */
const FETCH_SPEED = 230;
const ANIMAL_SPEED = 90;
const LEAD_SPEED = 120;
const LOAD_SECONDS = 0.45;
const DRIVE_SECONDS = 3;
const AWAY_SECONDS = 2;
const BACK_SECONDS = 2.4;
/** The first animal walks this far behind the worker, the others behind it. */
const ROPE = 46;
const GAP = 30;
/** More than this don't fit in the picture of the load. */
const SEATS = 3;
const MONEY_SECONDS = 2.6;

const homeOf = (worker: number): Point => WORKER_WAIT[worker % WORKER_WAIT.length];

const walkFrame = (set: AnimalSet, heading: Heading, clock: number): string => {
  const view = heading === "up" ? "back" : heading === "down" ? "front" : "side";
  return animalFrame(set, `${view}${[0, 1, 0, 3][Math.floor(clock * 8) % 4]}` as AnimalPose);
};

export class LivestockTruck {
  private phase: Phase = "idle";
  /** Seconds in this phase. */
  private clock = 0;
  private time = 0;
  private queue: SoldAnimal[] = [];
  private group: Passenger[] = [];
  private way: Point[] = [];
  private walked = 0;
  private money?: Phaser.GameObjects.Text;
  private readonly rope: Phaser.GameObjects.Graphics;
  /** The worker who does it. */
  worker: number | undefined;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly pool: SpritePool,
    private readonly sized: (px: number, text: Phaser.GameObjects.Text) => void,
  ) {
    this.rope = scene.add.graphics().setVisible(false);
  }

  add(sold: SoldAnimal): void {
    if (this.phase === "fetch" && this.group[0].barn === sold.barn) this.group.push(this.passenger(sold));
    else this.queue.push(sold);
  }

  /** `pick`: a worker who is free now (any if all are busy). Draws the truck and everyone on the way to it. */
  update(dt: number, looks: readonly LivestockWorkerLook[], figures: readonly WorkerFigure[], pick: () => number): void {
    this.time += dt;
    this.clock += dt;
    if (this.phase === "idle" && this.queue.length && looks.length) this.start(pick());
    const figure = this.worker === undefined ? undefined : figures[this.worker];
    const look = this.worker === undefined ? undefined : looks[this.worker];
    if (this.phase !== "idle" && this.phase !== "away" && this.phase !== "back" && (!figure || !look)) return this.reset(); // the farm changed hands
    if (figure && look) this.step(dt, figure, look);
    this.drawTruck();
    this.drawRope(figure);
    this.updateMoney(dt);
  }

  private to(phase: Phase): void {
    this.phase = phase;
    this.clock = 0;
  }

  private passenger(sold: SoldAnimal): Passenger {
    return { ...sold, route: penRoute(sold.barn, sold, truckRoute(sold.barn)[0], sold.set.startsWith("vit")), heading: "right" };
  }

  private start(worker: number): void {
    const { barn } = this.queue[0];
    this.group = this.queue.filter((s) => s.barn === barn).map((s) => this.passenger(s));
    this.queue = this.queue.filter((s) => s.barn !== barn);
    this.worker = worker;
    this.way = workerRoute(barn, truckRoute(barn)[0], homeOf(worker)).slice(0, 3);
    this.walked = 0;
    this.to("fetch");
  }

  private step(dt: number, figure: WorkerFigure, look: LivestockWorkerLook): void {
    const walk = (speed: number, way = this.way) => {
      this.walked += speed * dt;
      return along(way, this.walked);
    };
    switch (this.phase) {
      case "fetch": {
        const p = walk(FETCH_SPEED);
        const there = this.walked >= lengthOf(this.way);
        figure.show(look, walkPose(there ? "right" : p.heading, there ? 0 : this.clock * 1.5 + 0.01), p.x, p.y);
        const waiting = this.group.map((a) => this.walkOut(a, dt));
        for (const a of this.group) this.pool.draw(walkFrame(a.set, a.heading, a.route.length ? this.time : 0), a.x, a.y, a.y, a.heading === "left");
        if (there && waiting.every(Boolean)) {
          this.way = truckRoute(this.group[0].barn);
          this.walked = ROPE;
          this.to("lead");
        }
        return;
      }
      case "lead": {
        const p = walk(LEAD_SPEED);
        const end = lengthOf(this.way);
        figure.show(look, walkPose(this.walked >= end ? "right" : p.heading, this.walked >= end ? 0 : this.clock + 0.01, true), p.x, p.y);
        this.group.forEach((a, i) => {
          const at = along(this.way, this.walked - ROPE - i * GAP);
          Object.assign(a, { x: at.x, y: at.y, heading: at.heading });
          this.pool.draw(walkFrame(a.set, at.heading, this.time), at.x, at.y, at.y, at.heading === "left");
        });
        if (this.walked - ROPE - (this.group.length - 1) * GAP >= end) this.to("load");
        return;
      }
      case "load": {
        figure.show(look, "walk_down_1", GOODBYE.x, GOODBYE.y);
        const share = Math.min(1, this.clock / LOAD_SECONDS);
        this.group.forEach((a, i) => {
          const seat = this.seat(i);
          const lift = Math.sin(share * Math.PI) * 14;
          this.pool.draw(animalFrame(a.set, "side0"), a.x + (seat.x - a.x) * share, a.y + (seat.y - a.y) * share - lift, TRUCK.y - 0.2 + i * 0.01, true);
        });
        if (share < 1) return;
        this.showMoney(this.group.reduce((sum, a) => sum + a.price, 0));
        this.to("drive");
        return;
      }
      case "drive": {
        const { ms, frames } = WORKER_JOBS.ban;
        figure.show(look, frames[Math.floor((this.clock * 1000) / ms) % frames.length].pose, GOODBYE.x, GOODBYE.y);
        if (this.clock < DRIVE_SECONDS) return;
        this.group = [];
        this.way = [GOODBYE, { x: 118, y: 466 }, { x: 76, y: 332 }, homeOf(this.worker!)];
        this.walked = 0;
        this.to("away");
        return;
      }
      case "away":
      case "back": {
        // The worker goes home meanwhile.
        const p = walk(LEAD_SPEED);
        if (this.walked >= lengthOf(this.way)) this.worker = undefined;
        else figure.show(look, walkPose(p.heading, this.clock + 0.01), p.x, p.y);
      }
    }
  }

  /** The animal walks to the gate by itself; true once there. */
  private walkOut(a: Passenger, dt: number): boolean {
    let left = ANIMAL_SPEED * dt;
    while (a.route.length && left > 0) {
      const [next] = a.route;
      const [dx, dy] = [next.x - a.x, next.y - a.y];
      const length = Math.hypot(dx, dy);
      if (length > 0.5) a.heading = headingOf(dx, dy);
      if (length <= left) {
        [a.x, a.y] = [next.x, next.y];
        a.route.shift();
      } else {
        a.x += (dx * left) / length;
        a.y += (dy * left) / length;
      }
      left -= length;
    }
    return !a.route.length;
  }

  private seat(i: number): Point {
    const [dx, dy] = WORK_SPOTS.truck;
    return { x: TRUCK.x + dx + (i % SEATS) * (this.group.length > 1 ? 13 : 0) - (this.group.length > 1 ? 8 : 0), y: TRUCK.y + dy };
  }

  /** Where the truck is; undefined while it is out of the picture. */
  private place(): (Point & { rolling: boolean }) | undefined {
    if (this.phase === "away") {
      if (this.clock >= AWAY_SECONDS) this.to("back");
      return undefined;
    }
    const length = lengthOf(TRUCK_ROAD);
    if (this.phase === "drive") return { ...along(TRUCK_ROAD, length * Math.min(1, this.clock / DRIVE_SECONDS) ** 1.7), rolling: true };
    if (this.phase === "back") {
      const share = this.clock / BACK_SECONDS;
      if (share < 1) return { ...along(TRUCK_ROAD, length * (1 - share) ** 1.7), rolling: true };
      if (this.worker === undefined) this.to("idle");
    }
    return { ...TRUCK, rolling: false };
  }

  private drawTruck(): void {
    const at = this.place();
    if (!at) return;
    const wheel = at.rolling ? Math.floor(this.time * 9) % 4 : 0;
    if (this.phase === "drive") {
      this.group.slice(0, SEATS).forEach((a, i) => {
        const seat = this.seat(i);
        const pose = hasPose(a.set, "blink") && Math.floor(this.time * 2) % 4 === 0 ? "blink" : "side0";
        this.pool.draw(animalFrame(a.set, pose), at.x + seat.x - TRUCK.x, at.y + seat.y - TRUCK.y - (wheel % 2), at.y - 0.2 + i * 0.01, true);
      });
    }
    this.pool.draw(`truck${wheel}`, at.x, at.y, at.y);
  }

  private drawRope(figure: WorkerFigure | undefined): void {
    const { hand } = figure ?? {};
    const shown = this.phase === "lead" && !!hand;
    this.rope.setVisible(shown);
    if (!shown || !figure || !hand) return;
    const [first] = this.group;
    const { neck } = animalSpots(first.set);
    drawRope(this.rope, hand, { x: first.x + (first.heading === "left" ? -neck.x : neck.x), y: first.y + neck.y }, Math.max(figure.y, first.y) + 0.1);
  }

  private showMoney(amount: number): void {
    this.money?.destroy();
    this.money = this.scene.add
      .text(LIVESTOCK.x + TRUCK.x, TRUCK.y - 62, `+${formatMoneyFull(amount)}`, { fontFamily: "sans-serif", fontSize: "18px", fontStyle: "bold", color: "#fff3c4", stroke: "#3d2c29", strokeThickness: 4 })
      .setOrigin(0.5, 1)
      .setDepth(9000);
    this.sized(18, this.money);
    this.money.setData("age", 0);
  }

  private updateMoney(dt: number): void {
    if (!this.money) return;
    const age = this.money.getData("age") + dt;
    this.money.setData("age", age).setY(TRUCK.y - 62 - age * 16).setAlpha(Math.min(1, (MONEY_SECONDS - age) * 2));
    if (age < MONEY_SECONDS) return;
    this.money.destroy();
    this.money = undefined;
  }

  /** What is shown (test hook). */
  info(): { phase: Phase; cargo: number[]; waiting: number } {
    return { phase: this.phase, cargo: this.group.map((a) => a.id), waiting: this.queue.length };
  }

  /** The player left: whatever is still on its way is gone. */
  reset(): void {
    this.phase = "idle";
    this.queue = [];
    this.group = [];
    this.worker = undefined;
    this.rope.setVisible(false);
    this.money?.destroy();
    this.money = undefined;
  }

  destroy(): void {
    this.reset();
    this.rope.destroy();
  }
}

/** A slack rope between a hand and a neck (area coordinates). */
export function drawRope(g: Phaser.GameObjects.Graphics, hand: Point, neck: Point, depth: number): void {
  const x = LIVESTOCK.x;
  g.clear().lineStyle(2, 0x8a5a34).beginPath();
  g.moveTo(x + hand.x, hand.y).lineTo(x + (hand.x + neck.x) / 2, Math.max(hand.y, neck.y) + 4).lineTo(x + neck.x, neck.y).strokePath();
  if (g.depth !== depth) g.setDepth(depth);
}
