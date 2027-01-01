// Partition walls inside the player's houses: thin walls and doors on a 40 px grid counted from the room's top-left corner.
// Saved and synced per house slot (houseWallKey). The rules here run on the server and in the client's preview; how they
// meet people and furniture elsewhere: resolveCollisions, canPlaceDecoration and planHouseAction (all read HouseSet.walls).

import { getDecorationDef, footprintOf, type PlacedDecoration } from "./decor";
import type { HouseRoom } from "./houses";
import { scaled } from "./pricing";
import {
  BUILD_REFUND_RATE,
  BUILD_TILE,
  CONNECT,
  ERASE_TOOL,
  HOUSE_WALL_BOTTOM,
  MAX_BUILD_CELLS,
  MAX_HOUSES,
  WALL_THICKNESS,
  houseSlotAt,
  inRect,
  stripRectsIn,
  type Rect,
  type TileGetter,
} from "./world";

export interface HouseWallDef {
  /** Saved in shop files: never rename or remove one. */
  kind: string;
  label: string;
  price: number;
  shape: "wall" | "door";
}

/** Same prices as the yard's walls and door. A door takes the look of the wall next to it (houseDoorLook). */
export const HOUSE_WALLS: readonly HouseWallDef[] = [
  { kind: "house_wall_cream", label: "Tường kem", price: scaled(8), shape: "wall" },
  { kind: "house_wall_wood", label: "Tường gỗ", price: scaled(6), shape: "wall" },
  { kind: "house_wall_blue", label: "Tường giấy dán xanh", price: scaled(8), shape: "wall" },
  { kind: "house_door", label: "Cửa", price: scaled(15), shape: "door" },
];

export const getHouseWall = (kind: string | undefined): HouseWallDef | undefined => (kind ? HOUSE_WALLS.find((w) => w.kind === kind) : undefined);
/** Erasing or replacing gives back the same share as in the yard. */
export const houseWallRefund = (def: HouseWallDef) => Math.floor(def.price * BUILD_REFUND_RATE);

/** Why nothing can be built while `state.houses.wallsOn` is false: the panel's note and the server's refusal. */
export const HOUSE_WALLS_OFF = "Tạm chưa xây tường được: người chơi cùng cần tải lại trò chơi";

/** First row of cells that reaches the floor; its top is hidden by the back wall. */
export const HOUSE_WALL_FIRST_ROW = Math.floor(HOUSE_WALL_BOTTOM / BUILD_TILE);

type Cell = { cx: number; cy: number };

/** Synced / saved key of a cell: "<slot>:<cx>,<cy>". */
export const houseWallKey = (slot: number, cx: number, cy: number) => `${slot}:${cx},${cy}`;
export function parseHouseWallKey(key: string): (Cell & { slot: number }) | undefined {
  const m = /^(\d):(\d{1,3}),(\d{1,3})$/.exec(key);
  if (!m || Number(m[1]) >= MAX_HOUSES) return undefined;
  const cell = { slot: Number(m[1]), cx: Number(m[2]), cy: Number(m[3]) };
  return houseWallKey(cell.slot, cell.cx, cell.cy) === key ? cell : undefined; // one spelling per cell
}

/** World box of a cell of `room`. */
export const houseCellRect = (room: Pick<HouseRoom, "x" | "y">, cx: number, cy: number): Rect => ({
  left: room.x + cx * BUILD_TILE,
  top: room.y + cy * BUILD_TILE,
  right: room.x + (cx + 1) * BUILD_TILE,
  bottom: room.y + (cy + 1) * BUILD_TILE,
});
/** Cell of `room` under a world position (may be outside the room). */
export const houseCellAt = (room: Pick<HouseRoom, "x" | "y">, x: number, y: number): Cell => ({
  cx: Math.floor((x - room.x) / BUILD_TILE),
  cy: Math.floor((y - room.y) / BUILD_TILE),
});

