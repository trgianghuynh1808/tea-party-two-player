import Phaser from "phaser";
import type { Room } from "@colyseus/sdk";
import {
  BUILD_TILE,
  CONNECT,
  getHouseWall,
  houseCellRect,
  houseDoorLook,
  houseRoomAt,
  houseWallsOf,
  housesOf,
  isHouseWallCell,
  parseHouseWallKey,
  type HouseRoom,
  type Rect,
} from "@boba/shared";
import type { BobaShopState } from "@boba/shared/schema";
import { wallJoint, type WallJoint } from "./houseWallJoint";
import { HOUSE_WALL_SCALE, STUB_RISE, doorFrame, ensureHouseWallArt, stubFrame, wallFrame } from "./houseWallArt";

/** Feet line of a wall below its cell's top: the middle of the strip that blocks the way, between people in front and behind. */
const FEET_LINE = BUILD_TILE / 2;
/** See-through share of a wall that hides somebody lying behind it, like a house in the yard. */
const COVERING_ALPHA = 0.45;
/** Somebody lying this close above a wall's cell is hidden by it; half the width of their picture. */
const LYING_REACH = 30;
const LYING_HALF = 26;

interface Piece {
  image: Phaser.GameObjects.Image;
  /** Ends of walls of another look at this one (see wallJoint). */
  ends: Phaser.GameObjects.Image[];
  endsKey: string;
  /** World box of its cell. */
  cell: Rect;
  /** Doors: the wall look they go with. */
  door?: string;
  /** Runs across: the one kind wide enough to hide somebody. */
  wide: boolean;
}

/** One wall or door as drawn right now (test hook). */
export interface DrawnHouseWall {
  key: string;
  frame: string;
  alpha: number;
  /** Looks of the walls ending at it ("" = none): "<left>|<right>|<up>|<down>". */
  ends: string;
}

/**
 * The partition walls and doors of the house we are in, sorted by depth among people and furniture. They are low:
 * who stands right behind one shows from the shoulders up, so only who lies there makes it see-through.
 */
