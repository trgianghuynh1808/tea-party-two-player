// Noel menu (T27): when the items are ordered, that every one can be made with the existing stations and served,
// and that the staff / chef NPCs make them too.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import {
  ALL_STATIONS,
  DEFAULT_EVENTS,
  DISHES,
  DRINKS,
  EMPTY_CUP,
  EMPTY_HAND,
  GamePhase,
  NOEL_ACTIVE,
  NOEL_ALL_PARTS,
  NOEL_GIFT_BOXES,
  NOEL_SPECIAL_MENU,
  RESTAURANT,
  RESTAURANT_STATIONS,
  StationType,
  VENUES,
  foodImage,
  foodKey,
  getDish,
  getDrink,
  getMenuItem,
  hasNoelPart,
  isValidPartial,
  makeCup,
  makeFood,
  matchServed,
  parseFood,
  planInteraction,
  planServeTable,
  servedItemFor,
  venueMenu,
  type StationDef,
  type Venue,
} from "@boba/shared";
import { noelParts } from "../server/src/noelExtras/eventState.js";
import { ChefBot } from "../server/src/shop/ChefBot.js";
import { StaffBot } from "../server/src/shop/StaffBot.js";

const DRINK_IDS = ["ginger_cinnamon_tea", "hot_cocoa"];
const DISH_IDS = ["yule_log"];
const ids = (venue: Venue, progress: number, parts?: number) => venueMenu(venue, progress, parts).map((i) => i.id);

test("event bits follow the config", () => {
  const noel = { ...DEFAULT_EVENTS.noel, enabled: true };
  assert.equal(noelParts(Date.now(), noel), NOEL_ALL_PARTS);
  assert.equal(noelParts(Date.now()), 0, "off by default");
  assert.equal(noelParts(0, { ...noel, enabled: false }), 0);
  assert.equal(noelParts(0, { ...noel, specialMenu: false }), NOEL_ACTIVE | NOEL_GIFT_BOXES);
  assert.equal(noelParts(0, { ...noel, giftBoxes: false }), NOEL_ACTIVE | NOEL_SPECIAL_MENU);
  assert.equal(noelParts(9, { ...noel, startAt: 10, endAt: 20 }), 0);
  assert.equal(noelParts(10, { ...noel, startAt: 10, endAt: 20 }), NOEL_ALL_PARTS);
  assert.equal(noelParts(20, { ...noel, startAt: 10, endAt: 20 }), 0);
  assert.equal(hasNoelPart(NOEL_SPECIAL_MENU, NOEL_SPECIAL_MENU), false, "no part without the event");
});

test("Noel items are ordered only while the special menu is on", () => {
  for (const off of [undefined, 0, NOEL_ACTIVE, NOEL_ACTIVE | NOEL_GIFT_BOXES]) {
    assert.deepEqual(ids("shop", 1, off), DRINKS.filter((d) => !d.event).map((d) => d.id));
    assert.deepEqual(ids("restaurant", 1, off), DISHES.filter((d) => !d.event).map((d) => d.id));
  }
  const on = NOEL_ACTIVE | NOEL_SPECIAL_MENU;
  assert.deepEqual(ids("shop", 0, on).filter((id) => getMenuItem(id)?.event), DRINK_IDS);
  assert.deepEqual(ids("restaurant", 1, on).filter((id) => getMenuItem(id)?.event), DISH_IDS);
});

test("recipes, ids and pictures are distinct and exist", () => {
  const all = [...DRINKS, ...DISHES];
  assert.equal(new Set(all.map((i) => i.id)).size, all.length);
  assert.equal(new Set(all.map((i) => servedItemFor(i.id))).size, all.length, "no two items look the same in the hand");
  for (const item of all) assert.equal(matchServed(servedItemFor(item.id))?.id, item.id);
  const files = [
    ...DRINK_IDS.map((id) => getDrink(id)!.image!),
    getDish("yule_log")!.image,
    foodImage("egg", ["blend"]),
    foodImage("egg", ["blend", "boil"]),
  ];
  assert.equal(new Set(files).size, 5);
  for (const f of files) {
    assert.ok(!f.startsWith("/"), f);
    assert.ok(existsSync(`client/public/${f}`), f);
  }
  assert.equal(foodImage("egg", ["fry"]), "assets/food/ing_egg_fried.png", "the omurice egg keeps its picture");
});

test("prices are a little above the old items of the same difficulty", () => {
  const best = (steps: number) => Math.max(...DRINKS.filter((d) => !d.event && d.steps.length === steps).map((d) => d.price));
  for (const id of DRINK_IDS) {
    const d = getDrink(id)!;
    assert.ok(d.price > best(d.steps.length) && d.price <= best(d.steps.length) + 5, id);
  }
  assert.ok(getDish("yule_log")!.price > getDish("steak")!.price && getDish("yule_log")!.price <= getDish("steak")!.price + 5);
});

/** A player's hands and the stations, driven by the same rules the server applies. */
class Kitchen {
  held = EMPTY_HAND;
  private readonly there = new Map<string, string>();

