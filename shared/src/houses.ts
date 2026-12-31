// The player's own houses: up to MAX_HOUSES per yard, bought by the host, placed on the yard's build grid. The catalog is
// data: adding, changing or retiring a house never needs a change to the rules below. Each house has a slot (0 = the
// first house, the only one older versions know) and the slot has a room in the "house" area (HOUSE_ROOMS in world.ts),
// as big as the house's kind says. Its furniture is ordinary decorations standing in that room: it stays when the house
// is moved or sold (for the next house in that slot); what a smaller house has no room for is sold (planHouseAction).

import { footprintOf, getDecorationDef, refundFor, type DecorationDef, type PlacedDecoration } from "./decor";
import type { PetRect } from "./pets";
import { houseReach, houseWallRefund, houseWallsOutside } from "./houseWalls";
import { formatMoneyFull } from "./money";
import { scaled } from "./pricing";
import {
  BUILD_REFUND_RATE,
  BUILD_TILE,
  DOORS,
  FARM_GATE,
  LIVESTOCK_DOOR,
  HOUSE,
  HOUSE_ROOMS,
  HOUSE_WALL_BOTTOM,
  MAX_HOUSES,
  SHOP_BUILDING,
  YARD,
  YARD_COLS,
  YARD_ROWS,
  YARD_SPAWN,
  areaOf,
  blockingRects,
  canBuildCell,
  cellRect,
  houseSlotAt,
  inRect,
  isFarmCell,
  isInYard,
  tileKey,
  type DoorDef,
  type Rect,
  type TileGetter,
  type TileLayer,
} from "./world";

// ---------------------------------------------------------------- Catalog

/** Look of the room inside. Colours are always there; the images (relative to the app base) replace them when set. */
export interface HouseInterior {
  floor: number;
  floorAccent: number;
  wall: number;
  wallAccent: number;
  /** Floor picture, HOUSE.width x (HOUSE.height - HOUSE_WALL_BOTTOM) world px: repeated over a bigger room, never stretched. */
  floorImage?: string;
  /** Back wall picture with its windows, HOUSE.width x HOUSE_WALL_BOTTOM world px (repeated the same way). */
  wallImage?: string;
}

/** Outside picture of a house: bottom-centred on its footprint's bottom edge, then shifted by dx / dy. */
export interface HouseImage {
  /** Relative to the app base ("assets/houses/<id>.png", no leading "/"). */
  url: string;
  /** Drawn size (world px); usually taller than the footprint. */
  width: number;
  height: number;
  dx?: number;
  dy?: number;
}

export interface HouseDef {
  /** Saved in shop files: never rename or delete one that was on sale, set `retired` instead. */
  id: string;
  label: string;
  price: number;
  /** Footprint in 40 px cells: all of it blocks movement and building. */
  w: number;
  h: number;
  /** Middle of the door, px from the footprint's left edge (the door is in the front = bottom edge). */
  doorX: number;
  /** Drawing shown while `image` loads (or without one), and the shop card's colours without a `thumb`. */
  color: number;
  roof: number;
  image?: HouseImage;
  /** Small picture for the shop card (relative to the app base). */
  thumb?: string;
  /** Size of the room inside (world px, whole build cells, at most HOUSE_ROOMS.maxWidth x maxHeight), back wall included. */
  room: { width: number; height: number };
  interior: HouseInterior;
  /** No longer on sale; owned ones keep working. */
  retired?: boolean;
}

/** The four rooms (pictures from client/assets-src/tools/build_houses.py; the colours show while they load). */
const room = (look: string, floor: number, floorAccent: number, wall: number, wallAccent: number): HouseInterior => ({
  floor,
  floorAccent,
  wall,
  wallAccent,
  floorImage: `assets/houses/floor-${look}.png`,
  wallImage: `assets/houses/wall-${look}.png`,
});
const WOOD = room("wood", 0x977a5e, 0x7d6450, 0x9c5a2c, 0x7a3b22);
const PLASTER = room("plaster", 0xcdc3b7, 0xb8aca4, 0xcfc8b6, 0x6b5148);
const WALLPAPER = room("wallpaper", 0x997b4e, 0x866a42, 0x7fa3ab, 0x6b8f9c);
const STONE = room("stone", 0x6b6577, 0x57505f, 0xb0a99c, 0x8a8494);

const picture = (id: string, width: number, height: number, dx: number, dy: number) => ({
  image: { url: `assets/houses/${id}.png`, width, height, dx, dy },
  thumb: `assets/houses/${id}-thumb.png`,
});

/**
 * Every house, cheapest first. Picture sizes and offsets are printed by client/assets-src/tools/build_houses.py: `dy`
 * puts the door's foot on the footprint's front edge (shadow, steps and flowers reach below it), `dx` its middle on doorX.
 */
