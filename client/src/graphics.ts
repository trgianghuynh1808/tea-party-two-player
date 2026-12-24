import type Phaser from "phaser";
import { drawnObjects } from "./scenes/offscreen";

/**
 * Graphics levels ("Đồ hoạ" menu). Everything that only makes the game prettier reads its numbers from here with `gfx()`,
 * each frame or each time it draws, so a new level shows at once. Fish, hooks, orders, timers, names, players, movement
 * and network messages never depend on the level.
 *
 * Adding an effect: add a field here with its number for all four levels (the type makes you), read it through `gfx()`,
 * and keep "Bình thường" and below inside the budgets of tests/graphics.spec.ts. No Phaser at run time in this file:
 * unit tests load it.
 */
export type GraphicsLevel = "ultra" | "low" | "normal" | "high";

export interface GraphicsConfig {
  /** Weather particles (rain, petals, snow, fireflies): share of the look's density, and at most this many. */
  weatherShare: number;
  weatherMax: number;
  /** Slanted beams over the whole view on sunny days. */
  sunBeams: number;
  /** Night glow of a lamp: 0 none, 1 the halo, 2 halo and bright core. */
  lampGlow: 0 | 1 | 2;
  /** Pond bubbles and glints shown, 0..1 (never the fish, floats or hooks). */
  pondExtras: number;
  /** Times per second the background moves (weeds, reeds, lily pads, bubbles); 0 = still. */
  backgroundFps: number;
  /** Waves of air under air conditioners. */
  breeze: boolean;

  /** Noel (noel/noelEffects.ts): falling flakes on a computer and on a touch screen, lit glows, bulbs that blink. */
  noelFlakes: number;
  noelFlakesTouch: number;
  noelGlow: boolean;
  noelTwinkle: boolean;
  /** House (ShopScene.fitCloseTexts): most pixels per world px a text gets while the camera is zoomed in. */
  zoomedTextResolution: number;
  // Read by the fashion branch once merged (see docs/ARCHITECTURE.md, "Graphics levels").
  /** Fashion: composed character sheets kept after nobody wears them, in MB. */
  idleCharacterMB: number;
}

export const GRAPHICS_LEVELS: Record<GraphicsLevel, GraphicsConfig> = {
  ultra: {
    weatherShare: 0,
    weatherMax: 0,
    sunBeams: 0,
    lampGlow: 0,
    pondExtras: 0,
    backgroundFps: 0,
    breeze: false,
    noelFlakes: 0,
    noelFlakesTouch: 0,
    noelGlow: false,
    noelTwinkle: false,
    zoomedTextResolution: 1,
    idleCharacterMB: 0,
  },
  low: {
    weatherShare: 0.35,
    weatherMax: 30,
    sunBeams: 0,
    lampGlow: 1,
    pondExtras: 0.5,
    backgroundFps: 12,
    breeze: false,
    noelFlakes: 24,
    noelFlakesTouch: 24,
    noelGlow: false,
    noelTwinkle: false,
    zoomedTextResolution: 1.5,
    idleCharacterMB: 4,
  },
  normal: {
    weatherShare: 0.7,
    weatherMax: 70,
    sunBeams: 5,
    lampGlow: 2,
    pondExtras: 1,
    backgroundFps: 30,
    breeze: true,
    noelFlakes: 90,
    noelFlakesTouch: 36,
    noelGlow: true,
    noelTwinkle: true,
    zoomedTextResolution: 2,
    idleCharacterMB: 8,
  },
  high: {
    weatherShare: 1,
    weatherMax: 120,
    sunBeams: 8,
    lampGlow: 2,
    pondExtras: 1,
    backgroundFps: 60,
    breeze: true,
    noelFlakes: 90,
    noelFlakesTouch: 90,
    noelGlow: true,
    noelTwinkle: true,
    zoomedTextResolution: 3,
    idleCharacterMB: 16,
  },
};

/** Menu order, lightest first. */
export const GRAPHICS_MENU: readonly { id: GraphicsLevel; label: string; about: string }[] = [
  { id: "ultra", label: "Siêu nhẹ", about: "Tắt hết hiệu ứng, cho máy yếu" },
  { id: "low", label: "Nhẹ", about: "Ít hiệu ứng, đỡ nóng máy và tốn pin" },
  { id: "normal", label: "Bình thường", about: "Đủ mưa, tuyết, đèn đêm; hợp với đa số máy" },
  { id: "high", label: "Đẹp", about: "Nhiều hiệu ứng nhất, cho máy khoẻ" },
];

/** Every device starts here; only the player changes it. */
export const DEFAULT_LEVEL: GraphicsLevel = "normal";
const STORAGE_KEY = "boba-graphics";

/** The level a stored value stands for; anything unknown is the default. */
export function parseLevel(stored: string | null | undefined): GraphicsLevel {
  // Not Object.hasOwn: missing before Safari 15.4 / Chrome 93, and this runs while the page loads.
  return stored && Object.prototype.hasOwnProperty.call(GRAPHICS_LEVELS, stored) ? (stored as GraphicsLevel) : DEFAULT_LEVEL;
}

