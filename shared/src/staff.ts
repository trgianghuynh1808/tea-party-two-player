// The tea shop's staff member (T117, reworked in T123): an NPC who makes a whole drink (toppings included) with
// virtual machine uses and carries it to the table (or the delivery counter) of the most urgent order.
// Pure rules shared by the server simulation (StaffBot) and the client view.

import type { Direction } from "./index";
import { StationType, type StationDef } from "./menu";

/** Walking speed in pixels per second. */
export const STAFF_SPEED = 110;
/** Where the staff member waits when there is nothing to do (the lane between the machines and the counters). */
export const STAFF_HOME = { x: 330, y: 225 } as const;
/** Horizontal walking lane: clear of the machine row (ends ~y 175) and the counter row (starts ~y 271). */
export const STAFF_LANE_Y = 225;
/** Pause at a station before the staff member "uses" it (and a floor for the machine's own processing time). */
export const STAFF_PAUSE_SECONDS = 0.8;

/** Where the staff member stands to use a machine / the cup shelf. */
const STAFF_MACHINE_STAND_Y = 195;
const STAFF_SHELF_STAND_OFFSET = 72;
/** Shelves right of this x are approached from their left side, the others from their right side. */
const STAFF_SHELF_MIDDLE_X = 480;
/**
 * In front of the delivery counter (x 760..940, top edge y ~402): above it, left of the right-hand cup shelf
 * (x 836..932, y 260..320) and right of the counter row (ends x ~689), so the walk down from the lane is clear.
 */
const STAFF_DELIVERY_STAND = { x: 780, y: 390 } as const;
/** Gap below a table's bottom edge where the staff member stands to serve it. */
const STAFF_TABLE_STAND_GAP = 22;

export interface StaffStand {
  x: number;
  y: number;
  /** Direction the staff member faces while standing there. */
  face: Direction;
}

/** Standing point for a station: in front of a machine, beside a cup shelf. */
export function staffStandPoint(def: Pick<StationDef, "type" | "x" | "y">): { x: number; y: number } {
  switch (def.type) {
    case StationType.CupShelf:
      return { x: def.x + (def.x < STAFF_SHELF_MIDDLE_X ? STAFF_SHELF_STAND_OFFSET : -STAFF_SHELF_STAND_OFFSET), y: def.y };
    default:
      return { x: def.x, y: STAFF_MACHINE_STAND_Y };
  }
}

/** Standing point for the take-away delivery counter (above it, facing it). */
export function staffDeliveryStandPoint(): StaffStand {
  return { ...STAFF_DELIVERY_STAND, face: "down" };
}

/** Standing point for serving a table: just below its bottom edge, facing it. `height` is the table's footprint height. */
export function staffTableStandPoint(table: { x: number; y: number; height: number }): StaffStand {
  return { x: table.x, y: table.y + table.height / 2 + STAFF_TABLE_STAND_GAP, face: "up" };
}
