import { CONNECT, getHouseWall, houseDoorLook, houseWallKey, houseWallMask, type TileGetter } from "@boba/shared";

/** What to draw for a wall cell: its own piece, and what walls of other looks need to reach it. */
export interface WallJoint {
  /** CONNECT bits of the wall's own piece. */
  mask: number;
  /** Look (wall kind) of the wall across that runs up to this one from that side, when it is another one. */
  left?: string;
  right?: string;
  /** The same for the walls from above and below that stop at this one. */
  up?: string;
  down?: string;
  /** Doors right beside it: 1 = left, 2 = right (wallFrame). */
  doors: number;
}

/** The wall look seen in a cell (a door has the look of its wall); undefined = nothing there. */
function lookAt(walls: TileGetter, slot: number, cx: number, cy: number): string | undefined {
  const def = getHouseWall(walls.get(houseWallKey(slot, cx, cy)));
  return def?.shape === "door" ? houseDoorLook(walls, slot, cx, cy) : def?.kind;
}

/**
 * How a wall joins its neighbours. Walls of one look grow into each other (the 16 pieces). The art has no pieces for two
 * looks, so there one wall simply ends at the other: a wall down the screen goes on over one of another look running across,
 * and one that only comes from above or below stops at it.
 */
export function wallJoint(walls: TileGetter, slot: number, cx: number, cy: number): WallJoint {
  const mask = houseWallMask(walls, slot, cx, cy);
  const own = lookAt(walls, slot, cx, cy);
  const { N, E, S, W } = CONNECT;
  if (!(mask & (E | W))) return { mask, doors: 0 };
  /** The other look on that side, if any. */
  const other = (bit: number, dx: number, dy: number) => {
    const look = mask & bit ? lookAt(walls, slot, cx + dx, cy + dy) : undefined;
    return look === own ? undefined : look;
  };
  const isDoor = (x: number) => getHouseWall(walls.get(houseWallKey(slot, x, cy)))?.shape === "door";
  const joint: WallJoint = { mask, up: other(N, 0, -1), down: other(S, 0, 1), doors: (isDoor(cx - 1) ? 1 : 0) | (isDoor(cx + 1) ? 2 : 0) };
  joint.mask &= ~((joint.up ? N : 0) | (joint.down ? S : 0));
  if (!(joint.mask & (N | S))) return joint; // runs across only: the looks meet at the edge of the cell
  joint.left = other(W, -1, 0);
  joint.right = other(E, 1, 0);
  joint.mask &= ~((joint.left ? W : 0) | (joint.right ? E : 0));
  return joint;
}