export const HOUSES: readonly HouseDef[] = [
  {
    id: "tent",
    label: "Lều vải",
    price: scaled(2000),
    w: 4,
    h: 2,
    doorX: 80,
    color: 0xe3cf97,
    roof: 0xb98a3e,
    ...picture("tent", 156, 160, 0, 8),
    room: { width: 1200, height: 800 },
    interior: WOOD,
  },
  {
    id: "leaf_hut",
    label: "Chòi lá",
    price: scaled(3000),
    w: 5,
    h: 2,
    doorX: 100,
    color: 0x7a5550,
    roof: 0x9a9560,
    ...picture("leaf_hut", 188, 151, -2, 7),
    room: { width: 1280, height: 840 },
    interior: WOOD,
  },
  {
    id: "mushroom",
    label: "Nhà nấm",
    price: scaled(4500),
    w: 5,
    h: 2,
    doorX: 100,
    color: 0xc9a24f,
    roof: 0xb01c1c,
    ...picture("mushroom", 204, 184, -3, 7),
    room: { width: 1400, height: 920 },
    interior: WOOD,
  },
  {
    id: "tree_stump",
    label: "Nhà gốc cây",
    price: scaled(6000),
    w: 5,
    h: 2,
    doorX: 100,
    color: 0x5a3a20,
    roof: 0x76502c,
    ...picture("tree_stump", 218, 182, -9, 7),
    room: { width: 1480, height: 1000 },
    interior: WOOD,
  },
  {
    id: "thatched_cottage",
    label: "Nhà tranh vách gỗ",
    price: scaled(8000),
    w: 4,
    h: 2,
    doorX: 60,
    color: 0x9c5a2c,
    roof: 0xf2c14e,
    ...picture("thatched_cottage", 164, 229, 6, 7),
    room: { width: 1600, height: 1080 },
    interior: WOOD,
  },
  {
    id: "plaster_cottage",
    label: "Nhà vách vôi",
    price: scaled(10000),
    w: 5,
    h: 3,
    doorX: 60,
    color: 0xcfc8b6,
    roof: 0x6f5847,
    ...picture("plaster_cottage", 204, 231, -4, 7),
    room: { width: 1680, height: 1120 },
    interior: PLASTER,
  },
  {
    id: "white_cottage",
    label: "Nhà trắng đồng quê",
    price: scaled(13000),
    w: 4,
    h: 3,
    doorX: 40,
    color: 0xeef0e4,
    roof: 0xd9d2dc,
    ...picture("white_cottage", 157, 195, -6.5, 12),
    room: { width: 1800, height: 1200 },
    interior: WALLPAPER,
  },
  {
    id: "forest_cabin",
    label: "Nhà gỗ trong rừng",
    price: scaled(16000),
    w: 7,
    h: 3,
    doorX: 120,
    color: 0x5c2f28,
    roof: 0x4a1620,
    ...picture("forest_cabin", 298, 233, -1, 7),
    room: { width: 1960, height: 1280 },
    interior: WOOD,
  },
  {
    id: "windmill",
    label: "Nhà cối xay gió",
    price: scaled(20000),
    w: 4,
    h: 3,
    doorX: 80,
    color: 0x9c5a2c,
    roof: 0x4a4658,
    ...picture("windmill", 148, 327, 0, 7),
    room: { width: 2120, height: 1400 },
    interior: WOOD,
  },
  {
    id: "timber_house",
    label: "Nhà khung gỗ hai tầng",
    price: scaled(25000),
    w: 8,
    h: 4,
    doorX: 160,
    color: 0xcfc8b6,
    roof: 0x8a4048,
    ...picture("timber_house", 332, 327, 0, 7),
    room: { width: 2280, height: 1480 },
    interior: PLASTER,
  },
  {
    id: "barn",
    label: "Trang trại mái vòm",
    price: scaled(30000),
    w: 8,
    h: 5,
    doorX: 140,
    color: 0xa83c34,
    roof: 0x4a4658,
    ...picture("barn", 322, 361, 1, 9),
    room: { width: 2440, height: 1600 },
    interior: WOOD,
  },
  {
    id: "manor",
    label: "Dinh thự ngói đỏ",
    price: scaled(40000),
    w: 10,
    h: 4,
    doorX: 200,
    color: 0x9aa070,
    roof: 0xb5603c,
    ...picture("manor", 396, 271, 0, 7),
    room: { width: 2600, height: 1680 },
    interior: WALLPAPER,
  },
  {
    id: "castle",
    label: "Lâu đài",
    price: scaled(50000),
    w: 12,
    h: 6,
    doorX: 240,
    color: 0x98a2b0,
    roof: 0xa8683a,
    ...picture("castle", 492, 455, 0, 7),
    room: { width: 2800, height: 1800 },
    interior: STONE,
  },
];

export const housesForSale = (): HouseDef[] => HOUSES.filter((h) => !h.retired);
export const getHouse = (id: string | undefined): HouseDef | undefined => (id ? HOUSES.find((h) => h.id === id) : undefined);

/**
 * Selling a house refunds the same share as anything else built in the yard, of what its owner paid (see housePaid):
 * a later change of the catalog price or PRICE_SCALE never changes what an owned house is worth.
 */
export const houseRefund = (def: HouseDef, paid = def.price) => Math.floor(paid * BUILD_REFUND_RATE);
/** Wallet change of swapping `from` (bought for `paid`) for `to`: negative = pay that much, positive = get it back. */
export const houseSwapAmount = (from: HouseDef, to: HouseDef, paid = from.price) => houseRefund(from, paid) - to.price;

// ---------------------------------------------------------------- The placed house

/** A house standing in the yard (also its save format). `cx`, `cy` = the footprint's top-left yard cell. */
export interface PlacedHouse {
  kind: string;
  cx: number;
  cy: number;
  /** Price it was bought for (missing in a save = the catalog price, see housePaid). */
  paid?: number;
}

