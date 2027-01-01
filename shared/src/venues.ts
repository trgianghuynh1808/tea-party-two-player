// The two places a shift can be played in: the tea shop and the restaurant.
// Each has its own menu, pace and star goals; everything else (orders, customers, combo, pay) is shared.

import { DRINKS, cupContents, describeItem, getDrink, isCup, makeCup, matchDrink, type MenuItem } from "./menu";
import { NOEL_SPECIAL_MENU, hasNoelPart } from "./noelExtras";
import { TET_SPECIAL_MENU, hasTetPart } from "./tetExtras";
import { describeKitchenItem, dishItem, dishesAvailable, getDish, isKitchenItem, matchDish } from "./restaurant";

export type Venue = "shop" | "restaurant";
export const isVenue = (v: unknown): v is Venue => v === "shop" || v === "restaurant";

export interface VenueDef {
  id: Venue;
  name: string;
  icon: string;
  /** "ly" / "món" in the shift results. */
  unit: string;
  shiftSeconds: number;
  /** Customers come every `spawnStart` → `spawnEnd` seconds and wait `durationStart` → `durationEnd` seconds over the shift. */
  spawnStart: number;
  spawnEnd: number;
  durationStart: number;
  durationEnd: number;
  maxOrders: number;
  /** Shift earnings needed for 1, 2 and 3 stars. */
  stars: readonly [number, number, number];
}

export const VENUES: Record<Venue, VenueDef> = {
  shop: {
    id: "shop",
    name: "Tiệm trà",
    icon: "🧋",
    unit: "ly",
    shiftSeconds: 240,
    spawnStart: 11,
    spawnEnd: 7,
    durationStart: 85,
    durationEnd: 55,
    maxOrders: 4,
    stars: [120, 260, 420],
  },
  restaurant: {
    id: "restaurant",
    name: "Nhà hàng",
    icon: "🍽️",
    unit: "món",
    shiftSeconds: 240,
    spawnStart: 16,
    spawnEnd: 10,
    durationStart: 100,
    durationEnd: 70,
    maxOrders: 4,
    stars: [150, 350, 550],
  },
};

export const getVenue = (v: string): VenueDef => VENUES[isVenue(v) ? v : "shop"];

/**
 * How many times the work of two players a shift brings: 1 for one or two, 0.4 more for each further player. A bit less
 * than one more pair of hands out of two (0.5), because the staff and the machines stay the same.
 */
export const crowdFactor = (players: number) => 1 + 0.4 * Math.max(0, players - 2);

/** The venue as a shift of this many players finds it: customers come faster, more of them wait at once, the stars cost more. */
export function venueFor(venue: string, players: number): VenueDef {
  const v = getVenue(venue);
  const more = crowdFactor(players);
  const [one, two, three] = v.stars.map((t) => Math.round((t * more) / 10) * 10);
  return { ...v, spawnStart: v.spawnStart / more, spawnEnd: v.spawnEnd / more, maxOrders: Math.round(v.maxOrders * more), stars: [one, two, three] };
}

export const venueStars = (venue: string, earnings: number, players: number) => venueFor(venue, players).stars.filter((t) => earnings >= t).length;

const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t));
export const venueSpawnInterval = (venue: string, progress: number, players: number) => {
  const v = venueFor(venue, players);
  return lerp(v.spawnStart, v.spawnEnd, progress);
};
export const venueOrderDuration = (venue: string, progress: number) => {
  const v = getVenue(venue);
  return lerp(v.durationStart, v.durationEnd, progress);
};

/**
 * What customers may order at this point of a shift. Event items need the special menu of their own event on
 * (`noelParts`, `tetParts`: synced NOEL_* and TET_* bits). Only ordering depends on it: recipes and getMenuItem always know every item, so an order taken
 * before the menu was switched off can still be made, served and paid.
 */
export function venueMenu(venue: string, progress = 1, noelParts = 0, tetParts = 0): MenuItem[] {
  const menu: MenuItem[] = venue === "restaurant" ? dishesAvailable(progress) : DRINKS;
  const isOn = { noel: hasNoelPart(noelParts, NOEL_SPECIAL_MENU), tet: hasTetPart(tetParts, TET_SPECIAL_MENU) };
  return menu.filter((item) => !item.event || isOn[item.event]);
}

/** A drink or a dish, by id. */
export const getMenuItem = (id: string): MenuItem | undefined => getDrink(id) ?? getDish(id);

/** The finished menu item a held cup / container is, if any. */
export function matchServed(item: string): MenuItem | undefined {
  if (isCup(item)) return matchDrink(cupContents(item));
  return matchDish(item);
}

/** The item a finished order looks like (customer bubbles, served on the table). */
export function servedItemFor(id: string): string {
  const drink = getDrink(id);
  if (drink) return makeCup(drink.steps);
  const dish = getDish(id);
  return dish ? dishItem(dish) : "";
}

/** Label of anything a player can hold. */
export const describeAnyItem = (item: string) => (isKitchenItem(item) ? describeKitchenItem(item) : describeItem(item));
