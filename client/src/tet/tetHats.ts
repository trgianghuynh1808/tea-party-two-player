import type Phaser from "phaser";
import { removeNoelHats, updateNoelHats, type HatArt } from "../noel/noelHats";
import { loadImages } from "../noelExtras/lazyImages";

/**
 * Garden workers (who wear a Santa hat at Noel) wear a conical leaf hat at Tet: the wardrobe's own "non_la", cut out of
 * its sheet. Customers and staff drawn from a Look wear the wardrobe's hats instead (fashion/npcLooks.ts).
 */
const KEY = "tet-non-la";
const SHEET = "assets/fashion/items/non_la-f.png";
/** The cone in that sheet (x, y, width, height), the same from every side (non_la-f.json, walk_down). */
const CONE = [116, 47, 46, 28] as const;

const NON_LA: HatArt = {
  ready: (scene) => scene.textures.exists(KEY),
  frame: () => [KEY, "cone"],
  overhang: 1.3,
  brimPx: 46,
  drop: 0.42,
  originY: 0.86,
};

const asked = new WeakSet<Phaser.Scene>();

/** Called every frame while the decorations are up; fetches the picture the first time. */
export function updateTetHats(scene: Phaser.Scene): void {
  if (!scene.textures.exists(KEY)) {
    if (asked.has(scene)) return;
    asked.add(scene);
    loadImages(scene, [`${import.meta.env.BASE_URL}${SHEET}`], ([image]) => {
      if (scene.textures.exists(KEY)) return;
      scene.textures.addImage(KEY, image)?.add("cone", 0, ...CONE);
    });
    return;
  }
  updateNoelHats(scene, NON_LA);
}

export const removeTetHats = removeNoelHats;
