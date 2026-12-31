// Friend requests: the rules (friends.ts) and the store that keeps both sides together (FriendStore.ts).
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { FRIENDS_MAX, FRIEND_REQUESTS_IN_MAX, FRIEND_REQUESTS_OUT_MAX, type FriendChange } from "../shared/src/index.ts";
import { CANCELLED_COOLDOWN_MS, DECLINED_COOLDOWN_MS, FriendStore } from "../server/src/social/FriendStore.ts";
import { applyFriendChange, emptySocial, parseSocial, relinkSocial, type SocialRecord } from "../server/src/social/friends.ts";

let saved: Map<string, string>;
let commands: string[];
let failing: false | "before" | "after";
let clock: number;
let store: FriendStore;
const pause = () => new Promise((resolve) => setTimeout(resolve, 1));
const open = () =>
  new FriendStore(
    {
      async read(keys) {
        commands.push("read");
        await pause();
        return keys.map((key) => (saved.has(key) ? JSON.parse(saved.get(key)!) : undefined));
      },
      async write(records) {
        commands.push("write");
        await pause();
        if (failing === "before") throw new Error("storage down");
        for (const record of records) saved.set(record.key, JSON.stringify(record));
        if (failing === "after") throw new Error("answer lost");
      },
      async delete(key) {
        commands.push("delete");
        saved.delete(key);
      },
    },
    () => clock,
  );
beforeEach(() => {
  saved = new Map();
  commands = [];
  failing = false;
  clock = 1_800_000_000_000;
  store = open();
});

/** "sent", "friends"... or the error. */
const act = async (me: string, action: FriendChange, other: string, on = store) => {
  const step = await on.change(me, other, action);
  return step.ok ? step.outcome : step.error;
};
const lists = async (key: string, on = store) => {
  const { friends, incoming, outgoing } = await on.get(key);
  return [friends, incoming, outgoing].map((list) => list.map((r) => r.key).join());
};

test("send, accept, remove: both sides change, and a restart still knows", async () => {
  assert.equal(await act("a", "send", "b"), "sent");
  assert.deepEqual([await lists("a"), await lists("b")], [["", "", "b"], ["", "a", ""]]);
  assert.deepEqual(await lists("b", open()), ["", "a", ""]);
  assert.equal(await act("b", "accept", "a"), "friends");
  assert.deepEqual([await lists("a"), await lists("b")], [["b", "", ""], ["a", "", ""]]);
  assert.deepEqual(await lists("a", open()), ["b", "", ""]);
  assert.equal(await act("a", "remove", "b"), "removed");
  assert.deepEqual([await lists("a"), await lists("b")], [["", "", ""], ["", "", ""]]);
  assert.equal(await act("a", "remove", "b"), "not_friends");
});

test("asking each other makes friends, also at the same moment", async () => {
  await act("a", "send", "b");
  assert.equal(await act("b", "send", "a"), "friends");
  const both = await Promise.all([act("c", "send", "d"), act("d", "send", "c")]);
  assert.deepEqual(both.sort(), ["friends", "sent"]);
  assert.deepEqual([await lists("c"), await lists("d")], [["d", "", ""], ["c", "", ""]]);
});

test("asking twice, asking a friend, asking oneself", async () => {
  assert.deepEqual((await Promise.all([act("a", "send", "b"), act("a", "send", "b")])).sort(), ["already_sent", "sent"]);
  assert.deepEqual(await lists("b"), ["", "a", ""]);
  await act("b", "accept", "a");
  assert.equal(await act("a", "send", "b"), "already_friends");
  for (const action of ["send", "accept", "remove"] as const) assert.equal(await act("a", action, "a"), "self");
  assert.equal(applyFriendChange(emptySocial("a"), emptySocial("a"), "send", 0).ok, false);
});

test("accepting twice is fine and writes once; answers without a request are refused", async () => {
  await act("a", "send", "b");
  assert.equal(await act("a", "accept", "b"), "no_request"); // our own request
  assert.equal(await act("a", "decline", "b"), "no_request");
  assert.equal(await act("b", "cancel", "a"), "no_request");
  await act("b", "accept", "a");
  const writes = commands.length;
  assert.equal(await act("b", "accept", "a"), "friends");
  assert.equal(commands.length, writes);
  assert.equal(await act("a", "cancel", "b"), "already_friends");
  assert.equal(await act("b", "decline", "a"), "already_friends");
});

test("after a refusal or taking it back, asking again has to wait; the other side does not", async () => {
  await act("a", "send", "b");
  assert.equal(await act("b", "decline", "a"), "declined");
  assert.deepEqual([await lists("a"), await lists("b")], [["", "", ""], ["", "", ""]]);
  assert.equal(await act("a", "send", "b"), "cooldown");
  clock += DECLINED_COOLDOWN_MS;
  assert.equal(await act("a", "send", "b"), "sent");
  assert.equal(await act("a", "cancel", "b"), "cancelled");
  assert.equal(await act("a", "send", "b"), "cooldown");
  assert.equal(await act("b", "send", "a"), "sent");
  assert.equal(await act("a", "send", "b"), "friends"); // answering is not asking
  clock += CANCELLED_COOLDOWN_MS;
});

