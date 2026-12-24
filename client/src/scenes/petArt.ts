// Pet decorations (T3): the run strip of each pet kind is loaded once in preload; one looping run animation per kind
// is created on first use. Roaming rules live in shared/src/pets.ts.
// Newer pets share one atlas (PET_ATLAS) that only loads once a pet is around or about to be bought; LifePet draws
// them, petHomeFrame is their home. PetCare handles patting for every pet, old and new.

import Phaser from "phaser";
import type { Room } from "@colyseus/sdk";
import {
  DECORATION_CATALOG,
  Messages,
  PET_ATLAS,
  PET_PAT_MS,
  ServerEvents,
  getBuildTile,
  getDecorationDef,
  initPetLife,
  initPetState,
  petHomeAt,
  stepPet,
  stepPetLife,
  type DecorationDef,
  type PatPetMessage,
  type PetBounds,
  type PetDef,
  type PetLifeMode,
  type PetMode,
  type PetPattedEvent,
  type PetState,
} from "@boba/shared";
import type { BobaShopState } from "@boba/shared/schema";
import { loadImages } from "../noelExtras/lazyImages";
import { isTouchDevice } from "../input/TouchControls";
import { BUILD_PALETTE_DRAG, type BuildPaletteDrag } from "../ui/BuildPanel";
import { PALETTE_DRAG_START, PETS_CATALOG_OPEN, type PaletteDragStart } from "../ui/DecorPanel";

export const petTextureKey = (kind: string) => `pet-${kind}`;
export const petRunAnimKey = (kind: string) => `pet-run-${kind}`;

/** Load every pet run strip (a few small files; scene preload). */
export function preloadPetTextures(scene: Phaser.Scene): void {
  for (const def of DECORATION_CATALOG) {
    if (!def.pet || def.pet.life) continue;
    const key = petTextureKey(def.kind);
    if (!scene.textures.exists(key)) scene.load.spritesheet(key, def.pet.sheet, { frameWidth: def.pet.frameWidth, frameHeight: def.pet.frameHeight });
  }
}

/** The looping run animation of a pet kind (created once). */
export function ensurePetAnim(scene: Phaser.Scene, kind: string, pet: PetDef): string {
  const animKey = petRunAnimKey(kind);
  if (!scene.anims.exists(animKey)) {
    scene.anims.create({
      key: animKey,
      frames: scene.anims.generateFrameNumbers(petTextureKey(kind), { start: 0, end: pet.frames - 1 }),
      frameRate: pet.fps,
      repeat: -1,
    });
  }
  return animKey;
}

/** The roaming sprite of a pet piece, standing on the footprint bottom (feet at the last row), or undefined while its strip is not loaded. */
export function makePetSprite(scene: Phaser.Scene, def: DecorationDef): Phaser.GameObjects.Sprite | undefined {
  const pet = def.pet;
  if (!pet || pet.life || !scene.textures.exists(petTextureKey(def.kind))) return undefined;
  ensurePetAnim(scene, def.kind, pet);
  const sprite = scene.add.sprite(0, def.height / 2, petTextureKey(def.kind), pet.idleFrame);
  return sprite.setOrigin(0.5, 1).setScale((def.imageHeight ?? pet.frameHeight) / pet.frameHeight);
}

/** Query param (only read with `?test=1`) that shortens the idle time before a house cat sleeps, e.g. `&petSleepSeconds=2`. */
export const PET_SLEEP_SECONDS_PARAM = "petSleepSeconds";

/** Test-only sleep threshold in seconds, or undefined (production value) when the test hook or the param is off. */
export function testPetSleepSeconds(): number | undefined {
  return TEST_PET_SLEEP_SECONDS;
}

// Read once at load: the page URL changes after joining a room (the query would be gone by the time a cat appears).
const TEST_PET_SLEEP_SECONDS: number | undefined = (() => {
  const q = new URLSearchParams(location.search);
  if (q.get("test") !== "1") return undefined;
  const v = Number(q.get(PET_SLEEP_SECONDS_PARAM));
  return Number.isFinite(v) && v > 0 ? v : undefined;
})();

/** What a PetActor drew last frame (world coordinates of the feet). */
export interface PetActorPose {
  x: number;
  y: number;
  t: number;
  moving: boolean;
  facing: "left" | "right";
  mode: PetMode;
}

