// Tantrum sheets (T131): only some characters can throw a tantrum (lie on the floor kicking). Each has a one-row sheet
// of equal frames, drawn in place of the walk sheet while Player.tantrum is true and the player stands still.

export interface TantrumSheet {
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

/** Tantrum animation speed in frames per second. */
export const TANTRUM_FPS = 5;
export const TANTRUM_FRAME_W = 80;
export const TANTRUM_FRAME_H = 64;

export const TANTRUM_SHEETS: Record<string, TantrumSheet> = {
  bat_girl: {
    sheet: "/assets/characters/bat_girl_tantrum.png",
    frameWidth: TANTRUM_FRAME_W,
    frameHeight: TANTRUM_FRAME_H,
    frames: 4,
    feetRow: 61,
    bodyHeight: 60,
  },
  potion_boy: {
    sheet: "/assets/characters/potion_boy_tantrum.png",
    frameWidth: TANTRUM_FRAME_W,
    frameHeight: TANTRUM_FRAME_H,
    frames: 4,
    feetRow: 61,
    bodyHeight: 60,
  },
};

/** Whether the character (CharacterDef.id) has a tantrum sheet. */
export const canTantrum = (id: string): boolean => Object.prototype.hasOwnProperty.call(TANTRUM_SHEETS, id);
