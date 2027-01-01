/** window event (detail: HouseWallDef kind, ERASE_TOOL, "" = none): what is picked for the walls inside a house. */
export const HOUSE_WALL_TOOL = "house-wall-tool";

/** Pick or drop a tool: the panel (DecorPanel) marks it, the scene (HouseWallBuilder) draws with it. */
export const pickHouseWallTool = (tool: string) => window.dispatchEvent(new CustomEvent<string>(HOUSE_WALL_TOOL, { detail: tool }));
