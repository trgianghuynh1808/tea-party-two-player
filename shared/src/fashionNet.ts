// Fashion on the wire: the look mirrored in Player.look, the wardrobe message and the character creation endpoint.
import { defaultLook, sanitizeLook, type BuyError, type BuyKind, type Look, type Wardrobe } from "./fashion";
import type { FashionEvent } from "./fashionCatalog";

/**
 * Game room, client -> server: FashionRequest, always answered with FASHION_RESULT. Only send it when the own
 * Player.look is not empty: an older server has neither, and Colyseus drops clients that send unknown messages.
 */
export const FASHION = "fashion";
/** Game room, server -> the sender of FASHION: FashionResultEvent. */
export const FASHION_RESULT = "fashion_result";

export type FashionAction =
  /** Nothing changes: just the current wardrobe. */
  | { action: "get" }
  /** Pay from the sender's own wallet. The bought thing is not put on. */
  | { action: "buy"; kind: BuyKind; id: string }
  | { action: "wear"; look: Look }
  | { action: "save_outfit"; index: number }
  | { action: "wear_outfit"; index: number };
/** `requestId` is sent back in the result, to tell answers apart. */
export type FashionRequest = FashionAction & { requestId?: number };

export interface FashionResultEvent {
  requestId?: number;
  ok: boolean;
  /** "failed" = malformed, not owned, an empty outfit, or no character created yet. */
  error?: BuyError | "failed";
  /** The sender's wardrobe after the action, also when it was refused. */
  wardrobe: Wardrobe;
  /** Events whose items are on sale now. */
  activeEvents: FashionEvent[];
}

/**
 * HTTP, before joining a room. GET ?username= -> PlayerFashionResponse; POST CreateCharacterRequest ->
 * CreateCharacterResponse (400 = bad name, 503 = storage unavailable, try again).
 */
export const PLAYER_FASHION_PATH = "/player-fashion";
export interface PlayerFashionResponse {
  /** false = show the character creator (every visit until it is done). */
  created: boolean;
  /** Played before fashion existed and has no character yet: must pick one of GIFT_OUTFITS when creating it. */
  returning: boolean;
  /** Only when created. */
  look?: Look;
}
export interface CreateCharacterRequest {
  username: string;
  look: Look;
  gift?: string;
}
export interface CreateCharacterResponse extends PlayerFashionResponse {
  ok: boolean;
  /** "created" = there already was a character (e.g. a repeated request): nothing changed, go on with `look`. */
  error?: "created" | "invalid";
}

export const encodeLook = (look: Look): string => JSON.stringify(look);

/** Player.look to a look. Anything unreadable (e.g. "" from an older server) gives the default character. */
export function decodeLook(raw: unknown): Look {
  try {
    return sanitizeLook(JSON.parse(String(raw)));
  } catch {
    return sanitizeLook(undefined);
  }
}

/** How to draw a player: their look, or a plain character of the old character's gender until they create one. */
export const shownLook = (w: Wardrobe, gender: string): Look => (w.created ? w.look : defaultLook(gender === "female" ? "mai" : "khoa"));
