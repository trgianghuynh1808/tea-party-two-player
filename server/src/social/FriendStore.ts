import type { FriendChange } from "@boba/shared";
import { applyFriendChange, emptySocial, linkedKeys, parseSocial, relinkSocial, unlink, type FriendStep, type SocialRecord } from "./friends.js";

/** Asking the same player again: after they declined, and after taking the request back. */
export const DECLINED_COOLDOWN_MS = 5 * 60_000;
export const CANCELLED_COOLDOWN_MS = 5000;
const MAX_COOLDOWNS = 1000;

export interface SocialStorage {
  /** The saved record of each key, undefined where there is none. */
  read(keys: string[]): Promise<unknown[]>;
  /** Save all of them together. */
  write(records: SocialRecord[]): Promise<void>;
  delete(key: string): Promise<void>;
}

/**
 * Everyone's friends: read once per player, changed only after storage has the change. Work on the same player runs one
 * at a time, so two people answering each other at the same moment always end in one consistent state.
 */
export class FriendStore {
  private readonly records = new Map<string, SocialRecord>();
  private readonly tails = new Map<string, Promise<void>>();
  /** "<from>\n<to>" -> when `from` may ask `to` again. Only in memory: a restart forgives. */
  private readonly cooldowns = new Map<string, number>();

  constructor(
    private readonly storage: SocialStorage,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** The friends of a player. Rejects when storage can't be read. */
  get(key: string): Promise<SocialRecord> {
    const known = this.records.get(key);
    return known ? Promise.resolve(known) : this.locked([key], async () => (await this.load([key]))[0]);
  }

  /** Carry out one change between two players. Rejects, changing nothing here, when storage fails. */
  change(me: string, other: string, action: FriendChange): Promise<FriendStep> {
    if (me === other) return Promise.resolve({ ok: false, error: "self" });
    return this.locked([me, other], async () => {
      const now = this.now();
      const [mine, theirs] = await this.load([me, other]);
      const step = applyFriendChange(mine, theirs, action, now);
      if (!step.ok || !step.changed) return step;
      if (step.outcome === "sent" && (this.cooldowns.get(`${me}\n${other}`) ?? 0) > now) return { ok: false, error: "cooldown" };
      await this.save([step.me, step.other]);
      if (step.outcome === "declined") this.coolDown(other, me, now, DECLINED_COOLDOWN_MS);
      if (step.outcome === "cancelled") this.coolDown(me, other, now, CANCELLED_COOLDOWN_MS);
      return step;
    });
  }

  /** The player is being deleted: take them out of everyone's lists. Returns whose lists changed. */
  async removePlayer(key: string): Promise<string[]> {
    for (;;) {
      const expected = linkedKeys(await this.get(key));
      const removed = await this.locked([key, ...expected], async () => {
        const [own] = await this.load([key]);
        const linked = linkedKeys(own);
        // Someone new got in before the lock was ours: start over with them.
        if (linked.some((k) => !expected.includes(k))) return undefined;
        if (!linked.length) return linked;
        await this.save((await this.load(linked)).map((record) => unlink(record, key)));
        await this.storage.delete(key);
        this.records.set(key, emptySocial(key));
        return linked;
      });
      if (removed) return removed;
    }
  }

  /**
   * Put the friends and requests of a backup back, on both sides. Only for a player who has none now: an old backup must
   * not bring back friendships that were ended since. Returns whose lists changed besides theirs.
   */
  async restore(key: string, backup: unknown, exists: (key: string) => boolean): Promise<string[]> {
    const wanted = parseSocial(key, backup);
    const keys = linkedKeys(wanted).filter(exists);
    if (!keys.length) return [];
    return this.locked([key, ...keys], async () => {
      const [own, ...found] = await this.load([key, ...keys]);
      if (linkedKeys(own).length) return [];
      const { me, others } = relinkSocial(wanted, found);
      if (others.length) await this.save([me, ...others]);
      return others.map((other) => other.key);
    });
  }

  /** Inside locked() only. */
  private async load(keys: string[]): Promise<SocialRecord[]> {
    const missing = keys.filter((key) => !this.records.has(key));
    if (missing.length) {
      const raw = await this.storage.read(missing);
      missing.forEach((key, i) => this.records.set(key, parseSocial(key, raw[i])));
    }
    return keys.map((key) => this.records.get(key)!);
  }

  /** Inside locked() only. */
  private async save(records: SocialRecord[]): Promise<void> {
    try {
      await this.storage.write(records);
    } catch (err) {
      // The write may still have landed (an answer that got lost): look again next time.
      for (const { key } of records) this.records.delete(key);
      throw err;
    }
    for (const record of records) this.records.set(record.key, record);
  }

  /** Run `task` once all earlier work on any of these players is over. Takes every place in line at once: no deadlock. */
  private async locked<T>(keys: string[], task: () => Promise<T>): Promise<T> {
    const run = Promise.all(keys.map((key) => this.tails.get(key))).then(task);
    const tail = run.then(
      () => {},
      () => {},
    );
    for (const key of keys) this.tails.set(key, tail);
    try {
      return await run;
    } finally {
      for (const key of keys) if (this.tails.get(key) === tail) this.tails.delete(key);
    }
  }

  private coolDown(from: string, to: string, now: number, ms: number): void {
    if (this.cooldowns.size >= MAX_COOLDOWNS) {
      for (const [pair, until] of this.cooldowns) if (until <= now) this.cooldowns.delete(pair);
    }
    this.cooldowns.set(`${from}\n${to}`, now + ms);
  }
}
