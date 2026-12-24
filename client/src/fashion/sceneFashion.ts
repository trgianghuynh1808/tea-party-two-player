// Dressed people in a Phaser scene, shared by customers, staff and players: one composer for the whole app, one set of
// textures per scene (`sceneFashion`), and `FashionPerson`, a sprite that always shows somebody.
import Phaser from "phaser";
import type { Look } from "../../../shared/src/fashion";
import { FashionComposer, WALK_CYCLE, type Direction, type FashionSheet, type LookHandle, type PoseSet } from "./composer";
import { FashionTextures } from "./phaserTextures";

let composer: FashionComposer | undefined;

/** The app's only composer (also for the DOM: wardrobe, previews). The first call starts loading the default clothes. */
export function fashionComposer(): FashionComposer {
  if (!composer) {
    composer = new FashionComposer();
    preload(composer);
  }
  return composer;
}

/** Offline right now: every sheet loads what it needs again by itself. */
const preload = (c: FashionComposer) => void c.preload().catch(() => undefined);

const perScene = new WeakMap<Phaser.Scene, FashionTextures>();

/** The scene's fashion textures, made on first use and freed when the scene ends. */
export function sceneFashion(scene: Phaser.Scene): FashionTextures {
  let textures = perScene.get(scene);
  if (!textures) {
    const made = (textures = new FashionTextures(scene.textures, fashionComposer()));
    perScene.set(scene, made);
    // Leaving the room destroys the whole game, which only tells DESTROY; a stopped scene only tells SHUTDOWN first.
    const { SHUTDOWN, DESTROY } = Phaser.Scenes.Events;
    const free = () => {
      scene.events.off(SHUTDOWN, free).off(DESTROY, free);
      perScene.delete(scene);
      made.destroy();
    };
    scene.events.once(SHUTDOWN, free).once(DESTROY, free);
  }
  return textures;
}

/** Walk animation speed, steps of WALK_CYCLE per second. */
const WALK_FPS = 8;
/** The pose of someone facing `direction`: standing with `phase` 0, else walking for that many seconds. `hold` = carrying. */
export function walkPose(direction: string, phase: number, hold = false): string {
  const step = phase > 0 ? WALK_CYCLE[Math.floor(phase * WALK_FPS) % WALK_CYCLE.length] : 1;
  return `${hold ? "hold" : "walk"}_${facing(direction)}_${step}`;
}
export const sitPose = (direction: string): string => `sit_${facing(direction)}`;
const DIRECTIONS: readonly string[] = ["down", "left", "right", "up"] satisfies Direction[];
const facing = (direction: string) => (DIRECTIONS.includes(direction) ? direction : "down");

const SILHOUETTE_KEY = "person-silhouette";
/** A faint standing figure, for the moment before the first sheet is ready. Same size and feet as a composed frame. */
function silhouette(scene: Phaser.Scene): string {
  if (scene.textures.exists(SILHOUETTE_KEY)) return SILHOUETTE_KEY;
  const texture = scene.textures.createCanvas(SILHOUETTE_KEY, 72, 88)!;
  const ctx = texture.getContext();
  ctx.fillStyle = "rgba(74, 50, 48, 0.4)";
  ctx.beginPath();
  ctx.ellipse(36, 35, 19, 18, 0, 0, Math.PI * 2);
  ctx.rect(25, 51, 22, 24); // not roundRect: missing before Safari 16 / Chrome 99
  ctx.rect(28, 75, 6, 9);
  ctx.rect(38, 75, 6, 9);
  ctx.fill();
  texture.refresh();
  const frame = texture.get();
  frame.customPivot = true;
  frame.pivotX = 36 / 72;
  frame.pivotY = 84 / 88;
  return SILHOUETTE_KEY;
}

/**
 * One dressed person as a sprite whose origin is between the feet. Add `sprite` to a container or the scene as usual.
 * Until the clothes are ready it is a faint silhouette, then the clothes (or the default ones while an item is late);
 * a new look keeps the old clothes on until the new ones are ready. Destroying the sprite frees everything.
 */
export class FashionPerson {
  readonly sprite: Phaser.GameObjects.Sprite;
  private readonly handle: LookHandle;
  private sheet: FashionSheet | undefined;
  private pose: string;

  constructor(scene: Phaser.Scene, look: Look, poses: PoseSet, pose = "walk_down_1") {
    this.pose = pose;
    this.sprite = scene.add.sprite(0, 0, silhouette(scene));
    this.handle = sceneFashion(scene).acquire(look, poses, (key, sheet) => {
      this.sheet = sheet;
      this.sprite.setTexture(key, this.frameName());
    });
    this.sprite.once(Phaser.GameObjects.Events.DESTROY, () => this.handle.release());
  }

  setLook(look: Look) {
    this.handle.setLook(look);
  }

  /** A pose of the contract ("walk_left_0", "sit_up", ...); cheap to call every frame. */
  setPose(pose: string) {
    if (pose === this.pose) return;
    this.pose = pose;
    if (this.sheet) this.sprite.setFrame(this.frameName());
  }

  /** The clothes are on screen (not the silhouette). */
  get ready(): boolean {
    return !!this.sheet;
  }

  /** Every item is on screen (nothing replaced by default clothes for now). */
  get dressed(): boolean {
    return !!this.sheet && !this.sheet.missing.length;
  }

  get poseName(): string {
    return this.pose;
  }

  /** Where the hands are in the current pose, relative to the feet in unscaled px; undefined if the pose holds nothing. */
  get hand(): readonly [number, number] | undefined {
    return this.sheet?.frames[this.pose]?.hand;
  }

  /** Top of the head (or hat) in a pose, relative to the feet in unscaled px; undefined until the clothes are ready. */
  top(pose: string): number | undefined {
    return this.sheet?.frames[pose]?.top;
  }

  private frameName(): string {
    const frames = this.sheet!.frames;
    return this.pose in frames ? this.pose : "walk_down_1";
  }
}
