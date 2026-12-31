import Phaser from "phaser";
import { Callbacks, type Room } from "@colyseus/sdk";
import {
  BUILD_TILE,
  BUILD_TILES,
  CONNECT,
  FARM_ENTER_ZONE,
  FARM,
  FARM_GATE,
  LIVESTOCK_ENTER_ZONE,
  LIVESTOCK_GATE,
  LIVESTOCK_GATE_DOOR_X,
  MINIGAME_ENTER_ZONE,
  MINIGAME_GATE,
  MINIGAME_GATE_DOOR_X,
  FARM_GATE_DOOR_X,
  OUTDOOR,
  POND_BUILDING,
  POND_DOOR_X,
  POND_ENTER_ZONE,
  PROP_ART_DROP,
  PROP_SCALE,
  RESTAURANT_BUILDING,
  RESTAURANT_DOOR_X,
  RESTAURANT_ENTER_ZONE,
  SHOP_BUILDING,
  SHOP_DOOR_X,
  SHOP_ENTER_ZONE,
  YARD,
  areaOf,
  SHOP_LOT,
  VIEW_ORDER,
  WALL_THICKNESS,
  cellRect,
  decorLight,
  connectMask,
  floorAt,
  getBuildTile,
  getDecorationDef,
  normalizeTileRotation,
  parseTileKey,
  propAnchor,
  structureAt,
  tileKey,
  type BuildTileDef,
  type TileGetter,
  type Area,
  type Rect,
} from "@boba/shared";
import type { BobaShopState } from "@boba/shared/schema";
import { decorTextureKey, ensureDecorTextures, type DrawnPiece, type PetRenderInfo } from "./DecorController";
import { PetActor, drawPetHome, ensurePetAtlas, isPetHome, makeLifePet, makePetSprite, type LifePet, type PetSpot } from "./petArt";
import { houseWalls, petSeedOf, petTileId } from "@boba/shared";
import type { LightSource } from "./LightView";
import { addSceneArt } from "./sceneArt";

const GROUND_DEPTH = -1000;
const FLOOR_DEPTH = -900;
/** Art of walls / fences / doors (client/assets-src/tools/draw_build_tiles.py) and floor thumbnails (client/assets-src/shop-art/): client/public/assets/build/. */
const pieceKey = (name: string) => `build-${name}`;
const pieceUrl = (name: string) => `assets/build/${name}.png`;
/** Outdoor props (trees, bench...): client/public/assets/decor/yard/ (client/assets-src/tools/draw_yard_props.py). */
export const propKey = (kind: string) => `build-prop-${kind}`;
export const propUrl = (image: string) => `assets/decor/yard/${image}.png`;

/**
 * How a prop is drawn facing `rotation`: furniture from the decorate catalog uses its per-facing artwork,
 * outdoor pixel art has a single facing. undefined = artwork not loaded.
 */
export function propTexture(scene: Phaser.Scene, def: BuildTileDef, rotation = 0): { key: string; scale: number } | undefined {
  const decor = def.decor ? getDecorationDef(def.decor) : undefined;
  if (decor) {
    const view = decor.rotation === "views" ? VIEW_ORDER[rotation] : undefined;
    const front = decorTextureKey(decor.kind, "front");
    const key = view ? decorTextureKey(decor.kind, view) : decor.views && scene.textures.exists(front) ? front : decorTextureKey(decor.kind);
    if (!scene.textures.exists(key)) return undefined;
    // Every facing keeps the front artwork's scale, like indoors (viewsScale in DecorController).
    const scaleKey = decor.rotation === "views" && scene.textures.exists(decorTextureKey(decor.kind)) ? decorTextureKey(decor.kind) : key;
    const height = scene.textures.getFrame(scaleKey).height;
    return { key, scale: (decor.imageHeight ?? decor.height) / height };
  }
  const key = propKey(def.kind);
  return scene.textures.exists(key) ? { key, scale: PROP_SCALE } : undefined;
}

/** Catalog thumbnail of a prop (build panel), or undefined for walls, fences and doors. */
export function propThumbnail(def: BuildTileDef): string | undefined {
  const decor = def.decor ? getDecorationDef(def.decor) : undefined;
  if (decor) return decor.views?.front ?? decor.image;
  if (def.shape === "floor") return pieceUrl(def.kind);
  return def.image && propUrl(def.image);
}

/** Load the wall / fence / door pieces (call from the scene's preload). */
export function preloadBuildTextures(scene: Phaser.Scene) {
  for (const def of BUILD_TILES) {
    if (def.shape === "wall" || def.shape === "fence") {
      for (let mask = 0; mask < 16; mask++) {
        scene.load.image(pieceKey(`${def.kind}_${mask}`), pieceUrl(`${def.kind}_${mask}`));
        if (def.shape === "wall" && mask & CONNECT.S) scene.load.image(pieceKey(`${def.kind}_${mask}d`), pieceUrl(`${def.kind}_${mask}d`));
      }
    }
  }
  for (const name of ["door_h", "door_v"]) scene.load.image(pieceKey(name), pieceUrl(name));
  for (const def of BUILD_TILES) if (def.shape === "prop" && def.image) scene.load.image(propKey(def.kind), propUrl(def.image));
}

