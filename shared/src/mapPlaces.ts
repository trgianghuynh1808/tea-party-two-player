// The places on the big map and where somebody going there lands. Pure: the client draws the map from `mapPlaces`, the
// server moves people with `planTravel`. A client only ever names a place (its id), never a position.
//
// Everything is derived from the world's constants and the synced state, so what isn't bought or open is not on the list.

import { getDecorationDef, type PlacedDecoration } from "./decor";
import { FARM_LAND_COUNT, farmLandOf } from "./farm";
import { houseDefOf, houseList, houseRect, houseRoom, houseRoomAt, houseWallsOf, doorsWith, housesOf, yardReach, type HouseLike, type HouseSet, type HousesLike } from "./houses";
import { houseReach } from "./houseWalls";
// A cycle, like nowhere else in shared: these are only used inside functions, never while the modules load.
import { INTERACT_RANGE, PLAYER_RADIUS, bedSpots, findInteractTarget, resolveCollisions, seatSpots, type Direction, type RotationGetter } from "./index";
import { LIVESTOCK_BARNS, type LivestockBarnId } from "./livestock";
import { GamePhase, STATIONS, type StationDef } from "./menu";
import { hasMiniGames } from "./minigame";
import { RESTAURANT_STATIONS } from "./restaurant";
import { distanceToBox, footprintBox } from "./seating";
import {
  DOCK,
  FARM_BIRD_NEST,
  FARM_ENTER_ZONE,
  FARM_ENTRY_SPAWN,
  FARM_GATE,
  FARM_LAND_H,
  FARM_LAND_W,
  FARM_NO_BUILD_RECTS,
  FARM_WORKER_HOME,
  FARM_YARD_SPAWN,
  LIVESTOCK,
  LIVESTOCK_BUILDINGS,
  LIVESTOCK_ENTER_ZONE,
  LIVESTOCK_ENTRY_SPAWN,
  LIVESTOCK_GATE,
  LIVESTOCK_YARD_SPAWN,
  MINIGAME_ENTER_ZONE,
  MINIGAME_GATE,
  MINIGAME_YARD_SPAWNS,
  POND_BUILDING,
  POND_ENTER_ZONE,
  POND_ENTRY_SPAWN,
  POND_YARD_SPAWN,
  RESTAURANT,
  RESTAURANT_BUILDING,
  RESTAURANT_ENTER_ZONE,
  RESTAURANT_ENTRY_SPAWN,
  RESTAURANT_YARD_SPAWN,
  SHOP_BUILDING,
  SHOP_ENTER_ZONE,
  SHOP_ENTRY_SPAWN,
  YARD_SPAWN,
  areaOf,
  doorAt,
  farmLandSpot,
  farmReach,
  houseSlotAt,
  inRect,
  samePlace,
  type Area,
  type Rect,
  type TileGetter,
} from "./world";

interface Point {
  x: number;
  y: number;
}

export type MapPlaceKind =
  /** In front of a building or gate on the street; `subject` = the area it leads to, or "minigame". */
  | "door"
  /** Just inside an area. */
  | "entry"
  /** `subject` = station id. */
  | "station"
  /** `subject` = decoration kind (getDecorationDef). */
  | "bed"
  | "seat"
  | "dock"
  /** `subject` = land number, from 0. */
  | "land"
  /** `subject` = LivestockBarnId. */
  | "barn"
  | "mill"
  /** The workers' house of the garden or the livestock farm. */
  | "workers"
  | "nest";

export interface MapPlace {
  /** What MapTravelMessage names. Stays the same while the place exists. */
  id: string;
  kind: MapPlaceKind;
  /** Where people going there end up: never "minigame". */
  area: Area;
  /** Slot of the house it is in, or whose door it is. */
  house?: number;
  /** Vietnamese, ready to show. */
  label: string;
  /** What exactly, see MapPlaceKind. Doors and entries of houses: the HouseDef id. */
  subject?: string;
  /** Middle of the thing itself (world px), for the pin on the map. People land next to it. */
  x: number;
  y: number;
  /** What people must be close to: the thing's foot, or the doormat (world px). */
  box: Rect;
  /** How close. */
  reach: number;
  /** Preferred spot; default: in front of `box`. */
  spot?: Point;
  /** Which way they look; default: at `box`. */
  facing?: Direction;
}

