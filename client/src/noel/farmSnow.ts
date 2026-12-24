import type Phaser from "phaser";
import { farmSnowKey } from "./noelArt";
import { isNoelThemeOn } from "./noelRules";

/** The snowy picture standing in for a piece of garden scenery (same size and place); undefined = keep the usual one. */
export function noelFarmArt(scene: Phaser.Scene, art: string): string | undefined {
  if (!isNoelThemeOn()) return undefined;
  const key = farmSnowKey(art);
  return scene.textures.exists(key) ? key : undefined;
}

/** Hat direction of a frame of a garden worker's sheet: columns front, left side, back (see farmWorkerArt). */
export const noelWorkerFacing = (frame: number): number => [0, 1, 3][frame % 3];
