import { IMAGE_RETRY_MS } from "../noelExtras/lazyImages";
import { queuePicture } from "../tet/pictureFile";
import Phaser from "phaser";
import type { Room } from "@colyseus/sdk";
import {
  DECOR_GRID,
  Messages,
  VIEW_ORDER,
  DECOR_ROOMS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  canPlaceDecoration,
  DECORATION_CATALOG,
  footprintOf,
  getBuildTile,
  getDecorationDef,
  normalizeRotation,
  rotationCount,
  snapToGrid,
  type DecorationDef,
  decorLight,
  decorRoomAt,
  petPose,
  petSeedOf,
  areaOf,
  BUILD_TILE,
  houseCellAt,
  houseRoomAt,
  houseRoomBoxes,
  houseWallRects,
  houseWallsOf,
  houseSlotAt,
  housesOf,
  type Area,
  type HouseRoom,
  type PetRect,
} from "@boba/shared";
import type { BobaShopState, Decoration } from "@boba/shared/schema";
import { screenToWorld } from "./HouseView";
import { gfx } from "../graphics";
import type { LightSource } from "./LightView";
import type { PaletteDragStart } from "../ui/DecorPanel";
import { drawPetHome, ensurePetAnim, ensurePetAtlas, isPetHome, makeLifePet, makePetSprite, petRunAnimKey, PetActor, type LifePet, type PetSpot } from "./petArt";
import { layoutRect, toLayout } from "../forceLandscape";

const OK_COLOR = 0x2a9d8f;
const BAD_COLOR = 0xe63946;
const SELECT_COLOR = 0xffd166;
const FLOOR_DEPTH = -500; // rugs: above the floor tiles, below everything else
/** Wall art: above the wall itself (ShopScene WALL_DEPTH), below anything standing on the floor. */
const WALL_DECOR_DEPTH = -800;
const UI_DEPTH = 15000;
/** Decorate-mode overlay: a light veil over the floor and the wall with a cell grid so positions are easy to read. */
const GRID_CELL = DECOR_GRID * 4;
const VEIL_ALPHA = 0.35;
const GRID_LINE_ALPHA = 0.35;
/** If the server rejects a move/turn, the synced state doesn't change: re-sync to it after this long. */
const RESYNC_MS = 600;
/** Pets notice walls built or taken down near them after this long. */
const PET_WALLS_MS = 500;
/** Holding a dragged piece this close to the edge of the screen (view px) scrolls a large room, like HousePlacer in the yard. */
const EDGE = 70;
const EDGE_SPEED = 420;
const EDGE_HOLD_MS = 250;
/** Walking on after that: the view comes back to our player this fast (world px per second). */
const RETURN_SPEED = 1600;

/**
 * Whether the pointer was let go on the game itself, not on something above or beside it such as the catalog panel.
 * A touch always reports the element it started on (`upElement` too), so look up what is under the finger.
 */
export function releasedOnCanvas(scene: Phaser.Scene, pointer: Phaser.Input.Pointer): boolean {
  const { canvas } = scene.game;
  if (!pointer.wasTouch) return pointer.upElement === canvas;
  if (pointer.wasCanceled) return false; // taken over by the phone: not let go at all
  const finger = Array.from((pointer.event as TouchEvent).changedTouches).find((t) => t.identifier === pointer.identifier);
  return !!finger && document.elementFromPoint(finger.clientX, finger.clientY) === canvas;
}

export const decorTextureKey = (kind: string, view?: string) => (view ? `decor-${kind}-${view}` : `decor-${kind}`);

/** (texture key, url) of one catalog item's artwork: the single image first, then the per-facing views. */
function decorArt(def: DecorationDef): { image: [string, string][]; views: [string, string][] } {
  return {
    image: def.image ? [[decorTextureKey(def.kind), def.image]] : [],
    views: Object.entries(def.views ?? {}).map(([view, url]): [string, string] => [decorTextureKey(def.kind, view), url]),
  };
}

/** Pieces every player gets the artwork of; seasonal ones are only loaded when a piece is placed or dragged (ensureDecorTextures). */
const backgroundCatalog = () => DECORATION_CATALOG.filter((def) => !def.event);

/** Every decor texture key the background load brings (single images and per-facing views). */
export function allDecorTextureKeys(): string[] {
  return backgroundCatalog().flatMap((def) => {
    const art = decorArt(def);
    return [...art.image, ...art.views].map(([key]) => key);
  });
}

/** Every `kind` the room already shows: placed decorations plus the decorate-catalog props built in the yard (T146). */
export function usedDecorKinds(state: BobaShopState): Set<string> {
  const kinds = new Set<string>();
  state.decorations?.forEach((d) => kinds.add(d.kind));
  state.tiles?.forEach((tileKind) => {
    const decor = getBuildTile(tileKind)?.decor;
    if (decor) kinds.add(decor);
  });
  return kinds;
}

/** Load the artwork of the given catalog kinds only (call from the scene's preload); the rest comes later, see loadRemainingDecorTextures. */
export function preloadDecorTextures(scene: Phaser.Scene, kinds: Set<string>) {
  for (const def of DECORATION_CATALOG) {
    if (!kinds.has(def.kind)) continue;
    const art = decorArt(def);
    for (const [key, url] of [...art.image, ...art.views]) queuePicture(scene, key, url);
  }
}

/**
 * Queue `files` on the scene loader and call `done` once they are loaded (right away if all exist).
 * Safe while the loader is busy: files added mid-load join it; files that land after it finished start a new run.
 * A file that fails to load does not retry forever: `done` still runs.
 */
function loadDecorFiles(scene: Phaser.Scene, files: [string, string][], done: () => void) {
  const alive = () => scene.sys.settings.status < Phaser.Scenes.SHUTDOWN;
  const run = () => {
    if (!alive()) return;
    const missing = files.filter(([key]) => !scene.textures.exists(key));
    if (!missing.length) return done();
    for (const [key, url] of missing) queuePicture(scene, key, url);
    scene.load.once(Phaser.Loader.Events.COMPLETE, () => {
      if (!alive()) return;
      // Files added while the loader was finishing stay queued: start another run for them.
      if (scene.load.list.size > 0 && scene.load.isReady()) run();
      else done();
    });
    if (scene.load.isReady()) scene.load.start();
  };
  run();
}

/**
 * Background load of every catalog artwork that is not loaded yet, seasonal pieces aside (call after `create()`): single images
 * first, then the per-facing views. `onDone(finished)` runs after each lot so the scene can redraw
 * (`finished` is true after the last lot).
 */
export function loadRemainingDecorTextures(scene: Phaser.Scene, onDone: (finished: boolean) => void) {
  const images: [string, string][] = [];
  const views: [string, string][] = [];
  for (const def of backgroundCatalog()) {
    const art = decorArt(def);
    images.push(...art.image);
    views.push(...art.views);
  }
  loadDecorFiles(scene, images, () => {
    onDone(false);
    loadDecorFiles(scene, views, () => onDone(true));
  });
}

