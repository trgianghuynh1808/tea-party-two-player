// Decorations (furniture): catalog + placement rules shared by server (validation) and client (drag preview).

import type { PlacedHouse } from "./houses";
import type { FarmSave } from "./farm";
import type { ProgressSave } from "./progression";
import type { EventGiftClaims, EventId } from "./events";
import { NOEL_ACTIVE, hasNoelPart, type GiftBoxDay } from "./noelExtras";
import { scaled } from "./pricing";
import { PET_ATLAS, PET_ROAM_RADIUS, PET_SPEED, atlasPet, type PetDef } from "./pets";


export type DecorationLayer =
  /** Lies on the floor (rugs): other furniture can be placed on top of it. */
  | "floor"
  /** Regular furniture: cannot overlap other furniture. */
  | "object"
  /** Hangs on the back wall (paintings, posters): only overlaps-checked against other wall pieces. */
  | "wall";

export interface DecorationDef {
  kind: string;
  label: string;
  price: number;
  /** Fallback colour/shape (catalog swatch when there is no image, or the drawn shape). */
  color: number;
  shape: "rect" | "circle";
  /**
   * Floor footprint in world px: used for placement rules and overlap checks.
   * Wall pieces: the size of the artwork on the wall.
   */
  width: number;
  height: number;
  layer: DecorationLayer;
  /** Artwork under client/public/ (e.g. "assets/decor/stool.png"). */
  image?: string;
  /**
   * On-screen height of the artwork; it stands on the footprint (bottom-aligned) and may rise above it,
   * like furniture seen from the front. Floor items (rugs) ignore this and fill the footprint.
   */
  imageHeight?: number;
  /** How it can be turned in decorate mode (default "none"). */
  rotation?: DecorationRotation;
  /** For rotation "views": artwork per facing, used instead of `image`. */
  views?: Record<DecorationView, string>;
  /** Catalog group shown in the decorate panel (set by inCategory). */
  category?: DecorationCategory;
  /** Small looping animation drawn with the piece (client only). "breeze" = cool air from an air conditioner. */
  effect?: "breeze";
  /**
   * Furniture with a job: customers sit on seats, and drinks are served at tables during shifts
   * (a seat is only used when a table stands next to it, see seatTableMap in seating.ts); players lie down in beds.
   */
  role?: "seat" | "table" | "bed";
  /** Seat only players use: customers never pick it (seatTableMap skips it). */
  playerOnly?: boolean;
  /**
   * Seats that hold several people (bath tub): one sitting point per person, as an offset from the
   * usual `sit` point. Slot 0 is the first free place. No `seatSlots` = a single place at `sit`.
   */
  seatSlots?: { dx: number; dy: number }[];
  /** Seats: share of the sitter's body drawn from the top (default 0.7); the bath tubs show about 75%. */
  sitVisibleShare?: number;
  /**
   * Seats: how many px a sitter with a sit sheet is drawn above the sitting point, so they sit on the seat surface
   * instead of the floor in front of it. Default `SIT_LIFT_RATIO` of the artwork height (see seatSitLift); the bath tubs use 14.
   */
  sitLift?: number;
  /** Retired pieces are no longer sold (hidden from the Decorate and Build palettes) but saved ones still draw. */
  retired?: boolean;
  /** Smaller footprint the piece had before: saves are restored with it, so a piece that grew is never pushed away or dropped. */
  savedSize?: { width: number; height: number };
  /** Seasonal piece: only sold while this event runs (see eventSaleOpen). Placed ones stay and can be moved and sold any time. */
  event?: EventId;
  /** Pet decorations: the artwork it runs around with (T1, see pets.ts); `image` is the idle picture on the spot. */
  pet?: PetDef;
  /** Beds: where the sleeper's head goes, as a fraction of the artwork (0..1 from its top-left, as drawn). */
  pillow?: { x: number; y: number };
  /** Beds with per-facing artwork: the pillow point of each view instead of the single `pillow`. */
  pillows?: Record<DecorationView, { x: number; y: number }>;
}

/**
 * How a piece turns (rotation index 0..3, one press of R = next index):
 * - none:  one front-facing artwork (or flat top-down art) — can't turn, always 0.
 * - views: separate artwork per facing: 0 front, 1 left, 2 back, 3 right (see VIEW_ORDER); the footprint swaps width/height on 1 and 3.
 * A "views" piece only turns when every facing of VIEW_ORDER has artwork (see hasFullViews).
 */
export type DecorationRotation = "none" | "views";
export type DecorationView = "front" | "left" | "back" | "right";
export const VIEW_ORDER: readonly DecorationView[] = ["front", "left", "back", "right"];

/** A "views" piece only turns when every facing of VIEW_ORDER has artwork. */
export function hasFullViews(def: DecorationDef): boolean {
  return VIEW_ORDER.every((view) => def.views?.[view] !== undefined);
}

export function rotationCount(def: DecorationDef): number {
  return def.rotation === "views" && hasFullViews(def) ? 4 : 1;
}

/** Clamp untrusted input (client messages, old saves) to a rotation this piece supports. */
export function normalizeRotation(def: DecorationDef, rotation: unknown): number {
  const r = Number(rotation);
  return Number.isInteger(r) && r >= 0 && r < rotationCount(def) ? r : 0;
}