const overlaps = (a: Rect, b: Rect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** Kept free: the doormat and the spot where people come in (cells touching it can't be built on). */
export const houseWallFreeZone = ({ exit }: Pick<HouseRoom, "exit">): Rect => ({ ...exit, top: exit.bottom - 3 * BUILD_TILE });

/** Is this a cell of the room's floor where a wall or a door may stand? */
export function isHouseWallCell(room: HouseRoom, cx: number, cy: number): boolean {
  if (!Number.isInteger(cx) || !Number.isInteger(cy) || cx < 0 || cy < HOUSE_WALL_FIRST_ROW) return false;
  const r = houseCellRect(room, cx, cy);
  return r.right <= room.x + room.width && r.bottom <= room.y + room.height && !overlaps(r, houseWallFreeZone(room));
}

const at = (walls: TileGetter, slot: number, cx: number, cy: number) => getHouseWall(walls.get(houseWallKey(slot, cx, cy)));

/** Which neighbours (walls or doors) a cell connects to: CONNECT bits, also the art's file names. */
export function houseWallMask(walls: TileGetter, slot: number, cx: number, cy: number): number {
  return (
    (at(walls, slot, cx, cy - 1) ? CONNECT.N : 0) |
    (at(walls, slot, cx + 1, cy) ? CONNECT.E : 0) |
    (at(walls, slot, cx, cy + 1) ? CONNECT.S : 0) |
    (at(walls, slot, cx - 1, cy) ? CONNECT.W : 0)
  );
}

/** The wall kind whose look a door takes: its left or right neighbour's. */
export function houseDoorLook(walls: TileGetter, slot: number, cx: number, cy: number): string {
  const side = [at(walls, slot, cx - 1, cy), at(walls, slot, cx + 1, cy)].find((d) => d?.shape === "wall");
  return (side ?? HOUSE_WALLS[0]).kind;
}

/** What blocks movement in a cell (world px); doors are walked through. */
export function houseWallRects(walls: TileGetter, room: Pick<HouseRoom, "slot" | "x" | "y">, cx: number, cy: number): Rect[] {
  if (at(walls, room.slot, cx, cy)?.shape !== "wall") return [];
  return stripRectsIn(houseCellRect(room, cx, cy), houseWallMask(walls, room.slot, cx, cy), WALL_THICKNESS);
}

/** The footprint of standing furniture; undefined for rugs and wall art, which walls may stand on or in front of. */
function standingBox(piece: Omit<PlacedDecoration, "id">): Rect | undefined {
  const def = getDecorationDef(piece.kind);
  if (def?.layer !== "object") return undefined;
  const { width, height } = footprintOf(def, piece.rotation ?? 0);
  return { left: piece.x - width / 2, top: piece.y - height / 2, right: piece.x + width / 2, bottom: piece.y + height / 2 };
}

/** Does a box on the floor of `room` touch a cell with a wall or a door? (The whole cell counts.) */
export function touchesHouseWall(walls: TileGetter, room: Pick<HouseRoom, "slot" | "x" | "y">, box: Rect): boolean {
  const first = houseCellAt(room, box.left, box.top);
  for (let cy = first.cy; room.y + cy * BUILD_TILE < box.bottom; cy++) {
    for (let cx = first.cx; room.x + cx * BUILD_TILE < box.right; cx++) if (at(walls, room.slot, cx, cy)) return true;
  }
  return false;
}

/**
 * Cells a drag from (x0, y0) to (x1, y1) covers with `tool`: the eraser fills the rectangle, walls draw its outline, a door
 * goes on the last cell. An outline two cells thick would be a solid block: it becomes a line along the longer side.
 */
export function cellsForHouseWallTool(tool: string, room: HouseRoom, x0: number, y0: number, x1: number, y1: number): Cell[] {
  const shape = tool === ERASE_TOOL ? "erase" : getHouseWall(tool)?.shape;
  if (!shape || ![x0, y0, x1, y1].every(Number.isSafeInteger)) return [];
  if (shape === "door") return isHouseWallCell(room, x1, y1) ? [{ cx: x1, cy: y1 }] : [];
  if (shape === "wall") {
    const [w, h] = [Math.abs(x1 - x0), Math.abs(y1 - y0)];
    if (Math.min(w, h) === 1) {
      if (w >= h) y1 = y0;
      else x1 = x0;
    }
  }
  const [left, right, top, bottom] = [Math.min(x0, x1), Math.max(x0, x1), Math.min(y0, y1), Math.max(y0, y1)];
  const cells: Cell[] = [];
  // Only the part over the room is walked (untrusted corners can be anywhere).
  for (let cy = Math.max(top, 0); cy <= Math.min(bottom, room.height / BUILD_TILE - 1); cy++) {
    for (let cx = Math.max(left, 0); cx <= Math.min(right, room.width / BUILD_TILE - 1); cx++) {
      if (shape === "wall" && cx !== left && cx !== right && cy !== top && cy !== bottom) continue;
      if (shape === "erase" || isHouseWallCell(room, cx, cy)) cells.push({ cx, cy });
    }
  }
  // Erasing is free of cost: it may cover the whole room.
  return shape === "wall" ? cells.slice(0, MAX_BUILD_CELLS) : cells;
}

// ---------------------------------------------------------------- Getting around

/** Grid step (world px) of the walk check: divides BUILD_TILE, so a doorway has a sample in its middle. */
const PATH_STEP = 4;

export interface HouseReach {
  /** Can somebody standing at `p` walk to the way out? */
  reaches(p: { x: number; y: number }): boolean;
  /** The spot nearest to `p` from where they can. */
  nearest(p: { x: number; y: number }): { x: number; y: number };
}

/** Where a player (circle of `radius`) can walk in `room` from its entry, with these walls. Furniture never blocks. */
export function houseReach(walls: TileGetter, room: HouseRoom, radius: number): HouseReach {
  const step = PATH_STEP;
  const cols = room.width / step + 1;
  const rows = room.height / step + 1;
  const [FREE, BLOCKED, SEEN] = [0, 1, 2];
  const grid = new Uint8Array(cols * rows);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const [x, y] = [col * step, row * step];
      if (x < radius || x > room.width - radius || y < HOUSE_WALL_BOTTOM || y > room.height - radius) grid[row * cols + col] = BLOCKED;
    }
  }
  const block = (r: Rect) => {
    const [left, right, top, bottom] = [r.left - room.x, r.right - room.x, r.top - room.y, r.bottom - room.y];
    for (let row = Math.max(0, Math.ceil((top - radius) / step)); row <= Math.min(rows - 1, Math.floor((bottom + radius) / step)); row++) {
      for (let col = Math.max(0, Math.ceil((left - radius) / step)); col <= Math.min(cols - 1, Math.floor((right + radius) / step)); col++) {
        const [x, y] = [col * step, row * step];
        const dx = x - Math.max(left, Math.min(x, right));
        const dy = y - Math.max(top, Math.min(y, bottom));
        if (Math.hypot(dx, dy) < radius) grid[row * cols + col] = BLOCKED;
      }
    }
  };
  for (let cy = HOUSE_WALL_FIRST_ROW; cy < room.height / BUILD_TILE; cy++) {
    for (let cx = 0; cx < room.width / BUILD_TILE; cx++) for (const r of houseWallRects(walls, room, cx, cy)) block(r);
  }
  const queue: number[] = [];
  const visit = (i: number) => {
    if (grid[i] !== FREE) return;
    grid[i] = SEEN;
    queue.push(i);
  };
  visit(Math.round((room.entry.y - room.y) / step) * cols + Math.round((room.entry.x - room.x) / step));
  // The outermost samples are blocked, so the flood never leaves the array.
  while (queue.length) {
    const i = queue.pop()!;
    visit(i - 1);
    visit(i + 1);
    visit(i - cols);
    visit(i + cols);
  }
  return {
    reaches({ x, y }) {
      // Any of the four samples around the point.
      const col = Math.floor((x - room.x) / step);
      const row = Math.floor((y - room.y) / step);
      for (const r of [row, row + 1]) {
        for (const c of [col, col + 1]) if (r >= 0 && c >= 0 && r < rows && c < cols && grid[r * cols + c] === SEEN) return true;
      }
      return false;
    },
    nearest({ x, y }) {
      let best = { ...room.entry };
      let away = Infinity;
      for (let i = 0; i < grid.length; i++) {
        if (grid[i] !== SEEN) continue;
        const spot = { x: room.x + (i % cols) * step, y: room.y + Math.floor(i / cols) * step };
        const d = Math.hypot(spot.x - x, spot.y - y);
        if (d < away) [best, away] = [spot, d];
      }
      return best;
    },
  };
}

