// Character sprite sheets (players and customers): layout is described by CHARACTERS (shared/src/characters.ts).
import { CHARACTERS, PLAYER_RADIUS, getCharacter } from "@boba/shared";

/** Every character is drawn with its body this tall on screen. */
export const CHARACTER_BODY_PX = 60;
export const FEET_Y = PLAYER_RADIUS - 2; // feet sit near the bottom of the collision circle
export const HEAD_Y = FEET_Y - CHARACTER_BODY_PX; // top of the head / hat
export const DIRECTION_ROW: Record<string, number> = { down: 0, left: 1, right: 2, up: 3 };
/** Walk cycle over the sheet columns for multi-frame characters (step, stand, step, stand). */
export const WALK_COLUMNS = [0, 1, 2, 1];
export const WALK_FPS = 8;
/** Seconds a character keeps the walking pose after its position stops changing (hides single dropped frames). */
export const WALK_GRACE_S = 0.15;
export const characterKey = (id: string) => `char-${id}`;
/** Texture key of a character's dance sheet (only characters in DANCE_SHEETS have one). */
export const danceKey = (id: string) => `char-dance-${id}`;
/** Texture key of a character's tantrum sheet (only characters in TANTRUM_SHEETS have one). */
export const tantrumKey = (id: string) => `char-tantrum-${id}`;
/** Texture key of a character's sleep sheet (only characters in SLEEP_SHEETS have one). */
export const sleepKey = (id: string) => `char-sleep-${id}`;
/** Texture key of a character's carry sheet (only characters in CARRY_SHEETS have one; the sheet draws carrier and rider). */
export const carryKey = (id: string) => `char-carry-${id}`;
/** Texture key of the cradle sheet (potion_boy holds bat_girl; one sprite for both). */
export const cradleKey = () => "char-cradle";
/** Texture key of the one hug sheet (both people in one sprite, drawn on the hug anchor's view). */
export const hugKey = () => "char-hug";
/** Texture key of the one kiss sheet (both people in one sprite, drawn on the kiss anchor's view). */
export const kissKey = () => "char-kiss";
/** Texture key of a character's sit sheet (only characters in SIT_SHEETS have one). */
export const sitKey = (id: string) => `char-sit-${id}`;
export const characterOf = (id: string) => getCharacter(id) ?? CHARACTERS[0];
