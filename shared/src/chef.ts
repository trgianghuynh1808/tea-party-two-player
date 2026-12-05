// The restaurant's chef NPC (T118): an NPC who makes the drinks (glass dishes) from start to finish with virtual
// machine uses, then carries them to the table (or the take-away counter) that ordered them.
// Pure rules shared by the server simulation (ChefBot) and the client view.

import type { Direction } from "./index";
import { StationType, type StationDef } from "./menu";
import type { DishDef } from "./restaurant";
import { RESTAURANT } from "./world";

const at = (x: number, y: number) => ({ x: RESTAURANT.x + x, y: RESTAURANT.y + y });

/** Walking speed in pixels per second. */
export const CHEF_SPEED = 110;
/** Where the chef waits when there is nothing to do (middle of the dining area). */
export const CHEF_HOME = at(780, 430);
/**
 * Vertical walking lane (world x): between the right machine column (x 898..982 local) and the open dining area,
 * so the chef never walks through the machines.
 */
export const CHEF_LANE_X = RESTAURANT.x + 860;

/** Gap between a station and the chef standing at it. */
const CRATE_STAND_OFFSET_Y = 46;
const COOKER_STAND_OFFSET_X = 72;
const SHELF_STAND_OFFSET_Y = 62;
/** Local point in front of the take-away counter. */
const DELIVERY_STAND = at(780, 500);
/** Gap below a table's bottom edge where the chef stands to serve it. */
const TABLE_STAND_GAP = 22;

/** The chef only makes glass dishes (juice, coffee, latte); plates and bowls stay with the players. */
export const isChefDish = (dish: Pick<DishDef, "container"> | undefined): boolean => dish?.container === "glass";

export interface ChefStand {
  x: number;
  y: number;
  /** Direction the chef faces while standing there. */
  face: Direction;
}

/** Standing point for a restaurant station: below a crate, left of a machine, above the glass shelf / take-away counter. */
export function chefStandPoint(def: Pick<StationDef, "type" | "x" | "y">): ChefStand {
  switch (def.type) {
    case StationType.Crate:
      return { x: def.x, y: def.y + CRATE_STAND_OFFSET_Y, face: "up" };
    case StationType.Cooker:
      return { x: def.x - COOKER_STAND_OFFSET_X, y: def.y, face: "right" };
    case StationType.DeliveryCounter:
      return { ...DELIVERY_STAND, face: "down" };
    default:
      return { x: def.x, y: def.y - SHELF_STAND_OFFSET_Y, face: "down" };
  }
}

/** Standing point for serving a table: just below its bottom edge, facing it. `height` is the table's footprint height. */
export function chefTableStandPoint(table: { x: number; y: number; height: number }): ChefStand {
  return { x: table.x, y: table.y + table.height / 2 + TABLE_STAND_GAP, face: "up" };
}
