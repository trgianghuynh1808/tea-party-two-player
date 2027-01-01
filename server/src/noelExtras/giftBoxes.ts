import {
  GIFT_BOX_FIRST_SECONDS,
  GIFT_BOX_LIFETIME_SECONDS,
  GIFT_BOX_MAX,
  GIFT_BOX_MAX_MONEY,
  GIFT_BOX_MAX_SECONDS,
  GIFT_BOX_MIN_MONEY,
  GIFT_BOX_MIN_SECONDS,
  GIFT_BOX_MONEY_STEP,
  GIFT_BOX_REACH,
  MINIGAME_GATE,
  MINIGAME_YARD_SPAWNS,
  PLAYER_RADIUS,
  ARRIVAL_SPAWN_POINTS,
  BUILD_TILE,
  NOEL_GIFT_BOXES,
  TET_GIFT_BOXES,
  OUTDOOR,
  SHOP_LOT,
  YARD,
  areaOf,
  cellAt,
  floorAt,
  giftBoxEvent,
  giftBoxId,
  hasNoelPart,
  hasTetPart,
  houseBox,
  houseCells,
  houseDoor,
  houseList,
  houseRect,
  housesOf,
  inRect,
  parseTileKey,
  resolveCollisions,
  structureAt,
  type EventId,
  type HouseLike,
  type HouseSet,
  type HousesLike,
  type GiftBoxTakenEvent,
  type TileGetter,
} from "@boba/shared";
import type { BobaShopState, GiftBox, Player } from "@boba/shared/schema";

interface Point {
  x: number;
  y: number;
}

/** Grid step (px) of the walk check: half a build cell, so the middle of every cell and doorway is a sample. */
const STEP = BUILD_TILE / 2;
/** Boxes fall this far from a player: not on their head, but close enough to be found. */
const NEAR_MIN = 160;
const NEAR_MAX = 800;
const BETWEEN_BOXES = 200;
/** Kept clear at the yard's edges. */
const EDGE = 60;
/**
 * The strip with the buildings, their doors and the paths and decorations in front: x up to the tea shop's lot. Boxes
 * fall on the open ground below and to the right of it.
 */
const FRONT = { right: SHOP_LOT.right + STEP, bottom: SHOP_LOT.bottom + 2 * STEP };

export type YardTiles = TileGetter & { keys(): Iterable<string> };

/** Half a box as drawn (px), with a little air. */
const HALF_BOX = 36;

const isAtHouse = (houses: HousesLike, p: Point) => houseList(houses).some((house) => isAtOne(house, p));

/** Is `p` in the house, behind its picture (taller than its footprint) or right in front of its door? */
function isAtOne(house: HouseLike, p: Point): boolean {
  const [rect, picture, door] = [houseRect(house), houseBox(house), houseDoor(house)];
  if (!rect || !picture || !door) return false;
  return inRect(p, {
    left: Math.min(rect.left, picture.left) - HALF_BOX,
    right: Math.max(rect.right, picture.right) + HALF_BOX,
    top: Math.min(rect.top, picture.top),
    // Its whole front: somebody stepping onto the mat goes in instead, and the box would stand over the door.
    bottom: Math.max(picture.bottom, door.enter.bottom, door.outsideSpawn.y) + HALF_BOX,
  });
}

/** The mini game gate, which stands on the open ground, with its doormat and where people come out. */
const AT_MINIGAME_GATE = {
  left: MINIGAME_GATE.left - HALF_BOX,
  right: MINIGAME_GATE.right + HALF_BOX,
  top: MINIGAME_GATE.top - HALF_BOX,
  bottom: MINIGAME_YARD_SPAWNS[0].y + PLAYER_RADIUS + HALF_BOX,
};

/** Nothing built on the box's cell or around it, where walls and trees could hide it, and clear of the houses. */
export function isFreeForBox(tiles: TileGetter, p: Point, houses?: HousesLike): boolean {
  if (isAtHouse(houses, p)) return false;
  const { cx, cy } = cellAt(p.x, p.y);
  if (floorAt(tiles, cx, cy)) return false; // a floor is somebody's house or terrace
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (structureAt(tiles, cx + dx, cy + dy)) return false;
  return true;
}

const COLS = Math.floor(OUTDOOR.width / STEP) + 1;
const ROWS = Math.floor(OUTDOOR.height / STEP) + 1;
const sampleAt = (i: number): Point => ({ x: OUTDOOR.x + (i % COLS) * STEP, y: OUTDOOR.y + Math.floor(i / COLS) * STEP });
const stays = (p: Point, tiles?: TileGetter, houses?: HousesLike) => {
  const free = resolveCollisions(p, tiles, houses);
  return free.x === p.x && free.y === p.y;
};
/**
 * Samples a player can stand on with nothing built. This never changes and is nearly all the work of the walk check, so
 * it is done once, when the server starts, and not in the middle of somebody's game.
 */
