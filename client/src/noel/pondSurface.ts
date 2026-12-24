import type Phaser from "phaser";
import { WATER, areaOf } from "@boba/shared";

/** Snow melts over this many px below the water line. */
const MELT_PX = 16;

/**
 * How much of a snowflake at screen height `y` still shows: at the pond (a view into the water) flakes melt on the
 * surface instead of falling on below it. 1 everywhere else.
 */
export function snowShare(scene: Phaser.Scene, y: number): number {
  const cam = scene.cameras.main;
  if (areaOf({ x: cam.scrollX + cam.width / 2, y: cam.scrollY + cam.height / 2 }) !== "pond") return 1;
  return Math.min(1, Math.max(0, 1 - (y + cam.scrollY - WATER.top) / MELT_PX));
}
