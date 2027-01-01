// The PIN rules (server/src/auth/PinService.ts), run over each real storage backend by pin-file.test.ts and pin-upstash.test.ts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { usernameKey, normalizeUsername } from "@boba/shared";
import { ADDRESS_RULE, NAME_RULE, PinService, SET_RULE, type PinStorage } from "../server/src/auth/PinService.ts";

export const keyOf = (name: string) => usernameKey(normalizeUsername(name)!);
let seq = 0;
export const newKey = () => keyOf(`pin-${process.pid}-${seq++}`);
const tokenOf = (result: { ok: boolean; token?: string }) => {
  assert.equal(result.ok, true, JSON.stringify(result));
  return result.token!;
};

export function pinSuite(storage: () => PinStorage): void {
  const clock = { now: 1_800_000_000_000 };
  const service = (over: Partial<PinStorage> = {}) => new PinService({ ...storage(), ...over }, () => clock.now);

  test("set, then the right and the wrong PIN", async () => {
    const pins = service();
    const key = newKey();
    assert.deepEqual(await pins.status(key, undefined), { hasPin: false, authorized: true });
    assert.deepEqual(await pins.login(key, "0042", "a"), { ok: false, error: "no_pin" });
    const first = tokenOf(await pins.set(key, "0042", "a"));
    assert.deepEqual(await pins.status(key, undefined), { hasPin: true, authorized: false });
    assert.deepEqual(await pins.login(key, "0043", "a"), { ok: false, error: "wrong_pin", triesLeft: 4, retryAfterMs: 0 });
    const second = tokenOf(await pins.login(key, "0042", "a"));
    assert.notEqual(first, second);
    for (const token of [first, second]) assert.equal(await pins.access(key, token), "ok");
    assert.deepEqual(await pins.set(key, "9999", "b"), { ok: false, error: "already_set" });
    // Another process: same secret, same answers.
    assert.equal(await service().access(key, first), "ok");
    assert.equal((await service().login(key, "9999", "b")).ok, false);
  });

  test("capitals, spaces and composed letters are the same player", async () => {
    const pins = service();
    const token = tokenOf(await pins.set(keyOf(`Ngọc  Bé ${process.pid}`.normalize("NFD")), "1234", "a"));
    assert.equal(await pins.access(keyOf(` NGỌC BÉ ${process.pid}`), undefined), "pin_required");
    assert.equal(await pins.access(keyOf(` NGỌC BÉ ${process.pid}`), token), "ok");
  });

  test("forged tokens, another player's and those from before a reset are refused", async () => {
    const pins = service();
    const [key, other] = [newKey(), newKey()];
    const token = tokenOf(await pins.set(key, "1111", "a"));
    const others = tokenOf(await pins.set(other, "1111", "a"));
    const [device, mac] = token.split(".");
    const bad: unknown[] = [others, "", device, `${device}.`, `${others.split(".")[0]}.${mac}`, `${device}.${"A".repeat(43)}`, `${token}x`, null, 1, {}, [token]];
    for (const forged of bad) assert.equal(await pins.access(key, forged), "pin_required", JSON.stringify(forged));

    await pins.reset(key);
    assert.equal(await pins.access(key, undefined), "ok", "free again");
    const renewed = tokenOf(await pins.set(key, "1111", "a")); // the same digits
    assert.equal(await pins.access(key, token), "pin_required");
    assert.equal(await pins.access(key, renewed), "ok");
  });

  test("wrong tries lock the name, longer each time, over a restart and from every address", async () => {
    let pins = service();
    const key = newKey();
    const token = tokenOf(await pins.set(key, "5678", "owner"));
    for (let i = 1; i < NAME_RULE.free; i++) assert.equal((await pins.login(key, "0000", `x${i}`)).ok, false);
    assert.deepEqual(await pins.login(key, "0000", "y"), { ok: false, error: "wrong_pin", triesLeft: 0, retryAfterMs: NAME_RULE.lockMs });
    pins = service();
    assert.deepEqual(await pins.login(key, "5678", "z"), { ok: false, error: "locked", retryAfterMs: NAME_RULE.lockMs });
    assert.equal(await pins.access(key, token), "ok", "a known device is never locked out");
    assert.equal((await pins.describe(key)).lockedMs, NAME_RULE.lockMs);
    for (let lock = NAME_RULE.lockMs, i = 0; i < 10; i++) {
      clock.now += lock;
      lock = Math.min(lock * 2, NAME_RULE.maxLockMs);
      assert.deepEqual(await pins.login(key, "0000", `w${i}`), { ok: false, error: "wrong_pin", triesLeft: 0, retryAfterMs: lock });
    }
    clock.now += NAME_RULE.maxLockMs;
    tokenOf(await pins.login(key, "5678", "z"));
    const after = await pins.login(key, "0000", "z");
    assert.equal(after.ok === false && after.error === "wrong_pin" && after.triesLeft, 4, "the right PIN clears the count");
    await pins.reset(key);
    assert.deepEqual(await pins.describe(key), { hasPin: false, createdAt: null, lockedMs: 0 });
  });

  test("many wrong tries at once get no more guesses than one by one", async () => {
    const pins = service();
    const key = newKey();
    await pins.set(key, "5678", "owner");
    const results = await Promise.all(Array.from({ length: 30 }, (_, i) => pins.login(key, `1${String(i).padStart(3, "0")}`, `m${i}`)));
    assert.equal(results.filter((r) => !r.ok && r.error === "wrong_pin").length, NAME_RULE.free);
  });

  test("one address can't go through many names, signing in to one's own doesn't help", async () => {
    const pins = service();
    const mine = newKey();
    await pins.set(mine, "1234", "home");
    for (let i = 0; i < ADDRESS_RULE.free; i++) {
      const key = newKey();
      await pins.set(key, "5678", `owner${i}`);
      assert.equal((await pins.login(key, "0000", "attacker")).ok, false);
      if (i < ADDRESS_RULE.free - 1) tokenOf(await pins.login(mine, "1234", "attacker"));
    }
    assert.deepEqual(await pins.login(mine, "1234", "attacker"), { ok: false, error: "locked", retryAfterMs: ADDRESS_RULE.lockMs });
    tokenOf(await pins.login(mine, "1234", "home"));
    clock.now += ADDRESS_RULE.lockMs;
    tokenOf(await pins.login(mine, "1234", "attacker"));
  });

  test("one address can't take every name", async () => {
    const pins = service();
    for (let i = 0; i < SET_RULE.free; i++) tokenOf(await pins.set(newKey(), "1234", "grabber"));
    assert.deepEqual(await pins.set(newKey(), "1234", "grabber"), { ok: false, error: "locked", retryAfterMs: SET_RULE.lockMs });
    tokenOf(await pins.set(newKey(), "1234", "someone else"));
  });

  test("two servers set a PIN at the same time: one wins and only its PIN counts", async () => {
    const key = newKey();
    // Both have seen "no PIN" before either writes.
    let seen = 0;
    let go = () => {};
    const both = new Promise<void>((resolve) => (go = resolve));
    const readPin = async (k: string) => {
      const record = await storage().readPin(k);
      if (++seen === 2) go();
      await both;
      return record;
    };
    const results = await Promise.all([service({ readPin }).set(key, "1111", "a"), service({ readPin }).set(key, "2222", "b")]);
    assert.equal(results.filter((r) => r.ok).length, 1);
    const winner = results[0].ok ? "1111" : "2222";
    const pins = service();
    tokenOf(await pins.login(key, winner, "c"));
    assert.equal((await pins.login(key, winner === "1111" ? "2222" : "1111", "c")).ok, false);
    for (const r of results) if (r.ok) assert.equal(await pins.access(key, r.token), "ok");
  });

  test("the secret is made once, however many servers start together", async () => {
    const made = await Promise.all(Array.from({ length: 5 }, (_, i) => storage().secret(`${i}`.repeat(43))));
    assert.equal(new Set(made).size, 1);
    assert.equal(await storage().secret("z".repeat(43)), made[0]);
  });
}
