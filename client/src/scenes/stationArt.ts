import { StationType, type StationDef } from "@boba/shared";

/** Machines, cookers and shelves stand on the bottom edge of their station box and rise this far above it (px). */
export const STATION_ART_RISE = 16;

/** Picture (see sceneArt.ts) of a station with a counter of its own: tea machines, cookers, crates, shelves. */
export function counterArt(def: StationDef): string | undefined {
  if (def.type === StationType.CupShelf) return "station-cup_shelf";
  if (def.type === StationType.Machine && def.ingredient) return `station-${def.ingredient}`;
  if (def.type === StationType.Cooker && def.process) return `kitchen-${def.process}`;
  if (def.type === StationType.Crate) return "kitchen-crate";
  if (def.type === StationType.Shelf) return "kitchen-shelf";
  return undefined;
}

/** Tables: the picture that fits the station box, and where cups stand on its top (share of the height from the top). */
const TABLE_ART: Partial<Record<StationType, { art: (def: StationDef) => string; topCentre: number }>> = {
  [StationType.Counter]: { art: () => "table", topCentre: 0.25 },
  [StationType.DeliveryCounter]: { art: (def) => (def.width > 150 ? "stall-180" : "stall-150"), topCentre: 0.28 },
};

export function tableArt(def: StationDef): { art: string; topCentre: number } | undefined {
  const table = TABLE_ART[def.type];
  return table && { art: table.art(def), topCentre: table.topCentre };
}

/** A station's body as drawn right now (test hook). */
export interface StationBodyInfo {
  id: string;
  art: string | undefined;
  visible: boolean;
  /** Left edge, world px. */
  left: number;
  width: number;
  height: number;
}
