import Phaser from "phaser";
import { loadImages } from "../noelExtras/lazyImages";

/** Walls and doors inside the houses, packed by client/assets-src/tools/build_house_walls.py (layout and 1 px rims as there). */
export const HOUSE_WALL_SHEET = "assets/houses/partitions.png";
export const HOUSE_WALL_SHEET_SIZE = { width: 544, height: 264 };
const TEXTURE = "house-partitions";
const LOOKS = ["house_wall_cream", "house_wall_wood", "house_wall_blue"];

const HEIGHT = 64;
const WALL_WIDTH = 32;
const DOOR_WIDTH = 48;
/** 32 px of the picture = one 40 px cell. */
export const HOUSE_WALL_SCALE = 1.25;

export const wallFrame = (kind: string, mask: number) => `${kind}-${mask}`;
/** `look` = the wall kind the door goes with (houseDoorLook). */
export const doorFrame = (look: string, open: boolean) => `${look}-door-${open ? "open" : "closed"}`;

const wallBox = (row: number, mask: number) => ({ x: mask * (WALL_WIDTH + 2) + 1, y: row * (HEIGHT + 2) + 1, width: WALL_WIDTH, height: HEIGHT });
const doorBox = (row: number, open: boolean) => ({ x: (row * 2 + Number(open)) * (DOOR_WIDTH + 2) + 1, y: 3 * (HEIGHT + 2) + 1, width: DOOR_WIDTH, height: HEIGHT });

/** The piece of the sheet the panel shows for a catalog kind: a straight wall, or the wooden door. */
export const wallThumbBox = (kind: string) => (LOOKS.includes(kind) ? wallBox(LOOKS.indexOf(kind), 10) : doorBox(1, false));

const waiting = new WeakMap<Phaser.Scene, (() => void)[]>();

/** Texture key of the sheet, or undefined while it loads (then `onReady` runs once it is there). */
export function ensureHouseWallArt(scene: Phaser.Scene, onReady: () => void): string | undefined {
  if (scene.textures.exists(TEXTURE)) return TEXTURE;
  const queue = waiting.get(scene);
  if (queue) {
    queue.push(onReady);
    return undefined;
  }
  waiting.set(scene, [onReady]);
  loadImages(scene, [`${import.meta.env.BASE_URL}${HOUSE_WALL_SHEET}`], ([image]) => {
    const texture = scene.textures.exists(TEXTURE) ? null : scene.textures.addImage(TEXTURE, image);
    if (texture) {
      texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
      const add = (name: string, { x, y, width, height }: ReturnType<typeof wallBox>) => texture.add(name, 0, x, y, width, height);
      LOOKS.forEach((kind, row) => {
        for (let mask = 0; mask < 16; mask++) add(wallFrame(kind, mask), wallBox(row, mask));
        for (const open of [false, true]) add(doorFrame(kind, open), doorBox(row, open));
      });
    }
    const ready = waiting.get(scene) ?? [];
    waiting.delete(scene);
    for (const run of ready) run();
  });
  return undefined;
}
