import Phaser from "phaser";
import { RESTAURANT, RESTAURANT_EXIT_ZONE } from "@boba/shared";
import { addSceneArt } from "./sceneArt";

const ROOM_DEPTH = -1000;
const SIGN_DEPTH = -899;
const MAT_DEPTH = -890;

/**
 * The restaurant's interior (static): one picture with the tiled floor, the wooden dining room in the open middle, the
 * back wall and the sign board; the sign's lettering and the doormat out to the yard. Stations are drawn by ShopScene
 * like the tea shop's.
 */
export class RestaurantView {
  /** Doormat on the bottom edge, at the centre of the room: stepping on it goes out to the yard. */
  readonly exitMat: { mat: Phaser.GameObjects.Image; label: Phaser.GameObjects.Text };

  constructor(scene: Phaser.Scene, fs: (px: number) => string) {
    const R = RESTAURANT;
    addSceneArt(scene, R.x, R.y, "room-rest", 0xe6cdb0).setOrigin(0).setDepth(ROOM_DEPTH);
    scene.add
      .text(R.x + R.width / 2, R.y + 38, "🍽️ Nhà hàng", { fontFamily: "sans-serif", fontSize: fs(22), fontStyle: "bold", color: "#fdf6ec" })
      .setOrigin(0.5)
      .setDepth(SIGN_DEPTH);
    this.exitMat = addExitMat(scene, (RESTAURANT_EXIT_ZONE.left + RESTAURANT_EXIT_ZONE.right) / 2, R.y + R.height, fs(11));
  }
}

/** The doormat of an interior, lying on its bottom edge. */
export function addExitMat(scene: Phaser.Scene, x: number, bottom: number, fontSize: string) {
  const mat = addSceneArt(scene, x, bottom - 10, "mat-in", 0xcc5847).setDepth(MAT_DEPTH);
  const label = scene.add
    .text(x, bottom - 10, "⬇ Ra sân", { fontFamily: "sans-serif", fontSize, fontStyle: "bold", color: "#fdf6ec" })
    .setOrigin(0.5)
    .setDepth(MAT_DEPTH + 1);
  return { mat, label };
}
