// Dance sheets (T130): only some characters can dance. Each has a one-row sheet of equal frames, drawn in place
// of the walk sheet while Player.dancing is true and the player stands still.

export interface DanceSheet {
  /** Path under client/public. */
  sheet: string;
  frameWidth: number;
  frameHeight: number;
  frames: number;
  /** Row of the lowest foot pixel in a frame. */
  feetRow: number;
  /** Height of the standing frame in px (same as the walk sheet's bodyHeight). */
  bodyHeight: number;
}

/** Dance animation speed in frames per second. */
export const DANCE_FPS = 6;
export const DANCE_FRAME_W = 72;
export const DANCE_FRAME_H = 96;

export const DANCE_SHEETS: Record<string, DanceSheet> = {
  bat_girl: {
    sheet: "/assets/characters/bat_girl_dance.png",
    frameWidth: DANCE_FRAME_W,
    frameHeight: DANCE_FRAME_H,
    frames: 6,
    feetRow: 91,
    bodyHeight: 60,
  },
  potion_boy: {
    sheet: "/assets/characters/potion_boy_dance.png",
    frameWidth: DANCE_FRAME_W,
    frameHeight: DANCE_FRAME_H,
    frames: 6,
    feetRow: 91,
    bodyHeight: 60,
  },
};

/** Whether the character (CharacterDef.id) has a dance sheet. */
export const canDance = (id: string): boolean => Object.prototype.hasOwnProperty.call(DANCE_SHEETS, id);
