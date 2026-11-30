// Hand tools briefly shown on a player who just did a garden tending action (task T65):
// hoe (till), shovel (sow), watering can (water), scythe (harvest). The sprites are copied
// as-is from the GARDENING TOOLS pack into public/assets/farm/tools: hoe / shovel / scythe
// have the silver head top-right with the wooden handle down-left, the watering can faces
// right — every tool is flipped horizontally when its player looks left.

import Phaser from "phaser";
import { FARM_TOOL_ACTIONS, type FarmToolAction } from "@boba/shared";

const FARM_TOOL_DIR = "assets/farm/tools";

/** Tending action -> the sprite showing it. */
const TOOL_ART: Record<FarmToolAction, { key: string; file: string }> = {
  till: { key: "farm-tool-hoe", file: "hoe.png" },
  sow: { key: "farm-tool-shovel", file: "shovel.png" },
  water: { key: "farm-tool-watering-can", file: "watering-can.png" },
  harvest: { key: "farm-tool-scythe", file: "scythe.png" },
};

/** Texture key of the tool a tending action shows (read by the test hook). */
export const farmToolTextureKey = (action: FarmToolAction): string => TOOL_ART[action].key;

/** How long (seconds) the tool stays on the doer's hand after the action. */
export const FARM_TOOL_SECONDS = 0.8;

/** The tool's long edge on screen (world pixels); the short side keeps the image ratio. */
export const FARM_TOOL_LONG_EDGE_PX = 24;

/** Load the four tool sprites once (call from the scene's preload; keys are stable for tests). */
export function preloadFarmToolTextures(scene: Phaser.Scene): void {
  for (const action of FARM_TOOL_ACTIONS) {
    const { key, file } = TOOL_ART[action];
    if (!scene.textures.exists(key)) scene.load.image(key, `${FARM_TOOL_DIR}/${file}`);
  }
}
