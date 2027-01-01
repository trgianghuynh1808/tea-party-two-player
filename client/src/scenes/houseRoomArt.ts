// Floor and back wall of a house's room of any size, put together from parts of the 600 px wide pictures in
// assets/houses/ at their own size: nothing is stretched. Every part is an ordinary image, so what is off the screen
// is left out (cullOffscreen) and no texture is as large as the room.
import type Phaser from "phaser";
import { HOUSE_WALL_BOTTOM } from "@boba/shared";

/** Size of the pictures (world px). */
const PICTURE_WIDTH = 600;
/** Clean floor (no side wall, no rug) in the floor pictures. Every floor pattern repeats within 96 x 64 or 64 x 64 px. */
const TILE = { x: 96, y: 0, width: 384, height: 192 } as const;
/** The side wall with its shadow, on the left and right edges of the floor pictures. */
const SIDE_WIDTH = 16;
/** The rug in the floor pictures, and how far its bottom is from the bottom of the room. */
const RUG = { x: 240, y: 208, width: 120, height: 44, rise: 18 } as const;

/** A piece of a wall picture: its left edge and width. */
type Slice = [from: number, width: number];

/**
 * Walls with posts (wood, plaster): bays from post to post. The picture reads window, plain, window, post; the first
 * two repeat, the last one ends the wall, and plain wall fills what is left.
 */
function postSlices(width: number): Slice[] {
  const [pair, plainFrom, plainMax] = [394, 194, 200];
  const last = PICTURE_WIDTH - pair;
  const count = Math.max(0, Math.floor((width - last) / pair));
  const slices: Slice[] = Array.from({ length: count }, () => [0, pair]);
  const rest = width - last - count * pair;
  const fills = Math.ceil(rest / plainMax);
  for (let i = 0; i < fills; i++) {
    const from = Math.floor((rest * i) / fills);
    slices.push([plainFrom, Math.floor((rest * (i + 1)) / fills) - from]);
  }
  slices.push([pair, last]);
  return slices;
}

/** Walls with a running pattern (wallpaper, stone): it repeats every 32 px, the windows every 320 px. */
function patternSlices(width: number): Slice[] {
  const slices: Slice[] = Array.from({ length: Math.floor(width / 320) }, () => [0, 320]);
  const rest = width % 320;
  // The window ends at 174: a narrower rest is plain wall (from 192 on), so no window is cut.
  if (rest) slices.push([rest < 190 ? 192 : 0, rest]);
  return slices;
}

export interface RoomBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Image of a part of the texture `key`; the part becomes a frame of it once. */
function part(scene: Phaser.Scene, key: string, x: number, y: number, from: RoomBox): Phaser.GameObjects.Image {
  const name = `${from.x},${from.y},${from.width},${from.height}`;
  const texture = scene.textures.get(key);
  if (!texture.has(name)) texture.add(name, 0, from.x, from.y, from.width, from.height);
  return scene.add.image(x, y, key, name).setOrigin(0);
}

/** The floor below the back wall, with the side walls and the rug in front of the door. */
export function floorParts(scene: Phaser.Scene, key: string, room: RoomBox): Phaser.GameObjects.Image[] {
  const top = room.y + HOUSE_WALL_BOTTOM;
  const height = room.height - HOUSE_WALL_BOTTOM;
  const images: Phaser.GameObjects.Image[] = [];
  for (let y = 0; y < height; y += TILE.height) {
    const h = Math.min(TILE.height, height - y);
    for (let x = 0; x < room.width; x += TILE.width) {
      images.push(part(scene, key, room.x + x, top + y, { ...TILE, width: Math.min(TILE.width, room.width - x), height: h }));
    }
    // On top of the floor (same depth, added later).
    images.push(part(scene, key, room.x, top + y, { x: 0, y: 0, width: SIDE_WIDTH, height: h }));
    images.push(part(scene, key, room.x + room.width - SIDE_WIDTH, top + y, { x: PICTURE_WIDTH - SIDE_WIDTH, y: 0, width: SIDE_WIDTH, height: h }));
  }
  const { x, y, width, height: rugHeight, rise } = RUG;
  images.push(part(scene, key, room.x + (room.width - width) / 2, room.y + room.height - rise - rugHeight, { x, y, width, height: rugHeight }));
  return images;
}

/** The back wall. `posts`: the picture has posts between its bays (see postSlices). */
export function wallParts(scene: Phaser.Scene, key: string, room: RoomBox, posts: boolean): Phaser.GameObjects.Image[] {
  let at = room.x;
  return (posts ? postSlices(room.width) : patternSlices(room.width)).map(([from, width]) => {
    const image = part(scene, key, at, room.y, { x: from, y: 0, width, height: HOUSE_WALL_BOTTOM });
    at += width;
    return image;
  });
}
