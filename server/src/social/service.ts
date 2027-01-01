import {
  normalizeUsername,
  usernameKey,
  type FriendChange,
  type FriendEntry,
  type FriendError,
  type FriendNotice,
  type FriendResultEvent,
  type FriendState,
} from "@boba/shared";
import { RateLimit } from "../minigame/RateLimit.js";
import { deleteSocial, readSocial, scanPlayers, watchRecords, writeSocial } from "../persistence/ShopStore.js";
import { FriendStore } from "./FriendStore.js";
import { NoticeLimit } from "./NoticeLimit.js";
import { PlayerIndex } from "./PlayerIndex.js";
import type { Relation } from "./friends.js";

/** Every player in short (lists, leaderboard). It hears about each write of ShopStore. */
export const playerIndex = new PlayerIndex(scanPlayers);
watchRecords({
  user: (user) => playerIndex.noteUser(user),
  shop: (shopId, save) => playerIndex.noteShop(shopId, save),
  deleted: (user) => playerIndex.forget(user.key, user.shopId),
});

const friends = new FriendStore({ read: readSocial, write: writeSocial, delete: deleteSocial });

/** Per player name, not per connection: joining again doesn't refill it. */
const requests = new RateLimit(15, 0.5);

/** Requests to the same player show a notice this often; the ones in between only show in the lists. */
export const REQUEST_NOTICE_MS = 10 * 60_000;
const requestNotices = new NoticeLimit(REQUEST_NOTICE_MS);

const CHANGES: readonly FriendChange[] = ["send", "cancel", "accept", "decline", "remove"];

/** Username keys of a player's friends. Rejects when storage can't be read. */
export const friendKeys = async (key: string): Promise<string[]> => (await friends.get(key)).friends.map((friend) => friend.key);

/** The friends of a player as they see them. Players that no longer exist are left out. */
export async function friendState(key: string): Promise<FriendState> {
  const record = await friends.get(key);
  // Nobody to describe: no need to have read all the players.
  if (record.friends.length + record.incoming.length + record.outgoing.length > 0) await playerIndex.ready();
  const entries = (list: readonly Relation[]): FriendEntry[] =>
    list.flatMap(({ key: other, at }) => {
      const card = playerIndex.card(other);
      return card ? [{ ...card, at, lastSeenAt: playerIndex.lastSeenAt(other) }] : [];
    });
  const newest = (list: readonly Relation[]) => entries(list).sort((a, b) => b.at - a.at);
  return {
    friends: entries(record.friends).sort((a, b) => a.name.localeCompare(b.name, "vi")),
    incoming: newest(record.incoming),
    outgoing: newest(record.outgoing),
  };
}

export interface FriendAnswer {
  result: FriendResultEvent;
  /** Whose FRIEND_STATE to send (username keys). */
  refresh: string[];
  notice?: { to: string; notice: FriendNotice };
  /** A friendship with this player (username key) just ended or began: what they wrote to each other before is over. */
  closeChatWith?: string;
}

/** One untrusted FRIEND_REQUEST of the player `me` (the key of the session's name). Never rejects. */
export async function handleFriendRequest(me: string, payload: unknown): Promise<FriendAnswer> {
  const { action, name, requestId } = (payload && typeof payload === "object" ? payload : {}) as Record<string, unknown>;
  const base = typeof requestId === "number" ? { requestId } : {};
  const refuse = (error: FriendError): FriendAnswer => ({ result: { ...base, ok: false, error }, refresh: [] });
  if (!requests.take(me, Date.now())) return refuse("rate");
  if (action === "get") return { result: { ...base, ok: true }, refresh: [me] };
  const change = CHANGES.find((c) => c === action);
  const otherName = normalizeUsername(name);
  if (!change || !otherName) return refuse("invalid");
  const other = usernameKey(otherName);
  if (other === me) return refuse("self");
  try {
    await playerIndex.ready();
    const card = playerIndex.card(me);
    if (!card) return refuse("no_character");
    if (!playerIndex.has(other)) return refuse("unknown_player");
    const step = await friends.change(me, other, change);
    // Their lists may differ from what the client shows (that is why it was refused): send them again.
    if (!step.ok) return { ...refuse(step.error), refresh: [me] };
    const result: FriendResultEvent = { ...base, ok: true, outcome: step.outcome };
    if (!step.changed) return { result, refresh: [me] };
    const type = step.outcome === "sent" ? "request" : step.outcome === "friends" ? "accepted" : undefined;
    const quiet = type === "request" && !requestNotices.take(me, other, Date.now());
    const closeChat = step.outcome === "removed" || step.outcome === "friends";
    return { result, refresh: [me, other], ...(closeChat ? { closeChatWith: other } : {}), ...(type && !quiet ? { notice: { to: other, notice: { type, from: card } } } : {}) };
  } catch (err) {
    console.error("[social] friend request failed", err);
    return refuse("unavailable");
  }
}

/** Admin: a user is being deleted. Returns whose lists changed; rejects when storage fails (then don't delete). */
export const forgetFriendsOf = (key: string): Promise<string[]> => friends.removePlayer(key);

/** Admin backup: the friends record as saved. */
export const friendsBackup = (key: string) => friends.get(key);

/** Admin restore of friendsBackup (undefined in older backups: nothing to do). Returns whose lists changed besides theirs. */
export async function restoreFriends(key: string, backup: unknown): Promise<string[]> {
  if (backup === undefined) return [];
  await playerIndex.ready();
  return friends.restore(key, backup, (other) => playerIndex.has(other));
}