/** Floor footprint for a rotation: 4-view furniture turned a quarter (1, 3) swaps width and height. */
export function footprintOf(def: DecorationDef, rotation = 0): { width: number; height: number } {
  return def.rotation === "views" && hasFullViews(def) && rotation % 2 === 1
    ? { width: def.height, height: def.width }
    : { width: def.width, height: def.height };
}

/** Two soaking places side by side in a bath tub (94 wide): 44 px apart. */
const TUB_SLOTS: { dx: number; dy: number }[] = [{ dx: -22, dy: 0 }, { dx: 22, dy: 0 }];

const decor = (
  kind: string,
  label: string,
  price: number,
  image: string,
  width: number,
  height: number,
  imageHeight: number,
  color = 0x8d6e63,
  rotation: DecorationRotation = "none",
): DecorationDef => ({
  kind,
  label,
  price: scaled(price),
  color,
  shape: "rect",
  width,
  height,
  layer: "object",
  image: `assets/decor/${image}.png`,
  imageHeight,
  rotation,
});

/** A pet and its home, one piece as big as Pochi's cage. It used to be the pet alone, hence `savedSize`. */
const petWithHome = (kind: string, label: string, price: number, color: number): DecorationDef => ({
  ...decor(kind, label, price, `pets/${kind}`, 44, 30, PET_ATLAS.homeHeight, color),
  savedSize: { width: 28, height: 16 },
});

/** Rugs fill their footprint, so give it the artwork's aspect ratio. */
const rug = (kind: string, label: string, price: number, image: string, color: number, width = 120, height = 80): DecorationDef => ({
  kind,
  label,
  price: scaled(price),
  color,
  shape: "rect",
  width,
  height,
  layer: "floor",
  image: `assets/decor/${image}.png`,
});

/** A bed players can lie in (Space next to it): head at (x, y), fractions of the artwork. */
const bed = (def: DecorationDef, x: number, y: number): DecorationDef => ({ ...def, role: "bed", pillow: { x, y } });

/** A serving table: customers are served at it during shifts. */
const table = (def: DecorationDef): DecorationDef => ({ ...def, role: "table" });

/** Artwork per facing of 4-view furniture, cut into a decor subfolder by an art tool
 * (views/ by build_furniture_views.py, kitchen/ by cut_kitchen.py). */
const viewsOf = (kind: string, dir = "views"): Record<DecorationView, string> => ({
  front: `assets/decor/${dir}/${kind}_front.png`,
  left: `assets/decor/${dir}/${kind}_left.png`,
  back: `assets/decor/${dir}/${kind}_back.png`,
  right: `assets/decor/${dir}/${kind}_right.png`,
});

/** 4-view furniture: the front artwork doubles as the catalog thumbnail (`image`). */
const viewsDecor = (
  kind: string,
  label: string,
  price: number,
  width: number,
  height: number,
  imageHeight: number,
  color = 0x8d6e63,
  dir = "views",
): DecorationDef => ({ ...decor(kind, label, price, `${dir}/${kind}_front`, width, height, imageHeight, color, "views"), views: viewsOf(kind, dir) });

/** A 4-view bed: the pillow follows the current facing; `pillow` keeps the front view for readers of `def.pillow`. */
const viewsBed = (def: DecorationDef, pillows: Record<DecorationView, { x: number; y: number }>): DecorationDef => ({
  ...def,
  role: "bed",
  pillow: pillows.front,
  pillows,
});

/** Catalog groups, in display order (decorate panel sections). */
export const DECORATION_CATEGORIES = [
  { id: "plants", title: "🌿 Cây cảnh" },
  // Second, not first: the first group is the one opened by default, and this one hides when the event is off.
  { id: "noel", title: "🎄 Noel" },
  { id: "seating", title: "🪑 Bàn ghế" },
  { id: "living", title: "🛋️ Phòng khách" },
  { id: "bedroom", title: "🛏️ Nội thất" },
  { id: "lighting", title: "🏮 Đèn" },
  { id: "rugs", title: "🧶 Thảm" },
  { id: "art", title: "🖼️ Tranh & khung ảnh" },
  { id: "appliances", title: "❄️ Thiết bị" },
  { id: "bathroom", title: "🛁 Phòng tắm" },
  { id: "kitchen", title: "🍳 Nhà bếp" },
  { id: "pets", title: "🐱 Thú cưng" },
] as const;
export type DecorationCategory = (typeof DECORATION_CATEGORIES)[number]["id"];

const inCategory = (category: DecorationCategory, defs: DecorationDef[]): DecorationDef[] => defs.map((d) => ({ ...d, category }));

/** Christmas pieces: only sold while the Noel event runs. */
const noelOnly = (defs: DecorationDef[]): DecorationDef[] => defs.map((d) => ({ ...d, event: "noel" }));

/** Wall art fills its box on the wall (width/height = on-screen size, keep the artwork's aspect ratio). */
const wallArt = (kind: string, label: string, price: number, image: string, width: number, height: number, color = 0xd4a373): DecorationDef => ({
  kind,
  label,
  price: scaled(price),
  color,
  shape: "rect",
  width,
  height,
  layer: "wall",
  // Cut from the sheets in client/assets-src/sheets/ (slice_sheet.py, names in <sheet>.names.json).
  // `image` may include a folder (e.g. "bathroom/mirror"): then it is used as-is under assets/decor/.
  image: `assets/decor/${image.includes("/") ? image : `wall/${image}`}.png`,
});

