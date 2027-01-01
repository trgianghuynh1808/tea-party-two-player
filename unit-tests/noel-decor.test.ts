// Christmas furniture: catalog shape, artwork, when it may be bought, and unknown kinds (T28). Pure, no server.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import {
  BUILD_TILES,
  DECORATION_CATALOG,
  DECOR_ROOMS,
  NOEL_ACTIVE,
  NOEL_ALL_PARTS,
  NOEL_GIFT_BOXES,
  NOEL_SPECIAL_MENU,
  TET_ALL_PARTS,
  canPlaceDecoration,
  eventSaleOpen,
  getBuildTile,
  seatSpots,
  bedSpots,
  getDecorationDef,
} from "@boba/shared";
import { eventSaleClosed } from "../server/src/noelExtras/furnitureSale.ts";
import { parseShopSave } from "../server/src/persistence/ShopStore.ts";

const noel = DECORATION_CATALOG.filter((d) => d.event === "noel");

test("8 to 12 Noel pieces, all in the Noel group; standing ones are also build tiles, rugs and wall art are not", () => {
  assert.ok(noel.length >= 8 && noel.length <= 12, String(noel.length));
  for (const d of noel) {
    assert.equal(d.category, "noel", d.kind);
    assert.equal(getBuildTile(`decor_${d.kind}`)?.event, d.layer === "object" ? "noel" : undefined, d.kind);
  }
  assert.equal(BUILD_TILES.filter((t) => t.event === "noel").length, noel.filter((d) => d.layer === "object").length);
});

test("artwork exists and is drawn at its own proportions", () => {
  for (const d of noel) {
    const file = new URL(`../client/public/${d.image}`, import.meta.url);
    assert.ok(existsSync(file), d.image);
    const png = readFileSync(file);
    const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)]; // saved at 2x
    assert.equal(d.layer === "object" ? d.imageHeight : d.height, h / 2, `${d.kind} height`);
    if (d.layer !== "object") assert.equal(d.width, w / 2, `${d.kind} width`);
  }
});

test("every piece fits in the tea shop and in the restaurant", () => {
  for (const d of noel)
    for (const room of DECOR_ROOMS) {
      const box = d.layer === "wall" ? room.wall : room.floor;
      let fits = false;
      for (let y = Math.ceil(box.minY / 10) * 10; y <= box.maxY && !fits; y += 10)
        for (let x = Math.ceil(box.minX / 10) * 10; x <= box.maxX && !fits; x += 10) fits = canPlaceDecoration(d.kind, x, y, []);
      assert.ok(fits, `${d.kind} in ${room.area}`);
    }
});

test("Noel pieces are only bought while the event is active; other pieces always", () => {
  for (const d of noel) {
    assert.ok(eventSaleOpen(d, NOEL_ACTIVE));
    assert.ok(eventSaleOpen(d, NOEL_ALL_PARTS));
    assert.ok(!eventSaleOpen(d, 0));
    assert.ok(!eventSaleOpen(d, NOEL_SPECIAL_MENU | NOEL_GIFT_BOXES));
    assert.equal(eventSaleClosed(d.kind, NOEL_ACTIVE, 0), undefined);
    assert.match(eventSaleClosed(d.kind, 0, TET_ALL_PARTS)!, /Noel/);
    if (d.layer === "object") assert.ok(eventSaleClosed(`decor_${d.kind}`, 0, 0));
  }
  for (const kind of ["chair", "decor_chair", "floor_wood", "erase", "no_such_kind", undefined, null, {}]) assert.equal(eventSaleClosed(kind, 0, 0), undefined);
});

test("a placed Noel piece survives saving and loading, whatever the event does", () => {
  const save = parseShopSave({ version: 1, money: 5, decorations: [{ kind: "noel_gifts", x: 300, y: 300, rotation: 0 }], tiles: { "s:20,20": "decor_noel_snowman" } });
  assert.deepEqual(save.decorations, [{ kind: "noel_gifts", x: 300, y: 300, rotation: 0 }]);
  assert.deepEqual(save.tiles, { "s:20,20": "decor_noel_snowman" });
});

test("a side that does not know a piece ignores it instead of failing", () => {
  const unknown = { id: "u", kind: "noel_future_piece", x: 300, y: 300, rotation: 0 };
  assert.equal(getDecorationDef(unknown.kind), undefined);
  assert.equal(canPlaceDecoration(unknown.kind, 300, 300, []), false);
  assert.equal(canPlaceDecoration("chair", 300, 300, [unknown]), canPlaceDecoration("chair", 300, 300, []));
  assert.deepEqual(seatSpots([unknown], [["s:20,20", "decor_noel_future_piece"]]), []);
  assert.deepEqual(bedSpots([unknown], [["s:20,20", "decor_noel_future_piece"]]), []);
  const save = parseShopSave({ version: 1, money: 5, decorations: [unknown, { kind: "chair", x: 200, y: 200 }], tiles: { "s:20,20": "decor_noel_future_piece" } });
  assert.deepEqual(save.decorations.map((d) => d.kind), ["chair"]);
  assert.deepEqual(save.tiles, {});
  assert.equal(save.money, 5);
});
