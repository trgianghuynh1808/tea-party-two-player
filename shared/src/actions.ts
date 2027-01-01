// What characters do besides walking: speeds of the looping actions, and how close two players must be to carry, hold,
// hug or kiss each other. The poses are drawn by client/src/fashion/playerView.ts.
import { areaOf } from "./world";

/** Frames per second. */
export const DANCE_FPS = 6;
export const TANTRUM_FPS = 5;

/** The other person must be within this distance (px, same area) to be carried or held in the arms. */
export const CARRY_REACH = 110;
export const HUG_REACH = 110;
export const KISS_REACH = 110;
/** Distance (px) between two people while they hug or kiss (the other one is pulled this close). */
export const HUG_GAP = 28;
export const KISS_GAP = 28;

/** What the pair rules read of a player (schema Player). */
export interface PairPerson {
  x: number;
  y: number;
  online: boolean;
  bedId: string;
  seatId: string;
  hookState: string;
  carrying: string;
  carriedBy: string;
  hugWith: string;
  kissWith: string;
}

/** Whether somebody else may carry, hold, hug or kiss this player now: not while they lie, sit, fish or are in a pair. */
export const isFreeToPair = (p: PairPerson, fishing: boolean) =>
  p.online &&
  !(p.bedId || p.seatId || p.hookState || p.carrying || p.carriedBy || p.hugWith || p.kissWith) &&
  !(fishing && areaOf(p) === "pond");

/** Why there is nobody: no other player, all offline, nobody within reach, or those within reach are busy. */
export type NoPartner = "none" | "offline" | "far" | "busy";

/** The nearest free player within `reach` of `myId` (same area), or why there is none. `fishing` = a fishing session runs. */
export function findPartner<P extends PairPerson>(
  players: Iterable<[string, P]> & { get(id: string): P | undefined },
  myId: string,
  reach: number,
  fishing: boolean,
): { id: string; other: P } | NoPartner {
  const me = players.get(myId);
  let why: NoPartner = "none";
  if (!me) return why;
  let best: { id: string; other: P } | undefined;
  let nearest = Infinity;
  for (const [id, other] of players) {
    if (id === myId) continue;
    const distance = Math.hypot(other.x - me.x, other.y - me.y);
    if (!other.online) {
      if (why === "none") why = "offline";
    } else if (areaOf(other) !== areaOf(me) || distance > reach) {
      if (why !== "busy") why = "far";
    } else if (!isFreeToPair(other, fishing)) {
      why = "busy";
    } else if (distance < nearest) {
      nearest = distance;
      best = { id, other };
    }
  }
  return best ?? why;
}