/** Inputs of one PetActor frame. Independent from where the data comes from (decorations, tiles). */
export interface PetActorFrame {
  nowMs: number;
  /** World position of the house spot (footprint centre). */
  home: { x: number; y: number };
  /** Every player's world position (any source); empty = nobody around. */
  players: readonly { x: number; y: number }[];
  /** Sprite coordinates of the home spot when the sprite lives in a container (default: `home`). */
  origin?: { x: number; y: number };
  /** Keeps the feet inside the floor (world coordinates in and out). */
  clamp?: (x: number, y: number) => { x: number; y: number };
  /** Boxes it walks around (px offsets from `home`), such as the player's house. */
  walls?: PetBounds["walls"];
  /** false = hide the cat (e.g. build mode shows the still picture instead) and do not advance the simulation. */
  active?: boolean;
}

/**
 * One house cat (`pet.house`): runs the shared state machine (stepPet) and draws it with a sprite plus a small
 * "z z" text while asleep. Create it with the sprite from makePetSprite-like code (feet at the sprite origin y).
 */
export class PetActor {
  readonly sprite: Phaser.GameObjects.Sprite;
  readonly zText: Phaser.GameObjects.Text;
  private readonly state: PetState;
  private lastMs: number | undefined;
  private last: PetActorPose | undefined;
  private readonly sleepAfter = testPetSleepSeconds();

  /**
   * `sprite` is an existing sprite (origin 0.5,1) and `zText` an optional text; if absent a text is created next to
   * the sprite (added to the same parent container when there is one).
   */
  constructor(
    private readonly scene: Phaser.Scene,
    private readonly kind: string,
    private readonly pet: PetDef & { house: NonNullable<PetDef["house"]> },
    seed: number,
    sprite: Phaser.GameObjects.Sprite,
  ) {
    this.sprite = sprite;
    this.state = initPetState(seed, pet.house);
    this.zText = scene.add
      .text(0, 0, "z z", { fontFamily: "sans-serif", fontSize: "10px", fontStyle: "bold", color: "#4a3b6b" })
      .setOrigin(0.5, 1)
      .setVisible(false);
    // Draw the z's in the sprite's container too, so they move and sort with it.
    const parent = sprite.parentContainer;
    if (parent) parent.add(this.zText);
  }

  /** Mode of the state machine (roam | go_sleep | sleep | wake). */
  get mode(): PetMode {
    return this.state.mode;
  }

  /** Last drawn pose, undefined before the first update. */
  get pose(): PetActorPose | undefined {
    return this.last;
  }

  /** Advance one frame and move the sprite. */
  update(f: PetActorFrame): PetActorPose {
    const active = f.active !== false;
    this.sprite.setVisible(active);
    if (!active) {
      this.zText.setVisible(false);
      this.lastMs = undefined;
      const idle: PetActorPose = { x: f.home.x, y: f.home.y, t: f.nowMs, moving: false, facing: this.state.facing, mode: this.state.mode };
      this.last = idle;
      return idle;
    }
    const dt = this.lastMs === undefined ? 0 : Math.max(0, f.nowMs - this.lastMs);
    this.lastMs = f.nowMs;
    // Distance to the nearest player, measured from the cat's own position.
    const cx = f.home.x + this.state.dx;
    const cy = f.home.y + this.state.dy;
    let nearest: number | null = null;
    for (const p of f.players) {
      const d = Math.hypot(p.x - cx, p.y - cy);
      if (nearest === null || d < nearest) nearest = d;
    }
    const pose = stepPet(this.state, dt, nearest, this.pet as PetDef & { house: NonNullable<PetDef["house"]> }, { sleepAfterSeconds: this.sleepAfter, walls: f.walls });
    let wx = f.home.x + pose.dx;
    let wy = f.home.y + pose.dy;
    if (f.clamp) {
      const c = f.clamp(wx, wy);
      wx = c.x;
      wy = c.y;
    }
    const o = f.origin ?? f.home;
    const sleeping = pose.mode === "sleep";
    // Asleep: standing frame, a bit darker and lowered.
    const lower = sleeping ? 2 : 0;
    this.sprite.setPosition(o.x + (wx - f.home.x), o.y + (wy - f.home.y) + lower).setFlipX(pose.facing === "left");
    this.sprite.setTint(sleeping ? 0x9a9ab8 : 0xffffff);
    if (pose.moving) {
      ensurePetAnim(this.scene, this.kind, this.pet);
      this.sprite.play(petRunAnimKey(this.kind), true);
    } else {
      this.sprite.stop();
      this.sprite.setFrame(this.pet.idleFrame);
    }
    this.zText.setVisible(sleeping);
    if (sleeping) this.zText.setPosition(this.sprite.x + 6, this.sprite.y - this.sprite.displayHeight - 1 + Math.sin(f.nowMs / 400) * 1.5);
    this.last = { x: wx, y: wy, t: f.nowMs, moving: pose.moving, facing: pose.facing, mode: pose.mode };
    return this.last;
  }

