import { gfx } from "../graphics";
import { isTouchDevice } from "../input/TouchControls";

/**
 * Everything in the Noel visuals that only costs drawing time and can be turned down, in one place. The scene reads
 * it on every frame, so other numbers show at once; the lobby needs a `refreshNoelLobby()` after a change.
 *
 * The numbers come from the "Đồ hoạ" menu's table (graphics.ts). What is not listed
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

/** The numbers of the player's graphics level, now. Read it when drawing, don't keep it. */
export function noelEffects(): NoelEffects {
  const { noelFlakes, noelFlakesTouch, noelGlow, noelTwinkle } = gfx();
  return { flakes: isTouchDevice() ? noelFlakesTouch : noelFlakes, glow: noelGlow, bulbShine: noelGlow, twinkle: noelTwinkle, lobbyGlow: noelGlow };
}

/** Light around a string of lights (one per piece) and a tree, and how strongly the bulbs shine, at full night. */
export const STRING_GLOW = { radius: 58, strength: 0.26, color: 0xffc677 };
export const TREE_GLOW = { radius: 74, strength: 0.42, color: 0xffd08a };
export const BULB_SHINE = 0.75;
/** How far the light wavers around its strength, and how fast. */
export const TWINKLE = { share: 0.12, speed: 2.1 };
