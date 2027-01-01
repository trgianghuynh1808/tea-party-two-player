import Phaser from "phaser";
import type { Room } from "@colyseus/sdk";
import {
  LIVESTOCK,
  LIVESTOCK_ACTION,
  LIVESTOCK_ANIMALS,
  LIVESTOCK_BARNS,
  LIVESTOCK_EXIT_ZONE,
  LIVESTOCK_GATE,
  LIVESTOCK_GATE_DOOR_X,
  LIVESTOCK_MILL_PRICE,
  LIVESTOCK_RESULT,
  LIVESTOCK_SCENE,
  PET_ATLAS,
  emptyLivestockSave,
  getLivestockAnimal,
  livestockBarnCount,
  livestockFromState,
  livestockStage,
  livestockWorkerViews,
  weatherOfSlot,
  type DecorLight,
  type LivestockAnimal,
  type LivestockBarnId,
  type LivestockMessage,
  type LivestockResultEvent,
  type LivestockSave,
  type LivestockSceneEvent,
  formatPrice,
} from "@boba/shared";
import type { BobaShopState } from "@boba/shared/schema";
import { Ticker, gfx } from "../graphics";
import { isTouchDevice } from "../input/TouchControls";
import { noelFarmArt } from "../noel/farmSnow";
import { MILL_NAME } from "../ui/livestockView";
import { SERVER_NOW_KEY, WORKER_HOUSE_KEY } from "./FarmView";
import type { LightSource } from "./LightView";
import { LivestockPeople, SpritePool, type AnimalAtWork } from "./LivestockPeople";
import { LivestockTruck, drawRope } from "./LivestockTruck";
import {
  ART_AGE,
  ART_KIND,
  LIVESTOCK_ART_KEY,
  LIVESTOCK_BACKGROUND_KEY,
  LIVESTOCK_LAYOUT,
  animalFrame,
  animalSet,
  animalSpots,
  ensureLivestockArt,
  hasPose,
  millLayers,
  type AnimalPose,
  type AnimalSet,
  type ArtKind,
  type PropFrame,
} from "./livestockArt";
import { BARN_ART, MILL, PEN_PLANS, animalGoal, chance, headingOf, inPond, penRoute, seatsOf, type AnimalAct, type AnimalGoal, type Heading, type Point } from "./livestockMotion";
import { PET_ATLAS_KEY, ensurePetAtlas } from "./petArt";

/**
 * Window event: somebody wants the farm's panel. Sent by a tap on an animal that is far away or petted already (with its
 * `id`), on the mill or its sign (with `section`), on a worker, a barn or the workers' house (with nothing).
 */
export const LIVESTOCK_OPEN = "livestock-open";
export interface LivestockOpenDetail {
  id?: number;
  /** The mill: where to buy it, or its card once it is there. */
  section?: "mill";
}

/** How near a player must stand to pet an animal (px between the feet). */
export const LIVESTOCK_PET_REACH = 96;

const GROUND_DEPTH = -1000;
const FLAT_DEPTH = -950;
const HEART_DEPTH = 9000;
const HEART_MS = 1100;
/** The pictures are fetched when the player comes this near to the gate outside: just before it is in view. */
const LOAD_DISTANCE = 720;
const READ_FPS = 8;
/** px per second: strolling, and called by a worker or to the trough. */
const STROLL = { chicken: 34, duck: 32, goat: 40, sheep: 34, pig: 34, cow: 32 } as const;
const HURRY = 105;
/** Not bought yet: the picture is only a hint of what will stand there. */
const GHOST_ALPHA = 0.38;
const PET_REPEAT_MS = 400;
const TAP_MS = 450;
const TAP_PX = 14;
const TAP_MARGIN = isTouchDevice() ? 12 : 4;
/** A sold animal's picture waits this long for the news that it was sold, before it is just gone. */
const GONE_MS = 1200;

const BARN_LABELS: Record<LivestockBarnId, string> = { coop: "Gà, vịt", pen: "Dê, cừu", sty: "Heo", cowshed: "Bò" };
/** On the rails above the lower pens: the action buttons cover the bottom of the view. */
const LABEL_AT: Record<LivestockBarnId, Point> = { coop: { x: 200, y: 298 }, cowshed: { x: 560, y: 298 }, pen: { x: 200, y: 370 }, sty: { x: 560, y: 370 } };
/**
 * Above the mill (bottom right corner). On phones it is about 175 px wide: it ends before the coop (x 211) and stays
 * under the door of the workers' house (y 138). Once the mill is there it hangs higher, clear of the heap of crops.
 */
