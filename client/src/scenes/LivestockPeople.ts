// The livestock farm's hired workers: each one is a dressed person drawn from the last trip the server synced, with the
// tool of the job in hand. Everything follows from the trip's times and the server's clock, so both players see the same.

import type Phaser from "phaser";
import {
  LIVESTOCK,
  LIVESTOCK_ANIMALS,
  getLivestockAnimal,
  type LivestockAnimal,
  type LivestockSpecies,
  type LivestockWorkerLook,
  type LivestockWorkerView,
} from "@boba/shared";
import { LIVESTOCK_LOOKS, npcHat, withNpcHat } from "../fashion/npcLooks";
import { FashionPerson, walkPose } from "../fashion/sceneFashion";
import {
  ART_KIND,
  LIVESTOCK_ART_KEY,
  WORKER_CARRY,
  jobFrame,
  type ArtKind,
  type ArtLayer,
  type JobFrame,
  type PropFrame,
  type WorkerJob,
} from "./livestockArt";
import { WORKER_JOBS } from "./livestockFrames";
import {
  MILL,
  PEN_PLANS,
  SCALE,
  WORKER_DOOR,
  WORKER_WAIT,
  along,
  lengthOf,
  millRoute,
  troughOf,
  weighMoment,
  workerRoute,
  type Heading,
  type Point,
} from "./livestockMotion";

/** Shadows lie on the ground: under everybody, in one batch. */
export const SHADOW_DEPTH = -930;
const SHADOW = { width: 28, height: 8, color: 0x281c24, alpha: 0.24 };

/** Sprites of the farm's texture that are handed out again on every frame. */
export class SpritePool {
  private readonly images: Phaser.GameObjects.Image[] = [];
  private used = 0;
  constructor(private readonly scene: Phaser.Scene) {}

  /** `x`, `y` in the area; `depth` in the scene. */
  draw(frame: string, x: number, y: number, depth: number, flip = false, alpha = 1): void {
    let image = this.images[this.used];
    if (!image) this.images.push((image = this.scene.add.image(0, 0, LIVESTOCK_ART_KEY, frame)));
    this.used += 1;
    if (image.frame.name !== frame) image.setFrame(frame);
    image.setPosition(LIVESTOCK.x + Math.round(x), Math.round(y)).setFlipX(flip);
    if (image.depth !== depth) image.setDepth(depth);
    if (image.alpha !== alpha) image.setAlpha(alpha);
    if (!image.visible) image.setVisible(true);
  }

  /** Put away whatever this frame did not use. */
  finish(): void {
    for (let i = this.used; i < this.images.length && this.images[i].visible; i++) this.images[i].setVisible(false);
    this.used = 0;
  }

  clear(): void {
    for (const image of this.images) image.destroy();
    this.images.length = 0;
    this.used = 0;
  }
}

/** One worker on screen. */
export class WorkerFigure {
  private person?: FashionPerson;
  private look?: LivestockWorkerLook;
  private hat = "";
  private readonly shadow: Phaser.GameObjects.Ellipse;
  /** Feet in the area, for taps. */
  x = 0;
  y = 0;
  pose = "";
  tool = "";

  constructor(private readonly scene: Phaser.Scene) {
    this.shadow = scene.add.ellipse(0, 0, SHADOW.width, SHADOW.height, SHADOW.color, SHADOW.alpha).setDepth(SHADOW_DEPTH).setVisible(false);
  }

  get visible(): boolean {
    return !!this.person?.sprite.visible;
  }
  get ready(): boolean {
    return !!this.person?.dressed;
  }
  /** The person's hand in the area; undefined in poses that hold nothing. */
  get hand(): Point | undefined {
    const hand = this.person?.hand;
    return hand && { x: this.x + hand[0], y: this.y + hand[1] };
  }

  show(look: LivestockWorkerLook, pose: string, x: number, y: number, depth = y): void {
    const hat = npcHat();
    if (!this.person) this.person = new FashionPerson(this.scene, withNpcHat(LIVESTOCK_LOOKS[look], hat), "work");
    else if (look !== this.look || hat !== this.hat) this.person.setLook(withNpcHat(LIVESTOCK_LOOKS[look], hat));
    this.look = look;
    this.hat = hat;
    this.x = x;
    this.y = y;
    this.pose = pose;
    this.tool = "";
    this.person.setPose(pose);
    const { sprite } = this.person;
    sprite.setPosition(LIVESTOCK.x + Math.round(x), Math.round(y)).setVisible(true);
    if (sprite.depth !== depth) sprite.setDepth(depth);
    this.shadow.setPosition(sprite.x, sprite.y - 1).setVisible(true);
  }

  hide(): void {
    this.person?.sprite.setVisible(false);
    this.shadow.setVisible(false);
  }

  destroy(): void {
    this.person?.sprite.destroy();
    this.shadow.destroy();
  }
}