  destroy(): void {
    this.zText.destroy();
  }
}

// ---------------------------------------------------------------- Atlas pets

const PET_ATLAS_KEY = "pets-atlas";
/** Scenes that asked for the atlas already (loadImages retries by itself). */
const atlasAsked = new WeakSet<Phaser.Scene>();

/** Whether the pet atlas is in; if not, fetch it (safe to call every frame: it is asked for once). */
export function ensurePetAtlas(scene: Phaser.Scene): boolean {
  if (scene.textures.exists(PET_ATLAS_KEY)) return true;
  if (atlasAsked.has(scene)) return false;
  atlasAsked.add(scene);
  const { sheet, frameWidth, frameHeight, margin, spacing } = PET_ATLAS;
  loadImages(scene, [`${import.meta.env.BASE_URL}${sheet}`], ([image]) => {
    if (scene.textures.exists(PET_ATLAS_KEY)) return;
    const atlas = scene.textures.addSpriteSheet(PET_ATLAS_KEY, image, { frameWidth, frameHeight, margin, spacing });
    atlas?.setFilter(Phaser.Textures.FilterMode.NEAREST);
    for (let row = 0; row < PET_ATLAS.heartRow; row++) {
      const { x, y } = petHomeAt(row);
      atlas?.add(petHomeFrame(row), 0, x, y, PET_ATLAS.homeWidth, PET_ATLAS.homeHeight);
    }
  });
  return false;
}

const petHomeFrame = (row: number) => `home-${row}`;

/**
 * The picture of an atlas pet's piece: the empty home while the pet walks about, or the catalog picture `stillKey`
 * (home with the pet in front) while decorating, building or loading. Both are the same size.
 */
export function drawPetHome(img: Phaser.GameObjects.Image, row: number, stillKey: string, still: boolean): void {
  const key = still ? stillKey : PET_ATLAS_KEY;
  if (img.texture.key !== key) img.setTexture(key, still ? undefined : petHomeFrame(row));
}

/** Whether `img` shows an empty home right now (test hook). */
export const isPetHome = (img: Phaser.GameObjects.Image | undefined): boolean => img?.texture?.key === PET_ATLAS_KEY;

export interface LifePetFrame {
  nowMs: number;
  /** World position of the foot of the home's picture. */
  home: { x: number; y: number };
  /** Every player's world position: the pet sleeps while nobody is near. */
  players: readonly { x: number; y: number }[];
  /** Room around `home` the pet stays in. */
  bounds: PetBounds;
  /** false = not drawn: another place is on screen, or the still picture stands in for it (decorating, building). */
  shown: boolean;
}

/** What a LifePet drew last frame (world coordinates of the feet). */
export interface LifePetPose {
  x: number;
  y: number;
  t: number;
  moving: boolean;
  facing: "left" | "right";
  mode: PetLifeMode;
  frame: number;
}

/** One atlas pet: a single sprite standing in the world, posed by stepPetLife. Shadow and "z z" are in its frames. */
export class LifePet {
  private sprite?: Phaser.GameObjects.Sprite;
  private drawnFrame = -1;
  private readonly state = initPetLife();
  private readonly sleepAfter = testPetSleepSeconds();
  pose?: LifePetPose;

  constructor(
    private readonly scene: Phaser.Scene,
    readonly kind: string,
    private readonly pet: PetDef & { life: NonNullable<PetDef["life"]> },
    private readonly seed: number,
  ) {}

  /** Drawn right now (false while hidden or while the atlas loads). */
  get visible(): boolean {
    return !!this.sprite?.visible;
  }

  /** Height of the pet as posed now, for its touch area and hearts. */
  get height(): number {
    return this.pose?.mode === "sleep" ? 24 : this.pet.life.tall;
  }