/** Which piece art shows a structure, given its neighbours. */
function pieceName(tiles: TileGetter, def: BuildTileDef, cx: number, cy: number): string {
  const mask = connectMask(tiles, cx, cy);
  if (def.shape === "door") {
    const vertical = mask & (CONNECT.N | CONNECT.S) && !(mask & (CONNECT.E | CONNECT.W));
    return vertical ? "door_v" : "door_h";
  }
  // A wall ending at a door to its south shows its end face (the door is an opening, not more wall).
  const doorSouth = def.shape === "wall" && structureAt(tiles, cx, cy + 1)?.shape === "door";
  return `${def.kind}_${mask}${doorSouth ? "d" : ""}`;
}

/** The grass is drawn with copies of one picture this wide and high. */
const GRASS_PX = 384;

interface CellView {
  floor?: Phaser.GameObjects.Image;
  structure?: Phaser.GameObjects.Image;
  /** The prop is drawn as a plain box because its artwork is not there. */
  placeholder?: boolean;
  /** Set for a prop that is a lamp from the decorate catalog (read by lightSources). */
  lightKind?: string;
}

/** Read access to the synced prop-facings map (tileRotations). */
interface RotationGetter {
  get(key: string): number | undefined;
}

/** Door hints wrap past this width (world px): one line at their design size, two on phones, clear of the signposts. */
const DOOR_HINT_WIDTH = 220;
/** Middle of a signpost under its gate's foot: below the second line of the hint next to it. */
const SIGNPOST_BELOW = 114;

/**
 * The yard outside the shop: grass, the shop's front (with its door), and the host's buildings (tiles synced in
 * state.tiles, two layers per cell). Walls, fences and doors are pixel-art pieces picked by how they connect to their
 * neighbours.
 */
