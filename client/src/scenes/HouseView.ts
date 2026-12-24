import Phaser from "phaser";
import type { Room } from "@colyseus/sdk";
import {
  BUILD_TILE,
  HOUSE,
  HOUSE_EAVES,
  HOUSE_ROOF_RISE,
  HOUSE_WALL_BOTTOM,
  HOUSE_ZOOM,
  OUTDOOR,
  PLAYER_RADIUS,
  WALL_SKIRTING,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  YARD,
  YARD_COLS,
  YARD_ROWS,
  areaOf,
  getHouse,
  houseDefOf,
  houseDoor,
  housePictureBox,
  houseFitsGrid,
  houseFrontCells,
  housePlaceError,
  houseRect,
  houseSwapSpot,
  cellRect,
  type Area,
  type HouseDef,
  type HouseSite,
  type PlacedHouse,
  type Rect,
} from "@boba/shared";
import type { BobaShopState } from "@boba/shared/schema";
import { bake } from "./bake";
import { HOUSE_PLACING, type HousePlaceRequest, type HousePlacing } from "../ui/BuildPanel";

const FLOOR_DEPTH = -1000;
const WALL_DEPTH = -900;
/** Doormat and hint in the yard: above the built floors, below everybody. */
const MAT_DEPTH = -898;
const GHOST_DEPTH = 14990;
const OK_COLOR = 0x2a9d8f;
const BAD_COLOR = 0xe63946;
/** See-through share of a house that hides somebody, and of the placed one while its new spot is being picked. */
const COVERING_ALPHA = 0.45;
const MOVING_ALPHA = 0.35;

// ---------------------------------------------------------------- Art

const textureKey = (url: string) => `house:${url}`;

/** Texture key of `url`, or undefined while it loads (then `onReady` runs once it is there). */
function ensureImage(scene: Phaser.Scene, url: string, onReady: () => void): string | undefined {
  const key = textureKey(url);
  if (scene.textures.exists(key)) return key;
  scene.load.once(`filecomplete-image-${key}`, onReady);
  scene.load.image(key, url);
  if (!scene.load.isLoading()) scene.load.start();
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
  // Placeholder (no picture, or still loading): wall, roof, windows and the door.
  const g = scene.add.graphics();
  const wall = Math.round(h * 0.55);
  g.fillStyle(def.color).fillRect(0, -wall, w, wall);
  g.fillStyle(0x3d2c29, 0.25).fillRect(0, -8, w, 8);
  g.lineStyle(2, 0x3d2c29).strokeRect(1, -wall, w - 2, wall - 1);
  const roof = [
    { x: 24, y: -h - HOUSE_ROOF_RISE },
    { x: w - 24, y: -h - HOUSE_ROOF_RISE },
    { x: w + HOUSE_EAVES, y: -wall + 8 },
    { x: -HOUSE_EAVES, y: -wall + 8 },
  ];
  g.fillStyle(def.roof).fillPoints(roof, true);
  g.lineStyle(2, 0x3d2c29).strokePoints(roof, true, true);
  const doorH = Math.min(64, wall - 14);
  g.fillStyle(0x6d4c41).fillRect(def.doorX - 20, -doorH - 4, 40, doorH + 4);
  g.fillStyle(0xffe8b0).fillRect(def.doorX - 15, -doorH, 30, doorH);
  for (let x = 24; x <= w - 24; x += 56) {
    if (Math.abs(x - def.doorX) < 40) continue;
    g.fillStyle(0x6d4c41).fillRect(x - 15, -wall + 16, 30, 30);
    g.fillStyle(0xbfe6f7).fillRect(x - 12, -wall + 19, 24, 24);
  }
  box.add(g);
}

// ---------------------------------------------------------------- The house in the yard and its room

/** Strip under the room (world px): the view is 600 / HOUSE_ZOOM high, the room HOUSE.height. */
const FRONT_EDGE = WORLD_HEIGHT / HOUSE_ZOOM - HOUSE.height;
const FRONT_COLOR = 0x5e4238;
/** What the camera shows inside: exactly one view. */
export const HOUSE_VIEW_BOX = { x: HOUSE.x, y: HOUSE.y, width: HOUSE.width, height: HOUSE.height + FRONT_EDGE };

