import type Phaser from "phaser";
import { loadImages } from "../noelExtras/lazyImages";
import atlas from "./sceneAtlas.json";

/**
 * The look of the tea shop, the restaurant and the street: rooms, buildings, ground, stations, dishes and small marks.
 * Everything is in three pictures (client/public/assets/scene/, drawn and packed by
 * client/assets-src/shop-art/build_shop_art.py), so the camera rarely changes texture.
 */
type Sheet = keyof typeof atlas.sheets;
type Rect = [x: number, y: number, width: number, height: number];
/** "items" pictures are shown at any size; the others at one art pixel per world pixel. */
const SMOOTH: Sheet = "items";

const sheets = Object.entries(atlas.sheets) as [Sheet, Record<string, number[]>][];
const sheetKey = (sheet: Sheet) => `scene-${sheet}`;
const sheetUrl = (sheet: Sheet) => `assets/scene/${sheet}.png?v=${atlas.version}`;

/** Where each picture is, by name. */
const PICTURES = new Map<string, { sheet: Sheet; rect: Rect }>();
for (const [sheet, pictures] of sheets) for (const [name, rect] of Object.entries(pictures)) PICTURES.set(name, { sheet, rect: rect as Rect });

export const isSceneArt = (name: string): boolean => PICTURES.has(name);

/** Load the pictures (call from the scene's preload). */
export function preloadSceneArt(scene: Phaser.Scene) {
  for (const [sheet] of sheets) scene.load.image(sheetKey(sheet), sheetUrl(sheet));
}

/** What to do once a sheet that failed to load has arrived after all. */
const waiting = new WeakMap<Phaser.Scene, Map<Sheet, Set<() => void>>>();

/** Cut the loaded sheets into their pictures (call first in the scene's create); fetches again what failed to load. */
export function cutSceneArt(scene: Phaser.Scene) {
  const waits = new Map<Sheet, Set<() => void>>();
  waiting.set(scene, waits);
  for (const [sheet, pictures] of sheets) {
    if (scene.textures.exists(sheetKey(sheet))) {
      cut(scene, sheet, pictures);
      continue;
    }
    const callbacks = new Set<() => void>();
    waits.set(sheet, callbacks);
    loadImages(scene, [`${import.meta.env.BASE_URL}${sheetUrl(sheet)}`], ([image]) => {
      if (!scene.textures.exists(sheetKey(sheet))) scene.textures.addImage(sheetKey(sheet), image);
      cut(scene, sheet, pictures);
      waits.delete(sheet);
      for (const done of callbacks) done();
    });
  }
}

function cut(scene: Phaser.Scene, sheet: Sheet, pictures: Record<string, number[]>) {
  const texture = scene.textures.get(sheetKey(sheet));
  texture.setFilter(sheet === SMOOTH ? 0 /* linear */ : 1 /* nearest */);
  for (const [name, [x, y, width, height]] of Object.entries(pictures)) texture.add(name, 0, x, y, width, height);
}

/** Texture and frame of a picture, or undefined while its sheet is missing (then `onReady` runs when it arrives). */
export function sceneArt(scene: Phaser.Scene, name: string, onReady?: () => void): [key: string, frame: string] | undefined {
  const { sheet } = PICTURES.get(name)!;
  if (scene.textures.exists(sheetKey(sheet))) return [sheetKey(sheet), name];
  if (onReady) waiting.get(scene)?.get(sheet)?.add(onReady);
  return undefined;
}

/**
 * Add a picture at its own size. While its sheet is missing it is a plain box of that size in `color`: a counter or
 * a house blocks the way, so it must never be invisible. `crop` shows only that part of the picture (or of the box).
 */
export function addSceneArt(scene: Phaser.Scene, x: number, y: number, name: string, color: number, crop?: Rect): Phaser.GameObjects.Image {
  const [, , width, height] = PICTURES.get(name)!.rect;
  const image = scene.add.image(x, y, "__WHITE").setDisplaySize(width, height).setTint(color);
  // Phaser counts a crop in the pixels of the texture being shown: measure it again for each.
  const applyCrop = () => {
    if (!crop) return;
    const [kx, ky] = [image.frame.realWidth / width, image.frame.realHeight / height];
    image.setCrop(crop[0] * kx, crop[1] * ky, crop[2] * kx, crop[3] * ky);
  };
  applyCrop();
  const show = () => {
    const art = sceneArt(scene, name, show);
    if (!art || !image.scene) return;
    const { displayWidth, displayHeight } = image;
    image.setTexture(...art).clearTint().setDisplaySize(displayWidth, displayHeight);
    applyCrop();
  };
  show();
  return image;
}