/** ShopSave.houses: a house beyond the first, with its slot (1..MAX_HOUSES - 1). */
export interface SavedHouse extends PlacedHouse {
  slot: number;
}

/** One house as the rules accept it: a synced row (kind "" = none), a save, or nothing. */
export type HouseLike = Readonly<PlacedHouse> | undefined | null;

/** Every house of a yard, by slot: the synced state.houses, or SharedShop's. */
export interface HouseSet {
  /** Index = slot; kind "" or undefined = no house there. */
  readonly list: Iterable<HouseLike>;
  /** Each slot has its own full-size room. False = only slot 0 can be entered, and its room is the small HOUSE box. */
  readonly rooms: boolean;
  /** Partition walls and doors in the full-size rooms: houseWallKey -> kind (see houseWalls.ts). */
  readonly walls?: TileGetter & { entries(): Iterable<[string, string]> };
}

/** What the rules accept as "the houses of this yard": all of them, or the only one (slot 0, small room). */
export type HousesLike = HouseLike | HouseSet;

const isHouseSet = (houses: HousesLike): houses is HouseSet => !!houses && "list" in houses;

/** The houses by slot, `undefined` where there is none. Shorter than MAX_HOUSES when the last slots are empty. */
export function houseList(houses: HousesLike): (Readonly<PlacedHouse> | undefined)[] {
  const list = isHouseSet(houses) ? [...houses.list] : [houses];
  return list.map((h) => (h && getHouse(h.kind) ? h : undefined));
}

/** The partition walls in the full-size rooms; undefined = none anywhere. */
export const houseWallsOf = (houses: HousesLike): HouseSet["walls"] => (isHouseSet(houses) && houses.rooms ? houses.walls : undefined);

/** The houses of a room's state: state.houses, or state.house from a server with one house. */
export const housesOf = (state: { house?: HouseLike; houses?: HouseSet & { enabled: boolean } }): HousesLike =>
  state.houses?.enabled ? state.houses : state.house;

/** The first slot without a house (what "buy" should fill); undefined = MAX_HOUSES houses already. */
export function freeHouseSlot(houses: HousesLike): number | undefined {
  const list = houseList(houses);
  for (let slot = 0; slot < MAX_HOUSES; slot++) if (!list[slot]) return slot;
  return undefined;
}

/** The house's catalog entry; undefined = no house here (also for state from a server without houses). */
export const houseDefOf = (house: HouseLike) => getHouse(house?.kind);

/** A price that can be trusted from a save: a finite, non-negative number (whole dollars). */
export const parseHousePaid = (paid: unknown): number | undefined =>
  typeof paid === "number" && Number.isFinite(paid) && paid >= 0 ? Math.floor(paid) : undefined;

/** What the owner paid for this house; the catalog price when that isn't known. 0 = no house. */
export const housePaid = (house: HouseLike): number => {
  const def = houseDefOf(house);
  return def ? parseHousePaid(house?.paid) ?? def.price : 0;
};

/** World box of the footprint: blocks movement. */
export function houseRect(house: HouseLike): Rect | undefined {
  const def = houseDefOf(house);
  if (!house || !def) return undefined;
  const { left, top } = cellRect(house.cx, house.cy);
  return { left, top, right: left + def.w * BUILD_TILE, bottom: top + def.h * BUILD_TILE };
}

/** The footprints of all houses. */
export const houseRects = (houses: HousesLike): Rect[] => houseList(houses).flatMap((h) => houseRect(h) ?? []);

/** The houses as boxes that pets living at `home` walk around, in px from there (PetBounds.walls). */
export function houseWalls(houses: HousesLike, home: { x: number; y: number }): PetRect[] | undefined {
  const rects = houseRects(houses);
  return rects.length ? rects.map((r) => ({ x: r.left - home.x, y: r.top - home.y, w: r.right - r.left, h: r.bottom - r.top })) : undefined;
}

// ---------------------------------------------------------------- Rooms inside

/** The room of a house (world px). Its back wall is the strip of HOUSE_WALL_BOTTOM px at the top. */
export interface HouseRoom {
  slot: number;
  x: number;
  y: number;
  width: number;
  height: number;
  /** The doormat to the yard, at the bottom centre. */
  exit: Rect;
  /** Where somebody coming in appears. */
  entry: { x: number; y: number };
}

function roomBox(slot: number, x: number, y: number, width: number, height: number): HouseRoom {
  const [middle, bottom] = [x + width / 2, y + height];
  return { slot, x, y, width, height, exit: { left: middle - 40, top: bottom - 24, right: middle + 40, bottom }, entry: { x: middle, y: bottom - 70 } };
}

/** The room versions with one house know (HouseSet.rooms false): the HOUSE box. */
export const SMALL_HOUSE_ROOM: HouseRoom = roomBox(0, HOUSE.x, HOUSE.y, HOUSE.width, HOUSE.height);

/** The room of the house `kind` in `slot`; without a known kind the biggest one (furniture kept for the next house). */
export function houseRoom(slot: number, kind?: string): HouseRoom {
  const { width, height } = getHouse(kind)?.room ?? { width: HOUSE_ROOMS.maxWidth, height: HOUSE_ROOMS.maxHeight };
  return roomBox(slot, HOUSE_ROOMS.x + slot * HOUSE_ROOMS.stride, HOUSE_ROOMS.y, width, height);
}

