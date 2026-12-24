import Phaser from "phaser";
import { decorLight, weatherOfSlot, type DecorLight } from "@boba/shared";
import { Ticker, gfx } from "../graphics";

/** One lamp piece as DecorController reports it (world position of the lamp head). */
export interface LightSource {
  id: string;
  kind: string;
  x: number;
  y: number;
  light: DecorLight;
}

/** What the e2e hook reads for each glow. */
export interface LightRenderInfo {
  kind: string;
  x: number;
  y: number;
  alpha: number;
  radius: number;
  color: number;
}

/** Above the weather layer (9500), below the HUD texts (10000). */
const LIGHT_DEPTH = 9501;
/** Seconds the glow takes to fade in/out, same as the weather blend. */
const FADE_SECONDS = 3;
const FLICKER = 0.03;
/** Looks for lamps per second: at night a dragged lamp takes its glow along, by day nothing shows. */
const SYNC_FPS = { night: 20, day: 4 };
const TEXTURE_KEY = "light-glow";
const TEXTURE_SIZE = 128;

interface Glow {
  kind: string;
  image: Phaser.GameObjects.Image;
  core: Phaser.GameObjects.Image;
  strength: number;
  radius: number;
  color: number;
  phase: number;
  alpha: number;
}

/**
 * Soft warm glow around lamp decorations at night (visual only). One shared radial-gradient texture, one
 * additive Image per lamp piece; images are created/updated only when the set of lamps changes.
 */
export class LightView {
  private readonly glows = new Map<string, Glow>();
  private night = 0;
  private nightInit = false;
  /** Every glow was put out: nothing to update until the next night. */
  private dark = false;
  private clock = 0;
  private readonly lookForLamps = new Ticker();

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly sources: () => LightSource[],
  ) {
    if (!scene.textures.exists(TEXTURE_KEY)) {
      // Concentric translucent discs (alpha accumulates towards the centre): needs no canvas gradient support.
      const g = scene.make.graphics({ x: 0, y: 0 }, false);
      const r = TEXTURE_SIZE / 2;
      const rings = 40;
      g.fillStyle(0xffffff, 0.035);
      for (let i = 0; i < rings; i++) g.fillCircle(r, r, r * (1 - i / rings));
      g.fillStyle(0xffffff, 1);
      g.fillCircle(r, r, r * 0.12);
      g.generateTexture(TEXTURE_KEY, TEXTURE_SIZE, TEXTURE_SIZE);
      g.destroy();
    }
  }

  update(dt: number, weatherSlot: number) {
    if (!Number.isFinite(weatherSlot)) return;
    this.clock += dt;
    const target = weatherOfSlot(weatherSlot).phase === "night" ? 1 : 0;
    if (!this.nightInit) {
      this.night = target;
      this.nightInit = true;
    } else if (this.night !== target) {
      const step = dt / FADE_SECONDS;
      this.night = target > this.night ? Math.min(target, this.night + step) : Math.max(target, this.night - step);
    }
    const { lampGlow } = gfx();
    if (this.lookForLamps.due(dt, this.night > 0 ? SYNC_FPS.night : SYNC_FPS.day)) this.sync();
    if (this.night === 0 && this.dark) return;
    this.dark = this.night === 0;
    for (const g of this.glows.values()) {
      const flicker = 1 + FLICKER * Math.sin(this.clock * 5 + g.phase) * Math.sin(this.clock * 2.3 + g.phase * 1.7);
      g.alpha = this.night > 0 ? g.strength * this.night * flicker : 0;
      g.image.setAlpha(g.alpha).setVisible(g.alpha > 0 && lampGlow > 0);
      g.core.setAlpha(g.alpha * 0.6).setVisible(g.alpha > 0 && lampGlow > 1);
    }
  }

  /** Every glow currently held, including those at alpha 0 (daytime). */
  renderInfo(): LightRenderInfo[] {
    return [...this.glows.values()].map((g) => ({
      kind: g.kind,
      x: g.image.x,
      y: g.image.y,
      alpha: g.alpha,
      radius: g.radius,
      color: g.color,
    }));
  }

  destroy() {
    for (const g of this.glows.values()) {
      g.image.destroy();
      g.core.destroy();
    }
    this.glows.clear();
  }

  /** Create, move or drop images so they match the current lamp pieces. */
  private sync() {
    const seen = new Set<string>();
    for (const s of this.sources()) {
      seen.add(s.id);
      let g = this.glows.get(s.id);
      if (g && g.kind !== s.kind) {
        g.image.destroy();
        g.core.destroy();
        this.glows.delete(s.id);
        g = undefined;
      }
      if (!g) {
        const image = this.scene.add
          .image(s.x, s.y, TEXTURE_KEY)
          .setBlendMode(Phaser.BlendModes.ADD)
          .setDepth(LIGHT_DEPTH)
          .setAlpha(0)
          .setVisible(false);
        const core = this.scene.add
          .image(s.x, s.y, TEXTURE_KEY)
          .setBlendMode(Phaser.BlendModes.ADD)
          .setDepth(LIGHT_DEPTH)
          .setAlpha(0)
          .setVisible(false);
        g = { kind: s.kind, image, core, strength: 0, radius: 0, color: 0, phase: Math.random() * 6.28, alpha: 0 };
        this.glows.set(s.id, g);
      }
      g.strength = s.light.strength;
      g.radius = s.light.radius;
      g.color = s.light.color;
      g.image.setTint(s.light.color).setScale((s.light.radius * 2) / TEXTURE_SIZE);
      g.core.setTint(s.light.color).setScale((s.light.radius * 0.5) / TEXTURE_SIZE);
      if (g.image.x !== s.x || g.image.y !== s.y) {
        g.image.setPosition(s.x, s.y);
        g.core.setPosition(s.x, s.y);
      }
    }
    for (const [id, g] of this.glows) {
      if (seen.has(id)) continue;
      g.image.destroy();
      g.core.destroy();
      this.glows.delete(id);
    }
  }
}