const MILL_LABEL_AT = { x: 208, offerY: MILL.y - 66, y: MILL.y - 84 } as const;
const MILL_LABEL_DEPTH = 201;
/** Which pen a prop belongs to. */
const barnAt = (x: number, y: number): LivestockBarnId => (x < 540 ? (y < 340 ? "coop" : "pen") : y < 340 ? "cowshed" : "sty");

const LABEL_STYLE = { fontFamily: "sans-serif", fontSize: "12px", fontStyle: "bold", color: "#3d2c29", backgroundColor: "#fdf6ece6", padding: { x: 5, y: 2 } } as const;

const LAMP: DecorLight = { color: 0xffd27a, radius: 74, strength: 0.75, headY: 0 };
const HOME_LIGHT: DecorLight = { color: 0xffc56e, radius: 60, strength: 0.6, headY: 0 };
const HOME_LIGHTS: Record<LivestockBarnId, Point> = { coop: { x: 262, y: 160 }, cowshed: { x: 640, y: 180 }, pen: { x: 268, y: 462 }, sty: { x: 632, y: 460 } };

interface AnimalView extends Point {
  id: number;
  species: LivestockAnimal["species"];
  barn: LivestockBarnId;
  image: Phaser.GameObjects.Image;
  set: AnimalSet;
  pose: string;
  act: AnimalAct | "work";
  left: boolean;
  /** Where it is going, and what is left of the way. */
  goal: Point;
  route: Point[];
  /** Tall enough to tap and to put a heart on. */
  tall: number;
  /** performance.now() when it left the state; 0 = still there. */
  goneAt: number;
}

/** Everything as drawn, for the test hook. */
export interface LivestockRenderInfo {
  ready: boolean;
  gate: boolean;
  animals: { id: number; species: string; x: number; y: number; set: string; pose: string; act: string; shown: boolean }[];
  workers: { task: string; phase: string; x: number; y: number; pose: string; tool: string; hand: Point | null; shown: boolean; dressed: boolean }[];
  truck: { phase: string; cargo: number[]; waiting: number };
  barns: Record<string, { owned: boolean; label: string }>;
  mill: "none" | "rest" | "run";
  millLabel: string;
  troughs: Record<string, "full" | "empty" | "none">;
  hearts: number[];
}

/**
 * The host's livestock farm: a fixed 960×600 view. The pens, the herd, the workers and the truck, all drawn from
 * state.livestock and the server's clock. Nothing of it exists until the player comes near its gate.
 */