// Kinds are saved in shop files: keep existing ones (plant, lamp, chair, table, rug) when changing the catalog.
export const DECORATION_CATALOG: DecorationDef[] = [
  ...inCategory("plants", [
    decor("plant", "Chậu dương xỉ", 50, "fern_medium", 30, 28, 44, 0x2a9d8f),
    decor("fern_large", "Dương xỉ lớn", 80, "fern_large", 46, 36, 58, 0x2a9d8f),
    decor("succulent", "Sen đá", 45, "succulent_1", 28, 26, 40, 0x457b9d),
    decor("succulent_large", "Sen đá lớn", 55, "succulent_5", 30, 28, 46, 0x457b9d),
    // Plants cut from client/assets-src/sheets/plants-sheet-1.png (footprint = the pot; foliage rises above it).
    decor("bonsai_red", "Cây cảnh lá đỏ", 55, "plants/bonsai_red", 26, 22, 46, 0xe76f51),
    decor("fern_paw_stand", "Dương xỉ kệ chân mèo", 70, "plants/fern_paw_stand", 34, 24, 46, 0x2a9d8f),
    decor("plant_diamond_pot", "Cây chậu hoa văn", 50, "plants/plant_diamond_pot", 26, 22, 46, 0x2a9d8f),
    decor("cactus_flower", "Xương rồng ra hoa", 55, "plants/cactus_flower", 26, 22, 52, 0x7cb342),
    decor("snake_plant_ball", "Lưỡi hổ chậu bóng", 80, "plants/snake_plant_ball", 30, 24, 70, 0xf4a261),
    decor("plant_tall_stand", "Cây kệ chân cao", 90, "plants/plant_tall_stand", 30, 22, 80, 0xe9c46a),
    decor("fiddle_leaf", "Cây bàng Singapore", 110, "plants/fiddle_leaf", 32, 26, 84, 0x2a9d8f),
    decor("cactus_tall", "Xương rồng cao", 100, "plants/cactus_tall", 30, 24, 92, 0x2a9d8f),
    decor("banana_plant", "Cây chuối cảnh", 120, "plants/banana_plant", 30, 24, 96, 0x7cb342),
    // Cut from the bedroom scenes by client/assets-src/tools/cut_bedroom.py.
    // Hanging plants (plants-sheet-1.png): hang on the wall.
    wallArt("hanging_fern", "Dương xỉ treo", 70, "hanging_fern", 71, 92, 0x2a9d8f),
    wallArt("hanging_pothos", "Trầu bà treo", 65, "hanging_pothos", 44, 96, 0x2a9d8f),
    decor("plant_snake_grey", "Lưỡi hổ chậu xám", 70, "furniture/plant_snake_grey", 20, 16, 48, 0x4a8a3a), // T125, cut_cream_set.py
  ]),
  // Christmas set (T28), drawn by client/assets-src/noel-extras/draw_noel_furniture.py at one art pixel = one world
  // pixel: imageHeight (rug / wall art: width and height) is the artwork's own size, so it stays crisp.
  ...inCategory(
    "noel",
    noelOnly([
      decor("noel_tree_small", "Cây thông Noel nhỏ", 120, "noel/tree_small", 30, 22, 91, 0x23754a),
      decor("noel_tree_large", "Cây thông Noel lớn", 250, "noel/tree_large", 68, 30, 149, 0x23754a),
      decor("noel_fireplace", "Lò sưởi Noel", 200, "noel/fireplace", 90, 26, 107, 0xb5523c),
      decor("noel_snowman", "Người tuyết", 90, "noel/snowman", 46, 24, 100, 0xdbe6f3),
      decor("noel_gifts", "Chồng quà Noel", 60, "noel/gifts", 76, 24, 66, 0xc92f35),
      { ...decor("noel_reindeer_chair", "Ghế tuần lộc", 100, "noel/reindeer_chair", 52, 26, 93, 0x955a36), role: "seat" },
      wallArt("noel_wreath", "Vòng nguyệt quế", 70, "noel/wreath", 67, 75, 0x23754a),
      wallArt("noel_stockings", "Tất Noel treo", 80, "noel/stockings", 100, 57, 0xc92f35),
      wallArt("noel_lights", "Dây đèn Noel", 90, "noel/lights", 184, 41, 0xf0b02f),
      rug("noel_rug", "Thảm Noel", 130, "noel/rug", 0xc92f35, 176, 69),
    ]),
  ),
  ...inCategory("seating", [
    {
      ...decor("chair", "Ghế mây", 40, "woven_chair_front", 30, 26, 58, 0xa1887f, "views"),
      // Built by client/assets-src/tools/build_chair_views.py from the 4-view sheet.
      views: {
        front: "assets/decor/woven_chair_front.png",
        left: "assets/decor/woven_chair_left.png",
        back: "assets/decor/woven_chair_back.png",
        right: "assets/decor/woven_chair_right.png",
      },
      role: "seat",
    },
    { ...decor("stool", "Đôn gỗ", 35, "stool", 28, 24, 40, 0xa1887f), role: "seat" },
    // Built by client/assets-src/tools/build_table_view.py (front view only: the table is round, so it doesn't turn).
    table(decor("table", "Bàn khách", 90, "wicker_table", 44, 26, 48, 0x8d6e63)),
    // 4-view furniture from client/assets-src/sheets/views/ (build_furniture_views.py).
    { ...viewsDecor("sofa_lilac", "Sofa tím oải hương", 160, 88, 36, 44, 0xb9a3d6), role: "seat" },
    table(viewsDecor("dining_table", "Bàn ăn trái cây", 110, 70, 40, 60)),
    // Cut from the req-5 white sheet (client/assets-src/sheets/seating-sheet-2.jpg) by cut_seating.py.
    { ...decor("chair_pink", "Ghế hồng", 40, "furniture/chair_pink", 22, 20, 46), role: "seat" },
    { ...decor("chair_ladder", "Ghế thang trắng", 40, "furniture/chair_ladder", 22, 20, 42), role: "seat" },
    // T33: dining_table_pink + bench_white from the req-3 pink kitchen scene (cut_bedroom.py),
    // table_gingham + chair_farm + bench_farm from the req-2 farm sheet (cut_farm.py).
    // The cloth and posts are drawn wider than the footprint on purpose; 67 fits the artwork down to the post feet.
    decor("dining_table_pink", "Bàn ăn khăn sọc hồng", 120, "furniture/dining_table_pink", 60, 30, 67),
    { ...decor("bench_white", "Ghế dài trắng", 60, "furniture/bench_white", 56, 20, 23), role: "seat" },
    decor("table_gingham", "Bàn khăn caro", 90, "furniture/table_gingham", 44, 26, 62),
    { ...decor("chair_farm", "Ghế gỗ nông trại", 40, "furniture/chair_farm", 22, 20, 46), role: "seat" },
    { ...decor("bench_farm", "Ghế băng gỗ", 50, "furniture/bench_farm", 40, 20, 30), role: "seat" },
    // Cream + pale-blue set (T125), cut by client/assets-src/tools/cut_cream_set.py.
    table(decor("cream_dining_table", "Bàn ăn gỗ sáng", 100, "furniture/cream_dining_table", 58, 30, 56, 0xd9b98a)),
    { ...decor("cream_chair", "Ghế gỗ lưng thang", 40, "furniture/cream_chair", 26, 20, 54, 0xd9b98a), role: "seat" },
  ]),
  ...inCategory("living", [
    // Living room set: cabinet_glass cut from the req-1 living room scene by
    // cut_bedroom.py, the rest from the req-5 white sheet by cut_seating.py — one
    // front-facing artwork each (rotation "none").
    decor("cabinet_glass", "Tủ kính hai cánh", 140, "furniture/cabinet_glass", 62, 24, 90),
    { ...decor("armchair_green", "Ghế bành xanh lá", 80, "furniture/armchair_green", 40, 28, 52), role: "seat" },
    { ...decor("sofa_leather", "Sofa da ba chỗ", 200, "furniture/sofa_leather", 84, 28, 52), role: "seat" },
    { ...decor("recliner_green", "Ghế thư giãn xanh lá", 110, "furniture/recliner_green", 36, 28, 60), role: "seat" },
    { ...decor("armchair_orange", "Ghế bành cam", 85, "furniture/armchair_orange", 40, 26, 46), role: "seat" },
    { ...decor("sofa_sky", "Sofa xanh trời", 150, "furniture/sofa_sky", 62, 28, 48), role: "seat" },
    { ...decor("sofa_cream", "Sofa kem", 160, "furniture/sofa_cream", 66, 28, 48), role: "seat" },
    // T33: the cowhide set + hutch from the req-2 farm sheet (cut_farm.py).
    { ...decor("sofa_cow", "Sofa da bò", 200, "furniture/sofa_cow", 84, 28, 60), role: "seat" },
    { ...decor("armchair_cow", "Ghế bành da bò", 90, "furniture/armchair_cow", 40, 28, 56), role: "seat" },
    decor("hutch_farm", "Tủ trưng bày gỗ", 130, "furniture/hutch_farm", 48, 24, 80),
    // Cream + pale-blue set (T125), cut by client/assets-src/tools/cut_cream_set.py.
    { ...decor("cream_sofa", "Sofa kem gối xanh", 170, "furniture/cream_sofa", 86, 28, 49, 0xe8dcc4), role: "seat" },
    { ...decor("cream_armchair", "Ghế bành kem", 90, "furniture/cream_armchair", 44, 26, 49, 0xe8dcc4), role: "seat" },
    decor("cream_coffee_table", "Bàn trà gỗ", 80, "furniture/cream_coffee_table", 42, 24, 34, 0xd9b98a),
    decor("cream_coat_rack", "Cây treo mũ", 60, "furniture/cream_coat_rack", 22, 14, 69, 0xe8dcc4),
  ]),
  ...inCategory("bedroom", [
    // Cut from client/assets-src/sheets/bedroom-original.png by client/assets-src/tools/cut_bedroom.py.
    bed(decor("bed_red", "Giường chăn đỏ", 150, "bedroom/bed", 44, 56, 91, 0xb4202a), 0.5, 0.3),
    decor("nightstand_lamp", "Tủ đầu giường có đèn", 90, "bedroom/nightstand_lamp", 50, 26, 84, 0xb07a66),
    decor("desk_book", "Bàn học có sách", 100, "bedroom/desk_book", 60, 26, 65, 0xb07a66),
    decor("wardrobe", "Tủ quần áo", 140, "bedroom/wardrobe", 54, 26, 86, 0x8a4b3d),
    // bedroom-2-original.png
    decor("grandfather_clock", "Đồng hồ quả lắc", 130, "bedroom/grandfather_clock", 40, 20, 90, 0x7a4a2a),
    decor("chest", "Rương gỗ", 60, "bedroom/chest", 46, 24, 44, 0xa0673a),
    decor("stove", "Lò sưởi gang", 110, "bedroom/stove", 44, 24, 60, 0x555a66),
    // bedroom-3-original.png
    decor("desk_typewriter", "Bàn máy đánh chữ", 120, "bedroom/desk_typewriter", 104, 26, 64, 0x8a3e1c),
    decor("nightstand_teal_lamp", "Tủ đầu giường đèn xanh", 90, "bedroom/nightstand_teal_lamp", 58, 24, 64, 0x8a3e1c),
    bed(decor("bed_red_2", "Giường chăn đỏ thẫm", 150, "bedroom/bed_red_2", 50, 70, 100, 0xa82410), 0.5, 0.22),
    decor("chest_small", "Rương nhỏ", 35, "bedroom/chest_small", 30, 20, 32, 0x7a3a1e),
    decor("music_stand", "Giá nhạc", 45, "bedroom/music_stand", 24, 14, 52, 0x10241e),
    // Cut from client/assets-src/sheets/furniture/ by client/assets-src/tools/cut_furniture.py (front-facing pieces only).
    decor("globe", "Quả địa cầu", 80, "furniture/globe", 26, 22, 60),
    // 4-view furniture from client/assets-src/sheets/views/ (build_furniture_views.py).
    viewsDecor("nightstand_clock", "Tủ đầu giường đồng hồ", 95, 40, 24, 60),
    viewsDecor("bookshelf", "Kệ sách", 130, 70, 22, 96),
    viewsBed(viewsDecor("bed_plaid", "Giường đôi caro", 170, 66, 56, 66, 0xd98e7c), {
      front: { x: 0.5, y: 0.25 },
      left: { x: 0.87, y: 0.3 },
      back: { x: 0.5, y: 0.3 },
      right: { x: 0.13, y: 0.3 },
    }),
    viewsDecor("tv_stand", "Kệ tivi", 140, 64, 22, 74),
    viewsDecor("wardrobe_open", "Tủ quần áo hai cánh", 150, 60, 24, 104),
    viewsDecor("desk_pc", "Bàn làm việc máy tính", 130, 74, 34, 68),
    // T33: cut from the req-2 farm sheet by cut_farm.py — one front-facing artwork each.
    decor("wardrobe_farm", "Tủ quần áo gỗ", 140, "furniture/wardrobe_farm", 54, 24, 86),
    decor("dresser_farm", "Tủ ngăn kéo gỗ", 120, "furniture/dresser_farm", 54, 26, 74),
    bed(decor("bed_gingham", "Giường caro đỏ", 150, "furniture/bed_gingham", 44, 56, 88, 0xb4202a), 0.5, 0.3),
    // Cream + pale-blue set (T125), cut by client/assets-src/tools/cut_cream_set.py.
    // The bed is a seat (players sit on it like a chair) that customers never pick (playerOnly).
    { ...decor("cream_bed", "Giường đơn chăn xanh", 140, "furniture/cream_bed", 40, 52, 81, 0x8fb8c9), role: "seat", playerOnly: true },
    decor("cream_wardrobe", "Tủ quần áo kem", 130, "furniture/cream_wardrobe", 34, 22, 64, 0xe8dcc4),
    decor("cream_bookshelf", "Kệ sách kem", 110, "furniture/cream_bookshelf", 36, 20, 47, 0xe8dcc4),
    decor("cream_dresser", "Tủ ngăn kéo kem", 110, "furniture/cream_dresser", 36, 22, 48, 0xe8dcc4),
    decor("cream_nightstand", "Tủ đầu giường kem", 70, "furniture/cream_nightstand", 26, 20, 35, 0xe8dcc4),
  ]),
  ...inCategory("lighting", [
    decor("lamp", "Lồng đèn đỏ", 75, "red_lantern_lit", 30, 26, 56, 0xf4a261),
    decor("lantern_lit", "Đèn bão (sáng)", 85, "lantern_gold_lit", 26, 22, 48, 0xffd166),
    decor("floor_lamp_blue", "Đèn cây chụp xanh", 70, "bedroom/floor_lamp_blue", 24, 16, 80, 0x7ec8f0),
    // Cut from client/assets-src/sheets/furniture/ by client/assets-src/tools/cut_furniture.py (front-facing pieces only).
    decor("lamp_arc_brass", "Đèn sàn cong đồng", 70, "furniture/lamp_arc_brass", 20, 16, 110, 0xb08968),
  ]),
  ...inCategory("rugs", [
    // Furniture can stand on them.
    // Kind "rug" kept for old saves (it used to be a woven rug).
    rug("rug", "Thảm bánh mì", 120, "rug_bread", 0xf1dcc4, 150, 56),
    rug("rug_lavender", "Thảm oải hương", 70, "rug_lavender", 0xc3a6e6, 176, 54),
    rug("rug_red", "Thảm đỏ", 70, "rug_red", 0xe8616e, 160, 60),
    rug("rug_yellow_check", "Thảm caro vàng", 90, "rug_yellow_check", 0xfbeaa8, 160, 60),
    rug("rug_jute", "Thảm cói tròn", 100, "rug_jute", 0xc8956a, 162, 58),
    rug("rug_lily_pad", "Thảm lá sen", 110, "rug_lily_pad", 0x4fbf83, 158, 62),
    rug("rug_monstera", "Thảm lá monstera", 120, "rug_monstera", 0x7ccb85, 142, 68),
    rug("rug_meadow", "Thảm đồng cỏ hoa", 130, "rug_meadow", 0xa6d07a, 158, 60),
    rug("rug_pineapple", "Thảm quả dứa", 140, "rug_pineapple", 0xf2c45a, 184, 52),
    rug("rug_bear_brown", "Thảm gấu nâu", 150, "rug_bear_brown", 0xb08463, 146, 66),
    rug("rug_bear_white", "Thảm gấu trắng", 150, "rug_bear_white", 0xf1e6d6, 158, 60),
    rug("rug_tiger", "Thảm hổ con", 160, "rug_tiger", 0xe8b04a, 146, 66),
    rug("rug_teal", "Thảm ngọc ô trám", 90, "rug_teal", 0x5ec4c4, 118, 62),
    rug("rug_green", "Thảm xanh rêu tua rua", 120, "rug_green", 0x24705a, 138, 61),
    rug("rug_grey_stripe", "Thảm sọc xám", 90, "furniture/rug_grey_stripe", 0xc9ccd0, 120, 60), // T125, cut_cream_set.py
  ]),
  ...inCategory("art", [
    // Hangs on the back wall.
    wallArt("art_dogs", "Tranh chó con", 60, "art_dogs", 52, 63),
    wallArt("art_cats", "Tranh bốn chú mèo", 60, "art_cats", 54, 64),
    wallArt("art_daisies", "Tranh hoa cúc", 50, "art_daisies", 53, 69),
    wallArt("art_tulips", "Tranh hoa tulip", 50, "art_tulips", 56, 71),
    wallArt("art_vase", "Tranh bình hoa", 55, "art_vase", 54, 69),
    wallArt("art_sunset", "Tranh hoàng hôn", 55, "art_sunset", 51, 70),
    wallArt("art_grid", "Tranh ô màu", 70, "art_grid", 60, 82),
    wallArt("art_night", "Tranh trời đêm", 80, "art_night", 68, 84),
    wallArt("art_sunflowers", "Tranh đồng hướng dương", 120, "art_sunflowers", 122, 72),
    wallArt("art_orange", "Tranh quả cam", 40, "art_orange", 50, 58),
    wallArt("art_apple", "Tranh quả táo", 35, "art_apple", 43, 49),
    wallArt("art_heart", "Tranh trái tim", 30, "art_heart", 40, 48),
    wallArt("photo_cat", "Khung ảnh mèo", 25, "photo_cat", 33, 36),
    wallArt("photo_dog", "Khung ảnh cún", 25, "photo_dog", 36, 40),
    wallArt("calendar_board", "Bảng lịch ghim giấy", 70, "calendar_board", 90, 71),
    wallArt("tapestry", "Thảm treo tường", 90, "tapestry", 56, 86),
    wallArt("window_wood", "Cửa sổ khung gỗ", 60, "window_wood", 50, 50, 0x5c2e22),
    wallArt("window_curtain_green", "Cửa sổ rèm xanh lá", 70, "window_curtain_green", 61, 56, 0x2bbf8a),
    wallArt("window_curtain_teal", "Cửa sổ lớn rèm xanh", 110, "window_curtain_teal", 112, 56, 0x2f5f55),
    // Cream + pale-blue set (T125), cut by client/assets-src/tools/cut_cream_set.py.
    wallArt("art_sailboat", "Tranh thuyền buồm", 70, "furniture/art_sailboat", 65, 50),
    wallArt("photo_frame_sky", "Khung ảnh nhỏ", 25, "furniture/photo_frame_sky", 31, 35),
  ]),
  ...inCategory("appliances", [
    // Air conditioner: air-conditioner-original.png, cut out with cutout_white.py.
    { ...wallArt("air_conditioner", "Máy lạnh", 150, "air_conditioner", 110, 37, 0xe0e0e0), effect: "breeze" },
  ]),
  ...inCategory("bathroom", [
    // Bathroom set: head-on pieces cut from the bathroom sheets (cut_bathroom.py); the T124 fixtures
    // (tub, sink, toilet seen from above) come from bath-fixtures-t124.jpg (cut_bath_fixtures.py). Nothing here is tilted.
    decor("bath_toilet_front", "Bồn cầu", 75, "bathroom/toilet_front", 30, 24, 74, 0xf2f2f2),
    decor("bath_cabinet_bottles", "Tủ chai lọ", 110, "bathroom/cabinet_bottles", 44, 24, 100, 0xb26c24),
    decor("bath_trash_can", "Thùng rác", 35, "bathroom/trash_can", 20, 16, 46, 0x52555a),
    wallArt("bath_hook_rack", "Giá móc", 40, "bathroom/hook_rack", 46, 48, 0xcb6e28),
    wallArt("bath_mirror_framed", "Gương khung gỗ", 70, "bathroom/mirror_framed", 38, 52, 0xb26c24),
    wallArt("bath_wall_lamp", "Đèn tường đôi", 60, "bathroom/wall_lamp", 52, 38, 0xffd166),
    wallArt("bath_towel_rail", "Thanh treo khăn", 45, "bathroom/towel_rail", 72, 38, 0xcb6e28),
    wallArt("bath_towel_hook", "Khăn treo móc", 35, "bathroom/towel_hook", 38, 34, 0xb7543f),
    wallArt("bath_towel_shelf_wood", "Kệ khăn & chai", 65, "bathroom/towel_shelf_wood", 64, 50, 0xcb6e28),
    wallArt("bath_water_heater", "Bình nước nóng", 110, "bathroom/water_heater", 38, 68, 0xe5e2dd),
    // sitLift 14 + share 0.75 keeps the cut line where it was: (1 - 0.75) * 46 + 14 = 25.5, about 0.55 * 46 = 25.3 before.
    { ...decor("bath_tub_empty", "Bồn tắm", 120, "bathroom/tub_empty", 94, 30, 48, 0xf2f2f2), role: "seat", playerOnly: true, seatSlots: TUB_SLOTS, sitVisibleShare: 0.75, sitLift: 14 },
    { ...decor("bath_tub_water", "Bồn tắm đầy nước", 130, "bathroom/tub_water", 94, 30, 48, 0x4a90e2), role: "seat", playerOnly: true, seatSlots: TUB_SLOTS, sitVisibleShare: 0.75, sitLift: 14 },
    decor("bath_sink_empty", "Bồn rửa mặt", 70, "bathroom/sink_empty", 44, 16, 32, 0xf2f2f2),
    decor("bath_sink_water", "Bồn rửa có nước", 80, "bathroom/sink_water", 44, 16, 32, 0x4a90e2),
    decor("bath_toilet_top", "Bồn cầu (nhìn từ trên)", 75, "bathroom/toilet_top", 28, 24, 66, 0xf2f2f2),
  ]),
  ...inCategory("kitchen", [
    // Kitchen set: the sheet's only pieces drawn with a front, a back and a side view, cut into
    // client/public/assets/decor/kitchen/ by cut_kitchen.py (the right view mirrors the left view).
    // The one-view pieces (counter, stove, microwave, stools, open fridges) can't turn, so they stay out.
    viewsDecor("fridge_kitchen", "Tủ lạnh", 180, 30, 24, 66, 0xe5e2dd, "kitchen"),
    viewsDecor("washer_kitchen", "Máy giặt cửa tròn", 150, 28, 24, 46, 0xe5e2dd, "kitchen"),
    // T32: cut from the req-2 kitchen scene by cut_bedroom.py — one front-facing artwork each.
    decor("counter_drawers", "Tủ bếp ngăn kéo", 120, "kitchen/counter_drawers", 90, 26, 60),
    decor("stove_kitchen", "Bếp gas", 130, "kitchen/stove_kitchen", 38, 24, 56),
    decor("counter_sink", "Bồn rửa + tủ bếp", 140, "kitchen/counter_sink", 94, 26, 60),
    decor("fridge_grey", "Tủ lạnh xám", 170, "kitchen/fridge_grey", 36, 24, 70),
    // T33: cut from the req-1 restaurant steel scene and the req-3 pink kitchen scene
    // by cut_bedroom.py — one front-facing artwork each.
    decor("grill_range", "Bếp nướng nhà hàng", 150, "kitchen/grill_range", 56, 24, 56),
    decor("prep_table_veg", "Bàn sơ chế rau", 110, "kitchen/prep_table_veg", 52, 24, 56),
    decor("prep_table_tomato", "Bàn sơ chế cà chua", 110, "kitchen/prep_table_tomato", 52, 24, 56),
    decor("dish_washer_steel", "Máy rửa chén inox", 160, "kitchen/dish_washer_steel", 36, 24, 70),
    decor("sink_steel", "Bồn rửa inox", 120, "kitchen/sink_steel", 30, 22, 52),
    decor("fridge_white", "Tủ lạnh trắng hai cánh", 170, "kitchen/fridge_white", 40, 24, 70),
    decor("range_white", "Bếp lò trắng", 130, "kitchen/range_white", 44, 24, 52),
    decor("counter_cream", "Tủ bếp kem", 100, "kitchen/counter_cream", 56, 24, 52),
    decor("dish_shelf", "Kệ chén gỗ", 110, "kitchen/dish_shelf", 56, 26, 74),
    decor("kitchen_island", "Đảo bếp có bồn", 160, "kitchen/kitchen_island", 80, 28, 87),
  ]),
  ...inCategory("pets", [
    // T1: art cut by cut_pet.py from the Cat Pack - Pochi sheets. Pochi roams around its spot (petPose).
    {
      ...decor("pet_cat_pochi", "Mèo Pochi", 300, "pets/pochi_idle", 28, 16, 32, 0xf4a261),
      retired: true,
      pet: {
        sheet: "assets/decor/pets/pochi_run.png",
        frames: 7,
        frameWidth: 32,
        frameHeight: 32,
        fps: 10,
        roamRadius: PET_ROAM_RADIUS,
        speed: PET_SPEED,
        idleFrame: 0,
      },
    },
    { ...decor("pet_cage", "Chuồng thú cưng", 50, "pets/pet_cage", 44, 30, 38, 0xb08968), retired: true },
    // Pochi lives in the cage: roams within PET_ROAM_RADIUS, sleeps in front of it (see stepPet). Spot = footprint centre.
    {
      ...decor("pet_house", "Chuồng mèo Pochi", 350, "pets/pet_cage", 44, 30, 38, 0xb08968),
      retired: true,
      pet: {
        sheet: "assets/decor/pets/pochi_run.png",
        frames: 7,
        frameWidth: 32,
        frameHeight: 32,
        fps: 10,
        roamRadius: PET_ROAM_RADIUS,
        speed: PET_SPEED,
        idleFrame: 0,
        house: { sleep: { dx: 0, dy: 24 }, foot: { x: -22, y: -15, w: 44, h: 30 } },
      },
    },
    // Drawn by client/assets-src/pets/draw_pets.py: rows of one atlas; the images are the pets at their homes, which come with them.
    { ...petWithHome("pet_corgi", "Chó Corgi", 400, 0xf3a04e), pet: atlasPet(0, 36, 32, 8) },
    { ...petWithHome("pet_rabbit", "Thỏ trắng", 300, 0xf7e6d3), pet: atlasPet(1, 42, 34, 8) },
    { ...petWithHome("pet_red_panda", "Gấu trúc đỏ", 600, 0xdc6f3a), pet: atlasPet(2, 35, 28, 7) },
    { ...petWithHome("pet_capybara", "Capybara", 500, 0xd8a36c), pet: atlasPet(3, 37, 20, 5) },
    { ...petWithHome("pet_penguin", "Chim cánh cụt", 450, 0x566a99), pet: atlasPet(4, 33, 20, 6) },
    { ...petWithHome("pet_reindeer", "Tuần lộc", 500, 0xc4854f), pet: atlasPet(5, 41, 28, 7) },
    { ...petWithHome("pet_duckling", "Vịt con", 250, 0xffe066), pet: atlasPet(6, 33, 22, 7) },
  ]),
];

