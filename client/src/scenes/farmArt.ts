// The garden's plant sprites (cut from the crop sheet by client/assets-src/tools/cut_farm_crops.py)
// live in public/assets/farm/crops as <crop id>-<stage>.png, stage = young / mature / ripe / item:
// - young: the seed / sprout phases (also the seed's thumbnail in the UI)
// - mature / ripe: the growing plant
// - item: the harvested produce (warehouse, shop)
// The "sown" phase (waiting for water) shows the young sprout too, standing on the tilled soil.

import Phaser from "phaser";
import { FARM_CROPS, type FarmCropPhase } from "@boba/shared";

export const FARM_ART_DIR = "assets/farm";
export const FARM_CROP_ART_DIR = `${FARM_ART_DIR}/crops`;

/** The tilled-soil picture (one image per plot cell, 165x148). */
export const FARM_SOIL_TILLED_KEY = "plot-soil-tilled";

export type FarmArtStage = "young" | "mature" | "ripe" | "item";
const ART_STAGES: readonly FarmArtStage[] = ["young", "mature", "ripe", "item"];

const DEFAULT_PEST_KEY = "pest-green-beetle";
/** Which of the 6 pest sprites each crop shows (cosmetic): explicit, grouped by kind of plant. */
const PEST_ART_BY_SPECIES = new Map<string, string>([
  // vegetables and roots
  ["lettuce", "pest-green-beetle"],
  ["cauliflower", "pest-green-beetle"],
  ["potato", "pest-green-beetle"],
  ["sweet-potato", "pest-green-beetle"],
  ["mushroom", "pest-green-beetle"],
  ["carrot", "pest-red-ladybug"],
  ["tomato", "pest-red-ladybug"],
  ["chili", "pest-red-ladybug"],
  ["strawberry", "pest-red-ladybug"],
  ["watermelon", "pest-red-ladybug"],
  // flowers and sweet fruit
  ["rose", "pest-yellow-bee"],
  ["jasmine", "pest-yellow-bee"],
  ["cotton", "pest-yellow-bee"],
  ["lemon", "pest-yellow-bee"],
  ["pineapple", "pest-yellow-bee"],
  // orchard fruit
  ["peach", "pest-pink-butterfly"],
  ["plum", "pest-pink-butterfly"],
  ["grape", "pest-pink-butterfly"],
  ["star-apple", "pest-pink-butterfly"],
  // tropical and industrial trees
  ["banana", "pest-blue-fly"],
  ["coconut", "pest-blue-fly"],
  ["rubber-tree", "pest-blue-fly"],
  ["cocoa", "pest-blue-fly"],
  ["coffee", "pest-blue-fly"],
  // grains and cane
  ["corn", "pest-striped-wasp"],
  ["wheat", "pest-striped-wasp"],
  ["rice", "pest-striped-wasp"],
  ["sugarcane", "pest-striped-wasp"],
]);
const PEST_ART_KEYS = new Set(PEST_ART_BY_SPECIES.values());

/** The pest sprite is cosmetic; the crop species still identifies the caught item. */
export function farmPestArtKey(species: string): string {
  return PEST_ART_BY_SPECIES.get(species) ?? DEFAULT_PEST_KEY;
}

/** The pest sprite's URL for a crop species. */
export const farmPestArtUrl = (species: string): string => `${FARM_ART_DIR}/${farmPestArtKey(species)}.png`;

/** Texture key (= file stem) of one crop picture. */
export const farmStageArtKey = (species: string, stage: FarmArtStage): string => `${species}-${stage}`;

/** Every crop picture key, once each: 28 crops x 4 stages. */
export const FARM_ART_KEYS: readonly string[] = FARM_CROPS.flatMap((c) => ART_STAGES.map((s) => farmStageArtKey(c.id, s)));

/**
 * The texture key of one plot's current picture: undefined = nothing to draw (no crop). "sown"
 * (waiting for water), seed and sprout all show the young sprout.
 */
export function farmArtKey(species: string, phase: FarmCropPhase | ""): string | undefined {
  if (!species || !phase) return undefined;
  if (phase === "sown" || phase === "seed" || phase === "sprout") return farmStageArtKey(species, "young");
  return farmStageArtKey(species, phase === "mature" ? "mature" : "ripe");
}

/** The plant picture's URL (DOM thumbnails in FarmPanel use this); undefined = nothing to draw. */
export const farmArtUrl = (species: string, phase: FarmCropPhase | ""): string | undefined => {
  const key = farmArtKey(species, phase);
  return key ? `${FARM_CROP_ART_DIR}/${key}.png` : undefined;
};

/** The seed picture in the warehouse seed grid: the crop's young sprout (the shop uses the item picture). */
export const farmSeedArtUrl = (species: string): string => `${FARM_CROP_ART_DIR}/${farmStageArtKey(species, "young")}.png`;

/** The harvested produce picture (warehouse, shop). */
export const farmItemArtUrl = (species: string): string => `${FARM_CROP_ART_DIR}/${farmStageArtKey(species, "item")}.png`;

/** Load every garden sprite once (call from the scene's preload; keys are the file stems). */
export function preloadFarmTextures(scene: Phaser.Scene): void {
  for (const key of FARM_ART_KEYS) {
    if (!scene.textures.exists(key)) scene.load.image(key, `${FARM_CROP_ART_DIR}/${key}.png`);
  }
  for (const key of PEST_ART_KEYS) {
    if (!scene.textures.exists(key)) scene.load.image(key, `${FARM_ART_DIR}/${key}.png`);
  }
  if (!scene.textures.exists(FARM_SOIL_TILLED_KEY)) {
    scene.load.image(FARM_SOIL_TILLED_KEY, `${FARM_ART_DIR}/plot_soil_tilled.png`);
  }
}
