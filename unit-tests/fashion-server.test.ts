// Fashion on the server: saves, untrusted messages, paying once, events, creation. No room and no storage writes.
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { FASHION_ITEMS, scaled, decodeLook, defaultLook, encodeLook, equip, needsCreation, shownLook, type FashionResultEvent } from "../shared/src/index.ts";
import { createPlayerCharacter, handleFashionMessage } from "../server/src/fashion/actions.ts";
import { setFashionEventSource } from "../server/src/fashion/events.ts";
import { mergeShopSave, parseShopSave } from "../server/src/persistence/ShopStore.ts";
import { SharedShop, type ShopEvent } from "../server/src/shop/SharedShop.ts";

/** Messages a broken or hostile client could send. */
const FASHION_MESSAGE_CASES: unknown[] = [
  undefined, null, 5, "buy", [], {}, { action: "nope" }, { action: "toString" },
  { action: "buy" }, { action: "buy", kind: "item", id: "__proto__" }, { action: "buy", kind: "item", id: ["ao_tim"] },
  { action: "buy", kind: "money", id: "ao_tim" }, { action: "buy", kind: "item", id: "dp_dau_bep" },
  { action: "buy", kind: "item", id: "ba_lo_trang" }, { action: "buy", kind: "hairColor", id: "x" },
  { action: "wear" }, { action: "wear", look: null }, { action: "wear", look: { base: "mai", items: {} } },
  { action: "save_outfit", index: 3 }, { action: "save_outfit", index: -1 }, { action: "save_outfit", index: "0" },
  { action: "wear_outfit" }, { action: "wear_outfit", index: 0.5 },
];

let shop: SharedShop;
let events: ShopEvent[];
const send = (payload: unknown): FashionResultEvent => handleFashionMessage(shop, payload);

beforeEach(async () => {
  shop = new SharedShop("unit-fashion-shop");
  await shop.discard(); // never written to storage
  shop.money = 100_000;
  events = [];
  shop.subscribe((e) => events.push(e));
});
afterEach(() => setFashionEventSource(() => true));

test("a save from before fashion keeps everything and has no character yet", () => {
  const old = { version: 1, money: 1234, rodLevel: 3, caught: { ca_ro: 2 }, decorations: [], tiles: {}, tileRotations: {}, progress: { xp: 77, harvests: 4 } };
  const save = parseShopSave(old);
  assert.equal(save.money, 1234);
  assert.equal(save.rodLevel, 3);
  assert.deepEqual(save.caught, { ca_ro: 2 });
  assert.equal(save.progress!.xp, 77);
  assert.equal(save.progress!.harvests, 4);
  assert.equal(needsCreation(save.wardrobe), true);
});

test("nothing works before the character exists, and creation happens once with one gift", () => {
  assert.equal(send({ action: "get" }).ok, true);
  assert.equal(send({ action: "buy", kind: "item", id: "ao_tim" }).error, "failed");
  assert.equal(shop.money, 100_000);
  assert.equal(createPlayerCharacter(shop, defaultLook("mai"), undefined, true), "invalid");
  assert.equal(createPlayerCharacter(shop, defaultLook("mai"), "ao_tim", true), "invalid");
  assert.equal(createPlayerCharacter(shop, { base: "mai" }, "kimono", true), "invalid");
  assert.equal(createPlayerCharacter(shop, defaultLook("mai"), "kimono", true), undefined);
  assert.equal(createPlayerCharacter(shop, defaultLook("khoa"), "gau", true), "created");
  assert.deepEqual(shop.wardrobe.owned, ["kimono"]);
  assert.equal(shop.wardrobe.look.base, "mai");
  assert.equal(shop.money, 100_000);
});

test("a new player gets no gift", () => {
  assert.equal(createPlayerCharacter(shop, defaultLook("tuan"), "kimono", false), undefined);
  assert.deepEqual(shop.wardrobe.owned, []);
});

test("buying twice pays once, wallet and wardrobe change together", () => {
  createPlayerCharacter(shop, defaultLook("mai"), undefined, false);
  const price = scaled(FASHION_ITEMS.ao_tim.price);
  const first = send({ action: "buy", kind: "item", id: "ao_tim", requestId: 7 });
  assert.deepEqual([first.ok, first.requestId], [true, 7]);
  const second = send({ action: "buy", kind: "item", id: "ao_tim", requestId: 8 });
  assert.deepEqual([second.ok, second.error, second.requestId], [false, "owned", 8]);
  assert.ok(second.wardrobe.owned.includes("ao_tim"));
  assert.equal(shop.money, 100_000 - price);
  assert.equal(events.filter((e) => e.type === "money").length, 1);
  assert.equal(shop.wardrobe.look.items.ao, undefined); // not put on by itself
});

