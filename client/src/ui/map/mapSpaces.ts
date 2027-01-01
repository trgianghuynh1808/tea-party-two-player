import {
  FARM,
  LIVESTOCK,
  OUTDOOR,
  POND,
  RESTAURANT,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  areaOf,
  getHouse,
  houseRoomAt,
  housesOf,
  type Area,
  type MapPlace,
} from "@boba/shared";
import type { BobaShopState } from "@boba/shared/schema";

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One sheet of the map: the street, one of its buildings, or one of the houses. */
export interface MapSpace {
  /** The area's name, or "house:<slot>". */
  key: string;
  area: Area;
  house?: number;
  /** Id of the HouseDef. */
  kind?: string;
  label: string;
  /** The place in the world (px). */
  box: Box;
}

const space = (area: Area, label: string, box: Box): MapSpace => ({ key: area, area, label, box });
const SPACES: readonly MapSpace[] = [
  space("yard", "Đường phố", OUTDOOR),
  space("shop", "Tiệm trà", { x: 0, y: 0, width: WORLD_WIDTH, height: WORLD_HEIGHT }),
  space("restaurant", "Nhà hàng", RESTAURANT),
  space("pond", "Ao cá", POND),
  space("farm", "Vườn rau", FARM),
  space("livestock", "Trại chăn nuôi", LIVESTOCK),
];

/** The sheets with something on them: what isn't bought or open has no places. */
export function mapSpaces(places: readonly MapPlace[], state: BobaShopState): MapSpace[] {
  const houses = places.flatMap((p): MapSpace[] => {
    if (p.kind !== "entry" || p.house === undefined) return [];
    const room = houseRoomAt(p, housesOf(state));
    if (!room) return [];
    const { x, y, width, height } = room;
    return [{ key: `house:${p.house}`, area: "house", house: p.house, kind: p.subject, label: getHouse(p.subject)?.label ?? "Nhà", box: { x, y, width, height } }];
  });
  return [...SPACES.filter((s) => places.some((p) => p.area === s.area)), ...houses];
}

export const isIn = (s: MapSpace, p: { area: Area; house?: number }) => p.area === s.area && (s.area !== "house" || p.house === s.house);

/** Key of the sheet a position is on; "minigame" has none of its own. */
export function spaceKeyAt(p: { x: number; y: number }, state: BobaShopState): string {
  const area = areaOf(p);
  if (area !== "house") return area;
  return `house:${houseRoomAt(p, housesOf(state))?.slot ?? 0}`;
}

/** What an area is called; also for a sheet that isn't there. */
export function spaceLabel(key: string, spaces: readonly MapSpace[]): string {
  if (key === "minigame") return "Leo núi";
  return spaces.find((s) => s.key === key)?.label ?? SPACES.find((s) => s.key === key)?.label ?? "Trong nhà";
}
