import { existsSync, readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { inflateSync } from "node:zlib";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import {
  DECORATION_CATALOG,
  DECORATION_CATEGORIES,
  DECOR_ROOMS,
  buildRotationCount,
  canPlaceDecoration,
  footprintOf,
  getBuildTile,
  getDecorationDef,
  normalizeRotation,
  parseCustomDecoration,
  petPose,
  petSeedOf,
  rotationCount,
  seatTableMap,
  SHOP_ENTRY_SPAWN,
  type PlacedDecoration,
} from "@boba/shared";
import { joinAsHost, openShopDecorate, shopFile, submitPlayerName, userFile } from "./helpers";
import { TEST_SERVER_URL } from "./ports";

test("T1: bed_pink is gone from the catalog, its art file is deleted, and other beds remain", () => {
  expect(getDecorationDef("bed_pink")).toBeUndefined();
  expect(DECORATION_CATALOG.some((d) => d.kind === "bed_pink")).toBe(false);
  expect(existsSync("client/public/assets/decor/bedroom/bed_pink.png")).toBe(false);
  expect(getDecorationDef("bed_red_2")).toBeDefined();
});

const REMOVED_ITEMS: { kind: string; image: string }[] = [
  { kind: "bucket", image: "bedroom/bucket.png" },
  { kind: "chair_wood_back", image: "bedroom/chair_back.png" },
  { kind: "chair_wood_side", image: "bedroom/chair_side.png" },
  { kind: "desk_set", image: "bedroom/desk_set.png" },
  { kind: "fern_small", image: "fern_small.png" },
  { kind: "red_lantern", image: "red_lantern.png" },
  { kind: "rug_blue", image: "rug_blue.png" },
  { kind: "rug_oval_blue", image: "rug_oval_blue.png" },
  { kind: "chair_cream", image: "furniture/chair_cream.png" },
  { kind: "coat_stand", image: "furniture/coat_stand.png" },
  { kind: "plant_big_leaf", image: "furniture/plant_big_leaf.png" },
  { kind: "plant_leafy", image: "furniture/plant_leafy.png" },
  { kind: "vanity_piano", image: "furniture/vanity_piano.png" },
  { kind: "vanity_mirror", image: "furniture/vanity_mirror.png" },
  { kind: "bath_bench_plain", image: "bathroom/bench_plain.png" },
  { kind: "bath_bench_soap", image: "bathroom/bench_soap.png" },
  { kind: "bath_plant_shelf", image: "bathroom/plant_shelf.png" },
  { kind: "bath_plant_tall", image: "bathroom/plant_tall.png" },
  { kind: "bath_shower_glass", image: "bathroom/shower_glass.png" },
  { kind: "bath_sink_wood", image: "bathroom/sink_wood.png" },
  { kind: "bath_tall_cabinet", image: "bathroom/tall_cabinet.png" },
  { kind: "bath_toilet_cream", image: "bathroom/toilet_cream.png" },
  { kind: "bath_tub_duck", image: "bathroom/tub_duck.png" },
  { kind: "bath_washers", image: "bathroom/washers.png" },
  { kind: "wardrobe_arch", image: "bedroom/wardrobe_arch.png" },
  { kind: "plant_pattern_pot", image: "furniture/plant_pattern_pot.png" },
  { kind: "plant_slim", image: "furniture/plant_slim.png" },
  { kind: "chair_kitchen", image: "kitchen/chair_kitchen_front.png" },
  { kind: "chair_kitchen", image: "kitchen/chair_kitchen_left.png" },
  { kind: "chair_kitchen", image: "kitchen/chair_kitchen_back.png" },
  { kind: "chair_kitchen", image: "kitchen/chair_kitchen_right.png" },
  { kind: "bath_vent", image: "wall/bath_vent.png" },
  { kind: "bath_towel_shelf", image: "wall/bath_towel_shelf.png" },
  { kind: "lantern_brass", image: "lantern_brass.png" },
  { kind: "lantern_bronze_lit", image: "lantern_bronze_lit.png" },
  { kind: "lamp_post_brass", image: "furniture/lamp_post_brass.png" },
  { kind: "lamp_floor_cream", image: "furniture/lamp_floor_cream.png" },
  { kind: "armchair_baroque", image: "furniture/armchair_baroque.png" },
  { kind: "fireplace_white", image: "furniture/fireplace_white.png" },
  { kind: "bath_vanity_sink", image: "bathroom/bath_vanity_sink.png" },
  { kind: "bath_bathtub", image: "bathroom/bath_bathtub.png" },
  { kind: "bath_mirror", image: "bathroom/bath_mirror.png" },
  { kind: "piano_grand", image: "gadgets/piano_grand.png" },
  { kind: "vanity_piano_gold", image: "gadgets/vanity_piano_gold.png" },
  { kind: "tv_stand_wood", image: "gadgets/tv_stand_wood.png" },
  // T35: 31 pieces that did not match the art style.
  { kind: "snake_plant_ball", image: "plants/snake_plant_ball.png" },
  { kind: "hanging_fern", image: "wall/hanging_fern.png" },
  { kind: "hanging_pothos", image: "wall/hanging_pothos.png" },
  { kind: "dining_table_pink", image: "furniture/dining_table_pink.png" },
  { kind: "bench_white", image: "furniture/bench_white.png" },
  { kind: "bed_red", image: "bedroom/bed.png" },
  { kind: "nightstand_lamp", image: "bedroom/nightstand_lamp.png" },
  { kind: "desk_book", image: "bedroom/desk_book.png" },
  { kind: "wardrobe", image: "bedroom/wardrobe.png" },
  { kind: "grandfather_clock", image: "bedroom/grandfather_clock.png" },
  { kind: "chest", image: "bedroom/chest.png" },
  { kind: "stove", image: "bedroom/stove.png" },
  { kind: "desk_typewriter", image: "bedroom/desk_typewriter.png" },
  { kind: "floor_lamp_blue", image: "bedroom/floor_lamp_blue.png" },
  { kind: "rug_lavender", image: "rug_lavender.png" },
  { kind: "rug_red", image: "rug_red.png" },
  { kind: "rug_yellow_check", image: "rug_yellow_check.png" },
  { kind: "rug_lily_pad", image: "rug_lily_pad.png" },
  { kind: "rug_monstera", image: "rug_monstera.png" },
  { kind: "rug_meadow", image: "rug_meadow.png" },
  { kind: "rug_pineapple", image: "rug_pineapple.png" },
  { kind: "art_night", image: "wall/art_night.png" },
  { kind: "calendar_board", image: "wall/calendar_board.png" },
  { kind: "tapestry", image: "wall/tapestry.png" },
  { kind: "bath_hook_rack", image: "bathroom/hook_rack.png" },
  { kind: "counter_drawers", image: "kitchen/counter_drawers.png" },
  { kind: "stove_kitchen", image: "kitchen/stove_kitchen.png" },
  { kind: "counter_sink", image: "kitchen/counter_sink.png" },
  { kind: "dish_washer_steel", image: "kitchen/dish_washer_steel.png" },
  { kind: "counter_cream", image: "kitchen/counter_cream.png" },
  { kind: "kitchen_island", image: "kitchen/kitchen_island.png" },
];

test("T2: the 51 removed items are gone from the catalog and disk, kept neighbours remain", () => {
  for (const { kind, image } of REMOVED_ITEMS) {
    expect(getDecorationDef(kind)).toBeUndefined();
    expect(existsSync(`client/public/assets/decor/${image}`)).toBe(false);
  }
  expect(getDecorationDef("lamp")).toBeDefined();
  expect(getDecorationDef("lantern_lit")).toBeDefined();
  expect(existsSync("client/public/assets/decor/red_lantern_lit.png")).toBe(true);
});

// ---------------------------------------------------------------- T56 removed 9 furniture pieces

const T56_REMOVED: { kind: string; image: string }[] = [
  { kind: "armchair_cream", image: "furniture/armchair_cream.png" },
  { kind: "dining_chair_blue", image: "furniture/dining_chair_blue.png" },
  { kind: "sofa_blue", image: "furniture/sofa_blue.png" },
  { kind: "armchair_black", image: "furniture/armchair_black.png" },
  { kind: "cabinet_low_white", image: "furniture/cabinet_low_white.png" },
  { kind: "lamp_shade_white", image: "furniture/lamp_shade_white.png" },
  { kind: "dresser", image: "bedroom/dresser.png" },
  { kind: "bed_blue_lamp", image: "bedroom/bed_blue_lamp.png" },
  { kind: "nightstand_green_lamp", image: "bedroom/nightstand_green_lamp.png" },
];

test("T56 T1: the 9 removed pieces are gone from decorate and build, their art is gone, kept look-alikes remain", () => {
  for (const { kind, image } of T56_REMOVED) {
    expect(getDecorationDef(kind), kind).toBeUndefined();
    expect(getBuildTile(`decor_${kind}`), kind).toBeUndefined();
    expect(existsSync(`client/public/assets/decor/${image}`), kind).toBe(false);
  }
  for (const kind of ["dresser_farm", "lamp_arc_brass"]) {
    const def = getDecorationDef(kind);
    expect(def, kind).toBeDefined();
    expect(getBuildTile(`decor_${kind}`), kind).toBeDefined();
    expect(existsSync(`client/public/${def!.image}`), kind).toBe(true);
  }
});

const NEW_FURNITURE: { kind: string; seat?: true }[] = [
  { kind: "lamp_arc_brass" },
  { kind: "globe" },
];

test("T3: the 2 remaining furniture pieces are in the catalog with art on disk and no kind is duplicated", () => {
  const kinds = DECORATION_CATALOG.map((d) => d.kind);
  for (const { kind, seat } of NEW_FURNITURE) {
    const def = getDecorationDef(kind);
    expect(def, kind).toBeDefined();
    expect(existsSync(`client/public/${def!.image}`), kind).toBe(true);
    if (seat) expect(def!.role, kind).toBe("seat");
    expect(kinds.filter((k) => k === kind), kind).toHaveLength(1);
  }
});

// ---------------------------------------------------------------- 8 new furniture items with 4 views

const FURNITURE_VIEWS: { kind: string; category: string }[] = [
  { kind: "nightstand_clock", category: "bedroom" },
  { kind: "bookshelf", category: "bedroom" },
  { kind: "bed_plaid", category: "bedroom" },
  { kind: "tv_stand", category: "bedroom" },
  { kind: "wardrobe_open", category: "bedroom" },
  { kind: "desk_pc", category: "bedroom" },
  { kind: "sofa_lilac", category: "seating" },
  { kind: "dining_table", category: "seating" },
];

/** Minimal PNG decode (8-bit RGBA, no interlace) so this spec can check pixels with no extra dependencies. */
function decodePng(file: string): { width: number; height: number; alphaAt: (x: number, y: number) => number } {
  const buf = readFileSync(file);
  expect(buf.subarray(0, 8).toString("hex"), file).toBe("89504e470d0a1a0a");
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  expect(buf[24], `${file} bit depth`).toBe(8);
  expect(buf[25], `${file} colour type`).toBe(6); // truecolour + alpha
  const idat: Buffer[] = [];
  for (let o = 8; o + 8 <= buf.length; ) {
    const length = buf.readUInt32BE(o);
    const type = buf.subarray(o + 4, o + 8).toString("ascii");
    if (type === "IDAT") idat.push(buf.subarray(o + 8, o + 8 + length));
    o += length + 12;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * 4;
  const rgba = Buffer.alloc(height * stride);
  const paeth = (a: number, b: number, c: number) => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? rgba[y * stride + x - 4] : 0;
      const b = y > 0 ? rgba[(y - 1) * stride + x] : 0;
      const c = x >= 4 && y > 0 ? rgba[(y - 1) * stride + x - 4] : 0;
      const add = filter === 1 ? a : filter === 2 ? b : filter === 3 ? (a + b) >> 1 : filter === 4 ? paeth(a, b, c) : 0;
      rgba[y * stride + x] = (raw[y * (stride + 1) + 1 + x] + add) & 255;
    }
  }
  return { width, height, alphaAt: (x: number, y: number) => rgba[y * stride + x * 4 + 3] };
}

