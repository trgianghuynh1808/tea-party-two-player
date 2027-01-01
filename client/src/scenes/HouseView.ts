import Phaser from "phaser";
import type { Room } from "@colyseus/sdk";
import {
  BUILD_TILE,
  HOUSE,
  HOUSE_WALL_BOTTOM,
  HOUSE_ZOOM,
  OUTDOOR,
  PLAYER_RADIUS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  YARD,
  YARD_COLS,
  YARD_ROWS,
  areaOf,
  getHouse,
  houseDefOf,
  houseDoor,
  houseList,
  housePictureBox,
  houseFitsGrid,
  houseFrontCells,
  housePlaceError,
  houseRect,
  houseSwapSpot,
  housesOf,
  cellRect,
  type Area,
  type HouseDef,
  type HouseRoom,
  type HouseSite,
  type PlacedHouse,
  type Rect,
} from "@boba/shared";
import type { BobaShopState } from "@boba/shared/schema";
import { loadImages } from "../noelExtras/lazyImages";
import { FEET_Y } from "./characterArt";
import { floorPieces, roomImages, wallPieces } from "./houseRoomArt";
import { addSceneArt } from "./sceneArt";
import type { DrawnHouseWall } from "./HouseWallView";
import { TET_HOUSE_HINT_RISE } from "../tet/tetLayout";
import { isTetThemeOn } from "../tet/tetRules";
import { HOUSE_PLACING, type HousePlaceRequest, type HousePlacing } from "../ui/BuildPanel";

const FLOOR_DEPTH = -1000;
const WALL_DEPTH = -900;
/** Doormat in the yard: above the built floors, below everybody. */
const MAT_DEPTH = -898;
const GHOST_DEPTH = 14990;
const OK_COLOR = 0x2a9d8f;
const BAD_COLOR = 0xe63946;
/** See-through share of a house that hides somebody, and of the placed one while its new spot is being picked. */
const COVERING_ALPHA = 0.45;
const MOVING_ALPHA = 0.35;

// ---------------------------------------------------------------- Art

const textureKey = (url: string) => `house:${url}`;

/** Texture key of `url`, or undefined while it loads (then `onReady` runs once it is there; a failed one is fetched again). */
function ensureImage(scene: Phaser.Scene, url: string, onReady: () => void): string | undefined {
  const key = textureKey(url);
  if (scene.textures.exists(key)) return key;
  loadImages(scene, [`${import.meta.env.BASE_URL}${url}`], ([image]) => {
    if (!scene.textures.exists(key)) scene.textures.addImage(key, image);
    onReady();
  });
  return undefined;
}

// ---------------------------------------------------------------- Looking closer

type Camera = Phaser.Cameras.Scene2D.Camera;

/** Point of the 960 x 600 view -> world, for a scrolled and zoomed camera (Phaser zooms around the middle of the view). */
export function screenToWorld(cam: Camera, x: number, y: number): { x: number; y: number } {
  return {
    x: cam.scrollX + cam.width / 2 + (x - cam.width / 2) / cam.zoom,
    y: cam.scrollY + cam.height / 2 + (y - cam.height / 2) / cam.zoom,
  };
}
/** The way back: world -> point of the 960 x 600 view. */
export function worldToScreen(cam: Camera, x: number, y: number): { x: number; y: number } {
  return {
    x: cam.width / 2 + (x - cam.scrollX - cam.width / 2) * cam.zoom,
    y: cam.height / 2 + (y - cam.scrollY - cam.height / 2) * cam.zoom,
  };
}

/** Fixed on the screen: the HUD, the sell zone, the joystick... (the weather's tint is below, it covers the view zoomed or not). */
const HUD_DEPTH = 10000;
const isScreenFixed = (o: Phaser.GameObjects.GameObject) => {
  const { scrollFactorX, depth } = o as Phaser.GameObjects.Image;
  return scrollFactorX === 0 && depth >= HUD_DEPTH;
};

/**
 * Zooms the scene's main camera without the texts and buttons that are fixed on the screen: while zoomed, a second
 * camera on top draws those at their normal size and place, and each camera skips what the other one draws.
 */