/** The house as drawn right now (test hook `house()`). */
export interface HouseRenderInfo {
  /** "" = none. */
  kind: string;
  /** Whether the outside is shown, and how see-through it is. */
  visible: boolean;
  alpha: number;
  depth: number;
  /** What the picture covers (world px). */
  box: Rect | null;
  /** House whose floor and walls the room shows. */
  interior: string;
  /** The spot being picked (buy / move / swap), null = none. */
  placing: HousePlacing | null;
}

/**
 * The host's house: its outside in the yard (sorted by depth like the other buildings, see-through while somebody
 * is behind it) and the floor and walls of the room inside. Reads state.house every frame, so a purchase, move,
 * swap or sale by the host shows for everyone at once.
 */
export class HouseView {
  private readonly outside: Phaser.GameObjects.Container;
  private readonly mat: Phaser.GameObjects.Rectangle;
  private readonly hint: Phaser.GameObjects.Text;
  private roomArt: Phaser.GameObjects.GameObject[] = [];
  /** Textures baked for the plain floor and wall, dropped once the room is drawn again (usually with its pictures). */
  private paintKeys: string[] = [];
  private area?: Area;
  private drawn = "";
  private interior = "";
  private box?: Rect;
  private moving = false;
  /** Copies of the names the house would hide, drawn over it (by player container). */
  private readonly names = new Map<Phaser.GameObjects.Container, Phaser.GameObjects.Text>();

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly room: Room<BobaShopState>,
    sized: (px: number, text: Phaser.GameObjects.Text) => void,
  ) {
    this.outside = scene.add.container(0, 0).setVisible(false);
    this.mat = scene.add.rectangle(0, 0, 52, 24, 0xe76f51).setStrokeStyle(2, 0x9a4432).setDepth(MAT_DEPTH).setVisible(false);
    this.hint = scene.add
      .text(0, 0, "Bước lên thảm để vào nhà", {
        fontFamily: "sans-serif",
        fontSize: "12px",
        color: "#3d2c29",
        backgroundColor: "#fdf6ecd9",
        padding: { x: 4, y: 1 },
      })
      .setOrigin(0.5, 0)
      .setAlign("center")
      .setWordWrapWidth(220)
      .setDepth(MAT_DEPTH + 1)
      .setVisible(false);
    sized(12, this.hint);
    window.addEventListener(HOUSE_PLACING, this.onPlacing);
    this.sync();
  }

  private onPlacing = (e: Event) => {
    const placing = (e as CustomEvent<HousePlacing | undefined>).detail;
    this.moving = !!placing && placing.action !== "buy";
  };

  setArea(area: Area) {
    this.area = area;
    this.applyArea();
  }

  private applyArea() {
    const outdoors = !!this.box && (!this.area || this.area === "yard");
    for (const o of [this.outside, this.mat, this.hint]) o.setVisible(outdoors);
    const inside = !this.area || this.area === "house";
    for (const o of this.roomArt) (o as Phaser.GameObjects.Image).setVisible(inside);
  }

  /** `people` = the players' containers. */
  update(dt: number, people: readonly Phaser.GameObjects.Container[]) {
    this.sync();
    this.liftNames(people);
    const box = this.box;
    if (!box || !this.outside.visible) return;
    let target = this.moving ? MOVING_ALPHA : 1;
    // Drawn before the house (feet above its front wall) and under its picture: show them through it.
    for (const p of people) {
      if (p.y < this.outside.depth && p.y > box.top + 6 && p.x > box.left - 8 && p.x < box.right + 8) target = Math.min(target, COVERING_ALPHA);
    }
    const alpha = this.outside.alpha;
    const step = dt * 5;
    this.outside.setAlpha(Math.abs(target - alpha) <= step ? target : alpha + Math.sign(target - alpha) * step);
  }

  /** Names of players behind the house stay readable: a copy with a light outline stands right in front of it. */
  private liftNames(people: readonly Phaser.GameObjects.Container[]) {
    for (const [person, copy] of this.names) {
      if (people.includes(person)) continue;
      copy.destroy();
      this.names.delete(person);
    }
    const box = this.outside.visible ? this.box : undefined;
    for (const person of people) {
      // The name is the first text of a player's container (ShopScene.createPlayerView).
      const name = person.list.find((o): o is Phaser.GameObjects.Text => o instanceof Phaser.GameObjects.Text);
      let copy = this.names.get(person);
      const x = person.x + (name?.x ?? 0);
      const y = person.y + (name?.y ?? 0);
      const hidden =
        !!box &&
        !!name?.visible &&
        person.visible &&
        person.depth < this.outside.depth &&
        x + name.width / 2 > box.left &&
        x - name.width / 2 < box.right &&
        y + name.height / 2 > box.top &&
        y - name.height / 2 < box.bottom;
      if (!hidden) {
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
      copy.setText(name.text).setPosition(x, y).setAlpha(person.alpha).setDepth(this.outside.depth + 0.5).setVisible(true);
    }
  }

  private sync() {
    const house = this.room.state.house;
    const def = houseDefOf(house);
    const key = def ? `${def.id},${house.cx},${house.cy}` : "";
    if (key === this.drawn) return;
    this.drawn = key;
    const rect = houseRect(house);
    const door = houseDoor(house);
    this.box = def && rect ? housePictureBox(def, rect) : undefined;
    if (def && rect && door) {
      this.outside.setPosition(rect.left, rect.bottom).setDepth(rect.bottom);
      if (this.outside.getData("kind") !== def.id) drawHouse(this.scene, this.outside, def);
      const x = (door.enter.left + door.enter.right) / 2;
      this.mat.setPosition(x, (door.enter.top + door.enter.bottom) / 2 + 2);
      this.hint.setPosition(x, door.enter.bottom + 5);
      // Sold: the room keeps its last look for the moment people need to get out.
      if (this.interior !== def.id) this.drawRoom(def);
    }
    this.applyArea();
  }

  /** Floor and back wall inside (the doormat is drawn by ShopScene like the tea shop's). */
  private drawRoom(def: HouseDef) {
    this.interior = def.id;
    for (const o of this.roomArt) o.destroy();
    this.roomArt = [];
    const { scene } = this;
    for (const key of this.paintKeys) if (scene.textures.exists(key)) scene.textures.remove(key);
    this.paintKeys = [];
    const paint = (g: Phaser.GameObjects.Graphics, part: string) => {
      const key = `house-${part}:${def.id}`;
      this.paintKeys.push(key);
      this.roomArt.push(bake(g, key));
    };
    const look = def.interior;
    const { x, y, width, height } = HOUSE;
    const redraw = () => {
      if (this.outside.scene && this.interior === def.id) {
        this.drawRoom(def);
        this.applyArea();
      }
    };
    const picture = (url: string | undefined, top: number, h: number, depth: number) => {
      const key = url && ensureImage(scene, url, redraw);
      if (!key) return false;
      this.roomArt.push(scene.add.image(x, top, key).setOrigin(0).setDisplaySize(width, h).setDepth(depth));
      return true;
    };
    const floorTop = y + HOUSE_WALL_BOTTOM;
    if (!picture(look.floorImage, floorTop, height - HOUSE_WALL_BOTTOM, FLOOR_DEPTH)) {
      const g = scene.add.graphics().setDepth(FLOOR_DEPTH);
      g.fillStyle(look.floor).fillRect(x, floorTop, width, height - HOUSE_WALL_BOTTOM);
      g.fillStyle(look.floorAccent, 0.7);
      for (let py = floorTop, row = 0; py < y + height; py += 30, row++) {
        g.fillRect(x, py, width, 2);
        for (let px = x + 60 + (row % 3) * 70; px < x + width; px += 210) g.fillRect(px, py, 2, Math.min(30, y + height - py));
      }
      paint(g, "floor");
    }
    if (!picture(look.wallImage, y, HOUSE_WALL_BOTTOM, WALL_DEPTH)) {
      const paper = HOUSE_WALL_BOTTOM - WALL_SKIRTING;
      const wall = scene.add.graphics().setDepth(WALL_DEPTH);
      wall.fillStyle(look.wall).fillRect(x, y, width, paper);
      wall.fillStyle(look.wallAccent);
      for (let px = x + 12; px < x + width; px += 34) wall.fillRect(px, y, 8, paper);
      wall.fillStyle(0x9c7457).fillRect(x, y, width, 6).fillRect(x, y + paper, width, WALL_SKIRTING);
      paint(wall, "wall");
    }
    // Gradients can't be baked.
    const shadow = scene.add.graphics().setDepth(WALL_DEPTH + 1);
    shadow.fillGradientStyle(0x3d2c29, 0x3d2c29, 0x3d2c29, 0x3d2c29, 0.28, 0.28, 0, 0).fillRect(x, floorTop, width, 8);
    this.roomArt.push(shadow);
    // The view is a little taller than the room: the front wall's top edge fills the rest.
    const front = scene.add.graphics().setDepth(WALL_DEPTH + 1);
    front.fillStyle(FRONT_COLOR).fillRect(x, y + height, width, FRONT_EDGE).fillStyle(0x3d2c29, 0.45).fillRect(x, y + height, width, 2);
    this.roomArt.push(bake(front, "house-front")); // the same for every house
  }

  info(): Omit<HouseRenderInfo, "placing"> {
    const { visible, alpha, depth } = this.outside;
    return { kind: houseDefOf(this.room.state.house)?.id ?? "", visible, alpha, depth, box: this.box ?? null, interior: this.interior };
  }

  destroy() {
    window.removeEventListener(HOUSE_PLACING, this.onPlacing);
    for (const copy of this.names.values()) copy.destroy();
    this.names.clear();
  }
}

