// Pictures of the livestock farm: names, sizes, anchors and worker jobs on top of the generated table
// livestockFrames.ts (client/assets-src/livestock/build_livestock.py writes both the pictures and the table).
// Nothing here runs Phaser code at import time, so unit tests can read it. The atlases load on the first
// ensureLivestockArt call only, never in preload.
//
// Every frame has a pivot: the feet of an animal, the foot of a prop, the grip of a tool, the centre of an icon. Put a
// sprite at that point and set the frame; flipX mirrors around the pivot. Do not call setOrigin on these sprites.

import type Phaser from "phaser";
import { loadImages } from "../noelExtras/lazyImages";
import {
  ANIMAL_EXTRA_FRAMES,
  ANIMAL_FRAMES,
  ANIMAL_POSES,
  ANIMAL_SPOTS,
  LIVESTOCK_SHEETS,
  PROP_FRAMES,
  WORKER_JOBS,
  WORK_SPOTS,
} from "./livestockFrames";

export { LIVESTOCK_LAYOUT, LIVESTOCK_SHEETS, WORKER_CARRY, WORKER_HANDS, WORK_SPOTS } from "./livestockFrames";

/** Kinds in the pictures: hen, duck, cow, sheep, goat, pig. */
export type ArtKind = "ga" | "vit" | "bo" | "cuu" | "de" | "heo";
/** Ages in the pictures: baby, teen, adult, old. */
export type ArtAge = "non" | "choai" | "lon" | "gia";
export const ART_KIND = { chicken: "ga", duck: "vit", cow: "bo", sheep: "cuu", goat: "de", pig: "heo" } as const satisfies Record<string, ArtKind>;
export const ART_AGE = { baby: "non", teen: "choai", adult: "lon", old: "gia" } as const satisfies Record<string, ArtAge>;

/** One picture set, e.g. "bo_lon_full". */
export type AnimalSet = keyof typeof ANIMAL_FRAMES;
export type AnimalPose =
  | "side0" | "side1" | "side3" | "front0" | "front1" | "front3" | "back0" | "back1" | "back3"
  | "blink" | "front_blink" | "eat0" | "eat1" | "sleep0" | "sleep1"
  | "swim0" | "swim1" | "nest" | "nest0";
export type PropFrame = keyof typeof PROP_FRAMES;
export type WorkerJob = keyof typeof WORKER_JOBS;

export interface ArtRect {
  /** Place in the atlas. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Top-left corner relative to the anchor. */
  left: number;
  top: number;
}

/** Animals and props share one texture: phones draw one batch per texture, and the two are drawn by turns. */
export const LIVESTOCK_ART_KEY = "livestock-art";
export const LIVESTOCK_BACKGROUND_KEY = "livestock-background";

/** Side views face right; mirror them to walk left. swim and nest exist for some sets only (hasPose). */
export const ANIMAL_ANIMS = {
  walkSide: { poses: ["side0", "side1", "side0", "side3"], fps: 7 },
  walkDown: { poses: ["front0", "front1", "front0", "front3"], fps: 7 },
  walkUp: { poses: ["back0", "back1", "back0", "back3"], fps: 7 },
  stand: { poses: ["side0", "blink"], fps: 0 },
  standFront: { poses: ["front0", "front_blink"], fps: 0 },
  eat: { poses: ["eat0", "eat1"], fps: 3 },
  sleep: { poses: ["sleep0", "sleep1"], fps: 1 },
  swim: { poses: ["swim0", "swim1"], fps: 2 },
} as const satisfies Record<string, { poses: readonly AnimalPose[]; fps: number }>;

/** Pig weights (kg) from which the picture changes: thin below, middle up to and including `fat`, fat above. */
export const PIG_WEIGHT_LOOK = { middle: 80, fat: 110 };

export interface AnimalLook {
  /** Cow and goat with milk: big udder. */
  milk?: boolean;
  /** Sheep without wool. */
  shorn?: boolean;
  /** Pig's weight in kg. */
  weight?: number;
}

/** The picture set for an animal. Young animals have one look only. */
export function animalSet(kind: ArtKind, age: ArtAge, look: AnimalLook = {}): AnimalSet {
  let state = "";
  if (age === "lon" || age === "gia") {
    if ((kind === "bo" || kind === "de") && look.milk) state = "_full";
    if (kind === "cuu" && look.shorn) state = "_shorn";
    if (kind === "heo" && look.weight !== undefined) {
      state = look.weight < PIG_WEIGHT_LOOK.middle ? "_w1" : look.weight > PIG_WEIGHT_LOOK.fat ? "_w3" : "";
    }
  }
  return `${kind}_${age}${state}` as AnimalSet;
}

const toRect = ([x, y, w, h, left, top]: readonly number[]): ArtRect => ({ x, y, w, h, left, top });
const extras = ANIMAL_EXTRA_FRAMES as Partial<Record<AnimalSet, Partial<Record<AnimalPose, number[]>>>>;

/** Poses a picture set has. */
export const posesOf = (set: AnimalSet): AnimalPose[] => [...(ANIMAL_POSES as AnimalPose[]), ...(Object.keys(extras[set] ?? {}) as AnimalPose[])];
export const hasPose = (set: AnimalSet, pose: AnimalPose): boolean => ANIMAL_POSES.includes(pose) || !!extras[set]?.[pose];

export function animalRect(set: AnimalSet, pose: AnimalPose): ArtRect {
  const i = ANIMAL_POSES.indexOf(pose);
  const extra = i < 0 ? extras[set]?.[pose] : undefined;
  if (i < 0 && !extra) throw new Error(`no picture ${set}/${pose}`);
  return toRect(extra ?? ANIMAL_FRAMES[set].slice(i * 6, i * 6 + 6));
}

