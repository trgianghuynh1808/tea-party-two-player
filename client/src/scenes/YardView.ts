import Phaser from "phaser";
import { Callbacks, type Room } from "@colyseus/sdk";
import {
  BUILD_TILE,
  BUILD_TILES,
  CONNECT,
  FARM_ENTER_ZONE,
  FARM,
  FARM_GATE,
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
} from "@boba/shared";
import type { BobaShopState } from "@boba/shared/schema";
import { decorTextureKey, ensureDecorTextures, type DrawnPiece, type PetRenderInfo } from "./DecorController";
import { PetActor, drawPetHome, ensurePetAtlas, isPetHome, makeLifePet, makePetSprite, type LifePet, type PetSpot } from "./petArt";
import { houseWalls, petSeedOf, petTileId } from "@boba/shared";
import type { LightSource } from "./LightView";
import { bake } from "./bake";

const GROUND_DEPTH = -1000;
const FLOOR_DEPTH = -900;
const GRASS_KEY = "yard-grass";
const floorTextureKey = (kind: string) => `yard-floor-${kind}`;
/** Art of walls / fences / doors: client/public/assets/build/ (client/assets-src/tools/draw_build_tiles.py). */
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

/** Catalog thumbnail of a prop (build panel), or undefined for tiles drawn with code. */
export function propThumbnail(def: BuildTileDef): string | undefined {
  const decor = def.decor ? getDecorationDef(def.decor) : undefined;
  if (decor) return decor.views?.front ?? decor.image;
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

/** The grass is drawn with copies of one picture this wide and high (a multiple of the 96 px pattern). */
const GRASS_PX = 480;

/** Deterministic noise so the drawn textures look the same for everyone. */
function noise(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const darken = (color: number, k: number) => {
  const c = Phaser.Display.Color.IntegerToColor(color);
  return Phaser.Display.Color.GetColor(c.red * k, c.green * k, c.blue * k);
};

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

/**
 * The yard outside the shop: grass, the shop's front (with its door), and the host's buildings (tiles synced in
 * state.tiles, two layers per cell). Floors are drawn with code; walls, fences and doors are pixel-art pieces
 * picked by how they connect to their neighbours.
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
    this.makeTextures();
    // Pixel art: keep the pieces crisp when the canvas is scaled.
    for (const key of scene.textures.getTextureKeys()) {
      if (key.startsWith("build-")) scene.textures.get(key).setFilter(Phaser.Textures.FilterMode.NEAREST);
    }
    // Not one big TileSprite: that keeps a picture as large as the whole yard (27 MB, and wider than some phones allow).
    for (let y = OUTDOOR.y; y < OUTDOOR.y + OUTDOOR.height; y += GRASS_PX) {
      for (let x = OUTDOOR.x; x < OUTDOOR.x + OUTDOOR.width; x += GRASS_PX) scene.add.image(x, y, GRASS_KEY).setOrigin(0).setDepth(GROUND_DEPTH);
    }
    this.drawShopLot();
    this.drawShopFront();
    this.drawRestaurantLot();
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
      const img = this.scene.add.image(r.left, r.top, floorTextureKey(floor.kind)).setOrigin(0).setDepth(FLOOR_DEPTH);
      // Under a wall, the floor stops at the wall on the sides without floor next to it (nothing sticks out).
      if (structure && structure.shape !== "prop") {
        const a = (BUILD_TILE - WALL_THICKNESS) / 2;
        const b = (BUILD_TILE + WALL_THICKNESS) / 2;
        const x0 = floorAt(this.tiles, cx - 1, cy) ? 0 : a;
        const x1 = floorAt(this.tiles, cx + 1, cy) ? BUILD_TILE : b;
        const y0 = floorAt(this.tiles, cx, cy - 1) ? 0 : a;
        const y1 = floorAt(this.tiles, cx, cy + 1) ? BUILD_TILE : b;
        img.setCrop(x0, y0, x1 - x0, y1 - y0);
      }
      view.floor = img;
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

  // ---------------------------------------------------------------- Textures

  private makeTextures() {
    if (this.scene.textures.exists(GRASS_KEY)) return; // scene restarted: already made
    const g = this.scene.make.graphics({}, false);

    // Grass: soft green with a few darker / lighter tufts.
    // The 96 px pattern, repeated over the picture.
    for (let ty = 0; ty < GRASS_PX; ty += 96) {
      for (let tx = 0; tx < GRASS_PX; tx += 96) {
        const rnd = noise(7);
        g.fillStyle(0x93c56a).fillRect(tx, ty, 96, 96);
        for (let i = 0; i < 70; i++) {
          g.fillStyle(rnd() < 0.6 ? 0x84b65c : 0xa4d27b).fillRect(tx + Math.floor(rnd() * 96), ty + Math.floor(rnd() * 96), 2, 3 + Math.floor(rnd() * 3));
        }
        for (let i = 0; i < 3; i++) {
          g.fillStyle(0xfff3b0).fillCircle(tx + rnd() * 96, ty + rnd() * 96, 1.5);
        }
      }
    }
    g.generateTexture(GRASS_KEY, GRASS_PX, GRASS_PX);

    for (const def of BUILD_TILES) {
      if (def.shape !== "floor") continue;
      g.clear();
      this.drawFloor(g, def);
      g.generateTexture(floorTextureKey(def.kind), BUILD_TILE, BUILD_TILE);
    }
    g.destroy();
  }

  private drawFloor(g: Phaser.GameObjects.Graphics, def: BuildTileDef) {
    const T = BUILD_TILE;
    const rnd = noise(def.kind.length * 97 + def.price);
    g.fillStyle(def.color).fillRect(0, 0, T, T);
    if (def.kind === "floor_wood") {
      g.fillStyle(def.accent);
      for (let y = 9; y < T; y += 10) g.fillRect(0, y, T, 1);
      g.fillRect(14, 0, 1, 10).fillRect(30, 10, 1, 10).fillRect(8, 20, 1, 10).fillRect(24, 30, 1, 10);
    } else if (def.kind === "floor_stone") {
      g.fillStyle(def.accent).fillRect(0, 19, T, 2).fillRect(19, 0, 2, 20).fillRect(9, 20, 2, 20).fillRect(29, 20, 2, 20);
    } else if (def.kind === "floor_tile" || def.kind === "floor_pink") {
      g.fillStyle(def.accent).fillRect(0, 0, T / 2, T / 2).fillRect(T / 2, T / 2, T / 2, T / 2);
    } else {
      g.fillStyle(def.accent);
      for (let i = 0; i < 14; i++) g.fillRect(Math.floor(rnd() * T), Math.floor(rnd() * T), 2, 2);
    }
    g.lineStyle(1, darken(def.color, 0.85), 0.6).strokeRect(0.5, 0.5, T - 1, T - 1);
  }

  // ---------------------------------------------------------------- The shop, seen from outside

  /** Paved front yard of the shop (nothing can be built there) and a path towards the open land. */
  private drawShopLot() {
    const g = this.scene.add.graphics().setDepth(FLOOR_DEPTH - 10);
    const lot = SHOP_LOT;
    g.fillStyle(0xd9c3a0, 0.55).fillRoundedRect(lot.left + 6, SHOP_BUILDING.bottom - 10, lot.right - lot.left - 12, lot.bottom - SHOP_BUILDING.bottom, 14);
    g.fillStyle(0xcbb08a).fillRect(SHOP_DOOR_X - 28, SHOP_BUILDING.bottom, 56, lot.bottom - SHOP_BUILDING.bottom);
    g.lineStyle(2, 0xb0916a, 0.7).strokeRoundedRect(lot.left + 6, SHOP_BUILDING.bottom - 10, lot.right - lot.left - 12, lot.bottom - SHOP_BUILDING.bottom, 14);
    bake(g, "yard-shop-lot");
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
    const g = this.scene.add.graphics().setDepth(FLOOR_DEPTH - 10);
    const top = b.bottom - 10;
    const pathY = SHOP_LOT.bottom - 90;
    // Stone square in front of the door, then a path to the shop's lot.
    g.fillStyle(0xd8d2c4).fillRoundedRect(b.left - 20, top, b.right - b.left + 40, 150, 16);
    g.fillStyle(0xcbb08a).fillRect(b.right + 20, pathY, SHOP_LOT.left - b.right + 10, 56);
    g.lineStyle(1, 0xb5ad9c, 0.8);
    for (let x = b.left - 4; x < b.right + 20; x += 28) g.lineBetween(x, top + 6, x, top + 144);
    for (let y = top + 24; y < top + 150; y += 28) g.lineBetween(b.left - 16, y, b.right + 16, y);
    g.lineStyle(2, 0xa39a87, 0.8).strokeRoundedRect(b.left - 20, top, b.right - b.left + 40, 150, 16);
    bake(g, "yard-restaurant-lot");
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
    const w = b.right - b.left;
    const roofBottom = b.top + 96;
    const g = this.scene.add.graphics().setDepth(b.bottom);
    const door = RESTAURANT_DOOR_X;

    // Brick facade.
    g.fillStyle(0xb5654a).fillRect(b.left, roofBottom, w, b.bottom - roofBottom);
    g.lineStyle(1, 0x8d4a35, 0.7);
    for (let y = roofBottom + 12, row = 0; y < b.bottom - 12; y += 12, row++) {
      g.lineBetween(b.left, y, b.right, y);
      for (let x = b.left + (row % 2) * 16; x < b.right; x += 32) g.lineBetween(x, y, x, y + 12);
    }
    g.fillStyle(0x5b3a29).fillRect(b.left, b.bottom - 12, w, 12);

    // Dark slate roof with a cream trim.
    g.fillStyle(0x3f4a52).fillRect(b.left - 16, b.top, w + 32, roofBottom - b.top);
    g.fillStyle(0x2f383f);
    for (let y = b.top + 14; y < roofBottom; y += 14) g.fillRect(b.left - 16, y, w + 32, 3);
    g.fillStyle(0xf1e6d6).fillRect(b.left - 16, roofBottom - 6, w + 32, 6);

    // Green awning.
    for (let x = b.left - 6, i = 0; x < b.right + 6; x += 20, i++) {
      g.fillStyle(i % 2 ? 0xfdf6ec : 0x2a9d8f).fillRect(x, roofBottom, 20, 22);
      g.fillStyle(i % 2 ? 0xfdf6ec : 0x2a9d8f).fillCircle(x + 10, roofBottom + 22, 10);
    }

    // Big windows with warm light and diners' silhouettes, on both sides of the door.
    for (const wx of [b.left + 110, b.right - 110]) {
      g.fillStyle(0x5b3a29).fillRect(wx - 80, b.top + 140, 160, 92);
      g.fillStyle(0xffe8b0).fillRect(wx - 74, b.top + 146, 148, 80);
      g.fillStyle(0xf4c983).fillRect(wx - 74, b.top + 196, 148, 30);
      g.fillStyle(0xd4a373).fillCircle(wx - 34, b.top + 186, 8).fillCircle(wx + 30, b.top + 188, 8);
      g.fillStyle(0xffffff, 0.45).fillTriangle(wx - 74, b.top + 146, wx - 40, b.top + 146, wx - 74, b.top + 186);
      g.fillStyle(0x5b3a29).fillRect(wx - 2, b.top + 146, 4, 80).fillRect(wx - 74, b.top + 184, 148, 4);
      // Flower box.
      g.fillStyle(0x8d5a3b).fillRect(wx - 82, b.top + 230, 164, 10);
      for (let fx = wx - 74; fx < wx + 80; fx += 14) g.fillStyle(fx % 28 ? 0xe76f51 : 0xffd166).fillCircle(fx, b.top + 228, 5);
    }

    // Double door (open, warm light inside) and a doormat in front of it.
    const doorTop = b.bottom - 104;
    g.fillStyle(0x3d2c29).fillRect(door - 40, doorTop - 8, 80, 112);
    g.fillStyle(0xffe8b0).fillRect(door - 34, doorTop, 68, 104);
    g.fillStyle(0x6d4c41).fillRect(door - 34, doorTop, 14, 104).fillRect(door + 20, doorTop, 14, 104);
    g.fillStyle(0xffd166).fillCircle(door - 24, doorTop + 56, 2).fillCircle(door + 24, doorTop + 56, 2);
    const mat = RESTAURANT_ENTER_ZONE;
    this.scene.add
      .rectangle((mat.left + mat.right) / 2, (mat.top + mat.bottom) / 2 + 2, mat.right - mat.left, mat.bottom - mat.top - 4, 0x2a9d8f)
      .setStrokeStyle(2, 0x1f6f66)
      .setDepth(FLOOR_DEPTH + 2);

    // Sign on the roof.
    g.fillStyle(0x3d2c29).fillRoundedRect(door - 120, b.top + 22, 240, 46, 10);
    g.lineStyle(3, 0xd4a373).strokeRoundedRect(door - 120, b.top + 22, 240, 46, 10);
    bake(g, "yard-restaurant-front");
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

  /** A wooden arch gate to the fishing pond (code art; the real artwork arrives later). */
  private drawPondFront() {
    const b = POND_BUILDING;
    const g = this.scene.add.graphics().setDepth(b.bottom);
    const door = POND_DOOR_X;
    const w = b.right - b.left;

    // A little pond in front of the gate, so the gate says what's inside.
    const pondCy = b.bottom + 84;
    g.fillStyle(0x4fa3d1).fillEllipse(door, pondCy, 300, 64);
    g.fillStyle(0x1b4965, 0.35).fillEllipse(door, pondCy + 10, 240, 40);
    g.lineStyle(2, 0x93c56a).strokeEllipse(door, pondCy, 304, 68);
    g.lineStyle(1, 0xffffff, 0.35).strokeEllipse(door - 60, pondCy - 6, 60, 10).strokeEllipse(door + 70, pondCy + 8, 44, 8);

    // Two wooden posts and a beam on top: an open arch you can see through.
    const postW = 26;
    const beamTop = b.top + 34;
    for (const px of [b.left + 34, b.right - 34 - postW]) {
      g.fillStyle(0x6d4c41).fillRect(px, beamTop, postW, b.bottom - beamTop);
      g.fillStyle(0x8d5a3b).fillRect(px, beamTop, postW, 10).fillRect(px, b.bottom - 10, postW, 10);
      g.lineStyle(2, 0x4a332a, 0.6).strokeRect(px, beamTop, postW, b.bottom - beamTop);
    }
    g.fillStyle(0x8d5a3b).fillRect(b.left + 20, b.top + 8, w - 40, beamTop - b.top - 8);
    g.fillStyle(0x6d4c41);
    for (let x = b.left + 20; x < b.right - 20; x += 24) g.fillRect(x, b.top + 8, 3, beamTop - b.top - 8);
    g.lineStyle(2, 0x4a332a, 0.6).strokeRect(b.left + 20, b.top + 8, w - 40, beamTop - b.top - 8);

    // Sign hanging from the beam.
    g.fillStyle(0x3d2c29).fillRoundedRect(door - 120, b.top + 34, 240, 42, 10);
    g.lineStyle(3, 0xd4a373).strokeRoundedRect(door - 120, b.top + 34, 240, 42, 10);
    bake(g, "yard-pond-front");
    this.sized(
      22,
      this.scene.add
        .text(door, b.top + 55, "🎣 Khu câu cá", { fontFamily: "sans-serif", fontSize: "22px", fontStyle: "bold", color: "#fdf6ec" })
        .setOrigin(0.5)
        .setDepth(b.bottom + 1),
    );

    // Doormat in front of the gate.
    const mat = POND_ENTER_ZONE;
    this.scene.add
      .rectangle((mat.left + mat.right) / 2, (mat.top + mat.bottom) / 2 + 2, mat.right - mat.left, mat.bottom - mat.top - 4, 0x457b9d)
      .setStrokeStyle(2, 0x2c5a77)
      .setDepth(FLOOR_DEPTH + 2);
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
        .setDepth(FLOOR_DEPTH + 3),
    );

    // Signpost on the restaurant's side pointing to the pond.
    this.sized(
      15,
      this.scene.add
        .text(b.right + 24, b.bottom - 60, "⬅ 🎣 Khu câu cá", {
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

    // Lanterns hanging from the posts.
    for (const px of [b.left + 47, b.right - 47] as const) {
      if (!this.scene.textures.exists("decor-lantern_lit")) continue;
      const img = this.scene.add.image(px, beamTop + 30, "decor-lantern_lit").setOrigin(0.5, 0);
      img.setScale(40 / img.height).setDepth(b.bottom + 6);
    }
  }

  // ---------------------------------------------------------------- The garden's gate, right end of the street

  /** A wooden arch gate to the vegetable garden, opposite the pond's gate (code art). */
  private drawFarmFront() {
    const b = FARM_GATE;
    const g = this.scene.add.graphics().setDepth(b.bottom);
    const door = FARM_GATE_DOOR_X;
    const w = b.right - b.left;

    // A little veg bed in front of the gate (below the arrival spawn), so the gate says what's inside.
    const bedCy = b.bottom + 110;
    g.fillStyle(0x6d4c41).fillRoundedRect(door - 110, bedCy - 22, 220, 44, 10);
    g.fillStyle(0x7d5641).fillRect(door - 102, bedCy - 14, 204, 28);
    g.lineStyle(2, 0x3d2c29, 0.6).strokeRoundedRect(door - 110, bedCy - 22, 220, 44, 10);
    for (const [x, plant] of [
      [door - 62, "🥬"],
      [door, "🥕"],
      [door + 62, "🥬"],
    ] as const) {
      this.scene.add.text(x, bedCy, plant, { fontSize: "18px" }).setOrigin(0.5).setDepth(b.bottom + 1);
    }

    // Two wooden posts and a beam on top: an open arch you can see through.
    const postW = 22;
    const beamTop = b.top + 34;
    for (const px of [b.left + 26, b.right - 26 - postW]) {
      g.fillStyle(0x6d4c41).fillRect(px, beamTop, postW, b.bottom - beamTop);
      g.fillStyle(0x8d5a3b).fillRect(px, beamTop, postW, 10).fillRect(px, b.bottom - 10, postW, 10);
      g.lineStyle(2, 0x4a332a, 0.6).strokeRect(px, beamTop, postW, b.bottom - beamTop);
    }
    g.fillStyle(0x8d5a3b).fillRect(b.left + 12, b.top + 8, w - 24, beamTop - b.top - 8);
    g.fillStyle(0x6d4c41);
    for (let x = b.left + 12; x < b.right - 12; x += 22) g.fillRect(x, b.top + 8, 3, beamTop - b.top - 8);
    g.lineStyle(2, 0x4a332a, 0.6).strokeRect(b.left + 12, b.top + 8, w - 24, beamTop - b.top - 8);

    // Sign hanging from the beam (smaller than the pond's: this gate is narrower).
    g.fillStyle(0x3d2c29).fillRoundedRect(door - 92, b.top + 34, 184, 40, 10);
    g.lineStyle(3, 0xd4a373).strokeRoundedRect(door - 92, b.top + 34, 184, 40, 10);
    this.sized(
      18,
      this.scene.add
        .text(door, b.top + 54, "🥕 Vườn rau", { fontFamily: "sans-serif", fontSize: "18px", fontStyle: "bold", color: "#fdf6ec" })
        .setOrigin(0.5)
        .setDepth(b.bottom + 1),
    );

    // Doormat in front of the gate.
    const mat = FARM_ENTER_ZONE;
    this.scene.add
      .rectangle((mat.left + mat.right) / 2, (mat.top + mat.bottom) / 2 + 2, mat.right - mat.left, mat.bottom - mat.top - 4, 0x6a994e)
      .setStrokeStyle(2, 0x386641)
      .setDepth(FLOOR_DEPTH + 2);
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

    // Potted veggies by the posts.
    for (const [px, plant] of [
      [b.left + 40, "🥬"],
      [b.right - 40, "🥕"],
    ] as const) {
      g.fillStyle(0xb5654a).fillRoundedRect(px - 9, b.bottom - 14, 18, 14, 3);
      this.scene.add.text(px, b.bottom - 16, plant, { fontSize: "14px" }).setOrigin(0.5).setDepth(b.bottom + 2);
    }
    bake(g, "yard-farm-front");
  }

  private drawShopFront() {
    const b = SHOP_BUILDING;
    const w = b.right - b.left;
    const roofBottom = b.top + 90;
    const g = this.scene.add.graphics().setDepth(b.bottom);

    // Facade: cream wallpaper stripes, like the inside.
    g.fillStyle(0xf6e7d2).fillRect(b.left, roofBottom, w, b.bottom - roofBottom);
    g.fillStyle(0xefdcc2);
    for (let x = b.left + 10; x < b.right; x += 34) g.fillRect(x, roofBottom, 14, b.bottom - roofBottom);
    g.fillStyle(0x9c7457).fillRect(b.left, b.bottom - 12, w, 12);

    // Roof: overlapping clay tiles, slightly wider than the walls.
    g.fillStyle(0xb5543c).fillRect(b.left - 14, b.top, w + 28, roofBottom - b.top);
    g.fillStyle(0x9a4432);
    for (let y = b.top + 14; y < roofBottom; y += 14) g.fillRect(b.left - 14, y, w + 28, 3);
    g.fillStyle(0xd9826b).fillRect(b.left - 14, b.top, w + 28, 6);

    // Striped awning under the roof.
    const awningTop = roofBottom;
    for (let x = b.left - 6, i = 0; x < b.right + 6; x += 20, i++) {
      g.fillStyle(i % 2 ? 0xfdf6ec : 0xe76f51).fillRect(x, awningTop, 20, 22);
      g.fillStyle(i % 2 ? 0xfdf6ec : 0xe76f51).fillCircle(x + 10, awningTop + 22, 10);
    }

    // Windows on both sides of the door.
    for (const wx of [b.left + 70, b.right - 70]) {
      g.fillStyle(0x9c7457).fillRect(wx - 44, b.top + 135, 88, 72);
      g.fillStyle(0xbfe6f7).fillRect(wx - 38, b.top + 141, 76, 60);
      g.fillStyle(0xffffff, 0.5).fillTriangle(wx - 38, b.top + 141, wx - 10, b.top + 141, wx - 38, b.top + 175);
      g.fillStyle(0x9c7457).fillRect(wx - 2, b.top + 141, 4, 60).fillRect(wx - 38, b.top + 169, 76, 4);
      g.fillStyle(0xe76f51).fillRect(wx - 46, b.top + 205, 92, 8);
    }

    // Door (open, warm light inside) and a doormat in front of it.
    const doorTop = b.bottom - 96;
    g.fillStyle(0x6d4c41).fillRect(SHOP_DOOR_X - 32, doorTop - 6, 64, 102);
    g.fillStyle(0xffe8b0).fillRect(SHOP_DOOR_X - 26, doorTop, 52, 96);
    g.fillStyle(0x8d5a3b).fillRect(SHOP_DOOR_X - 26, doorTop, 14, 96);
    g.fillStyle(0xffd166).fillCircle(SHOP_DOOR_X - 16, doorTop + 52, 2);
    const mat = SHOP_ENTER_ZONE;
    this.scene.add
      .rectangle((mat.left + mat.right) / 2, (mat.top + mat.bottom) / 2 + 2, mat.right - mat.left, mat.bottom - mat.top - 4, 0xe76f51)
      .setStrokeStyle(2, 0x9a4432)
      .setDepth(FLOOR_DEPTH + 2);

    // Sign on the roof.
    g.fillStyle(0x3d2c29).fillRoundedRect(SHOP_DOOR_X - 90, b.top + 22, 180, 40, 8);
    bake(g, "yard-shop-front");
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
}