/** Pieces on sale in the Decorate palette (retired ones are hidden but still resolve via getDecorationDef). */
export const decorationsForSale = (): DecorationDef[] => DECORATION_CATALOG.filter((d) => !d.retired);

/** May this piece be bought right now? Seasonal ones only while their event runs. `noelParts` = BobaShopState.noelParts. */
export const eventSaleOpen = (def: { event?: EventId }, noelParts: number): boolean =>
  def.event === undefined || hasNoelPart(noelParts, NOEL_ACTIVE);

export const getDecorationDef = (kind: string) => DECORATION_CATALOG.find((d) => d.kind === kind);

/** Default share of a seat's artwork height that a sitter (with a sit sheet) is lifted onto the seat surface. */
export const SIT_LIFT_RATIO = 0.3;

/** Px a sitter with a sit sheet is drawn above the seat's sitting point (0 for an unknown kind). Client drawing only. */
export const seatSitLift = (kind: string): number => {
  const def = getDecorationDef(kind);
  if (!def) return 0;
  return def.sitLift ?? Math.round((def.imageHeight ?? def.height) * SIT_LIFT_RATIO);
};

/** Selling furniture refunds this fraction of its price. */
export const DECORATION_REFUND_RATE = 0.5;
export const refundFor = (def: DecorationDef) => Math.floor(def.price * DECORATION_REFUND_RATE);