test("furniture-views T1: 8 four-view items in the catalog, 4 view PNGs with alpha each, right category and roles", () => {
  for (const { kind, category } of FURNITURE_VIEWS) {
    const def = getDecorationDef(kind);
    expect(def, kind).toBeDefined();
    expect(def!.rotation, kind).toBe("views");
    expect(rotationCount(def!), kind).toBe(4);
    expect(def!.category, kind).toBe(category);
    expect(Object.keys(def!.views ?? {}), kind).toHaveLength(4);
    for (const view of ["front", "left", "back", "right"] as const) {
      const file = `client/public/${def!.views![view]}`;
      expect(existsSync(file), `${kind}/${view}`).toBe(true);
      const { width, height, alphaAt } = decodePng(file);
      // Cut out of a white sheet: a corner is transparent, the middle third holds solid artwork.
      expect(
        [alphaAt(0, 0), alphaAt(width - 1, 0), alphaAt(0, height - 1), alphaAt(width - 1, height - 1)].some((a) => a === 0),
        `${kind}/${view} transparent corner`,
      ).toBe(true);
      let solid = false;
      for (let y = (height / 3) | 0; !solid && y <= (2 * height) / 3; y++)
        for (let x = (width / 3) | 0; x <= (2 * width) / 3; x++)
          if (alphaAt(x, y) === 255) {
            solid = true;
            break;
          }
      expect(solid, `${kind}/${view} solid middle`).toBe(true);
    }
  }
  expect(getDecorationDef("bed_plaid")!.role).toBe("bed");
  expect(getDecorationDef("dining_table")!.role).toBe("table");
});

