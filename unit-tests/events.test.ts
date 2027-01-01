// Seasonal event config on the server (server/src/events/EventStore.ts): defaults, cleaning, saving with retries.
import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { DEFAULT_EVENTS, EVENT_PARTS, hasMoneyGift, MAX_GIFT_AMOUNT, MAX_GIFT_MESSAGE_LENGTH, sanitizeEvents } from "../shared/src/events.ts";
import { NOEL_ACTIVE, NOEL_ALL_PARTS, NOEL_GIFT_BOXES, NOEL_SPECIAL_MENU } from "../shared/src/noelExtras.ts";
import { TET_ACTIVE, TET_ALL_PARTS, TET_FURNITURE, TET_GIFT_BOXES, TET_SPECIAL_MENU } from "../shared/src/tetExtras.ts";

process.env.UPSTASH_REDIS_REST_URL = "http://fake-storage.invalid";
process.env.UPSTASH_REDIS_REST_TOKEN = "test";
delete process.env.EVENTS_DEFAULT;
delete process.env.EVENTS_RECORD;

const KEY = "boba:events:config";
const stored = new Map<string, string>();
let failing = 0;
globalThis.fetch = (async (_url: unknown, init: { body: string }) => {
  const [command, key, value] = JSON.parse(init.body) as string[];
  if (failing > 0) {
    failing--;
    return new Response(JSON.stringify({ error: "down" }), { status: 500 });
  }
  if (command === "SET") stored.set(key, value);
  return new Response(JSON.stringify({ result: command === "GET" ? (stored.get(key) ?? null) : "OK" }));
}) as unknown as typeof fetch;

// Imported after the env above is set: the storage backend is picked when the module loads.
let store: typeof import("../server/src/events/EventStore.ts");
before(async () => {
  store = await import("../server/src/events/EventStore.ts");
});
beforeEach(async () => {
  stored.clear();
  failing = 0;
  delete process.env.EVENTS_DEFAULT;
  await store.loadEvents();
});
const saved = () => JSON.parse(stored.get(KEY) ?? "{}").noel;

/** What an admin who runs only Noel has saved. */
const noelOnly = { noel: { ...DEFAULT_EVENTS.noel, enabled: true }, tet: { ...DEFAULT_EVENTS.tet, enabled: false } };
const running = () => [store.isEventRunning("tet"), store.isEventRunning("noel")];

test("nothing saved: Tet is on without an end, Noel off; EVENTS_DEFAULT=off only changes that default", async () => {
  assert.deepEqual(store.eventConfig("tet"), DEFAULT_EVENTS.tet);
  assert.deepEqual(store.eventConfig("noel"), DEFAULT_EVENTS.noel);
  assert.equal(store.isEventRunning("tet", Date.now() + 1e12), true);
  assert.deepEqual(running(), [true, false]);
  process.env.EVENTS_DEFAULT = "off";
  await store.loadEvents();
  assert.deepEqual(running(), [false, false]);
  assert.equal(DEFAULT_EVENTS.tet.enabled, true);
  stored.set(KEY, JSON.stringify(DEFAULT_EVENTS));
  await store.loadEvents();
  assert.deepEqual(running(), [true, false]);
});

test("a config from before Tet: Tet starts and Noel ends, its other settings stay; the admin's next choice lasts", async () => {
  const older = { noel: { ...noelOnly.noel, snow: false, gift: { ...noelOnly.noel.gift, round: 4 } } };
  stored.set(KEY, JSON.stringify(older));
  for (let start = 0; start < 2; start++) {
    await store.loadEvents();
    assert.deepEqual(running(), [true, false]);
  }
  assert.deepEqual(store.eventConfig("noel"), { ...older.noel, enabled: false });
  await store.updateEvent("noel", { enabled: true });
  await store.loadEvents();
  assert.deepEqual(running(), [false, true]);
  // A server that starts with events off (e2e) keeps such a config as it is.
  process.env.EVENTS_DEFAULT = "off";
  stored.set(KEY, JSON.stringify(older));
  await store.loadEvents();
  assert.deepEqual(running(), [false, true]);
});

