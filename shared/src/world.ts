import { scaled } from "./pricing";
import { farmCellIndex, farmLandOf } from "./farm";
import { CLIMB_HEIGHT, CLIMB_WIDTH } from "./minigame";
import { DECORATION_CATALOG, getDecorationDef, rotationCount, type DecorationCategory, type DecorationDef } from "./decor";

// The world outside the tea shop: a big yard with the shop building in its top-left corner.
// Everything lives in one coordinate system so positions, collisions and the camera stay simple:
// - the shop interior is the 960×600 box at the origin (as before),
// - the yard is a separate box further down (YARD); nothing exists in the gap between them.
// Players move between the two through the shop's door (teleport, see UseDoor).

/** Size of one build cell in the yard (world px). */
export const BUILD_TILE = 40;

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const YARD = { x: 0, y: 1000, width: 2400, height: 1600 } as const;
export const YARD_COLS = YARD.width / BUILD_TILE;
export const YARD_ROWS = YARD.height / BUILD_TILE;
/** Anything below this line is in the yard; above it, inside the shop. */
const AREA_SPLIT_Y = (600 + YARD.y) / 2;
export const isInYard = (p: { x: number; y: number }) => p.y >= AREA_SPLIT_Y && p.x < HOUSE_ROOMS_LEFT;

/** The shop seen from outside (blocks movement); its door is in the middle of the front wall. */
export const SHOP_BUILDING: Rect = { left: 40, top: YARD.y + 40, right: 440, bottom: YARD.y + 300 };
export const SHOP_DOOR_X = (SHOP_BUILDING.left + SHOP_BUILDING.right) / 2;
/** Stepping on the doormat in front of the shop goes inside. */
export const SHOP_ENTER_ZONE: Rect = { left: SHOP_DOOR_X - 26, top: SHOP_BUILDING.bottom, right: SHOP_DOOR_X + 26, bottom: SHOP_BUILDING.bottom + 28 };
/** Where a player coming out of the shop appears (a step away from the doormat). */
export const YARD_SPAWN = { x: SHOP_DOOR_X, y: SHOP_BUILDING.bottom + 70 };
/** Inside: the way out is at the bottom-centre of the shop floor. */
export const SHOP_EXIT_ZONE: Rect = { left: 440, top: 576, right: 520, bottom: 600 };
/** Where a player walking into the shop appears. */
export const SHOP_ENTRY_SPAWN = { x: 480, y: 530 };
/** The shop's own lot (building + front yard): nothing can be built there. */
export const SHOP_LOT: Rect = { left: 0, top: YARD.y, right: 520, bottom: YARD.y + 440 };

// ---------------------------------------------------------------- Restaurant (left of the tea shop)
//
// Outside, the ground goes on to the left of the build grid (x < 0): the restaurant stands there on its own lot
// (nobody can build on it, it's outside YARD). Inside, it's a third box next to the tea shop (y above the yard),
// bigger than the screen so the camera scrolls with the player.

/** Everything outdoors players can walk on: the build grid (YARD) plus the street to its left, which
 *  reaches the restaurant and, further left, the fishing pond's gate. */
export const OUTDOOR = { x: -1900, y: YARD.y, width: YARD.width + 1900, height: YARD.height } as const;
/** The restaurant seen from outside (blocks movement); its door is in the middle of the front wall. */
export const RESTAURANT_BUILDING: Rect = { left: -900, top: YARD.y + 40, right: -340, bottom: YARD.y + 320 };
export const RESTAURANT_DOOR_X = (RESTAURANT_BUILDING.left + RESTAURANT_BUILDING.right) / 2;
/** Stepping on the doormat in front of the restaurant goes inside. */
export const RESTAURANT_ENTER_ZONE: Rect = {
  left: RESTAURANT_DOOR_X - 26,
  top: RESTAURANT_BUILDING.bottom,
  right: RESTAURANT_DOOR_X + 26,
  bottom: RESTAURANT_BUILDING.bottom + 28,
};
/** Where a player coming out of the restaurant appears. */
export const RESTAURANT_YARD_SPAWN = { x: RESTAURANT_DOOR_X, y: RESTAURANT_BUILDING.bottom + 70 };

/**
 * Where players appear when they join a room: outdoors on the path between the restaurant and the tea shop,
 * so they can pick which place to open. One per Player.colorIndex.
 */
export const ARRIVAL_SPAWN_POINTS = [
  { x: (RESTAURANT_BUILDING.right + SHOP_BUILDING.left) / 2 - 40, y: YARD.y + 380 },
  { x: (RESTAURANT_BUILDING.right + SHOP_BUILDING.left) / 2 + 40, y: YARD.y + 380 },
  { x: (RESTAURANT_BUILDING.right + SHOP_BUILDING.left) / 2, y: YARD.y + 450 },
  { x: (RESTAURANT_BUILDING.right + SHOP_BUILDING.left) / 2 - 100, y: YARD.y + 450 },
  { x: (RESTAURANT_BUILDING.right + SHOP_BUILDING.left) / 2 + 100, y: YARD.y + 450 },
];

/** The restaurant's interior (world px). Its back wall is the strip of WALL_BOTTOM px at the top, like the shop's. */
export const RESTAURANT = { x: 1400, y: 0, width: 1000, height: 620 } as const;
/** Inside: the way out is a doormat on the bottom edge, at the centre of the room (behind the door gap). */
export const RESTAURANT_EXIT_ZONE: Rect = {
  left: RESTAURANT.x + 460,
  top: RESTAURANT.y + RESTAURANT.height - 24,
  right: RESTAURANT.x + 540,
  bottom: RESTAURANT.y + RESTAURANT.height,
};
/** Where a player walking into the restaurant appears. */
export const RESTAURANT_ENTRY_SPAWN = { x: RESTAURANT.x + 500, y: RESTAURANT.y + RESTAURANT.height - 70 };

// ---------------------------------------------------------------- Fishing pond (a third place, left of the restaurant)
//
// The pond's gate stands further left on the same street. Inside, the pond is another box next to the
// others: a wooden dock to walk on at the top and water below it (fishing, not a work shift).

/** The pond's gate seen from outside (blocks movement), like the two buildings. */
export const POND_BUILDING: Rect = { left: -1760, top: YARD.y + 40, right: -1240, bottom: YARD.y + 320 };
export const POND_DOOR_X = (POND_BUILDING.left + POND_BUILDING.right) / 2;
/** Stepping on the doormat in front of the gate goes to the pond. */
export const POND_ENTER_ZONE: Rect = {
  left: POND_DOOR_X - 26,
  top: POND_BUILDING.bottom,
  right: POND_DOOR_X + 26,
  bottom: POND_BUILDING.bottom + 28,
};
/** Where a player coming out of the pond appears. */
export const POND_YARD_SPAWN = { x: POND_DOOR_X, y: POND_BUILDING.bottom + 70 };

