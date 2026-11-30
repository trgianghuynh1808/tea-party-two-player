// The garden's pot / plant sprites (task T64), rendered offline from the "Succulents & Cacti"
// GLB pack by client/assets-src/tools/render_farm_plants.py into public/assets/farm as
// <model>-<stage>-<color>.png:
// - model: the species' kebab-case asset name (small-succulent renders Plant_Small -> plant-small)
// - stage: pot (the empty pot) / sprout / seedling / young / grown
// - color: cream / pink / terracotta for pot levels I / II / III
// Sprout images are shared per GLB family, not per species.

import Phaser from "phaser";
import type { FarmCropPhase } from "@boba/shared";

export const FARM_ART_DIR = "assets/farm";

/** The tilled-soil tile (task T66), repeated across a plot's inner area. */
export const FARM_SOIL_TILLED_KEY = "tile-soil-tilled";

/** Species id -> the asset pack's model name; most ids already match, this maps the exceptions. */
const MODEL_OF_SPECIES: Record<string, string> = { "small-succulent": "plant-small" };

/** Which shared sprout image a species shows in its "seed" phase. */
const SPROUT_FAMILY: Record<string, string> = {
  aloe: "sprout-aloe",
  haworthia: "sprout-aloe",
  echeveria: "sprout-crassula",
  "jade-plant": "sprout-crassula",
  "small-succulent": "sprout-crassula",
  "barrel-cactus": "sprout-cactus",
  "saguaro-cactus": "sprout-cactus",
  "bunny-ear-cactus": "sprout-cactus",
  "christmas-cactus": "sprout-cactus",
  "string-of-pearls": "sprout-senecio",
};

/** Pot level 1..3 -> pot colour (I cream, II pink, III terracotta). */
const LEVEL_COLOR: readonly string[] = ["", "cream", "pink", "terracotta"];

/** Growth phase -> sprite stage; "" / "sown" mean "no plant to show yet" (the empty pot). */
const PHASE_STAGE: Partial<Record<FarmCropPhase, "seedling" | "young" | "grown">> = {
  sprout: "seedling",
  mature: "young",
  ripe: "grown",
};

/** Species whose sprites exist in public/assets/farm (the pack's model names). */
const SPECIES_MODELS: readonly string[] = [
  "aloe",
  "echeveria",
  "haworthia",
  "jade-plant",
  "plant-small",
  "barrel-cactus",
  "saguaro-cactus",
  "bunny-ear-cactus",
  "christmas-cactus",
  "string-of-pearls",
];
const SPECIES_STAGES: readonly ("pot" | "seedling" | "young" | "grown")[] = ["pot", "seedling", "young", "grown"];
const SPROUT_MODELS: readonly string[] = ["sprout-aloe", "sprout-crassula", "sprout-cactus", "sprout-senecio"];
const ART_COLORS: readonly string[] = ["cream", "pink", "terracotta"];

/** Every garden sprite file, once each: 10 species x 4 stages + 4 sprout families, x 3 colours. */
export const FARM_ART_KEYS: readonly string[] = [
  ...SPECIES_MODELS.flatMap((model) => SPECIES_STAGES.flatMap((stage) => ART_COLORS.map((c) => `${model}-${stage}-${c}`))),
  ...SPROUT_MODELS.flatMap((family) => ART_COLORS.map((c) => `${family}-sprout-${c}`)),
];

/**
 * The texture key of one plot's current picture: undefined = no sprite for this species /
 * phase (legacy crops), "" phase or "sown" = the empty pot in the pot level's colour.
 */
export function farmArtKey(species: string, phase: FarmCropPhase | "", level: number): string | undefined {
  const color = LEVEL_COLOR[Math.min(Math.max(level, 1), LEVEL_COLOR.length - 1)];
  const model = MODEL_OF_SPECIES[species] ?? species;
  if (!phase || phase === "sown") return `${model}-pot-${color}`;
  if (phase === "seed") return SPROUT_FAMILY[species] ? `${SPROUT_FAMILY[species]}-sprout-${color}` : undefined;
  const stage = PHASE_STAGE[phase];
  return stage ? `${model}-${stage}-${color}` : undefined;
}

/** The sprite's URL (DOM thumbnails in FarmPanel use this); undefined = no sprite. */
export const farmArtUrl = (species: string, phase: FarmCropPhase | "", level: number): string | undefined => {
  const key = farmArtKey(species, phase, level);
  return key ? `${FARM_ART_DIR}/${key}.png` : undefined;
};

/**
 * The texture key of the shared empty pot at `level` — the aloe pot in the level's colour.
 * Every pot looks the same now (the sown seed decides the species), so the whole garden and
 * the shop's pot thumbnail share this one sprite. Already part of FARM_ART_KEYS / preload.
 */
export const farmPotArtKey = (level: number): string => {
  const color = LEVEL_COLOR[Math.min(Math.max(level, 1), LEVEL_COLOR.length - 1)];
  return `aloe-pot-${color}`;
};

/** The shared empty pot's URL (the shop's pot button thumbnail uses this). */
export const farmPotArtUrl = (level: number): string => `${FARM_ART_DIR}/${farmPotArtKey(level)}.png`;

/** Load every garden sprite once (call from the scene's preload; keys are the file stems). */
export function preloadFarmTextures(scene: Phaser.Scene): void {
  for (const key of FARM_ART_KEYS) {
    if (!scene.textures.exists(key)) scene.load.image(key, `${FARM_ART_DIR}/${key}.png`);
  }
  if (!scene.textures.exists(FARM_SOIL_TILLED_KEY)) {
    scene.load.image(FARM_SOIL_TILLED_KEY, `${FARM_ART_DIR}/tile_soil_tilled.png`);
  }
}