const OPEN_GROUND = Uint8Array.from({ length: COLS * ROWS }, (_, i) => Number(stays(sampleAt(i))));

/**
 * Every spot a box may fall on: open ground a player can walk to from the street. Doors count as closed, so the
 * inside of a house built in the yard is never reached, nor is a place shut in by fences or the bought `houses`.
 */
export function giftBoxSpots(tiles: YardTiles, houses?: HousesLike): Point[] {
  // Only the samples in and around built cells need the tiles, which are slow to look up for the whole yard.
  const built = new Set<string>();
  const cells: ({ cx: number; cy: number } | undefined)[] = [...tiles.keys()].map((key) => parseTileKey(key));
  for (const house of houseList(houses)) cells.push(...houseCells(house));
  for (const cell of cells) {
    if (!cell) continue;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) built.add(`${cell.cx + dx},${cell.cy + dy}`);
  }
  const isNearBuilt = ({ x, y }: Point) => {
    if (!built.size) return false;
    const { cx, cy } = cellAt(x, y);
    return built.has(`${cx},${cy}`);
  };
  const seen = new Uint8Array(COLS * ROWS);
  const canStand = (i: number) => {
    if (!OPEN_GROUND[i]) return false;
    const p = sampleAt(i);
    if (!isNearBuilt(p)) return true;
    const { cx, cy } = cellAt(p.x, p.y);
    return structureAt(tiles, cx, cy)?.shape !== "door" && stays(p, tiles, houses);
  };
  const start = ARRIVAL_SPAWN_POINTS[0];
  const first = Math.round((start.y - OUTDOOR.y) / STEP) * COLS + Math.round((start.x - OUTDOOR.x) / STEP);
  seen[first] = 1;
  const queue = [first];
  const spots: Point[] = [];
  while (queue.length) {
    const i = queue.pop()!;
    const p = sampleAt(i);
    const inFront = p.x < FRONT.right && p.y < FRONT.bottom;
    const atEdge =
      p.x < OUTDOOR.x + EDGE || p.x > OUTDOOR.x + OUTDOOR.width - EDGE || p.y < YARD.y + EDGE || p.y > YARD.y + YARD.height - EDGE;
    const cellMiddle = Math.abs(p.x % BUILD_TILE) === STEP && Math.abs(p.y % BUILD_TILE) === STEP;
    if (cellMiddle && !inFront && !atEdge && !inRect(p, AT_MINIGAME_GATE) && !isAtHouse(houses, p) && (!isNearBuilt(p) || isFreeForBox(tiles, p))) spots.push(p);
    const col = i % COLS;
    // Standing at the outermost samples is impossible, but the start is checked too, so guard the row ends.
    for (const next of [col > 0 ? i - 1 : -1, col < COLS - 1 ? i + 1 : -1, i - COLS, i + COLS]) {
      if (next < 0 || next >= seen.length || seen[next]) continue;
      seen[next] = 1;
      if (canStand(next)) queue.push(next);
    }
  }
  return spots;
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

type PlayerView = Pick<Player, "name" | "x" | "y" | "online" | "carriedBy" | "bedId" | "seatId">;
/** The part of the room state used here (a plain Map fits too: the schema classes cannot be loaded in unit tests). */
export interface GiftBoxState extends Pick<BobaShopState, "noelParts" | "tetParts"> {
  tiles: YardTiles;
  /** The host's houses (housesOf). */
  house?: HouseLike;
  houses?: HouseSet & { enabled: boolean };
  players: { size: number; values(): Iterable<PlayerView>; entries(): Iterable<[string, PlayerView]> };
  giftBoxes: {
    size: number;
    keys(): Iterable<string>;
    values(): Iterable<Point>;
    entries(): Iterable<[string, Point]>;
    set(id: string, box: GiftBox): unknown;
    delete(id: string): boolean;
  };
}

/** What the room does with the boxes' events. */
export interface GiftBoxHost {
  makeBox(at: Point): GiftBox;
  /** Put the money into the player's wallet: how many boxes they opened today, or undefined when they may not. */
  pay(sessionId: string, amount: number): number | undefined;
  taken(event: GiftBoxTakenEvent): void;
  /** The player stands on a box but had all of today's. Told once per box. */
  refused(sessionId: string, event: EventId): void;
}

/** Events whose presents fall right now. */
function droppingEvents({ noelParts, tetParts }: Pick<GiftBoxState, "noelParts" | "tetParts">): EventId[] {
  const events: EventId[] = [];
  if (hasNoelPart(noelParts, NOEL_GIFT_BOXES)) events.push("noel");
  if (hasTetPart(tetParts, TET_GIFT_BOXES)) events.push("tet");
  return events;
}

