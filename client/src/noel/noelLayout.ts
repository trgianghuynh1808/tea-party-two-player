import {
  FARM,
  FARM_GATE,
  LIVESTOCK,
  OUTDOOR,
  POND,
  POND_BUILDING,
  RESTAURANT,
  RESTAURANT_BUILDING,
  SHOP_BUILDING,
  type Area,
} from "@boba/shared";

/** Something flat with its top-left corner at x, y: snow on the ground and roofs. */
export interface FlatPiece {
  art: string;
  x: number;
  y: number;
  depth: number;
  /** Repeat the picture over this box. */
  tile?: { width: number; height: number };
  alpha?: number;
  flip?: boolean;
}

/** Something standing on the ground (x, y = middle of its foot), sorted with the people around it. */
export interface StandingPiece {
  art: string;
  x: number;
  y: number;
  scale?: number;
  frame?: number;
  flip?: boolean;
}

/** Something hung up: `x` = middle, `y` = top. */
export interface HungPiece {
  art: string;
  x: number;
  y: number;
  depth: number;
}

/** A string of lights or fir garland, `count` pieces of STRING_PIECE px side by side. */
export interface StringPiece {
  art: "lights" | "garland";
  x: number;
  y: number;
  count: number;
  depth: number;
}

export interface NoelLayout {
  flat: FlatPiece[];
  standing: StandingPiece[];
  hung: HungPiece[];
  strings: StringPiece[];
}

export const STRING_PIECE = 72;

const GRASS_SNOW_DEPTH = -999;
/** Over the paving YardView draws (-910), under the doormats, signposts and hints (-899 and up). */
const PAVING_SNOW_DEPTH = -905;
/** On the back wall, under everything players hang on it (DecorController draws wall art at -800). */
const WALL_DEPTH = -895;
/** On the garden's ground, under its house and everything built there. */
const FARM_GROUND_DEPTH = -905;
const POND_SNOW_DEPTH = -995;
/** Over a building's front, under the lettering of its sign (bottom + 1). */
const onFront = (building: { bottom: number }) => building.bottom + 0.5;

/**
 * Where everything stands. Only looks: outdoors on the lots and the street, where nobody can build; indoors and in
 * the garden each standing piece makes way as soon as something is placed over it (see NoelView).
 */
