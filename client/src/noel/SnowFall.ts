import Phaser from "phaser";
import { WORLD_HEIGHT, WORLD_WIDTH } from "@boba/shared";
import { snowShare } from "./pondSurface";

/** Same layer as the season's particles (WeatherView): above the world and its tint, below lamp glows and HUD texts. */
const SNOW_DEPTH = 9500;
const TEXTURE_KEY = "noel-flakes";
const CELL = 12;
/** Flake radii, far to near. */
const RADII = [1.2, 1.9, 2.8];
/** The camera jumped (door, warp) rather than followed someone. */
const CAMERA_JUMP = 120;
const FADE_PER_SECOND = 0.8;

interface Flake {
  bob: Phaser.GameObjects.Bob;
  alpha: number;
  /** 0 = far (small, slow), 1 = near. */
  near: number;
  vy: number;
  sway: number;
  phase: number;
}

/** The three flakes, each a white dot with a faint blue rim so it also shows on snowy ground. */
function ensureTexture(scene: Phaser.Scene) {
  if (scene.textures.exists(TEXTURE_KEY)) return;
  const texture = scene.textures.createCanvas(TEXTURE_KEY, CELL * RADII.length, CELL);
  if (!texture) return;
  const ctx = texture.getContext();
  RADII.forEach((r, i) => {
    const cx = i * CELL + CELL / 2;
    const dot = (radius: number, style: string) => {
      ctx.fillStyle = style;
      ctx.beginPath();
      ctx.arc(cx, CELL / 2, radius, 0, Math.PI * 2);
      ctx.fill();
    };
    dot(r + 1.1, "rgba(96, 132, 176, 0.38)");
    dot(r, "#ffffff");
    texture.add(i, 0, i * CELL, 0, CELL, CELL);
  });
  texture.refresh();
}

/** Falling snow over the view: one Blitter (a single draw call) with a fixed number of flakes. */
export class SnowFall {
  private readonly blitter: Phaser.GameObjects.Blitter;
  private readonly flakes: Flake[] = [];
  private clock = 0;
  private camX: number;
  private camY: number;

  constructor(
    private readonly scene: Phaser.Scene,
    readonly count: number,
  ) {
    ensureTexture(scene);
    this.blitter = scene.add.blitter(0, 0, TEXTURE_KEY).setScrollFactor(0).setDepth(SNOW_DEPTH).setAlpha(0);
    for (let i = 0; i < count; i++) {
      const size = i % 7 === 0 ? 2 : i % 3 === 0 ? 1 : 0;
      const bob = this.blitter.create(Math.random() * WORLD_WIDTH, Math.random() * WORLD_HEIGHT, size);
      this.flakes.push({
        bob,
        alpha: 0.75 + size * 0.1,
        near: size / 2,
        vy: 22 + size * 13 + Math.random() * 14,
        sway: 6 + Math.random() * 12,
        phase: Math.random() * Math.PI * 2,
      });
    }
    this.camX = scene.cameras.main.scrollX;
    this.camY = scene.cameras.main.scrollY;
  }

  update(dt: number) {
    this.clock += dt;
    if (this.blitter.alpha < 1) this.blitter.setAlpha(Math.min(1, this.blitter.alpha + dt * FADE_PER_SECOND));
    const cam = this.scene.cameras.main;
    let dx = cam.scrollX - this.camX;
    let dy = cam.scrollY - this.camY;
    this.camX = cam.scrollX;
    this.camY = cam.scrollY;
    if (Math.abs(dx) > CAMERA_JUMP || Math.abs(dy) > CAMERA_JUMP) dx = dy = 0;
    const spanX = WORLD_WIDTH + CELL;
    const spanY = WORLD_HEIGHT + CELL;
    for (const f of this.flakes) {
      // Flakes stay in the air while the view scrolls past them, near ones faster than far ones.
      const follow = 0.6 + f.near * 0.4;
      const x = f.bob.x + (7 + Math.sin(this.clock * 0.9 + f.phase) * f.sway) * dt - dx * follow;
      const y = f.bob.y + f.vy * dt - dy * follow;
      f.bob.x = ((((x + CELL) % spanX) + spanX) % spanX) - CELL;
      f.bob.y = ((((y + CELL) % spanY) + spanY) % spanY) - CELL;
      // A bob is placed by its corner, the flake sits in the middle of its cell.
      f.bob.setAlpha(f.alpha * snowShare(this.scene, f.bob.y + CELL / 2));
    }
  }

  destroy() {
    this.blitter.destroy();
  }
}