/**
 * Keep a cat that lives at `home` out of the house: on its way from `home` to `p` it stops at the wall it would
 * walk through (10 px early, about half its width).
 */
export function keepOutOfHouse(house: BobaShopState["house"], home: { x: number; y: number }, p: { x: number; y: number }): { x: number; y: number } {
  const r = houseRect(house);
  if (!r) return p;
  const pad = 10;
  const dx = p.x - home.x;
  const dy = p.y - home.y;
  let enter = 0;
  let leave = 1;
  for (const [from, d, lo, hi] of [
    [home.x, dx, r.left - pad, r.right + pad],
    [home.y, dy, r.top - pad, r.bottom + pad],
  ]) {
    if (d === 0) {
      if (from <= lo || from >= hi) return p;
      continue;
    }
    const a = (lo - from) / d;
    const b = (hi - from) / d;
    enter = Math.max(enter, Math.min(a, b));
    leave = Math.min(leave, Math.max(a, b));
  }
  return enter < leave ? { x: home.x + dx * enter, y: home.y + dy * enter } : p;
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
    const { house } = this.room.state;
    const from = houseDefOf(house);
    const def = getHouse(request.kind);
    if (!def || !this.isCurrent(request.action, from?.id ?? "")) return;
    const at =
      request.action === "buy" ? this.freeSpot(def) : request.action === "swap" ? houseSwapSpot(house, def.id) : { cx: house.cx, cy: house.cy };
    this.placing = { action: request.action, from: from?.id ?? "", kind: def.id, cx: at.cx, cy: at.cy };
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

  /** The house we started from is still the one standing there. */
  private isCurrent(action: HousePlacing["action"], from: string) {
    const now = houseDefOf(this.room.state.house)?.id ?? "";
    return action === "buy" ? !now : !!now && now === from;
  }

  private update(_time: number, deltaMs: number) {
    const { placing, drag } = this;
    if (!placing) return;
    const me = this.me();
    if (!me || areaOf(me) !== "yard" || !this.isCurrent(placing.action, placing.from)) return this.cancel();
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

  private site(): HouseSite {
    const { tiles, players, house } = this.room.state;
    const people: { x: number; y: number }[] = [];
    players.forEach((p) => people.push({ x: p.x, y: p.y }));
    return { tiles, people, radius: PLAYER_RADIUS, house };
  }

  /** The free spot nearest to the middle of the screen; when none is found quickly, the nearest one in the yard. */
  private freeSpot(def: HouseDef): PlacedHouse {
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
    const site = this.site();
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
    const { house } = this.room.state;
    const same = placing.action === "move" && placing.cx === house.cx && placing.cy === house.cy;
    placing.reason = same ? "Chạm hoặc kéo nhà tới chỗ mới" : housePlaceError(placing, this.site());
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
