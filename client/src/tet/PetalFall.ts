import type Phaser from "phaser";
import { WORLD_HEIGHT, WORLD_WIDTH } from "@boba/shared";
import { snowShare } from "../noel/pondSurface";
import { ATLAS_KEY, PETALS, PETAL_PX, PETAL_TURNS, frameOf } from "./tetArt";

/** Same layer as the season's particles (WeatherView): above the world and its tint, below lamp glows and HUD texts. */
const DEPTH = 9500;
/** The camera jumped (door, warp) rather than followed someone. */
const CAMERA_JUMP = 120;

interface Petal {
  bob: Phaser.GameObjects.Bob;
  art: string;
  small: boolean;
  vy: number;
  sway: number;
  phase: number;
  /** Quarter turns per second. */
  spin: number;
  frame: string;
}

/** Apricot and peach blossoms drifting down over the view: one Blitter (a single draw call), a fixed number of them. */
export class PetalFall {
  private readonly blitter: Phaser.GameObjects.Blitter;
  private readonly petals: Petal[] = [];
  private clock = 0;
  private camX: number;
  private camY: number;

  /** The atlas must be loaded. */
  constructor(
    private readonly scene: Phaser.Scene,
    readonly count: number,
  ) {
    this.blitter = scene.add.blitter(0, 0, ATLAS_KEY).setScrollFactor(0).setDepth(DEPTH);
    for (let i = 0; i < count; i++) {
      const art = PETALS[i % PETALS.length];
      const small = i % 5 > 1;
      const frame = frameOf(art, small ? PETAL_TURNS : 0);
      this.petals.push({
        bob: this.blitter.create(Math.random() * WORLD_WIDTH, Math.random() * WORLD_HEIGHT, frame),
        art,
        small,
        frame,
        vy: (small ? 20 : 30) + Math.random() * 14,
        sway: 14 + Math.random() * 20,
        phase: Math.random() * Math.PI * 2,
        spin: 0.6 + Math.random() * 1.2,
      });
    }
    this.camX = scene.cameras.main.scrollX;
    this.camY = scene.cameras.main.scrollY;
  }

  update(dt: number) {
    this.clock += dt;
    const cam = this.scene.cameras.main;
    let dx = cam.scrollX - this.camX;
    let dy = cam.scrollY - this.camY;
    this.camX = cam.scrollX;
    this.camY = cam.scrollY;
    if (Math.abs(dx) > CAMERA_JUMP || Math.abs(dy) > CAMERA_JUMP) dx = dy = 0;
    const spanX = WORLD_WIDTH + PETAL_PX;
    const spanY = WORLD_HEIGHT + PETAL_PX;
    for (const p of this.petals) {
      // They stay in the air while the view scrolls past them, near ones faster than far ones.
      const follow = p.small ? 0.7 : 1;
      const x = p.bob.x + (10 + Math.sin(this.clock * 1.1 + p.phase) * p.sway) * dt - dx * follow;
      const y = p.bob.y + p.vy * dt - dy * follow;
      p.bob.x = ((((x + PETAL_PX) % spanX) + spanX) % spanX) - PETAL_PX;
      p.bob.y = ((((y + PETAL_PX) % spanY) + spanY) % spanY) - PETAL_PX;
      p.bob.setAlpha((p.small ? 0.8 : 0.95) * snowShare(this.scene, p.bob.y + PETAL_PX / 2));
      const frame = frameOf(p.art, (p.small ? PETAL_TURNS : 0) + (Math.floor(this.clock * p.spin + p.phase) % PETAL_TURNS));
      if (frame !== p.frame) p.bob.setFrame((p.frame = frame));
    }
  }

  destroy() {
    this.blitter.destroy();
  }
}
