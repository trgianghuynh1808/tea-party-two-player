// The tea shop's staff member (T117): an NPC who pours the liquid part of ordered drinks (tea, milk, juice),
// never the toppings, and leaves the cup on an empty counter for the players to finish.
// Pure rules shared by the server simulation (StaffBot) and the client view.

import { EMPTY_CUP, STATIONS, StationType, getDrink, makeCup, type IngredientId, type StationDef } from "./menu";

/** Ingredients the staff member never adds: the players put these on. */
export const STAFF_TOPPINGS: readonly IngredientId[] = ["pearl", "cheese_foam", "passion"];

/** Walking speed in pixels per second. */
export const STAFF_SPEED = 110;
/** Where the staff member waits when there is nothing to do (the lane between the machines and the counters). */
export const STAFF_HOME = { x: 330, y: 225 } as const;
/** Horizontal walking lane: clear of the machine row (ends ~y 175) and the counter row (starts ~y 271). */
export const STAFF_LANE_Y = 225;
/** Pause at a station before the staff member "uses" it (and a floor for the machine's own processing time). */
export const STAFF_PAUSE_SECONDS = 0.8;

/** Where the staff member stands to use a machine / the cup shelf, or to put a cup on a counter. */
const STAFF_MACHINE_STAND_Y = 195;
const STAFF_COUNTER_STAND_Y = 250;
const STAFF_SHELF_STAND_OFFSET = 72;
/** Shelves right of this x are approached from their left side, the others from their right side. */
const STAFF_SHELF_MIDDLE_X = 480;

export const isStaffTopping = (ingredient: IngredientId) => STAFF_TOPPINGS.includes(ingredient);

/**
 * The cup the staff member makes for a drink: the recipe steps before the first topping, e.g.
 * "milk_tea_pearl" -> "cup:black_tea,milk", "juice_orange" -> "cup:orange". "" if the id is not a tea shop drink
 * or its recipe starts with a topping (nothing to pour).
 */
export function staffCupFor(drinkId: string): string {
  const drink = getDrink(drinkId);
  if (!drink) return "";
  const base: IngredientId[] = [];
  for (const step of drink.steps) {
    if (isStaffTopping(step)) break;
    base.push(step);
  }
  return base.length ? makeCup(base) : "";
}

/**
 * The cup string to make next, or "" when there is nothing to do.
 * Per key (staffCupFor of a pending drink): demand = pending drinks with that key, supply = cups with exactly that
 * content on the counters + 1 if `working` is that key. Picks the first key (in order-queue order) whose demand
 * exceeds its supply. Never starts while no counter is free.
 * `counterItems` holds the item of EVERY counter ("" for an empty one).
 */
export function staffNextCup(pendingDrinkIds: string[], counterItems: string[], working: string): string {
  if (!counterItems.some((item) => item === "")) return "";
  const demand = new Map<string, number>();
  for (const id of pendingDrinkIds) {
    const key = staffCupFor(id);
    if (key && key !== EMPTY_CUP) demand.set(key, (demand.get(key) ?? 0) + 1);
  }
  for (const [key, wanted] of demand) {
    const supply = counterItems.filter((item) => item === key).length + (working === key ? 1 : 0);
    if (wanted > supply) return key;
  }
  return "";
}

/** Standing point for a station: in front of a machine, beside a cup shelf, above a counter. */
export function staffStandPoint(def: Pick<StationDef, "type" | "x" | "y">): { x: number; y: number } {
  switch (def.type) {
    case StationType.CupShelf:
      return { x: def.x + (def.x < STAFF_SHELF_MIDDLE_X ? STAFF_SHELF_STAND_OFFSET : -STAFF_SHELF_STAND_OFFSET), y: def.y };
    case StationType.Counter:
      return { x: def.x, y: STAFF_COUNTER_STAND_Y };
    default:
      return { x: def.x, y: STAFF_MACHINE_STAND_Y };
  }
}

/** Tea shop counters ("Bàn"), in id order. */
export const STAFF_COUNTERS: readonly StationDef[] = STATIONS.filter((s) => s.type === StationType.Counter);