function readStored(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null; // no storage (private mode, unit tests)
  }
}

let level = parseLevel(readStored());
const listeners = new Set<(level: GraphicsLevel) => void>();

export const graphicsLevel = (): GraphicsLevel => level;
/** The numbers of the level in use. Read it when drawing, don't keep it. */
export const gfx = (): GraphicsConfig => GRAPHICS_LEVELS[level];

/** The player picked a level: used from the next frame and remembered on this device. */
export function setGraphicsLevel(next: GraphicsLevel): void {
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Not remembered, still applied.
  }
  if (next === level) return;
  level = next;
  for (const cb of [...listeners]) cb(next);
}

/** Only for what is built once (tweens, sheets); returns the unsubscribe function. */
export function onGraphicsChange(cb: (level: GraphicsLevel) => void): () => void {
  listeners.add(cb);
  return () => void listeners.delete(cb);
}

/** How many of `density` weather particles a level draws. */
export const particleCount = (density: number, config: GraphicsConfig): number =>
  Math.min(config.weatherMax, Math.round(density * config.weatherShare));

/** Lets something run `fps` times per second from a per-frame update; 0 = never. */
export class Ticker {
  private left = 0;
  due(dt: number, fps: number): boolean {
    if (fps <= 0) return false;
    this.left -= dt;
    if (this.left > 0) return false;
    this.left = Math.max(0, this.left + 1 / fps);
    return true;
  }
}

// ---------------------------------------------------------------- "Máy hơi chậm?"

/** A second under this many frames counts as slow. */
const SLOW_FPS = 35;
const SLOW_SECONDS = 6;
/** A gap this long is a hidden tab or a load, not a slow frame. */
const PAUSE_MS = 1000;

/** Tells once when the frame rate stayed low for SLOW_SECONDS in a row. It never changes the level. */
export class SlowFrameWatch {
  private ms = 0;
  private frames = 0;
  private slowSeconds = 0;
  private told = false;

  /** `busy`: loading or hidden, start counting again after it. Returns true the one time to suggest a lower level. */
  frame(deltaMs: number, busy = false): boolean {
    if (this.told) return false;
    if (busy || deltaMs >= PAUSE_MS) {
      this.ms = this.frames = this.slowSeconds = 0;
      return false;
    }
    this.ms += deltaMs;
    this.frames += 1;
    if (this.ms < 1000) return false;
    this.slowSeconds = (this.frames * 1000) / this.ms < SLOW_FPS ? this.slowSeconds + 1 : 0;
    this.ms = this.frames = 0;
    this.told = this.slowSeconds >= SLOW_SECONDS;
    return this.told;
  }
}

// ---------------------------------------------------------------- What a frame costs (tests)

export interface GraphicsStats {
  level: GraphicsLevel;
  /** WebGL draw calls and vertices of the last frame. */
  drawCalls: number;
  vertices: number;
  /** Top-level objects drawn in the last frame, and held by the scene. */
  drawn: number;
  objects: number;
  /** Graphics cleared to be drawn again, since the counter was installed. */
  graphicsRedraws: number;
  /** Everything held in GPU memory as pictures, 4 bytes per pixel. */
  textureMB: number;
}

let drawCalls = 0;
let vertices = 0;
let graphicsRedraws = 0;
let lastFrame = { drawCalls: 0, vertices: 0 };

/** Test mode only: count what reaches WebGL. */
export function countDrawing(scene: Phaser.Scene): void {
  const renderer = scene.game.renderer as Phaser.Renderer.WebGL.WebGLRenderer & { counted?: boolean };
  if (!renderer.gl || renderer.counted) return;
  renderer.counted = true;
  const { gl } = renderer;
  const arrays = gl.drawArrays.bind(gl);
  gl.drawArrays = (mode, first, count) => {
    drawCalls += 1;
    vertices += count;
    arrays(mode, first, count);
  };
  scene.game.events.on("prerender", () => (drawCalls = vertices = 0));
  scene.game.events.on("postrender", () => (lastFrame = { drawCalls, vertices }));
}

/** Test mode only: `clear` calls, which mean a drawing is made again. */
export function countRedraws(proto: Phaser.GameObjects.Graphics & { counted?: boolean }): void {
  if (proto.counted) return;
  proto.counted = true;
  const clear = proto.clear;
  proto.clear = function (this: Phaser.GameObjects.Graphics) {
    graphicsRedraws += 1;
    return clear.call(this);
  };
}

export function graphicsStats(scene: Phaser.Scene): GraphicsStats {
  const { glTextureWrappers = [] } = scene.game.renderer as unknown as { glTextureWrappers?: { width: number; height: number }[] };
  const bytes = glTextureWrappers.reduce((sum, t) => sum + (t.width || 0) * (t.height || 0) * 4, 0);
  return { level, ...lastFrame, drawn: drawnObjects(), objects: scene.children.length, graphicsRedraws, textureMB: Math.round(bytes / 1e5) / 10 };
}
