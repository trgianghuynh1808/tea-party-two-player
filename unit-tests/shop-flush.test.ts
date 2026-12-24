// Shop saves survive failing and slow storage (server/src/shop/SharedShop.ts). The storage is a fake Upstash server.
import assert from "node:assert/strict";
import { afterEach, before, beforeEach, mock, test } from "node:test";
import type { ShopEvent, SharedShop as Shop } from "../server/src/shop/SharedShop.ts";

process.env.UPSTASH_REDIS_REST_URL = "http://fake-storage.invalid";
process.env.UPSTASH_REDIS_REST_TOKEN = "test";
// Imported after the env above is set: the storage backend is picked when the module loads.
let SharedShop: typeof Shop;
let mergeShopSave: typeof import("../server/src/persistence/ShopStore.ts").mergeShopSave;
before(async () => {
  ({ SharedShop } = await import("../server/src/shop/SharedShop.ts"));
  ({ mergeShopSave } = await import("../server/src/persistence/ShopStore.ts"));
});

const stored = new Map<string, string>();
/** What each SET does, in order: fail, or wait before storing. SETs past the list store right away. */
let script: ("fail" | Promise<void>)[] = [];
let writes = 0;
const reply = (result: unknown, status = 200) => new Response(JSON.stringify({ result }), { status });

globalThis.fetch = (async (_url: unknown, init: { body: string }) => {
  const [command, key, value] = JSON.parse(init.body) as string[];
  if (command === "GET") return reply(stored.get(key) ?? null);
  assert.equal(command, "SET");
  writes++;
  const step = script.shift();
  if (step === "fail") return reply(null, 500);
  await step;
  stored.set(key, value);
  return reply("OK");
}) as unknown as typeof fetch;

let shop: Shop;
let seq = 0;
const originalError = console.error;
const saved = () => JSON.parse(stored.get(`boba:shop:${shop.shopId}`) ?? "{}");
/** A promise and the function that resolves it. */
function gate(): { wait: Promise<void>; open: () => void } {
  let open = () => {};
  const wait = new Promise<void>((resolve) => (open = resolve));
  return { wait, open };
}
const nextTurn = () => new Promise((resolve) => setTimeout(resolve, 10));

beforeEach(async () => {
  console.error = () => {}; // failed writes are logged on purpose
  script = [];
  writes = 0;
  shop = new SharedShop(`unit-flush-${seq++}`);
  await shop.load();
});
afterEach(async () => {
  await shop.discard();
  console.error = originalError;
});

test("two failed writes are retried by themselves and the newest state is stored", async () => {
  script = ["fail", "fail"];
  shop.earn(10);
  await shop.flush();
  assert.equal(shop.hasUnsavedChanges(), true);
  shop.earn(5); // a change during the backoff
  const deadline = Date.now() + 8000;
  while (shop.hasUnsavedChanges() && Date.now() < deadline) await nextTurn();
  assert.equal(writes, 3);
  assert.equal(saved().money, 15);
});

/** Change the shop every 500 ms of fake time for `ms`; returns when (fake ms from the start) each write began. */
async function changeNonStop(ms: number): Promise<number[]> {
  const settle = () => new Promise((resolve) => setImmediate(resolve)); // not mocked: lets the fake storage answer
  const times: number[] = [];
  for (let t = 0; t < ms; t += 500) {
    shop.earn(1);
    for (let i = 0; i < 5; i++) {
      const before = writes;
      mock.timers.tick(100);
      for (let n = 0; n < 5; n++) await settle();
      if (writes > before) times.push(t + (i + 1) * 100);
    }
  }
  return times;
}

test("changes that never pause are still written within 15 s of the first unsaved one", async () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_800_000_000_000 });
  try {
    assert.deepEqual(await changeNonStop(31_000), [15_000, 30_000]);
    assert.equal(saved().money, 60);
    // Once the changes pause, the usual 1 s debounce writes the rest.
    mock.timers.tick(1000);
    await new Promise((resolve) => setImmediate(resolve));
    await shop.flushWithin(0);
    assert.equal(saved().money, 62);
  } finally {
    mock.timers.reset();
  }
});

