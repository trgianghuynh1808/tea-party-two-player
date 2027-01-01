import {
  BUILD_TILE,
  CONNECT,
  FARM_LAND_H,
  FARM_LAND_W,
  LIVESTOCK,
  LIVESTOCK_BUILDINGS,
  PROP_ART_DROP,
  PROP_SCALE,
  VIEW_ORDER,
  cellRect,
  farmLandOf,
  farmLandSpot,
  getBuildTile,
  getDecorationDef,
  getHouse,
  getHouseWall,
  houseCellRect,
  houseDoorLook,
  houseList,
  houseRoomAt,
  houseWallsOf,
  housePictureBox,
  houseRect,
  housesOf,
  parseHouseWallKey,
  parseTileKey,
  propAnchor,
  type DecorationDef,
} from "@boba/shared";
import type { BobaShopState } from "@boba/shared/schema";
import { decorImageUrl } from "../../customCatalog";
import { floorPieces, wallPieces } from "../../scenes/houseRoomArt";
import { HOUSE_WALL_SCALE, HOUSE_WALL_SHEET, wallPieceBox } from "../../scenes/houseWallArt";
import { wallJoint } from "../../scenes/houseWallJoint";
import { pieceName, pieceUrl, propUrl } from "../../scenes/YardView";
import { loadPicture } from "../../tet/tetPictures";
import type { Box, MapSpace } from "./mapSpaces";

/** Made by client/assets-src/map/capture.ts. */
const PICTURES = "assets/map";
/** Pixels of a sheet per world px: big places get smaller ones. */
const scaleOf = ({ width }: Box) => (width > 3000 ? 0.5 : width > 1200 ? 0.6 : 1);
/** The pens and barns of the livestock farm are on the quarters these lines make (px in the area). */
const PEN_SPLIT = { x: 541, y: 327 };

/**
 * The sheets of the map as the host's world is now: pictures of the areas, with the houses, buildings and furniture of the
 * players drawn from the same artwork as in the game. A sheet is drawn again only when something on it changed.
 */
export class MapArt {
  private readonly images = new Map<string, HTMLImageElement | null>();
  private readonly sheets = new Map<string, { canvas: HTMLCanvasElement; drawn: string }>();
  private loaded = 0;

  constructor(private readonly state: () => BobaShopState) {}

  /** The sheet as it is now (pictures still loading come later: ask again). `version` changes when it was drawn again. */
  sheet(space: MapSpace): { canvas: HTMLCanvasElement; scale: number; version: string } {
    const scale = scaleOf(space.box);
    let sheet = this.sheets.get(space.key);
    if (!sheet) {
      sheet = { canvas: document.createElement("canvas"), drawn: "" };
      this.sheets.set(space.key, sheet);
    }
    const version = `${this.loaded}|${this.contents(space)}`;
    if (version !== sheet.drawn) {
      sheet.drawn = version;
      const { canvas } = sheet;
      canvas.width = Math.round(space.box.width * scale);
      canvas.height = Math.round(space.box.height * scale);
      const ctx = canvas.getContext("2d")!;
      ctx.imageSmoothingQuality = "high";
      ctx.scale(scale, scale);
      ctx.translate(-space.box.x, -space.box.y);
      this.draw(ctx, space);
    }
    return { canvas: sheet.canvas, scale, version };
  }

  /** Give back the memory of every sheet but one. */
  keepOnly(key: string) {
    for (const other of this.sheets.keys()) if (other !== key) this.sheets.delete(other);
  }

  /** A picture of the game, or undefined until it is there (the sheets notice when it is). */
  image(url: string): HTMLImageElement | undefined {
    const known = this.images.get(url);
    if (known === undefined) {
      this.images.set(url, null);
      loadPicture(decorImageUrl(url)).then(
        (image) => {
          this.images.set(url, image);
          this.loaded++;
        },
        () => {}, // a missing picture is left out
      );
    }
    return known ?? undefined;
  }

  /** The picture of an area itself. */
  base(name: string): HTMLImageElement | undefined {
    return this.image(`${PICTURES}/${name}.webp`);
  }

  /** Everything that is drawn on a sheet, as text. */
  private contents({ area, kind, box }: MapSpace): string {
    const state = this.state();
    const parts: string[] = [`${kind}`, `${box.width}`];
    for (const d of state.decorations) if (inside(d, box)) parts.push(`${d.kind},${d.x},${d.y},${d.rotation ?? 0}`);
    if (area === "yard" || area === "farm") {
      for (const entry of state.tiles) parts.push(entry.join("="));
      for (const entry of state.tileRotations ?? []) parts.push(entry.join(">"));
    }
    if (area === "yard") for (const house of houseList(housesOf(state))) parts.push(house ? `${house.kind}@${house.cx},${house.cy}` : "-");
    if (area === "house") for (const entry of houseWallsOf(housesOf(state))?.entries() ?? []) parts.push(entry.join("="));
    if (area === "farm") for (const plot of state.farm.plots) parts.push(plot.owned ? "1" : "0");
    if (area === "livestock") parts.push(state.livestock.barns, `${state.livestock.hasMill}`);
    return parts.join(";");
  }