test("limits", () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => ({ key: `k${i}`, at: 0 }));
  const error = (me: Partial<SocialRecord>, other: Partial<SocialRecord>, action: FriendChange) => {
    const step = applyFriendChange({ ...emptySocial("a"), ...me }, { ...emptySocial("b"), ...other }, action, 1);
    return step.ok ? step.outcome : step.error;
  };
  assert.equal(error({ outgoing: many(FRIEND_REQUESTS_OUT_MAX) }, {}, "send"), "too_many_requests");
  assert.equal(error({}, { incoming: many(FRIEND_REQUESTS_IN_MAX) }, "send"), "their_list_full");
  assert.equal(error({ friends: many(FRIENDS_MAX) }, {}, "send"), "too_many_friends");
  const asked = { incoming: [{ key: "b", at: 0 }] };
  const asking = { outgoing: [{ key: "a", at: 0 }] };
  assert.equal(error({ ...asked, friends: many(FRIENDS_MAX) }, asking, "accept"), "too_many_friends");
  assert.equal(error(asked, { ...asking, friends: many(FRIENDS_MAX) }, "accept"), "their_list_full");
  assert.equal(error({ ...asked, friends: many(FRIENDS_MAX - 1) }, asking, "accept"), "friends");
});

test("one side missing (a crash between two files) can be repaired by either player", () => {
  const half = { ...emptySocial("a"), friends: [{ key: "b", at: 0 }] };
  assert.equal(applyFriendChange(half, emptySocial("b"), "remove", 1).ok, true);
  const again = applyFriendChange(half, emptySocial("b"), "send", 1);
  assert.ok(again.ok && again.outcome === "sent" && again.me.friends.length === 0 && again.other.incoming.length === 1);
});

test("a failed write changes nothing; one that landed after all is noticed", async () => {
  failing = "before";
  await assert.rejects(act("a", "send", "b"));
  failing = false;
  assert.deepEqual(await lists("a"), ["", "", ""]);
  assert.equal(await act("a", "send", "b"), "sent");
  failing = "after";
  await assert.rejects(act("b", "accept", "a"));
  failing = false;
  assert.deepEqual([await lists("a"), await lists("b")], [["b", "", ""], ["a", "", ""]]);
});

test("reading: each player once, however many ask", async () => {
  await Promise.all([store.get("a"), store.get("a"), store.get("a")]);
  await store.get("a");
  assert.deepEqual(commands, ["read"]);
});

test("a deleted player leaves every list, also a request arriving meanwhile", async () => {
  await act("a", "send", "x");
  await act("x", "accept", "a");
  await act("b", "send", "x");
  await act("x", "send", "c");
  const [removed] = await Promise.all([store.removePlayer("x"), act("d", "send", "x")]);
  assert.deepEqual([...removed].sort(), ["a", "b", "c", "d"]);
  for (const key of ["a", "b", "c", "d", "x"]) assert.deepEqual(await lists(key), ["", "", ""], key);
  assert.equal(saved.has("x"), false);
  const before = commands.length;
  assert.deepEqual(await store.removePlayer("x"), []);
  assert.equal(commands.length, before);
});

test("a backup is put back within the limits of both sides", () => {
  const full = { ...emptySocial("full"), friends: Array.from({ length: FRIENDS_MAX }, (_, i) => ({ key: `k${i}`, at: 0 })) };
  const backup = parseSocial("a", { friends: [{ key: "full", at: 1 }, { key: "b", at: 2 }, { key: "gone", at: 3 }] });
  const { me, others } = relinkSocial(backup, [full, emptySocial("b")]);
  assert.deepEqual(me.friends, [{ key: "b", at: 2 }]);
  assert.deepEqual(others, [{ ...emptySocial("b"), friends: [{ key: "a", at: 2 }] }]);
});

test("broken records are read as far as possible", () => {
  for (const raw of [undefined, null, 5, "x", [], { friends: 3 }, { friends: [null, 5, {}, { key: 7 }] }]) {
    assert.deepEqual(parseSocial("a", raw), emptySocial("a"));
  }
  const record = parseSocial("a", { friends: [{ key: "b", at: 3 }, { key: "b" }, { key: "a" }], incoming: [{ key: "b" }, { key: "c", at: "?" }] });
  assert.deepEqual(record, { ...emptySocial("a"), friends: [{ key: "b", at: 3 }], incoming: [{ key: "c", at: 0 }] });
});
