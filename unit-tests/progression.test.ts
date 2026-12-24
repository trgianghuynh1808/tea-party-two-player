// Level <-> xp rules (shared/src/progression.ts) and the read-back check of admin writes (SharedShop.persistAndVerify).
import assert from "node:assert/strict";
import { test } from "node:test";
import { ADMIN_MAX_LEVEL, levelFromExp, minExpForLevel } from "@boba/shared";

process.env.UPSTASH_REDIS_REST_URL = "http://fake-storage.invalid";
process.env.UPSTASH_REDIS_REST_TOKEN = "test";

test("minExpForLevel is the exact start of each level", () => {
  assert.equal(minExpForLevel(1), 0);
  assert.equal(minExpForLevel(2), 50);
  assert.equal(minExpForLevel(3), 150);
  for (const level of [1, 2, 3, 10, ADMIN_MAX_LEVEL]) {
    const xp = minExpForLevel(level);
    assert.deepEqual(levelFromExp(xp), { level, into: 0, needed: 50 * level });
    if (level > 1) assert.equal(levelFromExp(xp - 1).level, level - 1);
  }
});

test("persistAndVerify rejects when storage gives back another xp or another money", async () => {
  const stored = new Map<string, string>();
  let tamper = (_save: { money: number; progress: { xp: number } }) => {};
  globalThis.fetch = (async (_url: unknown, init: { body: string }) => {
    const [command, key, value] = JSON.parse(init.body) as string[];
    if (command === "SET") {
      stored.set(key, value);
      return new Response(JSON.stringify({ result: "OK" }));
    }
    const raw = stored.get(key);
    if (raw === undefined) return new Response(JSON.stringify({ result: null }));
    const save = JSON.parse(raw);
    tamper(save);
    return new Response(JSON.stringify({ result: JSON.stringify(save) }));
  }) as unknown as typeof fetch;
  // Imported after the env above is set: the storage backend is picked when the module loads.
  const { SharedShop } = await import("../server/src/shop/SharedShop.ts");
  const shop = new SharedShop("unit-progression");
  await shop.load();
  shop.earn(20);
  shop.setExp(minExpForLevel(5));
  assert.deepEqual(await shop.persistAndVerify(), { shopId: shop.shopId, money: 20, xp: 500 });
  tamper = (save) => (save.progress.xp = 0);
  await assert.rejects(shop.persistAndVerify(), /0 xp/);
  tamper = (save) => (save.money = 1);
  await assert.rejects(shop.persistAndVerify(), /holds \$1 /);
  await shop.discard();
});
