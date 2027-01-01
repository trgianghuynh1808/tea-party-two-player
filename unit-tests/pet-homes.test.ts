// The pets were first sold alone, on a smaller footprint: homes must not push away or drop anything a save holds.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { DECOR_ROOMS, canPlaceDecoration, decorationsForSale, getDecorationDef, type PlacedDecoration } from "@boba/shared";
import type { SharedShop as Shop } from "../server/src/shop/SharedShop.ts";

const realFetch = globalThis.fetch;
const PETS = decorationsForSale().filter((d) => d.pet).map((d) => d.kind);
/** As tightly as the old 28x16 pets could stand: side by side, along the floor's edges, against other furniture. */
const PIECES: PlacedDecoration[] = [];
for (const { floor } of DECOR_ROOMS)
  for (const y of [floor.maxY - 8, floor.maxY - 28, floor.minY + 228])
    for (let x = floor.minX + 14; x <= floor.maxX - 14; x += 28) {
      const kinds = [...(PIECES.length % 5 === 4 ? ["pet_cage"] : []), PETS[PIECES.length % PETS.length]];
      const kind = kinds.find((k) => canPlaceDecoration(k, x, y, PIECES, undefined, 0, true));
      if (kind) PIECES.push({ id: String(PIECES.length), kind, x, y, rotation: 0 });
    }
let SharedShop: typeof Shop;
before(async () => {
  // The storage backend is picked when the module loads.
  process.env.UPSTASH_REDIS_REST_URL = "http://fake-storage.invalid";
  process.env.UPSTASH_REDIS_REST_TOKEN = "test";
  const save = { version: 1, money: 0, decorations: PIECES.map(({ kind, x, y }) => ({ kind, x, y, rotation: 0 })) };
  globalThis.fetch = (async (_url: unknown, init: { body: string }) => {
    const [command] = JSON.parse(init.body) as string[];
    return new Response(JSON.stringify({ result: command === "GET" ? JSON.stringify(save) : "OK" }));
  }) as unknown as typeof fetch;
  ({ SharedShop } = await import("../server/src/shop/SharedShop.ts"));
});
after(() => void (globalThis.fetch = realFetch));

test("every pet of an old save stays exactly where it was", async () => {
  assert.ok(PIECES.length > 60 && PETS.every((k) => PIECES.some((p) => p.kind === k)));
  const shop = new SharedShop("unit-pet-homes");
  await shop.load();
  const spot = ({ kind, x, y }: { kind: string; x: number; y: number }) => `${kind} ${x},${y}`;
  assert.deepEqual(shop.snapshot().decorations.map(spot), PIECES.map(spot));
  shop.discard();
});

test("a pet bought now needs the room its home takes", () => {
  const { floor } = DECOR_ROOMS[0];
  const [x, y] = [(floor.minX + floor.maxX) / 2, floor.maxY - 60];
  const def = getDecorationDef("pet_corgi")!;
  const beside = [{ id: "a", kind: "pet_rabbit", x, y, rotation: 0 }];
  assert.ok(!canPlaceDecoration("pet_corgi", x + def.width - 1, y, beside));
  assert.ok(canPlaceDecoration("pet_corgi", x + def.width, y, beside));
});
