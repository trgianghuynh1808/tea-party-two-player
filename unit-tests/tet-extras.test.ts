// Tet menu and furniture: ordered and sold by the Tet switches only, makeable with the existing stations, by the staff too.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import {
  ALL_STATIONS,
  BUILD_TILES,
  DECORATION_CATALOG,
  DECOR_ROOMS,
  DISHES,
  DRINKS,
  EMPTY_CUP,
  EMPTY_HAND,
  GamePhase,
  NOEL_ALL_PARTS,
  StationType,
  TET_ACTIVE,
  TET_ALL_PARTS,
  TET_ATLAS,
  TET_FURNITURE,
  TET_SPECIAL_MENU,
  VENUES,
  canPlaceDecoration,
  eventSaleOpen,
  foodKey,
  getBuildTile,
  getMenuItem,
  makeCup,
  makeFood,
  matchServed,
  parseFood,
  planInteraction,
  servedItemFor,
  tetPicture,
  venueMenu,
  type StationDef,
  type Venue,
} from "@boba/shared";
import { eventSaleClosed } from "../server/src/noelExtras/furnitureSale.ts";
import { ChefBot } from "../server/src/shop/ChefBot.ts";
import { StaffBot } from "../server/src/shop/StaffBot.ts";

const drinks = DRINKS.filter((d) => d.event === "tet");
const dishes = DISHES.filter((d) => d.event === "tet");
const furniture = DECORATION_CATALOG.filter((d) => d.event === "tet");

test("each event's special menu only brings its own items", () => {
  const events = (venue: Venue, noel: number, tet: number) => [...new Set(venueMenu(venue, 1, noel, tet).map((i) => i.event))];
  for (const venue of ["shop", "restaurant"] as const) {
    assert.deepEqual(events(venue, 0, 0), [undefined]);
    assert.deepEqual(events(venue, NOEL_ALL_PARTS, 0), [undefined, "noel"]);
    assert.deepEqual(events(venue, 0, TET_ALL_PARTS), [undefined, "tet"]);
    assert.deepEqual(events(venue, NOEL_ALL_PARTS, TET_ALL_PARTS & ~TET_SPECIAL_MENU), [undefined, "noel"]);
    assert.deepEqual(events(venue, 0, TET_SPECIAL_MENU), [undefined], "no part without the event");
  }
});

test("Tet furniture is sold by its own switch, whatever Noel does", () => {
  assert.ok(furniture.length >= 8);
  for (const d of furniture) {
    assert.equal(d.category, "tet", d.kind);
    assert.ok(eventSaleOpen(d, 0, TET_ACTIVE | TET_FURNITURE));
    for (const tet of [0, TET_FURNITURE, TET_ALL_PARTS & ~TET_FURNITURE]) {
      assert.ok(!eventSaleOpen(d, NOEL_ALL_PARTS, tet));
      assert.match(eventSaleClosed(d.kind, NOEL_ALL_PARTS, tet)!, /Tết/);
      if (d.layer === "object") assert.ok(eventSaleClosed(`decor_${d.kind}`, NOEL_ALL_PARTS, tet));
    }
    assert.equal(eventSaleClosed(d.kind, 0, TET_ALL_PARTS), undefined);
    assert.equal(getBuildTile(`decor_${d.kind}`)?.event, d.layer === "object" ? "tet" : undefined, d.kind);
    for (const room of DECOR_ROOMS) {
      const box = d.layer === "wall" ? room.wall : room.floor;
      let fits = false;
      for (let y = Math.ceil(box.minY / 10) * 10; y <= box.maxY && !fits; y += 10)
        for (let x = Math.ceil(box.minX / 10) * 10; x <= box.maxX && !fits; x += 10) fits = canPlaceDecoration(d.kind, x, y, []);
      assert.ok(fits, `${d.kind} in ${room.area}`);
    }
  }
  assert.equal(BUILD_TILES.filter((t) => t.event === "tet").length, furniture.filter((d) => d.layer === "object").length);
});