test("while storage fails, changes that never pause don't shorten the retry backoff", async () => {
  script = ["fail", "fail", "fail"];
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_800_000_000_000 });
  try {
    // First try after 15 s, then 1, 2 and 4 s later; the fourth one works and the 15 s limit applies again.
    assert.deepEqual(await changeNonStop(37_500), [15_000, 16_000, 18_000, 22_000, 37_000]);
    assert.equal(saved().money, 74);
  } finally {
    mock.timers.reset();
  }
});

test("overlapping writes run one after the other and end with the newest state", async () => {
  const slow = gate();
  script = [slow.wait];
  shop.earn(10);
  const first = shop.flush();
  await nextTurn();
  shop.earn(20);
  const second = shop.flush();
  await nextTurn();
  assert.equal(writes, 1, "the second write must wait for the first");
  slow.open();
  await Promise.all([first, second]);
  assert.equal(writes, 2);
  assert.equal(saved().money, 30);
  assert.equal(shop.hasUnsavedChanges(), false);
});

test("closing a room during a write waits for it and for the changes made meanwhile", async () => {
  const slow = gate();
  script = [slow.wait, "fail"];
  shop.earn(10);
  void shop.flush();
  await nextTurn();
  shop.earn(7);
  const closing = shop.flushWithin(5000);
  await nextTurn();
  slow.open();
  assert.equal(await closing, true);
  assert.equal(saved().money, 17);
});

test("closing gives up at the time limit, keeping the changes marked unsaved", async () => {
  const stuck = gate();
  script = [stuck.wait];
  shop.earn(10);
  const started = Date.now();
  assert.equal(await shop.flushWithin(100), false);
  assert.ok(Date.now() - started < 1000);
  assert.equal(shop.hasUnsavedChanges(), true);
  stuck.open();
  assert.equal(await shop.flushWithin(1000), true);
  assert.equal(saved().money, 10);
});

test("a failed admin write rejects but is still retried", async () => {
  script = ["fail"];
  shop.earn(10);
  await assert.rejects(shop.persistAndVerify());
  assert.equal(await shop.flushWithin(3000), true);
  assert.equal(saved().money, 10);
});

test("discard waits for the write on its way and nothing is written afterwards", async () => {
  const slow = gate();
  script = [slow.wait];
  shop.earn(10);
  void shop.flush();
  await nextTurn();
  shop.earn(5);
  let discarded = false;
  const done = shop.discard().then(() => (discarded = true));
  await nextTurn();
  assert.equal(discarded, false);
  slow.open();
  await done;
  await shop.flush();
  assert.equal(writes, 1);
});

test("replace without some fields keeps EXP, rod, fish log and garden, and tells the rooms", async () => {
  shop.recordProgress({ xp: 120, harvests: 3 });
  shop.rodLevel = 3;
  shop.farm.plots[0].owned = true;
  const events: ShopEvent[] = [];
  shop.subscribe((event) => events.push(event));
  await shop.replace({ money: 500, decorations: [] });
  assert.equal(shop.money, 500);
  assert.equal(shop.progress.xp, 120);
  assert.equal(shop.rodLevel, 3);
  assert.equal(shop.farm.plots[0].owned, true);
  assert.equal(saved().progress.xp, 120);
  assert.equal(saved().rodLevel, 3);

  await shop.replace({ rodLevel: 4, progress: { xp: 200 }, caught: {} });
  assert.equal(shop.money, 500);
  assert.deepEqual([shop.progress.xp, shop.progress.harvests], [200, 3]);
  const last = (type: ShopEvent["type"]) => events.filter((e) => e.type === type).at(-1);
  assert.deepEqual(last("rodLevel"), { type: "rodLevel", level: 4 });
  assert.equal((last("progress") as { progress: { xp: number } }).progress.xp, 200);
  assert.ok(last("caught"));
});

test("unreadable fields in an uploaded save keep the current value", () => {
  const current = { ...shop.snapshot(), money: 40, rodLevel: 2 };
  for (const body of [undefined, null, "x", {}, { money: "5", rodLevel: null, progress: { xp: "9" }, decorations: 1 }]) {
    assert.deepEqual(mergeShopSave(body, current), mergeShopSave(current, current));
    assert.equal(mergeShopSave(body, current).money, 40);
  }
});