/** The pond's interior (world px): a fixed 960×600 view, like the shop's. */
export const POND = { x: 3000, y: 0, width: 960, height: 600 } as const;
/** The wooden dock players walk on (they can't step into the water). */
export const DOCK: Rect = { left: POND.x + 24, right: POND.x + 936, top: 70, bottom: 150 };
/** The water the fish swim in (below the dock). */
export const WATER: Rect = { left: POND.x + 16, right: POND.x + 944, top: 160, bottom: 580 };
/** Inside: the way out is a doormat at the left end of the dock. */
export const POND_EXIT_ZONE: Rect = { left: POND.x + 24, top: 110, right: POND.x + 90, bottom: 150 };
/** Where a player walking into the pond appears (far from the exit mat, so it doesn't bounce back). */
export const POND_ENTRY_SPAWN = { x: POND.x + 480, y: 110 };

// ---------------------------------------------------------------- Vegetable garden (a fourth place, right of the pond)
//
// The garden's gate stands on the street's right end, the opposite side from the pond's gate, off the
// build grid. Inside, the garden is another fixed 960×600 box next to the others (see FARM).

/** The garden's gate seen from outside (blocks movement), like the other street buildings. */
export const FARM_GATE: Rect = { left: -300, top: YARD.y + 40, right: -40, bottom: YARD.y + 320 };
export const FARM_GATE_DOOR_X = (FARM_GATE.left + FARM_GATE.right) / 2;
/** Stepping on the doormat in front of the gate goes to the garden. */
export const FARM_ENTER_ZONE: Rect = {
  left: FARM_GATE_DOOR_X - 26,
  top: FARM_GATE.bottom,
  right: FARM_GATE_DOOR_X + 26,
  bottom: FARM_GATE.bottom + 28,
};
/** Where a player coming out of the garden appears (off the doormat, like the other doors). */
export const FARM_YARD_SPAWN = { x: FARM_GATE_DOOR_X, y: FARM_GATE.bottom + 70 };

/** The garden's interior (world px): a fixed 960×600 view, like the pond's. */
export const FARM = { x: 4200, y: 0, width: 960, height: 600 } as const;
/** Inside: the way out is a doormat on the bottom-left of the garden. */
export const FARM_EXIT_ZONE: Rect = { left: FARM.x + 24, top: 560, right: FARM.x + 96, bottom: 590 };
/** Where a player walking into the garden appears (far from the exit mat, so it doesn't bounce back). */
export const FARM_ENTRY_SPAWN = { x: FARM.x + 480, y: 120 };
/** The worker house's door foot (world px): the shared anchor for the house art and, in T85, where a
 *  hired worker starts and ends each garden trip. The house stands left of the plots, facing the open lawn. */
export const FARM_WORKER_HOME = { x: FARM.x + 76, y: FARM.y + 138 } as const;
/** The bird nest on the garden's top-right corner, facing the worker house across the plots (world px).
 *  Its centre is the nest's mouth: the point where the garden birds take off and land. */
export const FARM_BIRD_NEST = { x: FARM.x + FARM.width - 76, y: FARM.y + 116 } as const;

// Garden geometry shared by the client drawing and the tests (pure constants and functions).
/** Pot grid step inside a land: columns every 96 px, rows every 75 px. */
export const FARM_CELL_DX = 96;
export const FARM_CELL_DY = 75;
/** Padding between the 3x2 pot grid and the land frame, on every side. */
export const FARM_LAND_PAD = 4;
export const FARM_LAND_W = 3 * FARM_CELL_DX + 2 * FARM_LAND_PAD;
export const FARM_LAND_H = 2 * FARM_CELL_DY + 2 * FARM_LAND_PAD;
/** Centre of a land (0..FARM_LAND_COUNT-1): 2 columns x 2 rows. */
export const farmLandSpot = (land: number) => ({
  x: FARM.x + 315 + (land % 2) * 330,
  y: 235 + Math.floor(land / 2) * 225,
});
/** Centre of the grid cell of one pot (plot id): cell % 3 = column, floor(cell / 3) = row inside its land. */
export const farmCellSpot = (plotId: number) => {
  const land = farmLandSpot(farmLandOf(plotId));
  const cell = farmCellIndex(plotId);
  return { x: land.x + ((cell % 3) - 1) * FARM_CELL_DX, y: land.y + (Math.floor(cell / 3) - 0.5) * FARM_CELL_DY };
};
/** The plant's foot (its base on the soil) sits this many px below the cell centre. */
export const FARM_PLANT_BASE_Y = 12;
/** A worker stands this far right of the pot, feet on the plant ground line. */
export const FARM_WORKER_STAND_DX = 44;
export const farmWorkerStand = (plotId: number) => {
  const at = farmCellSpot(plotId);
  return { x: at.x + FARM_WORKER_STAND_DX, y: at.y + FARM_PLANT_BASE_Y };
};
/** Walking lane of a land's workers: top lands use the house's row, bottom lands the gap between the rows. */
export const farmWorkerLaneY = (land: number) => (land < 2 ? FARM_WORKER_HOME.y : 372);

// ---------------------------------------------------------------- The player's houses
//
// Their outsides stand wherever the host placed them in the yard (see houses.ts). A yard has MAX_HOUSES slots; each slot
// has its own room, as big as its house's kind says (HouseDef.room), in a box of its own right of everything else.
// Versions with one house know only the small HOUSE box: it is used while one of them is around (HouseSet.rooms false).

export const MAX_HOUSES = 4;
/**
 * Where the rooms are (world px): slot s has its top-left corner at x + s * stride. They reach below the yard's first row.
 * Saves hold the furniture of slots 1 and up at these positions: changing x, y or stride needs a migration.
 */
export const HOUSE_ROOMS = { x: 12000, y: 0, stride: 3600, maxWidth: 2800, maxHeight: 1800 } as const;
/** Everything from here on is a house room, whatever its y. */
const HOUSE_ROOMS_LEFT = HOUSE_ROOMS.x - 400;

/** The one room of versions with one house: 15 x 9 build cells. The back wall is HOUSE_WALL_BOTTOM px high in every room. */
export const HOUSE = { x: 5400, y: 0, width: 600, height: 360 } as const;
/** Height of the back wall: one and a half times a person. */
export const HOUSE_WALL_BOTTOM = 90;
/** Camera zoom inside: the room's width fills the 960 px wide view. */
export const HOUSE_ZOOM = 960 / HOUSE.width;
/** Inside: the way out is at the bottom-centre of the floor, like the shop's. */
export const HOUSE_EXIT_ZONE: Rect = { left: HOUSE.x + 260, top: HOUSE.height - 24, right: HOUSE.x + 340, bottom: HOUSE.height };
/** Where a player walking into the house appears. */
export const HOUSE_ENTRY_SPAWN = { x: HOUSE.x + 300, y: HOUSE.height - 70 };