/** What the map depends on. */
export interface MapWorld {
  tiles: TileGetter & { entries(): Iterable<[string, string]> };
  tileRotations?: RotationGetter;
  decorations: Iterable<PlacedDecoration>;
  houses: HousesLike;
  farm: { plots: Iterable<{ id: number; owned: boolean }>; workers: number; birds: number };
  /** undefined = the livestock farm isn't there for this player. */
  livestock?: { barns: readonly string[]; hasMill: boolean };
  /** The mini game gate is there for this player. */
  minigame: boolean;
}

/** BobaShopState as far as the map reads it; what older servers don't have is optional. */
export interface MapState {
  tiles: MapWorld["tiles"];
  tileRotations?: RotationGetter;
  decorations: Iterable<PlacedDecoration>;
  farm: { plots: Iterable<{ id: number; owned: boolean }>; workers: { length: number }; birds: { length: number } };
  house?: HouseLike;
  houses?: HouseSet & { enabled: boolean };
  livestock?: { enabled: boolean; barns: string; hasMill: boolean };
  minigame?: { protocol?: number };
}

/** The world as a client of this version sees it. */
export function mapWorldOf(state: MapState): MapWorld {
  const { tiles, tileRotations, decorations, farm, livestock } = state;
  return {
    tiles,
    tileRotations,
    decorations,
    houses: housesOf(state),
    farm: { plots: farm.plots, workers: farm.workers.length, birds: farm.birds.length },
    livestock: livestock?.enabled ? { barns: livestock.barns.split(",").filter(Boolean), hasMill: livestock.hasMill } : undefined,
    minigame: hasMiniGames(state.minigame),
  };
}

// ---------------------------------------------------------------- The list

/** Close enough to a doormat to step on it (landing keeps DOOR_MARGIN away from it). */
const DOOR_REACH = 60;
/** For things used with the action key: well inside INTERACT_RANGE. */
const USE_REACH = 50;
/** Things worked with from anywhere in their area (panels, taps): near them, or as near as fences let one stand. */
const PANEL_REACH = 120;
/** Entries: room to step aside from furniture. */
const ENTRY_REACH = 60;
/** Doors open for people this close to their mat (handleUseDoor): nobody lands there. */
const DOOR_MARGIN = 24;

const middle = (r: Rect): Point => ({ x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 });
const around = ({ x, y }: Point, w: number, h: number): Rect => ({ left: x - w / 2, top: y - h / 2, right: x + w / 2, bottom: y + h / 2 });
const inFarm = (r: Rect): Rect => ({ left: LIVESTOCK.x + r.left, top: LIVESTOCK.y + r.top, right: LIVESTOCK.x + r.right, bottom: LIVESTOCK.y + r.bottom });

const door = (subject: string, label: string, building: Rect, mat: Rect, spot: Point): MapPlace => ({
  id: `door:${subject}`,
  kind: "door",
  area: "yard",
  label,
  subject,
  ...middle(building),
  box: mat,
  reach: DOOR_REACH,
  spot,
});
const entry = (area: Area, label: string, spot: Point, facing: Direction = "up"): MapPlace => ({
  id: `entry:${area}`,
  kind: "entry",
  area,
  label,
  subject: area,
  x: spot.x,
  y: spot.y,
  box: around(spot, 0, 0),
  reach: ENTRY_REACH,
  spot,
  facing,
});
const station = (area: Area) => (s: StationDef): MapPlace => ({
  id: `station:${s.id}`,
  kind: "station",
  area,
  label: s.label,
  subject: s.id,
  x: s.x,
  y: s.y,
  box: around(s, s.width, s.height),
  reach: USE_REACH,
});

/** Never change. */
const FIXED_PLACES: readonly MapPlace[] = [
  door("shop", "Tiệm trà", SHOP_BUILDING, SHOP_ENTER_ZONE, YARD_SPAWN),
  door("restaurant", "Nhà hàng", RESTAURANT_BUILDING, RESTAURANT_ENTER_ZONE, RESTAURANT_YARD_SPAWN),
  door("pond", "Cổng ao cá", POND_BUILDING, POND_ENTER_ZONE, POND_YARD_SPAWN),
  door("farm", "Cổng vườn rau", FARM_GATE, FARM_ENTER_ZONE, FARM_YARD_SPAWN),
  entry("shop", "Trong tiệm trà", SHOP_ENTRY_SPAWN),
  ...STATIONS.map(station("shop")),
  entry("restaurant", "Trong nhà hàng", RESTAURANT_ENTRY_SPAWN),
  ...RESTAURANT_STATIONS.map(station("restaurant")),
  // The whole dock is for fishing, and it is where people come in.
  { id: "dock", kind: "dock", area: "pond", label: "Bến câu", ...middle(DOCK), box: around(POND_ENTRY_SPAWN, 0, 0), reach: ENTRY_REACH, spot: POND_ENTRY_SPAWN, facing: "down" },
  entry("farm", "Trong vườn rau", FARM_ENTRY_SPAWN, "down"),
];