// ---------------------------------------------------------------- Building

/** Messages.BuildHouseWalls: like BuildTilesMessage, in cells of the room the sender stands in. Only while `state.houses.wallsOn`. */
export interface BuildHouseWallsMessage {
  /** The house the cells are counted in: refused when the sender is no longer there. */
  slot: number;
  /** HouseWallDef kind or ERASE_TOOL. */
  tool: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface HouseWallSite {
  walls: TileGetter;
  room: HouseRoom;
  /** The host's furniture (any room). */
  furniture: Iterable<Omit<PlacedDecoration, "id">>;
  /** Where people stand, or will when they get up (any area). */
  people: Iterable<{ x: number; y: number }>;
  /** PLAYER_RADIUS. */
  radius: number;
  /** A guest: only new pieces on empty cells, like in the yard. */
  onlyEmpty?: boolean;
}

export interface HouseWallPlan {
  /** [houseWallKey, kind] pairs, "" = removed. Empty when refused. */
  changes: [string, string][];
  /** The same cells, for the preview. */
  cells: Cell[];
  /** What it costs; negative = money back. */
  cost: number;
  /** Why nothing can be done, or (with changes) why some cells were left out. */
  reason?: string;
}

const PERSON = "Có người đang đứng ở đó";
const FURNITURE = "Chỗ này đang có đồ, hãy dời đồ trước";
const DOOR_PLACE = "Cửa chỉ đặt được trên tường ngang, giữa hai ô tường";
const AT_DOOR = "Hãy chừa lối ngay trước và sau cửa";
const BLOCK = "Tường không ghép thành khối đặc được, hãy đặt cách nhau";
const TRAPPED = "Tường sẽ nhốt người trong nhà, hãy chừa lối đi hoặc đặt cửa";

/** What a drag would do to a house's walls. Everything but who asks and whether they can pay. Client preview and server check. */
export function planHouseWalls(tool: string, x0: number, y0: number, x1: number, y1: number, site: HouseWallSite): HouseWallPlan {
  const { walls, room, radius } = site;
  const { slot } = room;
  const nothing = (reason?: string): HouseWallPlan => ({ changes: [], cells: [], cost: 0, reason });
  const def = getHouseWall(tool);
  const cells = cellsForHouseWallTool(tool, room, x0, y0, x1, y1);
  const after = new Map<string, string>();
  const next: TileGetter = { get: (key) => (after.has(key) ? after.get(key) || undefined : walls.get(key)) };
  const finish = (done: Cell[], reason?: string): HouseWallPlan => {
    const changes = done.map(({ cx, cy }): [string, string] => [houseWallKey(slot, cx, cy), def?.kind ?? ""]);
    const cost = changes.reduce((sum, [key]) => {
      const old = getHouseWall(walls.get(key));
      return sum + (def?.price ?? 0) - (old ? houseWallRefund(old) : 0);
    }, 0);
    return { changes, cells: done, cost, reason };
  };

  if (!def) {
    if (tool !== ERASE_TOOL) return nothing("Không có loại này");
    if (site.onlyEmpty) return nothing("Chỉ chủ phòng mới dỡ được");
    return finish(cells.filter(({ cx, cy }) => at(walls, slot, cx, cy)));
  }
  if (!cells.length) return nothing("Không xây được ở đây");

  let reason: string | undefined;
  const people = [...site.people].filter((p) => houseSlotAt(p) === slot);
  const boxes = [...site.furniture].filter((piece) => houseSlotAt(piece) === slot).flatMap((piece) => standingBox(piece) ?? []);
  let kept = cells.filter(({ cx, cy }) => {
    const old = at(walls, slot, cx, cy);
    if (old?.kind === def.kind) return false;
    if (old && site.onlyEmpty) reason ??= "Chỉ xây được trên ô trống";
    else if (!old && boxes.some((box) => overlaps(box, houseCellRect(room, cx, cy)))) reason ??= FURNITURE;
    // Repainting a wall changes nothing for whoever leans on it.
    else if (def.shape === "wall" && old?.shape !== "wall" && people.some((p) => inRect(p, houseCellRect(room, cx, cy), radius))) reason ??= PERSON;
    else return true;
    return false;
  });
  for (const { cx, cy } of kept) after.set(houseWallKey(slot, cx, cy), def.kind);
  if (def.shape === "door") {
    const { cx, cy } = cells[0];
    const beside = [at(walls, slot, cx - 1, cy), at(walls, slot, cx + 1, cy)];
    if (kept.length && (beside.some((d) => d?.shape !== "wall") || at(walls, slot, cx, cy - 1) || at(walls, slot, cx, cy + 1))) return nothing(DOOR_PLACE);
  } else {
    // A wall right above or below a door would close it.
    kept = kept.filter(({ cx, cy }) => {
      if (at(next, slot, cx, cy - 1)?.shape !== "door" && at(next, slot, cx, cy + 1)?.shape !== "door") return true;
      reason ??= AT_DOOR;
      after.delete(houseWallKey(slot, cx, cy));
      return false;
    });
  }
  if (!kept.length) return nothing(reason);
  // The art has no piece for the middle of a solid block.
  const full = (cx: number, cy: number) => [0, 1].every((dx) => [0, 1].every((dy) => at(next, slot, cx + dx, cy + dy)));
  if (kept.some(({ cx, cy }) => [0, 1].some((dx) => [0, 1].some((dy) => full(cx - dx, cy - dy))))) return nothing(BLOCK);
  if (def.shape === "wall" && people.length) {
    const reach = houseReach(next, room, radius);
    const cutOff = people.filter((p) => !reach.reaches(p));
    // Whoever was already shut in doesn't count.
    if (cutOff.length) {
      const before = houseReach(walls, room, radius);
      if (cutOff.some((p) => before.reaches(p))) return nothing(TRAPPED);
    }
  }
  return finish(kept, reason);
}

/** The walls of `room.slot` that can't stand in `room`: outside it, or in the way in. */
export function houseWallsOutside(walls: Iterable<[string, string]>, room: HouseRoom): { key: string; def: HouseWallDef }[] {
  const outside: { key: string; def: HouseWallDef }[] = [];
  for (const [key, kind] of walls) {
    const cell = parseHouseWallKey(key);
    const def = getHouseWall(kind);
    if (cell && def && cell.slot === room.slot && !isHouseWallCell(room, cell.cx, cell.cy)) outside.push({ key, def });
  }
  return outside;
}

/** The walls standing on furniture (a save whose furniture had to move). */
export function houseWallsOnFurniture(walls: Iterable<[string, string]>, furniture: Iterable<Omit<PlacedDecoration, "id">>, roomOf: (slot: number) => HouseRoom): string[] {
  const boxes = [...furniture].flatMap((piece) => {
    const slot = houseSlotAt(piece);
    const box = slot === undefined ? undefined : standingBox(piece);
    return box ? [{ slot, box }] : [];
  });
  return [...walls].flatMap(([key]) => {
    const cell = parseHouseWallKey(key);
    if (!cell) return [];
    const rect = houseCellRect(roomOf(cell.slot), cell.cx, cell.cy);
    return boxes.some(({ slot, box }) => slot === cell.slot && overlaps(box, rect)) ? [key] : [];
  });
}