  use(find: (s: StationDef) => boolean, orderedDrinkIds: string[] = []) {
    const def = ALL_STATIONS.find(find) as StationDef;
    const stationItem = this.there.get(def.id) ?? EMPTY_HAND;
    const plan = planInteraction(def, { phase: GamePhase.Playing, held: this.held, stationItem, stationProgress: 1, orderedDrinkIds });
    assert.ok(plan.ok, plan.ok ? "" : `${def.id}: ${plan.reason}`);
    switch (plan.kind) {
      case "take_cup":
        this.held = EMPTY_CUP;
        break;
      case "add_ingredient":
        this.held = plan.nextItem;
        break;
      case "start_machine":
        // Finished at once: the machine added its ingredient.
        this.there.set(def.id, this.held === EMPTY_CUP ? makeCup([def.ingredient!]) : `${this.held},${def.ingredient}`);
        this.held = EMPTY_HAND;
        break;
      case "pick_up":
        this.held = stationItem;
        this.there.delete(def.id);
        break;
      case "set":
        this.held = plan.held;
        this.there.set(def.id, plan.start ? makeFood(`${foodKey(plan.station)}.${def.process}`) : plan.station);
        break;
    }
    return plan;
  }
}

test("a player can make and serve every Noel item, also with the menu switched off", () => {
  // planInteraction never looks at the event, so an order taken before the switch-off is still served.
  for (const id of DRINK_IDS) {
    const k = new Kitchen();
    k.use((s) => s.type === StationType.CupShelf);
    for (const step of getDrink(id)!.steps) {
      const machine = (s: StationDef) => s.type === StationType.Machine && s.ingredient === step;
      if (k.use(machine).kind === "start_machine") k.use(machine);
    }
    const plan = k.use((s) => s.id === "delivery_counter", [id]);
    assert.ok(plan.kind === "deliver" && plan.item.id === id);
    const table = planServeTable({ phase: GamePhase.Playing, held: k.held, orderedDrinkIds: [id] });
    assert.ok(table.ok && table.kind === "deliver" && table.item.id === id);
  }
  for (const id of DISH_IDS) {
    const dish = getDish(id)!;
    const k = new Kitchen();
    const lastCooker: string[] = [];
    for (const part of dish.parts) {
      const { food, steps } = parseFood(part)!;
      k.use((s) => s.food === food);
      steps.forEach((process, i) => {
        k.use((s) => s.process === process);
        if (i < steps.length - 1) k.use((s) => s.process === process);
        else lastCooker.push(process);
      });
    }
    k.use((s) => s.container === dish.container);
    for (const process of lastCooker) k.use((s) => s.process === process);
    const plan = k.use((s) => s.id === "r_delivery", [id]);
    assert.ok(plan.kind === "deliver" && plan.item.id === id);
  }
});

test("tea and juice still never mix", () => {
  assert.equal(isValidPartial(["black_tea", "orange"]), false);
  assert.equal(isValidPartial(["milk", "orange"]), false);
  assert.equal(isValidPartial(["milk"]), true, "cocoa starts with milk");
});

type Bot = StaffBot | ChefBot;
type Order = { id: string; tableId: string; timeLeft: number; pending: string[] };
/** Seconds until the bot serves an order, checking every position on the way. */
function secondsToServe(bot: Bot, orders: Order[], check: (bot: Bot) => void = () => {}): { seconds: number; id: string } {
  for (let t = 0; t < 200; t += 0.1) {
    const action = bot.tick(0.1, { working: true, orders, tables: new Map() });
    check(bot);
    if (action) return { seconds: t, id: "drinkId" in action ? action.drinkId : action.dishId };
  }
  throw new Error("never served");
}
const order = (id: string, tableId = "", timeLeft = 100): Order => ({ id: `o-${id}`, tableId, timeLeft, pending: [id] });

test("the tea shop staff makes the Noel drinks in time", () => {
  for (const id of DRINK_IDS) {
    const done = secondsToServe(new StaffBot(), [order(id)]);
    assert.equal(done.id, id);
    assert.ok(done.seconds < VENUES.shop.durationEnd, `${id} took ${done.seconds}s`);
  }
});

test("the chef makes the yule log in time without walking through a machine, and glass dishes come first", () => {
  const solid = RESTAURANT_STATIONS.filter((s) => s.type !== StationType.Counter);
  const done = secondsToServe(new ChefBot(), [order("yule_log")], (bot) => {
    const hit = solid.find((s) => Math.abs(bot.x - s.x) < s.width / 2 && Math.abs(bot.y - s.y) < s.height / 2);
    assert.equal(hit, undefined, `walks through ${hit?.id} at ${bot.x - RESTAURANT.x},${bot.y - RESTAURANT.y}`);
  });
  assert.equal(done.id, "yule_log");
  assert.ok(done.seconds < VENUES.restaurant.durationEnd, `took ${done.seconds}s`);

  const first = secondsToServe(new ChefBot(), [order("yule_log", "", 40), order("latte", "", 90)]);
  assert.equal(first.id, "latte");
});