/** What the house in `slot` is called everywhere on the map: numbered as soon as the yard has more than one. */
export function houseName(houses: readonly (HouseLike | undefined)[], slot: number): string {
  const label = houseDefOf(houses[slot])?.label ?? "Nhà";
  return houses.filter(Boolean).length > 1 ? `${label} (nhà ${slot + 1})` : label;
}

/** Everything on the map right now, street first. */
export function mapPlaces(world: MapWorld): MapPlace[] {
  const places = [...FIXED_PLACES];
  const { farm, livestock } = world;

  const owned = new Set<number>();
  for (const plot of farm.plots) if (plot.owned) owned.add(farmLandOf(plot.id));
  for (let land = 0; land < FARM_LAND_COUNT; land++) {
    if (!owned.has(land)) continue;
    const at = farmLandSpot(land);
    places.push({ id: `land:${land}`, kind: "land", area: "farm", label: `Ô đất ${land + 1}`, subject: String(land), ...at, box: around(at, FARM_LAND_W, FARM_LAND_H), reach: PANEL_REACH });
  }
  if (farm.workers) places.push({ id: "workers:farm", kind: "workers", area: "farm", label: "Nhà nhân viên vườn", ...FARM_WORKER_HOME, box: around(FARM_WORKER_HOME, 60, 10), reach: PANEL_REACH });
  if (farm.birds) places.push({ id: "nest", kind: "nest", area: "farm", label: "Tổ chim", ...FARM_BIRD_NEST, box: around(FARM_BIRD_NEST, 80, 76), reach: PANEL_REACH });

  if (livestock) {
    places.push(door("livestock", "Cổng trại chăn nuôi", LIVESTOCK_GATE, LIVESTOCK_ENTER_ZONE, LIVESTOCK_YARD_SPAWN));
    places.push(entry("livestock", "Trong trại chăn nuôi", LIVESTOCK_ENTRY_SPAWN));
    const building = (id: string, kind: MapPlaceKind, label: string, rect: Rect, subject?: LivestockBarnId) => {
      const box = inFarm(rect);
      places.push({ id, kind, area: "livestock", label, ...(subject ? { subject } : {}), ...middle(box), box, reach: PANEL_REACH });
    };
    for (const barn of LIVESTOCK_BARNS) if (livestock.barns.includes(barn.id)) building(`barn:${barn.id}`, "barn", barn.name, LIVESTOCK_BUILDINGS[barn.id], barn.id);
    if (livestock.hasMill) building("mill", "mill", "Máy xay cám", LIVESTOCK_BUILDINGS.mill);
    // Also before anybody is hired: a tap on it opens the farm's shop.
    building("workers:livestock", "workers", "Nhà nhân viên trại", LIVESTOCK_BUILDINGS.home);
  }
  if (world.minigame) places.push(door("minigame", "Cổng Mini game", MINIGAME_GATE, MINIGAME_ENTER_ZONE, MINIGAME_YARD_SPAWNS[0]));

  const houses = houseList(world.houses);
  /** Houses people can go into, by slot. */
  const open = new Set<number>();
  for (const d of doorsWith(world.houses)) {
    if (d.house === undefined) continue;
    const slot = d.house;
    const def = houseDefOf(houses[slot])!;
    const name = houseName(houses, slot);
    open.add(slot);
    const own = { house: slot, subject: def.id };
    places.push({ ...door(`house:${slot}`, name, houseRect(houses[slot])!, d.enter, d.outsideSpawn), ...own });
    places.push({ ...entry("house", `Trong ${name}`, d.insideSpawn), id: `entry:house:${slot}`, ...own });
  }

  const furniture = (kind: "bed" | "seat", piece: PlacedDecoration) => {
    const box = footprintBox(piece);
    const area = areaOf(piece);
    const slot = area === "house" ? houseRoomAt(piece, world.houses)?.slot : undefined;
    if (!box || (slot !== undefined && !open.has(slot))) return;
    places.push({
      id: `${kind}:${piece.id}`,
      kind,
      area,
      ...(slot === undefined ? {} : { house: slot }),
      label: getDecorationDef(piece.kind)!.label,
      subject: piece.kind,
      x: piece.x,
      y: piece.y,
      box,
      reach: USE_REACH,
    });
  };
  for (const bed of bedSpots(world.decorations, world.tiles.entries())) furniture("bed", bed);
  for (const seat of seatSpots(world.decorations, world.tiles.entries(), world.tileRotations)) furniture("seat", seat);
  return places;
}