export class YardView {
  private cells = new Map<string, CellView>();
  private unsubscribers: (() => void)[] = [];
  /** House cats of `decor_pet_house` tiles, by cell id (kept across redraws so a neighbour's change does not reset the cat). */
  private pets = new Map<string, { actor: PetActor; sprite: Phaser.GameObjects.Sprite; home: { x: number; y: number } }>();
  /** Other pets built in a cell: atlas pets (`life`), or the old free cat, a still picture here. `home` = foot of the picture. */
  private freePets = new Map<string, { kind: string; life?: LifePet; home: { x: number; y: number }; height: number }>();
  /** Build mode: pets are still, in the pictures on their cells, so they can be selected and dragged. */
  private building = false;
  /** Where the local player is: only the cells there are shown (undefined = not known yet, show everything). */
  private area?: Area;
  /** What redraws the props of a kind whose artwork was missing, by catalog kind (one each: redraws ask again and again). */
  private readonly artWaits = new Map<string, () => void>();
  private destroyed = false;
  private livestockGate = false;
  private miniGameGate = false;
  private readonly tiles: TileGetter;
  private readonly rotations: RotationGetter;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly room: Room<BobaShopState>,
    /** Registers a sign or hint (design size in px) so it stays readable however small the canvas is shown. */
    private readonly sized: (px: number, text: Phaser.GameObjects.Text) => void,
  ) {
    this.tiles = { get: (key: string) => room.state.tiles?.get(key) };
    this.rotations = { get: (key: string) => room.state.tileRotations?.get(key) };
    // Pixel art: keep the pieces crisp when the canvas is scaled.
    for (const key of scene.textures.getTextureKeys()) {
      if (key.startsWith("build-")) scene.textures.get(key).setFilter(Phaser.Textures.FilterMode.NEAREST);
    }
    // Not one big TileSprite: that keeps a picture as large as the whole yard (27 MB, and wider than some phones allow).
    for (let y = OUTDOOR.y; y < OUTDOOR.y + OUTDOOR.height; y += GRASS_PX) {
      for (let x = OUTDOOR.x; x < OUTDOOR.x + OUTDOOR.width; x += GRASS_PX) addSceneArt(scene, x, y, "grass", 0x84ba5a).setOrigin(0).setDepth(GROUND_DEPTH);
    }
    this.drawRestaurantLot();
    this.drawShopLot();
    this.drawShopFront();
    this.drawRestaurantFront();
    this.drawPondFront();
    this.drawFarmFront();

    // A change also changes how the neighbours connect (walls) or trim their floor: redraw the 3x3 block.
    const $ = Callbacks.get(room);
    const refresh = (key: string) => {
      const cell = parseTileKey(key);
      if (!cell) return;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) this.redrawCell(cell.cx + dx, cell.cy + dy);
    };
    // A facing change only redraws the prop itself.
    const refreshRotation = (key: string) => {
      const cell = parseTileKey(key);
      if (cell) this.redrawCell(cell.cx, cell.cy);
    };
    this.unsubscribers.push(
      $.onAdd("tiles", (_kind, key) => refresh(key)),
      $.onChange("tiles", (key) => refresh(key)),
      $.onRemove("tiles", (_kind, key) => refresh(key)),
      $.onAdd("tileRotations", (_rot, key) => refreshRotation(key)),
      $.onChange("tileRotations", (key) => refreshRotation(key)),
      $.onRemove("tileRotations", (_rot, key) => refreshRotation(key)),
    );
  }

  /** Redraw the props made from decorate-catalog furniture (their artwork may have loaded after they were first drawn, T146). */
  refreshProps() {
    this.room.state.tiles?.forEach((kind, key) => {
      const def = getBuildTile(kind);
      const cell = parseTileKey(key);
      if (def?.shape === "prop" && def.decor && cell) this.redrawCell(cell.cx, cell.cy);
    });
  }

  /** The local player walked into `area`: hide the built cells of the other places (nothing to draw off screen). */
  setArea(area: Area) {
    this.area = area;
    for (const [id, view] of this.cells) {
      const [cx, cy] = id.split(",").map(Number);
      this.applyArea(view, cx, cy);
    }
  }

  private isShown(p: { x: number; y: number }) {
    return !this.area || areaOf(p) === this.area;
  }

  private applyArea(view: CellView, cx: number, cy: number) {
    const r = cellRect(cx, cy);
    const shown = this.isShown({ x: r.left, y: r.top });
    view.floor?.setVisible(shown);
    view.structure?.setVisible(shown);
  }

  /** How many floors and structures are shown right now (test hook). */
  shownCount(): number {
    let shown = 0;
    for (const { floor, structure } of this.cells.values()) shown += Number(!!floor?.visible) + Number(!!structure?.visible);
    return shown;
  }

  /** Move every yard house cat (called each frame with the wall clock and every player's world position). */
  update(nowMs: number, players: readonly { x: number; y: number }[]) {
    // The state may arrive after the yard is drawn.
    if (!this.livestockGate && this.room.state.livestock?.enabled) {
      this.livestockGate = true;
      this.drawLivestockFront();
    }
    if (!this.miniGameGate && this.room.state.minigame?.enabled) {
      this.miniGameGate = true;
      this.drawMiniGameFront();
    }
    for (const p of this.pets.values()) {
      const pose = p.actor.update({
        nowMs,
        home: p.home,
        players,
        // A house in the garden keeps its cat inside the garden box, one in the yard inside the yard.
        walls: houseWalls(this.room.state.house, p.home),
        clamp: (x, y) => {
          const box = areaOf(p.home) === "farm" ? FARM : YARD;
          return {
            x: Phaser.Math.Clamp(x, box.x + 8, box.x + box.width - 8),
            y: Phaser.Math.Clamp(y, box.y + 8, box.y + box.height - 2),
          };
        },
      });
      if (!this.isShown(p.home)) {
        p.sprite.setVisible(false);
        p.actor.zText.setVisible(false);
      }
      if (p.sprite.depth !== p.sprite.y) {
        p.sprite.setDepth(p.sprite.y);
        p.actor.zText.setDepth(p.sprite.y + 1);
      }
      void pose;
    }
    for (const [id, p] of this.freePets) {
      if (!p.life) continue;
      const { home } = p;
      const box = areaOf(home) === "farm" ? FARM : YARD;
      const bounds = {
        minX: box.x + 8 - home.x,
        maxX: box.x + box.width - 8 - home.x,
        minY: box.y + 8 - home.y,
        maxY: box.y + box.height - 2 - home.y,
        walls: houseWalls(this.room.state.house, home),
      };
      const shown = this.isShown(home);
      p.life.update({ nowMs, home, players, bounds, shown: shown && !this.building });
      this.drawHome(id);
    }
  }

  /** The home of an atlas pet: with the pet in the picture while building or while the atlas loads, else empty. */
  private drawHome(id: string) {
    const pet = this.freePets.get(id);
    const view = this.cells.get(id);
    if (!pet?.life || !view?.structure || view.placeholder) return;
    drawPetHome(view.structure, getDecorationDef(pet.kind)!.pet!.life!.row, decorTextureKey(pet.kind), this.building || !ensurePetAtlas(this.scene));
  }

  setBuilding(building: boolean) {
    this.building = building;
  }

  /** Pets on screen that can be patted. */
  petSpots(): PetSpot[] {
    const out: PetSpot[] = [];
    if (this.building) return out;
    for (const [id, p] of this.pets) {
      if (p.sprite.visible) out.push({ id: `tile:${id}`, x: p.sprite.x, y: p.sprite.y, height: p.sprite.displayHeight });
    }
    for (const [id, p] of this.freePets) {
      if (!this.isShown(p.home)) continue;
      const at = p.life?.pose ?? p.home;
      out.push({ id: `tile:${id}`, x: at.x, y: at.y, height: p.life?.height ?? p.height });
    }
    return out;
  }

  /** Yard house cats as drawn right now (test hook `pets()`). */
  petInfos(): PetRenderInfo[] {
    const out: PetRenderInfo[] = [];
    for (const [id, p] of this.pets) {
      const pose = p.actor.pose ?? { x: p.home.x, y: p.home.y, t: 0, moving: false, facing: "right" as const, mode: p.actor.mode };
      out.push({ id: `tile:${id}`, kind: "pet_house", homeX: p.home.x, homeY: p.home.y, ...pose, source: "tile" });
    }
    for (const [id, { kind, life, home }] of this.freePets) {
      const img = this.cells.get(id)?.structure;
      if (life?.pose) out.push({ id: `tile:${id}`, kind, homeX: home.x, homeY: home.y, ...life.pose, source: "tile", drawn: life.visible, home: !!img?.visible && isPetHome(img) });
    }
    return out;
  }

  private removeFreePet(id: string) {
    this.freePets.get(id)?.life?.destroy();
    this.freePets.delete(id);
  }

  private removePet(id: string) {
    const p = this.pets.get(id);
    if (!p) return;
    p.actor.destroy();
    p.sprite.destroy();
    this.pets.delete(id);
  }

  destroy() {
    this.destroyed = true;
    for (const id of [...this.pets.keys()]) this.removePet(id);
    for (const id of [...this.freePets.keys()]) this.removeFreePet(id);
    this.unsubscribers.forEach((off) => off());
    this.cells.clear();
  }

  /** Lamp props placed with Build mode (`decor_<kind>` tiles), with the world position of the lamp head. */
  lightSources(): LightSource[] {
    const out: LightSource[] = [];
    for (const [id, view] of this.cells) {
      const img = view.structure;
      if (!view.lightKind || !img || !img.scene) continue;
      const light = decorLight(view.lightKind);
      if (!light) continue;
      // Origin is (0.5, 1): img.y is the bottom of the art.
      out.push({ id: `tile:s:${id}`, kind: view.lightKind, x: img.x, y: img.y - img.displayHeight * light.headY, light });
    }
    return out;
  }

  // ---------------------------------------------------------------- Tiles

  private redrawCell(cx: number, cy: number) {
    const id = `${cx},${cy}`;
    const old = this.cells.get(id);
    old?.floor?.destroy();
    old?.structure?.destroy();
    this.cells.delete(id);
    const petDef = getBuildTile(structureAt(this.tiles, cx, cy)?.kind);
    if (petDef?.decor !== "pet_house") this.removePet(id);
    if (petDef?.decor !== this.freePets.get(id)?.kind) this.removeFreePet(id);

    const floor = floorAt(this.tiles, cx, cy);
    const structure = structureAt(this.tiles, cx, cy);
    if (!floor && !structure) return;
    const r = cellRect(cx, cy);
    const view: CellView = {};

    if (floor) {
      let crop: [x: number, y: number, width: number, height: number] | undefined;
      // Under a wall, the floor stops at the wall on the sides without floor next to it (nothing sticks out).
      if (structure && structure.shape !== "prop") {
        const a = (BUILD_TILE - WALL_THICKNESS) / 2;
        const b = (BUILD_TILE + WALL_THICKNESS) / 2;
        const x0 = floorAt(this.tiles, cx - 1, cy) ? 0 : a;
        const x1 = floorAt(this.tiles, cx + 1, cy) ? BUILD_TILE : b;
        const y0 = floorAt(this.tiles, cx, cy - 1) ? 0 : a;
        const y1 = floorAt(this.tiles, cx, cy + 1) ? BUILD_TILE : b;
        crop = [x0, y0, x1 - x0, y1 - y0];
      }
      view.floor = addSceneArt(this.scene, r.left, r.top, `bf-${floor.kind}`, floor.color, crop).setOrigin(0).setDepth(FLOOR_DEPTH);
    }

    if (structure?.shape === "prop") {
      // Props stand on the bottom of their cell (pixel art at a whole-number scale so the pixels stay square),
      // facing whichever way the host turned them (see tileRotations).
      const rotation = normalizeTileRotation(structure, this.rotations.get(tileKey(cx, cy, "structure")));
      const tex = propTexture(this.scene, structure, rotation);
      if (tex) {
        const at = propAnchor(cx, cy);
        view.structure = this.scene.add.image(at.x, at.y + PROP_ART_DROP, tex.key).setOrigin(0.5, 1).setScale(tex.scale).setDepth(at.y);
        if (structure.decor && decorLight(structure.decor)) view.lightKind = structure.decor;
        if (structure.decor === "pet_house") this.syncPet(id, view.structure, structure.decor);
        else if (structure.decor) this.syncFreePet(id, view.structure, structure.decor);
      } else if (structure.decor) {
        view.structure = this.placeholder(structure.decor, cx, cy);
        view.placeholder = true;
        this.fetchArt(structure, rotation);
      }
    } else if (structure) {
      const key = pieceKey(pieceName(this.tiles, structure, cx, cy));
      if (this.scene.textures.exists(key)) {
        // The piece stands on a thin strip through the middle of the cell: sort it by the strip's front edge,
        // so a player just south of the wall is drawn in front of it and one behind it is hidden.
        const img = this.scene.add.image(r.left, r.bottom, key).setOrigin(0, 1);
        img.setDepth(r.top + (BUILD_TILE + WALL_THICKNESS) / 2);
        view.structure = img;
      }
    }
    this.cells.set(id, view);
    this.applyArea(view, cx, cy);
    this.drawHome(id); // no flash of the still picture before the next update
  }

  /** Keep track of a pet other than the house cat; its spot is the foot of its picture. */
  private syncFreePet(id: string, img: Phaser.GameObjects.Image, kind: string) {
    const def = getDecorationDef(kind);
    if (!def?.pet) return;
    const home = { x: img.x, y: img.y };
    const existing = this.freePets.get(id);
    if (existing) existing.home = home;
    else {
      const [cx, cy] = id.split(",").map(Number);
      ensurePetAtlas(this.scene);
      this.freePets.set(id, { kind, life: makeLifePet(this.scene, def, petSeedOf(petTileId(cx, cy))), home, height: img.displayHeight });
    }
  }

  /** A box as big as the footprint, like in Decorate mode: a prop blocks the way, so it is never invisible. */
  private placeholder(decorKind: string, cx: number, cy: number): Phaser.GameObjects.Image {
    const def = getDecorationDef(decorKind);
    const at = propAnchor(cx, cy);
    return this.scene.add
      .image(at.x, at.y + PROP_ART_DROP, "__WHITE")
      .setOrigin(0.5, 1)
      .setDisplaySize(def?.width ?? BUILD_TILE, def?.height ?? BUILD_TILE)
      .setTint(def?.color ?? 0xffffff)
      .setAlpha(0.75)
      .setDepth(at.y);
  }

  /** Fetch the missing artwork of a prop (seasonal, or placed just now), then redraw the props of that kind. */
  private fetchArt(def: BuildTileDef, rotation: number) {
    let redraw = this.artWaits.get(def.kind);
    if (!redraw) {
      redraw = () => {
        // Still missing (it failed): redrawing would only ask once more.
        if (this.destroyed || !propTexture(this.scene, def, rotation)) return;
        for (const [id, view] of [...this.cells]) {
          const [cx, cy] = id.split(",").map(Number);
          if (view.placeholder && structureAt(this.tiles, cx, cy)?.kind === def.kind) this.redrawCell(cx, cy);
        }
      };
      this.artWaits.set(def.kind, redraw);
    }
    ensureDecorTextures(this.scene, def.decor!, redraw);
  }

  /** Every prop as drawn: its texture, undefined while it is a placeholder (test hook). */
  drawnProps(): DrawnPiece[] {
    const out: DrawnPiece[] = [];
    for (const [id, { structure: img, placeholder }] of this.cells) {
      const [cx, cy] = id.split(",").map(Number);
      const def = structureAt(this.tiles, cx, cy);
      if (def?.shape === "prop" && img) out.push({ kind: def.kind, x: img.x, y: img.y, textureKey: placeholder ? undefined : img.texture.key, visible: img.visible });
    }
    return out;
  }

  /** Create (once) the cat of a pet_house tile; its spot is the centre of the cage footprint (cage image bottom minus half the footprint). */
  private syncPet(id: string, img: Phaser.GameObjects.Image, decorKind: string) {
    const def = getDecorationDef(decorKind);
    const home = { x: img.x, y: img.y - (def?.height ?? 30) / 2 };
    const existing = this.pets.get(id);
    if (existing) {
      existing.home = home;
      return;
    }
    if (!def?.pet?.house) return;
    ensurePetAtlas(this.scene); // hearts
    const sprite = makePetSprite(this.scene, def);
    if (!sprite) return;
    const actor = new PetActor(this.scene, def.kind, def.pet as typeof def.pet & { house: NonNullable<typeof def.pet.house> }, petSeedOf(`tile:${id}`), sprite);
    this.pets.set(id, { actor, sprite, home });
  }

  // ---------------------------------------------------------------- The shop, seen from outside

  /** Paved front yard of the shop (nothing can be built there). */
  private drawShopLot() {
    const lot = SHOP_LOT;
    addSceneArt(this.scene, lot.left + 6, SHOP_BUILDING.bottom - 10, "lot-shop", 0xd2cabb).setOrigin(0).setDepth(FLOOR_DEPTH - 10);
    this.sized(
      16,
      this.scene.add
        .text(lot.right + 320, lot.top + 60, "🏡 Đất trống · bấm 🔨 Xây để xây nhà", {
          fontFamily: "sans-serif",
          fontSize: "16px",
          color: "#3d2c29",
          backgroundColor: "#fdf6ecd9",
          padding: { x: 8, y: 4 },
        })
        .setOrigin(0.5)
        .setDepth(FLOOR_DEPTH + 1),
    );
  }

  // ---------------------------------------------------------------- The restaurant, left of the shop

  /** Paved square in front of the restaurant and a path over to the shop's front yard. */
  private drawRestaurantLot() {
    const b = RESTAURANT_BUILDING;
    const pathY = SHOP_LOT.bottom - 90;
    // The path runs in under both paved lots (the shop's is drawn next).
    addSceneArt(this.scene, b.right + 20, pathY, "path-street", 0xcfae80).setOrigin(0).setDepth(FLOOR_DEPTH - 10);
    addSceneArt(this.scene, b.left - 20, b.bottom - 10, "lot-rest", 0xd2cabb).setOrigin(0).setDepth(FLOOR_DEPTH - 10);
    // Signpost on the shop's side pointing to the restaurant.
    this.sized(
      15,
      this.scene.add
        .text(SHOP_LOT.left + 125, pathY - 22, "⬅ 🍽️ Nhà hàng", {
          fontFamily: "sans-serif",
          fontSize: "15px",
          fontStyle: "bold",
          color: "#3d2c29",
          backgroundColor: "#fdf6ecd9",
          padding: { x: 6, y: 3 },
        })
        .setOrigin(1, 0.5) // a bigger font grows to the left, away from the door hint
        .setDepth(FLOOR_DEPTH + 1),
    );
  }

  private drawRestaurantFront() {
    const b = RESTAURANT_BUILDING;
    const door = RESTAURANT_DOOR_X;
    const mat = RESTAURANT_ENTER_ZONE;
    // The roof hangs 16 px over on both sides; the sign board is in the picture, its lettering is not.
    addSceneArt(this.scene, b.left - 16, b.top, "front-rest", 0xbd6750).setOrigin(0).setDepth(b.bottom);
    this.addDoormat("rest", mat, 0x43a096);
    this.sized(
      24,
      this.scene.add
        .text(door, b.top + 45, "🍽️ Nhà hàng", { fontFamily: "sans-serif", fontSize: "24px", fontStyle: "bold", color: "#fdf6ec" })
        .setOrigin(0.5)
        .setDepth(b.bottom + 1),
    );
    this.sized(
      12,
      this.scene.add
        .text(door, mat.bottom + 5, "Bước lên thảm để vào nhà hàng", {
          fontFamily: "sans-serif",
          fontSize: "12px",
          color: "#3d2c29",
          backgroundColor: "#fdf6ecd9",
          padding: { x: 4, y: 1 },
        })
        .setOrigin(0.5, 0)
        .setAlign("center")
        .setWordWrapWidth(DOOR_HINT_WIDTH)
        .setDepth(FLOOR_DEPTH + 3),
    );

    // Lanterns and potted plants by the door.
    for (const [x, key, height] of [
      [door - 70, "decor-lantern_lit", 48],
      [door + 70, "decor-lantern_lit", 48],
      [b.left + 20, "decor-banana_plant", 90],
      [b.right - 20, "decor-banana_plant", 90],
    ] as const) {
      if (!this.scene.textures.exists(key)) continue;
      const img = this.scene.add.image(x, b.bottom + 6, key).setOrigin(0.5, 1);
      img.setScale(height / img.height).setDepth(b.bottom + 6);
    }
  }

  // ---------------------------------------------------------------- The fishing pond's gate, left of the restaurant

  /** A wooden arch gate to the fishing pond, with a little pond in front of it that says what is inside. */
  private drawPondFront() {
    const b = POND_BUILDING;
    const door = POND_DOOR_X;
    const mat = POND_ENTER_ZONE;
    addSceneArt(this.scene, door - 156, b.bottom + 44, "pond-front", 0x5cb0cf).setOrigin(0).setDepth(b.bottom);
    addSceneArt(this.scene, b.left, b.top, "front-pond", 0x966141).setOrigin(0).setDepth(b.bottom);
    this.addDoormat("pond", mat, 0x7fabdc);
    this.sized(
      22,
      this.scene.add
        .text(door, b.top + 55, "🎣 Khu câu cá", { fontFamily: "sans-serif", fontSize: "22px", fontStyle: "bold", color: "#fdf6ec" })
        .setOrigin(0.5)
        .setDepth(b.bottom + 1),
    );

    this.sized(
      12,
      this.scene.add
        .text(door, mat.bottom + 5, "Bước lên thảm để vào khu câu cá", {
          fontFamily: "sans-serif",
          fontSize: "12px",
          color: "#3d2c29",
          backgroundColor: "#fdf6ecd9",
          padding: { x: 4, y: 1 },
        })
        .setOrigin(0.5, 0)
        .setAlign("center")
        .setWordWrapWidth(DOOR_HINT_WIDTH)
        .setDepth(b.bottom + 0.6), // over the little pond (and its winter ice): on phones the hint has two lines
    );

    // Signpost on the street, between this gate and the livestock farm's.
    this.addSignpost(b.right + 6, b.bottom + SIGNPOST_BELOW, "⬅ 🎣 Khu câu cá");

    // Lanterns hanging from the posts.
    for (const px of [b.left + 47, b.right - 47] as const) {
      if (!this.scene.textures.exists("decor-lantern_lit")) continue;
      const img = this.scene.add.image(px, b.top + 64, "decor-lantern_lit").setOrigin(0.5, 0);
      img.setScale(40 / img.height).setDepth(b.bottom + 6);
    }
  }

  // ---------------------------------------------------------------- The garden's gate, right end of the street

  /** A wooden arch gate to the vegetable garden, opposite the pond's gate, with a vegetable bed in front of it. */
  private drawFarmFront() {
    const b = FARM_GATE;
    const door = FARM_GATE_DOOR_X;
    const mat = FARM_ENTER_ZONE;
    // Below the arrival spawn.
    addSceneArt(this.scene, door - 110, b.bottom + 86, "veg-bed", 0x6e4630).setOrigin(0).setDepth(b.bottom);
    addSceneArt(this.scene, b.left, b.top, "front-farm", 0x966141).setOrigin(0).setDepth(b.bottom);
    this.addDoormat("farm", mat, 0x4b9160);
    this.sized(
      18,
      this.scene.add
        .text(door, b.top + 54, "🥕 Vườn rau", { fontFamily: "sans-serif", fontSize: "18px", fontStyle: "bold", color: "#fdf6ec" })
        .setOrigin(0.5)
        .setDepth(b.bottom + 1),
    );

    this.sized(
      12,
      this.scene.add
        .text(door, mat.bottom + 5, "Bước lên thảm để vào vườn", {
          fontFamily: "sans-serif",
          fontSize: "12px",
          color: "#3d2c29",
          backgroundColor: "#fdf6ecd9",
          padding: { x: 4, y: 1 },
        })
        .setOrigin(0.5, 0)
        .setAlign("center")
        .setWordWrapWidth(DOOR_HINT_WIDTH)
        .setDepth(FLOOR_DEPTH + 3),
    );
  }

  /** The livestock farm's gate, between the pond and the restaurant. Only where the server lets players through it. */
  private drawLivestockFront() {
    const b = LIVESTOCK_GATE;
    const door = LIVESTOCK_GATE_DOOR_X;
    const mat = LIVESTOCK_ENTER_ZONE;
    addSceneArt(this.scene, b.left, b.top, "front-farm", 0x966141).setOrigin(0).setDepth(b.bottom);
    this.addDoormat("farm", mat, 0x4b9160);
    this.sized(
      16,
      this.scene.add
        .text(door, b.top + 54, "🐄 Trại chăn nuôi", { fontFamily: "sans-serif", fontSize: "16px", fontStyle: "bold", color: "#fdf6ec" })
        .setOrigin(0.5)
        .setDepth(b.bottom + 1),
    );
    this.sized(
      12,
      this.scene.add
        .text(door, mat.bottom + 5, "Bước lên thảm để vào trại", {
          fontFamily: "sans-serif",
          fontSize: "12px",
          color: "#3d2c29",
          backgroundColor: "#fdf6ecd9",
          padding: { x: 4, y: 1 },
        })
        .setOrigin(0.5, 0)
        .setAlign("center")
        .setWordWrapWidth(DOOR_HINT_WIDTH)
        .setDepth(FLOOR_DEPTH + 3),
    );
    this.addSignpost(b.right + 6, b.bottom + SIGNPOST_BELOW, "⬅ 🐄 Trại chăn nuôi");
  }

  /**
   * The mini game gate, below the livestock farm's: the wooden gate with a painted mountain in it. Only where the server
   * has mini games. The hint hangs in the gate under the sign: on the ground, people walking up to the mat would cover it.
   */
  private drawMiniGameFront() {
    const b = MINIGAME_GATE;
    const door = MINIGAME_GATE_DOOR_X;
    const mat = MINIGAME_ENTER_ZONE;
    this.drawMountainPicture(b.left + 40, b.top + 60).setDepth(b.bottom - 0.5);
    addSceneArt(this.scene, b.left, b.top, "front-farm", 0x966141).setOrigin(0).setDepth(b.bottom);
    this.addDoormat("rest", mat, 0x457b9d);
    this.sized(
      18,
      this.scene.add
        .text(door, b.top + 54, "🎮 Mini game", { fontFamily: "sans-serif", fontSize: "18px", fontStyle: "bold", color: "#fdf6ec" })
        .setOrigin(0.5)
        .setDepth(b.bottom + 1),
    );
    this.sized(
      12,
      this.scene.add
        .text(door, b.top + 84, "Bước lên thảm để chọn trò chơi", {
          fontFamily: "sans-serif",
          fontSize: "12px",
          color: "#3d2c29",
          backgroundColor: "#fdf6ecd9",
          padding: { x: 4, y: 1 },
        })
        .setOrigin(0.5, 0)
        .setAlign("center")
        .setWordWrapWidth(170) // between the posts
        .setDepth(b.bottom + 1),
    );
  }

  /** 180 x 214 px in steps of 4: sky, two peaks, a cliff with a flag, and two climbers on a rope. */
  private drawMountainPicture(left: number, top: number): Phaser.GameObjects.Graphics {
    const g = this.scene.add.graphics({ x: left, y: top });
    const box = (color: number, x: number, y: number, w: number, h: number) => g.fillStyle(color).fillRect(x, y, w, h);
    box(0x9fd6e8, 0, 0, 180, 214);
    box(0xc6e9f0, 0, 96, 180, 118);
    for (const [x, y, w] of [[16, 60, 40], [24, 52, 20], [116, 80, 44], [124, 72, 24]]) box(0xf7fbff, x, y, w, 8);
    const peak = (color: number, snow: number, x: number, y: number, to: number) => {
      for (let row = 0; y + row * 4 < to; row++) box(row < 4 ? snow : color, x - 4 - row * 4, y + row * 4, 8 + row * 8, 4);
    };
    peak(0x8aa0b8, 0xf7fbff, 60, 92, 176);
    peak(0x6f87a3, 0xe6eef6, 116, 112, 176);
    // The ground, and the cliff to get onto.
    box(0x7a5338, 0, 176, 180, 38);
    box(0x6fae4e, 0, 172, 180, 8);
    box(0x7a5338, 104, 132, 76, 48);
    box(0x8f6547, 104, 140, 4, 40);
    box(0x6fae4e, 104, 128, 76, 8);
    box(0x3d2c29, 160, 92, 4, 36);
    box(0xe63946, 140, 92, 20, 8);
    box(0xe63946, 148, 100, 12, 4);
    const climber = (shirt: number, x: number, feet: number) => {
      box(0x3d2c29, x - 6, feet - 32, 12, 4);
      box(0xf2c9a0, x - 6, feet - 28, 12, 8);
      box(shirt, x - 8, feet - 20, 16, 12);
      box(0x3d4a6b, x - 6, feet - 8, 4, 8);
      box(0x3d4a6b, x + 2, feet - 8, 4, 8);
    };
    for (const [x, y] of [[92, 148], [96, 140], [96, 132], [100, 124], [104, 116], [112, 116]]) box(0xf4e3b2, x, y, 8, 4);
    climber(0xe76f51, 124, 128);
    climber(0x2a9d8f, 88, 168);
    return g;
  }

  /** A name with an arrow beside the street, starting at `x`. */
  private addSignpost(x: number, y: number, text: string) {
    this.sized(
      15,
      this.scene.add
        .text(x, y, text, {
          fontFamily: "sans-serif",
          fontSize: "15px",
          fontStyle: "bold",
          color: "#3d2c29",
          backgroundColor: "#fdf6ecd9",
          padding: { x: 6, y: 3 },
        })
        .setOrigin(0, 0.5)
        .setDepth(FLOOR_DEPTH + 1),
    );
  }

  private drawShopFront() {
    const b = SHOP_BUILDING;
    const mat = SHOP_ENTER_ZONE;
    // The roof hangs 14 px over on both sides.
    addSceneArt(this.scene, b.left - 14, b.top, "front-shop", 0xf8ead0).setOrigin(0).setDepth(b.bottom);
    this.addDoormat("shop", mat, 0xcc5847);
    this.sized(
      22,
      this.scene.add
        .text(SHOP_DOOR_X, b.top + 42, "🧋 Tiệm Trà", { fontFamily: "sans-serif", fontSize: "22px", fontStyle: "bold", color: "#fdf6ec" })
        .setOrigin(0.5)
        .setDepth(b.bottom + 1),
    );
    this.sized(
      12,
      this.scene.add
        .text(SHOP_DOOR_X, mat.bottom + 5, "Bước lên thảm để vào quán", {
          fontFamily: "sans-serif",
          fontSize: "12px",
          color: "#3d2c29",
          backgroundColor: "#fdf6ecd9",
          padding: { x: 4, y: 1 },
        })
        .setOrigin(0.5, 0)
        .setAlign("center")
        .setWordWrapWidth(DOOR_HINT_WIDTH)
        .setDepth(FLOOR_DEPTH + 3),
    );

    // Potted plants by the door (furniture art already loaded for the decorate catalog).
    for (const [x, key] of [
      [SHOP_DOOR_X - 56, "decor-fern_large"],
      [SHOP_DOOR_X + 56, "decor-fern_large"],
    ] as const) {
      if (!this.scene.textures.exists(key)) continue;
      const img = this.scene.add.image(x, b.bottom + 4, key).setOrigin(0.5, 1);
      img.setScale(54 / img.height).setDepth(b.bottom + 4);
    }
  }

  /** The doormat in front of a door, 2 px clear of the wall. */
  private addDoormat(name: "shop" | "rest" | "pond" | "farm", zone: Rect, color: number) {
    addSceneArt(this.scene, (zone.left + zone.right) / 2, (zone.top + zone.bottom) / 2 + 2, `mat-${name}`, color).setDepth(FLOOR_DEPTH + 2);
  }
}