export class LivestockView {
  private farm: LivestockSave = emptyLivestockSave();
  private byId: ReadonlyMap<number, LivestockAnimal> = new Map();
  private seats: ReadonlyMap<number, number> = new Map();
  /** Sold, but still in the synced state: the news travels ahead of the change. Ids are never used again. */
  private readonly sold = new Set<number>();
  private readonly reading = new Ticker();
  private readonly herd = new Map<number, AnimalView>();
  private readonly pool: SpritePool;
  private readonly people: LivestockPeople;
  private readonly truck: LivestockTruck;
  private readonly rope: Phaser.GameObjects.Graphics;
  /** The parts that never move. */
  private built = false;
  private readonly fixed: Phaser.GameObjects.GameObject[] = [];
  private readonly penParts: { barn: LivestockBarnId; image: Phaser.GameObjects.Image; role: "home" | "extra" | "sign" }[] = [];
  private readonly troughs = new Map<LivestockBarnId, Phaser.GameObjects.Image>();
  private readonly labels = new Map<LivestockBarnId, Phaser.GameObjects.Text>();
  private millLabel?: Phaser.GameObjects.Text;
  private house?: Phaser.GameObjects.Image;
  private readonly gate: Phaser.GameObjects.Image[] = [];
  private readonly hearts = new Map<number, { image: Phaser.GameObjects.Image; since: number }>();
  private readonly offMessages: (() => void)[];
  private press?: { pointerId: number; x: number; y: number };
  private lastPet = -Infinity;
  private inside = false;
  /** Animals start where they should be instead of walking there: just arrived, or back from a pause. */
  private settle = true;
  /** Clock of what only decorates (mill shaking, breathing), in whole steps of the graphics level. */
  private idleMs = 0;
  private readonly idleTick = new Ticker();
  private mill: LivestockRenderInfo["mill"] = "none";
  private readonly serverNow: () => number;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly room: Room<BobaShopState>,
    /** Registers a label (design size in px) so it stays readable however small the canvas is shown. */
    private readonly sized: (px: number, text: Phaser.GameObjects.Text) => void,
    /** The local player as drawn. */
    private readonly me: () => Point | undefined,
    private readonly refuse: (reason: string) => void,
  ) {
    this.serverNow = (scene.registry.get(SERVER_NOW_KEY) as (() => number) | undefined) ?? Date.now;
    this.pool = new SpritePool(scene);
    this.people = new LivestockPeople(scene, this.pool);
    this.truck = new LivestockTruck(scene, this.pool, sized);
    this.rope = scene.add.graphics().setVisible(false);
    this.offMessages = [
      room.onMessage(LIVESTOCK_SCENE, (event: LivestockSceneEvent) => this.onScene(event)),
      room.onMessage(LIVESTOCK_RESULT, (event: LivestockResultEvent) => {
        if (event.action === "pet" && !event.ok && event.reason) this.refuse(event.reason);
      }),
    ];
    const { POINTER_DOWN, POINTER_UP, POINTER_UP_OUTSIDE } = Phaser.Input.Events;
    scene.input.on(POINTER_DOWN, this.onDown, this).on(POINTER_UP, this.onUp, this).on(POINTER_UP_OUTSIDE, this.dropPress, this);
    const { SHUTDOWN, DESTROY } = Phaser.Scenes.Events;
    scene.events.once(SHUTDOWN, this.destroy, this).once(DESTROY, this.destroy, this);
  }

  /** The server knows the farm: its gate is there and can be walked through. */
  get enabled(): boolean {
    return this.room.state.livestock?.enabled === true;
  }

  // ---------------------------------------------------------------- Every frame

  update(dt: number, inside: boolean): void {
    const me = this.me();
    if (!this.enabled || !me) return;
    if (inside !== this.inside) {
      this.inside = inside;
      this.settle = true;
      if (!inside) this.leave();
    }
    if (!inside) {
      const near = Math.hypot(me.x - LIVESTOCK_GATE_DOOR_X, me.y - LIVESTOCK_GATE.bottom) < LOAD_DISTANCE;
      if (near && !this.gate.length && ensureLivestockArt(this.scene)) this.buildGate();
      return;
    }
    if (!ensureLivestockArt(this.scene)) return;
    if (!this.built) {
      this.build();
      ensurePetAtlas(this.scene); // the hearts
    }
    if (dt > 1) this.settle = true; // the tab was asleep
    if (this.settle || this.reading.due(dt, READ_FPS)) this.read();
    const { backgroundFps } = gfx();
    if (this.idleTick.due(dt, backgroundFps)) this.idleMs = performance.now();

    const now = this.serverNow();
    const night = weatherOfSlot(this.room.state.weatherSlot).phase === "night";
    const views = livestockWorkerViews(this.farm.workers, now);
    const atWork = this.people.draw(this.farm.workers, views, this.byId, (a) => PEN_PLANS[getLivestockAnimal(a.species)!.barn].service[this.seats.get(a.id) ?? 0], now, this.truck.worker);
    this.drawHerd(dt, now, night, atWork);
    this.truck.update(dt, this.farm.workers.map((w) => w.look), this.people.figures, () => {
      const free = this.farm.workers.findIndex((_, i) => !views.some((v) => v.worker === i));
      return Math.max(0, free);
    });
    this.drawMill(now, views.some((v) => v.tool === "crate" && v.phase === "working"));
    this.updateTroughs(now, views);
    this.updateHearts();
    this.pool.finish();
    this.settle = false;
  }

  /** The synced farm in the shape of the rules, and what follows from it. */
  private read(): void {
    const farm = livestockFromState(this.room.state.livestock);
    for (const id of this.sold) if (!farm.animals.some((a) => a.id === id)) this.sold.delete(id);
    this.farm = this.sold.size ? { ...farm, animals: farm.animals.filter((a) => !this.sold.has(a.id)) } : farm;
    this.byId = new Map(this.farm.animals.map((a) => [a.id, a]));
    this.seats = seatsOf(this.farm.animals);
    const owned = new Set(this.farm.barns);
    const house = noelFarmArt(this.scene, "worker-house") ?? WORKER_HOUSE_KEY;
    if (this.house && this.house.texture.key !== house) this.house.setTexture(house);
    for (const { barn, image, role } of this.penParts) {
      const own = owned.has(barn);
      const alpha = role === "home" ? (own ? 1 : GHOST_ALPHA) : 1;
      if (image.alpha !== alpha) image.setAlpha(alpha);
      const shown = role === "home" || (role === "extra" ? own : !own);
      if (image.visible !== shown) image.setVisible(shown);
    }
    for (const { id, capacity } of LIVESTOCK_BARNS) {
      const label = this.labels.get(id);
      const text = owned.has(id) ? `${BARN_LABELS[id]} ${livestockBarnCount(this.farm, id)}/${capacity}` : `${BARN_LABELS[id]}: chưa có chuồng`;
      if (label && label.text !== text) label.setText(text);
    }
  }

  // ---------------------------------------------------------------- Animals

  private drawHerd(dt: number, now: number, night: boolean, atWork: ReadonlyMap<number, AnimalAtWork>): void {
    const ducks = this.farm.animals.filter((a) => a.species === "duck");
    let led: AnimalView | undefined;
    for (const a of this.farm.animals) {
      const seat = this.seats.get(a.id);
      if (seat === undefined) continue; // more than the barn holds: a newer server
      const work = atWork.get(a.id);
      const barn = getLivestockAnimal(a.species)!.barn;
      const goal: AnimalGoal = work
        ? { ...this.workPlace(barn, seat, work), act: "stand", left: false }
        : animalGoal(a, { now, night, seat, ...(a.species === "duck" ? { duck: { index: ducks.indexOf(a), count: ducks.length } } : {}) });
      let view = this.herd.get(a.id);
      if (!view) {
        const image = this.scene.add.image(0, 0, LIVESTOCK_ART_KEY);
        // A new one comes in through the gate; on arrival of the player everybody is in place already.
        const from = this.settle ? goal : PEN_PLANS[barn].gate;
        view = { id: a.id, species: a.species, barn, image, set: "ga_non", pose: "", act: goal.act, left: goal.left, x: from.x, y: from.y, goal: from, route: [], tall: 0, goneAt: 0 };
        this.herd.set(a.id, view);
      }
      view.goneAt = 0;
      this.move(view, goal, work, dt);
      this.pose(view, a, goal, work, now);
      if (work?.at && work.job !== "can") led = view;
    }
    for (const view of this.herd.values()) {
      if (this.byId.has(view.id)) continue;
      const time = performance.now();
      view.goneAt ||= time;
      if (time - view.goneAt > GONE_MS || this.settle) this.drop(view);
    }
    const hand = led && this.people.figures[this.people.doing.findIndex((d) => d.task === "weigh")]?.hand;
    this.rope.setVisible(!!hand);
    if (led && hand) {
      const { neck } = animalSpots(led.set);
      drawRope(this.rope, hand, { x: led.x + (led.left ? -neck.x : neck.x), y: led.y + neck.y }, Math.max(led.y, hand.y + 22) + 0.1);
    }
  }

  private workPlace(barn: LivestockBarnId, seat: number, work: AnimalAtWork): Point {
    const { gate, service } = PEN_PLANS[barn];
    return work.at ?? (work.toGate ? gate : service[seat]);
  }

  private move(view: AnimalView, goal: AnimalGoal, work: AnimalAtWork | undefined, dt: number): void {
    if (work?.at) {
      // On the rope: where the worker takes it.
      Object.assign(view, { x: work.at.x, y: work.at.y, left: work.at.heading === "left", goal: { x: work.at.x, y: work.at.y }, route: [], act: "work" });
      view.pose = work.job === "can" ? "side0" : this.walkPose(work.at.heading, view.id);
      return;
    }
    if (this.settle) {
      Object.assign(view, { x: goal.x, y: goal.y, goal: { x: goal.x, y: goal.y }, route: [], left: goal.left });
    } else if (goal.x !== view.goal.x || goal.y !== view.goal.y) {
      view.goal = { x: goal.x, y: goal.y };
      view.route = penRoute(view.barn, view, goal, view.species === "duck");
    }
    const hurry = work || goal.act === "eat" || goal.act === "nest" || goal.act === "hungry";
    let left = (hurry ? HURRY : STROLL[view.species]) * Math.min(dt, 0.1);
    let heading: Heading | undefined;
    while (view.route.length && left > 0) {
      const [next] = view.route;
      const [dx, dy] = [next.x - view.x, next.y - view.y];
      const length = Math.hypot(dx, dy);
      if (length > 0.5) heading = headingOf(dx, dy);
      if (length <= left) {
        [view.x, view.y] = [next.x, next.y];
        view.route.shift();
      } else {
        view.x += (dx * left) / length;
        view.y += (dy * left) / length;
      }
      left -= length;
    }
    if (view.route.length && heading) {
      if (heading === "left" || heading === "right") view.left = heading === "left";
      view.pose = this.walkPose(heading, view.id);
      view.act = "stand";
      return;
    }
    view.left = goal.left;
    view.act = work ? "work" : goal.act;
    view.pose = "";
  }

  private walkPose(heading: Heading, id: number): string {
    const view = heading === "up" ? "back" : heading === "down" ? "front" : "side";
    return `${view}${[0, 1, 0, 3][Math.floor(performance.now() / 140 + id) % 4]}`;
  }

  /** The picture for what it is doing; walking ones have their pose from `move`. */
  private pose(view: AnimalView, a: LivestockAnimal, goal: AnimalGoal, work: AnimalAtWork | undefined, now: number): void {
    const def = getLivestockAnimal(a.species)!;
    const kind = ART_KIND[a.species];
    const adult = livestockStage(a.level) === "adult" || livestockStage(a.level) === "old";
    // Wool grows back during the next meal; one that has just grown up has all of it.
    const halfway = a.eatUntil > 0 && a.eatUntil - now < def.mealSeconds * 500;
    const grownNow = livestockStage(a.level) === "adult" && a.level === 7 && a.meals === 0;
    const job = work?.job;
    const shorn = job === "len" ? work!.pose === "shorn" : adult && !a.ready && !halfway && !grownNow;
    const milk = job === "sua_bo" || job === "sua_de" || a.ready > 0;
    view.set = animalSet(kind, ART_AGE[livestockStage(a.level)], { milk, shorn, ...(a.species === "pig" ? { weight: a.kg } : {}) });

    const beat = Math.floor(this.idleMs / 330 + a.id);
    const blinks = (Math.floor(now / 160) + a.id * 7) % 23 === 0;
    let pose = view.pose;
    if (work?.pose) pose = work.pose === "shorn" ? "side0" : work.pose;
    else if (!pose) {
      switch (view.act) {
        case "eat":
        case "graze":
          pose = view.act === "graze" && chance(a.id, Math.floor(now / 2500)) < 0.35 ? "side0" : `eat${beat % 2}`;
          break;
        case "sleep":
          pose = `sleep${Math.floor(this.idleMs / 1000 + a.id) % 2}`;
          break;
        case "nest":
          pose = "nest";
          break;
        case "front":
          pose = blinks ? "front_blink" : "front0";
          break;
        default:
          pose = blinks ? "blink" : "side0";
      }
    }
    if (a.species === "duck" && inPond(view) && !work) pose = `swim${Math.floor(this.idleMs / 500 + a.id) % 2}`;
    if (!hasPose(view.set, pose as AnimalPose)) pose = "side0";
    view.pose = pose;
    view.tall = pose.startsWith("sleep") || pose.startsWith("swim") ? 24 : animalSpots(view.set).tall;

    const { image } = view;
    const frame = animalFrame(view.set, pose as AnimalPose);
    if (image.frame.name !== frame) image.setFrame(frame);
    image.setPosition(LIVESTOCK.x + Math.round(view.x), Math.round(view.y)).setFlipX(view.left);
    const depth = Math.round(view.y) + (a.id % 50) / 100;
    if (image.depth !== depth) image.setDepth(depth);

    if (pose.startsWith("sleep")) {
      const { zz } = animalSpots(view.set);
      this.pool.draw("zz", view.x + (view.left ? -zz.x - 16 : zz.x), view.y + zz.y - (Number(pose[5]) || 0), depth + 0.005);
    } else if (!work && view.act === "hungry" && goal.act === "hungry") {
      this.pool.draw(`crop_${kind}_small`, view.x, view.y - view.tall - 6 - (Math.floor(this.idleMs / 500) % 2), depth + 0.005);
    } else if (a.species === "pig" && a.ready > 0 && work?.job === undefined) {
      this.pool.draw("truffle_small", view.x + (view.left ? -26 : 26), view.y - 3, depth + 0.005);
    }
  }

  private drop(view: AnimalView): void {
    view.image.destroy();
    this.herd.delete(view.id);
    this.hearts.get(view.id)?.image.destroy();
    this.hearts.delete(view.id);
  }

  // ---------------------------------------------------------------- What the server tells

  private onScene(event: LivestockSceneEvent): void {
    if (!this.inside || !this.built) return;
    if (event.type === "petted") return this.showHeart(event.id);
    const def = getLivestockAnimal(event.species);
    if (!def) return;
    const view = this.herd.get(event.id);
    const at = view ?? PEN_PLANS[def.barn].gate;
    const set = view?.set ?? animalSet(ART_KIND[event.species], ART_AGE[livestockStage(event.level)], { weight: event.kg });
    this.truck.add({ id: event.id, set, barn: def.barn, price: event.price, x: at.x, y: at.y });
    if (view) this.drop(view);
    this.sold.add(event.id);
    this.read();
  }

  // ---------------------------------------------------------------- Petting and opening the panel

  /** The nearest animal in reach that has not been petted lately (for the action key). */
  petTarget(): number | undefined {
    const me = this.me();
    if (!this.inside || !me) return undefined;
    const now = this.serverNow();
    let best: number | undefined;
    let nearest = LIVESTOCK_PET_REACH;
    for (const view of this.herd.values()) {
      const distance = this.distance(me, view);
      if (distance > nearest || view.goneAt || (this.byId.get(view.id)?.petUntil ?? 0) > now) continue;
      nearest = distance;
      best = view.id;
    }
    return best;
  }

  pet(id: number): void {
    const time = performance.now();
    if (time - this.lastPet < PET_REPEAT_MS) return;
    this.lastPet = time;
    this.showHeart(id);
    this.room.send(LIVESTOCK_ACTION, { action: "pet", id } satisfies LivestockMessage);
  }

  private distance = (me: Point, view: Point) => Math.hypot(me.x - LIVESTOCK.x - view.x, me.y - view.y);

  private onDown(pointer: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]): void {
    const second = this.press && this.press.pointerId !== pointer.id;
    this.press = undefined;
    if (second || over.length || !this.inside || !this.built) return;
    this.press = { pointerId: pointer.id, x: pointer.x, y: pointer.y };
  }

  private dropPress(): void {
    this.press = undefined;
  }

  private onUp(pointer: Phaser.Input.Pointer): void {
    const { press } = this;
    if (!press || press.pointerId !== pointer.id) return;
    this.press = undefined;
    if (pointer.upTime - pointer.downTime > TAP_MS || Math.hypot(pointer.x - press.x, pointer.y - press.y) > TAP_PX) return;
    const world = this.scene.cameras.main.getWorldPoint(press.x, press.y);
    this.tap({ x: world.x - LIVESTOCK.x, y: world.y });
  }

  private tap(at: Point): void {
    const m = TAP_MARGIN;
    const on = (x: number, y: number, half: number, tall: number) => Math.abs(at.x - x) <= half + m && at.y <= y + m && at.y >= y - tall - m;
    const animal = [...this.herd.values()].filter((v) => !v.goneAt && on(v.x, v.y, v.tall * 0.55, v.tall)).sort((a, b) => b.y - a.y)[0];
    const worker = this.people.figures.filter((f) => f.visible && on(f.x, f.y, 18, 66)).sort((a, b) => b.y - a.y)[0];
    if (animal && (!worker || animal.y >= worker.y)) {
      const me = this.me();
      const petted = (this.byId.get(animal.id)?.petUntil ?? 0) > this.serverNow();
      if (me && !petted && this.distance(me, animal) <= LIVESTOCK_PET_REACH) return this.pet(animal.id);
      return this.open({ id: animal.id });
    }
    const home = Object.values(LIVESTOCK_LAYOUT.homes).some(([, x, y]) => on(Number(x), Number(y), 48, 78));
    if (!worker && (on(MILL.x, MILL.y, 38, 66) || this.millLabel?.getBounds().contains(LIVESTOCK.x + at.x, at.y))) return this.open({ section: "mill" });
    if (worker || home || on(76, 140, 60, 128)) this.open({});
  }

  private open(detail: LivestockOpenDetail): void {
    window.dispatchEvent(new CustomEvent<LivestockOpenDetail>(LIVESTOCK_OPEN, { detail }));
  }

  private showHeart(id: number): void {
    const view = this.herd.get(id);
    if (!view || !ensurePetAtlas(this.scene)) return;
    const since = performance.now();
    const old = this.hearts.get(id);
    if (old) old.since = since;
    else this.hearts.set(id, { image: this.scene.add.image(0, 0, PET_ATLAS_KEY, PET_ATLAS.heartRow * PET_ATLAS.columns).setOrigin(0.5, 1).setDepth(HEART_DEPTH), since });
    this.updateHearts();
  }

  private updateHearts(): void {
    const time = performance.now();
    for (const [id, { image, since }] of this.hearts) {
      const view = this.herd.get(id);
      const age = time - since;
      if (!view || age >= HEART_MS) {
        image.destroy();
        this.hearts.delete(id);
        continue;
      }
      image.setPosition(LIVESTOCK.x + view.x, view.y - view.tall + 8).setFrame(PET_ATLAS.heartRow * PET_ATLAS.columns + Math.floor((age / HEART_MS) * PET_ATLAS.heartFrames));
    }
  }

  // ---------------------------------------------------------------- The place itself

  private add(frame: PropFrame, x: number, y: number, depth = y): Phaser.GameObjects.Image {
    const image = this.scene.add.image(LIVESTOCK.x + x, y, LIVESTOCK_ART_KEY, frame).setDepth(depth);
    this.fixed.push(image);
    return image;
  }

  private build(): void {
    this.built = true;
    const { add } = this.scene;
    const X = LIVESTOCK.x;
    this.fixed.push(add.image(X, 0, LIVESTOCK_BACKGROUND_KEY).setOrigin(0).setDepth(GROUND_DEPTH));
    // The workers' house is the garden's.
    this.house = add.image(X + 12, 8, WORKER_HOUSE_KEY).setOrigin(0).setDepth(140);
    this.fixed.push(this.house);
    const L = LIVESTOCK_LAYOUT;
    for (const [frame, x, y] of L.flat as [PropFrame, number, number][]) this.add(frame, x, y, FLAT_DEPTH);
    for (const [frame, x, y] of L.fences as [PropFrame, number, number][]) this.add(frame, x, y);
    for (const [frame, x, y] of L.lamps as [PropFrame, number, number][]) this.add(frame, x, y);
    for (const [frame, x, y] of L.extras as [PropFrame, number, number][]) this.penParts.push({ barn: barnAt(x, y), image: this.add(frame, x, y), role: "extra" });
    for (const { id } of LIVESTOCK_BARNS) {
      const art = BARN_ART[id];
      const [frame, x, y] = L.homes[art] as [PropFrame, number, number];
      this.penParts.push({ barn: id, image: this.add(frame, x, y), role: "home" });
      this.penParts.push({ barn: id, image: this.add("sign", x + 92, y + 4), role: "sign" });
      const [tx, ty] = L.troughs[art];
      const trough = this.add("trough_empty", tx, ty);
      this.troughs.set(id, trough);
      this.penParts.push({ barn: id, image: trough, role: "extra" });
      const label = add
        .text(X + LABEL_AT[id].x, LABEL_AT[id].y, "", LABEL_STYLE)
        .setOrigin(0, 0.5)
        .setDepth(LABEL_AT[id].y + 14); // hangs on the rails and over the gate in them: whoever walks past is in front of it
      this.sized(12, label);
      this.labels.set(id, label);
      this.fixed.push(label);
    }
    this.millLabel = add
      .text(X + MILL_LABEL_AT.x, MILL_LABEL_AT.offerY, "", { ...LABEL_STYLE, align: "right" })
      .setOrigin(1, 1)
      .setDepth(MILL_LABEL_DEPTH);
    this.sized(12, this.millLabel);
    this.fixed.push(this.millLabel);
    (["de", "bo", "heo"] as const).forEach((kind, i) => this.add(`sack_${kind}`, L.sacks[i][0], L.sacks[i][1]));
    this.add("scale", L.scale[0], L.scale[1]);
    const mat = LIVESTOCK_EXIT_ZONE;
    const exit = add
      .text(mat.left, mat.top - 12, "⬅ Ra về", { fontFamily: "sans-serif", fontSize: "13px", fontStyle: "bold", color: "#fdf6ec", backgroundColor: "#3d2c29cc", padding: { x: 5, y: 2 } })
      .setOrigin(0, 1)
      .setDepth(-940);
    this.sized(13, exit);
    this.fixed.push(exit);
  }

  /** Hay and feed beside the gate in the yard: what is inside. */
  private buildGate(): void {
    const { left, right, bottom } = LIVESTOCK_GATE;
    const put = (frame: string, x: number, y: number, flip = false) =>
      this.gate.push(this.scene.add.image(x, y, LIVESTOCK_ART_KEY, frame).setDepth(y).setFlipX(flip));
    put("hay", left + 34, bottom + 8);
    put("bale", left + 74, bottom + 12);
    put(animalFrame("ga_lon", "side0"), left + 72, bottom - 11);
    put("sack_ga", right - 62, bottom + 8);
    put("sack_bo", right - 36, bottom + 10);
  }

  private drawMill(now: number, pouring: boolean): void {
    const { mill } = this.farm;
    if (!mill) {
      this.mill = "none";
      this.pool.draw("mill_rest", MILL.x, MILL.y, MILL.y, false, GHOST_ALPHA);
      this.pool.draw("sign", MILL.x + 4, MILL.y + 4, MILL.y + 4);
      const host = this.room.state.players.get(this.room.sessionId)?.host;
      this.nameMill(host ? `${MILL_NAME}\n${formatPrice(LIVESTOCK_MILL_PRICE)}\nchạm để mua` : `${MILL_NAME}:\nchưa có`);
      return;
    }
    const running = (mill.endsAt > now || pouring) && !!mill.crop;
    this.mill = running ? "run" : "rest";
    this.nameMill(running ? `${MILL_NAME}\nđang xay` : MILL_NAME);
    const kind: ArtKind | null = mill.crop ? (KIND_BY_CROP.get(mill.crop) ?? null) : null;
    millLayers(kind, running ? Math.floor(this.idleMs / 120) % 4 : null).forEach((l, i) => this.pool.draw(l.frame, MILL.x + l.x, MILL.y + l.y, MILL.y + i * 0.01, l.flip));
  }

  private nameMill(text: string): void {
    if (this.millLabel && this.millLabel.text !== text) this.millLabel.setText(text).setY(this.farm.mill ? MILL_LABEL_AT.y : MILL_LABEL_AT.offerY);
  }

  private updateTroughs(now: number, views: ReturnType<typeof livestockWorkerViews>): void {
    for (const [barn, image] of this.troughs) {
      const fed = this.farm.animals.some((a) => getLivestockAnimal(a.species)!.barn === barn && (a.trough > 0 || a.eatUntil > now));
      const pouring = views.some((v) => v.tool === "feed_bag" && v.phase === "working" && v.animal !== undefined && getLivestockAnimal(this.byId.get(v.animal)?.species)?.barn === barn);
      const frame: PropFrame = fed || pouring ? "trough_full" : "trough_empty";
      if (image.frame.name !== frame) image.setFrame(frame);
    }
  }

  /** The lamps on the path, and the light in the houses. */
  lightSources(): LightSource[] {
    if (!this.built || !this.inside) return [];
    const lamps = LIVESTOCK_LAYOUT.lamps.map(([, x, y], i) => ({ id: `livestock-lamp-${i}`, kind: "livestock_lamp", x: LIVESTOCK.x + Number(x), y: Number(y) - 30, light: LAMP }));
    const homes = this.farm.barns.map((id) => ({ id: `livestock-home-${id}`, kind: "livestock_home", x: LIVESTOCK.x + HOME_LIGHTS[id].x, y: HOME_LIGHTS[id].y, light: HOME_LIGHT }));
    return [...lamps, ...homes];
  }

  renderInfo(): LivestockRenderInfo {
    return {
      ready: this.built && this.inside,
      gate: this.gate.length > 0,
      animals: [...this.herd.values()].map((v) => ({ id: v.id, species: v.species, x: v.x, y: v.y, set: v.set, pose: v.pose, act: v.act, shown: v.image.visible })),
      workers: this.people.figures.map((f, i) => ({ ...(this.people.doing[i] ?? { task: "", phase: "" }), x: f.x, y: f.y, pose: f.pose, tool: f.tool, hand: f.hand ?? null, shown: f.visible, dressed: f.ready })),
      truck: this.truck.info(),
      barns: Object.fromEntries([...this.labels].map(([id, label]) => [id, { owned: this.farm.barns.includes(id), label: label.text }])),
      mill: this.mill,
      millLabel: this.millLabel?.text ?? "",
      troughs: Object.fromEntries([...this.troughs].map(([id, image]) => [id, !image.visible ? "none" : image.frame.name === "trough_full" ? "full" : "empty"])),
      hearts: [...this.hearts.keys()],
    };
  }

  // ---------------------------------------------------------------- Leaving

  /** The player walked out: nothing moves any more, and nobody is kept in memory for it. */
  private leave(): void {
    this.press = undefined;
    for (const view of [...this.herd.values()]) this.drop(view);
    this.truck.reset();
    this.people.destroy();
    this.pool.finish();
    this.rope.setVisible(false);
  }

  private destroy(): void {
    const { SHUTDOWN, DESTROY } = Phaser.Scenes.Events;
    this.scene.events.off(SHUTDOWN, this.destroy, this).off(DESTROY, this.destroy, this);
    const { POINTER_DOWN, POINTER_UP, POINTER_UP_OUTSIDE } = Phaser.Input.Events;
    this.scene.input?.off(POINTER_DOWN, this.onDown, this).off(POINTER_UP, this.onUp, this).off(POINTER_UP_OUTSIDE, this.dropPress, this);
    for (const off of this.offMessages) off();
    this.leave();
    this.truck.destroy();
    this.pool.clear();
    this.rope.destroy();
    for (const o of [...this.fixed, ...this.gate]) o.destroy();
    this.fixed.length = this.gate.length = 0;
  }
}

const KIND_BY_CROP = new Map<string, ArtKind>(LIVESTOCK_ANIMALS.map((s) => [s.crop, ART_KIND[s.id]]));
