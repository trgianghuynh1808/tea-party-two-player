// Where furniture can be placed: on the floor / back wall of the tea shop, the restaurant or the player's house.
// Shared by server (validation) and client (drag preview). Kept apart from decor.ts so it can use the
// restaurant and world modules without an import cycle.

import { WALL_SKIRTING, footprintOf, getDecorationDef, type DecorationDef, type PlacedDecoration } from "./decor";
import { STATIONS, WALL_BOTTOM, type StationDef } from "./menu";
import { RESTAURANT_STATIONS } from "./restaurant";
import { HOUSE, HOUSE_WALL_BOTTOM, RESTAURANT, areaOf } from "./world";

export interface PlaceBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** A room players can decorate. */
export interface DecorRoom {
  area: "shop" | "restaurant" | "house";
  /** Floor furniture stays on the floor, below the back wall. */
  floor: PlaceBox;
  /** Wall pieces hang between the ceiling edge and the skirting board. */
  wall: PlaceBox;
  stations: StationDef[];
}

const room = (area: DecorRoom["area"], x: number, y: number, width: number, height: number, stations: StationDef[]): DecorRoom => ({
  area,
  floor: { minX: x, minY: y + WALL_BOTTOM, maxX: x + width, maxY: y + height },
  wall: { minX: x, minY: y + 4, maxX: x + width, maxY: y + WALL_BOTTOM - WALL_SKIRTING },
  stations,
});

export const DECOR_ROOMS: DecorRoom[] = [
  room("shop", 0, 0, 960, 600, STATIONS),
  room("restaurant", RESTAURANT.x, RESTAURANT.y, RESTAURANT.width, RESTAURANT.height, RESTAURANT_STATIONS),
  {
    area: "house",
    floor: { minX: HOUSE.x, minY: HOUSE.y + HOUSE_WALL_BOTTOM, maxX: HOUSE.x + HOUSE.width, maxY: HOUSE.y + HOUSE.height },
    // Lower than the shop's wall: the whole height counts, and the tallest plants (96 px) hang a little over the skirting.
    wall: { minX: HOUSE.x, minY: HOUSE.y, maxX: HOUSE.x + HOUSE.width, maxY: HOUSE.y + HOUSE_WALL_BOTTOM + 10 },
    stations: [],
  },
];

/** The room a position is in (undefined outdoors). */
export const decorRoomAt = (p: { x: number; y: number }) => {
  const area = areaOf(p);
  return DECOR_ROOMS.find((r) => r.area === area);
};

/** Minimum gap between furniture and stations so machines stay easy to see and reach. */
const STATION_MARGIN = 6;

/** Outdoors a player this close (px) keeps a pet awake: about as far as the screen shows. */
export const PET_SIGHT_DIST = 480;

/** Whether a pet living at `home` has somebody around: anyone in its room (or garden), or within sight in the yard. */
export function petHasCompany(home: { x: number; y: number }, players: Iterable<{ x: number; y: number }>): boolean {
  const area = areaOf(home);
  for (const p of players) {
    if (areaOf(p) !== area) continue;
    if (area !== "yard" || Math.hypot(p.x - home.x, p.y - home.y) <= PET_SIGHT_DIST) return true;
  }
  return false;
}

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const rectOf = (x: number, y: number, w: number, h: number, margin = 0): Rect => ({
  left: x - w / 2 - margin,
  top: y - h / 2 - margin,
  right: x + w / 2 + margin,
  bottom: y + h / 2 + margin,
});

const overlaps = (a: Rect, b: Rect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/**
 * Can a decoration of `kind`, turned to `rotation`, be placed with its center at (x, y)?
 * It must fit inside one room (tea shop, restaurant or house). `others` = the host's furniture; `ignoreId` = the piece being moved.
 */
export function canPlaceDecoration(
  kind: string,
  x: number,
  y: number,
  others: Iterable<PlacedDecoration>,
  ignoreId?: string,
  rotation = 0,
  /** Restoring a save: pieces that grew since count with the size they were placed with (`savedSize`). */
  restoring = false,
): boolean {
  const sizeOf = (d: DecorationDef, turned: number) => (restoring && d.savedSize) || footprintOf(d, turned);
  const def = getDecorationDef(kind);
  if (!def || !Number.isFinite(x) || !Number.isFinite(y)) return false;
  const place = decorRoomAt({ x, y });
  if (!place) return false;

  const size = sizeOf(def, rotation);
  const r = rectOf(x, y, size.width, size.height);
  const area = def.layer === "wall" ? place.wall : place.floor;
  if (r.left < area.minX || r.top < area.minY || r.right > area.maxX || r.bottom > area.maxY) {
    return false;
  }

  // Wall pieces hang behind the machines (drawn below them), so stations don't block them.
  // Rugs lie flat on the floor and are drawn below everything (depth), so they may slide under
  // counters, tables and machines; standing furniture must keep clear of them.
  if (def.layer === "object") {
    for (const s of place.stations) {
      if (overlaps(r, rectOf(s.x, s.y, s.width, s.height, STATION_MARGIN))) return false;
    }
  }

  for (const o of others) {
    if (o.id === ignoreId) continue;
    const od = getDecorationDef(o.kind);
    // Furniture may sit on a rug, but rugs don't stack and furniture doesn't stack.
    if (!od || od.layer !== def.layer) continue;
    const os = sizeOf(od, o.rotation ?? 0);
    if (overlaps(r, rectOf(o.x, o.y, os.width, os.height))) return false;
  }
  return true;
}
