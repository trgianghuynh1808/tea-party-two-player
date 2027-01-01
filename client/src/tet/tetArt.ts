import Phaser from "phaser";
import { loadImages } from "../noelExtras/lazyImages";
import atlas from "./atlas.json";
import { atlasUrl, artBox, type TetArt } from "./tetPictures";

export { atlasUrl, artBox, type TetArt };

/**
 * The event's pictures: one atlas (built by client/assets-src/tet/build_tet.py), fetched when the event is first on.
 * One texture for everything: each change of texture is one more draw call on phones.
 */
export const ATLAS_KEY = "tet-atlas";
export const ATLAS_SIZE = atlas.size as [number, number];

/** Fireworks: frames side by side, opening and going out. */
export const FIREWORKS = ["phao_do", "phao_vang", "phao_tia"] as const satisfies readonly TetArt[];
export const FIREWORK_PX = 96;
export const FIREWORK_FRAMES = 9;
export const FIREWORK_FPS = 11;
export const fireworkAnim = (art: string) => `tet-${art}`;

/** Falling blossoms: a big and a small one, each turned four ways. */
export const PETALS = ["hoa_roi_mai", "hoa_roi_dao"] as const satisfies readonly TetArt[];
export const PETAL_PX = 14;
export const PETAL_TURNS = 4;
export const frameOf = (art: string, frame: number) => `${art}/${frame}`;

const waiting = new WeakMap<Phaser.Scene, Set<() => void>>();

/** Runs `onReady` once the pictures are in: now, later, or never (no network). Returns what calls it off. */
export function loadTetArt(scene: Phaser.Scene, onReady: () => void): () => void {
  if (scene.textures.exists(ATLAS_KEY)) {
    onReady();
    return () => {};
  }
  let queue = waiting.get(scene);
  if (!queue) {
    const started = new Set<() => void>();
    waiting.set(scene, (queue = started));
    loadImages(scene, [atlasUrl()], ([img]) => {
      waiting.delete(scene);
      cut(scene, img);
      for (const ready of started) ready();
    });
  }
  queue.add(onReady);
  return () => void queue.delete(onReady);
}

function cut(scene: Phaser.Scene, img: HTMLImageElement) {
  if (scene.textures.exists(ATLAS_KEY)) return;
  const texture = scene.textures.addImage(ATLAS_KEY, img);
  if (!texture) return;
  texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
  for (const [art, [x, y, width, height]] of Object.entries(atlas.pictures)) texture.add(art, 0, x, y, width, height);
  const strip = (art: TetArt, size: number, count: number) => {
    const [x, y] = artBox(art);
    for (let i = 0; i < count; i++) texture.add(frameOf(art, i), 0, x + i * size, y, size, size);
  };
  for (const art of PETALS) strip(art, PETAL_PX, 2 * PETAL_TURNS);
  for (const art of FIREWORKS) {
    strip(art, FIREWORK_PX, FIREWORK_FRAMES);
    const frames = Array.from({ length: FIREWORK_FRAMES }, (_, i) => ({ key: ATLAS_KEY, frame: frameOf(art, i) }));
    if (!scene.anims.exists(fireworkAnim(art))) scene.anims.create({ key: fireworkAnim(art), frames, frameRate: FIREWORK_FPS, hideOnComplete: true });
  }
}