export class ZoomedView {
  private readonly hud: Camera;

  constructor(private readonly scene: Phaser.Scene) {
    const { width, height } = scene.scale;
    this.hud = scene.cameras.add(0, 0, width, height, false, "hud").setVisible(false);
    // After everything of this frame was created and moved (some views do that in POST_UPDATE), right before it is drawn.
    scene.events.on(Phaser.Scenes.Events.PRE_RENDER, this.split, this);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, this.destroy, this);
    scene.events.once(Phaser.Scenes.Events.DESTROY, this.destroy, this);
  }

  private destroy() {
    const { events } = this.scene;
    events.off(Phaser.Scenes.Events.PRE_RENDER, this.split, this);
    events.off(Phaser.Scenes.Events.SHUTDOWN, this.destroy, this);
    events.off(Phaser.Scenes.Events.DESTROY, this.destroy, this);
  }

  setZoom(zoom: number) {
    this.scene.cameras.main.setZoom(zoom);
    this.hud.setVisible(zoom !== 1);
    if (zoom === 1) for (const o of this.scene.children.list) o.cameraFilter = 0;
    else this.split();
  }

  private split() {
    if (!this.hud.visible) return;
    const main = this.scene.cameras.main.id;
    for (const o of this.scene.children.list) o.cameraFilter = isScreenFixed(o) ? main : this.hud.id;
  }
}

/** Draw `def` into `box`, a container standing on the footprint's bottom-left corner. */
function drawHouse(scene: Phaser.Scene, box: Phaser.GameObjects.Container, def: HouseDef) {
  box.removeAll(true);
  box.setData("kind", def.id);
  const w = def.w * BUILD_TILE;
  const h = def.h * BUILD_TILE;
  if (def.image) {
    const { url, width, height, dx = 0, dy = 0 } = def.image;
    const key = ensureImage(scene, url, () => {
      if (box.scene && box.getData("kind") === def.id) drawHouse(scene, box, def);
    });
    if (key) return void box.add(scene.add.image(w / 2 + dx, dy, key).setOrigin(0.5, 1).setDisplaySize(width, height));
  }
  // No picture, or still loading: a timber frame over the whole footprint, with the door where it will be.
  const piece = (x: number, y: number, name: string, color: number) => box.add(addSceneArt(scene, x, y, name, color).setOrigin(0, 1));
  for (let cx = 0; cx < def.w; cx++) {
    for (let cy = 0; cy < def.h; cy++) piece(cx * BUILD_TILE, -cy * BUILD_TILE, "house-frame-wall", def.color);
    piece(cx * BUILD_TILE, -h, "house-frame-roof", def.roof);
  }
  piece(def.doorX - 20, 0, "house-frame-door", 0x6d4c41);
}

// ---------------------------------------------------------------- The houses in the yard and the room inside

/** Strip under a room (world px): the view is 600 / HOUSE_ZOOM high, the smallest room HOUSE.height. */
const FRONT_EDGE = WORLD_HEIGHT / HOUSE_ZOOM - HOUSE.height;
const FRONT_COLOR = 0x774a31;
/** A person in a tall hat, from the feet. */
const TALLEST_PERSON_PX = 84;
/** Bottom of the hint above the door, from the front wall: over the name (large on phones) of somebody standing at the wall. */
const HINT_RISE = PLAYER_RADIUS + FEET_Y - TALLEST_PERSON_PX - 8 - 18;
/** Only the door our player is this near to (world px from its doormat) shows its hint: it covers the front of the house. */
const HINT_REACH = 110;
const HINT_OPEN = "Bước lên thảm để vào nhà";
/** Houses beyond the first while somebody in the room plays an older version of the game (HouseSet.rooms false). */
const HINT_SHUT = "Cửa tạm đóng: người chơi cùng cần tải lại trò chơi";

/** What the camera may show inside `room`: the smallest one is exactly one view. */
export const houseViewBox = ({ x, y, width, height }: HouseRoom) => ({ x, y, width, height: height + FRONT_EDGE });
export const sameHouseRoom = (a: HouseRoom | undefined, b: HouseRoom | undefined) => a?.x === b?.x && a?.width === b?.width && a?.height === b?.height;