const isSmallRoom = (p: { x: number; y: number }) => p.x < HOUSE_ROOMS.x - HOUSE_ROOMS.stride / 2;

/** The room a position is in; undefined = not in a house. */
export function houseRoomAt(p: { x: number; y: number }, houses: HousesLike): HouseRoom | undefined {
  const slot = houseSlotAt(p);
  if (slot === undefined) return undefined;
  return isSmallRoom(p) ? SMALL_HOUSE_ROOM : houseRoom(slot, houseList(houses)[slot]?.kind);
}

/** The same spot of the first house, counted from the room's top-left corner, in its full-size room / in the small one. */
export const fromSmallRoom = <P extends { x: number; y: number }>(p: P): P =>
  areaOf(p) === "house" && isSmallRoom(p) ? { ...p, x: p.x - HOUSE.x + HOUSE_ROOMS.x, y: p.y - HOUSE.y + HOUSE_ROOMS.y } : p;
export const toSmallRoom = <P extends { x: number; y: number }>(p: P): P =>
  houseSlotAt(p) === 0 && !isSmallRoom(p) ? { ...p, x: p.x - HOUSE_ROOMS.x + HOUSE.x, y: p.y - HOUSE_ROOMS.y + HOUSE.y } : p;

/** Can somebody at `p` stay there when the room around them becomes `room`? Not outside of it, nor on its doormat (they would walk out). */
export const canStayInRoom = (p: { x: number; y: number }, room: HouseRoom): boolean =>
  inRect(p, { left: room.x, top: room.y, right: room.x + room.width, bottom: room.y + room.height }) && !inRect(p, room.exit);

/**
 * Saves keep the first house's furniture where versions with one house put it: counted from the HOUSE box, also when it
 * reaches past that box. Nothing else is ever saved between there and the rooms.
 */
export const fromSavedSpot = <P extends { x: number; y: number }>(p: P): P =>
  p.x >= HOUSE.x - 200 && isSmallRoom(p) ? { ...p, x: p.x - HOUSE.x + HOUSE_ROOMS.x, y: p.y - HOUSE.y + HOUSE_ROOMS.y } : p;
export const toSavedSpot = toSmallRoom;

/** Where furniture goes in a room: standing pieces on the floor, wall pieces on the back wall. */
export function houseRoomBoxes({ x, y, width, height }: Pick<HouseRoom, "x" | "y" | "width" | "height">) {
  return {
    floor: { minX: x, minY: y + HOUSE_WALL_BOTTOM, maxX: x + width, maxY: y + height },
    // Lower than the shop's wall: the whole height counts, and the tallest plants (96 px) hang a little over the skirting.
    wall: { minX: x, minY: y, maxX: x + width, maxY: y + HOUSE_WALL_BOTTOM + 10 },
  };
}

/** The furniture of `slot` that would not fit (whole) in the room of the house `kind`. */
export function furnitureOutside(pieces: Iterable<PlacedDecoration>, slot: number, kind: string): { piece: PlacedDecoration; def: DecorationDef }[] {
  const room = houseRoom(slot, kind);
  const boxes = houseRoomBoxes(room);
  const outside: { piece: PlacedDecoration; def: DecorationDef }[] = [];
  for (const piece of pieces) {
    const def = getDecorationDef(piece.kind);
    if (!def || houseSlotAt(piece) !== slot) continue;
    const { x, y } = fromSmallRoom({ x: piece.x, y: piece.y });
    const box = def.layer === "wall" ? boxes.wall : boxes.floor;
    // A piece that grew since it was placed counts with its old size, as when a save is loaded.
    const { width, height } = def.savedSize ?? footprintOf(def, piece.rotation ?? 0);
    if (x + width / 2 > box.maxX || y + height / 2 > box.maxY) outside.push({ piece, def });
  }
  return outside;
}

/** Where somebody at `p` should be instead when walls shut them in there: the nearest spot with a way out. undefined = they are fine. */
export function houseWayOut(p: { x: number; y: number }, houses: HousesLike, radius: number): { x: number; y: number } | undefined {
  const walls = houseWallsOf(houses);
  const room = walls && houseRoomAt(p, houses);
  if (!room || room === SMALL_HOUSE_ROOM || ![...walls.entries()].some(([key]) => key.startsWith(`${room.slot}:`))) return undefined;
  const reach = houseReach(walls, room, radius);
  return reach.reaches(p) ? undefined : reach.nearest(p);
}

/** Drawing without a picture: how far the roof rises above the footprint, and its eaves (px). */
export const HOUSE_ROOF_RISE = 34;
export const HOUSE_EAVES = 8;

/** What `def` covers on screen when its footprint is `rect` (its picture is taller than the footprint). */
export function housePictureBox(def: HouseDef, rect: Rect): Rect {
  const img = def.image;
  if (!img) return { left: rect.left - HOUSE_EAVES, right: rect.right + HOUSE_EAVES, top: rect.top - HOUSE_ROOF_RISE, bottom: rect.bottom };
  const x = (rect.left + rect.right) / 2 + (img.dx ?? 0);
  const bottom = rect.bottom + (img.dy ?? 0);
  return { left: x - img.width / 2, right: x + img.width / 2, top: bottom - img.height, bottom };
}

