// Kiss sheet (T137): potion_boy and bat_girl kiss. Same idea as the hug sheet (hug.ts): ONE sheet of equal frames
// draws BOTH people in a single sprite, put between them on the PlayerView of one of the two (the anchor); the other
// view hides its body. The sheet is drawn with potion_boy on the left and bat_girl on the right (the client flips it
// when potion_boy stands on the right). Frames 0-7: bat_girl steps in and the kiss starts (played once, from the
// moment the kiss starts), frames 8-13: the kiss loop. Frames 14-15 (the pair stands apart again) are in the sheet
// but never played: the server ends the kiss as soon as somebody moves.

import type { HugSheet } from "./hug";

export const KISS_FRAME_W = 64;
export const KISS_FRAME_H = 64;
/** Frames 0-7: the way into the kiss, played once. */
export const KISS_INTRO_FRAMES = 8;
/** First frame of the kiss loop. */
export const KISS_LOOP_FIRST = 8;
/** Frames 8-13: the kiss loop. */
export const KISS_LOOP_FRAMES = 6;
/** Frames in the sheet (14-15 are not played). */
export const KISS_SHEET_FRAMES = 16;
export const KISS_INTRO_FPS = 6;
export const KISS_LOOP_FPS = 3;
/** The other person must be within this distance (px, same area) to be kissed. */
export const KISS_REACH = 110;
/** Distance (px) between the two people once the kiss starts (the other one is pulled this close). */
export const KISS_GAP = 28;

/** potion_boy on the left, bat_girl on the right (when not flipped). Same shape as the hug sheet. */
export const KISS_SHEET: HugSheet = {
  sheet: "/assets/characters/kiss.png",
  frameWidth: KISS_FRAME_W,
  frameHeight: KISS_FRAME_H,
  frames: KISS_SHEET_FRAMES,
  feetRow: 63,
  bodyHeight: 60,
};

/** Whether the character (CharacterDef.id) is one of the two looks on the kiss sheet. */
export const canKiss = (id: string): boolean => id === "potion_boy" || id === "bat_girl";

/** Whether two characters (CharacterDef.id) can kiss: potion_boy with bat_girl, in either order. */
export const canKissPair = (a: string, b: string): boolean => canKiss(a) && canKiss(b) && a !== b;

/** Frame to show `clock` seconds after the kiss started: the intro once, then the loop (frames 8-13). */
export function kissFrame(clock: number): number {
  const t = Math.max(0, clock);
  const introSeconds = KISS_INTRO_FRAMES / KISS_INTRO_FPS;
  if (t < introSeconds) return Math.min(KISS_INTRO_FRAMES - 1, Math.floor(t * KISS_INTRO_FPS));
  return KISS_LOOP_FIRST + (Math.floor((t - introSeconds) * KISS_LOOP_FPS) % KISS_LOOP_FRAMES);
}