/** Kinds being fetched or given up on (their waiting callers), so that asking again and again costs no request. */
const artRequests = new WeakMap<Phaser.Textures.TextureManager, Map<string, Set<() => void>>>();

/**
 * Load one kind's artwork now (it was not in the first load); `onDone` runs when it is available, and after every
 * failed try. A few tries with growing pauses, then the kind keeps its placeholder for as long as the room is open.
 */
export function ensureDecorTextures(scene: Phaser.Scene, kind: string, onDone: () => void) {
  const def = getDecorationDef(kind);
  if (!def) return;
  const art = decorArt(def);
  const files = [...art.image, ...art.views];
  const { textures } = scene;
  const complete = () => files.every(([key]) => textures.exists(key));
  if (complete()) return onDone();
  let requests = artRequests.get(textures);
  if (!requests) artRequests.set(textures, (requests = new Map()));
  const running = requests.get(kind);
  if (running) {
    running.add(onDone);
    return;
  }
  const waiting = new Set([onDone]);
  requests.set(kind, waiting);
  const fetchFiles = (attempt: number) =>
    loadDecorFiles(scene, files, () => {
      const finished = complete();
      if (finished) requests.delete(kind);
      else if (attempt < IMAGE_RETRY_MS.length) scene.time.delayedCall(IMAGE_RETRY_MS[attempt], () => fetchFiles(attempt + 1));
      for (const done of [...waiting]) done();
    });
  fetchFiles(0);
}

/** Texture key a piece turned to `rotation` is drawn with, or undefined while its artwork is not loaded. */
function decorArtKey(scene: Phaser.Scene, def: DecorationDef, rotation: number): string | undefined {
  const viewKey = def.rotation === "views" ? decorTextureKey(def.kind, VIEW_ORDER[rotation]) : undefined;
  const key = viewKey && scene.textures.exists(viewKey) ? viewKey : decorTextureKey(def.kind);
  return scene.textures.exists(key) ? key : undefined;
}

/**
 * World point of a bed's pillow (where a sleeper's head goes), from DecorationDef.pillow and the drawn artwork
 * (bottom-aligned on the footprint like buildDecorVisual). Beds with per-facing artwork (pillows) read the
 * pillow of the current view instead.
 */
export function bedPillowPoint(scene: Phaser.Scene, bed: { kind: string; x: number; y: number; facing?: number }): { x: number; y: number } {
  const def = getDecorationDef(bed.kind);
  if (!def?.pillow) return { x: bed.x, y: bed.y };
  const rotation = normalizeRotation(def, bed.facing);
  if (def.rotation === "views" && def.pillows) {
    const view = VIEW_ORDER[rotation];
    const pillow = def.pillows[view];
    const key = decorTextureKey(def.kind, view);
    const source = scene.textures.exists(key) ? scene.textures.get(key).getSourceImage() : undefined;
    const scale = viewsScale(scene, def);
    const artWidth = source && scale ? source.width * scale : footprintOf(def, rotation).width;
    const artHeight = source && scale ? source.height * scale : (def.imageHeight ?? def.height);
    return { x: bed.x + (pillow.x - 0.5) * artWidth, y: bed.y + def.height / 2 - artHeight * (1 - pillow.y) };
  }
  const artHeight = def.imageHeight ?? def.height;
  const key = decorTextureKey(def.kind);
  const source = scene.textures.exists(key) ? scene.textures.get(key).getSourceImage() : undefined;
  const artWidth = source ? (source.width * artHeight) / source.height : def.width;
  return { x: bed.x + (def.pillow.x - 0.5) * artWidth, y: bed.y + def.height / 2 - artHeight * (1 - def.pillow.y) };
}

/** Views furniture shares one scale, set by the front artwork's height, so every facing keeps the same pixel/world ratio. */
function viewsScale(scene: Phaser.Scene, def: DecorationDef): number | undefined {
  if (def.rotation !== "views") return undefined;
  const key = decorTextureKey(def.kind);
  if (!scene.textures.exists(key)) return undefined;
  return (def.imageHeight ?? def.height) / scene.textures.get(key).getSourceImage().height;
}

/**
 * The visible part of a piece of furniture turned to `rotation`, centred on its floor footprint.
 * Artwork stands on the footprint (bottom-aligned) and may rise above it; rugs fill the footprint.
 * Returns the objects plus the box they cover (for the drag hit area).
 */
function buildDecorVisual(
  scene: Phaser.Scene,
  def: DecorationDef,
  rotation: number,
  alpha = 1,
): { objects: Phaser.GameObjects.GameObject[]; width: number; halfHeight: number; hasArt: boolean } {
  const size = footprintOf(def, rotation);
  const key = decorArtKey(scene, def, rotation);
  if (key) {
    const img = scene.add.image(0, 0, key).setAlpha(alpha);
    if (def.layer === "floor" || def.layer === "wall") {
      // Flat art filling its box: rugs and wall art never turn.
      img.setDisplaySize(def.width, def.height);
      const effect = def.effect === "breeze" ? buildBreeze(scene, def.width, def.height / 2, alpha) : [];
      return { objects: [img, ...effect], width: size.width, halfHeight: size.height / 2, hasArt: true };
    }
    // Views share the front artwork's scale (not each view's own height) so all facings render at the same ratio.
    img.setOrigin(0.5, 1).setY(def.height / 2).setScale(viewsScale(scene, def) ?? (def.imageHeight ?? def.height) / img.height);
    const top = Math.max(def.height / 2, img.displayHeight - def.height / 2);
    return { objects: [img], width: Math.max(def.width, img.displayWidth), halfHeight: top, hasArt: true };
  }
  const shape =
    def.shape === "circle"
      ? scene.add.circle(0, 0, size.width / 2, def.color, alpha)
      : scene.add.rectangle(0, 0, size.width, size.height, def.color, alpha);
  shape.setStrokeStyle(2, 0x3d2c29, def.layer === "floor" ? 0.35 : 1);
  if (def.layer === "floor") shape.setAlpha(0.75 * alpha);
  return { objects: [shape], width: size.width, halfHeight: size.height / 2, hasArt: false };
}

/** Breeze from an air conditioner: a few soft wavy strokes drifting down from its vent and fading out. */
const BREEZE_STROKES = 3;
const BREEZE_DRIFT = 22; // px travelled downwards per puff
const BREEZE_MS = 1800;