/**
 * The presents of one room, Noel gift boxes and Tet envelopes: when and where they fall, who gets them, when they go.
 * With both events on, each one that falls is of either.
 */
export class GiftBoxField {
  private untilNext = GIFT_BOX_FIRST_SECONDS;
  private seq = 0;
  /** Seconds left before a box disappears, by id. */
  private readonly lifetimes = new Map<string, number>();
  /** "<box id> <session id>" of players already told that they had all of today's boxes. */
  private readonly told = new Set<string>();

  constructor(
    private readonly state: GiftBoxState,
    private readonly host: GiftBoxHost,
    private readonly random: () => number = Math.random,
  ) {}

  tick(dt: number) {
    const boxes = this.state.giftBoxes;
    const dropping = droppingEvents(this.state);
    if (boxes.size) for (const id of [...boxes.keys()]) if (!dropping.includes(giftBoxEvent(id))) this.remove(id);
    if (!dropping.length) {
      this.untilNext = GIFT_BOX_FIRST_SECONDS;
      return;
    }
    for (const [id, box] of [...boxes.entries()]) {
      const left = (this.lifetimes.get(id) ?? 0) - dt;
      this.lifetimes.set(id, left);
      if (left <= 0 || !isFreeForBox(this.state.tiles, box, housesOf(this.state))) this.remove(id);
      else this.giveToWhoeverStandsOn(id, box);
    }
    if (boxes.size >= GIFT_BOX_MAX || !this.state.players.size) return;
    this.untilNext -= dt;
    if (this.untilNext > 0) return;
    this.untilNext = GIFT_BOX_MIN_SECONDS + this.random() * (GIFT_BOX_MAX_SECONDS - GIFT_BOX_MIN_SECONDS);
    this.drop();
  }

  /** Let a box fall, at `at` (tests) or somewhere near a player who is outdoors, else near the shops. */
  drop(at?: Point): boolean {
    const boxes = this.state.giftBoxes;
    const dropping = droppingEvents(this.state);
    if (boxes.size >= GIFT_BOX_MAX || !dropping.length) return false;
    const spot = at ?? this.pickSpot();
    if (!spot) return false;
    const event = dropping.length > 1 ? dropping[Math.floor(this.random() * dropping.length)] : dropping[0];
    const id = giftBoxId(event, ++this.seq);
    this.lifetimes.set(id, GIFT_BOX_LIFETIME_SECONDS);
    boxes.set(id, this.host.makeBox(spot));
    return true;
  }

  private pickSpot(): Point | undefined {
    const boxes = [...this.state.giftBoxes.values()];
    const outdoors = [...this.state.players.values()].filter((p) => areaOf(p) === "yard");
    const near = outdoors.length ? outdoors[Math.floor(this.random() * outdoors.length)] : { x: 0, y: FRONT.bottom };
    const spots = giftBoxSpots(this.state.tiles, housesOf(this.state)).filter(
      (s) => outdoors.every((p) => distance(p, s) >= NEAR_MIN) && boxes.every((b) => distance(b, s) >= BETWEEN_BOXES),
    );
    const close = spots.filter((s) => distance(near, s) <= NEAR_MAX);
    const from = close.length ? close : spots;
    return from[Math.floor(this.random() * from.length)];
  }

  /** The nearest player in reach who may still open one gets it; the box is gone before anyone else is looked at. */
  private giveToWhoeverStandsOn(id: string, box: Point) {
    const inReach = [...this.state.players.entries()]
      .filter(([, p]) => p.online && !p.carriedBy && !p.bedId && !p.seatId && distance(p, box) <= GIFT_BOX_REACH)
      .sort(([, a], [, b]) => distance(a, box) - distance(b, box));
    for (const [sessionId, player] of inReach) {
      const steps = (GIFT_BOX_MAX_MONEY - GIFT_BOX_MIN_MONEY) / GIFT_BOX_MONEY_STEP + 1;
      const amount = GIFT_BOX_MIN_MONEY + Math.floor(this.random() * steps) * GIFT_BOX_MONEY_STEP;
      const today = this.host.pay(sessionId, amount);
      if (today === undefined) {
        const key = `${id} ${sessionId}`;
        if (!this.told.has(key)) {
          this.told.add(key);
          this.host.refused(sessionId, giftBoxEvent(id));
        }
        continue;
      }
      this.remove(id);
      this.host.taken({ event: giftBoxEvent(id), by: sessionId, name: player.name, amount, today, x: box.x, y: box.y });
      return;
    }
  }

  private remove(id: string) {
    this.state.giftBoxes.delete(id);
    this.lifetimes.delete(id);
    for (const key of this.told) if (key.startsWith(`${id} `)) this.told.delete(key);
  }
}
