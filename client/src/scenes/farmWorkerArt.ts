// The hired garden workers' walking sprites (task T85), cut from the white-background sheet by
// client/assets-src/tools/cut_farm_workers.py into public/assets/farm/workers as
// <appearance>.png. Each sheet is a fixed 3x2 grid, all cells the same size so the foot anchor is
// consistent and no frame is stretched:
// - columns: 0 front, 1 side (facing left), 2 back
// - rows:    0 stand, 1 step
// The side column is the walk pose (step = the walking frame); front / back share the same layout
// so a facing walking up / down can bob between stand and step. A worker looking right flips the
// side frames horizontally.

import Phaser from "phaser";
import { FARM_WORKER_APPEARANCES, type FarmWorkerAppearance } from "@boba/shared";

export const WORKER_ART_DIR = "assets/farm/workers";
/** Sheet grid (see the module comment above). */
export const WORKER_FRAME_COLS = 3;
export const WORKER_FRAME_ROWS = 2;
/** One cell (source px): every frame of every appearance is drawn at this size. */
export const WORKER_FRAME_WIDTH = 57;
export const WORKER_FRAME_HEIGHT = 64;

/** Which direction a worker faces. */
export type WorkerFacing = "front" | "side" | "back";

/** Sheet column of each facing. */
export const WORKER_FACING_COLUMN: Record<WorkerFacing, number> = { front: 0, side: 1, back: 2 };

/** Frame index in the sheet for a facing and walk step (false = stand, true = step). */
export const workerFrameIndex = (facing: WorkerFacing, step: boolean): number =>
  (step ? 1 : 0) * WORKER_FRAME_COLS + WORKER_FACING_COLUMN[facing];

/** How often the stand/step frames swap while a worker walks (ms; ≈8 steps a second). */
export const WORKER_STEP_MS = 125;

/** Texture key of one appearance's sheet. */
export const workerTextureKey = (appearance: FarmWorkerAppearance): string => `farm-worker-${appearance}`;

/** Load the two worker sheets once (call from the scene's preload; keys are stable for tests). */
export function preloadFarmWorkerTextures(scene: Phaser.Scene): void {
  for (const appearance of FARM_WORKER_APPEARANCES) {
    const key = workerTextureKey(appearance);
    if (!scene.textures.exists(key)) {
      scene.load.spritesheet(key, `${WORKER_ART_DIR}/${appearance}.png`, {
        frameWidth: WORKER_FRAME_WIDTH,
        frameHeight: WORKER_FRAME_HEIGHT,
      });
    }
  }
}