  update({ nowMs, home, players, bounds, shown }: LifePetFrame): LifePetPose {
    const at = this.state.at ?? { x: 0, y: 0 };
    let nearest: number | null = null;
    for (const q of players) nearest = Math.min(nearest ?? Infinity, Math.hypot(q.x - home.x - at.x, q.y - home.y - at.y));
    const p = stepPetLife(this.state, this.seed, nowMs, nearest, this.pet, bounds, { sleepAfterSeconds: this.sleepAfter });
    const frame = this.pet.life.row * PET_ATLAS.columns + p.column;
    const pose = (this.pose = { x: home.x + p.dx, y: home.y + p.dy, t: nowMs, moving: p.moving, facing: p.facing, mode: p.mode, frame });
    if (!shown || !ensurePetAtlas(this.scene)) {
      if (this.sprite?.visible) this.sprite.setVisible(false);
      return pose;
    }
    const sprite = (this.sprite ??= this.scene.add.sprite(0, 0, PET_ATLAS_KEY, frame).setOrigin(0.5, 1));
    sprite.setPosition(pose.x, pose.y).setFlipX(p.flip);
    if (!sprite.visible) sprite.setVisible(true);
    if (sprite.depth !== pose.y) sprite.setDepth(pose.y);
    if (frame !== this.drawnFrame) sprite.setFrame((this.drawnFrame = frame));
    return pose;
  }

  destroy(): void {
    this.sprite?.destroy();
    this.sprite = undefined;
  }
}

/** The LifePet of a catalog piece, or undefined for anything that isn't an atlas pet. */
export function makeLifePet(scene: Phaser.Scene, def: DecorationDef | undefined, seed: number): LifePet | undefined {
  const pet = def?.pet;
  if (!pet?.life) return undefined;
  ensurePetAtlas(scene);
  return new LifePet(scene, def!.kind, pet as PetDef & { life: NonNullable<PetDef["life"]> }, seed);
}

// ---------------------------------------------------------------- Patting

/** A pet on screen: where its feet are and how tall it is, whoever draws it. */
export interface PetSpot {
  /** Decoration id, or petTileId of its cell. */
  id: string;
  x: number;
  y: number;
  height: number;
}

const HEART_MS = 1100;
/** Above everything standing on the floor, below the weather and the night tint. */
const HEART_DEPTH = 9000;
/** Touch area around the pet: half its width, and room added on every side (more for fingers). */
const PET_HALF_WIDTH = 18;
const PAT_MARGIN = isTouchDevice() ? 14 : 4;
/** A press this short that hardly moved is a pat; anything else was meant for walking. */
const TAP_MS = 450;
const TAP_PX = 14;

/**
 * Patting pets with the mouse or a finger: hearts over the pet on both screens. Pets are not interactive objects, so
 * they never take a press from anything: a press counts only if it hit no button, player or piece, and neither
 * decorating nor building is on, both when it starts and when it ends.
 */