// ---------------------------------------------------------------- Livestock farm (right of the house's room)
//
// Its gate stands on the street between the pond and the restaurant. Clients from before the farm know neither the
// gate nor the area: for them the gate is not there (see JoinOptions.livestock, resolveCollisions and doorsWith).

/** The farm's gate seen from outside (blocks movement), as wide as the garden's. */
export const LIVESTOCK_GATE: Rect = { left: -1200, top: YARD.y + 40, right: -940, bottom: YARD.y + 320 };
export const LIVESTOCK_GATE_DOOR_X = (LIVESTOCK_GATE.left + LIVESTOCK_GATE.right) / 2;
/** Stepping on the doormat in front of the gate goes to the farm. */
export const LIVESTOCK_ENTER_ZONE: Rect = {
  left: LIVESTOCK_GATE_DOOR_X - 26,
  top: LIVESTOCK_GATE.bottom,
  right: LIVESTOCK_GATE_DOOR_X + 26,
  bottom: LIVESTOCK_GATE.bottom + 28,
};
/** Where a player coming out of the farm appears. */
export const LIVESTOCK_YARD_SPAWN = { x: LIVESTOCK_GATE_DOOR_X, y: LIVESTOCK_GATE.bottom + 70 };

/** The farm's interior (world px): a fixed 960×600 view, like the garden's. Nothing can be built here. */
export const LIVESTOCK = { x: 6240, y: 0, width: 960, height: 600 } as const;
/** Inside: the way out is on the bottom-left, as in the garden. */
export const LIVESTOCK_EXIT_ZONE: Rect = { left: LIVESTOCK.x + 24, top: 560, right: LIVESTOCK.x + 96, bottom: 590 };
/** Where a player walking in appears: on the path, far enough from the exit mat not to bounce back. */
export const LIVESTOCK_ENTRY_SPAWN = { x: LIVESTOCK.x + 77, y: 430 };
/** Feet stay inside the outer fence of the picture (area coordinates). */
export const LIVESTOCK_WALK: Rect = { left: 30, top: 44, right: 930, bottom: 582 };

/** Foot of the four pens' fences (area coordinates); the gate in the side facing the middle path stays open. */
const PENS: readonly Rect[] = [
  { left: 196, top: 80, right: 524, bottom: 310 },
  { left: 556, top: 80, right: 948, bottom: 310 },
  { left: 196, top: 376, right: 524, bottom: 574 },
  { left: 556, top: 376, right: 948, bottom: 574 },
];
/** Where a pen's gate starts from its left side, and how wide it is (a player is 36 px wide). */
const PEN_GATE = { left: 155, width: 50 };
const PEN_RAIL = 6;
const PEN_POST = 8;
function penRails({ left, top, right, bottom }: Rect): Rect[] {
  const gateOnTop = top > LIVESTOCK.height / 2;
  const [gateLeft, gateRight] = [left + PEN_GATE.left, left + PEN_GATE.left + PEN_GATE.width];
  const withGate = (y: number): Rect[] => [
    { left, top: y, right: gateLeft, bottom: y + PEN_RAIL },
    { left: gateRight, top: y, right, bottom: y + PEN_RAIL },
  ];
  return [
    ...(gateOnTop ? withGate(top) : [{ left, top, right, bottom: top + PEN_RAIL }]),
    // Behind the lower pens there is no room to walk: their fence goes on to the edge.
    ...(gateOnTop ? [{ left, top: bottom - PEN_RAIL, right, bottom: LIVESTOCK.height + 40 }] : withGate(bottom - PEN_RAIL)),
    { left, top, right: left + PEN_POST, bottom },
    { left: right - PEN_POST, top, right, bottom },
  ];
}

/** Foot of the farm's buildings (area coordinates), barns by LivestockBarnId. */
export const LIVESTOCK_BUILDINGS = {
  /** The workers' house. */
  home: { left: 12, top: 40, right: 140, bottom: 138 },
  coop: { left: 213, top: 142, right: 311, bottom: 172 },
  cowshed: { left: 571, top: 166, right: 709, bottom: 206 },
  /** Goats and sheep. */
  pen: { left: 210, top: 438, right: 326, bottom: 478 },
  sty: { left: 571, top: 434, right: 693, bottom: 474 },
  mill: { left: 118, top: 270, right: 190, bottom: 300 },
} as const satisfies Record<string, Rect>;

/**
 * What players can't walk through in the farm (area coordinates), matching the picture (LIVESTOCK_LAYOUT in
 * client/src/scenes/livestockFrames.ts; unit-tests/livestock-area.test.ts compares them).
 */
export const LIVESTOCK_BLOCKS: readonly Rect[] = [
  ...PENS.flatMap(penRails),
  ...Object.values(LIVESTOCK_BUILDINGS),
  { left: 396, top: 218, right: 480, bottom: 252 }, // duck pond
];

// ---------------------------------------------------------------- Mini games (right of the livestock farm)
//
// The gate stands on the open grass below the livestock farm's, off the build grid. It is not a door: its mat opens the
// list of games, and both players are taken inside when a game starts (server/src/minigame). Clients from before it see
// no gate and walk through where it stands (see JoinOptions.minigame, resolveCollisions).

/** The gate seen from outside (blocks movement), as big as the livestock farm's. */
export const MINIGAME_GATE: Rect = { left: -1200, top: YARD.y + 560, right: -940, bottom: YARD.y + 840 };
export const MINIGAME_GATE_DOOR_X = (MINIGAME_GATE.left + MINIGAME_GATE.right) / 2;
/** Stepping on the doormat in front of the gate opens the list of games. */
export const MINIGAME_ENTER_ZONE: Rect = {
  left: MINIGAME_GATE_DOOR_X - 26,
  top: MINIGAME_GATE.bottom,
  right: MINIGAME_GATE_DOOR_X + 26,
  bottom: MINIGAME_GATE.bottom + 28,
};
/**
 * Where the two players appear after a game (by player number, on both sides of the doormat): in different rows, so long
 * names don't cover each other, and near enough to the gate to see its sign. The first is the lower one (giftBoxes.ts
 * keeps boxes away down to there).
 */
export const MINIGAME_YARD_SPAWNS = [
  { x: MINIGAME_GATE_DOOR_X - 75, y: MINIGAME_GATE.bottom + 54 },
  { x: MINIGAME_GATE_DOOR_X + 75, y: MINIGAME_GATE.bottom + 26 },
] as const;