/** What a worker does to an animal right now: its picture follows the job, its place is fixed. */
export interface AnimalAtWork {
  /** A pose of the job, or "shorn"; undefined = it only waits where it is. */
  pose?: JobFrame["animal"];
  /** Its feet are led along by the worker. */
  at?: Point & { heading: Heading };
  job?: WorkerJob;
  /** It is to come to the gate of its pen. */
  toGate?: true;
}

const KIND_OF_CROP = new Map<string, ArtKind>(LIVESTOCK_ANIMALS.map((s) => [s.crop, ART_KIND[s.id]]));
const kindOf = (crop: string | undefined, animal: LivestockAnimal | undefined): ArtKind =>
  KIND_OF_CROP.get(crop ?? "") ?? (animal ? ART_KIND[animal.species] : "ga");

/** Carried grips: which entry of WORKER_CARRY each heading uses, mirrored to the left. */
const GRIP: Record<Heading, 0 | 1 | 2> = { right: 0, left: 0, down: 1, up: 2 };
interface Load {
  frame: PropFrame;
  grip: readonly (readonly number[])[];
  /** Drawn mirrored while facing right (the shears point left in the picture). */
  flip?: boolean;
}
const NO_GRIP = [[0, 0], [0, 0], [0, 0]] as const;
const carry = (key: keyof typeof WORKER_CARRY, frame: string): Load => ({ frame: frame as PropFrame, grip: WORKER_CARRY[key] });

/** What is in the hands on the way out and on the way back. */
function loadOf(view: LivestockWorkerView, kind: ArtKind, species: LivestockSpecies | undefined): Load | undefined {
  const out = view.phase === "going";
  switch (view.tool) {
    case "crate":
      return out ? carry("crate_*", `crate_${kind}`) : undefined;
    case "feed_bag":
      return out ? carry("sack_*_carry", `sack_${kind}_carry`) : undefined;
    case "basket":
      return out || species === "pig" ? carry("basket", "basket") : carry("basket_*3", `basket_${kind}3`);
    case "milk_pail":
      return out ? carry("bucket", "bucket") : carry("bucket_milk", "bucket_milk");
    case "shears":
      return out ? { frame: "shears0", grip: NO_GRIP, flip: true } : { frame: "icon_len", grip: [[4, 2], [0, 3], [0, 3]] };
    case "broom":
      return { frame: "broom0", grip: [[0, 2], [0, 2], [0, 2]] };
    case "scale":
      return undefined;
  }
}

const JOB_OF_TOOL = { crate: "xay", feed_bag: "cam", basket: "trung", shears: "len", scale: "can", broom: "quet" } as const;

/** Which of the job's four pictures shows `ms` after it began, of `total` ms. */
export function jobStep(job: WorkerJob, ms: number, total: number): number {
  const step = Math.floor(ms / WORKER_JOBS[job].ms);
  const share = ms / total;
  switch (job) {
    case "trung": // once through: squat, take, put away, stand up
      return Math.min(3, Math.floor(share * 4));
    case "sua_bo":
    case "sua_de":
      return share > 0.88 ? 3 : step < 2 ? 0 : 1 + (step % 2);
    case "len": // the wool comes off bit by bit
      return share > 0.8 ? 3 : share > 0.45 ? 1 + (step % 2) : step % 2 ? 1 : 0;
    case "xay":
    case "cam":
      return step < 1 ? 0 : 1 + (step % 3);
    default:
      return step % 4;
  }
}

/** Truffles have no job pictures of their own: the egg job without the nest, further from the bigger animal. */
function truffleFrame(step: number): JobFrame {
  const frame = jobFrame("trung", step, "ga");
  const shift = -14;
  return {
    ...frame,
    x: frame.x + shift,
    front: frame.front.map((l) => ({ ...l, x: l.x + shift, frame: l.frame.startsWith("egg") ? "truffle_small" : "basket" })),
    animal: step === 1 || step === 2 ? "blink" : "side0",
  };
}

/** Draws every worker; tells what happens to the animals they work with. */
export class LivestockPeople {
  readonly figures: WorkerFigure[] = [];
  /** Tasks as drawn (test hook). */
  readonly doing: { task: string; phase: string }[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly pool: SpritePool,
  ) {}

  /** `borrowed`: this worker is bringing an animal to the truck and is drawn there. */
  draw(
    workers: readonly { look: LivestockWorkerLook }[],
    views: readonly LivestockWorkerView[],
    animals: ReadonlyMap<number, LivestockAnimal>,
    service: (animal: LivestockAnimal) => Point,
    now: number,
    borrowed: number | undefined,
  ): Map<number, AnimalAtWork> {
    const atWork = new Map<number, AnimalAtWork>();
    workers.forEach(({ look }, i) => {
      const figure = (this.figures[i] ??= new WorkerFigure(this.scene));
      const view = views.find((v) => v.worker === i);
      this.doing[i] = { task: view?.task ?? "", phase: view?.phase ?? "" };
      if (i === borrowed) return;
      if (view) this.drawTrip(figure, view, animals, service, now, atWork);
      else {
        const wait = WORKER_WAIT[i % WORKER_WAIT.length];
        figure.show(look, "walk_down_1", wait.x, wait.y);
      }
    });
    while (this.figures.length > workers.length) this.figures.pop()!.destroy();
    this.doing.length = workers.length;
    return atWork;
  }

