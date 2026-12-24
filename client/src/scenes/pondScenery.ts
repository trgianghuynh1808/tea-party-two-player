// Pond artwork (cutaway view): file names, positions and motion of every loose piece. Positions are px inside the
// 960x600 pond box (add POND.x / POND.y). Images are built by client/assets-src/tools/build_pond_scene.py.

export interface PondImage {
  key: string;
  /** Relative to the app base, no leading slash. */
  file: string;
}

export interface SceneryItem extends PondImage {
  x: number;
  y: number;
  originX: number;
  originY: number;
  scale: number;
  /** sway: turns around its origin; rise: bubble going up, then again; drift: slides sideways and back. */
  motion: "frames" | "sway" | "rise" | "drift";
  /** sway: degrees; rise / drift: px. */
  amplitude: number;
  /** Seconds per cycle. */
  period: number;
  /** bottom: behind the fish; surface: on the water line. */
  layer: "bottom" | "surface";
  /** Set when motion is "frames". */
  sheet?: { frameWidth: number; frameHeight: number; frames: number; fps: number };
}

export const POND_BACKGROUND: PondImage = { key: "pond_background", file: "assets/pond/background.png" };

export const POND_FLOAT: PondImage & {
  frameWidth: number;
  frameHeight: number;
  frames: number;
  fps: number;
  scale: number;
} = { key: "pond_float", file: "assets/pond/float.png", frameWidth: 24, frameHeight: 24, frames: 4, fps: 4, scale: 2 };

/** The origin is the point that sits on the hook position computed by the server. */
export const POND_HOOK: PondImage & { originX: number; originY: number; scale: number } = {
  key: "pond_hook",
  file: "assets/pond/hook.png",
  originX: 0.7,
  originY: 0.5,
  scale: 2,
};

const image = (name: string): PondImage => ({ key: `pond_${name.replace(/-/g, "_")}`, file: `assets/pond/${name}.png` });

/** Water weeds rooted on the bottom; the sheets loop. */
const WEEDS = {
  "weed-twist": { frameWidth: 14, frameHeight: 37, frames: 4, fps: 3 },
  "weed-leaf": { frameWidth: 23, frameHeight: 27, frames: 3, fps: 2 },
  "weed-fern": { frameWidth: 26, frameHeight: 21, frames: 3, fps: 2 },
};
const weed = (name: keyof typeof WEEDS, x: number, y: number, scale = 2): SceneryItem => ({
  ...image(name),
  x,
  y,
  originX: 0.5,
  originY: 1,
  scale,
  motion: "frames",
  amplitude: 0,
  period: WEEDS[name].frames / WEEDS[name].fps,
  layer: "bottom",
  sheet: WEEDS[name],
});

/** Tall reeds: "bank" ones grow on the grass edge, "water" ones on the mud banks under water. */
const reed = (name: "reed-bank" | "reed-water", x: number, y: number, period: number, scale = 1): SceneryItem => ({
  ...image(name),
  x,
  y,
  originX: 0.5,
  originY: 1,
  scale,
  motion: "sway",
  amplitude: 3,
  period,
  layer: "bottom",
});

/** Lily pads: the origin is the middle of the pad, which floats on the water line. */
const LILY_ORIGIN = { "lily-large": 3.5 / 29, "lily-small": 3.5 / 22, "lily-flower": 8.5 / 40 };
const lily = (name: keyof typeof LILY_ORIGIN, x: number, period: number): SceneryItem => ({
  ...image(name),
  x,
  y: 165,
  originX: 0.5,
  originY: LILY_ORIGIN[name],
  scale: 2,
  motion: "drift",
  amplitude: 4,
  period,
  layer: "surface",
});

/** Bubbles start at (x, y) near the bottom and climb `amplitude` px. */
const bubble = (name: "bubble-small" | "bubble-large", x: number, y: number, period: number): SceneryItem => ({
  ...image(name),
  x,
  y,
  originX: 0.5,
  originY: 0.5,
  scale: 1,
  motion: "rise",
  amplitude: y - 176,
  period,
  layer: "bottom",
});

const glint = (x: number, y: number, period: number): SceneryItem => ({
  ...image("glint"),
  x,
  y,
  originX: 0.5,
  originY: 0.5,
  scale: 1,
  motion: "drift",
  amplitude: 10,
  period,
  layer: "surface",
});

export const POND_SCENERY: readonly SceneryItem[] = [
  reed("reed-bank", 4, 262, 4.6),
  reed("reed-bank", 6, 398, 5.2),
  reed("reed-bank", 3, 560, 4.9),
  reed("reed-bank", 956, 246, 5),
  reed("reed-bank", 954, 420, 4.7),
  reed("reed-bank", 957, 574, 5.4),
  reed("reed-water", 26, 250, 5.6),
  reed("reed-water", 32, 366, 6.2),
  reed("reed-water", 40, 474, 5.8, 2),
  reed("reed-water", 934, 262, 6),
  reed("reed-water", 926, 380, 5.5),
  reed("reed-water", 920, 500, 6.4, 2),
  weed("weed-twist", 36, 592),
  weed("weed-twist", 100, 588, 1),
  weed("weed-twist", 168, 592, 1),
  weed("weed-fern", 190, 592),
  weed("weed-twist", 250, 588),
  weed("weed-twist", 282, 592, 1),
  weed("weed-leaf", 340, 592),
  weed("weed-fern", 376, 592),
  weed("weed-twist", 420, 588, 1),
  weed("weed-leaf", 540, 592),
  weed("weed-twist", 562, 588),
  weed("weed-twist", 660, 588, 1),
  weed("weed-twist", 690, 592, 1),
  weed("weed-fern", 730, 592),
  weed("weed-twist", 760, 588),
  weed("weed-leaf", 790, 592),
  weed("weed-twist", 852, 588, 1),
  weed("weed-twist", 930, 592, 1),
  bubble("bubble-large", 112, 540, 9),
  bubble("bubble-small", 118, 520, 7.5),
  bubble("bubble-small", 304, 550, 10),
  bubble("bubble-large", 458, 545, 11),
  bubble("bubble-small", 545, 540, 8),
  bubble("bubble-small", 641, 555, 9.5),
  bubble("bubble-large", 830, 545, 10.5),
  bubble("bubble-small", 838, 530, 8.5),
  lily("lily-flower", 104, 7),
  lily("lily-small", 142, 6),
  lily("lily-large", 218, 8),
  lily("lily-small", 430, 6.5),
  lily("lily-large", 566, 7.5),
  lily("lily-small", 694, 7),
  lily("lily-large", 792, 6.8),
  lily("lily-flower", 868, 7.8),
  glint(330, 176, 6),
  glint(510, 180, 7),
  glint(650, 175, 5.5),
  glint(745, 181, 6.5),
];