  private draw(ctx: CanvasRenderingContext2D, space: MapSpace) {
    const { box, area } = space;
    if (area === "house") this.drawRoom(ctx, space);
    else {
      ctx.fillStyle = area === "shop" || area === "restaurant" ? "#e8cda6" : area === "pond" ? "#3f9aa5" : area === "yard" ? "#84ba5a" : "#5e9f2c";
      ctx.fillRect(box.x, box.y, box.width, box.height);
      const base = this.base(area);
      if (base) ctx.drawImage(base, box.x, box.y, box.width, box.height);
    }
    if (area === "farm" || area === "livestock") this.drawOwned(ctx, area, box);

    /** Things that stand, from back to front. */
    const standing: { y: number; draw: () => void }[] = [];
    if (area === "yard" || area === "farm") this.tiles(ctx, box, standing);
    if (area === "yard") this.houses(ctx, standing);
    if (area === "house") this.partitions(ctx, space, standing);
    const flat = [...this.state().decorations].filter((d) => inside(d, box)).map((d) => ({ d, def: getDecorationDef(d.kind) }));
    for (const layer of ["wall", "floor"] as const) for (const { d, def } of flat) if (def?.layer === layer) this.furniture(ctx, def, d.x, d.y + def.height / 2, 0);
    for (const { d, def } of flat) {
      if (def?.layer === "object") standing.push({ y: d.y + def.height / 2, draw: () => this.furniture(ctx, def, d.x, d.y + def.height / 2, d.rotation ?? 0) });
    }
    standing.sort((a, b) => a.y - b.y);
    for (const piece of standing) piece.draw();
  }

  /** Floor and walls of a house, put together like HouseView does. */
  private drawRoom(ctx: CanvasRenderingContext2D, { box, kind }: MapSpace) {
    const look = getHouse(kind)?.interior;
    if (!look) return;
    ctx.fillStyle = `#${look.floor.toString(16).padStart(6, "0")}`;
    ctx.fillRect(box.x, box.y, box.width, box.height);
    for (const [url, pieces] of [
      [look.floorImage, floorPieces(box)],
      [look.wallImage, look.wallImage ? wallPieces(box, look.wallImage) : []],
    ] as const) {
      const image = url && this.image(url);
      // Half a pixel more: no seams between the pieces.
      if (image) for (const { x, y, from } of pieces) ctx.drawImage(image, from.x, from.y, from.width, from.height, x, y, from.width + 0.8, from.height + 0.8);
    }
  }

  /** The bought lands, barns and mill, out of the picture of an area that has them all. */
  private drawOwned(ctx: CanvasRenderingContext2D, area: "farm" | "livestock", box: Box) {
    const parts: Box[] = [];
    const { farm, livestock } = this.state();
    if (area === "farm") {
      const lands = new Set([...farm.plots].filter((p) => p.owned).map((p) => farmLandOf(p.id)));
      for (const land of lands) {
        const { x, y } = farmLandSpot(land);
        parts.push({ x: x - FARM_LAND_W / 2 - 12, y: y - FARM_LAND_H / 2 - 12, width: FARM_LAND_W + 24, height: FARM_LAND_H + 24 });
      }
    } else {
      for (const barn of livestock.barns.split(",").filter(Boolean)) {
        const building = LIVESTOCK_BUILDINGS[barn as keyof typeof LIVESTOCK_BUILDINGS];
        if (!building) continue;
        const right = building.left > PEN_SPLIT.x;
        const low = building.top > PEN_SPLIT.y;
        parts.push({
          x: LIVESTOCK.x + (right ? PEN_SPLIT.x : 198),
          y: LIVESTOCK.y + (low ? PEN_SPLIT.y : 40),
          width: right ? LIVESTOCK.width - PEN_SPLIT.x : PEN_SPLIT.x - 198,
          height: low ? LIVESTOCK.height - PEN_SPLIT.y : PEN_SPLIT.y - 40,
        });
      }
      const { left, top, right, bottom } = LIVESTOCK_BUILDINGS.mill;
      if (livestock.hasMill) parts.push({ x: LIVESTOCK.x + left - 14, y: LIVESTOCK.y + top - 62, width: right - left + 20, height: bottom - top + 74 });
    }
    const owned = parts.length ? this.base(`${area}-owned`) : undefined;
    if (!owned) return;
    const scale = owned.width / box.width;
    for (const { x, y, width, height } of parts) ctx.drawImage(owned, (x - box.x) * scale, (y - box.y) * scale, width * scale, height * scale, x, y, width, height);
  }

