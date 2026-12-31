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
import { wallJoint } from "./houseWallJoint";
import { HOUSE_WALL_SCALE, doorFrame, ensureHouseWallArt, wallFrame } from "./houseWallArt";

/** Feet line of a wall below its cell's top: the middle of the strip that blocks the way, between people in front and behind. */
const FEET_LINE = BUILD_TILE / 2;
/** The pictures are two cells high: they reach this far above their cell. */
const RISE = BUILD_TILE;
/** See-through share of a wall that hides somebody, like a house in the yard. */
const COVERING_ALPHA = 0.45;
/** Half the width of a person's picture. */
const PERSON_HALF = 14;

interface Piece {
  image: Phaser.GameObjects.Image;
  /** Halves of walls of another look ending at this one, right behind it (see wallJoint). */
  sides: Phaser.GameObjects.Image[];
  sidesKey: string;
  /** World box of its cell. */
  cell: Rect;
  /** Doors: the wall look they go with. */
  door?: string;
  /** Half the width of what the picture shows. */
  half: number;
}

/** One wall or door as drawn right now (test hook). */
export interface DrawnHouseWall {
  key: string;
  frame: string;
  alpha: number;
  /** Looks of the walls ending at it from the left and right ("" = none): "<left>|<right>". */
  sides: string;
}

/** The partition walls and doors of the house we are in, sorted by depth among people and furniture. */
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

  /** `people` = the players' containers. */
  update(dt: number, people: readonly Phaser.GameObjects.Container[]) {
    if (this.dirty) this.sync();
    for (const piece of this.pieces.values()) {
      const { image, cell, door, half } = piece;
      const middle = (cell.left + cell.right) / 2;
      let open = false;
      let target = 1;
      for (const p of people) {
        if (!p.visible) continue;
        const dx = Math.abs(p.x - middle);
        if (door && dx < BUILD_TILE / 2 + 4 && p.y > cell.top - 18 && p.y < cell.bottom + 18) open = true;
        // Behind it (drawn before), with more than the feet or hair under the picture.
        else if (p.depth < image.depth && dx < half + PERSON_HALF && p.y > cell.top - RISE) target = COVERING_ALPHA;
      }
      if (door) this.setFrame(image, doorFrame(door, open));
      const step = dt * 5;
      const { alpha } = image;
      if (alpha === target) continue;
      image.setAlpha(Math.abs(target - alpha) <= step ? target : alpha + Math.sign(target - alpha) * step);
      for (const side of piece.sides) side.setAlpha(image.alpha);
    }
  }

  /** A wall running across goes on into the room's side walls. */
  private drawnMask(mask: number, cx: number) {
    if (cx === 0 && mask & CONNECT.E) return mask | CONNECT.W;
    if (cx === this.room!.width / BUILD_TILE - 1 && mask & CONNECT.W) return mask | CONNECT.E;
    return mask;
  }

  private remove({ image, sides }: Piece) {
    for (const o of [image, ...sides]) o.destroy();
  }

  private setSides(piece: Piece, texture: string, left = "", right = "") {
    const key = `${left}|${right}`;
    if (piece.sidesKey === key) return;
    piece.sidesKey = key;
    for (const o of piece.sides) o.destroy();
    const { image } = piece;
    piece.sides = [left, right].flatMap((look, i) => {
      if (!look) return [];
      const side = this.scene.add.image(image.x, image.y, texture, wallFrame(look, CONNECT.E | CONNECT.W));
      const half = side.frame.width / 2;
      return side.setOrigin(0.5, 1).setScale(HOUSE_WALL_SCALE).setDepth(image.depth - 0.05).setAlpha(image.alpha).setCrop(i * half, 0, half, side.frame.height);
    });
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
        const mask = this.drawnMask(joint.mask, at.cx);
        const door = def.shape === "door" ? houseDoorLook(walls, room.slot, at.cx, at.cy) : undefined;
        // The frame of a door reaches over the walls beside it.
        const depth = room.y + at.cy * BUILD_TILE + FEET_LINE + (door ? 0.1 : 0);
        let piece = this.pieces.get(key);
        if (!piece) {
          const cell = houseCellRect(room, at.cx, at.cy);
          const image = this.scene.add
            .image((cell.left + cell.right) / 2, cell.bottom, texture, door ? doorFrame(door, false) : wallFrame(kind, mask))
            .setOrigin(0.5, 1)
            .setScale(HOUSE_WALL_SCALE)
            .setDepth(depth);
          piece = { image, cell, half: 0, sides: [], sidesKey: "|" };
          this.pieces.set(key, piece);
        }
        if (piece.image.depth !== depth) piece.image.setDepth(depth);
        piece.door = door;
        // A wall running down the screen is a narrow post.
        piece.half = door || joint.left || joint.right || mask & (CONNECT.E | CONNECT.W) ? BUILD_TILE / 2 : BUILD_TILE / 4;
        if (!door) this.setFrame(piece.image, wallFrame(kind, mask));
        this.setSides(piece, texture, door ? "" : joint.left, door ? "" : joint.right);
      }
    }
    for (const [key, piece] of this.pieces) {
      if (keep.has(key)) continue;
      this.remove(piece);
      this.pieces.delete(key);
    }
  }

  drawn(): DrawnHouseWall[] {
    return [...this.pieces].map(([key, { image, sidesKey }]) => ({ key, frame: image.frame.name, alpha: image.alpha, sides: sidesKey }));
  }

  destroy() {
    this.client.onStateChange.remove(this.changed);
    this.setRoom(undefined);
  }
}
