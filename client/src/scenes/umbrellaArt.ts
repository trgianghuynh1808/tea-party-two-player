// Umbrella held by outdoor characters while it rains (task T142). One Image per PlayerView, drawn behind the
// character sprite; on the view of the person who carries or cradles it sits over the rider's head (the rider holds it).
// The sprite is cut from client/assets-src/sheets/umbrella-t142.jpg with cutout_white.py into public/assets/items/umbrella.png (228x209, yellow canopy on top, curved handle below).

import Phaser from "phaser";

export const UMBRELLA_TEXTURE_KEY = "item-umbrella";
const UMBRELLA_FILE = "assets/items/umbrella.png";

/** Umbrella width on screen (world px); the height follows the image ratio. */
export const UMBRELLA_WIDTH_PX = 58;

/** Where the umbrella sits: standing, on the carried player's head (piggyback) or the cradled player's head (arms). */
export type UmbrellaMode = "stand" | "carry" | "cradle";

/**
 * Image centre per mode: `dx` from the feet (mirrored when facing right, like the carry and cradle pictures) and `dy`
 * from the top of the head as drawn (PlayerBody.top). `nameLift` raises the name label so the canopy does not hide it.
 */
export const UMBRELLA_PLACEMENT: Record<UmbrellaMode, { dx: number; dy: number; nameLift: number }> = {
  stand: { dx: 0, dy: 2, nameLift: 26 },
  carry: { dx: 12, dy: 2, nameLift: 26 },
  cradle: { dx: 14, dy: 4, nameLift: 26 },
};

/** Load the umbrella sprite once (scene preload). */
export function preloadUmbrellaTexture(scene: Phaser.Scene): void {
  if (!scene.textures.exists(UMBRELLA_TEXTURE_KEY)) scene.load.image(UMBRELLA_TEXTURE_KEY, UMBRELLA_FILE);
}
