import { gfx } from "../graphics";
import { isTouchDevice } from "../input/TouchControls";

/** Everything in the Tet visuals that costs drawing time. The levels are the Noel ones of the "Đồ hoạ" menu (graphics.ts). */
export interface TetEffects {
  /** Falling blossoms; 0 = none. */
  petals: number;
  fireworks: boolean;
  /** Warm light around the lanterns at night. */
  glow: boolean;
}

const PETALS_PER_FLAKE = 0.4;
const stillness = window.matchMedia("(prefers-reduced-motion: reduce)");

/** The numbers of the player's graphics level, now. Read it when drawing, don't keep it. */
export function tetEffects(): TetEffects {
  const { noelFlakes, noelFlakesTouch, noelGlow } = gfx();
  const flakes = isTouchDevice() ? noelFlakesTouch : noelFlakes;
  return { petals: Math.round(flakes * PETALS_PER_FLAKE), fireworks: flakes > 0 && !stillness.matches, glow: noelGlow };
}