function buildBreeze(scene: Phaser.Scene, width: number, ventY: number, alpha: number): Phaser.GameObjects.GameObject[] {
  const objects: Phaser.GameObjects.GameObject[] = [];
  for (let i = 0; i < BREEZE_STROKES; i++) {
    const x = (i - (BREEZE_STROKES - 1) / 2) * (width / (BREEZE_STROKES + 0.5));
    const g = scene.add.graphics({ x, y: ventY });
    g.lineStyle(2, 0x9fd8f5, 1);
    const path = new Phaser.Curves.Spline([-8, 0, -3, 3, 3, -1, 8, 2]);
    path.draw(g, 16);
    g.setAlpha(0);
    scene.tweens.add({
      targets: g,
      y: ventY + BREEZE_DRIFT,
      alpha: { from: 0.8 * alpha, to: 0 },
      duration: BREEZE_MS,
      delay: (i * BREEZE_MS) / BREEZE_STROKES,
      repeat: -1,
      onUpdate: () => g.setVisible(gfx().breeze),
    });
    g.once(Phaser.GameObjects.Events.DESTROY, () => scene.tweens.killTweensOf(g));
    objects.push(g);
  }
  return objects;
}

interface DecorView {
  state: Decoration;
  def: DecorationDef;
  container: Phaser.GameObjects.Container;
  outline: Phaser.GameObjects.Rectangle;
  /** Current artwork objects (rebuilt when the piece turns). */
  visual: Phaser.GameObjects.GameObject[];
  /** Rotation currently drawn (may differ from state.rotation while dragging / waiting for the server). */
  rotation: number;
  /** Texture key of the artwork drawn now (undefined = placeholder shape until the artwork has loaded, T146). */
  artKey: string | undefined;
  /** Name under a placeholder shape (removed once the artwork shows). */
  label?: Phaser.GameObjects.Text;
  /** Pets: the roaming run sprite (also listed in `visual`); the main image only shows while decorating. */
  pet?: Phaser.GameObjects.Sprite;
  /** Pets: last pose drawn, for the test hook. */
  petInfo?: { x: number; y: number; t: number; moving: boolean; facing: "left" | "right"; mode: string; frame?: number };
  /** Pet houses: the cat's state machine and drawing (created on the first update, after the sprite is in the container). */
  actor?: PetActor;
  /** Atlas pets: their own sprite in the world, outside the container (it sorts by its own feet). */
  life?: LifePet;
  /** Pets: the partition walls near (x, y), as looked up at `at` (see DecorController.petWalls). */
  petWalls?: { x: number; y: number; at: number; rects?: PetRect[] };
}

/** One piece of furniture as drawn right now (test hook `furniture()`). */
export interface DrawnPiece {
  kind: string;
  x: number;
  y: number;
  /** undefined = a placeholder: its artwork is not there. */
  textureKey?: string;
  visible: boolean;
}

/** One pet as drawn right now (test hook `pets()`). */
export interface PetRenderInfo {
  id: string;
  kind: string;
  homeX: number;
  homeY: number;
  x: number;
  y: number;
  t: number;
  moving: boolean;
  facing: "left" | "right";
  /** roam | go_sleep | sleep | wake for a pet_house; "roam" for the old free-roaming pets; walk | stand | sit | sleep for atlas pets. */
  mode: string;
  /** Where the pet is drawn from: a decoration (Decorate mode) or a yard tile (Build mode). */
  source: "tile" | "decor";
  /** Atlas pets: frame number in the atlas. */
  frame?: number;
  /** Drawn by its moving sprite now (atlas pets). */
  drawn?: boolean;
  /** Its empty home stands on the spot now (atlas pets). */
  home?: boolean;
}

/** Add the roaming sprite of a pet piece to `visual` (no-op for other pieces or while its strip is loading). */
function withPet(scene: Phaser.Scene, def: DecorationDef, visual: Phaser.GameObjects.GameObject[]): Phaser.GameObjects.Sprite | undefined {
  const pet = makePetSprite(scene, def);
  if (pet) visual.push(pet);
  return pet;
}

interface Ghost {
  def: DecorationDef;
  view: Phaser.GameObjects.Container;
  outline: Phaser.GameObjects.Rectangle;
  visual: Phaser.GameObjects.GameObject[];
  rotation: number;
  lastClient: { x: number; y: number };
  /** The finger / mouse that started the drag: the only one that moves or drops the ghost. */
  pointerId: number;
  /** Stop following that pointer. */
  cleanup: () => void;
}

/**
 * Furniture in the shop: renders synced decorations and, in "decorate mode", lets the player
 * - drag catalog items from the DOM panel into the shop (buy + place),
 * - drag placed furniture to move it, or onto the 🗑 zone to sell it,
 * - turn pieces with R / the ⟳ button (the piece being dragged, or the last one touched),
 * - sell the selected piece with Delete, cancel a drag / deselect with Esc (same keys as BuildController).
 * Placement is previewed with shared rules (canPlaceDecoration); the server re-validates.
 * Everyone in the room may add new pieces (paid from their own wallet) and move / turn / sell placed ones
 * (sell refunds go to the host's wallet).
 */