test("furniture-views T2: turning bookshelf swaps its footprint, so it fits where the front view can't", () => {
  const def = getDecorationDef("bookshelf")!;
  expect([footprintOf(def, 0), footprintOf(def, 2)]).toStrictEqual([
    { width: 70, height: 22 },
    { width: 70, height: 22 },
  ]);
  expect([footprintOf(def, 1), footprintOf(def, 3)]).toStrictEqual([
    { width: 22, height: 70 },
    { width: 22, height: 70 },
  ]);
  // 12 px from the shop floor's left edge (clear of all stations there): the turned 22x70 footprint fits,
  // the 70x22 front/back view sticks out past the wall.
  expect(canPlaceDecoration("bookshelf", 12, 550, [], undefined, 1)).toBe(true);
  expect(canPlaceDecoration("bookshelf", 12, 550, [], undefined, 3)).toBe(true);
  expect(canPlaceDecoration("bookshelf", 12, 550, [], undefined, 0)).toBe(false);
  expect(canPlaceDecoration("bookshelf", 12, 550, [], undefined, 2)).toBe(false);
});

test("furniture-views T3: bed_plaid has a pillow per view within 0..1, and normalizeRotation clamps to 0..3", () => {
  const def = getDecorationDef("bed_plaid")!;
  expect(def.role).toBe("bed");
  expect(Object.keys(def.pillows ?? {})).toHaveLength(4);
  for (const view of ["front", "left", "back", "right"] as const) {
    const pillow = def.pillows![view];
    expect(pillow, view).toBeDefined();
    expect(pillow.x, `${view} x`).toBeGreaterThanOrEqual(0);
    expect(pillow.x, `${view} x`).toBeLessThanOrEqual(1);
    expect(pillow.y, `${view} y`).toBeGreaterThanOrEqual(0);
    expect(pillow.y, `${view} y`).toBeLessThanOrEqual(1);
  }
  for (const rotation of [0, 1, 2, 3]) expect(normalizeRotation(def, rotation)).toBe(rotation);
  expect(normalizeRotation(def, 4)).toBe(0);
});

// ---------------------------------------------------------------- 🛁 bathroom set

test("bathroom T1: the category is registered and all its items have art on disk, no rotation, price > 0", () => {
  expect(DECORATION_CATEGORIES.some((c) => c.id === "bathroom")).toBe(true);
  const items = DECORATION_CATALOG.filter((d) => d.category === "bathroom");
  expect(items.length).toBeGreaterThan(0);
  for (const def of items) {
    expect(def.image, def.kind).toBeDefined();
    expect(existsSync(`client/public/${def!.image}`), def.kind).toBe(true);
    expect(def.rotation ?? "none", def.kind).toBe("none");
    expect(def.price, def.kind).toBeGreaterThan(0);
  }
});

const BATHROOM_2_WALL = [
  "bath_mirror_framed",
  "bath_wall_lamp",
  "bath_towel_rail",
  "bath_towel_hook",
  "bath_towel_shelf_wood",
  "bath_water_heater",
];

