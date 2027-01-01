import assert from "node:assert/strict";
import { test } from "node:test";
import type { Room } from "@colyseus/sdk";
import { FRIEND_NOTICE, FRIEND_REQUEST, FRIEND_RESULT, FRIEND_STATE, SOCIAL_READY, defaultLook, type FriendEntry, type FriendState } from "../shared/src/index";
import { FriendsLink } from "../client/src/ui/friendsLink";

class FakeRoom {
  readonly sent: { type: string; payload: { action: string; name?: string; requestId: number } }[] = [];
  private readonly handlers = new Map<string, (payload: unknown) => void>();
  onMessage(type: string, handle: (payload: unknown) => void) {
    this.handlers.set(type, handle);
  }
  send(type: string, payload: never) {
    this.sent.push({ type, payload });
  }
  push(type: string, payload: unknown = {}) {
    this.handlers.get(type)!(payload);
  }
  asRoom = () => this as unknown as Room;
}
const entry = (name: string): FriendEntry => ({ name, level: 1, look: defaultLook("mai"), at: 1 });
const lists = (state: Partial<FriendState>): FriendState => ({ friends: [], incoming: [], outgoing: [], ...state });
const setup = () => {
  const firsts: FriendState[] = [];
  const link = new FriendsLink(() => {}, (state) => firsts.push(state));
  const room = new FakeRoom();
  link.attach(room.asRoom(), "An");
  return { link, room, firsts };
};

test("nothing is sent before SOCIAL_READY, and the lists are asked for once", async () => {
  const { link, room } = setup();
  assert.deepEqual(await link.change("send", "Bình"), { ok: false, error: "unavailable" });
  assert.equal(room.sent.length, 0);
  room.push(SOCIAL_READY);
  room.push(SOCIAL_READY);
  assert.deepEqual(room.sent.map((m) => [m.type, m.payload.action]), [[FRIEND_REQUEST, "get"]]);
  room.push(FRIEND_RESULT, { requestId: room.sent[0].payload.requestId, ok: true });
});

test("a new connection needs its own SOCIAL_READY; the lists stay for the same name only", async () => {
  const { link, room, firsts } = setup();
  room.push(SOCIAL_READY);
  room.push(FRIEND_STATE, lists({ friends: [entry("Bình")] }));
  assert.equal(link.relation("bình"), "friend");
  link.disconnect();
  const next = new FakeRoom();
  link.attach(next.asRoom(), "an");
  assert.equal(link.relation("Bình"), "friend");
  await link.change("remove", "Bình");
  assert.equal(next.sent.length, 0);
  next.push(SOCIAL_READY);
  assert.equal(next.sent.length, 1);
  next.push(FRIEND_STATE, lists({}));
  assert.equal(firsts.length, 1); // not told again after a reconnection
  room.push(FRIEND_STATE, lists({ friends: [entry("Chi")] })); // the old connection speaks no more
  assert.equal(link.relation("Chi"), "none");
  const other = new FakeRoom();
  link.attach(other.asRoom(), "Dũng");
  assert.equal(link.state, undefined);
  link.reset();
});

test("answers go to their own request, and a lost connection answers what is open", async () => {
  const { link, room } = setup();
  room.push(SOCIAL_READY);
  const [a, b] = [link.change("send", "Bình"), link.change("send", "Chi")];
  const [, first, second] = room.sent;
  room.push(FRIEND_RESULT, { requestId: second.payload.requestId, ok: false, error: "cooldown" });
  assert.equal((await b).error, "cooldown");
  room.push(FRIEND_RESULT, { requestId: first.payload.requestId, ok: true, outcome: "sent" });
  assert.equal((await a).outcome, "sent");
  const open = link.change("cancel", "Bình");
  link.disconnect();
  assert.deepEqual(await open, { ok: false, error: "unavailable" });
  link.reset();
});

test("a notice may come before the lists", () => {
  const seen: string[] = [];
  const link = new FriendsLink((notice) => seen.push(notice.from.name), () => {});
  const room = new FakeRoom();
  link.attach(room.asRoom(), "An");
  room.push(FRIEND_NOTICE, { type: "request", from: entry("Bình") });
  assert.deepEqual(seen, ["Bình"]);
});