export const propRect = (name: PropFrame): ArtRect => toRect(PROP_FRAMES[name]);

/** Frame name of an animal; a prop's is its own name. */
export const animalFrame = (set: AnimalSet, pose: AnimalPose): string => `${set}/${pose}`;

/**
 * Points of a picture set relative to the feet (facing right): where the "zz" prop goes while asleep, the end of the
 * lead rope at the neck, and the standing height. When mirrored, use -neck.x and `-zz.x - 16`; never mirror the zz
 * frame itself, a flipped z reads wrong.
 */
export function animalSpots(set: AnimalSet): { zz: { x: number; y: number }; neck: { x: number; y: number }; tall: number } {
  const [zx, zy, nx, ny, tall] = ANIMAL_SPOTS[set];
  return { zz: { x: zx, y: zy }, neck: { x: nx, y: ny }, tall };
}

export interface ArtLayer {
  frame: PropFrame;
  x: number;
  y: number;
  flip: boolean;
}

export interface JobFrame {
  /** Fashion pose and whether it is mirrored to face right (the sheets face left). */
  pose: string;
  right: boolean;
  /** Worker's feet and hand, relative to the foot of the target. */
  x: number;
  y: number;
  hand: { x: number; y: number } | null;
  /** Drawn before / after the worker. The target itself is always drawn before both. */
  back: ArtLayer[];
  front: ArtLayer[];
  /** What the animal does meanwhile: a pose, or "shorn" (standing, wool gone). */
  animal?: AnimalPose | "shorn";
}

interface RawJobFrame {
  pose: string;
  right: boolean;
  x: number;
  y: number;
  hand: number[] | null;
  back: (string | number)[][];
  front: (string | number)[][];
  animal?: string;
}

/** One frame of a worker's job on an animal kind (its crop, sack or eggs are picked by it). */
export function jobFrame(job: WorkerJob, frame: number, kind: ArtKind): JobFrame {
  const frames = WORKER_JOBS[job].frames as RawJobFrame[];
  const raw = frames[frame % frames.length];
  const layer = ([name, x, y, flip]: (string | number)[]): ArtLayer => ({
    frame: String(name).replace("*", kind) as PropFrame,
    x: Number(x),
    y: Number(y),
    flip: flip === 1,
  });
  return {
    pose: raw.pose,
    right: raw.right,
    x: raw.x,
    y: raw.y,
    hand: raw.hand && { x: raw.hand[0], y: raw.hand[1] },
    back: raw.back.map(layer),
    front: raw.front.map(layer),
    animal: raw.animal as JobFrame["animal"],
  };
}

/** The mill's pictures in drawing order, relative to its foot. `phase` 0..3 while it runs, null at rest. */
export function millLayers(kind: ArtKind | null, phase: number | null): ArtLayer[] {
  const at = (frame: string, x = 0, y = 0): ArtLayer => ({ frame: frame as PropFrame, x, y, flip: false });
  const { window, sack } = WORK_SPOTS.mill;
  const shake = (phase ?? 0) % 2;
  const out = [at(phase === null ? "mill_rest" : `mill_run${phase % 4}`)];
  if (kind && phase !== null) out.push(at(`heap_${kind}${shake}`, 0, shake), at(`crop_${kind}`, window[0], window[1] + shake));
  if (kind) out.push(at(`sack_${kind}_open`, sack[0], sack[1]));
  if (kind && phase !== null) out.push(at(`crumbs${phase % 4}`));
  return out;
}

function addFrame(texture: Phaser.Textures.Texture, name: string, { x, y, w, h, left, top }: ArtRect): void {
  const frame = texture.add(name, 0, x, y, w, h);
  if (!frame) return;
  frame.customPivot = true;
  frame.pivotX = -left / w;
  frame.pivotY = -top / h;
}

const asked = new WeakSet<Phaser.Scene>();

/** Whether the pictures are in; if not, fetch them (safe to call every frame: they are asked for once). */
export function ensureLivestockArt(scene: Phaser.Scene): boolean {
  const { textures } = scene;
  if (textures.exists(LIVESTOCK_BACKGROUND_KEY)) return true;
  if (asked.has(scene)) return false;
  asked.add(scene);
  const { animals, props, background } = LIVESTOCK_SHEETS;
  const urls = [animals, props, background].map(({ file }) => `${import.meta.env.BASE_URL}${file}`);
  loadImages(scene, urls, ([animalsImage, propsImage, backgroundImage]) => {
    if (textures.exists(LIVESTOCK_BACKGROUND_KEY)) return;
    const NEAREST = 1; // Phaser.Textures.FilterMode.NEAREST
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(animals.width, props.width);
    canvas.height = animals.height + props.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(animalsImage, 0, 0);
    ctx.drawImage(propsImage, 0, animals.height);
    const art = textures.create(LIVESTOCK_ART_KEY, canvas as unknown as HTMLImageElement, canvas.width, canvas.height);
    if (!art) return;
    art.add("__BASE", 0, 0, 0, canvas.width, canvas.height);
    for (const set of Object.keys(ANIMAL_FRAMES) as AnimalSet[]) {
      for (const pose of posesOf(set)) addFrame(art, animalFrame(set, pose), animalRect(set, pose));
    }
    for (const name of Object.keys(PROP_FRAMES) as PropFrame[]) {
      const rect = propRect(name);
      addFrame(art, name, { ...rect, y: rect.y + animals.height });
    }
    art.setFilter(NEAREST);
    textures.addImage(LIVESTOCK_BACKGROUND_KEY, backgroundImage)?.setFilter(NEAREST);
  });
  return false;
}
