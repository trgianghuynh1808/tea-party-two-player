import Phaser from "phaser";
import { loadImages } from "../noelExtras/lazyImages";

/** Walls and doors inside the houses, packed by client/assets-src/tools/build_house_walls.py (layout and 1 px rims as there). */
export const HOUSE_WALL_SHEET = "assets/houses/partitions.png";
export const HOUSE_WALL_SHEET_SIZE = { width: 544, height: 462 };
const TEXTURE = "house-partitions";
const LOOKS = ["house_wall_cream", "house_wall_wood", "house_wall_blue"];

const HEIGHT = 64;
/** Rows above a low wall that are empty in every picture of a wall running across. */
const ABOVE = 16;
/**
 * Stubs (stubFrame): rows of a wall running down, and the row of the cell's picture they go to. They fill what is behind
 * (4..16) or in front of (24..36) the top of a wall running across, and 2 rows of the next cell, or a seam shows.
 */
const BEHIND = { from: 4, to: 2, rows: 14 };
const BEFORE = { from: 22, to: 24, rows: 14 };
const WALL_WIDTH = 32;
const DOOR_WIDTH = 48;
/** 32 px of the picture = one 40 px cell. */
export const HOUSE_WALL_SCALE = 1.25;
/** World px from the bottom of a cell up to the bottom of its stubs (stubFrame). */
export const STUB_RISE = { behind: (HEIGHT - BEHIND.to - BEHIND.rows) * HOUSE_WALL_SCALE, before: (HEIGHT - BEFORE.to - BEFORE.rows) * HOUSE_WALL_SCALE };

/** `doors`: 1 = a door right beside it on the left, 2 = on the right (its panels end at the post there). */
export const wallFrame = (kind: string, mask: number, doors = 0) => `${kind}-${mask}${doors ? `-post${doors}` : ""}`;
/** The short piece that takes a wall from the next cell above (`behind`) or below up to one of another look running across. */
export const stubFrame = (kind: string, behind: boolean) => `${kind}-${behind ? "behind" : "before"}`;
/** `look` = the wall kind the door goes with (houseDoorLook). */
export const doorFrame = (look: string, open: boolean) => `${look}-door-${open ? "open" : "closed"}`;

const wallBox = (row: number, mask: number) => ({ x: mask * (WALL_WIDTH + 2) + 1, y: row * (HEIGHT + 2) + 1, width: WALL_WIDTH, height: HEIGHT });
const doorBox = (row: number, open: boolean) => ({ x: (row * 2 + Number(open)) * (DOOR_WIDTH + 2) + 1, y: 3 * (HEIGHT + 2) + 1, width: DOOR_WIDTH, height: HEIGHT });

/** The piece of the sheet the panel shows for a catalog kind: a straight wall, or the wooden door. */
export function wallThumbBox(kind: string) {
  const box = LOOKS.includes(kind) ? wallBox(LOOKS.indexOf(kind), 10) : doorBox(1, false);
  const above = ABOVE - 2; // the posts of a door stand out a little
  return { ...box, y: box.y + above, height: 54 - above };
}

/** The piece of the sheet of a wall, or of a closed door in a wall of this look (`mask` undefined). */
export const wallPieceBox = (look: string, mask?: number) => (mask === undefined ? doorBox(LOOKS.indexOf(look), false) : wallBox(LOOKS.indexOf(look), mask));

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
        for (let mask = 0; mask < 16; mask++) {
          add(wallFrame(kind, mask), wallBox(row, mask));
          // Only the cream front has panels.
          for (const doors of [1, 2, 3]) add(wallFrame(kind, mask, doors), wallBox(row === 0 ? 3 + doors : row, mask));
        }
        const down = wallBox(row, 5);
        for (const behind of [true, false]) {
          const { from, rows } = behind ? BEHIND : BEFORE;
          add(stubFrame(kind, behind), { ...down, y: down.y + from, height: rows });
        }
        for (const open of [false, true]) add(doorFrame(kind, open), doorBox(row, open));
      });
    }
    const ready = waiting.get(scene) ?? [];
    waiting.delete(scene);
    for (const run of ready) run();
  });
  return undefined;
}
