// Customers' and staff's clothes (client/src/fashion/npcLooks.ts): pure, no browser.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { CHEF_LOOK, LIVESTOCK_LOOKS, STAFF_LOOK, guestLook, npcHat, setNpcHatSource, withNpcHat } from "../client/src/fashion/npcLooks";
import { getFashionItem, layersOf } from "../shared/src/fashion";

afterEach(() => setNpcHatSource(() => undefined));

test("a customer looks the same for everyone in the room, and differs per seat, order and room", () => {
  assert.deepEqual(guestLook("roomA", "order_1", 0), guestLook("roomA", "order_1", 0));
  const seen = new Set<string>();
  for (const room of ["roomA", "roomB"]) {
    for (let order = 1; order <= 50; order++) {
      for (let i = 0; i < 4; i++) seen.add(JSON.stringify(guestLook(room, `order_${order}`, i)));
    }
  }
  assert.ok(seen.size > 390, `${seen.size} different customers out of 400`);
});

test("customers are dressed, and wear nothing rare, uniformed or from an event", () => {
  for (let order = 0; order < 1000; order++) {
    const look = guestLook("room", `order_${order}`, 0);
    assert.ok(look.items.bo || (look.items.ao && look.items.quan), JSON.stringify(look));
    assert.ok(look.items.giay);
    assert.doesNotMatch(look.items.lung ?? "", /^(canh|ao_choang)_/);
    for (const id of layersOf(look)) {
      const item = getFashionItem(id)!;
      assert.ok(item.rarity !== "hiem" && !item.npcOnly && !item.event, id);
    }
  }
});

test("staff and chef wear their uniforms", () => {
  assert.equal(STAFF_LOOK.items.bo, "dp_phuc_vu");
  assert.equal(CHEF_LOOK.items.bo, "dp_dau_bep");
  assert.equal(CHEF_LOOK.items.mu, "mu_bep");
  for (const look of [STAFF_LOOK, CHEF_LOOK]) for (const id of layersOf(look)) assert.ok(getFashionItem(id), id);
});

test("the event hat goes over a look only while the event names a real hat", () => {
  assert.equal(npcHat(), "");
  assert.equal(withNpcHat(CHEF_LOOK, npcHat()), CHEF_LOOK);
  let on = true;
  setNpcHatSource(() => (on ? "non_noel" : undefined));
  assert.equal(npcHat(), "non_noel");
  const festive = withNpcHat(CHEF_LOOK, npcHat());
  assert.equal(festive.items.mu, "non_noel");
  assert.equal(festive.items.bo, "dp_dau_bep");
  assert.equal(CHEF_LOOK.items.mu, "mu_bep"); // the uniform itself is untouched
  on = false;
  assert.equal(npcHat(), "");
  for (const bad of ["ao_len_noel", "no_such_item", ""]) {
    setNpcHatSource(() => bad);
    assert.equal(npcHat(), "", bad);
  }
});

test("Tet: khăn vấn on everyone, áo dài on whoever is not dressed for work", () => {
  const customer = withNpcHat(guestLook("room", "order", 1), "khan_van");
  assert.equal(customer.items.mu, "khan_van");
  assert.match(customer.items.bo ?? "", /^ao_dai_/);
  assert.deepEqual(withNpcHat(guestLook("room", "order", 1), "khan_van"), customer);
  for (const look of [STAFF_LOOK, CHEF_LOOK, LIVESTOCK_LOOKS.braids]) {
    const dressedUp = withNpcHat(look, "khan_van");
    assert.equal(dressedUp.items.mu, "khan_van");
    assert.equal(dressedUp.items.bo, look.items.bo);
  }
});