// ---------------------------------------------------------------- Where people land

/** Grid of the walk check where nothing can be built (px). */
const WALK_STEP = 4;
/** Distance between the spots tried around a place (px). */
const SPOT_STEP = 6;

type Reach = (p: Point) => boolean;
const anywhere: Reach = () => true;

/** Where one can walk from `from` in an area whose walls never change. */
function walkFrom(from: Point, { left, top, right, bottom }: Rect): Reach {
  const cols = Math.ceil((right - left) / WALK_STEP) + 1;
  const rows = Math.ceil((bottom - top) / WALK_STEP) + 1;
  const seen = new Uint8Array(cols * rows);
  const queue: [number, number][] = [[Math.round((from.x - left) / WALK_STEP), Math.round((from.y - top) / WALK_STEP)]];
  while (queue.length) {
    const [col, row] = queue.pop()!;
    if (col < 0 || row < 0 || col >= cols || row >= rows || seen[row * cols + col]) continue;
    if (!staysPut({ x: left + col * WALK_STEP, y: top + row * WALK_STEP })) continue;
    seen[row * cols + col] = 1;
    queue.push([col + 1, row], [col - 1, row], [col, row + 1], [col, row - 1]);
  }
  return ({ x, y }) => {
    const [col, row] = [Math.floor((x - left) / WALK_STEP), Math.floor((y - top) / WALK_STEP)];
    for (const r of [row, row + 1]) for (const c of [col, col + 1]) if (r >= 0 && c >= 0 && r < rows && c < cols && seen[r * cols + c]) return true;
    return false;
  };
}

/** Out of the stations and walls that stand at `p`, as when walking. */
const pushedOut = (p: Point, world?: MapWorld): Point => resolveCollisions(p, world?.tiles, world?.houses, !!world?.livestock, world?.minigame);
/** Nothing pushes somebody standing there away. */
function staysPut(p: Point, world?: MapWorld): boolean {
  const at = pushedOut(p, world);
  return Math.hypot(at.x - p.x, at.y - p.y) < 0.01;
}

const fixedReach = new Map<Area, Reach>();
/** Can somebody at a spot of this place walk to the way out? */
function reachOf(place: Pick<MapPlace, "area" | "house">, world: MapWorld): Reach {
  switch (place.area) {
    case "yard":
      return yardReach(world.tiles, world.houses, PLAYER_RADIUS);
    case "farm":
      return farmReach(world.tiles, PLAYER_RADIUS);
    case "house": {
      const walls = houseWallsOf(world.houses);
      if (!walls || ![...walls.entries()].some(([key]) => key.startsWith(`${place.house}:`))) return anywhere;
      return houseReach(walls, houseRoom(place.house!, houseList(world.houses)[place.house!]?.kind), PLAYER_RADIUS).reaches;
    }
    case "pond":
      return anywhere; // one open dock
    default: {
      let reach = fixedReach.get(place.area);
      if (!reach) {
        const [from, box] =
          place.area === "shop" ? [SHOP_ENTRY_SPAWN, { x: 0, y: 0, width: 960, height: 600 }]
          : place.area === "restaurant" ? [RESTAURANT_ENTRY_SPAWN, RESTAURANT]
          : [LIVESTOCK_ENTRY_SPAWN, LIVESTOCK];
        reach = walkFrom(from, { left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height });
        fixedReach.set(place.area, reach);
      }
      return reach;
    }
  }
}

/** The way from `p` to the nearest point of `box`. */
function towards(p: Point, box: Rect): Direction {
  const dx = Math.max(box.left, Math.min(p.x, box.right)) - p.x;
  const dy = Math.max(box.top, Math.min(p.y, box.bottom)) - p.y;
  if (!dx && !dy) return "down";
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up";
}

export interface MapLanding extends Point {
  direction: Direction;
}

/** Whoever arrives stands at least this far from everybody who is already there (px), if there is room. */
export const LANDING_GAP = 48;
/** How far from the usual spot `landingNear` looks (px). */
const LANDING_SEARCH = 300;