export class HouseWallView {
  private readonly pieces = new Map<string, Piece>();
  private room?: HouseRoom;
  private dirty = true;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly client: Room<BobaShopState>,
  ) {
    client.onStateChange(this.changed);
  }

  private changed = () => {
    this.dirty = true;
  };

  /** Our player walked into the room of a house, or out of all of them (undefined). */
  setRoom(room: HouseRoom | undefined) {
    this.room = room;
    for (const piece of this.pieces.values()) this.remove(piece);
    this.pieces.clear();
    this.dirty = true;
  }

  /** The players' containers; `lying` = those of them lying on the floor. */
  update(dt: number, people: readonly Phaser.GameObjects.Container[], lying: readonly Phaser.GameObjects.Container[]) {
    if (this.dirty) this.sync();
    for (const piece of this.pieces.values()) {
      const { image, cell, door } = piece;
      const middle = (cell.left + cell.right) / 2;
      if (!door) {
        const hides = piece.wide && lying.some((p) => p.visible && p.depth < image.depth && p.y > cell.top - LYING_REACH && Math.abs(p.x - middle) < BUILD_TILE / 2 + LYING_HALF);
        const target = hides ? COVERING_ALPHA : 1;
        if (image.alpha === target) continue;
        const step = dt * 5;
        image.setAlpha(Math.abs(target - image.alpha) <= step ? target : image.alpha + Math.sign(target - image.alpha) * step);
        for (const end of piece.ends) end.setAlpha(image.alpha);
        continue;
      }
      const open = people.some((p) => p.visible && Math.abs(p.x - middle) < BUILD_TILE / 2 + 4 && p.y > cell.top - 18 && p.y < cell.bottom + 18);
      this.setFrame(image, doorFrame(door, open));
    }
  }

  /** A wall running across goes on into the room's side walls. */
  private drawnMask(mask: number, cx: number) {
    if (cx === 0 && mask & CONNECT.E) return mask | CONNECT.W;
    if (cx === this.room!.width / BUILD_TILE - 1 && mask & CONNECT.W) return mask | CONNECT.E;
    return mask;
  }

  private remove({ image, ends }: Piece) {
    for (const o of [image, ...ends]) o.destroy();
  }

  private setEnds(piece: Piece, texture: string, { left = "", right = "", up = "", down = "", doors }: WallJoint) {
    const ends = [left, right, up, down].join("|");
    const key = `${ends}/${doors}`;
    if (piece.endsKey === key) return;
    piece.endsKey = key;
    for (const o of piece.ends) o.destroy();
    const { x, y, depth, alpha } = piece.image;
    const add = (frame: string, above: number) => this.scene.add.image(x, y, texture, frame).setOrigin(0.5, 1).setScale(HOUSE_WALL_SCALE).setDepth(depth + above).setAlpha(alpha);
    piece.ends = [left, right].flatMap((look, i) => {
      if (!look) return [];
      // Half of a wall with a strip in its middle, where our own piece is: whole panels up to there.
      const side = add(wallFrame(look, CONNECT.E | CONNECT.S | CONNECT.W, doors), -0.05);
      const half = side.frame.width / 2;
      return side.setCrop(i * half, 0, half, side.frame.height);
    });
    if (up) piece.ends.push(add(stubFrame(up, true), -0.05).setY(y - STUB_RISE.behind));
    if (down) piece.ends.push(add(stubFrame(down, false), 0.05).setY(y - STUB_RISE.before));
  }

  private setFrame(image: Phaser.GameObjects.Image, frame: string) {
    if (image.frame.name !== frame) image.setFrame(frame);
  }

  private sync() {
    this.dirty = false;
    const { room } = this;
    const houses = housesOf(this.client.state);
    const walls = houseWallsOf(houses);
    // Only in the full-size room the cells are counted in, not in the small one of older versions.
    const shown = room && walls && houseRoomAt(room.entry, houses)?.width === room.width ? [...walls.entries()].filter(([key]) => key.startsWith(`${room.slot}:`)) : [];
    const texture = shown.length ? ensureHouseWallArt(this.scene, this.changed) : undefined;
    const keep = new Set<string>();
    if (room && walls && texture) {
      for (const [key, kind] of shown) {
        const at = parseHouseWallKey(key);
        const def = getHouseWall(kind);
        if (!at || !def || !isHouseWallCell(room, at.cx, at.cy)) continue;
        keep.add(key);
        const joint = wallJoint(walls, room.slot, at.cx, at.cy);
        // The wall of another look from below covers the strip we leave for it.
        const mask = this.drawnMask(joint.mask, at.cx) | (joint.down ? CONNECT.S : 0);
        const door = def.shape === "door" ? houseDoorLook(walls, room.slot, at.cx, at.cy) : undefined;
        // The frame of a door reaches over the walls beside it.
        const depth = room.y + at.cy * BUILD_TILE + FEET_LINE + (door ? 0.1 : 0);
        let piece = this.pieces.get(key);
        if (!piece) {
          const cell = houseCellRect(room, at.cx, at.cy);
          const image = this.scene.add
            .image((cell.left + cell.right) / 2, cell.bottom, texture, door ? doorFrame(door, false) : wallFrame(kind, mask, joint.doors))
            .setOrigin(0.5, 1)
            .setScale(HOUSE_WALL_SCALE)
            .setDepth(depth);
          piece = { image, cell, ends: [], endsKey: "", wide: false };
          this.pieces.set(key, piece);
        }
        if (piece.image.depth !== depth) piece.image.setDepth(depth);
        piece.door = door;
        if (door) piece.image.setAlpha(1);
        piece.wide = !!(joint.left || joint.right || mask & (CONNECT.E | CONNECT.W));
        if (!door) this.setFrame(piece.image, wallFrame(kind, mask, joint.doors));
        this.setEnds(piece, texture, door ? { mask, doors: 0 } : joint);
      }
    }
    for (const [key, piece] of this.pieces) {
      if (keep.has(key)) continue;
      this.remove(piece);
      this.pieces.delete(key);
    }
  }

  drawn(): DrawnHouseWall[] {
    return [...this.pieces].map(([key, { image, endsKey }]) => ({ key, frame: image.frame.name, alpha: image.alpha, ends: endsKey.split("/")[0] }));
  }

  destroy() {
    this.client.onStateChange.remove(this.changed);
    this.setRoom(undefined);
  }
}