/** Grass above the gate while the view keeps to it; how far below its foot it does, and where the view is back to normal. */
const GATE_VIEW = { margin: 30, below: 160, belowEnd: 360, aside: 200, asideEnd: 420 };
/**
 * How many px higher than usual the view is for a player at `p` in the yard: in front of the mini game gate its sign is
 * the highest thing and would be cut off. Close to the gate the view stands still, further away it eases back to 0.
 */
export function miniGameGateViewShift(p: { x: number; y: number }, viewHeight: number): number {
  const fade = (at: number, from: number, to: number) => {
    const t = Math.min(1, Math.max(0, (to - at) / (to - from)));
    return t * t * (3 - 2 * t);
  };
  const v = GATE_VIEW;
  const below = p.y - MINIGAME_GATE.bottom;
  const height = MINIGAME_GATE.bottom - MINIGAME_GATE.top;
  const shift = Math.max(0, Math.min(below, v.below) + height + v.margin - viewHeight / 2);
  return shift * fade(below, v.below, v.belowEnd) * fade(Math.abs(p.x - MINIGAME_GATE_DOOR_X), v.aside, v.asideEnd);
}

/** The course (world px), wider than the screen. Positions in shared/src/minigame.ts count from its top-left corner. */
export const MINIGAME = { x: 7440, y: 0, width: CLIMB_WIDTH, height: CLIMB_HEIGHT } as const;

/** Where a position is: in the tea shop, the restaurant, at the pond, in the garden, the player's house, the livestock farm, a mini game, or outdoors. */
export type Area = "shop" | "restaurant" | "yard" | "pond" | "farm" | "house" | "livestock" | "minigame";
export function areaOf(p: { x: number; y: number }): Area {
  if (p.x >= HOUSE_ROOMS_LEFT) return "house"; // before the yard: these rooms are taller than the gap above it
  if (isInYard(p)) return "yard";
  // Boxes further right are classified first (each threshold also covers everything beyond it).
  if (p.x >= MINIGAME.x - 200) return "minigame";
  if (p.x >= LIVESTOCK.x - 200) return "livestock";
  if (p.x >= HOUSE.x - 200) return "house";
  if (p.x >= FARM.x - 200) return "farm";
  if (p.x >= POND.x - 200) return "pond";
  return p.x >= RESTAURANT.x - 200 ? "restaurant" : "shop";
}

/** Which house's room a position is in (its slot, 0 = the first house); undefined = not in a house. */
export function houseSlotAt(p: { x: number; y: number }): number | undefined {
  if (areaOf(p) !== "house") return undefined;
  if (p.x < HOUSE_ROOMS_LEFT) return 0;
  return Math.min(MAX_HOUSES - 1, Math.floor((p.x - HOUSE_ROOMS_LEFT) / HOUSE_ROOMS.stride));
}

/** Can people at `a` and `b` walk to each other: the same area and, in houses, the same one? */
export const samePlace = (a: { x: number; y: number }, b: { x: number; y: number }) => areaOf(a) === areaOf(b) && houseSlotAt(a) === houseSlotAt(b);

/** A door between outdoors and a building: the doormats on both sides and where you appear. */
export interface DoorDef {
  inside: Exclude<Area, "yard" | "minigame">;
  enter: Rect;
  exit: Rect;
  insideSpawn: { x: number; y: number };
  outsideSpawn: { x: number; y: number };
  /** Slot of the house it leads into. */
  house?: number;
}
/** The doors that never move; a house's depends on where it stands, the livestock farm's on the client (doorsWith in houses.ts). */
export const DOORS: readonly DoorDef[] = [
  { inside: "shop", enter: SHOP_ENTER_ZONE, exit: SHOP_EXIT_ZONE, insideSpawn: SHOP_ENTRY_SPAWN, outsideSpawn: YARD_SPAWN },
  {
    inside: "restaurant",
    enter: RESTAURANT_ENTER_ZONE,
    exit: RESTAURANT_EXIT_ZONE,
    insideSpawn: RESTAURANT_ENTRY_SPAWN,
    outsideSpawn: RESTAURANT_YARD_SPAWN,
  },
  {
    inside: "pond",
    enter: POND_ENTER_ZONE,
    exit: POND_EXIT_ZONE,
    insideSpawn: POND_ENTRY_SPAWN,
    outsideSpawn: POND_YARD_SPAWN,
  },
  {
    inside: "farm",
    enter: FARM_ENTER_ZONE,
    exit: FARM_EXIT_ZONE,
    insideSpawn: FARM_ENTRY_SPAWN,
    outsideSpawn: FARM_YARD_SPAWN,
  },
];

/** The livestock farm's gate: not in DOORS, because older clients must not be sent through it (doorsWith). */
export const LIVESTOCK_DOOR: DoorDef = {
  inside: "livestock",
  enter: LIVESTOCK_ENTER_ZONE,
  exit: LIVESTOCK_EXIT_ZONE,
  insideSpawn: LIVESTOCK_ENTRY_SPAWN,
  outsideSpawn: LIVESTOCK_YARD_SPAWN,
};

/**
 * The door whose doormat (outside, or inside) is under `p` (with `margin` px of slack).
 * `doors` = doorsWith(housesOf(state)) to include the player's houses.
 */
export function doorAt(p: { x: number; y: number }, margin = 0, doors: readonly DoorDef[] = DOORS): { door: DoorDef; outside: boolean } | undefined {
  const area = areaOf(p);
  for (const door of doors) {
    if (area === "yard" && inRect(p, door.enter, margin)) return { door, outside: true };
    if (area === door.inside && inRect(p, door.exit, margin)) return { door, outside: false };
  }
  return undefined;
}

export const inRect = (p: { x: number; y: number }, r: Rect, margin = 0) =>
  p.x >= r.left - margin && p.x <= r.right + margin && p.y >= r.top - margin && p.y <= r.bottom + margin;

// ---------------------------------------------------------------- Building (yard tiles)

/** "prop" = an outdoor object standing on one cell (tree, bench, lamp...). */
export type BuildShape = "floor" | "wall" | "fence" | "door" | "prop";

