import Phaser from "phaser";
import {
  WEATHER_LOOKS,
  WEATHER_MAX_PARTICLES,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  weatherKey,
  weatherOfSlot,
  type DayPhase,
  type Season,
  type WeatherLook,
  type WeatherParticle,
} from "@boba/shared";
import { gfx, particleCount } from "../graphics";
import { noelHidesParticles } from "../noel/noelRules";
import { tetHidesParticles } from "../tet/tetRules";
import { snowShare } from "../noel/pondSurface";
import { ParticleLayer } from "./ParticleLayer";

/** The weather as drawn right now (read for the e2e hook, see testHook.ts). */
export interface WeatherRenderInfo {
  season: Season;
  phase: DayPhase;
  /** Opacity of the colour overlay as drawn (already halved indoors). */
  tintAlpha: number;
  /** Particle kind of the current weather, see WeatherParticle. */
  particle: string;
  /** Particles drawn this frame (0 indoors). */
  particles: number;
  outdoor: boolean;
}

/** Above the world and the station labels (9000), below the HUD texts (10000). */
const WEATHER_DEPTH = 9500;
/** Seconds the overlay and the particles take to blend into a new weather. */
const FADE_SECONDS = 3;
/** Indoors only a lighter tint is drawn, with no particles. */
const INDOOR_TINT_SHARE = 0.5;
/** Longest frame step the particles integrate in one go. */
const MAX_STEP = 0.1;

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  phase: number;
  size: number;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpColor(a: number, b: number, t: number): number {
  const r = Math.round(lerp((a >> 16) & 0xff, (b >> 16) & 0xff, t));
  const g = Math.round(lerp((a >> 8) & 0xff, (b >> 8) & 0xff, t));
  const bl = Math.round(lerp(a & 0xff, b & 0xff, t));
  return (r << 16) | (g << 8) | bl;
}

/**
 * Global weather (T139): a screen-space colour overlay plus one ParticleLayer with a fixed pool of particles
 * (petals, rain, sun rays, fireflies, leaves, snow). Purely visual, fewer on the
 * lighter graphics levels (graphics.ts). Indoors only a light tint is drawn, in a mini game nothing.
 */
export class WeatherView {
  private readonly tintRect: Phaser.GameObjects.Rectangle;
  private readonly layer: ParticleLayer;
  private readonly pool: Particle[] = [];

  private slot: number | null = null;
  private look: WeatherLook | null = null;
  private outdoor = false;

  // Blend between the previous look (from*) and the current one.
  private fromTint = 0;
  private fromAlpha = 0;
  private fade = 1;
  private clock = 0;
  private drawn = 0;

  constructor(private readonly scene: Phaser.Scene) {
    this.tintRect = scene.add
      .rectangle(0, 0, WORLD_WIDTH, WORLD_HEIGHT, 0xffffff, 0)
      .setOrigin(0)
      .setScrollFactor(0)
      .setDepth(WEATHER_DEPTH);
    this.layer = new ParticleLayer(scene, WEATHER_DEPTH);
    for (let i = 0; i < WEATHER_MAX_PARTICLES; i++) this.pool.push({ x: 0, y: 0, vx: 0, vy: 0, phase: 0, size: 1 });
  }

  /** Show the weather of a slot; the first call snaps, later changes blend over FADE_SECONDS. */
  setWeather(slot: number): void {
    if (!Number.isFinite(slot)) return;
    if (slot === this.slot) return;
    const first = this.slot === null;
    const next = WEATHER_LOOKS[weatherKey(slot)];
    if (!first) {
      this.fromTint = this.currentTint();
      this.fromAlpha = this.currentBaseAlpha();
    }
    const kindChanged = this.look?.particle !== next.particle;
    this.slot = slot;
    this.look = next;
    this.fade = first ? 1 : 0;
    if (first) {
      this.fromTint = next.tint;
      this.fromAlpha = next.tintAlpha;
    }
    if (kindChanged) this.seedParticles(next.particle);
    this.apply();
  }

