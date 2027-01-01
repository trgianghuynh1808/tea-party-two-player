// Noel menu, furniture and gift boxes: the parts of the "noel" event these features look at, synced to clients
// as one bitmask (`BobaShopState.noelParts`). 0 = the event is off.
import type { EventId } from "./events";

/** The event is running at all. Always set together with the bits below. */
export const NOEL_ACTIVE = 1;
/** Customers may order the Noel drinks and dishes. */
export const NOEL_SPECIAL_MENU = 2;
/** Gift boxes drop in the yard. */
export const NOEL_GIFT_BOXES = 4;

export const NOEL_ALL_PARTS = NOEL_ACTIVE | NOEL_SPECIAL_MENU | NOEL_GIFT_BOXES;

/** Is every bit of `part` on? A part only counts while the event itself is active. */
export const hasNoelPart = (parts: number, part: number): boolean =>
  (parts & NOEL_ACTIVE) !== 0 && (parts & part) === part;

/** How often a room asks the server for the event state again. */
export const NOEL_REFRESH_SECONDS = 1;

/** Test-only (DEBUG_WARP=1): force this room's `noelParts` (see Messages.DebugNoel); null = follow the event again. */
export interface DebugNoelMessage {
  parts: number | null;
}

// ---------------------------------------------------------------- Gift boxes in the yard

/** Most boxes lying in a room's yard at once. */
export const GIFT_BOX_MAX = 3;
/** The first box after the room opens (or the event is switched on) comes quickly, the next ones every few minutes. */
export const GIFT_BOX_FIRST_SECONDS = 20;
export const GIFT_BOX_MIN_SECONDS = 120;
export const GIFT_BOX_MAX_SECONDS = 240;
/** A box nobody takes disappears after this long, so one that got walled in never keeps a place. */
export const GIFT_BOX_LIFETIME_SECONDS = 600;
/** Money in a box: a multiple of the step. Earnings, so never multiplied by PRICE_SCALE. */
export const GIFT_BOX_MIN_MONEY = 15;
export const GIFT_BOX_MAX_MONEY = 40;
export const GIFT_BOX_MONEY_STEP = 5;
/** Boxes one player may open per day (Vietnam time), over every room and event. */
export const GIFT_BOX_DAILY_LIMIT = 8;
/** A player this close to a box (px) picks it up by walking onto it. */
export const GIFT_BOX_REACH = 38;

/** How many boxes a player opened on `day` (vietnamDay), saved with their shop. */
export interface GiftBoxDay {
  day: string;
  count: number;
}

/** Calendar day in Vietnam (UTC+7, no summer time), "2026-12-24". */
export const vietnamDay = (now: number): string => new Date(now + 7 * 3_600_000).toISOString().slice(0, 10);

/** From an untrusted save; anything unreadable = nothing opened yet. */
export function sanitizeGiftBoxDay(raw: unknown): GiftBoxDay | undefined {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Partial<GiftBoxDay>;
  if (typeof r.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(r.day)) return undefined;
  if (typeof r.count !== "number" || !Number.isInteger(r.count) || r.count < 1) return undefined;
  return { day: r.day, count: r.count };
}

/** Server -> client: somebody in the room opened a gift box. */
export const GIFT_BOX_TAKEN = "gift_box_taken";
export interface GiftBoxTakenEvent {
  /** Which event's present it was; missing from older servers, which only have Noel. */
  event?: EventId;
  /** Session id and name of whoever got the money. */
  by: string;
  name: string;
  amount: number;
  /** Boxes they opened today, this one included. */
  today: number;
  x: number;
  y: number;
}

/** Test-only (DEBUG_WARP=1): drop a box now, at a spot of the server's choice or exactly at (x, y). */
export const DEBUG_GIFT_BOX = "debug_gift_box";
export interface DebugGiftBoxMessage {
  x?: number;
  y?: number;
}
