// Hug sheet (T136): potion_boy and bat_girl hug each other. ONE sheet of equal frames draws BOTH people in a single
// sprite, put between them on the PlayerView of one of the two (the anchor); the other view hides its body. The
// sheet is drawn with potion_boy on the left and bat_girl on the right (the client flips it when potion_boy stands
// on the right). Frames 0-7: bat_girl steps in and hugs (played once, from the moment the hug starts), frames 8-15:
// the hug loop.

export interface HugSheet {
  /** Path under client/public. */
  sheet: string;
  frameWidth: number;
  frameHeight: number;
  frames: number;
  /** Row of the lowest pixel of the feet in a frame. */
  feetRow: number;
  /** Height of a standing figure in px (same as the walk sheet's bodyHeight), used to scale the pair like the walk sprite. */
  bodyHeight: number;
}

export const HUG_FRAME_W = 64;
export const HUG_FRAME_H = 64;
/** Frames 0-7: the way into the hug, played once. */
export const HUG_INTRO_FRAMES = 8;
/** Frames 8-15: the hug loop. */
export const HUG_LOOP_FRAMES = 8;
export const HUG_INTRO_FPS = 6;
export const HUG_LOOP_FPS = 3;
/** The other person must be within this distance (px, same area) to be hugged. */
export const HUG_REACH = 110;
/** Distance (px) between the two people once the hug starts (the other one is pulled this close). */
export const HUG_GAP = 28;

/** potion_boy on the left, bat_girl on the right (when not flipped). */
export const HUG_SHEET: HugSheet = {
  sheet: "/assets/characters/hug.png",
  frameWidth: HUG_FRAME_W,
  frameHeight: HUG_FRAME_H,
  frames: HUG_INTRO_FRAMES + HUG_LOOP_FRAMES,
  feetRow: 61,
  bodyHeight: 60,
};

/** Whether the character (CharacterDef.id) is one of the two looks on the hug sheet. */
export const canHug = (id: string): boolean => id === "potion_boy" || id === "bat_girl";

/** Whether two characters (CharacterDef.id) can hug: potion_boy with bat_girl, in either order. */
export const canHugPair = (a: string, b: string): boolean => canHug(a) && canHug(b) && a !== b;

/** Frame to show `clock` seconds after the hug started: the intro once, then the loop. */
export function hugFrame(clock: number): number {
  const t = Math.max(0, clock);
  const introSeconds = HUG_INTRO_FRAMES / HUG_INTRO_FPS;
  if (t < introSeconds) return Math.min(HUG_INTRO_FRAMES - 1, Math.floor(t * HUG_INTRO_FPS));
  return HUG_INTRO_FRAMES + (Math.floor((t - introSeconds) * HUG_LOOP_FPS) % HUG_LOOP_FRAMES);
}
