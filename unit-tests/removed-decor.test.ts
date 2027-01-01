// T35: 31 pieces left the catalog. Saves that still have them open, lose only those pieces and keep everything else.
import assert from "node:assert/strict";
import { existsSync, readdirSync, statSync } from "node:fs";
import { test } from "node:test";
import { DECORATION_CATALOG, getDecorationDef } from "../shared/src/decor.ts";
import { HOUSES } from "../shared/src/houses.ts";
import { DECOR_LIGHTS } from "../shared/src/lights.ts";
import { BUILD_TILES, HOUSE, areaOf, canBuildCell, getBuildTile, tileKey } from "../shared/src/world.ts";
import { parseShopSave } from "../server/src/persistence/ShopStore.ts";

const REMOVED = [
  "snake_plant_ball", "hanging_fern", "hanging_pothos", "dining_table_pink", "bench_white",
  "bed_red", "nightstand_lamp", "desk_book", "wardrobe", "grandfather_clock",
  "chest", "stove", "desk_typewriter", "floor_lamp_blue", "rug_lavender",
  "rug_red", "rug_yellow_check", "rug_lily_pad", "rug_monstera", "rug_meadow",
  "rug_pineapple", "art_night", "calendar_board", "tapestry", "bath_hook_rack",
  "counter_drawers", "stove_kitchen", "counter_sink", "dish_washer_steel", "counter_cream",
  "kitchen_island",
];

test("none of the 31 pieces can be bought, built or lit any more", () => {
  assert.equal(REMOVED.length, 31);
  assert.equal(new Set(REMOVED).size, 31);
  for (const kind of REMOVED) {
    assert.equal(getDecorationDef(kind), undefined, kind);
    assert.equal(getBuildTile(`decor_${kind}`), undefined, kind);
    assert.ok(!(kind in DECOR_LIGHTS), kind);
  }
});

test("an old save opens: the removed pieces are gone without a refund, all the others are untouched", () => {
  const kept = [
    { kind: "bed_red_2", x: 300, y: 400, rotation: 0 },
    { kind: "sofa_lilac", x: 500, y: 420, rotation: 1 },
    { kind: "noel_tree_small", x: 640, y: 300, rotation: 0 },
    { kind: "noel_lights", x: 200, y: 40, rotation: 0 },
    { kind: "pet_house", x: 700, y: 480, rotation: 0 },
    { kind: "rug_teal", x: 420, y: 350, rotation: 0 },
  ];
  const removed = REMOVED.map((kind, i) => ({ kind, x: 100 + i * 10, y: 300, rotation: 0 }));
  // Mixed together, so dropping one can't shift its neighbours.
  const decorations = removed.flatMap((piece, i) => (kept[i] ? [piece, kept[i]] : [piece]));

  // Outdoors the same furniture is built as `decor_<kind>` tiles.
  const cells: string[] = [];
  for (let cy = 0; cells.length < 80; cy++) for (let cx = 0; cx < 100; cx++) if (canBuildCell(cx, cy)) cells.push(tileKey(cx, cy, "structure"));
  const keptTiles = { [cells[0]]: "decor_bed_red_2", [cells[41]]: "decor_noel_snowman", [cells[62]]: "fence" };
  const tiles: Record<string, string> = { ...keptTiles };
  REMOVED.forEach((kind, i) => (tiles[cells[i + 1]] = `decor_${kind}`));

  const save = parseShopSave({ version: 1, money: 1234, rodLevel: 3, decorations, tiles, tileRotations: { [cells[0]]: 0 }, caught: { ca_ro: 2 } });
  assert.deepEqual(save.decorations, kept);
  assert.deepEqual(save.tiles, parseShopSave({ version: 1, money: 0, tiles: keptTiles }).tiles);
  assert.deepEqual(save.tiles, keptTiles);
  assert.equal(save.money, 1234);
  assert.equal(save.rodLevel, 3);
  // Saving and reading again changes nothing.
  assert.deepEqual(parseShopSave(JSON.parse(JSON.stringify(save))), save);
});

test("a furnished house opens the same way: the house and the other pieces in its room stay", () => {
  const inside = (kind: string, i: number) => ({ kind, x: HOUSE.x + 40 + i * 16, y: 240, rotation: 0 });
  const kept = ["bed_red_2", "sofa_lilac", "rug_teal"].map((kind, i) => inside(kind, 10 * i));
  assert.equal(areaOf(kept[0]), "house");
  const house = { kind: HOUSES[0].id, cx: 20, cy: 10 };
  const save = parseShopSave({ version: 1, money: 50, house, decorations: [...REMOVED.map(inside), ...kept] });
  assert.deepEqual(save.decorations, kept);
  assert.equal(save.house?.kind, house.kind);
  assert.equal(save.money, 50);
});

test("every catalog picture is on disk, and no decor picture is left without a piece", () => {
  const root = "client/public/";
  const used = new Set<string>();
  for (const def of DECORATION_CATALOG) for (const url of [def.image, ...Object.values(def.views ?? {})]) if (url) used.add(url);
  for (const url of used) assert.ok(existsSync(root + url.split("#")[0]), url); // `#name`: a piece of an atlas
  const files = (dir: string): string[] =>
    readdirSync(root + dir).flatMap((name) => (statSync(`${root}${dir}/${name}`).isDirectory() ? files(`${dir}/${name}`) : [`${dir}/${name}`]));
  const props = new Set(BUILD_TILES.map((t) => `assets/decor/yard/${t.image}.png`));
  const unused = files("assets/decor").filter((f) => f.endsWith(".png") && !f.startsWith("assets/decor/pets/") && !used.has(f) && !props.has(f));
  assert.deepEqual(unused, []);
});
