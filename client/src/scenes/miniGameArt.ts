import type Phaser from "phaser";
import { CLIMB_LEVEL, type ClimbRect } from "@boba/shared";
import { loadImages } from "../noelExtras/lazyImages";
import atlas from "./miniGameAtlas.json";

/**
 * The pictures of the mini game: the gate in the street and the course of "Leo núi buộc dây". They are made by
 * client/assets-src/minigame/build_minigame.py (sources and licences there) and only fetched by the `ensure...` calls,
 * never in preload.
 */
type CourseFrame = keyof typeof atlas.sheets.course;
type ExtraFrame = keyof typeof atlas.sheets.extras;
type Picture = readonly [key: string, frame: string];

/** World px per art pixel of the course; the background is further away and bigger. */
export const COURSE_SCALE = 2;
export const SCENERY_SCALE = 3;
export const FLAG_FRAMES = 10;
/** Rope pieces in a row make the rope; each covers this much and overlaps the next one a little. */
export const ROPE_PIECES = 8;
export const ROPE_STEP = 6;

const COURSE_KEY = "climb-course";
const EXTRAS_KEY = "climb-extras";
const GROUND_KEY = "climb-ground";
const GATE_KEY = "minigame-gate";
const MAT_KEY = "minigame-mat";
const LINEAR = 0; // Phaser.Textures.FilterMode
const NEAREST = 1;

const url = (name: string) => `${import.meta.env.BASE_URL}assets/minigame/${name}.png?v=${atlas.version}`;

export const coursePicture = (name: CourseFrame): Picture => [COURSE_KEY, name];
export const extraPicture = (name: ExtraFrame): Picture => [EXTRAS_KEY, name];
export const flagPicture = (i: number): Picture => [COURSE_KEY, `flag${i % FLAG_FRAMES}`];
export const ropePicture = (i: number): Picture => [EXTRAS_KEY, `rope${i % ROPE_PIECES}`];
/** The ground of `CLIMB_LEVEL.solids[i]`, exactly as big as the solid at COURSE_SCALE. */
export const groundPicture = (i: number): Picture => [GROUND_KEY, String(i)];

/** Ground goes down to the bottom of the course; anything else is a stack of boxes. */
export const isGround = (r: ClimbRect) => r.y + r.height >= COURSE_BOTTOM;
const COURSE_BOTTOM = Math.max(...CLIMB_LEVEL.solids.map((s) => s.y + s.height));

const asked = new WeakMap<Phaser.Scene, Set<string>>();

/** True once per scene for each `name`. */
function askOnce(scene: Phaser.Scene, name: string): boolean {
  const names = asked.get(scene) ?? new Set();
  asked.set(scene, names);
  if (names.has(name)) return false;
  names.add(name);
  return true;
}

/** The pictures of the gate and its doormat; while they are missing, fetches them (safe to call every frame). */
export function ensureGateArt(scene: Phaser.Scene): { gate: Picture; mat: Picture } | undefined {
  if (scene.textures.exists(GATE_KEY)) return { gate: [GATE_KEY, "__BASE"], mat: [MAT_KEY, "__BASE"] };
  if (askOnce(scene, GATE_KEY)) {
    loadImages(scene, [url("gate"), url("mat")], ([gate, mat]) => {
      if (scene.textures.exists(GATE_KEY)) return;
      scene.textures.addImage(MAT_KEY, mat)?.setFilter(LINEAR);
      scene.textures.addImage(GATE_KEY, gate)?.setFilter(LINEAR);
    });
  }
  return undefined;
}

/** Whether the course's pictures are in; if not, fetches them (safe to call every frame). */
export function ensureCourseArt(scene: Phaser.Scene): boolean {
  const { textures } = scene;
  if (textures.exists(GROUND_KEY)) return true;
  if (!askOnce(scene, COURSE_KEY)) return false;
  loadImages(scene, [url("course"), url("extras")], ([course, extras]) => {
    if (textures.exists(GROUND_KEY)) return;
    addSheet(scene, COURSE_KEY, course, atlas.sheets.course, NEAREST);
    addSheet(scene, EXTRAS_KEY, extras, atlas.sheets.extras, LINEAR);
    buildGround(scene, course);
  });
  return false;
}

function addSheet(scene: Phaser.Scene, key: string, image: HTMLImageElement, frames: Record<string, number[]>, filter: number) {
  const texture = scene.textures.addImage(key, image);
  if (!texture) return;
  for (const [name, [x, y, width, height]] of Object.entries(frames)) texture.add(name, 0, x, y, width, height);
  texture.setFilter(filter);
}

/**
 * Lays the ground tiles along CLIMB_LEVEL, so that what is seen is what people stand on and bump into. Everything is
 * one picture (its frames: one per solid), in art pixels: earth on one grid over the whole course, then grass on every
 * surface, a rough edge down to the neighbour's surface, and the neighbour's grass running a little into the cliff.
 */
function buildGround(scene: Phaser.Scene, course: HTMLImageElement) {
  const [tx, ty] = atlas.sheets.course.terrain;
  const TILE = 16;
  const GRASS = 8;
  const EDGE = 4;
  const INTO = 5;
  const solids = CLIMB_LEVEL.solids.map((s) => ({ x: s.x / COURSE_SCALE, y: s.y / COURSE_SCALE, width: s.width / COURSE_SCALE, height: s.height / COURSE_SCALE, ground: isGround(s) }));
  const grounds = solids.filter((s) => s.ground);
  const top = Math.min(...grounds.map((s) => s.y));
  const width = Math.max(...grounds.map((s) => s.x + s.width));
  const height = COURSE_BOTTOM / COURSE_SCALE - top;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const put = (sx: number, sy: number, w: number, h: number, x: number, y: number) => ctx.drawImage(course, tx + sx, ty + sy, w, h, x, y - top, w, h);

  for (const s of grounds) {
    const right = s.x + s.width;
    const bottom = s.y + s.height;
    const inside = (draw: () => void) => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(s.x, s.y - top, s.width, s.height);
      ctx.clip();
      draw();
      ctx.restore();
    };
    inside(() => {
      for (let y = Math.floor(s.y / TILE) * TILE; y < bottom; y += TILE) {
        for (let x = Math.floor(s.x / TILE) * TILE; x < right; x += TILE) put(TILE, TILE, TILE, TILE, x, y);
      }
      for (let x = s.x; x < right; x += TILE) put(TILE, 0, TILE, GRASS, x, s.y);
    });
    const edge = (neighbour: { y: number } | undefined, x: number, sx: number, grassX: number, grassSx: number) => {
      if (!neighbour || neighbour.y <= s.y) return;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, s.y - top, EDGE, neighbour.y - s.y);
      ctx.clip();
      ctx.clearRect(x, s.y - top, EDGE, neighbour.y - s.y);
      put(sx, 0, EDGE, TILE, x, s.y);
      for (let y = s.y + TILE; y < neighbour.y; y += TILE) put(sx, TILE, EDGE, TILE, x, y);
      ctx.restore();
      put(grassSx, 2 * TILE, INTO, GRASS, grassX, neighbour.y);
    };
    edge(grounds.find((o) => o.x + o.width === s.x), s.x, 0, s.x, 0);
    edge(grounds.find((o) => o.x === right), right - EDGE, 3 * TILE - EDGE, right - INTO, 3 * TILE - INTO);
  }

  const texture = scene.textures.addCanvas(GROUND_KEY, canvas);
  if (!texture) return;
  solids.forEach((s, i) => s.ground && texture.add(String(i), 0, s.x, s.y - top, s.width, s.height));
  texture.setFilter(NEAREST);
}