export interface BuildTileDef {
  kind: string;
  label: string;
  price: number;
  shape: BuildShape;
  /** Main colour (palette swatch, drawn tile). */
  color: number;
  /** Second colour (planks, mortar, top of the wall...). */
  accent: number;
  /** Props: artwork client/public/assets/decor/yard/<image>.png (client/assets-src/tools/draw_yard_props.py). */
  image?: string;
  /** Props: build panel group ("decor" = furniture shared with the decorate catalog). */
  group?: "tree" | "outdoor" | "decor";
  /** Furniture props: the decorate-catalog piece this tile shows (its artwork, front view). */
  decor?: string;
  /** Furniture props: decorate-catalog group (build panel section). */
  category?: DecorationCategory;
  /** Retired piece: no longer on sale (hidden from the build panel) but saved tiles still draw and sell. */
  retired?: boolean;
  /** Furniture props: only sold while this event runs (see DecorationDef.event). */
  event?: DecorationDef["event"];
  /** Props that block movement: size (world px) of the blocked box at the foot of the prop (trunk, base...). */
  block?: { w: number; h: number };
}

/** Players can't walk through these. */
export const isSolidShape = (shape: BuildShape) => shape === "wall" || shape === "fence";

/** Build kind of a decorate-catalog piece placed in the yard (prefixed so it never clashes with yard kinds). */
export const decorPropKind = (decorKind: string) => `decor_${decorKind}`;

export function decorProp(d: DecorationDef): BuildTileDef {
  return {
    kind: decorPropKind(d.kind),
    label: d.label,
    price: d.price,
    shape: "prop",
    color: d.color,
    accent: 0x3d2c29,
    group: "decor",
    decor: d.kind,
    category: d.category,
    ...(d.retired ? { retired: true } : {}),
    ...(d.event ? { event: d.event } : {}),
    // The floor footprint blocks players, capped to the cell. Atlas pets and their homes don't: they were
    // sold without homes, and saved ones must not lock anyone in or close a way.
    block: d.pet?.life ? undefined : { w: Math.min(d.width, BUILD_TILE - 4), h: Math.min(d.height, 16) },
  };
}

// Kinds are saved in shop files: keep existing ones when changing the catalog.
export const BUILD_TILES: BuildTileDef[] = [
  { kind: "floor_wood", label: "Sàn gỗ", price: scaled(2), shape: "floor", color: 0xc8956a, accent: 0xa87650 },
  { kind: "floor_stone", label: "Sàn đá", price: scaled(3), shape: "floor", color: 0xc4c1b9, accent: 0x9a978f },
  { kind: "floor_tile", label: "Sàn gạch hoa", price: scaled(3), shape: "floor", color: 0xf1e6d6, accent: 0xd4a373 },
  { kind: "floor_pink", label: "Sàn hồng", price: scaled(3), shape: "floor", color: 0xf4c6c6, accent: 0xe8a5a5 },
  { kind: "path_dirt", label: "Đường đất", price: scaled(1), shape: "floor", color: 0xc9a074, accent: 0xa98157 },
  { kind: "wall_wood", label: "Tường gỗ", price: scaled(6), shape: "wall", color: 0x9c7457, accent: 0xc29a78 },
  { kind: "wall_brick", label: "Tường gạch", price: scaled(8), shape: "wall", color: 0xb5543c, accent: 0xe8d5c4 },
  { kind: "wall_white", label: "Tường trắng", price: scaled(8), shape: "wall", color: 0xf3ece2, accent: 0xd8cbb9 },
  { kind: "fence", label: "Hàng rào", price: scaled(4), shape: "fence", color: 0xe3c49a, accent: 0x9c7457 },
  { kind: "door", label: "Cửa", price: scaled(15), shape: "door", color: 0x8d5a3b, accent: 0xc29a78 },
  // Outdoor props (one per cell; the art is bigger than the cell and stands on its bottom edge).
  ...(
    [
      ["tree_round_s", "Cây tròn nhỏ", 20, "tree", { w: 12, h: 8 }],
      ["tree_round_m", "Cây tròn vừa", 35, "tree", { w: 14, h: 10 }],
      ["tree_round_l", "Cây tròn lớn", 60, "tree", { w: 18, h: 10 }],
      ["pine_s", "Thông nhỏ", 20, "tree", { w: 10, h: 8 }],
      ["pine_m", "Thông vừa", 35, "tree", { w: 12, h: 8 }],
      ["pine_l", "Thông lớn", 60, "tree", { w: 16, h: 10 }],
      ["palm", "Cây dừa", 60, "tree", { w: 14, h: 10 }],
      ["tree_round_snow", "Cây phủ tuyết", 70, "tree", { w: 18, h: 10 }],
      ["pine_snow", "Thông phủ tuyết", 70, "tree", { w: 16, h: 10 }],
      ["stump", "Gốc cây", 10, "tree", { w: 36, h: 16 }],
      ["flower_bush", "Bụi hoa", 15, "tree", undefined],
      ["bench", "Ghế băng", 30, "outdoor", { w: 80, h: 14 }],
      ["barrel", "Thùng gỗ", 15, "outdoor", { w: 30, h: 14 }],
      ["crate", "Thùng thưa", 12, "outdoor", { w: 40, h: 16 }],
      ["rock", "Tảng đá", 10, "outdoor", { w: 48, h: 16 }],
      ["pumpkin", "Bí ngô", 8, "outdoor", undefined],
      ["balloons", "Chùm bóng bay", 20, "outdoor", undefined],
      ["parasol", "Dù lá", 40, "outdoor", { w: 10, h: 8 }],
      ["signpost", "Biển chỉ đường", 15, "outdoor", { w: 10, h: 8 }],
      ["mailbox", "Hộp thư", 20, "outdoor", { w: 10, h: 8 }],
      ["lamp_post", "Đèn đường", 35, "outdoor", { w: 10, h: 8 }],
      ["torch", "Đuốc", 10, "outdoor", { w: 8, h: 6 }],
    ] as const
  ).map(
    ([kind, label, price, group, block]): BuildTileDef => ({
      kind,
      label,
      price: scaled(price),
      shape: "prop",
      color: group === "tree" ? 0x4a9156 : 0x9c7457,
      accent: 0x3d2c29,
      image: kind,
      group,
      block,
    }),
  ),
  // Standing furniture from the decorate catalog (plants, chairs, lanterns...): one piece per cell, same art and price.
  // Rugs and wall art aren't included: they don't fit the one-object-per-cell grid.
  ...DECORATION_CATALOG.filter((d) => d.layer === "object").map(decorProp),
];

/** Tiles on sale in the build panel (retired pieces stay in BUILD_TILES so saved tiles keep drawing). */
export const buildTilesForSale = (): BuildTileDef[] => BUILD_TILES.filter((t) => !t.retired);

export const getBuildTile = (kind: string | undefined) => (kind ? BUILD_TILES.find((t) => t.kind === kind) : undefined);

/** Selling (erasing / replacing) a tile refunds this share of its price. */
export const BUILD_REFUND_RATE = 0.5;
export const buildRefund = (def: BuildTileDef) => Math.floor(def.price * BUILD_REFUND_RATE);
/** At most this many cells per build action (one drag). */
export const MAX_BUILD_CELLS = 800;