  private drawTrip(figure: WorkerFigure, view: LivestockWorkerView, animals: ReadonlyMap<number, LivestockAnimal>, service: (a: LivestockAnimal) => Point, now: number, atWork: Map<number, AnimalAtWork>): void {
    const { look, tool, phase, since, until } = view;
    const animal = view.animal === undefined ? undefined : animals.get(view.animal);
    const species = animal?.species;
    const kind = kindOf(view.crop, animal);
    const ms = now - since;
    const share = Math.min(1, ms / Math.max(1, until - since));
    // Walking frames keep up with how fast the feet go.
    const pace = (ms / 1000) * 1.7 + 0.01;

    if (tool === "scale") {
      if (phase === "working") {
        const frame = jobFrame("can", jobStep("can", ms, until - since), "heo");
        figure.show(look, frame.pose.replace("_left", "_right"), SCALE.x + frame.x, SCALE.y + frame.y);
        if (animal) atWork.set(animal.id, { pose: frame.animal, at: { x: SCALE.x - 8, y: SCALE.y - 10, heading: "right" }, job: "can" });
        return;
      }
      const { worker, pig } = weighMoment(phase, share);
      figure.show(look, walkPose(worker.heading, pace, !!pig), worker.x, worker.y);
      if (animal && pig) atWork.set(animal.id, { at: pig });
      else if (animal && phase === "going") atWork.set(animal.id, { toGate: true });
      return;
    }

    const barn = view.barn ?? (species && getLivestockAnimal(species)!.barn);
    const job: WorkerJob = tool === "milk_pail" ? (species === "goat" ? "sua_de" : "sua_bo") : JOB_OF_TOOL[tool];
    const target =
      tool === "crate" ? MILL
      : tool === "feed_bag" ? barn && troughOf(barn)
      : tool === "broom" ? barn && PEN_PLANS[barn].sweep
      : animal && service(animal);
    // The animal was sold on the way: the worker just isn't out.
    if (!target || (tool !== "crate" && !barn)) return figure.show(look, "walk_down_1", WORKER_WAIT[view.worker].x, WORKER_WAIT[view.worker].y);
    const collects = view.task === "collect" && animal;
    const frameAt = (step: number) => (species === "pig" && collects ? truffleFrame(step) : jobFrame(job, step, kind));

    if (phase === "working") {
      const step = jobStep(job, ms, until - since);
      const frame = frameAt(step);
      const depth = target.y + (tool === "crate" ? 0.2 : Math.max(0.2, frame.y));
      const pose = frame.right ? frame.pose.replace("_left", "_right") : frame.pose;
      figure.show(look, pose, target.x + frame.x, target.y + frame.y, depth);
      figure.tool = [...frame.back, ...frame.front].map((l) => l.frame).join(" ");
      const layer = (l: ArtLayer, d: number) => this.pool.draw(l.frame, target.x + l.x, target.y + l.y, d, l.flip);
      frame.back.forEach((l) => layer(l, depth - 0.05));
      frame.front.forEach((l, i) => layer(l, depth + 0.02 + i * 0.001));
      if (collects) atWork.set(animal.id, { pose: frame.animal, job });
      return;
    }

    if (collects && phase === "going") atWork.set(animal.id, {});
    const first = frameAt(0);
    const goal = { x: target.x + first.x, y: target.y + first.y };
    const wait = WORKER_WAIT[view.worker % WORKER_WAIT.length] ?? WORKER_DOOR;
    const route = tool === "crate" ? millRoute(goal, wait) : workerRoute(barn!, goal, wait);
    if (phase === "returning") route.reverse();
    const p = along(route, lengthOf(route) * share);
    const load = loadOf(view, kind, species);
    figure.show(look, walkPose(p.heading, pace, !!load), p.x, p.y);
    if (load) this.carryLoad(figure, load, p.heading);
  }

  /** Put what is carried into the hands; seen from behind the body hides it. */
  private carryLoad(figure: WorkerFigure, load: Load, heading: Heading): void {
    const { hand } = figure;
    if (!hand) return;
    const [dx, dy] = load.grip[GRIP[heading]];
    const left = heading === "left";
    this.pool.draw(load.frame, hand.x + (left ? -dx : dx), hand.y + dy, figure.y + (heading === "up" ? -0.05 : 0.05), !!load.flip !== left);
    figure.tool = load.frame;
  }

  hide(): void {
    for (const f of this.figures) f.hide();
  }

  destroy(): void {
    for (const f of this.figures) f.destroy();
    this.figures.length = 0;
  }
}
