import { CHAT_HISTORY } from "@boba/shared";
import { emptyConversation, markRead, nextMessage, pairOf, parseConversation, type Conversation, type StoredMessage } from "./conversation.js";

/** Changes are written together, this long after the first unsaved one. */
export const CHAT_SAVE_MS = 15_000;
const RETRY_MAX_MS = 60_000;
/** Conversations read or written per command (up to some 40 KB each). */
const BATCH = 25;
/** Conversations kept in memory; the ones not used for longest are read again when needed. */
const MAX_CACHED = 1000;

export interface ChatStorage {
  /** The saved record of each pair, undefined where there is none. */
  read(pairs: (readonly [string, string])[]): Promise<unknown[]>;
  write(conversations: Conversation[]): Promise<void>;
  delete(pair: readonly [string, string]): Promise<void>;
}

const idOf = (a: string, b: string) => pairOf(a, b).join("\n");
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The private conversations: changed in memory at once, saved a little later. */
export class ChatStore {
  /** Least recently used first. */
  private readonly cache = new Map<string, Conversation>();
  private readonly dirty = new Set<string>();
  /** Being written right now. */
  private saving: string[] = [];
  private loads = 0;
  private writes: Promise<void> = Promise.resolve();
  private timer?: ReturnType<typeof setTimeout>;
  private failures = 0;

  constructor(
    private readonly storage: ChatStorage,
    private readonly now: () => number = () => Date.now(),
    private readonly maxCached = MAX_CACHED,
  ) {}

  /** Have the conversations of `me` with these players in memory. Rejects when storage can't be read. */
  async load(me: string, others: readonly string[]): Promise<void> {
    const missing: string[] = [];
    for (const other of others) {
      const id = idOf(me, other);
      const known = this.cache.get(id);
      if (!known) missing.push(other);
      else {
        this.cache.delete(id);
        this.cache.set(id, known);
      }
    }
    if (!missing.length) return;
    this.loads++;
    try {
      for (let i = 0; i < missing.length; i += BATCH) {
        const batch = missing.slice(i, i + BATCH);
        const raw = await this.storage.read(batch.map((other) => pairOf(me, other)));
        batch.forEach((other, n) => {
          const id = idOf(me, other);
          // Read, or even changed, by someone else meanwhile: theirs is newer.
          if (!this.cache.has(id)) this.cache.set(id, parseConversation(me, other, raw[n]));
        });
      }
    } finally {
      this.loads--;
    }
    this.evict(new Set(others.map((other) => idOf(me, other))));
  }

  /** Only right after load(). */
  get(me: string, other: string): Conversation {
    const conversation = this.cache.get(idOf(me, other));
    if (!conversation) throw new Error("conversation not loaded");
    return conversation;
  }

  /** Only right after load(). */
  append(from: string, to: string, text: string): StoredMessage {
    const conversation = this.get(from, to);
    const message = nextMessage(conversation.messages.at(-1), from, text, this.now());
    this.change({ ...conversation, messages: [...conversation.messages, message].slice(-CHAT_HISTORY) });
    return message;
  }

  /** Only right after load(). False = that was nothing new. */
  read(me: string, other: string, id: number): boolean {
    const conversation = this.get(me, other);
    const next = markRead(conversation, me, id);
    if (next === conversation) return false;
    this.change(next);
    return true;
  }

  /** Delete a conversation, loaded or not. Gone here at once, in storage as soon as it answers. */
  forget(a: string, b: string): void {
    const id = idOf(a, b);
    const known = this.cache.get(id);
    if (known && !known.messages.length && !this.dirty.has(id) && !this.saving.includes(id)) return; // nothing is saved
    this.cache.set(id, emptyConversation(a, b));
    this.dirty.add(id);
    void this.flush();
  }

  hasUnsavedChanges(): boolean {
    return this.dirty.size + this.saving.length > 0;
  }

  /** Write what is unsaved, after the write that is running. Never rejects: what fails is tried again. */
  flush(): Promise<void> {
    this.writes = this.writes.then(() => this.save());
    return this.writes;
  }

  /** Server stopping: keep trying to save for at most `timeoutMs`. */
  async flushWithin(timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (this.hasUnsavedChanges() && Date.now() < deadline) {
      await Promise.race([this.flush(), sleep(deadline - Date.now())]);
      if (this.hasUnsavedChanges()) await sleep(Math.max(0, Math.min(this.retryDelay(), deadline - Date.now())));
    }
  }

  private change(conversation: Conversation): void {
    const id = conversation.players.join("\n");
    this.cache.set(id, conversation);
    this.dirty.add(id);
    this.schedule(this.failures ? this.retryDelay() : CHAT_SAVE_MS);
  }

  private schedule(ms: number): void {
    if (this.timer) return;
    this.timer = setTimeout(() => void this.flush(), ms);
    this.timer.unref();
  }

  private retryDelay(): number {
    return Math.min(RETRY_MAX_MS, 1000 * 2 ** Math.max(0, this.failures - 1));
  }

  private async save(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    // What changes from now on has its own timer: under a steady chat that still means few writes.
    const due = [...this.dirty];
    for (let i = 0; i < due.length; i += BATCH) {
      this.saving = due.slice(i, i + BATCH);
      for (const id of this.saving) this.dirty.delete(id);
      const batch = this.saving.map((id) => this.cache.get(id)!);
      try {
        const kept = batch.filter((c) => c.messages.length);
        if (kept.length) await this.storage.write(kept);
        await Promise.all(batch.filter((c) => !c.messages.length).map((c) => this.storage.delete(c.players)));
        this.failures = 0;
      } catch (err) {
        for (const id of this.saving) this.dirty.add(id);
        this.failures++;
        console.error(`[chat] failed to save (${this.failures} in a row), will retry`, err);
        this.schedule(this.retryDelay());
        return;
      } finally {
        this.saving = [];
      }
    }
    this.evict();
  }

  /** `wanted` = about to be used, however full the memory is. */
  private evict(wanted?: ReadonlySet<string>): void {
    // A read on its way may bring back what was there before a write: keep everything until it is over.
    if (this.loads) return;
    for (const id of this.cache.keys()) {
      if (this.cache.size <= this.maxCached) return;
      if (!wanted?.has(id) && !this.dirty.has(id) && !this.saving.includes(id)) this.cache.delete(id);
    }
  }
}