test("one event at a time: switching one on switches the other off, other changes leave the choice alone", async () => {
  stored.set(KEY, JSON.stringify(noelOnly));
  await store.loadEvents();
  await store.updateEvent("tet", { theme: false });
  assert.deepEqual(running(), [false, true]);
  await store.updateEvent("tet", { enabled: true });
  assert.deepEqual(running(), [true, false]);
  assert.equal(saved().enabled, false);
  await store.updateEvent("noel", { enabled: true });
  assert.deepEqual(running(), [false, true]);
  await store.updateEvent("tet", { fireworks: false });
  await store.replayGift("tet", 1);
  assert.deepEqual(running(), [false, true]);
});

test("choosing an event, another and none keeps every setting and the gift rounds", async () => {
  await store.updateEvent("noel", { snow: false, gift: { amount: 300 } });
  await store.replayGift("noel", 1);
  const settings = () => (["tet", "noel"] as const).map((id) => ({ ...store.eventConfig(id), enabled: null }));
  const before = settings();
  for (const [id, expected] of [["noel", [false, true]], ["tet", [true, false]], [null, [false, false]], ["tet", [true, false]], ["noel", [false, true]]] as const) {
    await store.selectEvent(id);
    await store.loadEvents();
    assert.deepEqual(running(), expected);
    assert.deepEqual(settings(), before);
  }
});

test("a saved config with both on keeps Tet, and Noel's settings", async () => {
  const noel = { ...noelOnly.noel, snow: false, gift: { ...noelOnly.noel.gift, round: 3 } };
  stored.set(KEY, JSON.stringify({ noel, tet: DEFAULT_EVENTS.tet }));
  for (const mode of ["", "off"]) {
    process.env.EVENTS_DEFAULT = mode;
    await store.loadEvents();
    assert.deepEqual(running(), [true, false]);
    assert.deepEqual(store.eventConfig("noel"), { ...noel, enabled: false });
  }
});

test("a server without Tet never switches it on in a newer client; each event holds its own switches only", () => {
  assert.deepEqual([sanitizeEvents(noelOnly).noel.enabled, sanitizeEvents({ noel: noelOnly.noel }).tet.enabled], [true, false]);
  for (const tet of [null, 1, "on"]) assert.equal(sanitizeEvents({ tet }).tet.enabled, false);
  const { noel, tet } = sanitizeEvents({ noel: { furniture: true, fireworks: true }, tet: { snow: true, furniture: false } });
  const switches = (config: object) => Object.keys(config).filter((key) => key !== "enabled" && key !== "gift").sort();
  assert.deepEqual([switches(noel), switches(tet)], [[...EVENT_PARTS.noel].sort(), [...EVENT_PARTS.tet].sort()]);
  assert.equal(tet.furniture, false);
});

test("the Tet switches reach the rooms' event bits at once", async () => {
  const { noelParts, tetParts } = await import("../server/src/noelExtras/eventState.ts");
  assert.deepEqual([tetParts(Date.now()), noelParts(Date.now())], [TET_ALL_PARTS, 0]);
  await store.updateEvent("tet", { specialMenu: false });
  assert.equal(tetParts(Date.now()), TET_ACTIVE | TET_GIFT_BOXES | TET_FURNITURE);
  await store.updateEvent("tet", { specialMenu: true, furniture: false, giftBoxes: false });
  assert.equal(tetParts(Date.now()), TET_ACTIVE | TET_SPECIAL_MENU);
  await store.updateEvent("tet", { enabled: false });
  assert.equal(tetParts(Date.now()), 0);
});

test("a change is stored and read back on the next start, a corrupt record falls back to the default", async () => {
  await store.updateEvent("noel", { enabled: false, snow: false, gift: { amount: 500 } });
  await store.loadEvents();
  const config = store.eventConfig("noel");
  assert.deepEqual([config.enabled, config.snow, config.theme, config.gift.amount], [false, false, true, 500]);
  stored.set(KEY, "{oops");
  await store.loadEvents();
  assert.deepEqual(store.eventConfig("noel"), DEFAULT_EVENTS.noel);
});

test("a config saved before the menu and gift box switches existed has both on", async () => {
  const { specialMenu: _menu, giftBoxes: _boxes, ...older } = DEFAULT_EVENTS.noel;
  stored.set(KEY, JSON.stringify({ ...noelOnly, noel: { ...older, enabled: true, theme: false } }));
  await store.loadEvents();
  const { theme, specialMenu, giftBoxes } = store.eventConfig("noel");
  assert.deepEqual([theme, specialMenu, giftBoxes], [false, true, true]);
  const { noelParts } = await import("../server/src/noelExtras/eventState.ts");
  assert.equal(noelParts(Date.now()), NOEL_ALL_PARTS);
});

