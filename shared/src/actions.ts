// What characters do besides walking: speeds of the looping actions, and how close two players must be to carry, hold,
// hug or kiss each other. The poses are drawn by client/src/fashion/playerView.ts.

/** Frames per second. */
export const DANCE_FPS = 6;
export const TANTRUM_FPS = 5;

/** The other person must be within this distance (px, same area) to be carried or held in the arms. */
export const CARRY_REACH = 110;
export const HUG_REACH = 110;
export const KISS_REACH = 110;
/** Distance (px) between two people while they hug or kiss (the other one is pulled this close). */
export const HUG_GAP = 28;
export const KISS_GAP = 28;
