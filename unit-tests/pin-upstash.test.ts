// PINs over Upstash (a fake one), and what happens when it fails.
import assert from "node:assert/strict";
import { afterEach, before, beforeEach, test } from "node:test";
import { PinJoinError } from "@boba/shared";
import { PinService } from "../server/src/auth/PinService.ts";
import { pinSuite, newKey } from "./pinSuite.ts";

process.env.UPSTASH_REDIS_REST_URL = "http://fake-storage.invalid";
process.env.UPSTASH_REDIS_REST_TOKEN = "test";
// Imported after the env above is set: the storage backend is picked when the module loads.
let store: typeof import("../server/src/persistence/ShopStore.ts");
before(async () => void (store = await import("../server/src/persistence/ShopStore.ts")));

const SECRET = "boba:secret:pin";
const stored = new Map<string, string>();
/** What a command answers instead; `undefined` = the normal answer. */
let broken: (command: string, key: string, run: () => unknown) => Response | undefined = () => undefined;
globalThis.fetch = (async (_url: unknown, init: { body: string }) => {
  const [command, key, value, nx] = JSON.parse(init.body) as string[];
  const run = (): unknown => {
    if (command === "GET") return stored.get(key) ?? null;
    if (command === "DEL") return Number(stored.delete(key));
    assert.equal(command, "SET");
    if (nx !== undefined) assert.equal(nx, "NX");
    if (nx && stored.has(key)) return null;
    stored.set(key, value);
    return "OK";
  };
  return broken(command, key, run) ?? new Response(JSON.stringify({ result: run() }));
}) as unknown as typeof fetch;

const originalError = console.error;
let errors = "";
beforeEach(() => {
  errors = "";
  console.error = (...args: unknown[]) => void (errors += args.map((a) => (a instanceof Error ? a.stack : String(a))).join(" "));
});
afterEach(() => {
  broken = () => undefined;
  console.error = originalError;
});

pinSuite(() => store.pinStorage);

const down = () => new Response("{}", { status: 500 });
/** 200 with a body cut off on the way. */
const cut = () => new Response('{"resu');

test("storage that can't be read is neither a free name nor the end of a token", async () => {
  const pins = new PinService(store.pinStorage);
  const key = newKey();
  const set = await pins.set(key, "1234", "a");
  const token = set.ok ? set.token : "";
  const before = new Map(stored);
  for (const answer of [down, cut]) {
    broken = answer;
    assert.equal(await pins.access(key, token), "pin_unavailable");
    assert.equal(await pins.access(key, undefined), "pin_unavailable");
    await assert.rejects(pins.status(key, undefined));
    await assert.rejects(pins.set(key, "9999", "b"));
    await assert.rejects(pins.login(key, "1234", "b"));
    broken = () => undefined;
    assert.deepEqual(stored, before);
    assert.equal(await pins.access(key, token), "ok");
  }
  let failures = 1;
  broken = () => (failures-- > 0 ? down() : undefined);
  assert.equal(await pins.access(key, token), "ok", "one hiccup is retried");
});

test("failed storage costs no tries, and a try that can't be counted is not made", async () => {
  const pins = new PinService(store.pinStorage);
  const key = newKey();
  await pins.set(key, "1234", "a");
  broken = (command) => (command === "SET" ? down() : undefined);
  for (let i = 0; i < 30; i++) await assert.rejects(pins.login(key, "1234", "b"));
  broken = () => undefined;
  assert.equal((await pins.login(key, "1234", "b")).ok, true);
});

test("the secret is never replaced: not after a failed read, not when it is unreadable", async () => {
  const key = newKey();
  const set = await new PinService(store.pinStorage).set(key, "1234", "a");
  const token = set.ok ? set.token : "";
  const secret = stored.get(SECRET)!;
  for (const answer of [down, cut]) {
    const restarted = new PinService(store.pinStorage);
    broken = (command, k) => (k === SECRET && command === "GET" ? answer() : undefined);
    assert.equal(await restarted.access(key, token), "pin_unavailable");
    await assert.rejects(restarted.set(newKey(), "1234", "a"));
    broken = () => undefined;
    assert.equal(stored.get(SECRET), secret);
    assert.equal(await restarted.access(key, token), "ok", "asks again by itself");
  }
  stored.set(SECRET, '{"value":""}');
  await assert.rejects(new PinService(store.pinStorage).set(newKey(), "1234", "a"));
  assert.equal(stored.get(SECRET), '{"value":""}');
  stored.set(SECRET, secret);
});

test("a PIN that was stored although the answer got lost is set", async () => {
  const pins = new PinService(store.pinStorage);
  const key = newKey();
  broken = (command, k, run) => (command === "SET" && k.startsWith("boba:pin:") ? (run(), down()) : undefined);
  const set = await pins.set(key, "1234", "a");
  broken = () => undefined;
  assert.equal(set.ok && (await pins.access(key, set.token)), "ok");
});

test("errors that quote the command are logged without it", async () => {
  const pins = new PinService(store.pinStorage);
  broken = (command, key) => new Response(JSON.stringify({ error: `ERR quota, command was: [["${command}","${key}","hidden-value"]]` }), { status: 400 });
  assert.equal(await pins.access(newKey(), undefined), "pin_unavailable");
  assert.match(errors, /ERR quota/);
  assert.doesNotMatch(errors, /hidden-value/);
});

test("deleting a user frees the name", async () => {
  const pins = new PinService(store.pinStorage);
  const key = newKey();
  const user = await store.upsertUser(key, key);
  await pins.set(key, "1234", "a");
  await pins.login(key, "0000", "a");
  await store.deleteUserRecords(user);
  assert.deepEqual([...stored.keys()].filter((k) => k !== SECRET && stored.get(k)!.includes(key)), []);
  assert.deepEqual(await pins.status(key, undefined), { hasPin: false, authorized: true });
});

test("the way in: refused without the token, unavailable while storage is, and too late once a PIN was set meanwhile", async () => {
  const { endSessions, forgetRefusal, requirePlayer, stillAllowed } = await import("../server/src/rooms/playerAccess.ts");
  const pins = new PinService(store.pinStorage);
  const key = newKey();
  const pass = await requirePlayer(key, key, undefined);
  stillAllowed(key, key, pass);
  const set = await pins.set(key, "1234", "a");
  const token = set.ok ? set.token : "";
  endSessions(key);
  assert.throws(() => stillAllowed(key, key, pass), { code: PinJoinError.PIN_REQUIRED });
  stillAllowed(key, key, await requirePlayer(key, key, token));

  broken = down;
  await assert.rejects(requirePlayer(key, key, token), { code: PinJoinError.PIN_UNAVAILABLE });
  await assert.rejects(requirePlayer(key, key, undefined), { code: PinJoinError.PIN_UNAVAILABLE });
  // An old page asks every few seconds: storage is only read for the first of them, and for anyone with a token.
  let reads = 0;
  broken = () => void reads++;
  for (let i = 0; i < 5; i++) await assert.rejects(requirePlayer(key, key, undefined), { code: PinJoinError.PIN_REQUIRED, message: /tải lại trang/ });
  assert.equal(reads, 1);
  await requirePlayer(key, key, token);
  await pins.reset(key);
  forgetRefusal(key);
  await requirePlayer(key, key, undefined);
});