/** PNG IHDR holds the pixel size in bytes 16..23 (width then height, big-endian). */
function pngSize(file: string): { width: number; height: number } {
  const buf = readFileSync(file);
  expect(buf.subarray(0, 8).toString("hex"), file).toBe("89504e470d0a1a0a");
  expect(buf.subarray(12, 16).toString("ascii"), `${file} IHDR`).toBe("IHDR");
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

test("bathroom-2 T1: the 6 new items are in the bathroom category, with art on disk and the right layer", () => {
  for (const kind of BATHROOM_2_WALL) {
    const def = getDecorationDef(kind);
    expect(def, kind).toBeDefined();
    expect(def!.category, kind).toBe("bathroom");
    expect(def!.layer, kind).toBe("wall");
    expect(def!.rotation ?? "none", kind).toBe("none");
    const file = `client/public/${def!.image}`;
    expect(existsSync(file), kind).toBe(true);
    const { width, height } = pngSize(file);
    expect(width, `${kind} width`).toBeGreaterThan(0);
    expect(height, `${kind} height`).toBeGreaterThan(0);
  }
  for (const kind of ["bath_toilet_front"])
    expect(getDecorationDef(kind), kind).toBeDefined();
  expect(DECORATION_CATALOG.filter((d) => d.category === "bathroom")).toHaveLength(15);
});

const BATHROOM_WALL_IMAGES = [
  "hook_rack",
  "mirror_framed",
  "wall_lamp",
  "towel_rail",
  "towel_hook",
  "towel_shelf_wood",
  "water_heater",
];

test("bathroom-images T1: every bathroom item's art lives in assets/decor/bathroom/ and the old wall/ files are gone", () => {
  for (const def of DECORATION_CATALOG.filter((d) => d.category === "bathroom")) {
    expect(def.image.startsWith("assets/decor/bathroom/"), `${def.kind}: ${def.image}`).toBe(true);
    expect(existsSync(`client/public/${def.image}`), def.kind).toBe(true);
  }
  for (const name of BATHROOM_WALL_IMAGES)
    expect(existsSync(`client/public/assets/decor/wall/${name}.png`), name).toBe(false);
});

const BATHROOM_T124_KINDS = [
  "bath_tub_empty",
  "bath_tub_water",
  "bath_sink_empty",
  "bath_sink_water",
  "bath_toilet_top",
];

test("bathroom-3 T1: the 5 T124 fixtures are in the bathroom category, with transparent-corner art on disk and the right layer", () => {
  const kinds = new Set<string>();
  for (const kind of BATHROOM_T124_KINDS) {
    const def = getDecorationDef(kind);
    expect(def, kind).toBeDefined();
    kinds.add(def!.kind);
    expect(def!.category, kind).toBe("bathroom");
    expect(def!.layer, kind).toBe("object");
    expect(def!.rotation ?? "none", kind).toBe("none");
    expect(def!.price, kind).toBeGreaterThan(0);
    expect(def!.image.startsWith("assets/decor/bathroom/"), `${kind}: ${def!.image}`).toBe(true);
    const file = `client/public/${def!.image}`;
    expect(existsSync(file), kind).toBe(true);
    const { width, height, alphaAt } = decodePng(file);
    expect(width, `${kind} width`).toBeGreaterThan(0);
    expect(height, `${kind} height`).toBeGreaterThan(0);
    expect(
      [alphaAt(0, 0), alphaAt(width - 1, 0), alphaAt(0, height - 1), alphaAt(width - 1, height - 1)].some((a) => a < 32),
      `${kind} transparent corner`,
    ).toBe(true);
    let solid = false;
    for (let y = 0; !solid && y < height; y++)
      for (let x = 0; x < width; x++)
        if (alphaAt(x, y) === 255) {
          solid = true;
          break;
        }
    expect(solid, `${kind} has opaque pixels`).toBe(true);
  }
  expect(kinds.size, "kinds are distinct").toBe(BATHROOM_T124_KINDS.length);
  expect(DECORATION_CATALOG.filter((d) => d.category === "bathroom")).toHaveLength(15);
});

// ---------------------------------------------------------------- 🍳 kitchen set

const KITCHEN_KINDS = ["fridge_kitchen", "washer_kitchen"];

test("kitchen T1: the kitchen category has its 2 four-view items plus 14 one-view T32/T33 pieces, with alpha art on disk", () => {
  expect(DECORATION_CATEGORIES.some((c) => c.id === "kitchen" && c.title.includes("Nhà bếp"))).toBe(true);
  expect(DECORATION_CATALOG.filter((d) => d.category === "kitchen")).toHaveLength(16);
  for (const kind of KITCHEN_KINDS) {
    const def = getDecorationDef(kind);
    expect(def, kind).toBeDefined();
    expect(def!.category, kind).toBe("kitchen");
    expect(def!.rotation, kind).toBe("views");
    expect(rotationCount(def!), kind).toBe(4);
    expect(def!.layer, kind).toBe("object");
    expect(def!.price, kind).toBeGreaterThan(0);
    for (const view of ["front", "left", "back", "right"] as const) {
      const path = def!.views?.[view];
      expect(path, `${kind}/${view}`).toBeDefined();
      const file = `client/public/${path}`;
      expect(existsSync(file), `${kind}/${view}`).toBe(true);
      const { width, height, alphaAt } = decodePng(file);
      expect(
        [alphaAt(0, 0), alphaAt(width - 1, 0), alphaAt(0, height - 1), alphaAt(width - 1, height - 1)].some((a) => a === 0),
        `${kind}/${view} transparent corner`,
      ).toBe(true);
      let solid = false;
      for (let y = (height / 3) | 0; !solid && y <= (2 * height) / 3; y++)
        for (let x = (width / 3) | 0; x <= (2 * width) / 3; x++)
          if (alphaAt(x, y) === 255) {
            solid = true;
            break;
          }
      expect(solid, `${kind}/${view} solid middle`).toBe(true);
    }
  }
});

test("kitchen T2: turning a kitchen piece swaps its footprint and normalizeRotation clamps to 0..3", () => {
  const fridge = getDecorationDef("fridge_kitchen")!;
  expect([footprintOf(fridge, 0), footprintOf(fridge, 2)]).toStrictEqual([
    { width: fridge.width, height: fridge.height },
    { width: fridge.width, height: fridge.height },
  ]);
  expect([footprintOf(fridge, 1), footprintOf(fridge, 3)]).toStrictEqual([
    { width: fridge.height, height: fridge.width },
    { width: fridge.height, height: fridge.width },
  ]);
  expect(normalizeRotation(fridge, 3)).toBe(3);
  expect(normalizeRotation(fridge, 4)).toBe(0);
});

// ---------------------------------------------------------------- 🛋️ T32 living / seating / kitchen one-view pieces

const T32_ITEMS: { kind: string; category: string; seat?: true }[] = [
  { kind: "cabinet_glass", category: "living" },
  { kind: "armchair_green", category: "living", seat: true },
  { kind: "sofa_leather", category: "living", seat: true },
  { kind: "recliner_green", category: "living", seat: true },
  { kind: "armchair_orange", category: "living", seat: true },
  { kind: "sofa_sky", category: "living", seat: true },
  { kind: "sofa_cream", category: "living", seat: true },
  { kind: "chair_pink", category: "seating", seat: true },
  { kind: "chair_ladder", category: "seating", seat: true },
  { kind: "fridge_grey", category: "kitchen" },
];

test("T32 T1: the 10 remaining pieces are in the catalog with art on disk, right category, seats marked, and no kind duplicated", () => {
  for (const { kind, category, seat } of T32_ITEMS) {
    const def = getDecorationDef(kind);
    expect(def, kind).toBeDefined();
    expect(def!.category, kind).toBe(category);
    expect(def!.layer, kind).toBe("object");
    expect(existsSync(`client/public/${def!.image}`), kind).toBe(true);
    if (seat) expect(def!.role, kind).toBe("seat");
  }
  expect(DECORATION_CATEGORIES.some((c) => c.id === "living" && c.title.includes("Phòng khách"))).toBe(true);
  const kinds = DECORATION_CATALOG.map((d) => d.kind);
  expect(new Set(kinds).size).toBe(kinds.length);
});

test("T32 T2: every new piece's cut-out art has a transparent corner and solid pixels", () => {
  for (const { kind } of T32_ITEMS) {
    const def = getDecorationDef(kind)!;
    const { width, height, alphaAt } = decodePng(`client/public/${def.image}`);
    // Rectangular full-box cuts (the fridge) keep a faint anti-aliased edge, so "transparent" is the tool's alpha < 32 cutoff.
    expect(
      [alphaAt(0, 0), alphaAt(width - 1, 0), alphaAt(0, height - 1), alphaAt(width - 1, height - 1)].some((a) => a < 32),
      `${kind} transparent corner`,
    ).toBe(true);
    let solid = false;
    for (let y = 0; !solid && y < height; y++) for (let x = 0; x < width; x++) if (alphaAt(x, y) === 255) { solid = true; break; }
    expect(solid, `${kind} solid pixel`).toBe(true);
  }
});

// ---------------------------------------------------------------- 🍳🛋️ T33 restaurant kitchen / farm wood / pink kitchen pieces

const T33_ITEMS: { kind: string; category: string; seat?: true }[] = [
  { kind: "grill_range", category: "kitchen" },
  { kind: "prep_table_veg", category: "kitchen" },
  { kind: "prep_table_tomato", category: "kitchen" },
  { kind: "sink_steel", category: "kitchen" },
  { kind: "fridge_white", category: "kitchen" },
  { kind: "range_white", category: "kitchen" },
  { kind: "dish_shelf", category: "kitchen" },
  { kind: "table_gingham", category: "seating" },
  { kind: "chair_farm", category: "seating", seat: true },
  { kind: "bench_farm", category: "seating", seat: true },
  { kind: "sofa_cow", category: "living", seat: true },
  { kind: "armchair_cow", category: "living", seat: true },
  { kind: "hutch_farm", category: "living" },
  { kind: "wardrobe_farm", category: "bedroom" },
  { kind: "dresser_farm", category: "bedroom" },
  { kind: "bed_gingham", category: "bedroom" },
];

test("T33 T1: the 16 remaining pieces are in the catalog with art on disk, right category, seats marked, and no kind duplicated", () => {
  for (const { kind, category, seat } of T33_ITEMS) {
    const def = getDecorationDef(kind);
    expect(def, kind).toBeDefined();
    expect(def!.category, kind).toBe(category);
    expect(def!.layer, kind).toBe("object");
    expect(existsSync(`client/public/${def!.image}`), kind).toBe(true);
    if (seat) expect(def!.role, kind).toBe("seat");
  }
  const kinds = DECORATION_CATALOG.map((d) => d.kind);
  expect(new Set(kinds).size).toBe(kinds.length);
});

test("T33 T2: every new piece's cut-out art has a transparent corner and solid pixels", () => {
  for (const { kind } of T33_ITEMS) {
    const def = getDecorationDef(kind)!;
    const { width, height, alphaAt } = decodePng(`client/public/${def.image}`);
    expect(
      [alphaAt(0, 0), alphaAt(width - 1, 0), alphaAt(0, height - 1), alphaAt(width - 1, height - 1)].some((a) => a < 32),
      `${kind} transparent corner`,
    ).toBe(true);
    let solid = false;
    for (let y = 0; !solid && y < height; y++) for (let x = 0; x < width; x++) if (alphaAt(x, y) === 255) { solid = true; break; }
    expect(solid, `${kind} solid pixel`).toBe(true);
  }
});

// ---------------------------------------------------------------- T125 cream + pale-blue set

const T125_ITEMS: { kind: string; category: string; layer: "object" | "floor" | "wall"; role?: "seat" | "table" }[] = [
  { kind: "cream_bed", category: "bedroom", layer: "object", role: "seat" },
  { kind: "cream_wardrobe", category: "bedroom", layer: "object" },
  { kind: "cream_bookshelf", category: "bedroom", layer: "object" },
  { kind: "cream_dresser", category: "bedroom", layer: "object" },
  { kind: "cream_nightstand", category: "bedroom", layer: "object" },
  { kind: "cream_sofa", category: "living", layer: "object", role: "seat" },
  { kind: "cream_armchair", category: "living", layer: "object", role: "seat" },
  { kind: "cream_coffee_table", category: "living", layer: "object" },
  { kind: "cream_coat_rack", category: "living", layer: "object" },
  { kind: "cream_dining_table", category: "seating", layer: "object", role: "table" },
  { kind: "cream_chair", category: "seating", layer: "object", role: "seat" },
  { kind: "rug_grey_stripe", category: "rugs", layer: "floor" },
  { kind: "plant_snake_grey", category: "plants", layer: "object" },
  { kind: "art_sailboat", category: "art", layer: "wall" },
  { kind: "photo_frame_sky", category: "art", layer: "wall" },
];

test("T125 T1: the 15 new pieces are in the catalog with the right category, layer and role, transparent-corner art on disk, and no kind duplicated", () => {
  for (const { kind, category, layer, role } of T125_ITEMS) {
    const def = getDecorationDef(kind);
    expect(def, kind).toBeDefined();
    expect(def!.category, kind).toBe(category);
    expect(def!.layer, kind).toBe(layer);
    expect(def!.role, kind).toBe(role);
    expect(def!.playerOnly === true, kind).toBe(kind === "cream_bed");
    const file = `client/public/${def!.image}`;
    expect(existsSync(file), kind).toBe(true);
    const { width, height, alphaAt } = decodePng(file);
    expect(width, `${kind} width`).toBeGreaterThan(0);
    expect(height, `${kind} height`).toBeGreaterThan(0);
    expect(
      [alphaAt(0, 0), alphaAt(width - 1, 0), alphaAt(0, height - 1), alphaAt(width - 1, height - 1)].some((a) => a < 32),
      `${kind} transparent corner`,
    ).toBe(true);
    let solid = false;
    for (let y = 0; !solid && y < height; y++) for (let x = 0; x < width; x++) if (alphaAt(x, y) === 255) { solid = true; break; }
    expect(solid, `${kind} solid pixel`).toBe(true);
    expect(DECORATION_CATALOG.filter((d) => d.kind === kind), kind).toHaveLength(1);
  }
});

test("T125 T3: seatTableMap skips the playerOnly bed beside a table but still seats a customer on the chair beside it", () => {
  const table: PlacedDecoration = { id: "table1", kind: "cream_dining_table", x: 200, y: 300, rotation: 0 };
  // Bed on the table's right and chair on its left, each 10 px from the table edge (inside SEAT_TABLE_GAP).
  const bed: PlacedDecoration = { id: "bed1", kind: "cream_bed", x: 200 + 29 + 20 + 10, y: 300, rotation: 0 };
  const chair: PlacedDecoration = { id: "chair1", kind: "cream_chair", x: 200 - 29 - 13 - 10, y: 300, rotation: 0 };
  const map = seatTableMap([table, bed, chair]);
  expect(map.get("chair1")).toBe("table1");
  expect(map.has("bed1")).toBe(false);
  expect(map.size).toBe(1);
});

// ---------------------------------------------------------------- ⟳ badge on rotatable items

/** Unique per test run; shops persist per username in server/data/. */
let userSeq = 0;
const uniqueUser = () => `p1-${Date.now().toString(36)}-${userSeq++}`;

test("rotate-badge T1: only items with rotationCount > 1 carry the ⟳ badge in the decor panel", async ({ page }) => {
  await joinAsHost(page, uniqueUser());
  await openShopDecorate(page);
  // The panel remembers collapsed groups, so open every section before counting cards.
  await page.evaluate(() =>
    document.querySelectorAll<HTMLDetailsElement>("#decor-panel details.decor-section").forEach((s) => (s.open = true)),
  );
  const domItems = await page.evaluate(() =>
    [...document.querySelectorAll("#decor-panel .decor-item")].map((el) => ({
      label: el.querySelector(".name")?.textContent ?? "",
      badge: el.querySelector(".rotate-badge")?.textContent ?? "",
    })),
  );
  // Expected: one card per catalog item, badged with ⟳ iff the piece can be turned.
  const expected = DECORATION_CATALOG.filter((def) => !def.retired).map((def) => ({
    label: def.label,
    badge: rotationCount(def) > 1 ? "⟳" : "",
  }));
  const key = (item: { label: string; badge: string }) => `${item.label}\u0000${item.badge}`;
  expect(domItems.map(key).sort()).toStrictEqual(expected.map(key).sort());
});

// ---------------------------------------------------------------- only 4-view pieces can rotate

const SERVER = TEST_SERVER_URL;
const ADMIN_TOKEN = "test-admin-token";
const AUTH = { Authorization: `Bearer ${ADMIN_TOKEN}` };

type PlacedState = { id: string; kind: string; x: number; y: number; rotation: number };

/** The part of `window.__GAME__` these tests use (full shape: client/src/testHook.ts). */
type GameHook = {
  send(type: string, payload?: unknown): void;
  state: { decorations: Iterable<PlacedState> };
};

const decorationsOf = (page: Page) =>
  page.evaluate(() => {
    const g = (window as { __GAME__?: GameHook }).__GAME__;
    return g ? Array.from(g.state.decorations, (d) => ({ id: d.id, kind: d.kind, x: d.x, y: d.y, rotation: d.rotation })) : [];
  });

const buyDecoration = (page: Page, x: number, y: number, kind: string, rotation: number) =>
  page.evaluate(
    ([k, px, py, rot]) => (window as { __GAME__?: GameHook }).__GAME__?.send("buy_decoration", { kind: k, x: px, y: py, rotation: rot }),
    [kind, x, y, rotation] as const,
  );

/** A free shop-floor spot (10 px grid) where `kind` at `rotation` fits clear of `others`. */
function decorSpot(kind: string, others: PlacedState[], rotation = 0): { x: number; y: number } {
  const floor = DECOR_ROOMS[0].floor;
  for (let y = floor.minY; y <= floor.maxY; y += 10)
    for (let x = floor.minX; x <= floor.maxX; x += 10)
      if (canPlaceDecoration(kind, x, y, others, undefined, rotation)) return { x, y };
  throw new Error(`no free spot for ${kind}`);
}

test("only-4-views T1: only pieces with all 4 view images can rotate (decorate + build + custom)", () => {
  const hasFourViews = (def: (typeof DECORATION_CATALOG)[number]) =>
    (["front", "left", "back", "right"] as const).every((view) => def.views?.[view] !== undefined);

  for (const def of DECORATION_CATALOG) {
    const expected = def.rotation === "views" && hasFourViews(def) ? 4 : 1;
    expect(rotationCount(def), def.kind).toBe(expected);
    expect((def.rotation ?? "none") as string, def.kind).not.toBe("flip");
    expect((def.rotation ?? "none") as string, def.kind).not.toBe("rotate");
  }
  // Rugs lie flat: one artwork, no turning.
  for (const def of DECORATION_CATALOG.filter((d) => d.layer === "floor")) expect(rotationCount(def), def.kind).toBe(1);

  // Build mode follows the same rule: one-image furniture/props can't turn, 4-view furniture can.
  expect(buildRotationCount(getBuildTile("pine_s")!)).toBe(1);
  expect(buildRotationCount(getBuildTile("decor_bed_red_2")!)).toBe(1);
  expect(buildRotationCount(getBuildTile("decor_sofa_lilac")!)).toBe(4);

  // A custom piece sent with an old "flip" rotation loads as "none" (not rejected, never turns).
  const custom = parseCustomDecoration({
    kind: "custom_flip_probe",
    label: "Flip probe",
    price: 10,
    layer: "object",
    width: 20,
    height: 20,
    imageHeight: 20,
    rotation: "flip",
  });
  expect(custom?.rotation).toBe("none");
  expect(custom && rotationCount(custom)).toBe(1);
});

test("only-4-views T2: the server clamps a one-image piece to facing 0 but keeps a 4-view piece turned", async ({
  page,
  request,
}) => {
  const hostName = uniqueUser();
  try {
    await joinAsHost(page, hostName);
    const patch = await request.patch(`${SERVER}/admin/users/${encodeURIComponent(hostName)}/money`, {
      headers: AUTH,
      data: { set: 1000 },
    });
    expect(patch.status()).toBe(200);

    // Both buys ask for rotation 1: the bed has one image, the sofa has all 4 views.
    const bed = decorSpot("bed_red_2", []);
    await buyDecoration(page, bed.x, bed.y, "bed_red_2", 1);
    const sofa = decorSpot("sofa_lilac", [{ id: "bed", kind: "bed_red_2", x: bed.x, y: bed.y, rotation: 0 }], 1);
    await buyDecoration(page, sofa.x, sofa.y, "sofa_lilac", 1);

    await expect.poll(async () => (await decorationsOf(page)).length).toBe(2);
    await expect
      .poll(async () => {
        const pieces = await decorationsOf(page);
        const bedPiece = pieces.find((d) => d.kind === "bed_red_2");
        const sofaPiece = pieces.find((d) => d.kind === "sofa_lilac");
        return bedPiece && sofaPiece ? [bedPiece.rotation, sofaPiece.rotation] : [];
      })
      .toStrictEqual([0, 1]);
  } finally {
    await rm(shopFile(hostName), { force: true });
    await rm(userFile(hostName), { force: true });
  }
});

test("only-4-views T3: only 4-view pieces show the ⟳ badge in the decorate and build panels", async ({ page }) => {
  await joinAsHost(page, uniqueUser());

  // Decorate panel: read the badges by card name.
  await openShopDecorate(page);
  await page.evaluate(() =>
    document.querySelectorAll<HTMLDetailsElement>("#decor-panel details.decor-section").forEach((s) => (s.open = true)),
  );
  const decorBadges = (await page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll("#decor-panel .decor-item")].map((el) => [
        el.querySelector(".name")?.textContent ?? "",
        !!el.querySelector(".rotate-badge"),
      ]),
    ),
  )) as Record<string, boolean>;
  expect(decorBadges["Giường chăn đỏ thẫm"]).toBe(false);
  expect(decorBadges["Đôn gỗ"]).toBe(false);
  expect(decorBadges["Thảm bánh mì"]).toBe(false);
  expect(decorBadges["Sofa tím oải hương"]).toBe(true);
  expect(decorBadges["Kệ sách"]).toBe(true);

  // Build panel: turn the button off, walk out to the yard and turn it on again (the yard shows the Build panel).
  await page.locator("#build-btn").click();
  await page.evaluate(() => (window as { __GAME__?: { send(t: string, p?: unknown): void } }).__GAME__?.send("debug_warp", { x: 700, y: 1200 }));
  await expect(page.locator("#build-btn")).toHaveAttribute("title", /Xây/);
  await page.locator("#build-btn").click();
  await page.locator("#build-panel .build-item").first().waitFor();
  const buildBadges = (await page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll("#build-panel .build-item")].map((el) => [
        el.querySelector(".name")?.textContent ?? "",
        !!el.querySelector(".rotate-badge"),
      ]),
    ),
  )) as Record<string, boolean>;
  expect(buildBadges["Thông nhỏ"]).toBe(false);
  expect(buildBadges["Sofa tím oải hương"]).toBe(true);
});

