// Sizes every person in the world is drawn at.
import { PLAYER_RADIUS } from "@boba/shared";

/** Every character is drawn with its body this tall on screen. */
export const CHARACTER_BODY_PX = 60;
export const FEET_Y = PLAYER_RADIUS - 2; // feet sit near the bottom of the collision circle
export const HEAD_Y = FEET_Y - CHARACTER_BODY_PX; // top of the head / hat
/** Seconds a character keeps the walking pose after its position stops changing (hides single dropped frames). */
export const WALK_GRACE_S = 0.15;
