import type Phaser from "phaser";

export const FARM_BIRD_TEXTURE_KEY = "farm-bird-fire";
const ICE_BIRD_TEXTURE_KEY = "farm-bird-ice";

export function farmBirdTextureKey(level: number): string {
  return level === 4 ? ICE_BIRD_TEXTURE_KEY : FARM_BIRD_TEXTURE_KEY;
}

// Each sheet has four right-facing poses with their chests aligned at (60, 57).
export function preloadFarmBirdTexture(scene: Phaser.Scene): void {
  const sheets = [
    [FARM_BIRD_TEXTURE_KEY, "fire-bird.png"],
    [ICE_BIRD_TEXTURE_KEY, "ice-bird.png"],
  ] as const;
  for (const [key, file] of sheets) {
    if (scene.textures.exists(key)) continue;
    scene.load.spritesheet(key, `assets/farm/birds/${file}`, {
      frameWidth: 120,
      frameHeight: 100,
    });
  }
}