export class PetCare {
  private readonly hearts = new Map<string, { image: Phaser.GameObjects.Image; since: number }>();
  private press?: { pointerId: number; id: string; x: number; y: number };
  private lastPat = -Infinity;
  private readonly offPatted: () => void;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly room: Room<BobaShopState>,
    /** Every pet on screen now. */
    private readonly spots: () => PetSpot[],
    /** Whether presses are free for pets (no decorate or build mode). */
    private readonly allowed: () => boolean,
  ) {
    scene.input.on(Phaser.Input.Events.POINTER_DOWN, this.onDown, this);
    scene.input.on(Phaser.Input.Events.POINTER_UP, this.onUp, this);
    scene.input.on(Phaser.Input.Events.POINTER_UP_OUTSIDE, this.onUpOutside, this);
    window.addEventListener(PETS_CATALOG_OPEN, this.loadAtlas);
    window.addEventListener(BUILD_PALETTE_DRAG, this.onBuildDrag);
    scene.game.events.on(PALETTE_DRAG_START, this.onDecorDrag);
    this.offPatted = room.onMessage(ServerEvents.PetPatted, (msg: PetPattedEvent) => this.showHeart(msg.id));
    // Leaving the room destroys the game, which only tells DESTROY.
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, this.destroy, this);
    scene.events.once(Phaser.Scenes.Events.DESTROY, this.destroy, this);
  }

  /** Move the hearts with their pets. */
  update(): void {
    if (!this.hearts.size) return;
    const now = performance.now();
    const spots = this.spots();
    for (const [id, heart] of this.hearts) {
      const age = now - heart.since;
      const spot = age < HEART_MS ? spots.find((s) => s.id === id) : undefined;
      if (!spot) {
        heart.image.destroy();
        this.hearts.delete(id);
        continue;
      }
      heart.image
        .setPosition(spot.x, spot.y - spot.height + 8)
        .setFrame(PET_ATLAS.heartRow * PET_ATLAS.columns + Math.floor((age / HEART_MS) * PET_ATLAS.heartFrames));
    }
  }

  /** Ids of the pets with hearts over them (test hook). */
  hearted(): string[] {
    return [...this.hearts.keys()];
  }

  private destroy() {
    this.scene.events.off(Phaser.Scenes.Events.SHUTDOWN, this.destroy, this);
    this.scene.events.off(Phaser.Scenes.Events.DESTROY, this.destroy, this);
    this.scene.input?.off(Phaser.Input.Events.POINTER_DOWN, this.onDown, this);
    this.scene.input?.off(Phaser.Input.Events.POINTER_UP, this.onUp, this);
    this.scene.input?.off(Phaser.Input.Events.POINTER_UP_OUTSIDE, this.onUpOutside, this);
    window.removeEventListener(PETS_CATALOG_OPEN, this.loadAtlas);
    window.removeEventListener(BUILD_PALETTE_DRAG, this.onBuildDrag);
    this.scene.game.events.off(PALETTE_DRAG_START, this.onDecorDrag);
    this.offPatted();
    for (const { image } of this.hearts.values()) image.destroy();
    this.hearts.clear();
    this.press = undefined;
    // The atlas goes with the room; the next one loads it again only if it has pets.
    if (this.scene.textures?.exists(PET_ATLAS_KEY)) this.scene.textures.remove(PET_ATLAS_KEY);
    atlasAsked.delete(this.scene);
  }

  private loadAtlas = () => void ensurePetAtlas(this.scene);
  private onDecorDrag = (e: PaletteDragStart) => {
    if (getDecorationDef(e.kind)?.pet) this.loadAtlas();
  };
  private onBuildDrag = (e: Event) => {
    const kind = getBuildTile((e as CustomEvent<BuildPaletteDrag>).detail.tool)?.decor;
    if (kind && getDecorationDef(kind)?.pet) this.loadAtlas();
  };

  private onDown(pointer: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]) {
    const second = this.press && this.press.pointerId !== pointer.id;
    this.press = undefined;
    if (second) return; // two fingers at once: neither of them is a pat
    if (over.length || !this.allowed()) return;
    const at = this.scene.cameras.main.getWorldPoint(pointer.x, pointer.y);
    let best: PetSpot | undefined;
    for (const s of this.spots()) {
      const inside =
        Math.abs(at.x - s.x) <= PET_HALF_WIDTH + PAT_MARGIN && at.y <= s.y + PAT_MARGIN && at.y >= s.y - s.height - PAT_MARGIN;
      if (inside && (!best || s.y > best.y)) best = s; // the one in front
    }
    if (best) this.press = { pointerId: pointer.id, id: best.id, x: pointer.x, y: pointer.y };
  }

  private onUpOutside() {
    this.press = undefined;
  }

  private onUp(pointer: Phaser.Input.Pointer) {
    const press = this.press;
    if (!press || press.pointerId !== pointer.id) return;
    this.press = undefined;
    const tap = pointer.upTime - pointer.downTime <= TAP_MS && Math.hypot(pointer.x - press.x, pointer.y - press.y) <= TAP_PX;
    if (!tap || !this.allowed()) return;
    const now = performance.now();
    if (now - this.lastPat < PET_PAT_MS) return;
    this.lastPat = now;
    this.showHeart(press.id);
    // An older server would drop the connection over a message it doesn't know: the hearts stay on this screen.
    if (this.room.state.petPats === true) this.room.send(Messages.PatPet, { id: press.id } satisfies PatPetMessage);
  }

  private showHeart(id: string) {
    const spot = this.spots().find((s) => s.id === id);
    if (!spot || !ensurePetAtlas(this.scene)) return; // the pet is not on this screen
    const since = performance.now();
    const old = this.hearts.get(id);
    if (old) old.since = since;
    else {
      const image = this.scene.add.image(spot.x, spot.y - spot.height + 8, PET_ATLAS_KEY, PET_ATLAS.heartRow * PET_ATLAS.columns);
      this.hearts.set(id, { image: image.setOrigin(0.5, 1).setDepth(HEART_DEPTH), since });
    }
  }
}