/** Tool picked in build mode: a tile kind, or "erase". */
export const ERASE_TOOL = "erase";

/**
 * A cell has two layers: a floor, and a structure standing on it (wall, fence, door or an outdoor prop).
 * Floor tools only touch the floor layer, the others the structure layer (so a cell has one wall or one prop).
 */
export type TileLayer = "floor" | "structure";
export const layerOf = (def: BuildTileDef): TileLayer => (def.shape === "floor" ? "floor" : "structure");

/** Synced / saved key of a cell's layer: "f:12,7" (floor) or "s:12,7" (structure). */
export const tileKey = (cx: number, cy: number, layer: TileLayer) => `${layer === "floor" ? "f" : "s"}:${cx},${cy}`;
export function parseTileKey(key: string): { cx: number; cy: number; layer: TileLayer } | undefined {
  const m = /^([fs]):(-?\d+),(-?\d+)$/.exec(key);
  return m ? { layer: m[1] === "f" ? "floor" : "structure", cx: Number(m[2]), cy: Number(m[3]) } : undefined;
}

/** Read access to the synced tiles map (MapSchema on both sides). */
export interface TileGetter {
  get(key: string): string | undefined;
}

export const floorAt = (tiles: TileGetter, cx: number, cy: number) => getBuildTile(tiles.get(tileKey(cx, cy, "floor")));
export const structureAt = (tiles: TileGetter, cx: number, cy: number) => getBuildTile(tiles.get(tileKey(cx, cy, "structure")));

// ---------------------------------------------------------------- Thin walls
// Walls and fences are thin and connect to their neighbours: the footprint is a strip through the middle of the
// cell (a centre post + an arm towards each connected neighbour). The art is drawn by
// client/assets-src/tools/draw_build_tiles.py with the same numbers.

/** How tall walls / doors stand above their footprint (px). */
export const WALL_HEIGHT = 34;
export const WALL_THICKNESS = 16;
export const FENCE_THICKNESS = 6;
/** Neighbour bits of a connection mask (also the art's file names: wall_brick_<mask>.png). */
export const CONNECT = { N: 1, E: 2, S: 4, W: 8 } as const;

/** Walls, fences and doors join up with each other; props stand alone. */
const connectsAt = (tiles: TileGetter, cx: number, cy: number) => {
  const def = structureAt(tiles, cx, cy);
  return !!def && def.shape !== "prop";
};

/** Which neighbours a structure connects to (any wall, fence or door connects to any other). */
export function connectMask(tiles: TileGetter, cx: number, cy: number): number {
  let mask = 0;
  if (connectsAt(tiles, cx, cy - 1)) mask |= CONNECT.N;
  if (connectsAt(tiles, cx + 1, cy)) mask |= CONNECT.E;
  if (connectsAt(tiles, cx, cy + 1)) mask |= CONNECT.S;
  if (connectsAt(tiles, cx - 1, cy)) mask |= CONNECT.W;
  return mask;
}

/** Props are drawn PROP_SCALE× their pixel-art size, standing PROP_BASE px above the cell's bottom edge. */
export const PROP_SCALE = 2;
export const PROP_BASE = 6;
/** The prop's artwork is drawn this far below its anchor (its bottom edge overlaps the ground a little). */
export const PROP_ART_DROP = 2;
/** Where a prop stands in its cell (world px): the foot of the art. */
export function propAnchor(cx: number, cy: number) {
  const c = cellRect(cx, cy);
  return { x: (c.left + c.right) / 2, y: c.bottom - PROP_BASE };
}

/** Does this tile block players (walls, fences, props with a blocked base)? */
export const isBlocking = (def: BuildTileDef) => isSolidShape(def.shape) || !!def.block;

/** Floor box (world px) of the strip a structure of `thickness` occupies in a cell, given its connections. */
export const stripRects = (cx: number, cy: number, mask: number, thickness: number): Rect[] => stripRectsIn(cellRect(cx, cy), mask, thickness);
/** The same for a cell of any grid (the rooms of the houses have their own). */
export function stripRectsIn(c: Rect, mask: number, thickness: number): Rect[] {
  const a = (BUILD_TILE - thickness) / 2;
  const b = (BUILD_TILE + thickness) / 2;
  const rects: Rect[] = [{ left: c.left + a, top: c.top + a, right: c.left + b, bottom: c.top + b }];
  if (mask & CONNECT.N) rects.push({ left: c.left + a, top: c.top, right: c.left + b, bottom: c.top + a });
  if (mask & CONNECT.S) rects.push({ left: c.left + a, top: c.top + b, right: c.left + b, bottom: c.bottom });
  if (mask & CONNECT.E) rects.push({ left: c.left + b, top: c.top + a, right: c.right, bottom: c.top + b });
  if (mask & CONNECT.W) rects.push({ left: c.left, top: c.top + a, right: c.left + a, bottom: c.top + b });
  return rects;
}

/** What blocks movement in a cell: the wall / fence strip or a prop's base (doors are walked through). */
export function blockingRects(tiles: TileGetter, cx: number, cy: number): Rect[] {
  const def = structureAt(tiles, cx, cy);
  if (def?.block) {
    const { x, y } = propAnchor(cx, cy);
    return [{ left: x - def.block.w / 2, top: y - def.block.h, right: x + def.block.w / 2, bottom: y }];
  }
  if (!def || !isSolidShape(def.shape)) return [];
  const mask = connectMask(tiles, cx, cy);
  return stripRects(cx, cy, mask, def.shape === "fence" ? FENCE_THICKNESS : WALL_THICKNESS);
}

/** World box of a yard cell. */
export const cellRect = (cx: number, cy: number): Rect => ({
  left: YARD.x + cx * BUILD_TILE,
  top: YARD.y + cy * BUILD_TILE,
  right: YARD.x + (cx + 1) * BUILD_TILE,
  bottom: YARD.y + (cy + 1) * BUILD_TILE,
});

/** Yard cell under a world position (may be outside the yard). */
export const cellAt = (x: number, y: number) => ({
  cx: Math.floor((x - YARD.x) / BUILD_TILE),
  cy: Math.floor((y - YARD.y) / BUILD_TILE),
});