export class DecorController {
  private views = new Map<string, DecorView>();
  private enabled = false;
  /** Where the local player is: only the furniture there is shown (undefined = not known yet, show everything). */
  private area?: Area;
  /** The house they are in. */
  private slot?: number;
  /** Where the camera looks, relative to our player (moved by dragging to the edge of the screen). */
  private look = { x: 0, y: 0 };
  /** Since when the pointer is held at the edge (0 = it isn't). */
  private edgeSince = 0;
  /** The piece was away from the edges since the drag started: coming in from the panel must not scroll. */
  private edgeArmed = false;
  private lastSpot = { x: 0, y: 0 };
  /** The view is on its way back to our player. */
  private returning = false;
  private draggingId: string | null = null;
  private dragPointerId = -1;
  private dragStart = { x: 0, y: 0, rotation: 0 };
  private lastDragPointer = { x: 0, y: 0 };
  /** From the point where the drag started to the piece's centre (world px). */
  private dragOffset = { x: 0, y: 0 };
  /** Last placed piece the player touched: R / ⟳ turns it. */
  private selectedId: string | null = null;
  private readonly grid: Phaser.GameObjects.Graphics;
  /** Floor area the dragged piece would cover (green = OK, red = blocked). */
  private readonly footprint: Phaser.GameObjects.Rectangle;
  private readonly sellZone: Phaser.GameObjects.Container;
  private readonly sellZoneBg: Phaser.GameObjects.Rectangle;
  private ghost?: Ghost;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly room: Room<BobaShopState>,
    private readonly fontSize: (px: number) => string,
  ) {
    // Above the floor, wall art and rugs, below stations, furniture and players.
    this.grid = scene.add.graphics().setDepth(FLOOR_DEPTH + 1).setVisible(false);
    this.footprint = scene.add.rectangle(0, 0, 1, 1, OK_COLOR, 0.3).setDepth(FLOOR_DEPTH + 2).setVisible(false);

    this.sellZoneBg = scene.add.rectangle(0, 0, 260, 56, 0xe63946, 0.18).setStrokeStyle(3, BAD_COLOR, 0.7);
    const sellText = scene.add
      .text(0, 0, "🗑 Thả vào đây để bán", { fontFamily: "sans-serif", fontSize: fontSize(15), fontStyle: "bold", color: "#b3261e" })
      .setOrigin(0.5);
    // Fixed on screen (the restaurant's camera scrolls): hit-tested with screen coordinates.
    this.sellZone = scene.add
      .container(WORLD_WIDTH / 2, WORLD_HEIGHT - 40, [this.sellZoneBg, sellText])
      .setDepth(UI_DEPTH)
      .setScrollFactor(0, 0, true)
      .setVisible(false);

    scene.input.on(Phaser.Input.Events.DRAG_START, this.onDragStart, this);
    scene.input.on(Phaser.Input.Events.DRAG, this.onDrag, this);
    scene.input.on(Phaser.Input.Events.DRAG_END, this.onDragEnd, this);
    scene.input.on(Phaser.Input.Events.POINTER_DOWN, this.onPointerDown, this);
    window.addEventListener("keydown", this.onKeyDown);
    scene.events.on(Phaser.Scenes.Events.UPDATE, this.moveView, this);
  }

  get isEnabled() {
    return this.enabled;
  }

  /** Lamp pieces currently placed, with the world position of the lamp head (for LightView, T2). */
  lightSources(): LightSource[] {
    const out: LightSource[] = [];
    for (const [id, view] of this.views) {
      const light = decorLight(view.def.kind);
      if (!light) continue;
      const { def } = view;
      const c = view.container;
      const imageHeight = def.imageHeight ?? def.height;
      // Floor/wall art is centred in its box; objects stand with their feet at the box bottom.
      const y =
        def.layer === "object" ? c.y + def.height / 2 - imageHeight * light.headY : c.y + (0.5 - light.headY) * def.height;
      out.push({ id, kind: def.kind, x: c.x, y, light });
    }
    return out;
  }

  /** Move every pet along its walk (called each frame with the wall clock, T3). */
  update(nowMs: number, players: readonly { x: number; y: number }[] = []) {
    for (const view of this.views.values()) {
      if (view.life) this.updateLifePet(view, view.life, nowMs, players);
      else if (view.pet) this.updatePet(view, nowMs, players);
    }
  }

  /** Pets on screen that can be patted (none while decorating: a press selects the piece then). */
  petSpots(): PetSpot[] {
    const out: PetSpot[] = [];
    if (this.enabled) return out;
    for (const [id, view] of this.views) {
      const info = view.petInfo;
      if (!info || !view.container.visible) continue;
      if (view.life) out.push({ id, x: info.x, y: info.y, height: view.life.height });
      // The old free cat reports its container spot, the house cat its feet.
      else if (view.pet) out.push({ id, x: info.x, y: info.y + (view.actor ? 0 : view.def.height / 2), height: view.pet.displayHeight });
    }
    return out;
  }

  private updateLifePet(view: DecorView, life: LifePet, nowMs: number, players: readonly { x: number; y: number }[] = []) {
    const c = view.container;
    const home = { x: c.x, y: c.y + view.def.height / 2 };
    const floor = this.roomAt(c)?.floor ?? { minX: home.x, maxX: home.x, minY: home.y, maxY: home.y };
    const bounds = { minX: floor.minX - home.x, maxX: floor.maxX - home.x, minY: floor.minY - home.y, maxY: floor.maxY - home.y };
    view.petInfo = life.update({ nowMs, home, players, bounds: { ...bounds, walls: this.petWalls(view, home, nowMs) }, shown: !this.enabled && c.visible });
    // Decorating (what the player selects and drags), or while the atlas loads: the still picture of the pet at its home.
    const still = this.enabled || !ensurePetAtlas(this.scene);
    if (view.artKey) drawPetHome(view.visual[0] as Phaser.GameObjects.Image, view.def.pet!.life!.row, view.artKey, still);
  }

  /** Pets as drawn right now. */
  petInfos(): PetRenderInfo[] {
    const out: PetRenderInfo[] = [];
    for (const [id, view] of this.views) {
      if (!view.def.pet) continue;
      const info = view.petInfo ?? { x: view.container.x, y: view.container.y, t: 0, moving: false, facing: "right" as const, mode: "roam" };
      out.push({ id, kind: view.def.kind, homeX: view.state.x, homeY: view.state.y, ...info, source: "decor", drawn: view.life?.visible, home: !!view.life && view.container.visible && isPetHome(view.visual[0] as Phaser.GameObjects.Image) });
    }
    return out;
  }

  private updatePet(view: DecorView, nowMs: number, players: readonly { x: number; y: number }[] = []) {
    const sprite = view.pet;
    const pet = view.def.pet;
    if (!sprite || !pet) return;
    if (pet.house) {
      this.updateHousePet(view, sprite, pet as typeof pet & { house: NonNullable<typeof pet.house> }, nowMs, players);
      return;
    }
    const main = view.visual[0] as Phaser.GameObjects.Image | undefined;
    // Decorating: the still picture on the spot (what the player selects and drags); otherwise the roaming sprite only.
    const roaming = !this.enabled;
    sprite.setVisible(roaming);
    main?.setVisible(!roaming);
    const c = view.container;
    const pose = roaming ? petPose(petSeedOf(view.state.id), nowMs, pet) : { dx: 0, dy: 0, moving: false, facing: "right" as const };
    let dx = pose.dx;
    let dy = pose.dy;
    const room = this.roomAt(c);
    if (room) {
      // Keep the feet on the room floor.
      const feetY = c.y + view.def.height / 2;
      dx = Phaser.Math.Clamp(c.x + dx, room.floor.minX, room.floor.maxX) - c.x;
      dy = Phaser.Math.Clamp(feetY + dy, room.floor.minY, room.floor.maxY) - feetY;
    }
    sprite.setPosition(dx, view.def.height / 2 + dy).setFlipX(pose.facing === "left");
    if (pose.moving) {
      ensurePetAnim(this.scene, view.def.kind, pet);
      sprite.play(petRunAnimKey(view.def.kind), true);
    } else {
      sprite.stop();
      sprite.setFrame(pet.idleFrame);
    }
    view.petInfo = { x: c.x + dx, y: c.y + dy, t: nowMs, moving: pose.moving, facing: pose.facing, mode: "roam" };
  }

  /** pet_house: the cat is a PetActor (spot = centre of the cage footprint, so the sprite sits at the container origin). */
  private updateHousePet(
    view: DecorView,
    sprite: Phaser.GameObjects.Sprite,
    pet: NonNullable<DecorationDef["pet"]> & { house: NonNullable<NonNullable<DecorationDef["pet"]>["house"]> },
    nowMs: number,
    players: readonly { x: number; y: number }[],
  ) {
    if (!view.actor) {
      sprite.setPosition(0, 0);
      view.actor = new PetActor(this.scene, view.def.kind, pet, petSeedOf(view.state.id), sprite);
    }
    // The cage picture always shows (it is the piece); only the cat hides while decorating (it stays still in the cage).
    const roaming = !this.enabled;
    const c = view.container;
    const room = this.roomAt(c);
    const pose = view.actor.update({
      nowMs,
      home: { x: c.x, y: c.y },
      origin: { x: 0, y: 0 },
      players,
      active: roaming,
      walls: this.petWalls(view, c, nowMs),
      clamp: room
        ? (x, y) => ({ x: Phaser.Math.Clamp(x, room.floor.minX, room.floor.maxX), y: Phaser.Math.Clamp(y, room.floor.minY, room.floor.maxY) })
        : undefined,
    });
    view.petInfo = { x: pose.x, y: pose.y, t: nowMs, moving: pose.moving, facing: pose.facing, mode: pose.mode };
  }

  /** Partition walls of the house near `home`, which the pet walks around (px from there); doors are open to pets. */
  private petWalls(view: DecorView, home: { x: number; y: number }, nowMs: number): PetRect[] | undefined {
    const known = view.petWalls;
    if (known && known.x === home.x && known.y === home.y && Math.abs(nowMs - known.at) < PET_WALLS_MS) return known.rects;
    const houses = housesOf(this.room.state);
    const walls = houseWallsOf(houses);
    const room = walls && houseRoomAt(home, houses);
    let rects: PetRect[] | undefined;
    if (room) {
      const reach = (view.def.pet?.roamRadius ?? 0) + 2 * BUILD_TILE;
      const [from, to] = [houseCellAt(room, home.x - reach, home.y - reach), houseCellAt(room, home.x + reach, home.y + reach)];
      const near: PetRect[] = [];
      for (let cy = from.cy; cy <= to.cy; cy++)
        for (let cx = from.cx; cx <= to.cx; cx++)
          for (const r of houseWallRects(walls, room, cx, cy)) near.push({ x: r.left - home.x, y: r.top - home.y, w: r.right - r.left, h: r.bottom - r.top });
      if (near.length) rects = near;
    }
    view.petWalls = { x: home.x, y: home.y, at: nowMs, rects };
    return rects;
  }

  /** Called when a decoration is added to the synced state. */
  add(state: Decoration) {
    const def = getDecorationDef(state.kind);
    if (!def) return;
    const rotation = normalizeRotation(def, state.rotation);
    const visual = buildDecorVisual(this.scene, def, rotation);
    const pet = withPet(this.scene, def, visual.objects);
    const size = footprintOf(def, rotation);

    const outline = this.scene.add
      .rectangle(0, 0, size.width + 6, size.height + 6)
      .setStrokeStyle(3, OK_COLOR)
      .setVisible(false);
    const children: Phaser.GameObjects.GameObject[] = [...visual.objects, outline];
    // Plain shapes need a name; artwork speaks for itself.
    let label: Phaser.GameObjects.Text | undefined;
    if (def.layer === "object" && !visual.hasArt) {
      label = this.scene.add
        .text(0, def.height / 2 + 8, def.label, { fontFamily: "sans-serif", fontSize: this.fontSize(10), color: "#3d2c29" })
        .setOrigin(0.5);
      children.push(label);
    }

    // Hit area: a centred box tall enough to cover artwork that rises above the footprint.
    const container = this.scene.add.container(state.x, state.y, children).setSize(visual.width, visual.halfHeight * 2);
    const view: DecorView = { state, def, container, outline, visual: visual.objects, rotation, artKey: decorArtKey(this.scene, def, rotation), label, pet };
    this.views.set(state.id, view);
    this.applyDepth(view);
    this.applyArea(view);
    this.setDraggable(view, this.enabled);
    view.life = makeLifePet(this.scene, def, petSeedOf(state.id));
    if (def.pet) ensurePetAtlas(this.scene); // the hearts are in it, for the old cats too
    if (view.life) this.updateLifePet(view, view.life, Date.now());
    else this.updatePet(view, Date.now());
    // A kind that was not in the first load (placed by the other player, or bought just now): fetch it, then redraw.
    if (!view.artKey) ensureDecorTextures(this.scene, def.kind, () => this.refreshArt());
  }

  /**
   * Redraw every piece (and the ghost being dragged in) whose artwork changed since it was drawn:
   * called after textures finished loading in the background (T146).
   */
  refreshArt() {
    for (const view of this.views.values()) {
      if (decorArtKey(this.scene, view.def, view.rotation) === view.artKey) continue;
      this.redrawVisual(view, view.rotation);
    }
    const g = this.ghost;
    if (g) {
      this.setGhostRotation(g.rotation, true);
      this.updateGhost(g.lastClient.x, g.lastClient.y);
    }
  }

  /** The local player walked into `area` (`room` = the house's): hide the furniture of the other places (nothing to draw off screen). */
  setArea(area: Area, room?: HouseRoom) {
    this.area = area;
    this.slot = room?.slot;
    this.cancelDrag();
    this.look = { x: 0, y: 0 };
    this.scene.cameras.main.setFollowOffset(0, 0);
    // The floor of the room, and the strip of wall where art can hang.
    this.grid.clear();
    const place = room ? houseRoomBoxes(room) : DECOR_ROOMS.find((r) => r.area === area);
    if (place) {
      const { floor, wall } = place;
      this.drawGrid(floor.minX, floor.maxX, floor.minY, floor.maxY);
      this.drawGrid(wall.minX, wall.maxX, wall.minY - (wall.minY % DECOR_GRID), Math.min(wall.maxY, floor.minY));
    }
    for (const view of this.views.values()) this.applyArea(view);
  }

  private applyArea(view: DecorView) {
    view.container.setVisible(!this.area || (areaOf(view.state) === this.area && houseSlotAt(view.state) === this.slot));
  }

  /** Every placed piece as drawn: the texture of its artwork, undefined while it is a placeholder (test hook). */
  drawnPieces(): DrawnPiece[] {
    return [...this.views.values()].map(({ def, container, artKey }) => ({ kind: def.kind, x: container.x, y: container.y, textureKey: artKey, visible: container.visible }));
  }

  /** How many placed pieces are shown right now (test hook). */
  shownCount(): number {
    let shown = 0;
    for (const view of this.views.values()) if (view.container.visible) shown++;
    return shown;
  }

  /** Synced position changed (moved by us or the other player). */
  syncPosition(id: string) {
    const view = this.views.get(id);
    if (!view || this.draggingId === id) return;
    view.container.setPosition(view.state.x, view.state.y);
    this.applyDepth(view);
    this.applyArea(view);
  }

  /** Synced rotation changed (or a local turn needs to snap back to the server's value). */
  syncRotation(id: string) {
    const view = this.views.get(id);
    if (!view || this.draggingId === id) return;
    this.renderRotation(view, normalizeRotation(view.def, view.state.rotation));
  }

  remove(id: string) {
    if (this.draggingId === id) this.cancelDrag(); // sold by the other player while we hold it
    this.views.get(id)?.life?.destroy();
    this.views.get(id)?.container.destroy();
    this.views.delete(id);
    if (this.selectedId === id) this.selectedId = null;
  }

  /**
   * Turn decorate mode on/off: grid, draggable furniture. `on` alone = on, but presses do something else now (walking on
   * phones, drawing walls); drawing walls has its own grid.
   */
  setEnabled(enabled: boolean, on = enabled, showGrid = on) {
    this.grid.setVisible(showGrid);
    if (!on) this.lookAtUs();
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    this.cancelDrag();
    for (const view of this.views.values()) this.setDraggable(view, enabled);
    if (!enabled) {
      this.cancelGhost();
      this.select(null);
      this.footprint.setVisible(false);
      this.sellZone.setVisible(false);
    }
  }

  /**
   * Turn the piece being placed: the catalog item being dragged in, the placed piece being dragged,
   * or else the last placed piece the player touched (saved right away if it still fits).
   */
  rotate() {
    if (!this.enabled) return;
    if (this.ghost) {
      const g = this.ghost;
      this.setGhostRotation((g.rotation + 1) % rotationCount(g.def));
      this.updateGhost(g.lastClient.x, g.lastClient.y);
      return;
    }
    const dragged = this.draggingId ? this.views.get(this.draggingId) : undefined;
    if (dragged) {
      this.renderRotation(dragged, (dragged.rotation + 1) % rotationCount(dragged.def));
      this.previewDrag(dragged, this.lastDragPointer.x, this.lastDragPointer.y);
      return;
    }
    const id = this.selectedId;
    const view = id ? this.views.get(id) : undefined;
    if (!id || !view || rotationCount(view.def) === 1) return;
    const next = (view.rotation + 1) % rotationCount(view.def);
    const { x, y } = view.state;
    if (!this.fits(view.def.kind, x, y, id, next)) {
      // Doesn't fit turned this way (e.g. a rug would hit a counter): flash red, keep it as is.
      view.outline.setStrokeStyle(3, BAD_COLOR);
      this.scene.time.delayedCall(400, () => this.selectedId === id && view.outline.setStrokeStyle(3, SELECT_COLOR));
      return;
    }
    this.renderRotation(view, next);
    this.room.send(Messages.MoveDecoration, { id, x, y, rotation: next });
    this.scene.time.delayedCall(RESYNC_MS, () => this.syncRotation(id));
  }

  destroy() {
    this.scene.events.off(Phaser.Scenes.Events.UPDATE, this.moveView, this);
    this.scene.input.off(Phaser.Input.Events.DRAG_START, this.onDragStart, this);
    this.scene.input.off(Phaser.Input.Events.DRAG, this.onDrag, this);
    this.scene.input.off(Phaser.Input.Events.DRAG_END, this.onDragEnd, this);
    this.scene.input.off(Phaser.Input.Events.POINTER_DOWN, this.onPointerDown, this);
    window.removeEventListener("keydown", this.onKeyDown);
    for (const view of this.views.values()) view.life?.destroy();
    this.cancelGhost();
  }

  // ---------------------------------------------------------------- Selection + keyboard

  /**
   * R turns, Delete sells, Esc cancels a drag and deselects (same as BuildController).
   * Physical key codes, so Vietnamese IMEs (Telex uses "r") don't swallow them.
   */
  private onKeyDown = (e: KeyboardEvent) => {
    if (!this.enabled) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("input, textarea, [contenteditable]")) return;
    if (e.code === "KeyR" && !e.repeat) {
      e.preventDefault();
      this.rotate();
      return;
    }
    if (e.code === "Escape" && this.ghost) {
      e.preventDefault();
      this.cancelGhost();
      return;
    }
    if (e.code === "Escape" && this.selectedId) {
      e.preventDefault();
      this.cancelDrag();
      this.select(null);
      return;
    }
    if (e.code === "Delete" && !e.repeat && this.selectedId && !this.ghost) {
      e.preventDefault();
      const id = this.selectedId;
      this.cancelDrag();
      this.select(null);
      this.room.send(Messages.SellDecoration, { id });
    }
  };

  /** Clicking empty floor clears the selection. */
  private onPointerDown(_pointer: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]) {
    if (this.enabled && !this.draggingId && !this.ghost && !over.some((o) => this.viewOf(o))) this.select(null);
  }

  private select(id: string | null) {
    const prev = this.selectedId ? this.views.get(this.selectedId) : undefined;
    prev?.outline.setVisible(false);
    this.selectedId = id;
    const view = id ? this.views.get(id) : undefined;
    view?.outline.setVisible(true).setStrokeStyle(3, SELECT_COLOR);
  }

  // ---------------------------------------------------------------- Dragging placed furniture (Phaser input)

  private setDraggable(view: DecorView, draggable: boolean) {
    if (draggable) {
      view.container.setInteractive({ draggable: true, useHandCursor: true });
    } else {
      view.container.disableInteractive();
      view.outline.setVisible(false);
    }
  }

  private viewOf(obj: Phaser.GameObjects.GameObject) {
    for (const [id, view] of this.views) if (view.container === obj) return { id, view };
    return undefined;
  }

  private onDragStart(pointer: Phaser.Input.Pointer, obj: Phaser.GameObjects.GameObject) {
    const hit = this.viewOf(obj);
    // One drag at a time: a second finger is ignored until the first one lets go.
    if (!hit || !this.enabled || this.ghost || (this.draggingId && pointer.id !== this.dragPointerId)) return;
    this.cancelDrag();
    this.select(hit.id);
    this.draggingId = hit.id;
    this.dragPointerId = pointer.id;
    this.dragStart = { x: hit.view.container.x, y: hit.view.container.y, rotation: hit.view.rotation };
    this.lastDragPointer = { x: pointer.x, y: pointer.y };
    const down = screenToWorld(this.scene.cameras.main, pointer.downX, pointer.downY);
    this.dragOffset = { x: hit.view.container.x - down.x, y: hit.view.container.y - down.y };
    hit.view.container.setDepth(UI_DEPTH - 1);
    this.sellZone.setVisible(true);
  }

  /** Follows the pointer through the main camera: Phaser's own dragX / dragY may come from the camera of the screen texts (see ZoomedView). */
  private onDrag(pointer: Phaser.Input.Pointer, obj: Phaser.GameObjects.GameObject) {
    const hit = this.viewOf(obj);
    if (!hit || this.draggingId !== hit.id || pointer.id !== this.dragPointerId) return;
    this.dragTo(hit.view, pointer.x, pointer.y);
  }

  /** Bring the dragged piece under the pointer (view position). */
  private dragTo(view: DecorView, x: number, y: number) {
    const at = screenToWorld(this.scene.cameras.main, x, y);
    view.container.setPosition(snapToGrid(at.x + this.dragOffset.x), snapToGrid(at.y + this.dragOffset.y));
    this.lastDragPointer = { x, y };
    this.previewDrag(view, x, y);
  }

  // ---------------------------------------------------------------- Looking around a large room

  /** Every frame: a piece held at the edge of the screen scrolls the room; walking brings the view back to our player. */
  private moveView(_time: number, deltaMs: number) {
    const me = this.room.state.players?.get(this.room.sessionId);
    if (!me || this.area !== "house") return;
    const dt = Math.min(deltaMs, 50) / 1000;
    const walked = me.x !== this.lastSpot.x || me.y !== this.lastSpot.y;
    this.lastSpot = { x: me.x, y: me.y };
    const dragged = this.draggingId ? this.views.get(this.draggingId) : undefined;
    const at = dragged ? this.lastDragPointer : this.ghost ? this.viewPoint(this.ghost.lastClient.x, this.ghost.lastClient.y) : undefined;
    if (!at) {
      this.edgeSince = 0;
      if (!this.ghost) this.edgeArmed = false;
      const { x, y } = this.look;
      const far = Math.hypot(x, y);
      this.returning = far > 0 && (this.returning || walked);
      if (!this.returning) return;
      const left = Math.max(0, far - RETURN_SPEED * dt) / far;
      return this.lookFrom(me, me.x + x * left, me.y + y * left);
    }
    const push = (p: number, size: number) => (p < EDGE ? -1 : p > size - EDGE ? 1 : 0);
    const [px, py] = [push(at.x, WORLD_WIDTH), push(at.y, WORLD_HEIGHT)];
    if (!px && !py) this.edgeArmed = true;
    if (!this.edgeArmed || (!px && !py) || (dragged && this.isOverSellZone(at.x, at.y))) {
      this.edgeSince = 0;
      return;
    }
    const now = performance.now();
    this.edgeSince ||= now;
    if (now - this.edgeSince < EDGE_HOLD_MS) return;
    this.returning = false;
    const cam = this.scene.cameras.main;
    const [x, y] = [cam.midPoint.x + px * EDGE_SPEED * dt, cam.midPoint.y + py * EDGE_SPEED * dt];
    this.lookFrom(me, x, y);
    if (dragged) this.dragTo(dragged, at.x, at.y);
    else if (this.ghost) this.updateGhost(this.ghost.lastClient.x, this.ghost.lastClient.y);
  }

  /** Centre the camera on (x, y), as far as the walls allow, and keep it there relative to our player. */
  private lookFrom(me: { x: number; y: number }, x: number, y: number) {
    const cam = this.scene.cameras.main;
    const { left, right, top, bottom } = cam.getBounds();
    const [w, h] = [cam.displayWidth / 2, cam.displayHeight / 2];
    this.look = { x: Phaser.Math.Clamp(x, left + w, Math.max(left + w, right - w)) - me.x, y: Phaser.Math.Clamp(y, top + h, Math.max(top + h, bottom - h)) - me.y };
    if (Math.hypot(this.look.x, this.look.y) < 1) this.look = { x: 0, y: 0 };
    cam.setFollowOffset(-this.look.x, -this.look.y);
  }

  private lookAtUs() {
    if (!this.look.x && !this.look.y) return;
    this.look = { x: 0, y: 0 };
    this.scene.cameras.main.setFollowOffset(0, 0);
  }

  /** Outline + floor shading for the piece being dragged. `pointerX/Y` = screen position (for the sell zone). */
  private previewDrag(view: DecorView, pointerX: number, pointerY: number) {
    const overSell = this.isOverSellZone(pointerX, pointerY);
    const ok = overSell || this.fits(view.def.kind, view.container.x, view.container.y, view.state.id, view.rotation);
    view.outline.setVisible(true).setStrokeStyle(3, ok ? OK_COLOR : BAD_COLOR);
    this.showFootprint(view.def, view.rotation, view.container.x, view.container.y, ok, !overSell);
    this.sellZoneBg.setFillStyle(BAD_COLOR, overSell ? 0.4 : 0.18);
  }

  private onDragEnd(pointer: Phaser.Input.Pointer, obj: Phaser.GameObjects.GameObject) {
    const hit = this.viewOf(obj);
    if (!hit || this.draggingId !== hit.id || pointer.id !== this.dragPointerId) return;
    // Let go off the canvas (e.g. over the panel): nothing changes, same as BuildController.onUpOutside.
    if (!releasedOnCanvas(this.scene, pointer)) return this.cancelDrag();
    const { id, view } = hit;
    this.draggingId = null;
    this.sellZone.setVisible(false);
    view.outline.setStrokeStyle(3, SELECT_COLOR); // stays selected for R / ⟳
    this.footprint.setVisible(false);

    if (this.isOverSellZone(pointer.x, pointer.y)) {
      this.room.send(Messages.SellDecoration, { id });
      this.scene.time.delayedCall(RESYNC_MS, () => this.syncPosition(id)); // refused: back to its place
      return;
    }

    const at = { x: view.container.x, y: view.container.y };
    const { rotation } = view;
    const changed = at.x !== this.dragStart.x || at.y !== this.dragStart.y || rotation !== this.dragStart.rotation;
    // Sent even when it doesn't fit: nothing moves then, and the server's answer tells the player why.
    if (changed) this.room.send(Messages.MoveDecoration, { id, x: at.x, y: at.y, rotation });
    if (changed && this.fits(view.def.kind, at.x, at.y, id, rotation)) {
      this.scene.time.delayedCall(RESYNC_MS, () => {
        this.syncPosition(id);
        this.syncRotation(id);
      });
      // Keep the predicted position until the server confirms; take the depth of where it was dropped.
      this.applyDepth(view);
      return;
    }
    // Back to the server's position (the other player may have moved it during the drag).
    this.syncPosition(id);
    this.syncRotation(id);
  }

  /** Stop dragging a placed piece without saving: it goes back to where the server has it, still selected. */
  private cancelDrag() {
    const id = this.draggingId;
    if (!id) return;
    this.draggingId = null;
    this.sellZone.setVisible(false);
    this.footprint.setVisible(false);
    this.views.get(id)?.outline.setStrokeStyle(3, SELECT_COLOR);
    this.syncPosition(id);
    this.syncRotation(id);
  }

  /** (x, y) = screen position (the zone doesn't scroll with the camera). */
  private isOverSellZone(x: number, y: number) {
    const z = this.sellZone;
    return Math.abs(x - z.x) <= this.sellZoneBg.width / 2 && Math.abs(y - z.y) <= this.sellZoneBg.height / 2;
  }

  /** Redraw a placed piece turned to `rotation` (artwork, outline, hit area). */
  private renderRotation(view: DecorView, rotation: number) {
    if (view.rotation === rotation) return;
    this.redrawVisual(view, rotation);
  }

  private redrawVisual(view: DecorView, rotation: number) {
    view.rotation = rotation;
    for (const o of view.visual) o.destroy();
    view.actor?.destroy();
    view.actor = undefined;
    const visual = buildDecorVisual(this.scene, view.def, rotation);
    view.pet = withPet(this.scene, view.def, visual.objects);
    view.visual = visual.objects;
    view.artKey = decorArtKey(this.scene, view.def, rotation);
    if (visual.hasArt && view.label) {
      view.label.destroy();
      view.label = undefined;
    }
    view.container.addAt(visual.objects, 0);
    const size = footprintOf(view.def, rotation);
    view.outline.setSize(size.width + 6, size.height + 6).setOrigin(0.5);
    view.container.setSize(visual.width, visual.halfHeight * 2);
    const hitArea = view.container.input?.hitArea as Phaser.Geom.Rectangle | undefined;
    hitArea?.setSize(visual.width, visual.halfHeight * 2);
  }

  // ---------------------------------------------------------------- Dragging a new item in from the DOM panel

  /**
   * The press started on a DOM element outside the canvas, so Phaser doesn't track it:
   * follow the pointer with window events and convert client coords to world coords ourselves.
   */
  startPaletteDrag(event: PaletteDragStart) {
    const def = getDecorationDef(event.kind);
    if (!def || !this.enabled) return;
    // One drag at a time: a second finger on the panel is ignored until the first one lets go.
    if (this.ghost ? this.ghost.pointerId !== event.pointerId : this.draggingId) return;
    this.cancelGhost();
    this.select(null);
    // Artwork of a kind that is still loading in the background: fetch it now, the ghost redraws when it lands.
    if (!decorArtKey(this.scene, def, 0)) ensureDecorTextures(this.scene, def.kind, () => this.refreshArt());

    const size = footprintOf(def, 0);
    const outline = this.scene.add.rectangle(0, 0, size.width + 6, size.height + 6).setStrokeStyle(3, BAD_COLOR);
    const view = this.scene.add.container(-1000, -1000, [outline]).setDepth(UI_DEPTH).setVisible(false);
    const move = (e: PointerEvent) => {
      if (e.pointerId !== event.pointerId) return;
      this.updateGhost(e.clientX, e.clientY);
    };
    const end = (e: PointerEvent) => {
      if (e.pointerId !== event.pointerId) return;
      const target = e.type === "pointerup" ? this.ghostTarget(e.clientX, e.clientY) : undefined;
      // Sent even when it doesn't fit: nothing is bought then, and the server's answer tells the player why.
      if (target && this.ghost) {
        this.room.send(Messages.BuyDecoration, { kind: def.kind, x: target.x, y: target.y, rotation: this.ghost.rotation });
      }
      this.cancelGhost();
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    this.ghost = {
      def,
      view,
      outline,
      visual: [],
      rotation: -1,
      lastClient: { x: event.clientX, y: event.clientY },
      pointerId: event.pointerId,
      cleanup,
    };
    this.setGhostRotation(0);
    this.updateGhost(event.clientX, event.clientY);
  }

  private setGhostRotation(rotation: number, force = false) {
    const g = this.ghost;
    if (!g || (g.rotation === rotation && !force)) return;
    g.rotation = rotation;
    for (const o of g.visual) o.destroy();
    g.visual = buildDecorVisual(this.scene, g.def, rotation, 0.8).objects;
    g.view.addAt(g.visual, 0);
    const size = footprintOf(g.def, rotation);
    g.outline.setSize(size.width + 6, size.height + 6).setOrigin(0.5);
  }

  /** Point of the page -> point of the 960 x 600 view; undefined = not over the game. */
  private viewPoint(clientX: number, clientY: number) {
    // Layout coordinates: phones held upright have the page turned (see forceLandscape.ts).
    const rect = layoutRect(this.scene.game.canvas);
    const p = toLayout(clientX, clientY);
    const inside = p.x >= rect.left && p.x <= rect.right && p.y >= rect.top && p.y <= rect.bottom;
    return inside ? { x: ((p.x - rect.left) / rect.width) * WORLD_WIDTH, y: ((p.y - rect.top) / rect.height) * WORLD_HEIGHT } : undefined;
  }

  private ghostTarget(clientX: number, clientY: number) {
    const point = this.ghost && this.viewPoint(clientX, clientY);
    if (!this.ghost || !point) return undefined;
    // Screen -> world: the restaurant's camera may be scrolled, the house's is zoomed.
    const at = screenToWorld(this.scene.cameras.main, point.x, point.y);
    const x = snapToGrid(at.x);
    const y = snapToGrid(at.y);
    return { x, y, ok: this.fits(this.ghost.def.kind, x, y, undefined, this.ghost.rotation) };
  }

  private updateGhost(clientX: number, clientY: number) {
    if (!this.ghost) return;
    this.ghost.lastClient = { x: clientX, y: clientY };
    const target = this.ghostTarget(clientX, clientY);
    this.ghost.view.setVisible(!!target);
    if (!target) return this.footprint.setVisible(false);
    this.ghost.view.setPosition(target.x, target.y);
    this.ghost.outline.setStrokeStyle(3, target.ok ? OK_COLOR : BAD_COLOR);
    this.showFootprint(this.ghost.def, this.ghost.rotation, target.x, target.y, target.ok);
  }

  private cancelGhost() {
    this.ghost?.cleanup();
    this.ghost?.view.destroy();
    this.ghost = undefined;
    this.footprint?.setVisible(false);
  }

  // ---------------------------------------------------------------- Helpers

  /** Shade the floor under the piece being placed so its exact cells are visible. */
  private showFootprint(def: DecorationDef, rotation: number, x: number, y: number, ok: boolean, visible = true) {
    const size = footprintOf(def, rotation);
    this.footprint
      .setVisible(visible)
      .setPosition(x, y)
      .setSize(size.width, size.height)
      .setFillStyle(ok ? OK_COLOR : BAD_COLOR, 0.3);
    this.footprint.setOrigin(0.5); // keep it centred on (x, y) after resizing
  }

  private roomAt(p: { x: number; y: number }) {
    return decorRoomAt({ x: p.x, y: p.y }, housesOf(this.room.state));
  }

  private fits(kind: string, x: number, y: number, ignoreId: string | undefined, rotation: number) {
    return canPlaceDecoration(kind, x, y, this.placed(), ignoreId, rotation, false, housesOf(this.room.state));
  }

  /** Current furniture as the client sees it (used for placement preview). */
  private placed() {
    return [...this.views.entries()].map(([id, v]) => ({ id, kind: v.def.kind, x: v.state.x, y: v.state.y, rotation: v.state.rotation }));
  }

  private applyDepth(view: DecorView) {
    const { layer } = view.def;
    view.container.setDepth(layer === "floor" ? FLOOR_DEPTH : layer === "wall" ? WALL_DECOR_DEPTH : view.container.y);
  }

  /** Veil + cell grid over a box (a room's floor or wall). */
  private drawGrid(left: number, right: number, top: number, bottom: number) {
    this.grid.fillStyle(0xffffff, VEIL_ALPHA).fillRect(left, top, right - left, bottom - top);
    this.grid.lineStyle(1, 0x3d2c29, GRID_LINE_ALPHA);
    for (let x = left; x <= right; x += GRID_CELL) this.grid.lineBetween(x, top, x, bottom);
    for (let y = top; y <= bottom; y += GRID_CELL) this.grid.lineBetween(left, y, right, y);
  }
}
