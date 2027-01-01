import { CHAT_HISTORY } from "@boba/shared";

/** A message as kept on the server: `from` is a username key. */
export interface StoredMessage {
  id: number;
  from: string;
  at: number;
  text: string;
}

/** What two players wrote to each other, as saved. Replaced, never mutated. */
export interface Conversation {
  readonly version: 1;
  /** Both username keys, sorted. */
  readonly players: readonly [string, string];
  /** Oldest first, at most CHAT_HISTORY. None = nothing to save. */
  readonly messages: readonly StoredMessage[];
  /** Id of the last message each of `players` has read. */
  readonly read: readonly [number, number];
}

export const pairOf = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);

export const emptyConversation = (a: string, b: string): Conversation => ({ version: 1, players: pairOf(a, b), messages: [], read: [0, 0] });

const isId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

/** A record from storage: unreadable messages are dropped. Missing = nothing written yet. */
export function parseConversation(a: string, b: string, raw: unknown): Conversation {
  const empty = emptyConversation(a, b);
  const data = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const messages: StoredMessage[] = [];
  for (const entry of Array.isArray(data.messages) ? (data.messages as (Partial<StoredMessage> | null)[]) : []) {
    if (!entry || !isId(entry.id) || entry.id <= (messages.at(-1)?.id ?? 0)) continue;
    if (typeof entry.from !== "string" || !empty.players.includes(entry.from) || typeof entry.text !== "string") continue;
    messages.push({ id: entry.id, from: entry.from, at: isId(entry.at) ? entry.at : 0, text: entry.text });
  }
  const read = Array.isArray(data.read) ? data.read : [];
  return { ...empty, messages: messages.slice(-CHAT_HISTORY), read: [isId(read[0]) ? read[0] : 0, isId(read[1]) ? read[1] : 0] };
}

/** The next message after `last`. Ids follow the clock, so they keep growing after a restart or a deleted history. */
export const nextMessage = (last: StoredMessage | undefined, from: string, text: string, now: number): StoredMessage => ({
  id: Math.max((last?.id ?? 0) + 1, now),
  from,
  at: now,
  text,
});

/** How many messages of the other player `me` has not read. */
export function unreadOf(conversation: Conversation, me: string): number {
  const read = conversation.read[conversation.players.indexOf(me)];
  return conversation.messages.filter((m) => m.from !== me && m.id > read).length;
}

/** `me` has seen everything up to `id`. The same object when that changes nothing: then there is nothing to save. */
export function markRead(conversation: Conversation, me: string, id: number): Conversation {
  const seat = conversation.players.indexOf(me);
  const upTo = Math.min(id, conversation.messages.at(-1)?.id ?? 0);
  if (!conversation.messages.some((m) => m.from !== me && m.id > conversation.read[seat] && m.id <= upTo)) return conversation;
  const [first, second] = conversation.read;
  return { ...conversation, read: seat === 0 ? [upTo, second] : [first, upTo] };
}
