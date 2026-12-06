// Cradle sheet (T138): potion_boy holds bat_girl in his arms. One one-row sheet of equal frames draws BOTH people in
// one sprite on the carrier's PlayerView (the held player's own view is hidden and follows, like the piggyback carry).
// Frames 0-2: he lifts her (played once, from the moment the cradle starts), frames 3-6: holding, standing still (slow
// loop), frames 7-14: the walk loop. Built by client/assets-src/characters/build_cradle_sheet.py.

export interface CradleSheet {
  /** Path under client/public. */
  sheet: string;
  frameWidth: number;
  frameHeight: number;
  frames: number;
  /** Row of the lowest pixel of the carrier's feet in a frame. */
  feetRow: number;
  /** Height of the walking frame in px (same as the walk sheet's bodyHeight), used to scale the pair like the walk sprite. */
  bodyHeight: number;
}

export const CRADLE_FRAME_W = 80;
export const CRADLE_FRAME_H = 80;
/** Frames 0-2: he lifts her, played once. */
export const CRADLE_INTRO_FRAMES = 3;
/** Frames 3-6: holding her, standing still (slow loop). */
export const CRADLE_IDLE_FIRST = 3;
export const CRADLE_IDLE_FRAMES = 4;
/** Frames 7-14: the walk loop. */
export const CRADLE_WALK_FIRST = 7;
export const CRADLE_WALK_FRAMES = 8;
export const CRADLE_INTRO_FPS = 5;
export const CRADLE_IDLE_FPS = 3;
export const CRADLE_WALK_FPS = 8;

export const CRADLE_SHEET: CradleSheet = {
  sheet: "/assets/characters/cradle.png",
  frameWidth: CRADLE_FRAME_W,
  frameHeight: CRADLE_FRAME_H,
  frames: CRADLE_INTRO_FRAMES + CRADLE_IDLE_FRAMES + CRADLE_WALK_FRAMES,
  feetRow: 77,
  bodyHeight: 60,
};

/** CharacterDef.id of the person who holds, and of the person who is held. */
export const CRADLE_CARRIER_ID = "potion_boy";
export const CRADLE_RIDER_ID = "bat_girl";

/** Whether the two characters (CharacterDef.id, in either order) are potion_boy and bat_girl. */
export const canCradlePair = (a: string, b: string): boolean =>
  (a === CRADLE_CARRIER_ID && b === CRADLE_RIDER_ID) || (a === CRADLE_RIDER_ID && b === CRADLE_CARRIER_ID);

/**
 * Frame to show `clock` seconds after the cradle started: the lift intro once, then holding still (frames 3-6, slow
 * loop) or the walk loop (frames 7-14, driven by `walkClock`, the seconds spent walking).
 */
export function cradleFrame(clock: number, moving: boolean, walkClock: number): number {
  const t = Math.max(0, clock);
  if (t < CRADLE_INTRO_FRAMES / CRADLE_INTRO_FPS) return Math.min(CRADLE_INTRO_FRAMES - 1, Math.floor(t * CRADLE_INTRO_FPS));
  if (!moving) return CRADLE_IDLE_FIRST + (Math.floor(t * CRADLE_IDLE_FPS) % CRADLE_IDLE_FRAMES);
  return CRADLE_WALK_FIRST + (Math.floor(Math.max(0, walkClock) * CRADLE_WALK_FPS) % CRADLE_WALK_FRAMES);
}
