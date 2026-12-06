// Umbrella held by outdoor characters while it rains (task T142). One Image per PlayerView, drawn behind the
// character sprite; on the view of the person who carries or cradles it sits over the rider's head (the rider holds it).
// The sprite is cut from client/assets-src/sheets/umbrella-t142.jpg with cutout_white.py into public/assets/items/umbrella.png (228x209, yellow canopy on top, curved handle below).

import Phaser from "phaser";
import { HEAD_Y } from "./characterArt";

export const UMBRELLA_TEXTURE_KEY = "item-umbrella";
const UMBRELLA_FILE = "assets/items/umbrella.png";

/** Umbrella width on screen (world px); the height follows the image ratio. */
export const UMBRELLA_WIDTH_PX = 46;

/** Where the umbrella sits: standing, on the carried player's head (piggyback) or the cradled player's head (arms). */
export type UmbrellaMode = "stand" | "carry" | "cradle";

/**
 * Image centre per mode, relative to the PlayerView container (origin = the feet's collision centre). `dx` is
 * mirrored when facing right (the carry and cradle sheets face left and are flipped for right).
 * `nameLift` raises the name label so the canopy does not hide it.
 */
export const UMBRELLA_PLACEMENT: Record<UmbrellaMode, { dx: number; y: number; nameLift: number }> = {
  stand: { dx: 0, y: HEAD_Y - 2, nameLift: 28 },
  carry: { dx: 7, y: HEAD_Y - 20, nameLift: 28 },
  cradle: { dx: 10, y: HEAD_Y - 16, nameLift: 28 },
};

/** Load the umbrella sprite once (scene preload). */
export function preloadUmbrellaTexture(scene: Phaser.Scene): void {
  if (!scene.textures.exists(UMBRELLA_TEXTURE_KEY)) scene.load.image(UMBRELLA_TEXTURE_KEY, UMBRELLA_FILE);
}