/** One house as drawn in the yard right now. */
interface OutsideInfo {
  /** "" = none. */
  kind: string;
  /** Whether the outside is shown, and how see-through it is. */
  visible: boolean;
  alpha: number;
  depth: number;
  /** What the picture covers (world px). */
  box: Rect | null;
}

/** The houses as drawn right now (test hook `house()`); the fields of OutsideInfo are the first house's. */
export interface HouseRenderInfo extends OutsideInfo {
  /** Every house, index = slot. */
  slots: (OutsideInfo & { hint: string })[];
  /** House whose floor and walls the room shows ("" = we were in none yet), and that room. */
  interior: string;
  room: HouseRoom | null;
  /** The spot being picked (buy / move / swap), null = none. */
  placing: HousePlacing | null;
  /** Partition walls and doors drawn in that room, and what is picked in the panel to draw more ("" = nothing). */
  walls: DrawnHouseWall[];
  wallTool: string;
  /** What the preview of the wall being drawn says ("" = none). */
  wallPreview: string;
}

/** One house's outside in the yard, sorted by depth like the other buildings, with its doormat and the hint above it. */
class HouseOutside {
  readonly picture: Phaser.GameObjects.Container;
  private readonly mat: Phaser.GameObjects.Image;
  private readonly hint: Phaser.GameObjects.Text;
  private drawn = "";
  box?: Rect;

  constructor(
    private readonly scene: Phaser.Scene,
    sized: (px: number, text: Phaser.GameObjects.Text) => void,
  ) {
    this.picture = scene.add.container(0, 0).setVisible(false);
    this.mat = addSceneArt(scene, 0, 0, "mat-shop", 0xcc5847).setDepth(MAT_DEPTH).setVisible(false);
    this.hint = scene.add
      .text(0, 0, HINT_OPEN, {
        fontFamily: "sans-serif",
        fontSize: "12px",
        color: "#3d2c29",
        backgroundColor: "#fdf6ecd9",
        padding: { x: 4, y: 1 },
      })
      .setOrigin(0.5, 1)
      .setAlign("center")
      .setWordWrapWidth(220)
      .setVisible(false);
    sized(12, this.hint);
  }

  /** True when the house is another one or stands somewhere else than before. */
  sync(house: PlacedHouse | undefined, open: boolean): boolean {
    const hint = open ? HINT_OPEN : HINT_SHUT;
    if (this.hint.text !== hint) this.hint.setText(hint);
    const def = houseDefOf(house);
    const key = def ? `${def.id},${house!.cx},${house!.cy}` : "";
    if (key === this.drawn) return false;
    this.drawn = key;
    const rect = houseRect(house);
    const door = houseDoor(house);
    this.box = def && rect ? housePictureBox(def, rect) : undefined;
    if (def && rect && door) {
      this.picture.setPosition(rect.left, rect.bottom).setDepth(rect.bottom);
      if (this.picture.getData("kind") !== def.id) drawHouse(this.scene, this.picture, def);
      const x = (door.enter.left + door.enter.right) / 2;
      this.mat.setPosition(x, (door.enter.top + door.enter.bottom) / 2 + 2);
      this.hint.setPosition(x, rect.bottom + HINT_RISE).setDepth(rect.bottom + 0.6);
    }
    return true;
  }

  show(outdoors: boolean) {
    for (const o of [this.picture, this.mat]) o.setVisible(outdoors && !!this.box);
    if (!outdoors || !this.box) this.hint.setVisible(false);
  }

  /** How far `at` is from the doormat. */
  distance(at: { x: number; y: number }): number {
    return this.mat.visible ? Math.hypot(at.x - this.mat.x, at.y - this.mat.y) : Infinity;
  }

  showHint(on: boolean) {
    if (on && this.box) this.hint.setY(this.picture.y + (isTetThemeOn() ? Math.min(HINT_RISE, TET_HOUSE_HINT_RISE) : HINT_RISE));
    if (this.hint.visible !== on) this.hint.setVisible(on);
  }