/** The same for the house standing in the yard; undefined = no house. */
export function houseBox(house: HouseLike): Rect | undefined {
  const def = houseDefOf(house);
  const rect = houseRect(house);
  return def && rect ? housePictureBox(def, rect) : undefined;
}

/** The doormat: half its width and its depth (px), like the other buildings' mats. */
const MAT_HALF = 26;
const MAT_DEPTH = 28;
/** Somebody coming out appears this far below the front wall (past the mat, so they don't walk back in). */
const HOUSE_SPAWN_DY = 60;
/** Rows of cells in front of the door that stay free: the mat and the point where people come out. */
export const HOUSE_FRONT_ROWS = 2;

/** The house's door: the mat outside and the exit inside `room` (default: the small room). undefined = no house. */
export function houseDoor(house: HouseLike, room: HouseRoom = SMALL_HOUSE_ROOM): DoorDef | undefined {
  const rect = houseRect(house);
  const def = houseDefOf(house);
  if (!rect || !def) return undefined;
  const x = rect.left + def.doorX;
  return {
    inside: "house",
    enter: { left: x - MAT_HALF, top: rect.bottom, right: x + MAT_HALF, bottom: rect.bottom + MAT_DEPTH },
    exit: room.exit,
    insideSpawn: room.entry,
    outsideSpawn: { x, y: rect.bottom + HOUSE_SPAWN_DY },
    house: room.slot,
  };
}

/**
 * Every door right now, for doorAt(p, margin, doorsWith(housesOf(state), livestock)). While HouseSet.rooms is false only
 * the first house opens. `livestock` = both the server and this player's client know the livestock farm (see
 * JoinOptions.livestock).
 */
export function doorsWith(houses: HousesLike, livestock = false): readonly DoorDef[] {
  const list = houseList(houses);
  const own = isHouseSet(houses) && houses.rooms ? list.map((h, slot) => houseDoor(h, houseRoom(slot, h?.kind))) : [houseDoor(list[0])];
  const doors = own.filter((d) => d !== undefined);
  if (!doors.length && !livestock) return DOORS;
  return [...DOORS, ...(livestock ? [LIVESTOCK_DOOR] : []), ...doors];
}

/** Yard cells under the footprint: nothing else stands there, floors included. */
export function houseCells(house: HouseLike): { cx: number; cy: number }[] {
  const def = houseDefOf(house);
  if (!house || !def) return [];
  const cells: { cx: number; cy: number }[] = [];
  // Counted from 0: `cx++` never ends on a huge coordinate (2 ** 53 + 1 === 2 ** 53).
  for (let r = 0; r < def.h; r++) for (let c = 0; c < def.w; c++) cells.push({ cx: house.cx + c, cy: house.cy + r });
  return cells;
}

/** Yard cells of the doormat and the way out (one column, or two when the door is on a grid line): floors only. */
export function houseFrontCells(house: HouseLike): { cx: number; cy: number }[] {
  const def = houseDefOf(house);
  if (!house || !def) return [];
  const half = BUILD_TILE / 2;
  const c0 = Math.floor((def.doorX - half) / BUILD_TILE);
  const c1 = Math.ceil((def.doorX + half) / BUILD_TILE) - 1;
  const cells: { cx: number; cy: number }[] = [];
  for (let r = 0; r < HOUSE_FRONT_ROWS; r++) for (let c = c0; c <= c1; c++) cells.push({ cx: house.cx + c, cy: house.cy + def.h + r });
  return cells;
}

/** Does a house keep this cell's layer from being built on? (Use next to planCellChange / planTileMove; erasing is always fine.) */
export function houseBlocksTile(houses: HousesLike, cx: number, cy: number, layer: TileLayer): boolean {
  const at = (c: { cx: number; cy: number }) => c.cx === cx && c.cy === cy;
  return houseList(houses).some((h) => houseCells(h).some(at) || (layer === "structure" && houseFrontCells(h).some(at)));
}

// ---------------------------------------------------------------- Placing

/** Grid step (world px) of the yard walk check: divides BUILD_TILE, so a one-cell doorway has a sample in its middle. */
const YARD_PATH_STEP = 4;
/** The check covers the yard and this strip of the street, which is always open below the garden's gate. */
const STREET_STRIP = 80;

/**
 * Where a player (circle of `radius`) can walk in the yard from the tea shop's door, with these tiles and these houses.
 * Returns a test for positions; the street beyond the strip always counts as reachable.
 */