const apart = (p: Point, others: readonly Point[], gap = LANDING_GAP) => others.every((o) => Math.hypot(o.x - p.x, o.y - p.y) >= gap);

/** Off every doormat, not in a wall, and with a way out of the area. */
function freeGround(place: Pick<MapPlace, "area" | "house">, world: MapWorld): Reach {
  const doors = doorsWith(world.houses, !!world.livestock);
  const canLeave = reachOf(place, world);
  return (p) => !doorAt(p, DOOR_MARGIN, doors) && !(world.minigame && areaOf(p) === "yard" && inRect(p, MINIGAME_ENTER_ZONE, DOOR_MARGIN)) && staysPut(p, world) && canLeave(p);
}

/** The furniture standing in the room `at` is in. It never blocks the way, but nobody should land on it. */
const furnitureBoxes = (at: Point, world: MapWorld): Rect[] =>
  [...world.decorations].flatMap((piece) => (getDecorationDef(piece.kind)?.layer === "object" && samePlace(piece, at) ? footprintBox(piece) ?? [] : []));

/** The same for what stands in the garden: one can walk over its lands and buildings. */
const gardenBoxes = (): Rect[] => FARM_NO_BUILD_RECTS.filter((box) => !inRect(FARM_ENTRY_SPAWN, box));

/** Steps away from a spot, nearest first, sideways before up and down. */
const STEPS_AWAY: readonly Point[] = (() => {
  const steps: Point[] = [];
  for (let x = -LANDING_SEARCH; x <= LANDING_SEARCH; x += SPOT_STEP) for (let y = -LANDING_SEARCH; y <= LANDING_SEARCH; y += SPOT_STEP) steps.push({ x, y });
  const far = (p: Point) => Math.hypot(p.x, p.y);
  return steps.filter((p) => far(p) <= LANDING_SEARCH).sort((a, b) => far(a) - far(b) || Math.abs(a.y) - Math.abs(b.y));
})();

/**
 * Where somebody sent to `at` (through a door, to the pond...) stands: exactly there, or when one of `others` already
 * stands there, the nearest free spot of the same place with a way out. Not on furniture, and closer together only
 * when there is no other room. `others` = everybody in the room but them and whoever they carry.
 */
export function landingNear(at: Point, others: readonly Point[], world: MapWorld): Point {
  const near = others.filter((o) => samePlace(o, at));
  if (apart(at, near)) return { x: at.x, y: at.y };
  const area = areaOf(at);
  const ground = freeGround({ area, house: houseSlotAt(at) }, world);
  const things = [...furnitureBoxes(at, world), ...(area === "farm" ? gardenBoxes() : [])];
  const clear = (p: Point) => !things.some((box) => inRect(p, box));
  const spots = STEPS_AWAY.map((step) => ({ x: at.x + step.x, y: at.y + step.y })).filter((p) => samePlace(p, at));
  return (
    spots.find((p) => apart(p, near) && clear(p) && ground(p)) ??
    spots.find((p) => apart(p, near) && ground(p)) ??
    spots.find((p) => apart(p, near, PLAYER_RADIUS) && ground(p)) ?? { x: at.x, y: at.y }
  );
}

/**
 * Where somebody going to `place` stands while `others` (see landingNear) are in the room: the usual spot, or when it is
 * taken, the next best one near the place, or else the nearest one further away. undefined = no usual spot.
 */
export function mapLanding(place: MapPlace, world: MapWorld, others: readonly Point[] = []): MapLanding | undefined {
  const usual = bestLanding(place, world);
  if (!usual) return undefined;
  const near = others.filter((o) => samePlace(o, usual));
  if (apart(usual, near)) return usual;
  const beside = bestLanding(place, world, near);
  if (beside) return beside;
  const spot = landingNear(usual, near, world);
  return { ...spot, direction: place.facing ?? towards(spot, place.box) };
}

/**
 * As near as can be to its usual spot, on free ground with a way out, off every
 * doormat. Spots from where the action key picks exactly this thing win, then those not on top of furniture (which
 * never blocks the way). undefined = the players' buildings leave no such spot. With `others` it is also apart from them
 * and never on top of furniture.
 */