  /** See-through while it is being moved or somebody is behind it. */
  fade(dt: number, people: readonly Phaser.GameObjects.Container[], moving: boolean) {
    const { box, picture } = this;
    if (!box || !picture.visible) return;
    let target = moving ? MOVING_ALPHA : 1;
    // Drawn before the house (feet above its front wall) and under its picture: show them through it.
    for (const p of people) {
      if (p.y < picture.depth && p.y > box.top + 6 && p.x > box.left - 8 && p.x < box.right + 8) target = Math.min(target, COVERING_ALPHA);
    }
    const alpha = picture.alpha;
    const step = dt * 5;
    picture.setAlpha(Math.abs(target - alpha) <= step ? target : alpha + Math.sign(target - alpha) * step);
  }

  info(kind: string): OutsideInfo & { hint: string } {
    const { visible, alpha, depth } = this.picture;
    return { kind, visible, alpha, depth, box: this.box ?? null, hint: this.hint.visible ? this.hint.text : "" };
  }
}

/**
 * The host's houses: their outsides in the yard and the floor and walls of the room we are in. Reads housesOf(state)
 * every frame, so a purchase, move, swap or sale by the host shows for everyone at once.
 */
export class HouseView {
  private readonly outsides: HouseOutside[] = [];
  private roomArt: Phaser.GameObjects.GameObject[] = [];
  private area?: Area;
  /** The room we are in, or were in last. */
  private inside?: HouseRoom;
  private interior = "";
  private drawnRoom?: HouseRoom;
  /** Slot of the house being moved or swapped. */
  private moving?: number;
  /** Copies of the names the houses would hide, drawn over them (by player container). */
  private readonly names = new Map<Phaser.GameObjects.Container, Phaser.GameObjects.Text>();

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly room: Room<BobaShopState>,
    private readonly sized: (px: number, text: Phaser.GameObjects.Text) => void,
  ) {
    window.addEventListener(HOUSE_PLACING, this.onPlacing);
    this.sync();
  }

  private onPlacing = (e: Event) => {
    const placing = (e as CustomEvent<HousePlacing | undefined>).detail;
    this.moving = placing && placing.action !== "buy" ? placing.slot : undefined;
  };

  /** Our player walked into `area`; `room` = the house's room they are in. */
  setArea(area: Area, room?: HouseRoom) {
    this.area = area;
    if (room) this.inside = room;
    this.sync();
    this.applyArea();
  }

  private applyArea() {
    for (const o of this.outsides) o.show(!this.area || this.area === "yard");
    for (const o of this.roomArt) (o as Phaser.GameObjects.Image).setVisible(this.area === "house");
  }

  /** `people` = the players' containers, `me` = our own. */
  update(dt: number, people: readonly Phaser.GameObjects.Container[], me?: Phaser.GameObjects.Container) {
    this.sync();
    const away = this.outsides.map((o) => (me ? o.distance(me) : Infinity));
    const near = Math.min(HINT_REACH, ...away);
    this.outsides.forEach((o, slot) => o.showHint(away[slot] === near));
    this.liftNames(people);
    this.outsides.forEach((o, slot) => o.fade(dt, people, this.moving === slot));
  }

  /** Names of players behind a house stay readable: a copy with a light outline stands right in front of it. */
  private liftNames(people: readonly Phaser.GameObjects.Container[]) {
    for (const [person, copy] of this.names) {
      if (people.includes(person)) continue;
      copy.destroy();
      this.names.delete(person);
    }
    for (const person of people) {
      // The name is the first text of a player's container (ShopScene.createPlayerView).
      const name = person.list.find((o): o is Phaser.GameObjects.Text => o instanceof Phaser.GameObjects.Text);
      let copy = this.names.get(person);
      const x = person.x + (name?.x ?? 0);
      const y = person.y + (name?.y ?? 0);
      /** Depth of the front-most house that covers the name. */
      let cover = -Infinity;
      if (name?.visible && person.visible) {
        for (const { box, picture } of this.outsides) {
          if (!box || !picture.visible || person.depth >= picture.depth) continue;
          const over = x + name.width / 2 > box.left && x - name.width / 2 < box.right && y + name.height / 2 > box.top && y - name.height / 2 < box.bottom;
          if (over) cover = Math.max(cover, picture.depth);
        }
      }
      if (!name || cover === -Infinity) {
        copy?.setVisible(false);
        continue;
      }
      if (!copy) {
        copy = this.scene.add.text(0, 0, "", { fontFamily: "sans-serif", fontStyle: "bold", stroke: "#fdf6ec", strokeThickness: 4 }).setOrigin(0.5);
        this.names.set(person, copy);
      }
      // Size and sharpness follow the canvas (ShopScene.sized); setting them redraws the text, so only on a change.
      const { fontSize, color, resolution } = name.style;
      if (copy.style.fontSize !== fontSize) copy.setFontSize(fontSize);
      if (copy.style.color !== color) copy.setColor(color as string);
      if (copy.style.resolution !== resolution) copy.setResolution(resolution);
      copy.setText(name.text).setPosition(x, y).setAlpha(person.alpha).setDepth(cover + 0.5).setVisible(true);
    }
  }

  private sync() {
    const houses = housesOf(this.room.state);
    const rooms = !!this.room.state.houses?.rooms;
    const list = houseList(houses);
    let changed = false;
    list.forEach((house, slot) => {
      const outside = (this.outsides[slot] ??= new HouseOutside(this.scene, this.sized));
      if (!outside.sync(house, slot === 0 || rooms)) return;
      changed = true;
      // The room's pictures, so that it is all there when somebody walks in.
      const look = houseDefOf(house)?.interior;
      for (const url of [look?.floorImage, look?.wallImage]) if (url) ensureImage(this.scene, url, () => {});
    });
    // Sold: the room keeps its last look for the moment people need to get out.
    const def = this.area === "house" && this.inside ? houseDefOf(list[this.inside.slot]) : undefined;
    if (def) this.drawRoom(def, this.inside!);
    if (changed) this.applyArea();
  }

  /** Floor and back wall inside (the doormat is drawn by ShopScene like the tea shop's). */
  private drawRoom(def: HouseDef, room: HouseRoom, again = false) {
    if (!again && this.interior === def.id && sameHouseRoom(this.drawnRoom, room)) return;
    this.interior = def.id;
    this.drawnRoom = room;
    for (const o of this.roomArt) o.destroy();
    this.roomArt = [];
    const { scene } = this;
    const look = def.interior;
    const { x, y, width, height } = room;
    /** The pictures are made for the smallest room; bigger ones are put together from their parts. */
    const large = width > HOUSE.width;
    const redraw = () => {
      if (scene.sys.isActive() && this.interior === def.id && sameHouseRoom(this.drawnRoom, room)) this.drawRoom(def, room, true);
    };
    const floorTop = y + HOUSE_WALL_BOTTOM;
    const floor = look.floorImage && ensureImage(scene, look.floorImage, redraw);
    const floorArt = !floor
      ? [scene.add.rectangle(x, floorTop, width, height - HOUSE_WALL_BOTTOM, look.floor).setOrigin(0)]
      : large
        ? roomImages(scene, floor, floorPieces(room))
        : [scene.add.image(x, floorTop, floor).setOrigin(0).setDisplaySize(width, height - HOUSE_WALL_BOTTOM)];
    const wall = look.wallImage && ensureImage(scene, look.wallImage, redraw);
    const wallArt = !wall
      ? [scene.add.rectangle(x, y, width, HOUSE_WALL_BOTTOM, look.wall).setOrigin(0)]
      : large
        ? roomImages(scene, wall, wallPieces(room, look.wallImage!))
        : [scene.add.image(x, y, wall).setOrigin(0).setDisplaySize(width, HOUSE_WALL_BOTTOM)];
    for (const o of floorArt) o.setDepth(FLOOR_DEPTH);
    for (const o of wallArt) o.setDepth(WALL_DEPTH);
    // Soft shadow where the wall meets the floor.
    const shadow = scene.add.graphics().setDepth(WALL_DEPTH + 1);
    shadow.fillGradientStyle(0x3d2c29, 0x3d2c29, 0x3d2c29, 0x3d2c29, 0.28, 0.28, 0, 0).fillRect(x, floorTop, width, 8);
    this.roomArt.push(...floorArt, ...wallArt, shadow);
    // The view reaches a little below the room: the front wall's top edge fills the rest.
    for (let at = 0; at < width; at += HOUSE.width) {
      const rest = Math.min(HOUSE.width, width - at);
      const crop: [number, number, number, number] | undefined = rest < HOUSE.width ? [0, 0, rest, FRONT_EDGE] : undefined;
      this.roomArt.push(addSceneArt(scene, x + at, y + height, "house-front", FRONT_COLOR, crop).setOrigin(0).setDepth(WALL_DEPTH + 1));
    }
    this.applyArea();
  }

  info(): Omit<HouseRenderInfo, "placing" | "walls" | "wallTool" | "wallPreview"> {
    const list = houseList(housesOf(this.room.state));
    const slots = this.outsides.map((o, slot) => o.info(houseDefOf(list[slot])?.id ?? ""));
    const first = slots[0] ?? { kind: "", visible: false, alpha: 1, depth: 0, box: null };
    return { ...first, slots, interior: this.interior, room: this.drawnRoom ?? null };
  }

  destroy() {
    window.removeEventListener(HOUSE_PLACING, this.onPlacing);
    for (const copy of this.names.values()) copy.destroy();
    this.names.clear();
  }
}

