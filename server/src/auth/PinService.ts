import { createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { AddressThrottle, NO_TRIES, countTry, parseTries, waitMs, type ThrottleRule, type Tries } from "./throttle.js";

/**
 * The PIN of each username key and the device tokens that stand for it.
 *
 * - Stored per name: scrypt(HMAC(secret, name + PIN), own salt). The secret is made once and kept in storage.
 * - A token is `<random>.<HMAC(secret, name + generation + random)>`. The generation is drawn when the PIN is set, so a
 *   PIN that was reset and set again accepts no older token.
 * - Every check reads storage: two servers run side by side during a deploy. What can't be read is an error, never
 *   "has no PIN"; setting a PIN uses a write that only succeeds for the first one (createPin).
 * - PINs, tokens and the secret are never logged.
 */
export interface PinRecord {
  version: 1;
  key: string;
  salt: string;
  hash: string;
  generation: string;
  createdAt: string;
}

/** Every method rejects when storage can't be read or written. */
export interface PinStorage {
  /** Parsed JSON, not validated; undefined = there is none. */
  readPin(key: string): Promise<unknown>;
  /** Store only if there is none; false = there is one, left alone. */
  createPin(key: string, record: PinRecord): Promise<boolean>;
  deletePin(key: string): Promise<void>;
  readTries(key: string): Promise<unknown>;
  writeTries(key: string, tries: Tries): Promise<void>;
  deleteTries(key: string): Promise<void>;
  /** The saved secret, or `fresh` once that is stored as the first one. */
  secret(fresh: string): Promise<string>;
}

/** `pin_unavailable`: storage can't be read right now, let them try again and keep their token. */
export type PinAccess = "ok" | "pin_required" | "pin_unavailable";

export type PinSetResult = { ok: true; token: string } | { ok: false; error: "already_set" } | { ok: false; error: "locked"; retryAfterMs: number };
export type PinLoginResult =
  | { ok: true; token: string }
  | { ok: false; error: "no_pin" }
  | { ok: false; error: "wrong_pin"; triesLeft: number; retryAfterMs: number }
  | { ok: false; error: "locked"; retryAfterMs: number };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Wrong PINs for one name, from anywhere; kept in storage, a restart does not forgive them. At most some 24 a day. */
export const NAME_RULE: ThrottleRule = { free: 5, lockMs: 30_000, maxLockMs: HOUR, forgetMs: 24 * HOUR };
/** Wrong PINs from one network, for any name: a family or a café shares one. */
export const ADDRESS_RULE: ThrottleRule = { free: 20, lockMs: MINUTE, maxLockMs: HOUR, forgetMs: 6 * HOUR };
/** PINs set from one network, so nobody takes every name of the leaderboard in one go. */
export const SET_RULE: ThrottleRule = { free: 20, lockMs: 10 * MINUTE, maxLockMs: HOUR, forgetMs: HOUR };

const TOKEN = /^([\w-]{16})\.([\w-]{43})$/;
const READ_RETRY_MS = 300;

const same = (a: Buffer, b: Buffer): boolean => a.length === b.length && timingSafeEqual(a, b);

function parseRecord(key: string, raw: unknown): PinRecord | undefined {
  if (raw === undefined) return undefined;
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<PinRecord>;
  const texts = [r.salt, r.hash, r.generation].every((text) => typeof text === "string" && text);
  // Not "no PIN": that would hand the name to the next one who asks. An admin reset clears it.
  if (r.version !== 1 || r.key !== key || !texts) throw new Error("Corrupt PIN record");
  return r as PinRecord;
}

export class PinService {
  private loadedSecret?: Promise<Buffer>;
  /** Work on one name runs one after the other, so wrong tries are all counted. */
  private readonly queues = new Map<string, Promise<unknown>>();
  private readonly logins: AddressThrottle;
  private readonly sets: AddressThrottle;

  constructor(
    private readonly storage: PinStorage,
    private readonly now: () => number = () => Date.now(),
  ) {
    this.logins = new AddressThrottle(ADDRESS_RULE, now);
    this.sets = new AddressThrottle(SET_RULE, now);
  }

  /** Rejects when storage can't be read. */
  async status(key: string, token: unknown): Promise<{ hasPin: boolean; authorized: boolean }> {
    const record = await this.read(key);
    return { hasPin: !!record, authorized: !record || (await this.isToken(record, token)) };
  }

  /** May whoever sent this token act as this name? Never rejects. */
  async access(key: string, token: unknown): Promise<PinAccess> {
    for (let retry = false; ; retry = true) {
      try {
        return (await this.status(key, token)).authorized ? "ok" : "pin_required";
      } catch (err) {
        if (retry) {
          console.error("[pin] can't check a player", err);
          return "pin_unavailable";
        }
        await new Promise((resolve) => setTimeout(resolve, READ_RETRY_MS));
      }
    }
  }

  /** Give a name without a PIN its first one. `pin` passed isPin. */
  async set(key: string, pin: string, address: string): Promise<PinSetResult> {
    const attempt = this.sets.take(address);
    if (attempt.waitMs) return { ok: false, error: "locked", retryAfterMs: attempt.waitMs };
    let created = false;
    try {
      return await this.inTurn(key, async () => {
        if (await this.read(key)) return { ok: false, error: "already_set" };
        const secret = await this.secret();
        const salt = randomBytes(16);
        const record: PinRecord = {
          version: 1,
          key,
          salt: salt.toString("base64url"),
          hash: (await this.hash(secret, key, pin, salt)).toString("base64url"),
          generation: randomBytes(16).toString("base64url"),
          createdAt: new Date(this.now()).toISOString(),
        };
        created = await this.create(key, record);
        return created ? { ok: true, token: this.newToken(secret, record) } : { ok: false, error: "already_set" };
      });
    } finally {
      if (!created) attempt.undo();
    }
  }

  /** `pin` passed isPin. */
  async login(key: string, pin: string, address: string): Promise<PinLoginResult> {
    const attempt = this.logins.take(address);
    if (attempt.waitMs) return { ok: false, error: "locked", retryAfterMs: attempt.waitMs };
    let wrong = false;
    try {
      return await this.inTurn(key, async () => {
        const record = await this.read(key);
        if (!record) return { ok: false, error: "no_pin" };
        const before = parseTries(await this.storage.readTries(key));
        const wait = waitMs(before, NAME_RULE, this.now());
        if (wait) return { ok: false, error: "locked", retryAfterMs: wait };
        const secret = await this.secret();
        // Counted before looking: a try that can't be counted is not made.
        const tries = countTry(before, NAME_RULE, this.now());
        await this.storage.writeTries(key, tries);
        const hash = await this.hash(secret, key, pin, Buffer.from(record.salt, "base64url"));
        if (!same(hash, Buffer.from(record.hash, "base64url"))) {
          wrong = true;
          return { ok: false, error: "wrong_pin", triesLeft: Math.max(0, NAME_RULE.free - tries.count), retryAfterMs: waitMs(tries, NAME_RULE, this.now()) };
        }
        await this.storage.deleteTries(key).catch((err) => console.error("[pin] can't clear the tries of a player", err));
        return { ok: true, token: this.newToken(secret, record) };
      });
    } finally {
      if (!wrong) attempt.undo();
    }
  }

  /** Admin: the name has no PIN any more, and no token or lock. Also clears a record that can't be read. */
  reset(key: string): Promise<void> {
    return this.inTurn(key, async () => {
      await this.storage.deletePin(key);
      await this.storage.deleteTries(key);
    });
  }

  /** Admin. Rejects when storage can't be read. */
  async describe(key: string): Promise<{ hasPin: boolean; createdAt: string | null; lockedMs: number }> {
    const record = await this.read(key);
    const tries = record ? parseTries(await this.storage.readTries(key)) : NO_TRIES;
    return { hasPin: !!record, createdAt: record?.createdAt ?? null, lockedMs: waitMs(tries, NAME_RULE, this.now()) };
  }

  private async read(key: string): Promise<PinRecord | undefined> {
    return parseRecord(key, await this.storage.readPin(key));
  }

  private async create(key: string, record: PinRecord): Promise<boolean> {
    try {
      return await this.storage.createPin(key, record);
    } catch (err) {
      // The answer got lost: was it stored all the same?
      if ((await this.read(key))?.generation === record.generation) return true;
      throw err;
    }
  }

  private secret(): Promise<Buffer> {
    this.loadedSecret ??= this.storage.secret(randomBytes(32).toString("base64url")).then(
      (text) => Buffer.from(text, "base64url"),
      (err) => {
        this.loadedSecret = undefined; // ask again next time
        throw err;
      },
    );
    return this.loadedSecret;
  }

  private hash(secret: Buffer, key: string, pin: string, salt: Buffer): Promise<Buffer> {
    const peppered = createHmac("sha256", secret).update(`pin\n${key}\n${pin}`).digest();
    return new Promise((resolve, reject) => scrypt(peppered, salt, 32, (err, hash) => (err ? reject(err) : resolve(hash))));
  }

  private sign(secret: Buffer, record: PinRecord, device: string): Buffer {
    return createHmac("sha256", secret).update(`token\n${record.key}\n${record.generation}\n${device}`).digest();
  }

  private newToken(secret: Buffer, record: PinRecord): string {
    const device = randomBytes(12).toString("base64url");
    return `${device}.${this.sign(secret, record, device).toString("base64url")}`;
  }

  private async isToken(record: PinRecord, token: unknown): Promise<boolean> {
    const parts = typeof token === "string" ? TOKEN.exec(token) : null;
    return !!parts && same(this.sign(await this.secret(), record, parts[1]), Buffer.from(parts[2], "base64url"));
  }

  private async inTurn<T>(key: string, work: () => Promise<T>): Promise<T> {
    const next = (this.queues.get(key) ?? Promise.resolve()).catch(() => {}).then(work);
    this.queues.set(key, next);
    try {
      return await next;
    } finally {
      if (this.queues.get(key) === next) this.queues.delete(key);
    }
  }
}