export function yardReach(tiles: TileGetter, houses: HousesLike, radius: number): (p: { x: number; y: number }) => boolean {
  const step = YARD_PATH_STEP;
  const x0 = YARD.x - STREET_STRIP;
  const y0 = YARD.y;
  const cols = (YARD.width + STREET_STRIP) / step + 1;
  const rows = YARD.height / step + 1;
  const FREE = 0;
  const BLOCKED = 1;
  const SEEN = 2;
  const grid = new Uint8Array(cols * rows);
  const block = (r: Rect) => {
    const c0 = Math.max(0, Math.ceil((r.left - radius - x0) / step));
    const c1 = Math.min(cols - 1, Math.floor((r.right + radius - x0) / step));
    const r0 = Math.max(0, Math.ceil((r.top - radius - y0) / step));
    const r1 = Math.min(rows - 1, Math.floor((r.bottom + radius - y0) / step));
    for (let row = r0; row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        const x = x0 + col * step;
        const y = y0 + row * step;
        const dx = x - Math.max(r.left, Math.min(x, r.right));
        const dy = y - Math.max(r.top, Math.min(y, r.bottom));
        if (Math.hypot(dx, dy) < radius) grid[row * cols + col] = BLOCKED;
      }
    }
  };
  // The yard's edges (the outermost samples are blocked, so the flood never leaves the array).
  const edge = Math.ceil(radius / step);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      if (row < edge || row >= rows - edge || col === 0 || col >= cols - edge) grid[row * cols + col] = BLOCKED;
    }
  }
  block(SHOP_BUILDING);
  block(FARM_GATE);
  houseRects(houses).forEach(block);
  for (let cy = 0; cy < YARD_ROWS; cy++) for (let cx = 0; cx < YARD_COLS; cx++) for (const r of blockingRects(tiles, cx, cy)) block(r);

  const start = Math.round((YARD_SPAWN.y - y0) / step) * cols + Math.round((YARD_SPAWN.x - x0) / step);
  const queue: number[] = [];
  const visit = (i: number) => {
    if (grid[i] !== FREE) return;
    grid[i] = SEEN;
    queue.push(i);
  };
  visit(start);
  while (queue.length) {
    const i = queue.pop()!;
    visit(i - 1);
    visit(i + 1);
    visit(i - cols);
    visit(i + cols);
  }
  return ({ x, y }) => {
    if (x < x0 + step) return true;
    // Any of the four samples around the point.
    const col = Math.floor((x - x0) / step);
    const row = Math.floor((y - y0) / step);
    for (const r of [row, row + 1]) {
      for (const c of [col, col + 1]) if (r >= 0 && c >= 0 && r < rows && c < cols && grid[r * cols + c] === SEEN) return true;
    }
    return false;
  };
}

/** With this reach (see yardReach), can people get to the door's mat and from where they come out? */
const reachesDoor = (reach: ReturnType<typeof yardReach>, door: DoorDef, radius: number): boolean =>
  reach(door.outsideSpawn) && reach({ x: door.outsideSpawn.x, y: door.enter.top + radius + 2 });

/**
 * Can people walk from the tea shop to the house's doormat, and from where they come out? True without a house.
 * `others` = the yard's other houses, which stand in the way.
 */
export function isHouseDoorReachable(tiles: TileGetter, house: HouseLike, radius: number, others?: HousesLike): boolean {
  const door = houseDoor(house);
  return !door || reachesDoor(yardReach(tiles, { list: [house, ...houseList(others)], rooms: true }, radius), door, radius);
}

/** The same for every house at once, by slot. */
export function houseDoorsReachable(tiles: TileGetter, houses: HousesLike, radius: number): boolean[] {
  const reach = yardReach(tiles, houses, radius);
  return houseList(houses).map((h) => {
    const door = houseDoor(h);
    return !door || reachesDoor(reach, door, radius);
  });
}

/** The yard as the placement rules see it. */
export interface HouseSite {
  tiles: TileGetter;
  /** Where players stand (any area; only the ones in the yard matter). */
  people: Iterable<{ x: number; y: number }>;
  /** PLAYER_RADIUS. */
  radius: number;
  /** The yard's houses as they stand now: housesOf(state). */
  house?: HousesLike;
  /** Slot of the house being placed: the one there now is ignored as an obstacle, since it gets replaced. Default 0. */
  slot?: number;
}

/** Do these cells of two houses overlap? */
function cellsOverlap(a: { cx: number; cy: number }[], b: { cx: number; cy: number }[]): boolean {
  if (!a.length || !b.length) return false;
  // Both lists fill a rectangle, first cell top left and last one bottom right.
  const [a0, a1, b0, b1] = [a[0], a[a.length - 1], b[0], b[b.length - 1]];
  return a0.cx <= b1.cx && b0.cx <= a1.cx && a0.cy <= b1.cy && b0.cy <= a1.cy;
}

/** Why `house` can't stand next to the yard's `others`: on one of them, or on the ground a door needs. */
export function houseNeighbourError(house: PlacedHouse, others: HousesLike): string | undefined {
  const [cells, front] = [houseCells(house), houseFrontCells(house)];
  const list = houseList(others);
  if (list.some((h) => cellsOverlap(cells, houseCells(h)))) return "Chỗ này đã có nhà khác";
  if (list.some((h) => cellsOverlap(cells, houseFrontCells(h)))) return "Hãy chừa lối trước cửa nhà bên cạnh";
  return list.some((h) => cellsOverlap(front, houseCells(h))) ? "Trước cửa nhà đang có nhà khác chắn" : undefined;
}

/** Inside the build grid, off the shop's lot, with room for the doormat? (Needs no knowledge of the yard: saves use it too.) */
export function houseFitsGrid(house: PlacedHouse): boolean {
  const { cx, cy } = house;
  if (!houseDefOf(house) || !Number.isInteger(cx) || !Number.isInteger(cy)) return false;
  if (cx < 0 || cy < 0 || cx >= YARD_COLS || cy >= YARD_ROWS) return false; // before any cell is listed
  return [...houseCells(house), ...houseFrontCells(house)].every(({ cx, cy }) => !isFarmCell(cx, cy) && canBuildCell(cx, cy));
}

