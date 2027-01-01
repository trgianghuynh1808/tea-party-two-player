// Event gifts in the player's shop (server/src/shop/SharedShop.ts): paid once per round, money and claim in one save.
import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { DEFAULT_EVENTS, MAX_GIFT_AMOUNT, sanitizeGiftClaims } from "../shared/src/events.ts";

process.env.UPSTASH_REDIS_REST_URL = "http://fake-storage.invalid";
process.env.UPSTASH_REDIS_REST_TOKEN = "test";

const stored = new Map<string, string>();
let failing = 0;
globalThis.fetch = (async (_url: unknown, init: { body: string }) => {
  const [command, key, value] = JSON.parse(init.body) as string[];
  if (failing > 0) {
    failing--;
    return new Response(JSON.stringify({ error: "down" }), { status: 500 });
  }
  let result: unknown = "OK";
  if (command === "SET") stored.set(key, value);
  else if (command === "GET") result = stored.get(key) ?? null;
  else if (command === "SCAN") result = ["0", [...stored.keys()].filter((k) => k.startsWith(value === undefined ? "" : "boba:shop:"))];
  return new Response(JSON.stringify({ result }));
}) as unknown as typeof fetch;

let SharedShop: typeof import("../server/src/shop/SharedShop.ts").SharedShop;
let claims: typeof import("../server/src/events/giftClaims.ts");
before(async () => {
  ({ SharedShop } = await import("../server/src/shop/SharedShop.ts"));
  claims = await import("../server/src/events/giftClaims.ts");
});
beforeEach(() => {
  failing = 0;
});
let seq = 0;
const open = async (id = `unit-gift-${seq++}`) => {
  const shop = new SharedShop(id);
  await shop.load();
  return shop;
};
const gift = (round: number, amount = 2000) => ({ round, amount });

test("the count reads saves once, then follows the live shops; a failed read is retried", async () => {
  stored.set("boba:shop:unit-old-save-1", JSON.stringify({ eventGifts: { noel: { round: 1, amount: 5, seen: true } } }));
  stored.set("boba:shop:unit-old-save-2", JSON.stringify({ money: 3 }));
  stored.set("boba:shop:unit-old-save-3", "{broken");
  failing = 1;
  await assert.rejects(claims.countGiftClaims("noel", 1));
  assert.equal(await claims.countGiftClaims("noel", 1), 1);
  const shop = await open();
  shop.claimEventGift("noel", gift(1));
  assert.equal(await claims.countGiftClaims("noel", 1), 2);
  shop.claimEventGift("noel", gift(2));
  assert.deepEqual([await claims.countGiftClaims("noel", 1), await claims.countGiftClaims("noel", 2)], [1, 1]);
  await shop.discard();
  assert.equal(await claims.countGiftClaims("noel", 2), 0);
});

test("one round pays once, exactly the configured amount; the card stays due until seen; a new round pays again", async () => {
  const shop = await open();
  shop.earn(10);
  const { gift: config } = DEFAULT_EVENTS.noel;
  assert.deepEqual(shop.claimEventGift("noel", config), { round: 1, amount: 2000, seen: false });
  assert.deepEqual(shop.claimEventGift("noel", config), { round: 1, amount: 2000, seen: false });
  assert.equal(shop.money, 2010);
  // A changed amount doesn't pay the same round again, and the card shows what was really paid.
  assert.equal(shop.claimEventGift("noel", gift(1, 9999))?.amount, 2000);
  shop.markEventGiftSeen("noel", 7); // not the round on the card
  assert.ok(shop.claimEventGift("noel", config));
  shop.markEventGiftSeen("noel", 1);
  assert.equal(shop.claimEventGift("noel", config), undefined);
  assert.equal(shop.claimEventGift("noel", gift(2, 5))?.round, 2);
  assert.equal(shop.claimEventGift("noel", gift(1)), undefined); // an older round never pays
  assert.equal(shop.money, 2015);
  await shop.discard();
});

test("the Tet and Noel gifts are each paid once, also after a restart", async () => {
  const shop = await open();
  const { gift: tet } = DEFAULT_EVENTS.tet;
  assert.equal(shop.claimEventGift("noel", gift(1, 10))?.amount, 10);
  for (let i = 0; i < 3; i++) assert.equal(shop.claimEventGift("tet", tet)?.amount, tet.amount);
  shop.markEventGiftSeen("tet", 1);
  assert.equal(shop.claimEventGift("tet", tet), undefined);
  assert.equal(shop.claimEventGift("noel", gift(1, 10))?.seen, false, "closing one card leaves the other");
  assert.equal(shop.money, 10 + tet.amount);
  await shop.flush();
  const again = await open(shop.shopId);
  assert.equal(again.claimEventGift("tet", tet), undefined);
  assert.equal(again.money, 10 + tet.amount);
  await Promise.all([shop.discard(), again.discard()]);
});

test("money and claim are in the same save, also after a failed write; a restart pays nothing more", async () => {
  const shop = await open();
  const error = console.error;
  console.error = () => {}; // logged on purpose
  failing = 1;
  shop.claimEventGift("noel", gift(1));
  await shop.flush();
  const key = `boba:shop:${shop.shopId}`;
  assert.equal(stored.has(key), false); // neither
  await shop.flushWithin(5000);
  console.error = error;
  const save = JSON.parse(stored.get(key)!);
  assert.deepEqual([save.money, save.eventGifts.noel.round], [2000, 1]); // both
  const again = await open(shop.shopId);
  assert.equal(again.claimEventGift("noel", gift(1))?.seen, false); // card due, no money
  assert.equal(again.money, 2000);
  await Promise.all([shop.discard(), again.discard()]);
});

test("restoring an older backup keeps the claim; unreadable claims are dropped", async () => {
  const shop = await open();
  shop.claimEventGift("noel", gift(3));
  shop.markEventGiftSeen("noel", 3);
  await shop.replace({ money: 50, eventGifts: { noel: { round: 1, amount: 1, seen: false } } });
  assert.equal(shop.claimEventGift("noel", gift(3)), undefined);
  assert.equal(shop.money, 50);
  await shop.replace({ money: 60 });
  assert.equal(shop.claimEventGift("noel", gift(3)), undefined);
  await shop.discard();
  assert.deepEqual(sanitizeGiftClaims({ noel: { round: "1" }, trung_thu: { round: 1 } }), {});
  assert.deepEqual(sanitizeGiftClaims({ noel: { round: 2.7, amount: 1e9, seen: 1 } }), { noel: { round: 2, amount: MAX_GIFT_AMOUNT, seen: false } });
  assert.deepEqual(sanitizeGiftClaims([]), {});
});
