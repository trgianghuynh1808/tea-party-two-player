// Pet decorations (T3): the run strip of each pet kind is loaded once in preload; one looping run animation per kind
// is created on first use. Roaming rules live in shared/src/pets.ts.

import Phaser from "phaser";
import { DECORATION_CATALOG, type DecorationDef, type PetDef } from "@boba/shared";

export const petTextureKey = (kind: string) => `pet-${kind}`;
export const petRunAnimKey = (kind: string) => `pet-run-${kind}`;

/** Load every pet run strip (a few small files; scene preload). */
export function preloadPetTextures(scene: Phaser.Scene): void {
  for (const def of DECORATION_CATALOG) {
    if (!def.pet) continue;
    const key = petTextureKey(def.kind);
    if (!scene.textures.exists(key)) scene.load.spritesheet(key, def.pet.sheet, { frameWidth: def.pet.frameWidth, frameHeight: def.pet.frameHeight });
  }
}

/** The looping run animation of a pet kind (created once). */
export function ensurePetAnim(scene: Phaser.Scene, kind: string, pet: PetDef): string {
  const animKey = petRunAnimKey(kind);
  if (!scene.anims.exists(animKey)) {
    scene.anims.create({
      key: animKey,
      frames: scene.anims.generateFrameNumbers(petTextureKey(kind), { start: 0, end: pet.frames - 1 }),
      frameRate: pet.fps,
      repeat: -1,
    });
  }
  return animKey;
}

/** The roaming sprite of a pet piece, standing on the footprint bottom (feet at the last row), or undefined while its strip is not loaded. */
export function makePetSprite(scene: Phaser.Scene, def: DecorationDef): Phaser.GameObjects.Sprite | undefined {
  const pet = def.pet;
  if (!pet || !scene.textures.exists(petTextureKey(def.kind))) return undefined;
  ensurePetAnim(scene, def.kind, pet);
  const sprite = scene.add.sprite(0, def.height / 2, petTextureKey(def.kind), pet.idleFrame);
  return sprite.setOrigin(0.5, 1).setScale((def.imageHeight ?? pet.frameHeight) / pet.frameHeight);
}