test("not enough money, by one, changes nothing", () => {
  createPlayerCharacter(shop, defaultLook("mai"), undefined, false);
  shop.money = scaled(FASHION_ITEMS.ao_tim.price) - 1;
  const before = shop.wardrobe;
  assert.equal(send({ action: "buy", kind: "item", id: "ao_tim" }).error, "money");
  assert.equal(shop.wardrobe, before);
  shop.money += 1;
  assert.equal(send({ action: "buy", kind: "item", id: "ao_tim" }).ok, true);
  assert.equal(shop.money, 0);
});

test("wearing: owned looks only, outfits are kept", () => {
  createPlayerCharacter(shop, defaultLook("mai"), undefined, false);
  const wanted = equip(shop.wardrobe.look, "ao_tim");
  assert.equal(send({ action: "wear", look: wanted }).error, "failed");
  send({ action: "buy", kind: "item", id: "ao_tim" });
  assert.equal(send({ action: "wear", look: { ...wanted, base: "khoa" } }).error, "failed");
  assert.equal(send({ action: "wear", look: wanted }).ok, true);
  assert.equal(shop.wardrobe.look.items.ao, "ao_tim");
  assert.equal(send({ action: "save_outfit", index: 1 }).ok, true);
  assert.equal(send({ action: "wear", look: defaultLook("mai") }).ok, true);
  assert.equal(send({ action: "wear_outfit", index: 0 }).error, "failed");
  assert.equal(send({ action: "wear_outfit", index: 1 }).ok, true);
  assert.equal(shop.wardrobe.look.items.ao, "ao_tim");
});

test("an event item is sold only while its event is on, and stays wearable after", () => {
  createPlayerCharacter(shop, defaultLook("mai"), undefined, false);
  setFashionEventSource(() => false);
  assert.deepEqual(send({ action: "get" }).activeEvents, []);
  assert.equal(send({ action: "buy", kind: "item", id: "non_noel" }).error, "not_for_sale");
  setFashionEventSource((id) => id === "noel");
  assert.deepEqual(send({ action: "get" }).activeEvents, ["noel"]);
  assert.equal(send({ action: "buy", kind: "item", id: "non_noel" }).ok, true);
  setFashionEventSource(() => false);
  assert.equal(send({ action: "wear", look: equip(shop.wardrobe.look, "non_noel") }).ok, true);
});

test("malformed messages are refused and change nothing", () => {
  createPlayerCharacter(shop, defaultLook("mai"), undefined, false);
  const before = shop.wardrobe;
  for (const payload of FASHION_MESSAGE_CASES) {
    assert.equal(send(payload).ok, false, JSON.stringify(payload));
    assert.equal(shop.wardrobe, before);
    assert.equal(shop.money, 100_000);
  }
});

test("save, load and admin restore", () => {
  createPlayerCharacter(shop, defaultLook("linh"), "kimono", true);
  const save = parseShopSave(JSON.parse(JSON.stringify(shop.snapshot())));
  assert.deepEqual(save.wardrobe, shop.wardrobe);
  // Money only, or a backup from before the character: the character stays.
  assert.deepEqual(mergeShopSave({ money: 5 }, save).wardrobe, save.wardrobe);
  assert.deepEqual(mergeShopSave({ wardrobe: { created: false } }, save).wardrobe, save.wardrobe);
  const other = { ...save.wardrobe!, owned: ["ao_tim"] };
  assert.deepEqual(mergeShopSave({ wardrobe: other }, save).wardrobe!.owned, ["ao_tim"]);
});

test("Player.look survives the trip; a player without a character is still drawable", () => {
  createPlayerCharacter(shop, defaultLook("tuan"), undefined, false);
  assert.deepEqual(decodeLook(encodeLook(shop.wardrobe.look)), shop.wardrobe.look);
  for (const bad of ["", undefined, "{", "null", "[]"]) assert.equal(decodeLook(bad).base, "mai");
  const none = parseShopSave({}).wardrobe!;
  assert.equal(shownLook(none, "female").base, "mai");
  assert.equal(shownLook(none, "male").base, "khoa");
});