/** Furniture snaps to this grid (world pixels). */
export const DECOR_GRID = 10;

/** Height of the skirting board at the foot of the wall: nothing hangs over it. */
export const WALL_SKIRTING = 12;

export const snapToGrid = (v: number) => Math.round(v / DECOR_GRID) * DECOR_GRID;

export interface PlacedDecoration {
  id: string;
  kind: string;
  x: number;
  y: number;
  rotation?: number;
}

// Where pieces may go (tea shop or restaurant) is checked by canPlaceDecoration in placement.ts.

// ---------------------------------------------------------------- Persistence

/** What is saved for a shop between rooms / server restarts. */
export interface ShopSave {
  version: 1;
  money: number;
  /** Fishing rod level 1..5 (missing in saves from before the pond: read back as level 1). */
  rodLevel?: number;
  decorations: { kind: string; x: number; y: number; rotation?: number }[];
  /** Yard buildings: tileKey(cx, cy) -> tile kind (missing in saves from before the yard existed). */
  tiles?: Record<string, string>;
  /** Facings of yard props: structure tileKey -> rotation index (missing in saves from before facings existed). */
  tileRotations?: Record<string, number>;
  /** Caught-species log ("sổ cá"): species id -> times landed (missing in older saves = empty, see encodeCaught). */
  caught?: Record<string, number>;
  /** The vegetable garden (missing in saves from before the farm existed = empty, see parseFarmSave). */
  farm?: FarmSave;
  /**
   * The livestock farm as written by encodeLivestockSave (missing in older saves = none): read it with
   * parseLivestockSave only, parts of a newer version travel inside it. Servers from before the farm drop this field
   * the first time they save a shop.
   */
  livestock?: Record<string, unknown>;
  /** Progression (EXP, turns, earned money; missing in old saves = zeros, see parseProgressSave). */
  progress?: ProgressSave;
  /** The player's house in the yard (missing in old saves / null = none). Its furniture is in `decorations`. */
  house?: PlacedHouse | null;
  /** Event gifts taken (missing in old saves = none, see sanitizeGiftClaims). */
  eventGifts?: EventGiftClaims;
  /** Noel gift boxes opened today (missing = none, see sanitizeGiftBoxDay). */
  giftBoxDay?: GiftBoxDay;
}

/** Shop ids are generated by the host's browser; keep them filename-safe. */
export const isValidShopId = (id: unknown): id is string => typeof id === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(id);