test("the menu and gift box switches reach the rooms' event bits at once", async () => {
  const { noelParts } = await import("../server/src/noelExtras/eventState.ts");
  await store.updateEvent("noel", { enabled: true });
  await store.updateEvent("noel", { specialMenu: false });
  assert.equal(noelParts(Date.now()), NOEL_ACTIVE | NOEL_GIFT_BOXES);
  await store.updateEvent("noel", { specialMenu: true, giftBoxes: false });
  assert.equal(noelParts(Date.now()), NOEL_ACTIVE | NOEL_SPECIAL_MENU);
  await store.updateEvent("noel", { enabled: false });
  assert.equal(noelParts(Date.now()), 0);
});

test("bad values keep the current ones, numbers are clamped, the round cannot be set", async () => {
  const start = Date.now() + 1000;
  await store.updateEvent("noel", { enabled: true, startAt: start, endAt: start + 1000 });
  const config = await store.updateEvent("noel", {
    enabled: "no", theme: 0, extra: 1, startAt: "x", endAt: 1e300,
    gift: { amount: 1e12, message: "a".repeat(5000), round: 99 },
  });
  assert.ok(config);
  assert.deepEqual([config.enabled, config.theme, "extra" in config], [true, true, false]);
  assert.deepEqual([config.startAt, config.endAt], [start, start + 1000]);
  assert.deepEqual([config.gift.amount, config.gift.message.length, config.gift.round], [MAX_GIFT_AMOUNT, MAX_GIFT_MESSAGE_LENGTH, 1]);
  assert.equal((await store.updateEvent("noel", { gift: { amount: -5 } }))?.gift.amount, 0);
  assert.equal((await store.updateEvent("noel", { gift: [] }))?.gift.amount, 0);
});

test("dates: null clears, an end before the start changes nothing", async () => {
  const now = Date.now();
  await store.updateEvent("noel", { enabled: true, startAt: now + 1000, endAt: now + 2000 });
  assert.equal(await store.updateEvent("noel", { endAt: now + 500, snow: false }), undefined);
  assert.equal(store.eventConfig("noel").snow, true);
  assert.deepEqual([999, 1000, 2000].map((t) => store.isEventRunning("noel", now + t)), [false, true, false]);
  await store.updateEvent("noel", { startAt: null, endAt: null });
  assert.deepEqual([saved().startAt, saved().endAt], [undefined, undefined]);
  assert.equal(store.isEventRunning("noel", now), true);
});

test("replaying the gift raises the round once per round seen", async () => {
  assert.equal((await store.replayGift("noel", 1))?.gift.round, 2);
  assert.equal(await store.replayGift("noel", 1), undefined);
  assert.equal(saved().gift.round, 2);
});

test("Tet has no money gift: off by default, and a change can't switch it on", async () => {
  assert.deepEqual([hasMoneyGift("tet"), hasMoneyGift("noel"), DEFAULT_EVENTS.tet.gift.enabled], [false, true, false]);
  const config = await store.updateEvent("tet", { theme: false, gift: { enabled: true, amount: 9 } });
  assert.deepEqual([config?.theme, config?.gift], [false, DEFAULT_EVENTS.tet.gift]);
});

test("failed writes: the change applies at once and is retried until stored", async () => {
  const error = console.error;
  console.error = () => {}; // logged on purpose
  try {
    failing = 2;
    await store.updateEvent("noel", { enabled: false });
    assert.equal(store.isEventRunning("noel"), false);
    assert.equal(store.hasUnsavedEvents(), true);
    await store.updateEvent("noel", { snow: false });
    const deadline = Date.now() + 8000;
    while (store.hasUnsavedEvents() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepEqual([saved().enabled, saved().snow], [false, false]);
    // Stopping while storage is down: the last chance also retries.
    failing = 2;
    await store.updateEvent("noel", { enabled: true });
    await store.flushEventsWithin(6000);
    assert.equal(saved().enabled, true);
    // A read that fails at startup is retried instead of falling back to the default.
    stored.set(KEY, JSON.stringify({ noel: { enabled: false } }));
    failing = 1;
    await store.loadEvents();
    assert.equal(store.isEventRunning("noel"), false);
  } finally {
    console.error = error;
  }
});