export const NOEL_LAYOUT: Record<Area, NoelLayout> = {
  yard: {
    flat: [
      { art: "yard-snow", x: OUTDOOR.x, y: OUTDOOR.y, depth: GRASS_SNOW_DEPTH, tile: OUTDOOR },
      // A dusting on the paved places and the veg bed: the path, the shop's lot, the restaurant's square.
      { art: "yard-snow", x: -320, y: 1350, depth: PAVING_SNOW_DEPTH, tile: { width: 320, height: 56 }, alpha: 0.45 },
      { art: "yard-snow", x: 0, y: 1290, depth: PAVING_SNOW_DEPTH, tile: { width: 520, height: 152 }, alpha: 0.45 },
      { art: "yard-snow", x: -920, y: 1310, depth: PAVING_SNOW_DEPTH, tile: { width: 600, height: 152 }, alpha: 0.4 },
      { art: "yard-snow", x: -272, y: 1416, depth: onFront(FARM_GATE), tile: { width: 204, height: 28 }, alpha: 0.55 },
      { art: "street-ice", x: -1656, y: 1364, depth: onFront(POND_BUILDING) },
      { art: "roof-shop", x: 20, y: 1028, depth: onFront(SHOP_BUILDING) },
      { art: "roof-restaurant", x: -922, y: 1028, depth: onFront(RESTAURANT_BUILDING) },
      { art: "roof-pond", x: -1746, y: 1038, depth: onFront(POND_BUILDING) },
      { art: "roof-farm", x: -294, y: 1038, depth: onFront(FARM_GATE) },
    ],
    standing: [
      // The tea shop's front yard.
      { art: "tree", x: 424, y: 1428, scale: 2 },
      { art: "gift-pile", x: 356, y: 1434 },
      { art: "snowman", x: 70, y: 1436 },
      // The restaurant's square.
      { art: "tree", x: -856, y: 1346 },
      { art: "tree", x: -384, y: 1346 },
      { art: "snowman", x: -478, y: 1452 },
      { art: "gift-pile", x: -394, y: 1452 },
      { art: "candy-cane", x: -704, y: 1330 },
      { art: "candy-cane", x: -536, y: 1330, flip: true },
      // The livestock farm's gate: beside its hint and above the signposts, which are wider on phones.
      { art: "pine-snow", x: -1220, y: 1330 },
      { art: "candy-cane", x: -1200, y: 1404 },
      { art: "candy-cane", x: -940, y: 1404, flip: true },
      // The pond's gate.
      { art: "pine-snow", x: -1806, y: 1330 },
      { art: "candy-cane", x: -1664, y: 1326 },
      { art: "candy-cane", x: -1336, y: 1326, flip: true },
      { art: "snowman", x: -1290, y: 1450 },
      { art: "pine-snow", x: -1850, y: 1372 },
    ],
    hung: [
      { art: "wreath", x: 124, y: 1146, depth: onFront(SHOP_BUILDING) },
      { art: "wreath", x: 356, y: 1146, depth: onFront(SHOP_BUILDING) },
      { art: "wreath", x: -776, y: 1190, depth: onFront(RESTAURANT_BUILDING) },
      { art: "wreath", x: -464, y: 1190, depth: onFront(RESTAURANT_BUILDING) },
    ],
    strings: [
      { art: "lights", x: 24, y: 1124, count: 6, depth: onFront(SHOP_BUILDING) },
      { art: "lights", x: -908, y: 1130, count: 8, depth: onFront(RESTAURANT_BUILDING) },
      // Hung under the gates' signs, clear of the lettering.
      { art: "lights", x: -1644, y: POND_BUILDING.top + 74, count: 4, depth: onFront(POND_BUILDING) },
      { art: "lights", x: -242, y: FARM_GATE.top + 72, count: 2, depth: onFront(FARM_GATE) },
    ],
  },
  farm: {
    flat: [],
    standing: [
      { art: "snowman", x: FARM.x + 866, y: 300 },
      { art: "tree", x: FARM.x + 866, y: 474 },
      { art: "gift-pile", x: FARM.x + 866, y: 502 },
    ],
    hung: [],
    strings: [{ art: "lights", x: FARM.x + 156, y: 6, count: 9, depth: FARM_GROUND_DEPTH }],
  },
  pond: {
    flat: [
      { art: "pond-snow", x: POND.x, y: POND.y, depth: POND_SNOW_DEPTH },
      // The banks below it, the right one mirrored.
      { art: "pond-bank", x: POND.x, y: 176, depth: POND_SNOW_DEPTH + 1 },
      { art: "pond-bank", x: POND.x + 940, y: 176, depth: POND_SNOW_DEPTH + 1, flip: true },
    ],
    // On the two ends of the dock: clear of the exit, the casting hint in the middle and the HUD's corners (on a
    // phone the profile card reaches down to y 70 over x 170..330, so only short things stand there).
    standing: [
      { art: "gifts", x: POND.x + 218, y: 144, frame: 1 },
      { art: "gifts", x: POND.x + 248, y: 138, frame: 0 },
      { art: "tree", x: POND.x + 302, y: 146, scale: 0.7 },
      { art: "snowman", x: POND.x + 368, y: 140 },
      { art: "gift-pile", x: POND.x + 700, y: 140 },
      { art: "tree", x: POND.x + 780, y: 134 },
      { art: "gifts", x: POND.x + 872, y: 140, frame: 2 },
    ],
    hung: [],
    // Along the fence, open in the middle for the hint.
    strings: [
      { art: "lights", x: POND.x, y: 38, count: 5, depth: POND_SNOW_DEPTH + 1 },
      { art: "lights", x: POND.x + 600, y: 38, count: 5, depth: POND_SNOW_DEPTH + 1 },
    ],
  },
  // The player's own room: nothing of ours in it.
  house: { flat: [], standing: [], hung: [], strings: [] },
  minigame: { flat: [], standing: [], hung: [], strings: [] },
  livestock: {
    flat: [{ art: "yard-snow", x: LIVESTOCK.x, y: LIVESTOCK.y, depth: GRASS_SNOW_DEPTH, tile: LIVESTOCK, alpha: 0.7 }],
    standing: [
      { art: "tree", x: LIVESTOCK.x + 166, y: 420, scale: 0.8 },
      { art: "gift-pile", x: LIVESTOCK.x + 150, y: 440 },
      { art: "snowman", x: LIVESTOCK.x + 134, y: 384 },
    ],
    hung: [],
    strings: [{ art: "lights", x: LIVESTOCK.x + 214, y: 4, count: 9, depth: FARM_GROUND_DEPTH }],
  },
  shop: {
    flat: [],
    standing: [
      { art: "tree", x: 58, y: 588 },
      { art: "gift-pile", x: 150, y: 590 },
      { art: "gifts", x: 926, y: 590, frame: 0 },
      { art: "gifts", x: 890, y: 594, frame: 2 },
    ],
    hung: [
      { art: "stockings", x: 215, y: 42, depth: WALL_DEPTH },
      { art: "wreath", x: 480, y: 42, depth: WALL_DEPTH },
      { art: "stockings", x: 745, y: 42, depth: WALL_DEPTH },
    ],
    // Clear of the money and the clock in the corners, and above the toast line in the middle.
    strings: [{ art: "garland", x: 120, y: -9, count: 9, depth: WALL_DEPTH }],
  },
  restaurant: {
    flat: [],
    standing: [
      { art: "tree", x: RESTAURANT.x + 812, y: 322 },
      { art: "gift-pile", x: RESTAURANT.x + 740, y: 326 },
    ],
    hung: [
      { art: "stockings", x: RESTAURANT.x + 180, y: 52, depth: WALL_DEPTH },
      { art: "wreath", x: RESTAURANT.x + 330, y: 46, depth: WALL_DEPTH },
      { art: "wreath", x: RESTAURANT.x + 670, y: 46, depth: WALL_DEPTH },
      { art: "stockings", x: RESTAURANT.x + 820, y: 52, depth: WALL_DEPTH },
    ],
    strings: [
      { art: "garland", x: RESTAURANT.x + 146, y: 5, count: 3, depth: WALL_DEPTH },
      { art: "garland", x: RESTAURANT.x + 638, y: 5, count: 3, depth: WALL_DEPTH },
    ],
  },
};