  /** `tinted` false = no colour overlay at all: it covers the whole screen, which the mini game cannot spare. */
  setOutdoor(outdoor: boolean, tinted = true): void {
    this.tintRect.setVisible(tinted);
    if (outdoor === this.outdoor) return;
    this.outdoor = outdoor;
    this.apply();
  }

  update(dtSeconds: number): void {
    if (!this.look) return;
    const dt = Math.min(Math.max(dtSeconds, 0), MAX_STEP);
    this.clock += dt;
    if (this.fade < 1) {
      this.fade = Math.min(1, this.fade + dt / FADE_SECONDS);
      this.apply();
    }
    this.drawParticles(dt);
  }

  renderInfo(): WeatherRenderInfo | null {
    if (this.slot === null || !this.look) return null;
    const { season, phase } = weatherOfSlot(this.slot);
    return {
      season,
      phase,
      // The colour opacity is the fill alpha (setFillStyle); the object alpha stays 1.
      tintAlpha: this.tintRect.fillAlpha,
      particle: this.look.particle,
      particles: this.drawn,
      outdoor: this.outdoor,
    };
  }

  private currentTint(): number {
    return this.look ? lerpColor(this.fromTint, this.look.tint, this.fade) : this.fromTint;
  }

  private currentBaseAlpha(): number {
    return this.look ? lerp(this.fromAlpha, this.look.tintAlpha, this.fade) : this.fromAlpha;
  }

  private apply(): void {
    const share = this.outdoor ? 1 : INDOOR_TINT_SHARE;
    this.tintRect.setFillStyle(this.currentTint(), this.currentBaseAlpha() * share);
  }

  private seedParticles(kind: WeatherParticle): void {
    for (const p of this.pool) this.respawn(p, kind, true);
  }

  private respawn(p: Particle, kind: WeatherParticle, anywhere: boolean): void {
    const rnd = Math.random;
    p.phase = rnd() * Math.PI * 2;
    p.x = rnd() * WORLD_WIDTH;
    p.y = anywhere ? rnd() * WORLD_HEIGHT : -10;
    switch (kind) {
      case "petal":
        p.vx = 14 + rnd() * 16;
        p.vy = 30 + rnd() * 25;
        p.size = 2.5 + rnd() * 1.5;
        break;
      case "rain":
        p.vx = -60;
        p.vy = 520 + rnd() * 160;
        p.size = 9 + rnd() * 6;
        if (!anywhere) p.y = -20;
        break;
      case "leaf":
        p.vx = -18 + rnd() * 36;
        p.vy = 38 + rnd() * 30;
        p.size = 3 + rnd() * 2;
        break;
      case "snow":
        p.vx = -8 + rnd() * 16;
        p.vy = 24 + rnd() * 34;
        p.size = 1.5 + rnd() * 2;
        break;
      case "firefly":
        p.vx = (rnd() - 0.5) * 24;
        p.vy = (rnd() - 0.5) * 24;
        p.size = 2 + rnd() * 1.5;
        p.y = rnd() * WORLD_HEIGHT;
        break;
      case "sun":
        p.x = 80 + rnd() * (WORLD_WIDTH - 80);
        p.y = 0;
        p.vx = 0;
        p.vy = 0;
        p.size = 30 + rnd() * 40;
        break;
      default:
        break;
    }
  }