/** Is the ground clear: nothing built under the footprint, no structure in front of the door? */
export function houseGroundError(house: PlacedHouse, tiles: TileGetter): string | undefined {
  const has = (layer: TileLayer) => (c: { cx: number; cy: number }) => !!tiles.get(tileKey(c.cx, c.cy, layer));
  const cells = houseCells(house);
  if (cells.some(has("structure")) || cells.some(has("floor"))) return "Chỗ này đã có đồ xây, hãy dọn trước";
  return houseFrontCells(house).some(has("structure")) ? "Trước cửa nhà đang có đồ chắn" : undefined;
}

/** Relocating a saved house walks the yard at most this many times (each check takes a few ms). */
const RELOCATE_MAX_CHECKS = 20;

/**
 * Where a saved house stands now: its own cell while that is still legal, else the nearest free one (its footprint may
 * have changed since the save) that people can walk to. A house on free ground that nobody can reach stays when there is
 * no better spot: the walls around it can be taken down. `others` = the yard's other houses. undefined =
 * the yard has no room for it.
 */
export function restoreHouseSpot(house: PlacedHouse, tiles: TileGetter, radius: number, others?: HousesLike): PlacedHouse | undefined {
  const free = (h: PlacedHouse) => houseFitsGrid(h) && !houseGroundError(h, tiles) && !houseNeighbourError(h, others);
  const stays = free(house);
  if (stays && isHouseDoorReachable(tiles, house, radius, others)) return house;
  const spots: PlacedHouse[] = [];
  for (let cy = 0; cy < YARD_ROWS; cy++) for (let cx = 0; cx < YARD_COLS; cx++) spots.push({ ...house, cx, cy });
  const away = (h: PlacedHouse) => Math.hypot(h.cx - house.cx, h.cy - house.cy);
  spots.sort((a, b) => away(a) - away(b));
  // Where nobody gets even without this house needs no check of its own (every spot in a walled-off part of the yard).
  const open = yardReach(tiles, others, radius);
  let checks = 0;
  for (const spot of spots) {
    if (!free(spot) || !reachesDoor(open, houseDoor(spot)!, radius)) continue;
    if (isHouseDoorReachable(tiles, spot, radius, others)) return spot;
    if (++checks >= RELOCATE_MAX_CHECKS) break;
  }
  return stays ? house : undefined;
}

/** Why `house` can't stand there (player-facing text), or undefined when it can. Client preview and server check. */
export function housePlaceError(house: PlacedHouse, site: HouseSite): string | undefined {
  if (!houseDefOf(house)) return "Không có kiểu nhà này";
  if (!houseFitsGrid(house)) return "Nhà phải nằm trong sân và chừa lối trước cửa";
  const { tiles, radius } = site;
  const slot = site.slot ?? 0;
  const others = houseList(site.house);
  others[slot] = undefined;
  const taken = houseGroundError(house, tiles) ?? houseNeighbourError(house, { list: others, rooms: true });
  if (taken) return taken;
  const rect = houseRect(house)!;
  const people = [...site.people].filter(isInYard);
  if (people.some((p) => inRect(p, rect, radius))) return "Có người đang đứng ở đó";
  const door = houseDoor(house)!;
  // On the new doormat they would walk straight in.
  if (people.some((p) => inRect(p, door.enter, radius))) return "Có người đang đứng ngay trước cửa";
  const after = [...others];
  after[slot] = house;
  const reach = yardReach(tiles, { list: after, rooms: true }, radius);
  if (!reachesDoor(reach, door, radius)) return "Không có lối đi tới cửa nhà";
  const cutOff = people.filter((p) => !reach(p));
  const closed = others.flatMap((h) => houseDoor(h) ?? []).filter((d) => !reachesDoor(reach, d, radius));
  if (cutOff.length || closed.length) {
    // Whoever and whatever was already shut in (behind the owner's walls) doesn't count.
    const before = yardReach(tiles, site.house, radius);
    if (cutOff.some(before)) return "Nhà sẽ chặn mất lối đi của người trong sân";
    if (closed.some((d) => reachesDoor(before, d, radius))) return "Nhà sẽ chặn mất lối vào nhà khác";
  }
  return undefined;
}

/** Where to try a swap first: the new house with its door as close as possible to the old one's, same front line. */
export function houseSwapSpot(from: PlacedHouse, kind: string): PlacedHouse {
  const old = getHouse(from.kind);
  const def = getHouse(kind);
  if (!old || !def) return { ...from, kind };
  return { kind, cx: from.cx + Math.round((old.doorX - def.doorX) / BUILD_TILE), cy: from.cy + old.h - def.h };
}

// ---------------------------------------------------------------- Actions (Messages.HouseAction)

/**
 * What the host can do with their houses. `slot` = which one; missing = 0, the only one older clients know (older
 * servers ignore it). `buy` names the empty slot it fills (freeHouseSlot), so a repeated message never buys twice.
 * `from` = the kind the player saw when they confirmed: a repeated or late message about a house that is no longer there
 * is refused instead of paying or refunding twice.
 */
export type HouseAction =
  | { action: "buy"; kind: string; cx: number; cy: number; slot?: number }
  | { action: "move"; cx: number; cy: number; slot?: number }
  | { action: "swap"; from: string; kind: string; cx: number; cy: number; slot?: number }
  | { action: "sell"; from: string; slot?: number };

