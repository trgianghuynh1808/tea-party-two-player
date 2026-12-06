// Sit sheets (T133): only some characters have a dedicated sitting sheet (cross-legged, 4 facings, blinking). It is
// drawn in place of the cropped walk sprite while the player sits on a seat. The sheet has 3 columns x 4 rows of
// equal frames; rows follow DIRECTION_ROW (down, left, right, up) and the columns are the pose variants.

export interface SitSheet {
  /** Path under client/public. */
  sheet: string;
  frameWidth: number;
  frameHeight: number;
  columns: number;
  rows: number;
  /** Row of the lowest pixel in a frame (the seat is under it). */
  feetRow: number;
  /** Height of the front-facing sitting figure in px (the sheet is already at screen scale, so it is drawn at scale 1). */
  bodyHeight: number;
}

export const SIT_FRAME_W = 52;
export const SIT_FRAME_H = 52;
export const SIT_COLUMNS = 3;
export const SIT_ROWS = 4;
/** Speed of SIT_SEQUENCE in steps per second. */
export const SIT_FPS = 3;
/** Column shown at each step: eyes open (0), hands changed (2), a blink (1). */
export const SIT_SEQUENCE = [0, 0, 0, 0, 2, 2, 2, 1];

export const SIT_SHEETS: Record<string, SitSheet> = {
  potion_boy: {
    sheet: "/assets/characters/potion_boy_sit.png",
    frameWidth: SIT_FRAME_W,
    frameHeight: SIT_FRAME_H,
    columns: SIT_COLUMNS,
    rows: SIT_ROWS,
    feetRow: 50,
    bodyHeight: 46,
  },
  bat_girl: {
    sheet: "/assets/characters/bat_girl_sit.png",
    frameWidth: SIT_FRAME_W,
    frameHeight: SIT_FRAME_H,
    columns: SIT_COLUMNS,
    rows: SIT_ROWS,
    feetRow: 50,
    bodyHeight: 46,
  },
};

/** Whether the character (CharacterDef.id) has a sit sheet. */
export const canSitSheet = (id: string): boolean => Object.prototype.hasOwnProperty.call(SIT_SHEETS, id);

/** Column of the sit sheet to show `clock` seconds after the player sat down. */
export function sitColumn(clock: number): number {
  const step = Math.floor(Math.max(0, clock) * SIT_FPS) % SIT_SEQUENCE.length;
  return SIT_SEQUENCE[step];
}
