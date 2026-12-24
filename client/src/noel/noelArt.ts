import Phaser from "phaser";
import { CHARACTERS, CHEF_CHARACTER, STAFF_CHARACTER, type Area } from "@boba/shared";
import atlas from "./atlas.json";

/**
 * The event's pictures (client/public/assets/noel, built by client/assets-src/noel/build_noel.py, positions and frames
 * in its MANIFEST.md). Nothing here is fetched before the event is on, and never through the scene's own loader.
 */
const DIR = "assets/noel";
const RETRY_MS = [4_000, 15_000, 60_000];

/** Nearly everything is in one texture: each change of texture is one more draw call on phones. */
const ATLAS = "atlas";
/** Pictures with frames, side by side: size of one frame and frames per second when they play by themselves. */
const SHEETS: Record<string, { width: number; height: number; fps?: number }> = {
  tree: { width: 96, height: 120, fps: 4 },
  lights: { width: 72, height: 32, fps: 3 },
  garland: { width: 72, height: 36, fps: 3 },
  gifts: { width: 40, height: 40 },
  hat: { width: 40, height: 32 },
};
const FARM_IMAGES = [
  "background",
  "worker-house",
  "bird-nest",
  "land-owned-0",
  "land-owned-1",
  "land-owned-2",
  "land-owned-3",
  "land-wild-0",
  "land-wild-1",
] as const;
/** Characters with a hat sheet of their own (same frame grid as their walk sheet); the others wear the plain "hat". */
const HAT_IDS = new Set(["maid", "young_master", "schoolgirl", "schoolboy", "pink_girl", "staff", "chef"]);
const HAT_CHARACTERS = [...CHARACTERS, STAFF_CHARACTER, CHEF_CHARACTER].filter((c) => HAT_IDS.has(c.id));

const noelKey = (name: string) => `noel-${name}`;
const farmName = (art: string) => `farm/${art}`;
const hatName = (characterId: string) => `hats/${characterId}`;
export const ATLAS_KEY = noelKey(ATLAS);
/** Animation of a picture with frames that play by themselves. */
export const animKey = (art: string) => noelKey(art);

/** A picture's texture and frame: a piece of the atlas, or the whole of a picture with a file of its own. */
export function artFrame(art: string, frame = 0): [key: string, frame?: string] {
  if (!(art in atlas.pictures)) return [noelKey(art)];
  return [ATLAS_KEY, art in SHEETS ? `${art}/${frame}` : art];
}
export const hasArt = (scene: Phaser.Scene, art: string): boolean => scene.textures.exists(artFrame(art)[0]);

/** Pictures with a file of their own, only fetched for the area that shows them (the garden's fill the screen). */
const AREA_FILES: Partial<Record<Area, string[]>> = {
  pond: ["pond-snow"],
  farm: FARM_IMAGES.map(farmName),
  livestock: [farmName("worker-house")],
};

/** Fetch what an area still needs (see `load`). */
export const loadAreaArt = (scene: Phaser.Scene, area: Area, onReady: () => void) =>
  load(scene, [ATLAS, ...(AREA_FILES[area] ?? [])], onReady);

/** The hat sheet drawn for this character, if there is one: fetched when somebody first wears it. */
export const ownHatKey = (characterId: string) => (HAT_IDS.has(characterId) ? noelKey(hatName(characterId)) : undefined);
export const loadHat = (scene: Phaser.Scene, characterId: string, onReady: () => void) => load(scene, [hatName(characterId)], onReady);

/**
 * Fetch what is missing. `onReady` runs once everything is in, or has failed for now (it is tried again later, and
 * `onReady` runs again). Returns what stops it: nothing is called or tried again after that.
 */
function load(scene: Phaser.Scene, names: string[], onReady: () => void): () => void {
  const { textures } = scene;
  let stopped = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const fetchMissing = (attempt: number) => {
    const missing = names.filter((name) => !textures.exists(noelKey(name)));
    let left = missing.length;
    let failed = false;
    const settle = () => {
      if (left > 0 || stopped || !scene.sys?.isActive()) return;
      onReady();
      if (failed && attempt < RETRY_MS.length) retry = setTimeout(() => scene.sys?.isActive() && fetchMissing(attempt + 1), RETRY_MS[attempt]);
    };
    if (left === 0) return settle();
    for (const name of missing) {
      const img = new Image();
      img.onload = () => {
        left--;
        // Kept even when nobody waits for it any more; not when the game is gone.
        if (scene.sys?.isActive() && !textures.exists(noelKey(name))) addTexture(scene, name, img);
        settle();
      };
      img.onerror = () => {
        left--;
        failed = true;
        settle();
      };
      img.src = `${import.meta.env.BASE_URL}${DIR}/${name}.png${name === ATLAS ? `?v=${atlas.version}` : ""}`;
    }
  };
  fetchMissing(0);
  return () => {
    stopped = true;
    clearTimeout(retry);
  };
}

function addTexture(scene: Phaser.Scene, name: string, img: HTMLImageElement) {
  const wearer = HAT_CHARACTERS.find((c) => hatName(c.id) === name);
  const texture = wearer
    ? scene.textures.addSpriteSheet(noelKey(name), img, { frameWidth: wearer.frameWidth, frameHeight: wearer.frameHeight })
    : scene.textures.addImage(noelKey(name), img);
  texture?.setFilter(Phaser.Textures.FilterMode.NEAREST);
  if (texture && name === ATLAS) cutAtlas(scene, texture);
}

function cutAtlas(scene: Phaser.Scene, texture: Phaser.Textures.Texture) {
  for (const [art, [x, y, width, height]] of Object.entries(atlas.pictures)) {
    const sheet = SHEETS[art];
    if (!sheet) {
      texture.add(art, 0, x, y, width, height);
      continue;
    }
    const frames: Phaser.Types.Animations.AnimationFrame[] = [];
    for (let i = 0; i * sheet.width < width; i++) {
      const [key, frame] = artFrame(art, i);
      texture.add(frame!, 0, x + i * sheet.width, y, sheet.width, sheet.height);
      frames.push({ key, frame });
    }
    if (sheet.fps) scene.anims.create({ key: animKey(art), frames, frameRate: sheet.fps, repeat: -1 });
  }
}

/** The snowy version of a garden picture. */
export const farmSnowKey = (art: string) => noelKey(farmName(art));
