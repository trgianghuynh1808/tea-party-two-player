// The player's own house: one per yard, bought by the host, placed on the yard's build grid. The catalog is data:
// adding, changing or retiring a house never needs a change to the rules below. Inside is the "house" area (HOUSE in
// world.ts), one room shared by every kind; only its floor / wall look differs. Its furniture is ordinary decorations
// standing in the HOUSE box, so it stays in the save when the house is moved, swapped or sold.

import type { PetRect } from "./pets";
import { formatMoneyFull } from "./money";
import { scaled } from "./pricing";
import {
  BUILD_REFUND_RATE,
  BUILD_TILE,
  DOORS,
  FARM_GATE,
  LIVESTOCK_DOOR,
  HOUSE_ENTRY_SPAWN,
  HOUSE_EXIT_ZONE,
  SHOP_BUILDING,
  YARD,
  YARD_COLS,
  YARD_ROWS,
  YARD_SPAWN,
  blockingRects,
  canBuildCell,
  cellRect,
  inRect,
  isFarmCell,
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
  /** Floor picture, HOUSE.width x (HOUSE.height - HOUSE_WALL_BOTTOM) world px (the room below the back wall). */
  floorImage?: string;
  /** Back wall picture with its windows, HOUSE.width x HOUSE_WALL_BOTTOM world px. */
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

/** What the rules accept as "the house of this yard": the synced state.house (kind "" = none), a save, or nothing. */
export type HouseLike = Readonly<PlacedHouse> | undefined | null;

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

/** The house as a box that pets living at `home` walk around, in px from there (PetBounds.walls). */
export function houseWalls(house: HouseLike, home: { x: number; y: number }): PetRect[] | undefined {
  const r = houseRect(house);
  return r && [{ x: r.left - home.x, y: r.top - home.y, w: r.right - r.left, h: r.bottom - r.top }];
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

/** The house's door: the mat outside and the exit inside. undefined = no house. */
export function houseDoor(house: HouseLike): DoorDef | undefined {
  const rect = houseRect(house);
  const def = houseDefOf(house);
  if (!rect || !def) return undefined;
  const x = rect.left + def.doorX;
  return {
    inside: "house",
    enter: { left: x - MAT_HALF, top: rect.bottom, right: x + MAT_HALF, bottom: rect.bottom + MAT_DEPTH },
    exit: HOUSE_EXIT_ZONE,
    insideSpawn: HOUSE_ENTRY_SPAWN,
    outsideSpawn: { x, y: rect.bottom + HOUSE_SPAWN_DY },
  };
}

/**
 * Every door right now, for doorAt(p, margin, doorsWith(state.house, livestock)). `livestock` = both the server and this
 * player's client know the livestock farm (see JoinOptions.livestock).
 */
export function doorsWith(house: HouseLike, livestock = false): readonly DoorDef[] {
  const door = houseDoor(house);
  if (!door && !livestock) return DOORS;
  return [...DOORS, ...(livestock ? [LIVESTOCK_DOOR] : []), ...(door ? [door] : [])];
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

/** Does the house keep this cell's layer from being built on? (Use next to planCellChange / planTileMove; erasing is always fine.) */
export function houseBlocksTile(house: HouseLike, cx: number, cy: number, layer: TileLayer): boolean {
  const at = (c: { cx: number; cy: number }) => c.cx === cx && c.cy === cy;
  return houseCells(house).some(at) || (layer === "structure" && houseFrontCells(house).some(at));
}

// ---------------------------------------------------------------- Placing

/** Grid step (world px) of the yard walk check: divides BUILD_TILE, so a one-cell doorway has a sample in its middle. */
const YARD_PATH_STEP = 4;
/** The check covers the yard and this strip of the street, which is always open below the garden's gate. */
const STREET_STRIP = 80;

/**
 * Where a player (circle of `radius`) can walk in the yard from the tea shop's door, with these tiles and this house.
 * Returns a test for positions; the street beyond the strip always counts as reachable.
 */
export function yardReach(tiles: TileGetter, house: HouseLike, radius: number): (p: { x: number; y: number }) => boolean {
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
  const own = houseRect(house);
  if (own) block(own);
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

/** Can people walk from the tea shop to the house's doormat, and from where they come out? True without a house. */
export function isHouseDoorReachable(tiles: TileGetter, house: HouseLike, radius: number): boolean {
  const door = houseDoor(house);
  return !door || reachesDoor(yardReach(tiles, house, radius), door, radius);
}

/** The yard as the placement rules see it. */
export interface HouseSite {
  tiles: TileGetter;
  /** Where players stand (any area; only the ones in the yard matter). */
  people: Iterable<{ x: number; y: number }>;
  /** PLAYER_RADIUS. */
  radius: number;
  /** The yard's current house: ignored as an obstacle, since the placed one replaces it. */
  house?: HouseLike;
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
 * no better spot: the walls around it can be taken down. undefined = the yard has no room for it.
 */
export function restoreHouseSpot(house: PlacedHouse, tiles: TileGetter, radius: number): PlacedHouse | undefined {
  const free = (h: PlacedHouse) => houseFitsGrid(h) && !houseGroundError(h, tiles);
  const stays = free(house);
  if (stays && isHouseDoorReachable(tiles, house, radius)) return house;
  const spots: PlacedHouse[] = [];
  for (let cy = 0; cy < YARD_ROWS; cy++) for (let cx = 0; cx < YARD_COLS; cx++) spots.push({ ...house, cx, cy });
  const away = (h: PlacedHouse) => Math.hypot(h.cx - house.cx, h.cy - house.cy);
  spots.sort((a, b) => away(a) - away(b));
  // Where nobody gets even without a house needs no check of its own (every spot in a walled-off part of the yard).
  const open = yardReach(tiles, undefined, radius);
  let checks = 0;
  for (const spot of spots) {
    if (!free(spot) || !reachesDoor(open, houseDoor(spot)!, radius)) continue;
    if (isHouseDoorReachable(tiles, spot, radius)) return spot;
    if (++checks >= RELOCATE_MAX_CHECKS) break;
  }
  return stays ? house : undefined;
}

/** Why `house` can't stand there (player-facing text), or undefined when it can. Client preview and server check. */
export function housePlaceError(house: PlacedHouse, site: HouseSite): string | undefined {
  if (!houseDefOf(house)) return "Không có kiểu nhà này";
  if (!houseFitsGrid(house)) return "Nhà phải nằm trong sân và chừa lối trước cửa";
  const { tiles, radius } = site;
  const ground = houseGroundError(house, tiles);
  if (ground) return ground;
  const rect = houseRect(house)!;
  const people = [...site.people].filter((p) => p.y >= YARD.y);
  if (people.some((p) => inRect(p, rect, radius))) return "Có người đang đứng ở đó";
  const door = houseDoor(house)!;
  // On the new doormat they would walk straight in.
  if (people.some((p) => inRect(p, door.enter, radius))) return "Có người đang đứng ngay trước cửa";
  const reach = yardReach(tiles, house, radius);
  if (!reachesDoor(reach, door, radius)) return "Không có lối đi tới cửa nhà";
  const cutOff = people.filter((p) => !reach(p));
  if (cutOff.length) {
    // Somebody who was already shut in (behind their own walls) doesn't count.
    const before = yardReach(tiles, site.house, radius);
    if (cutOff.some(before)) return "Nhà sẽ chặn mất lối đi của người trong sân";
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
 * What the host can do with their house. `from` = the kind the player saw when they confirmed: a repeated or late
 * message about a house that is no longer there is refused instead of paying or refunding twice.
 */
export type HouseAction =
  | { action: "buy"; kind: string; cx: number; cy: number }
  | { action: "move"; cx: number; cy: number }
  | { action: "swap"; from: string; kind: string; cx: number; cy: number }
  | { action: "sell"; from: string };

/** ServerEvents.HouseResult: the answer to every HouseAction, sent to its sender only. */
export interface HouseResultEvent {
  action: HouseAction["action"];
  ok: boolean;
  /** Player-facing text when it was refused. */
  reason?: string;
  /** Wallet change: negative = paid, positive = refunded, 0 when refused or moved. */
  amount: number;
}

/** Narrow an untrusted message payload; undefined = not a house action. */
export function parseHouseAction(payload: unknown): HouseAction | undefined {
  if (!payload || typeof payload !== "object") return undefined;
  const { action, kind, from, cx, cy } = payload as Record<string, unknown>;
  const cell = Number.isInteger(cx) && Number.isInteger(cy) ? { cx: cx as number, cy: cy as number } : undefined;
  switch (action) {
    case "buy":
      return cell && typeof kind === "string" ? { action, kind, ...cell } : undefined;
    case "move":
      return cell ? { action, ...cell } : undefined;
    case "swap":
      return cell && typeof kind === "string" && typeof from === "string" ? { action, from, kind, ...cell } : undefined;
    case "sell":
      return typeof from === "string" ? { action, from } : undefined;
    default:
      return undefined;
  }
}

/** The outcome of a house action: the house afterwards (undefined = none) and the wallet change, or why not. */
export type HousePlan = { ok: true; house: PlacedHouse | undefined; amount: number } | { ok: false; reason: string };

/** Everything about a house action except who is asking. Client preview and server check. */
export function planHouseAction(act: HouseAction, site: HouseSite & { money: number }): HousePlan {
  const refuse = (reason: string): HousePlan => ({ ok: false, reason });
  const current = houseDefOf(site.house);
  if (act.action === "buy") {
    if (current) return refuse("Mỗi sân chỉ có một nhà, hãy đổi hoặc bán nhà đang có");
  } else if (!current || !site.house) {
    return refuse("Sân này chưa có nhà");
  } else if ((act.action === "swap" || act.action === "sell") && act.from !== current.id) {
    return refuse("Nhà đã thay đổi, hãy thử lại");
  }
  if (act.action === "sell") return { ok: true, house: undefined, amount: houseRefund(current!, housePaid(site.house)) };

  const target = act.action === "move" ? current! : getHouse(act.kind);
  if (!target || (target.retired && act.action !== "move")) return refuse("Không có kiểu nhà này");
  if (act.action === "swap" && target === current) return refuse("Bạn đang có nhà này rồi");
  const amount = act.action === "move" ? 0 : act.action === "buy" ? -target.price : houseSwapAmount(current!, target, housePaid(site.house));
  if (site.money + amount < 0) return refuse(`Không đủ tiền (cần ${formatMoneyFull(-amount)})`);
  // Moving keeps what was paid (also "unknown"); a bought or swapped-in house cost its full price (the old one was sold).
  const paid = act.action === "move" ? site.house?.paid : target.price;
  const house: PlacedHouse = { kind: target.id, cx: act.cx, cy: act.cy, ...(paid === undefined ? {} : { paid }) };
  const reason = housePlaceError(house, site);
  return reason ? refuse(reason) : { ok: true, house, amount };
}