type PetInfo = { id: string; kind: string; homeX: number; homeY: number; x: number; y: number; t: number; mode?: string; source?: string };
const petsOf = (page: Page) =>
  page.evaluate(() => (window as { __GAME__?: { pets(): PetInfo[] } }).__GAME__?.pets() ?? []);

test("PET T1: a pet cat roams by petPose, stands still while decorating, and the cage is placed too", async ({ page, request }) => {
  const name = uniqueUser();
  try {
    await joinAsHost(page, name);
    const patch = await request.patch(`${SERVER}/admin/users/${encodeURIComponent(name)}/money`, {
      headers: AUTH,
      data: { set: 5000 },
    });
    expect(patch.status()).toBe(200);
    await page.evaluate(
      (spawn) => (window as { __GAME__?: GameHook }).__GAME__?.send("debug_warp", spawn),
      SHOP_ENTRY_SPAWN,
    );

    const placedKinds: PlacedState[] = [];
    for (const kind of ["pet_cat_pochi", "pet_cage"]) {
      const spot = decorSpot(kind, placedKinds);
      await buyDecoration(page, spot.x, spot.y, kind, 0);
      await expect.poll(async () => (await decorationsOf(page)).length).toBe(placedKinds.length + 1);
      placedKinds.splice(0, placedKinds.length, ...(await decorationsOf(page)));
    }
    expect(placedKinds.map((d) => d.kind).sort()).toStrictEqual(["pet_cage", "pet_cat_pochi"]);

    // Step 1: decorating -> the cat stands on its spot.
    await openShopDecorate(page);
    await expect.poll(async () => (await petsOf(page)).length).toBe(1);
    await expect
      .poll(async () => {
        const [p] = await petsOf(page);
        return p.x === p.homeX && p.y === p.homeY;
      })
      .toBe(true);

    // Step 2: leave decorating -> the cat follows petPose within the roam radius.
    await page.locator("#build-btn").click();
    const def = getDecorationDef("pet_cat_pochi")!;
    const pet = def.pet!;
    let checked = 0;
    for (let i = 0; i < 6; i++) {
      await page.waitForTimeout(500);
      const [p] = await petsOf(page);
      expect(p.kind).toBe("pet_cat_pochi");
      expect(Math.abs(p.x - p.homeX)).toBeLessThanOrEqual(pet.roamRadius + 1);
      expect(Math.abs(p.y - p.homeY)).toBeLessThanOrEqual(pet.roamRadius + 1);
      const pose = petPose(petSeedOf(p.id), p.t, pet);
      const wantX = p.homeX + pose.dx;
      const wantY = p.homeY + pose.dy;
      // The client clamps the feet to the floor; only compare when the pose lies inside the clamp.
      if (Math.abs(p.x - wantX) <= 3 && Math.abs(p.y - wantY) <= 3) checked++;
    }
    expect(checked).toBeGreaterThan(0);
  } finally {
    await rm(shopFile(name), { force: true });
    await rm(userFile(name), { force: true });
  }
});

