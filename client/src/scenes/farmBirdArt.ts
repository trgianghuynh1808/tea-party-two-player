import type Phaser from "phaser";

export const FARM_BIRD_TEXTURE_KEY = "farm-bird-fire";
const ICE_BIRD_TEXTURE_KEY = "farm-bird-ice";
export const BIRD_ART_DIR = "assets/farm/birds";

/** Sheet file of a bird look (1 = fire, 2 = ice). */
export function farmBirdSheetUrl(level: number): string {
  return `${BIRD_ART_DIR}/${level === 2 ? "ice-bird.png" : "fire-bird.png"}`;
}

export function farmBirdTextureKey(level: number): string {
  return level === 2 ? ICE_BIRD_TEXTURE_KEY : FARM_BIRD_TEXTURE_KEY;
}

// Each sheet has four right-facing poses with their chests aligned at (60, 57).
export function preloadFarmBirdTexture(scene: Phaser.Scene): void {
  const sheets = [
    [FARM_BIRD_TEXTURE_KEY, "fire-bird.png"],
    [ICE_BIRD_TEXTURE_KEY, "ice-bird.png"],
  ] as const;
  for (const [key, file] of sheets) {
    if (scene.textures.exists(key)) continue;
    scene.load.spritesheet(key, `${BIRD_ART_DIR}/${file}`, {
      frameWidth: 120,
      frameHeight: 100,
    });
  }
}