  private tiles(ctx: CanvasRenderingContext2D, box: Box, standing: { y: number; draw: () => void }[]) {
    const { tiles, tileRotations } = this.state();
    for (const [key, kind] of tiles) {
      const at = parseTileKey(key);
      const def = getBuildTile(kind);
      if (!at || !def) continue;
      const { cx, cy } = at;
      const cell = cellRect(cx, cy);
      if (!inside({ x: cell.left + 1, y: cell.top + 1 }, box)) continue;
      if (def.shape === "floor") {
        const image = this.image(pieceUrl(def.kind));
        if (image) ctx.drawImage(image, cell.left, cell.top, BUILD_TILE, BUILD_TILE);
        else {
          ctx.fillStyle = `#${def.color.toString(16).padStart(6, "0")}`;
          ctx.fillRect(cell.left, cell.top, BUILD_TILE, BUILD_TILE);
        }
      } else if (def.shape === "prop") {
        const foot = propAnchor(cx, cy);
        const decor = def.decor ? getDecorationDef(def.decor) : undefined;
        standing.push({
          y: foot.y,
          draw: () => {
            if (decor) return this.furniture(ctx, decor, foot.x, foot.y + PROP_ART_DROP, tileRotations?.get(key) ?? 0);
            const image = def.image ? this.image(propUrl(def.image)) : undefined;
            if (image) ctx.drawImage(image, foot.x - (image.width * PROP_SCALE) / 2, foot.y + PROP_ART_DROP - image.height * PROP_SCALE, image.width * PROP_SCALE, image.height * PROP_SCALE);
          },
        });
      } else {
        const image = this.image(pieceUrl(pieceName(tiles, def, cx, cy)));
        if (image) standing.push({ y: (cell.top + cell.bottom) / 2, draw: () => ctx.drawImage(image, cell.left, cell.bottom - image.height) });
      }
    }
  }

  private houses(ctx: CanvasRenderingContext2D, standing: { y: number; draw: () => void }[]) {
    for (const house of houseList(housesOf(this.state()))) {
      const def = getHouse(house?.kind);
      const rect = houseRect(house);
      const image = def?.image && this.image(def.image.url);
      if (!def || !rect || !image) continue;
      const { left, top, right, bottom } = housePictureBox(def, rect);
      standing.push({ y: rect.bottom, draw: () => ctx.drawImage(image, left, top, right - left, bottom - top) });
    }
  }

  /** Partition walls: their own pieces, without the half ones between two looks (HouseWallView). */
  private partitions(ctx: CanvasRenderingContext2D, { house, box }: MapSpace, standing: { y: number; draw: () => void }[]) {
    const houses = housesOf(this.state());
    const walls = houseWallsOf(houses);
    const room = houseRoomAt({ x: box.x + box.width / 2, y: box.y + box.height / 2 }, houses);
    if (!walls || !room) return;
    for (const [key, kind] of walls.entries()) {
      const at = parseHouseWallKey(key);
      const def = getHouseWall(kind);
      const image = at && def && at.slot === house ? this.image(HOUSE_WALL_SHEET) : undefined;
      if (!at || !def || !image) continue;
      const joint = wallJoint(walls, room.slot, at.cx, at.cy);
      const door = def.shape === "door" ? houseDoorLook(walls, room.slot, at.cx, at.cy) : undefined;
      const from = door ? wallPieceBox(door) : wallPieceBox(kind, joint.mask | (joint.down ? CONNECT.S : 0));
      const cell = houseCellRect(room, at.cx, at.cy);
      const [w, h] = [from.width * HOUSE_WALL_SCALE, from.height * HOUSE_WALL_SCALE];
      standing.push({
        y: (cell.top + cell.bottom) / 2 + (door ? 0.1 : 0),
        draw: () => ctx.drawImage(image, from.x, from.y, from.width, from.height, (cell.left + cell.right) / 2 - w / 2, cell.bottom - h, w, h),
      });
    }
  }

  /** A piece of furniture with the middle of its foot at (x, foot), as big as DecorController draws it. */
  private furniture(ctx: CanvasRenderingContext2D, def: DecorationDef, x: number, foot: number, rotation: number) {
    const url = (def.rotation === "views" && def.views?.[VIEW_ORDER[rotation]]) || def.image || def.views?.front;
    const image = url && this.image(url);
    if (!image) return;
    if (def.layer !== "object") {
      ctx.drawImage(image, x - def.width / 2, foot - def.height, def.width, def.height);
      return;
    }
    // Every facing keeps the scale of the front picture.
    const front = (def.image && this.image(def.image)) || image;
    const scale = (def.imageHeight ?? def.height) / front.height;
    ctx.drawImage(image, x - (image.width * scale) / 2, foot - image.height * scale, image.width * scale, image.height * scale);
  }
}

const inside = ({ x, y }: { x: number; y: number }, box: Box) => x >= box.x && x < box.x + box.width && y >= box.y && y < box.y + box.height;
