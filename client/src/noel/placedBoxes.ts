import type { Room } from "@colyseus/sdk";
import {
  areaOf,
  cellRect,
  getBuildTile,
  getDecorationDef,
  houseBox,
  houseList,
  housesOf,
  parseTileKey,
  type Area,
} from "@boba/shared";
import type { BobaShopState } from "@boba/shared/schema";

/** About the tallest outdoor prop (tree) as drawn. */
const OUTDOOR_PROP_PX = 80;

export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
export const overlaps = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** Everything players have placed in this area, as big as it is drawn: an event's pieces keep clear of it. */
export function placedBoxes(room: Room<BobaShopState>, area: Area): Box[] {
  const boxes: Box[] = [];
  const { decorations, tiles } = room.state;
  if (area === "shop" || area === "restaurant") {
    decorations?.forEach((d) => {
      const def = getDecorationDef(d.kind);
      if (!def || def.layer === "wall" || areaOf(d) !== area) return;
      const bottom = d.y + def.height / 2;
      const height = Math.max(def.height, def.imageHeight ?? 0);
      boxes.push({ left: d.x - def.width / 2, right: d.x + def.width / 2, top: bottom - height, bottom });
    });
  } else if (area === "yard") {
    // Nothing can be built on the lots, but a tall house beside or below the shop's lot reaches over it.
    boxes.push(...houseList(housesOf(room.state)).flatMap((house) => houseBox(house) ?? []));
  } else if (area === "farm") {
    tiles?.forEach((kind, key) => {
      const cell = parseTileKey(key);
      if (!cell) return;
      const r = cellRect(cell.cx, cell.cy);
      if (areaOf({ x: r.left, y: r.top }) !== "farm") return;
      const def = getBuildTile(kind);
      const decor = def?.decor ? getDecorationDef(def.decor) : undefined;
      const height = decor ? (decor.imageHeight ?? decor.height) : def?.shape === "prop" ? OUTDOOR_PROP_PX : 0;
      boxes.push({ left: r.left, right: r.right, top: Math.min(r.top, r.bottom - height), bottom: r.bottom });
    });
  }
  return boxes;
}
