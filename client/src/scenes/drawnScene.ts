import Phaser from "phaser";

/**
 * Leaving a room: Phaser keeps one camera for every `Graphics.generateTexture`, and it remembers the scene and the
 * objects it drew last, which would keep the whole old game in memory. It gets a new scene with the next drawing.
 */
export function forgetDrawnScene() {
  const camera = Phaser.GameObjects.Graphics.TargetCamera;
  camera.renderList.length = 0;
  Object.assign(camera, { scene: null, sceneManager: null, scaleManager: null, cameraManager: null });
}
