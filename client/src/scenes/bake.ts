import Phaser from "phaser";
import { graphicsBox } from "./offscreen";

/** Phones may refuse larger textures. */
const MAX_TEXTURE_PX = 2048;

/**
 * Turn a finished, never-changing drawing into one picture and return it (or `g` itself if that can't be done): Phaser
 * cuts a Graphics into triangles again on every frame. One texture px per world px, like the 960x600 canvas, which CSS
 * scales up on every screen. The picture is a canvas, so Phaser uploads it again after a lost WebGL context, and it goes
 * with the game when leaving the room. Gradients can't be baked: draw them on a Graphics of their own.
 */
export function bake(g: Phaser.GameObjects.Graphics, key: string): Phaser.GameObjects.Image | Phaser.GameObjects.Graphics {
  const { scene } = g;
  const box = graphicsBox(g);
  if (!box || box.width > MAX_TEXTURE_PX || box.height > MAX_TEXTURE_PX) return g;
  const { x, y, depth } = g;
  if (!scene.textures.exists(key)) {
    // generateTexture scrolls by the drawing's own position: without a scroll factor the position moves the box to the corner.
    g.setScrollFactor(0).setPosition(-box.x, -box.y);
    g.generateTexture(key, box.width, box.height);
  }
  const image = scene.add.image(x + box.x, y + box.y, key).setOrigin(0).setDepth(depth);
  // Keep its turn among the objects of the same depth.
  scene.children.moveTo(image, scene.children.getIndex(g));
  g.destroy();
  return image;
}

/**
 * Leaving a room: Phaser keeps one camera for every `Graphics.generateTexture`, and it remembers the scene and the
 * objects it drew last, which would keep the whole old game in memory. It gets a new scene with the next drawing.
 */
export function forgetDrawnScene() {
  const camera = Phaser.GameObjects.Graphics.TargetCamera;
  camera.renderList.length = 0;
  Object.assign(camera, { scene: null, sceneManager: null, scaleManager: null, cameraManager: null });
}