const overlaps = (a: Rect, b: Rect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

// ---------------------------------------------------------------- Garden build grid
// The yard's 40px grid (cellRect / cellAt, origin at YARD) is extended over the garden box (FARM) with NEGATIVE
// rows: world y 0..600 is cy -25..-11, world x 4200..5160 is cx 105..128. Tiles there live in the same
// state.tiles / tileRotations maps as the yard's.

/** First garden column / row in grid cells, and the garden grid's size. */
export const FARM_BUILD_COL0 = FARM.x / BUILD_TILE;
export const FARM_BUILD_ROW0 = (FARM.y - YARD.y) / BUILD_TILE;
export const FARM_BUILD_COLS = FARM.width / BUILD_TILE;
export const FARM_BUILD_ROWS = FARM.height / BUILD_TILE;

/** The garden's grid area in cells (inclusive-exclusive: col0 <= cx < col0 + cols). */
export const farmBuildRect = () => ({
  col0: FARM_BUILD_COL0,
  row0: FARM_BUILD_ROW0,
  cols: FARM_BUILD_COLS,
  rows: FARM_BUILD_ROWS,
});

/** Is this grid cell inside the garden box (before the no-build zones)? */
export const isFarmCell = (cx: number, cy: number) =>
  Number.isInteger(cx) &&
  Number.isInteger(cy) &&
  cx >= FARM_BUILD_COL0 &&
  cx < FARM_BUILD_COL0 + FARM_BUILD_COLS &&
  cy >= FARM_BUILD_ROW0 &&
  cy < FARM_BUILD_ROW0 + FARM_BUILD_ROWS;

const rectAround = (x: number, y: number, halfW: number, halfH: number): Rect => ({
  left: x - halfW,
  top: y - halfH,
  right: x + halfW,
  bottom: y + halfH,
});

/**
 * Garden areas nobody can build on (world px): the 4 lands (bought or not, touching cells are refused), the
 * worker house, the bird nest, and the exit mat / entry point with one cell (40 px) to spare so the way in and
 * out can't be walled off.
 */
export const FARM_NO_BUILD_RECTS: readonly Rect[] = [
  ...Array.from({ length: 4 }, (_, land) => {
    const at = farmLandSpot(land);
    return rectAround(at.x, at.y, FARM_LAND_W / 2, FARM_LAND_H / 2);
  }),
  // Worker house (art stands left of the plots, its door foot is FARM_WORKER_HOME).
  { left: FARM.x, top: FARM.y, right: FARM_WORKER_HOME.x + 74, bottom: FARM_WORKER_HOME.y + 40 },
  // Bird nest on the top-right corner.
  rectAround(FARM_BIRD_NEST.x, FARM_BIRD_NEST.y, 80, 76),
  // Exit mat, one cell around it.
  {
    left: FARM_EXIT_ZONE.left - BUILD_TILE,
    top: FARM_EXIT_ZONE.top - BUILD_TILE,
    right: FARM_EXIT_ZONE.right + BUILD_TILE,
    bottom: FARM_EXIT_ZONE.bottom + BUILD_TILE,
  },
  // Entry point, one cell around a 40 px box.
  rectAround(FARM_ENTRY_SPAWN.x, FARM_ENTRY_SPAWN.y, 20 + BUILD_TILE, 20 + BUILD_TILE),
];

/** Grid step (world px) of the garden walk check: divides BUILD_TILE, so a one-cell doorway always has a sample in its middle. */
const FARM_PATH_STEP = 4;

/**
 * Flood fill over the positions resolveCollisions allows in the garden (circle of `radius`), from its entry point.
 * Samples of the grid: 1 = blocked, 2 = reached. `toExit` = stop at the exit mat.
 */
function farmFlood(tiles: TileGetter, radius: number, toExit: boolean): { done: Uint8Array; cols: number; rows: number; exit: boolean } {
  const step = FARM_PATH_STEP;
  const cols = FARM.width / step + 1;
  const rows = FARM.height / step + 1;
  const done = new Uint8Array(cols * rows);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x = col * step;
      const y = row * step;
      if (x < radius || x > FARM.width - radius || y < radius || y > FARM.height - radius) done[row * cols + col] = 1;
    }
  }
  for (let cy = FARM_BUILD_ROW0; cy < FARM_BUILD_ROW0 + FARM_BUILD_ROWS; cy++) {
    for (let cx = FARM_BUILD_COL0; cx < FARM_BUILD_COL0 + FARM_BUILD_COLS; cx++) {
      for (const r of blockingRects(tiles, cx, cy)) {
        const c0 = Math.max(0, Math.ceil((r.left - radius - FARM.x) / step));
        const c1 = Math.min(cols - 1, Math.floor((r.right + radius - FARM.x) / step));
        const r0 = Math.max(0, Math.ceil((r.top - radius - FARM.y) / step));
        const r1 = Math.min(rows - 1, Math.floor((r.bottom + radius - FARM.y) / step));
        for (let row = r0; row <= r1; row++) {
          for (let col = c0; col <= c1; col++) {
            const x = FARM.x + col * step;
            const y = FARM.y + row * step;
            const dx = x - Math.max(r.left, Math.min(x, r.right));
            const dy = y - Math.max(r.top, Math.min(y, r.bottom));
            if (Math.hypot(dx, dy) < radius) done[row * cols + col] = 1;
          }
        }
      }
    }
  }
  const start = Math.round((FARM_ENTRY_SPAWN.y - FARM.y) / step) * cols + Math.round((FARM_ENTRY_SPAWN.x - FARM.x) / step);
  if (done[start]) return { done, cols, rows, exit: false };
  done[start] = 2;
  const queue = [start];
  let exit = false;
  while (queue.length) {
    const i = queue.pop()!;
    const col = i % cols;
    const row = (i - col) / cols;
    if (inRect({ x: FARM.x + col * step, y: FARM.y + row * step }, FARM_EXIT_ZONE)) exit = true;
    if (exit && toExit) break;
    // The outermost samples are always blocked (radius > step), so neighbours never leave the array.
    for (const next of [i - 1, i + 1, i - cols, i + cols]) {
      if (done[next]) continue;
      done[next] = 2;
      queue.push(next);
    }
  }
  return { done, cols, rows, exit };
}

/**
 * Can a player (circle of `radius`) still walk from the garden's entry point to the exit mat with these tiles?
 * The lands and buildings don't block walking, so a row of fences between the lands can cut the garden in two even
 * though the entry and the mat themselves are kept clear.
 */
export const isFarmExitReachable = (tiles: TileGetter, radius: number): boolean => farmFlood(tiles, radius, true).exit;

/** Where a player can walk in the garden from its entry point with these tiles. Returns a test for positions (see yardReach). */
export function farmReach(tiles: TileGetter, radius: number): (p: { x: number; y: number }) => boolean {
  const { done, cols, rows } = farmFlood(tiles, radius, false);
  return ({ x, y }) => {
    // Any of the four samples around the point.
    const col = Math.floor((x - FARM.x) / FARM_PATH_STEP);
    const row = Math.floor((y - FARM.y) / FARM_PATH_STEP);
    for (const r of [row, row + 1]) {
      for (const c of [col, col + 1]) if (r >= 0 && c >= 0 && r < rows && c < cols && done[r * cols + c] === 2) return true;
    }
    return false;
  };
}

