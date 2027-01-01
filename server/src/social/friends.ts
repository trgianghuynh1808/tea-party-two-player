import {
  FRIENDS_MAX,
  FRIEND_REQUESTS_IN_MAX,
  FRIEND_REQUESTS_OUT_MAX,
  type FriendChange,
  type FriendError,
  type FriendOutcome,
} from "@boba/shared";

/** Another player (username key) and since when. */
export interface Relation {
  key: string;
  at: number;
}
const LISTS = ["friends", "incoming", "outgoing"] as const;
/** One player's friends as saved. Both sides hold each relation. Replaced, never mutated. */
export interface SocialRecord extends Readonly<Record<(typeof LISTS)[number], readonly Relation[]>> {
  readonly version: 1;
  readonly key: string;
}

export const emptySocial = (key: string): SocialRecord => ({ version: 1, key, friends: [], incoming: [], outgoing: [] });

/** A record from storage: unreadable, repeated and own entries are dropped. Missing = no friends yet. */
export function parseSocial(key: string, raw: unknown): SocialRecord {
  const data = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const seen = new Set([key]);
  const read = (list: unknown): Relation[] =>
    (Array.isArray(list) ? list : []).flatMap((entry: Partial<Relation> | null) => {
      if (typeof entry?.key !== "string" || !entry.key || seen.has(entry.key)) return [];
      seen.add(entry.key);
      return [{ key: entry.key, at: Number.isFinite(entry.at) ? Math.max(0, entry.at!) : 0 }];
    });
  return { version: 1, key, friends: read(data.friends), incoming: read(data.incoming), outgoing: read(data.outgoing) };
}

/** Everyone this player has any relation with. */
export const linkedKeys = (record: SocialRecord): string[] => LISTS.flatMap((list) => record[list].map(({ key }) => key));

/** The record without any relation to `key`. */
export function unlink(record: SocialRecord, key: string): SocialRecord {
  const next = { ...record };
  for (const list of LISTS) next[list] = record[list].filter((relation) => relation.key !== key);
  return next;
}

/** The other side of each list, and how long that side's list may be. */
const MIRRORS = [
  ["friends", FRIENDS_MAX, "friends", FRIENDS_MAX],
  ["incoming", FRIEND_REQUESTS_IN_MAX, "outgoing", FRIEND_REQUESTS_OUT_MAX],
  ["outgoing", FRIEND_REQUESTS_OUT_MAX, "incoming", FRIEND_REQUESTS_IN_MAX],
] as const;

/** Relations from a backup put back on both sides, as far as the limits allow. `others` = everyone in it who still exists. */
export function relinkSocial(backup: SocialRecord, others: readonly SocialRecord[]): { me: SocialRecord; others: SocialRecord[] } {
  let me = emptySocial(backup.key);
  const changed: SocialRecord[] = [];
  for (const [list, max, mirror, mirrorMax] of MIRRORS) {
    for (const relation of backup[list]) {
      const found = others.find((other) => other.key === relation.key);
      const other = found && unlink(found, me.key);
      if (!other || me[list].length >= max || other[mirror].length >= mirrorMax) continue;
      me = { ...me, [list]: [...me[list], relation] };
      changed.push({ ...other, [mirror]: [...other[mirror], { key: me.key, at: relation.at }] });
    }
  }
  return { me, others: changed };
}

export type FriendStep =
  | { ok: true; outcome: FriendOutcome; /** False = it already was like that. */ changed: boolean; me: SocialRecord; other: SocialRecord }
  | { ok: false; error: FriendError };

/** The rules: what `action` of `me` towards `other` does to both records. */
export function applyFriendChange(me: SocialRecord, other: SocialRecord, action: FriendChange, now: number): FriendStep {
  const refuse = (error: FriendError): FriendStep => ({ ok: false, error });
  if (me.key === other.key) return refuse("self");
  // Both sides normally agree. If a crash left only one of them, what either side says can be ended or answered,
  // while asking again writes both anew.
  const has = (record: SocialRecord, list: (typeof LISTS)[number], key: string) => record[list].some((r) => r.key === key);
  const mine = (list: (typeof LISTS)[number]) => has(me, list, other.key);
  const theirs = (list: (typeof LISTS)[number]) => has(other, list, me.key);
  const friends = mine("friends") && theirs("friends");
  const asked = mine("outgoing") || theirs("incoming");
  const wasAsked = mine("incoming") || theirs("outgoing");

  const cleanMe = unlink(me, other.key);
  const cleanOther = unlink(other, me.key);
  const done = (outcome: FriendOutcome, a = cleanMe, b = cleanOther): FriendStep => ({ ok: true, outcome, changed: true, me: a, other: b });
  const befriend = (): FriendStep => {
    if (cleanMe.friends.length >= FRIENDS_MAX) return refuse("too_many_friends");
    if (cleanOther.friends.length >= FRIENDS_MAX) return refuse("their_list_full");
    return done(
      "friends",
      { ...cleanMe, friends: [...cleanMe.friends, { key: other.key, at: now }] },
      { ...cleanOther, friends: [...cleanOther.friends, { key: me.key, at: now }] },
    );
  };

  switch (action) {
    case "send":
      if (friends) return refuse("already_friends");
      if (wasAsked) return befriend();
      if (mine("outgoing") && theirs("incoming")) return refuse("already_sent");
      if (cleanMe.friends.length >= FRIENDS_MAX) return refuse("too_many_friends");
      if (cleanMe.outgoing.length >= FRIEND_REQUESTS_OUT_MAX) return refuse("too_many_requests");
      if (cleanOther.incoming.length >= FRIEND_REQUESTS_IN_MAX) return refuse("their_list_full");
      return done(
        "sent",
        { ...cleanMe, outgoing: [...cleanMe.outgoing, { key: other.key, at: now }] },
        { ...cleanOther, incoming: [...cleanOther.incoming, { key: me.key, at: now }] },
      );
    case "accept":
      // A second tap, or both answered at once.
      if (friends) return { ok: true, outcome: "friends", changed: false, me, other };
      return wasAsked ? befriend() : refuse("no_request");
    case "decline":
      return wasAsked ? done("declined") : refuse(friends ? "already_friends" : "no_request");
    case "cancel":
      return asked ? done("cancelled") : refuse(friends ? "already_friends" : "no_request");
    case "remove":
      return mine("friends") || theirs("friends") ? done("removed") : refuse("not_friends");
  }
}