function bestLanding(place: MapPlace, world: MapWorld, others: readonly Point[] = []): MapLanding | undefined {
  const { box, reach } = place;
  const ideal = place.spot ?? { x: Math.round((box.left + box.right) / 2), y: Math.ceil(box.bottom) + PLAYER_RADIUS + 4 };
  const spots: Point[] = [{ ...ideal }];
  for (let x = Math.ceil(box.left - reach); x <= box.right + reach; x += SPOT_STEP) {
    for (let y = Math.ceil(box.top - reach); y <= box.bottom + reach; y += SPOT_STEP) spots.push({ x, y });
  }
  const away = (p: Point) => Math.hypot(p.x - ideal.x, p.y - ideal.y);
  // Some lanes are exactly as wide as a player: the grid alone would miss them.
  const near = spots.map((p) => pushedOut(p, world)).filter((p) => distanceToBox(p, box) <= reach && areaOf(p) === place.area).sort((a, b) => away(a) - away(b));

  const ground = freeGround(place, world);
  const free = (p: Point) => samePlace(p, place) && apart(p, others) && ground(p);

  /** Could the action key, from a spot near `box`, mean this piece? */
  const rival = (piece: PlacedDecoration) => {
    const other = footprintBox(piece);
    return !!other && other.left <= box.right + 2 * INTERACT_RANGE && other.right >= box.left - 2 * INTERACT_RANGE && other.top <= box.bottom + 2 * INTERACT_RANGE && other.bottom >= box.top - 2 * INTERACT_RANGE;
  };
  const withKey = place.kind === "station" || place.kind === "bed" || place.kind === "seat";
  const beds = withKey ? bedSpots(world.decorations, world.tiles.entries()).filter(rival) : [];
  const seats = withKey ? seatSpots(world.decorations, world.tiles.entries(), world.tileRotations).filter(rival) : [];
  const picksIt = (p: Point, direction: Direction) => {
    if (!withKey) return true;
    const target = findInteractTarget(p, [], beds, direction, seats);
    const id = target?.type === "station" ? target.def.id : target?.type === "bed" ? target.bed.id : target?.type === "seat" ? target.seat.id : "";
    return !!target && `${target.type}:${id}` === place.id;
  };
  const standing = furnitureBoxes(place, world);

  let best: MapLanding | undefined;
  let bestScore = -1;
  for (const p of near) {
    if (!free(p)) continue;
    const direction = place.facing ?? towards(p, box);
    const onTop = standing.some((b) => inRect(p, b));
    if (onTop && others.length) continue;
    const score = (picksIt(p, direction) ? 2 : 0) + (onTop ? 0 : 1);
    if (score <= bestScore) continue;
    [best, bestScore] = [{ ...p, direction }, score];
    if (score === 3) break;
  }
  return best;
}

// ---------------------------------------------------------------- Going there (Messages.MapTravel)

/** Messages.MapTravel: take me to this place of `mapPlaces`. Only while `state.mapTravel`. */
export interface MapTravelMessage {
  id: string;
}

/** ServerEvents.MapTravelResult: the answer to every MapTravelMessage, sent to its sender only. */
export interface MapTravelResultEvent {
  /** Same as in the message ("" when that was no text). */
  id: string;
  ok: boolean;
  /** Player-facing text when it was refused. */
  reason?: string;
}

/** Why this player can't use the map to travel now, wherever to; undefined = they can. Walking through doors is not affected. */
export function travelBlockedReason(phase: string, player: Point & { carriedBy: string; hookState: string }): string | undefined {
  if (areaOf(player) === "minigame") return "Đang chơi mini game, hãy thoát trò chơi trước";
  if (phase === GamePhase.Playing) return "Đang trong ca làm, hết ca rồi hãy đi nhé";
  if (player.carriedBy) return "Đang được cõng hoặc bế, xuống rồi mới đi được";
  if (player.hookState) return "Đang thả câu, kéo câu lên rồi hãy đi nhé";
  return undefined;
}

export type TravelPlan = { ok: true; place: MapPlace; landing: MapLanding } | { ok: false; reason: string };

/** Where the untrusted `id` leads right now, or why not. `others`: see mapLanding. */
export function planTravel(id: unknown, world: MapWorld, others: readonly Point[] = []): TravelPlan {
  const place = mapPlaces(world).find((p) => p.id === id);
  if (!place) return { ok: false, reason: "Nơi này không còn trên bản đồ nữa" };
  const landing = mapLanding(place, world, others);
  return landing ? { ok: true, place, landing } : { ok: false, reason: "Đồ hoặc tường đang chắn, không có chỗ đứng ở đó" };
}