// ---------------------------------------------------------------- Picking a spot

/** Dragging this close to the edge of the screen (world px) scrolls the yard, after holding for a moment. */
const EDGE = 70;
const EDGE_SPEED = 420;
const EDGE_HOLD_MS = 250;
/** People walk and tiles change while a spot is being picked: check it again this often. */
const RECHECK_MS = 1500;
/** Screen strips (world px) under the HUD and under the bar with the price. */
const CLEAR_TOP = 90;
const CLEAR_BOTTOM = 150;

/**
 * Choosing where a bought, moved or swapped house goes (driven by BuildController): a see-through house, green where
 * it can stand and red where it can't. Tapping the yard puts it there, dragging carries it along. Nothing is sent
 * from here: the bar over the game (HouseShop in BuildPanel) shows the price and sends the action on "OK".
 */
export class HousePlacer {
  private placing?: HousePlacing;
  private drag?: { pointerId: number; dx: number; dy: number; since: number };
  /** Where the camera looks, relative to our character (the spot may be far from it). */
  private shift = { x: 0, y: 0 };
  private nextCheck = 0;
  private art?: Phaser.GameObjects.Container;
  private readonly marks: Phaser.GameObjects.Graphics;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly room: Room<BobaShopState>,
  ) {
    this.marks = scene.add.graphics().setDepth(GHOST_DEPTH + 1);
    scene.events.on(Phaser.Scenes.Events.UPDATE, this.update, this);
  }

  get active() {
    return !!this.placing;
  }

  get dragging() {
    return !!this.drag;
  }

  info(): HousePlacing | null {
    return this.placing ?? null;
  }

  start(request: HousePlaceRequest) {
    this.cancel();
    const { action, slot } = request;
    const house = this.standing(slot);
    const from = houseDefOf(house)?.id ?? "";
    const def = getHouse(request.kind);
    if (!def || !this.isCurrent(action, slot, from)) return;
    const at = !house || action === "buy" ? this.freeSpot(def, slot) : action === "swap" ? houseSwapSpot(house, def.id) : house;
    this.placing = { action, slot, from, kind: def.id, cx: at.cx, cy: at.cy };
    this.art = this.scene.add.container(0, 0).setDepth(GHOST_DEPTH).setAlpha(0.75);
    drawHouse(this.scene, this.art, def);
    this.refresh();
    this.lookAtSpot();
  }

  /** Stop picking. Always announced, also when nothing was picked: the bar then drops its question about selling. */
  cancel() {
    if (!this.placing) return this.announce();
    this.placing = undefined;
    this.drag = undefined;
    this.art?.destroy();
    this.art = undefined;
    this.marks.clear();
    this.shift = { x: 0, y: 0 };
    this.scene.cameras.main.setFollowOffset(0, 0);
    this.announce();
  }

  /** Input is off (walking on a phone): let go of the house, keep the spot. */
  release() {
    this.drag = undefined;
  }

  destroy() {
    this.cancel();
    this.scene.events.off(Phaser.Scenes.Events.UPDATE, this.update, this);
  }

  down(pointer: Phaser.Input.Pointer) {
    const { placing } = this;
    const rect = houseRect(placing);
    if (!placing || !rect || this.drag) return;
    const { worldX: x, worldY: y } = pointer;
    const box = housePictureBox(getHouse(placing.kind)!, rect);
    // On the house: carry it by that point. Elsewhere: it comes to the finger.
    const grabbed = x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
    this.drag = {
      pointerId: pointer.id,
      dx: grabbed ? rect.left - x : (rect.left - rect.right) / 2,
      dy: grabbed ? rect.top - y : (rect.top - rect.bottom) / 2,
      since: performance.now(),
    };
    this.dragTo(x, y);
  }

  move(pointer: Phaser.Input.Pointer) {
    if (this.drag?.pointerId === pointer.id) this.dragTo(pointer.worldX, pointer.worldY);
  }

  up(pointer: Phaser.Input.Pointer) {
    if (this.drag?.pointerId === pointer.id) this.drag = undefined;
  }

  private dragTo(x: number, y: number) {
    const { placing, drag } = this;
    const def = getHouse(placing?.kind);
    if (!placing || !drag || !def) return;
    const cx = Phaser.Math.Clamp(Math.round((x + drag.dx - YARD.x) / BUILD_TILE), 0, YARD_COLS - def.w);
    const cy = Phaser.Math.Clamp(Math.round((y + drag.dy - YARD.y) / BUILD_TILE), 0, YARD_ROWS - def.h);
    if (cx === placing.cx && cy === placing.cy) return;
    this.placing = { ...placing, cx, cy };
    this.refresh();
  }

  private standing(slot: number) {
    return houseList(housesOf(this.room.state))[slot];
  }

  /** The house we started from is still the one standing there. */
  private isCurrent(action: HousePlacing["action"], slot: number, from: string) {
    const now = houseDefOf(this.standing(slot))?.id ?? "";
    return action === "buy" ? !now : !!now && now === from;
  }

  private update(_time: number, deltaMs: number) {
    const { placing, drag } = this;
    if (!placing) return;
    const me = this.me();
    if (!me || areaOf(me) !== "yard" || !this.isCurrent(placing.action, placing.slot, placing.from)) return this.cancel();
    const now = performance.now();
    if (drag && now - drag.since > EDGE_HOLD_MS) {
      const pointer = this.scene.input.manager.pointers.find((p) => p?.id === drag.pointerId);
      if (pointer) {
        const push = (at: number, size: number) => (at < EDGE ? -1 : at > size - EDGE ? 1 : 0);
        const px = push(pointer.x, WORLD_WIDTH);
        const py = push(pointer.y, WORLD_HEIGHT);
        if (px || py) {
          const step = (EDGE_SPEED * Math.min(deltaMs, 50)) / 1000;
          const mid = this.scene.cameras.main.midPoint;
          this.look(me, mid.x + px * step, mid.y + py * step);
          const at = this.scene.cameras.main.getWorldPoint(pointer.x, pointer.y);
          this.dragTo(at.x, at.y);
        }
      }
    }
    if (now >= this.nextCheck && !this.drag) this.refresh();
  }

  private me() {
    return this.room.state.players?.get(this.room.sessionId);
  }

  /** Centre the camera on (x, y), as far as the yard's edges allow; walking still scrolls it. */
  private look(me: { x: number; y: number }, x: number, y: number) {
    const cx = Phaser.Math.Clamp(x, OUTDOOR.x + WORLD_WIDTH / 2, OUTDOOR.x + OUTDOOR.width - WORLD_WIDTH / 2);
    const cy = Phaser.Math.Clamp(y, OUTDOOR.y + WORLD_HEIGHT / 2, OUTDOOR.y + OUTDOOR.height - WORLD_HEIGHT / 2);
    this.shift = { x: cx - me.x, y: cy - me.y };
    this.scene.cameras.main.setFollowOffset(-this.shift.x, -this.shift.y);
  }

  /**
   * Bring the house on screen, roof included (clear of the HUD at the top and the bar at the bottom), if it isn't.
   * One too tall for that shows its front: that is where the door and the ground it needs are.
   */
  private lookAtSpot() {
    const rect = houseRect(this.placing);
    const def = getHouse(this.placing?.kind);
    const me = this.me();
    if (!rect || !def || !me) return;
    const pic = housePictureBox(def, rect);
    const left = Math.min(pic.left, rect.left);
    const right = Math.max(pic.right, rect.right);
    const top = Math.min(pic.top, rect.top);
    const { scrollX, scrollY } = this.scene.cameras.main;
    const clear =
      left >= scrollX + 30 &&
      right <= scrollX + WORLD_WIDTH - 30 &&
      top >= scrollY + CLEAR_TOP &&
      rect.bottom <= scrollY + WORLD_HEIGHT - CLEAR_BOTTOM;
    if (clear) return;
    const middle = (top + rect.bottom + CLEAR_BOTTOM - CLEAR_TOP) / 2;
    this.look(me, (left + right) / 2, Math.max(middle, rect.bottom + CLEAR_BOTTOM - WORLD_HEIGHT / 2));
  }

  private site(slot: number): HouseSite {
    const { tiles, players } = this.room.state;
    const people: { x: number; y: number }[] = [];
    players.forEach((p) => people.push({ x: p.x, y: p.y }));
    return { tiles, people, radius: PLAYER_RADIUS, house: housesOf(this.room.state), slot };
  }

  /** The free spot nearest to the middle of the screen; when none is found quickly, the nearest one in the yard. */
  private freeSpot(def: HouseDef, slot: number): PlacedHouse {
    const mid = this.scene.cameras.main.midPoint;
    const all: { spot: PlacedHouse; d: number }[] = [];
    for (let cy = 0; cy <= YARD_ROWS - def.h; cy++) {
      for (let cx = 0; cx <= YARD_COLS - def.w; cx++) {
        const spot = { kind: def.id, cx, cy };
        if (!houseFitsGrid(spot)) continue;
        const r = houseRect(spot)!;
        all.push({ spot, d: Math.hypot((r.left + r.right) / 2 - mid.x, (r.top + r.bottom) / 2 - mid.y) });
      }
    }
    all.sort((a, b) => a.d - b.d);
    const site = this.site(slot);
    const until = performance.now() + 80;
    for (const { spot } of all) {
      if (!housePlaceError(spot, site)) return spot;
      if (performance.now() > until) break;
    }
    return all[0].spot;
  }

  /** Check the spot, redraw the ghost there and tell the bar. */
  private refresh() {
    const { placing } = this;
    if (!placing) return;
    this.nextCheck = performance.now() + RECHECK_MS;
    const house = this.standing(placing.slot);
    const same = placing.action === "move" && placing.cx === house?.cx && placing.cy === house.cy;
    placing.reason = same ? "Chạm hoặc kéo nhà tới chỗ mới" : housePlaceError(placing, this.site(placing.slot));
    const rect = houseRect(placing)!;
    this.art?.setPosition(rect.left, rect.bottom);
    const color = placing.reason && !same ? BAD_COLOR : OK_COLOR;
    const g = this.marks.clear();
    g.fillStyle(color, 0.38).fillRect(rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top);
    g.lineStyle(3, color, 1).strokeRect(rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top);
    // The way in, which stays free.
    g.fillStyle(color, 0.22);
    for (const { cx, cy } of houseFrontCells(placing)) {
      const c = cellRect(cx, cy);
      g.fillRect(c.left, c.top, BUILD_TILE, BUILD_TILE);
    }
    this.announce();
  }

  private announce() {
    window.dispatchEvent(new CustomEvent<HousePlacing | undefined>(HOUSE_PLACING, { detail: this.placing && { ...this.placing } }));
  }
}
