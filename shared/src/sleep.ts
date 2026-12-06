// Sleep sheets (T132): only some characters can sleep. Each has a one-row sheet of equal frames, drawn in place of the
// walk sheet while Player.sleeping is true and the player stands still. Frames 0-4 are the way into sleep (getting
// ready, sitting, lying down; played once from the moment the player starts sleeping), frames 5-9 are the sleep loop.

export interface SleepSheet {
  /** Path under client/public. */
  sheet: string;
  frameWidth: number;
  frameHeight: number;
  frames: number;
  /** Row of the lowest pixel in a frame (the figure lies on the floor). */
  feetRow: number;
  /** Height of the walking frame in px (same as the walk sheet's bodyHeight), used to scale the figure like the walk sprite. */
  bodyHeight: number;
}

export const SLEEP_FRAME_W = 84;
export const SLEEP_FRAME_H = 76;
/** Frames 0-4: the way into sleep, played once. */
export const SLEEP_INTRO_FRAMES = 5;
/** Frames 5-9: the sleep loop. */
export const SLEEP_LOOP_FRAMES = 5;
/** Speed of the intro and of the loop in frames per second. */
export const SLEEP_INTRO_FPS = 4;
export const SLEEP_LOOP_FPS = 3;

export const SLEEP_SHEETS: Record<string, SleepSheet> = {
  bat_girl: {
    sheet: "/assets/characters/bat_girl_sleep.png",
    frameWidth: SLEEP_FRAME_W,
    frameHeight: SLEEP_FRAME_H,
    frames: SLEEP_INTRO_FRAMES + SLEEP_LOOP_FRAMES,
    feetRow: 73,
    bodyHeight: 60,
  },
  potion_boy: {
    sheet: "/assets/characters/potion_boy_sleep.png",
    frameWidth: SLEEP_FRAME_W,
    frameHeight: SLEEP_FRAME_H,
    frames: SLEEP_INTRO_FRAMES + SLEEP_LOOP_FRAMES,
    feetRow: 73,
    bodyHeight: 60,
  },
};

/** Whether the character (CharacterDef.id) has a sleep sheet. */
export const canSleep = (id: string): boolean => Object.prototype.hasOwnProperty.call(SLEEP_SHEETS, id);

/** Frame to show `clock` seconds after the player started sleeping: the intro once, then the loop. */
export function sleepFrame(clock: number): number {
  const t = Math.max(0, clock);
  const introSeconds = SLEEP_INTRO_FRAMES / SLEEP_INTRO_FPS;
  if (t < introSeconds) return Math.min(SLEEP_INTRO_FRAMES - 1, Math.floor(t * SLEEP_INTRO_FPS));
  return SLEEP_INTRO_FRAMES + (Math.floor((t - introSeconds) * SLEEP_LOOP_FPS) % SLEEP_LOOP_FRAMES);
}