/** ServerEvents.HouseResult: the answer to every HouseAction, sent to its sender only. */
export interface HouseResultEvent {
  action: HouseAction["action"];
  ok: boolean;
  /** Player-facing text when it was refused. */
  reason?: string;
  /** Wallet change, sold furniture included: negative = paid, positive = refunded, 0 when refused or moved. */
  amount: number;
  /** The slot of the action, when it named one. */
  slot?: number;
  /** Furniture the new house had no room for: how many pieces were sold and for how much (part of `amount`). */
  furniture?: { count: number; refund: number };
  /** The same for its partition walls and doors. */
  walls?: { count: number; refund: number };
}

/** Narrow an untrusted message payload; undefined = not a house action. */
export function parseHouseAction(payload: unknown): HouseAction | undefined {
  if (!payload || typeof payload !== "object") return undefined;
  const { action, kind, from, cx, cy, slot } = payload as Record<string, unknown>;
  if (slot !== undefined && !Number.isInteger(slot)) return undefined;
  const at = slot === undefined ? {} : { slot: slot as number };
  const cell = Number.isInteger(cx) && Number.isInteger(cy) ? { cx: cx as number, cy: cy as number } : undefined;
  switch (action) {
    case "buy":
      return cell && typeof kind === "string" ? { action, kind, ...cell, ...at } : undefined;
    case "move":
      return cell ? { action, ...cell, ...at } : undefined;
    case "swap":
      return cell && typeof kind === "string" && typeof from === "string" ? { action, from, kind, ...cell, ...at } : undefined;
    case "sell":
      return typeof from === "string" ? { action, from, ...at } : undefined;
    default:
      return undefined;
  }
}

/** The outcome of a house action, or why not. */
export type HousePlan =
  | {
      ok: true;
      slot: number;
      /** The slot's house afterwards (undefined = none). */
      house: PlacedHouse | undefined;
      /** Wallet change, `furniture.refund` and `walls.refund` included. */
      amount: number;
      /** Pieces the room of the new house can't hold: sold by the usual rule (refundFor). */
      furniture: { ids: string[]; refund: number };
      /** Partition walls that can't stand in the new room (houseWallKey): sold like erased ones. */
      walls: { keys: string[]; refund: number };
    }
  | { ok: false; reason: string };

/** Everything about a house action except who is asking. Client preview and server check. `pieces` = the furniture. */
export function planHouseAction(act: HouseAction, site: HouseSite & { money: number; pieces?: Iterable<PlacedDecoration> }): HousePlan {
  const refuse = (reason: string): HousePlan => ({ ok: false, reason });
  const slot = act.slot ?? 0;
  const known = slot >= 0 && slot < MAX_HOUSES;
  const own = known ? houseList(site.house)[slot] : undefined;
  const current = houseDefOf(own);
  if (act.action === "buy") {
    if (freeHouseSlot(site.house) === undefined) return refuse(`Mỗi sân chỉ có tối đa ${MAX_HOUSES} nhà`);
    if (current) return refuse(act.slot === undefined ? "Mỗi sân chỉ có một nhà, hãy đổi hoặc bán nhà đang có" : "Nhà đã thay đổi, hãy thử lại");
    if (!known) return refuse("Không có chỗ cho nhà này");
  } else if (!current || !own) {
    return refuse("Sân này chưa có nhà");
  } else if ((act.action === "swap" || act.action === "sell") && act.from !== current.id) {
    return refuse("Nhà đã thay đổi, hãy thử lại");
  }
  const nothing = { ids: [], refund: 0 };
  const noWalls = { keys: [], refund: 0 };
  if (act.action === "sell") return { ok: true, slot, house: undefined, amount: houseRefund(current!, housePaid(own)), furniture: nothing, walls: noWalls };

  const target = act.action === "move" ? current! : getHouse(act.kind);
  if (!target || (target.retired && act.action !== "move")) return refuse("Không có kiểu nhà này");
  if (act.action === "swap" && target === current) return refuse("Bạn đang có nhà này rồi");
  const sold = act.action === "move" ? [] : furnitureOutside(site.pieces ?? [], slot, target.id);
  const furniture = sold.length ? { ids: sold.map(({ piece }) => piece.id), refund: sold.reduce((sum, { def }) => sum + refundFor(def), 0) } : nothing;
  const trade = act.action === "move" ? 0 : act.action === "buy" ? -target.price : houseSwapAmount(current!, target, housePaid(own));
  const standing = act.action === "move" ? undefined : houseWallsOf(site.house);
  const down = standing ? houseWallsOutside(standing.entries(), houseRoom(slot, target.id)) : [];
  const walls = down.length ? { keys: down.map(({ key }) => key), refund: down.reduce((sum, { def }) => sum + houseWallRefund(def), 0) } : noWalls;
  const amount = trade + furniture.refund + walls.refund;
  if (site.money + amount < 0) return refuse(`Không đủ tiền (cần ${formatMoneyFull(-amount)})`);
  // Moving keeps what was paid (also "unknown"); a bought or swapped-in house cost its full price (the old one was sold).
  const paid = act.action === "move" ? own?.paid : target.price;
  const house: PlacedHouse = { kind: target.id, cx: act.cx, cy: act.cy, ...(paid === undefined ? {} : { paid }) };
  const reason = housePlaceError(house, { ...site, slot });
  return reason ? refuse(reason) : { ok: true, slot, house, amount, furniture, walls };
}