/** Makes one item with the rules the server applies and hands it in. */
function makeAndServe(id: string) {
  let held = EMPTY_HAND;
  const there = new Map<string, string>();
  const use = (find: (s: StationDef) => boolean) => {
    const def = ALL_STATIONS.find(find)!;
    const stationItem = there.get(def.id) ?? EMPTY_HAND;
    const plan = planInteraction(def, { phase: GamePhase.Playing, held, stationItem, stationProgress: 1, orderedDrinkIds: [id] });
    assert.ok(plan.ok, plan.ok ? "" : `${id} at ${def.id}: ${plan.reason}`);
    if (plan.kind === "take_cup") held = EMPTY_CUP;
    else if (plan.kind === "add_ingredient") held = plan.nextItem;
    else if (plan.kind === "start_machine") {
      there.set(def.id, held === EMPTY_CUP ? makeCup([def.ingredient!]) : `${held},${def.ingredient}`);
      held = EMPTY_HAND;
    } else if (plan.kind === "pick_up") {
      held = stationItem;
      there.delete(def.id);
    } else if (plan.kind === "set") {
      held = plan.held;
      there.set(def.id, plan.start ? makeFood(`${foodKey(plan.station)}.${def.process}`) : plan.station);
    }
    return plan;
  };
  const drink = drinks.find((d) => d.id === id);
  if (drink) {
    use((s) => s.type === StationType.CupShelf);
    for (const step of drink.steps) if (use((s) => s.ingredient === step).kind === "start_machine") use((s) => s.ingredient === step);
    return use((s) => s.id === "delivery_counter");
  }
  const dish = dishes.find((d) => d.id === id)!;
  // Every finished part waits on a counter of its own, then the container collects them.
  for (const [i, part] of dish.parts.entries()) {
    const { food, steps } = parseFood(part)!;
    use((s) => s.food === food);
    for (const process of steps) {
      use((s) => s.process === process);
      use((s) => s.process === process);
    }
    use((s) => s.id === `r_counter_${i + 1}`);
  }
  use((s) => s.container === dish.container);
  dish.parts.forEach((_part, i) => use((s) => s.id === `r_counter_${i + 1}`));
  return use((s) => s.id === "r_delivery");
}

test("a player can make and serve every Tet item, and nothing looks like another item", () => {
  const all = [...DRINKS, ...DISHES];
  assert.equal(new Set(all.map((i) => i.id)).size, all.length);
  assert.equal(new Set(all.map((i) => servedItemFor(i.id))).size, all.length);
  for (const { id } of [...drinks, ...dishes]) {
    assert.equal(matchServed(servedItemFor(id))?.id, id);
    assert.ok(!getMenuItem(id)!.price.toString().includes("."));
    const plan = makeAndServe(id);
    assert.ok(plan.kind === "deliver" && plan.item.id === id, id);
  }
});

test("the staff and the chef serve every Tet item before the customer leaves", () => {
  const seconds = (bot: StaffBot | ChefBot, id: string) => {
    const orders = [{ id: "o", tableId: "", timeLeft: 100, pending: [id] }];
    for (let t = 0; t < 200; t += 0.1) if (bot.tick(0.1, { working: true, orders, tables: new Map() })) return t;
    return Infinity;
  };
  for (const { id } of drinks) assert.ok(seconds(new StaffBot(), id) < VENUES.shop.durationEnd, id);
  for (const { id } of dishes) assert.ok(seconds(new ChefBot(), id) < VENUES.restaurant.durationEnd, `${id}: ${seconds(new ChefBot(), id)}`);
});

test("every Tet picture is a piece of the one atlas, at its own proportions; no loose file (the packs' licences forbid them)", () => {
  const atlas = JSON.parse(readFileSync("client/src/tet/atlas.json", "utf8")) as { size: number[]; pictures: Record<string, number[]> };
  const png = readFileSync(`client/public/${TET_ATLAS}`);
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], atlas.size);
  const piece = (url: string) => {
    const [file, name] = url.split("#");
    assert.equal(file, TET_ATLAS);
    assert.ok(atlas.pictures[name], url);
    return atlas.pictures[name];
  };
  for (const d of DECORATION_CATALOG.filter((d) => d.event === "tet")) {
    const [, , width, height] = piece(d.image!);
    assert.equal(d.layer === "object" ? d.imageHeight : d.height, height, `${d.kind} height`);
    if (d.layer !== "object") assert.equal(d.width, width, `${d.kind} width`);
  }
  const menu = [...DRINKS, ...DISHES].filter((i) => i.event === "tet");
  assert.equal(new Set(menu.map((i) => i.image)).size, 5);
  for (const item of menu) piece(item.image!);
  for (const name of ["li_xi_0", "li_xi_1"]) piece(tetPicture(name));
  const files = (dir: string) => (readdirSync(dir, { recursive: true }) as string[]).map((f) => `${dir}/${f}`);
  const loose = [...files("client/public/assets"), ...files("client/assets-src")].filter((f) => /\/tet\/.*\.(png|jpe?g|webp|gif)$/i.test(f));
  assert.deepEqual(loose, [`client/public/${TET_ATLAS}`]);
});
