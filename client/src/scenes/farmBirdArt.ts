import type Phaser from "phaser";

export const FARM_BIRD_TEXTURE_KEY = "farm-bird-fire";

// Four right-facing poses cut from farm-bird-t93.jpg, with their chests aligned at (60, 57).
export function preloadFarmBirdTexture(scene: Phaser.Scene): void {
  if (!scene.textures.exists(FARM_BIRD_TEXTURE_KEY)) {
    scene.load.spritesheet(FARM_BIRD_TEXTURE_KEY, "assets/farm/birds/fire-bird.png", {
      frameWidth: 120,
      frameHeight: 100,
    });
  }
}