// ---------------------------------------------------------------- pet house (cat that sleeps and wakes)

const setMoneyOf = async (request: APIRequestContext, name: string, money: number) => {
  const r = await request.patch(`${SERVER}/admin/users/${encodeURIComponent(name)}/money`, { headers: AUTH, data: { set: money } });
  expect(r.status()).toBe(200);
};
const warpTo = (page: Page, x: number, y: number) =>
  page.evaluate(([px, py]) => (window as { __GAME__?: GameHook }).__GAME__?.send("debug_warp", { x: px, y: py }), [x, y] as const);

test("pet house T1: a pet_house placed by dragging from the decorate catalog roams, sleeps when nobody is near and wakes when a player returns", async ({
  page,
  request,
}) => {
  const name = uniqueUser();
  try {
    // petSleepSeconds shortens the 20 s idle time (test mode only).
    await page.goto("/?test=1&petSleepSeconds=2");
    await submitPlayerName(page, name);
    await page.locator("#create-btn").click();
    await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
    await setMoneyOf(request, name, 5000);
    await openShopDecorate(page);
    const card = page.locator("#decor-panel .decor-item", { hasText: "Chuồng mèo Pochi" });
    await page.evaluate(() =>
      document.querySelectorAll<HTMLDetailsElement>("#decor-panel details.decor-section").forEach((s) => (s.open = true)),
    );
    await card.scrollIntoViewIfNeeded();
    // A spot with room around it (the drop snaps to the grid, so a corner spot could round into a wall).
    const floor = DECOR_ROOMS[0].floor;
    let spot: { x: number; y: number } | undefined;
    for (let y = floor.maxY - 60; y >= floor.minY && !spot; y -= 10)
      for (let x = floor.minX + 60; x <= floor.maxX - 60 && !spot; x += 10) {
        const around = [-20, 0, 20].flatMap((dx) => [-20, 0, 20].map((dy) => canPlaceDecoration("pet_house", x + dx, y + dy, [], undefined, 0)));
        if (around.every(Boolean)) spot = { x, y };
      }
    if (!spot) throw new Error("no free spot for pet_house");
    const target = await page.evaluate(
      ([x, y]) => (window as { __GAME__?: { worldToScreen(x: number, y: number): { x: number; y: number } | null } }).__GAME__!.worldToScreen(x, y),
      [spot.x, spot.y] as const,
    );
    const box = (await card.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(target!.x, target!.y, { steps: 8 });
    await page.mouse.up();
    await expect.poll(async () => (await decorationsOf(page)).map((d) => d.kind)).toStrictEqual(["pet_house"]);
    await page.locator("#build-btn").click(); // leave the mode: the cat shows up

    // A player right next to the cat: it roams.
    await warpTo(page, spot.x, spot.y + 40);
    await expect.poll(async () => (await petsOf(page))[0]?.mode).toBe("roam");
    expect((await petsOf(page))[0].source).toBe("decor");

    // Everybody far away (the yard, > 150 px): the cat walks to its bed in front of the cage and sleeps.
    await warpTo(page, 700, 1200);
    await expect.poll(async () => (await petsOf(page))[0]?.mode, { timeout: 20_000 }).toBe("sleep");
    const [asleep] = await petsOf(page);
    expect(Math.abs(asleep.x - asleep.homeX)).toBeLessThanOrEqual(3);
    expect(asleep.y).toBeGreaterThan(asleep.homeY + 10); // below (in front of) the cage footprint centre

    // A player comes within 90 px: the cat wakes up.
    await warpTo(page, asleep.x, asleep.y + 40);
    await expect.poll(async () => (await petsOf(page))[0]?.mode).not.toBe("sleep");
  } finally {
    await rm(shopFile(name), { force: true });
    await rm(userFile(name), { force: true });
  }
});

test("pet house T3: the old pet pieces are gone from the decorate catalog and from the build panel, pet_house is in both", async ({ page }) => {
  await joinAsHost(page, uniqueUser());
  await openShopDecorate(page);
  const decorNames = await page.locator("#decor-panel .decor-item .name").allTextContents();
  expect(decorNames).toContain("Chuồng mèo Pochi");
  expect(decorNames).not.toContain("Mèo Pochi");
  expect(decorNames).not.toContain("Chuồng thú cưng");
  await page.locator("#build-btn").click();
  await warpTo(page, 700, 1200);
  await expect(page.locator("#build-btn")).toHaveAttribute("title", /Xây/);
  await page.locator("#build-btn").click();
  await expect(page.locator("#build-panel")).toBeVisible();
  await expect(page.locator('#build-panel button[data-tool="decor_pet_house"]')).toHaveCount(1);
  await expect(page.locator('#build-panel button[data-tool="decor_pet_cat_pochi"]')).toHaveCount(0);
  await expect(page.locator('#build-panel button[data-tool="decor_pet_cage"]')).toHaveCount(0);
});