  private drawParticles(dt: number): void {
    const look = this.look;
    const g = this.layer;
    const shown = look && this.outdoor && look.particle !== "none" && !noelHidesParticles(look.particle) && !tetHidesParticles(look.particle);
    const wanted = !shown ? 0 : look.particle === "sun" ? Math.min(look.density, gfx().sunBeams) : particleCount(look.density, gfx());
    const count = Math.min(wanted, this.pool.length);
    this.drawn = count;
    g.begin();
    if (count === 0) return g.end();
    const kind = look!.particle;
    const fade = this.fade;
    const t = this.clock;

    for (let i = 0; i < count; i++) {
      const p = this.pool[i];
      switch (kind) {
        case "rain": {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          if (p.y > WORLD_HEIGHT) this.respawn(p, kind, false);
          if (p.x < -10) p.x += WORLD_WIDTH + 20;
          g.line(p.x, p.y, p.x + (p.vx / p.vy) * p.size, p.y - p.size, 0xcfe6f5, 0.55 * fade);
          break;
        }
        case "petal": {
          p.x += (p.vx + Math.sin(t * 1.4 + p.phase) * 18) * dt;
          p.y += p.vy * dt;
          if (p.y > WORLD_HEIGHT + 6) this.respawn(p, kind, false);
          if (p.x > WORLD_WIDTH + 6) p.x -= WORLD_WIDTH + 12;
          g.dot(p.x, p.y, p.size * 2, p.size * (1.1 + 0.5 * Math.sin(t * 3 + p.phase)), 0xffb7cf, 0.85 * fade);
          break;
        }
        case "leaf": {
          p.x += (p.vx + Math.sin(t * 1.1 + p.phase) * 22) * dt;
          p.y += p.vy * dt;
          if (p.y > WORLD_HEIGHT + 6) this.respawn(p, kind, false);
          if (p.x < -6) p.x += WORLD_WIDTH + 12;
          if (p.x > WORLD_WIDTH + 6) p.x -= WORLD_WIDTH + 12;
          const height = p.size * (1 + 0.6 * Math.abs(Math.sin(t * 2 + p.phase)));
          g.dot(p.x, p.y, p.size * 2.2, height, i % 2 === 0 ? 0xd9722b : 0xb8481f, 0.9 * fade);
          break;
        }
        case "snow": {
          p.x += (p.vx + Math.sin(t * 0.9 + p.phase) * 10) * dt;
          p.y += p.vy * dt;
          if (p.y > WORLD_HEIGHT + 4) this.respawn(p, kind, false);
          if (p.x < -4) p.x += WORLD_WIDTH + 8;
          if (p.x > WORLD_WIDTH + 4) p.x -= WORLD_WIDTH + 8;
          const share = snowShare(this.scene, p.y);
          if (share === 0) break;
          g.dot(p.x, p.y, p.size * 2, p.size * 2, 0xffffff, 0.9 * fade * share);
          break;
        }
        case "firefly": {
          p.vx += (Math.random() - 0.5) * 40 * dt;
          p.vy += (Math.random() - 0.5) * 40 * dt;
          p.vx = Phaser.Math.Clamp(p.vx, -22, 22);
          p.vy = Phaser.Math.Clamp(p.vy, -22, 22);
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          if (p.x < 0) p.x += WORLD_WIDTH;
          if (p.x > WORLD_WIDTH) p.x -= WORLD_WIDTH;
          if (p.y < 0) p.y += WORLD_HEIGHT;
          if (p.y > WORLD_HEIGHT) p.y -= WORLD_HEIGHT;
          const glow = 0.45 + 0.55 * Math.sin(t * 2.2 + p.phase);
          g.dot(p.x, p.y, p.size * 6, p.size * 6, 0xe6ff7a, 0.18 * glow * fade);
          g.dot(p.x, p.y, p.size * 1.8, p.size * 1.8, 0xf6ffb0, (0.5 + 0.5 * glow) * fade);
          break;
        }
        case "sun": {
          // Slanted light beams from the top edge, gently pulsing.
          const pulse = 0.5 + 0.5 * Math.sin(t * 0.8 + p.phase);
          g.beam(p.x, p.size, p.x - 140 + p.size, 0xfff2a8, (0.05 + 0.05 * pulse) * fade);
          break;
        }
        default:
          break;
      }
    }
    g.end();
  }
}
