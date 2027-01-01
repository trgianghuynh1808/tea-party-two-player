// Tet menu, furniture and lucky money envelopes: the parts of the "tet" event these features look at, synced to clients
// as one bitmask (`BobaShopState.tetParts`), like NOEL_* in noelExtras.ts. 0 = the event is off.
import type { EventId } from "./events";

/** The event is running at all. Always set together with the bits below. */
export const TET_ACTIVE = 1;
/** Customers may order the Tet drinks and dishes. Off while somebody in the room has a client without them (JoinOptions.tet). */
export const TET_SPECIAL_MENU = 2;
/** Lucky money envelopes drop in the yard (they share `state.giftBoxes` and the daily limit with the Noel boxes). */
export const TET_GIFT_BOXES = 4;
/** The Tet furniture is on sale. */
export const TET_FURNITURE = 8;

export const TET_ALL_PARTS = TET_ACTIVE | TET_SPECIAL_MENU | TET_GIFT_BOXES | TET_FURNITURE;

/** Is every bit of `part` on? A part only counts while the event itself is active. */
export const hasTetPart = (parts: number, part: number): boolean => (parts & TET_ACTIVE) !== 0 && (parts & part) === part;

/**
 * Path of a Tet picture: a piece of the event's atlas, named after the `#` (client/src/tet/atlas.json). The packs they
 * come from forbid single files, so the client cuts the piece out itself (client/src/tet/tetPictures.ts).
 */
export const TET_ATLAS = "assets/tet/atlas.png";
export const tetPicture = (name: string): string => `${TET_ATLAS}#${name}`;

/** Test-only (DEBUG_WARP=1): force this room's `tetParts` (see Messages.DebugTet); null = follow the event again. */
export interface DebugTetMessage {
  parts: number | null;
}

/**
 * The event a present in the yard belongs to, told by its id in `state.giftBoxes` ("tet_3", "gift_4"): a new field on
 * GiftBox would confuse older clients, which draw any id as a gift box.
 */
export const giftBoxEvent = (id: string): EventId => (id.startsWith("tet_") ? "tet" : "noel");
export const giftBoxId = (event: EventId, seq: number): string => `${event === "tet" ? "tet" : "gift"}_${seq}`;