/** Yard cell off the shop's lot, or a garden cell clear of the lands, buildings and doormat. */
export function canBuildCell(cx: number, cy: number): boolean {
  if (!Number.isInteger(cx) || !Number.isInteger(cy)) return false;
  if (isFarmCell(cx, cy)) {
    const r = cellRect(cx, cy);
    return !FARM_NO_BUILD_RECTS.some((z) => overlaps(r, z));
  }
  if (cx < 0 || cy < 0 || cx >= YARD_COLS || cy >= YARD_ROWS) return false;
  return !overlaps(cellRect(cx, cy), SHOP_LOT);
}

/** First and last column and row of the box around both build grids (yard and garden). */
const BUILD_COL_MIN = Math.min(0, FARM_BUILD_COL0);
const BUILD_COL_MAX = Math.max(YARD_COLS, FARM_BUILD_COL0 + FARM_BUILD_COLS) - 1;
const BUILD_ROW_MIN = Math.min(0, FARM_BUILD_ROW0);
const BUILD_ROW_MAX = Math.max(YARD_ROWS, FARM_BUILD_ROW0 + FARM_BUILD_ROWS) - 1;

/**
 * Cells a drag from cell (x0, y0) to (x1, y1) affects with `tool`:
 * floors and the eraser fill the rectangle, walls and fences draw its outline (a line if it's 1 cell thick),
 * a door goes on the last cell only. Cells that can't be built on are left out.
 */
export function cellsForTool(tool: string, x0: number, y0: number, x1: number, y1: number): { cx: number; cy: number }[] {
  const shape = tool === ERASE_TOOL ? "floor" : getBuildTile(tool)?.shape;
  if (!shape || ![x0, y0, x1, y1].every(Number.isSafeInteger)) return [];
  if (shape === "door" || shape === "prop") return canBuildCell(x1, y1) ? [{ cx: x1, cy: y1 }] : [];
  const [left, right] = [Math.min(x0, x1), Math.max(x0, x1)];
  const [top, bottom] = [Math.min(y0, y1), Math.max(y0, y1)];
  if ((right - left + 1) * (bottom - top + 1) > MAX_BUILD_CELLS * 4) return [];
  const outline = shape === "wall" || shape === "fence";
  const cells: { cx: number; cy: number }[] = [];
  // Only the part over the grids is walked (untrusted corners can be anywhere), so the loops always end quickly.
  const [firstRow, lastRow] = [Math.max(top, BUILD_ROW_MIN), Math.min(bottom, BUILD_ROW_MAX)];
  const [firstCol, lastCol] = [Math.max(left, BUILD_COL_MIN), Math.min(right, BUILD_COL_MAX)];
  for (let cy = firstRow; cy <= lastRow; cy++) {
    for (let cx = firstCol; cx <= lastCol; cx++) {
      if (outline && cx !== left && cx !== right && cy !== top && cy !== bottom) continue;
      if (canBuildCell(cx, cy)) cells.push({ cx, cy });
    }
  }
  return cells.length > MAX_BUILD_CELLS ? cells.slice(0, MAX_BUILD_CELLS) : cells;
}

/**
 * What a tool would do on one cell: the key it writes, the new kind ("" = removed) and the old kind.
 * The eraser removes the structure if there is one, else the floor. undefined = nothing to do.
 * `onlyEmpty` (guests building on the host's land): only new tiles on empty cells, no replacing and no eraser,
 * so a guest can't tear down the host's buildings or pocket their refunds. Furniture (`decor_<kind>`, dragged from
 * the panel) only ever goes on an empty cell, for the host too: a drop must not swallow the piece standing there.
 */
export function planCellChange(
  tiles: TileGetter,
  tool: string,
  cx: number,
  cy: number,
  onlyEmpty = false,
): { key: string; kind: string; old?: string } | undefined {
  const def = getBuildTile(tool);
  if (def) {
    const key = tileKey(cx, cy, layerOf(def));
    const old = tiles.get(key);
    if ((onlyEmpty || def.decor) && old) return undefined;
    return old === def.kind ? undefined : { key, kind: def.kind, old };
  }
  if (tool !== ERASE_TOOL || onlyEmpty) return undefined;
  for (const layer of ["structure", "floor"] as const) {
    const key = tileKey(cx, cy, layer);
    const old = tiles.get(key);
    if (old) return { key, kind: "", old };
  }
  return undefined;
}

// ---------------------------------------------------------------- Prop rotation (build parity with decorate)

/**
 * How many ways a built tile can face: furniture props follow their decorate-catalog def (see rotationCount),
 * anything else — outdoor props, walls, floors — can't turn. The facing index lives in a separate
 * tileRotations map keyed by the cell's structure key.
 */
export function buildRotationCount(def: BuildTileDef): number {
  if (def.shape !== "prop") return 1;
  const decor = def.decor ? getDecorationDef(def.decor) : undefined;
  return decor ? rotationCount(decor) : 1;
}

/** Clamp untrusted input (client messages, old saves) to a facing this tile supports. */
export function normalizeTileRotation(def: BuildTileDef, rotation: unknown): number {
  const r = Number(rotation);
  return Number.isInteger(r) && r >= 0 && r < buildRotationCount(def) ? r : 0;
}

/**
 * What moving a placed prop to another cell would do (also how it turns in place: to = from).
 * undefined = the key holds no prop, the target is outside the yard, on the shop's lot or not empty.
 */
export function planTileMove(
  tiles: TileGetter,
  fromKey: string,
  toCx: number,
  toCy: number,
): { from: string; to: string; kind: string; rotateOnly: boolean } | undefined {
  const cell = parseTileKey(fromKey);
  const kind = tiles.get(fromKey);
  if (!cell || cell.layer !== "structure" || !kind) return undefined;
  const def = getBuildTile(kind);
  if (!def || def.shape !== "prop") return undefined;
  const to = tileKey(toCx, toCy, "structure");
  if (to === fromKey) return { from: fromKey, to, kind, rotateOnly: true };
  if (!canBuildCell(toCx, toCy) || tiles.get(to)) return undefined;
  return { from: fromKey, to, kind, rotateOnly: false };
}

/** What selling (removing) a placed prop would do: undefined = the key holds no prop. */
export function planTileSell(tiles: TileGetter, key: string): { key: string; kind: string } | undefined {
  if (parseTileKey(key)?.layer !== "structure") return undefined;
  const kind = tiles.get(key);
  const def = kind ? getBuildTile(kind) : undefined;
  return def?.shape === "prop" && kind ? { key, kind } : undefined;
}
