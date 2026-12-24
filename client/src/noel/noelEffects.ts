import { isTouchDevice } from "../input/TouchControls";

/**
 * Everything in the Noel visuals that only costs drawing time and can be turned down, in one place. The scene reads
 * it on every frame, so other numbers show at once; the lobby needs a `refreshNoelLobby()` after a change.
 *
 * The "Đồ hoạ" menu plugs in here: make `noelEffects` pick the numbers of the player's level. What is not listed
 * (snowy ground and roofs, trees, snowmen, gifts, hats, the strings of lights themselves) stays at every level.
 */
export interface NoelEffects {
  /** Falling snowflakes in the scene; 0 = none. */
  flakes: number;
  /** Warm light around the strings of lights and the trees at night. */
  glow: boolean;
  /** The bulbs drawn a second time above the night tint, so they shine in the dark. */
  bulbShine: boolean;
  /** Bulbs and trees blink, and the light at night wavers a little. */
  twinkle: boolean;
  /** Soft light around the bulbs and the tree in the lobby (CSS shadows, drawn again whenever they blink). */
  lobbyGlow: boolean;
}

const DESKTOP: NoelEffects = { flakes: 90, glow: true, bulbShine: true, twinkle: true, lobbyGlow: true };
const TOUCH: NoelEffects = { ...DESKTOP, flakes: 36 };

/** The numbers in use now. Read it when drawing, don't keep it. */
export const noelEffects = (): NoelEffects => (isTouchDevice() ? TOUCH : DESKTOP);

/** Light around a string of lights (one per piece) and a tree, and how strongly the bulbs shine, at full night. */
export const STRING_GLOW = { radius: 58, strength: 0.26, color: 0xffc677 };
export const TREE_GLOW = { radius: 74, strength: 0.42, color: 0xffd08a };
export const BULB_SHINE = 0.75;
/** How far the light wavers around its strength, and how fast. */
export const TWINKLE = { share: 0.12, speed: 2.1 };
