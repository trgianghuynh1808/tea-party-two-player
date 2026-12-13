// Pet decorations (T3): the run strip of each pet kind is loaded once in preload; one looping run animation per kind
// is created on first use. Roaming rules live in shared/src/pets.ts.

import Phaser from "phaser";
import {
  DECORATION_CATALOG,
  initPetState,
  stepPet,
  type DecorationDef,
  type PetDef,
  type PetMode,
  type PetState,
} from "@boba/shared";

export const petTextureKey = (kind: string) => `pet-${kind}`;
export const petRunAnimKey = (kind: string) => `pet-run-${kind}`;

/** Load every pet run strip (a few small files; scene preload). */
export function preloadPetTextures(scene: Phaser.Scene): void {
  for (const def of DECORATION_CATALOG) {
    if (!def.pet) continue;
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
  if (!pet || !scene.textures.exists(petTextureKey(def.kind))) return undefined;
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
    const pose = stepPet(this.state, dt, nearest, this.pet as PetDef & { house: NonNullable<PetDef["house"]> }, { sleepAfterSeconds: this.sleepAfter });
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
