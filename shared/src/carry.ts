// Carry sheets (T135): potion_boy can carry bat_girl on the back and the other way round. Each carrier has a one-row
// sheet of equal frames that draws BOTH people in one sprite on the carrier's PlayerView (the rider's own view is
// hidden and follows). Frames 0-4: the rider climbs on (played once, from the moment the carry starts), frame 5: carried,
// standing still, frames 6-12: the walk loop.

export interface CarrySheet {
  /** Path under client/public. */
  sheet: string;
  frameWidth: number;
  frameHeight: number;
  frames: number;
  /** Row of the lowest pixel of the carrier's feet in a frame. */
  feetRow: number;
  /** Height of the walking frame in px (same as the walk sheet's bodyHeight), used to scale the pair like the walk sprite. */
  bodyHeight: number;
  /** CharacterDef.id of the person who is carried. */
  riderId: string;
}

export const CARRY_FRAME_W = 80;
export const CARRY_FRAME_H = 80;
/** Frames 0-4: the rider climbs on, played once. */
export const CARRY_INTRO_FRAMES = 5;
/** Frame 5: standing still with the rider on the back. */
export const CARRY_IDLE_FRAME = 5;
/** Frames 6-12: the walk loop. */
export const CARRY_WALK_FRAMES = 7;
export const CARRY_INTRO_FPS = 5;
export const CARRY_WALK_FPS = 8;
/** The carrier must have the other person within this distance (px, same area) to pick them up. */
export const CARRY_REACH = 110;

/** Key = CharacterDef.id of the carrier. */
export const CARRY_SHEETS: Record<string, CarrySheet> = {
  potion_boy: {
    sheet: "/assets/characters/potion_boy_carry.png",
    frameWidth: CARRY_FRAME_W,
    frameHeight: CARRY_FRAME_H,
    frames: CARRY_INTRO_FRAMES + 1 + CARRY_WALK_FRAMES,
    feetRow: 77,
    bodyHeight: 60,
    riderId: "bat_girl",
  },
  bat_girl: {
    sheet: "/assets/characters/bat_girl_carry.png",
    frameWidth: CARRY_FRAME_W,
    frameHeight: CARRY_FRAME_H,
    frames: CARRY_INTRO_FRAMES + 1 + CARRY_WALK_FRAMES,
    feetRow: 77,
    bodyHeight: 60,
    riderId: "potion_boy",
  },
};

/** Whether the character (CharacterDef.id) has a carry sheet. */
export const canCarry = (id: string): boolean => Object.prototype.hasOwnProperty.call(CARRY_SHEETS, id);

/** Whether `carrierId` can carry `riderId` (only potion_boy with bat_girl, in either direction). */
export const canCarryPair = (carrierId: string, riderId: string): boolean =>
  canCarry(carrierId) && CARRY_SHEETS[carrierId].riderId === riderId;

/**
 * Frame to show `clock` seconds after the carry started: the climb-on intro once, then standing (frame 5) or the walk
 * loop (frames 6-12, driven by `walkClock`, the seconds spent walking).
 */
export function carryFrame(clock: number, moving: boolean, walkClock: number): number {
  const t = Math.max(0, clock);
  if (t < CARRY_INTRO_FRAMES / CARRY_INTRO_FPS) return Math.min(CARRY_INTRO_FRAMES - 1, Math.floor(t * CARRY_INTRO_FPS));
  if (!moving) return CARRY_IDLE_FRAME;
  return CARRY_IDLE_FRAME + 1 + (Math.floor(Math.max(0, walkClock) * CARRY_WALK_FPS) % CARRY_WALK_FRAMES);
}
