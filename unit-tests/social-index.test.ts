// The player index and the friend requests on top of it, with a fake Upstash server that counts commands.
import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { defaultLook, minExpForLevel, type ShopSave } from "../shared/src/index.ts";
import { CANCELLED_COOLDOWN_MS, DECLINED_COOLDOWN_MS } from "../server/src/social/FriendStore.ts";
import { NoticeLimit } from "../server/src/social/NoticeLimit.ts";
import type { PlayerIndex as Index, StoredPlayer } from "../server/src/social/PlayerIndex.ts";

process.env.UPSTASH_REDIS_REST_URL = "http://fake-storage.invalid";
process.env.UPSTASH_REDIS_REST_TOKEN = "test";
// Imported after the env above is set: the storage backend is picked when the module loads.
let index: typeof import("../server/src/social/PlayerIndex.ts");
let store: typeof import("../server/src/persistence/ShopStore.ts");
let service: typeof import("../server/src/social/service.ts");
before(async () => {
  store = await import("../server/src/persistence/ShopStore.ts");
  index = await import("../server/src/social/PlayerIndex.ts");
  service = await import("../server/src/social/service.ts");
});

const stored = new Map<string, string>();
let commands: string[] = [];
let down = false;
globalThis.fetch = (async (_url: unknown, init: { body: string }) => {
  const [command, ...args] = JSON.parse(init.body) as string[];
  commands.push(command);
  if (down) return new Response("{}", { status: 500 });
  let result: unknown = "OK";
  if (command === "GET") result = stored.get(args[0]) ?? null;
  else if (command === "MGET") result = args.map((key) => stored.get(key) ?? null);
  else if (command === "SET") stored.set(args[0], args[1]);
  else if (command === "MSET") for (let i = 0; i < args.length; i += 2) stored.set(args[i], args[i + 1]);
  else if (command === "DEL") stored.delete(args[0]);
  else if (command === "SCAN") {
    const keys = [...stored.keys()].filter((key) => key.startsWith(args[2].slice(0, -1)));
    result = ["0", [...keys, ...keys.slice(0, 1)]]; // SCAN may repeat keys
  } else assert.fail(`unexpected ${command}`);
  return new Response(JSON.stringify({ result }));
}) as unknown as typeof fetch;

const quiet = async (work: () => Promise<void>) => {
  const original = console.error;
  console.error = () => {};
  await work().finally(() => (console.error = original));
};
function seed(name: string, shop: unknown, user: object = {}) {
  const key = name.toLowerCase();
  const id = store.userIdOf(key);
  stored.set(`boba:user:${id}`, JSON.stringify({ version: 1, name, key, shopId: id, createdAt: "", lastSeenAt: "2026-12-01T00:00:00.000Z", ...user }));
  if (shop !== undefined) stored.set(`boba:shop:${id}`, typeof shop === "string" ? shop : JSON.stringify(shop));
}
let clock = 0;
const create = (scan: () => AsyncIterable<StoredPlayer[]> = store.scanPlayers): Index => new index.PlayerIndex(scan, () => clock);
const user = (name: string) => ({ version: 1 as const, name, key: name.toLowerCase(), shopId: store.userIdOf(name.toLowerCase()), createdAt: "", lastSeenAt: "2026-12-30T00:00:00.000Z" });
const money = (list: Index, key: string) => list.rankings().money.get(key)?.value;

beforeEach(() => {
  stored.clear();
  commands = [];
  down = false;
  clock = 1_800_000_000_000;
});

test("old, broken and missing saves are all readable", async () => {
  seed("Giang", { money: 12.7, progress: { xp: minExpForLevel(3), earnedMoney: 50 }, caught: { ca_ro: 2, ca_chep: 3, nope: 9, x: "a" }, wardrobe: { created: true, look: defaultLook("tuan") } });
  seed("Cũ", { version: 1, money: 5, decorations: [] }, { characterId: "potion_boy" });
  seed("Hỏng", "{");
  seed("Trống", undefined);
  stored.set("boba:user:u_bad", "{");
  stored.set("boba:user:u_bad2", JSON.stringify({ name: "x", key: "x", shopId: "u_bad2" })); // not its own id
  const list = create();
  await list.ready();
  assert.equal(list.page({ search: "", offset: 0, limit: 50, isOnline: () => false }).total, 4);
  const giang = list.card("giang")!;
  assert.deepEqual([giang.name, giang.level, giang.look.base], ["Giang", 3, "tuan"]);
  assert.equal(money(list, "giang"), 12);
  assert.equal(list.rankings().earned.get("giang")!.value, 50);
  assert.equal(list.card("cũ")!.look.base, "khoa"); // no character yet: one of the old character's gender
  assert.deepEqual([list.card("hỏng")!.level, list.card("trống")!.level], [1, 1]);
  assert.equal(list.rankings().overall.has("trống"), false);
  assert.equal(list.card("nobody"), undefined);
});

test("fish: known species only", () => {
  const known = index.summarizeShop({ caught: { __proto__: 5, constructor: 4, nope: 9 } }).values.fish;
  assert.equal(known, 0);
});

test("few commands: everyone is read in batches, once, until the index is old", async () => {
  for (let i = 0; i < 120; i++) seed(`P${i}`, { money: i });
  const list = create();
  await Promise.all([list.ready(), list.ready()]);
  // 2 batches of users, 4 + 1 of shops.
  assert.deepEqual(commands, ["SCAN", "MGET", "MGET", "MGET", "MGET", "MGET", "MGET", "MGET"].slice(0, commands.length));
  assert.equal(commands.length, 8);
  await list.ready();
  list.rankings();
  assert.equal(commands.length, 8);
  // Old: answers at once with what it has, reads again in the background.
  seed("P5", { money: 999 });
  clock += index.INDEX_TTL_MS;
  await list.ready();
  assert.equal(money(list, "p5"), 5);
  while (money(list, "p5") !== 999) await new Promise((r) => setTimeout(r, 1));
  assert.equal(commands.length, 16);
});

test("storage down: fails, waits before asking again, keeps old data", () =>
  quiet(async () => {
    seed("A", { money: 1 });
    const list = create();
    down = true;
    await assert.rejects(list.ready());
    down = false;
    await assert.rejects(list.ready());
    assert.equal(commands.length, 1);
    clock += index.INDEX_RETRY_MS;
    await list.ready();
    assert.equal(money(list, "a"), 1);
    down = true;
    clock += index.INDEX_TTL_MS;
    await list.ready();
    await new Promise((r) => setTimeout(r, 5));
    await list.ready();
    assert.equal(money(list, "a"), 1);
  }));

test("what is saved, created or deleted while storage is being read wins over what was read", async () => {
  let go = () => {};
  const wait = new Promise<void>((resolve) => (go = resolve));
  const list = create(async function* () {
    yield [{ user: user("A"), shop: { money: 1 } }, { user: user("Gone"), shop: { money: 1 } }];
    await wait;
  });
  const ready = list.ready();
  await new Promise((r) => setTimeout(r, 1));
  list.noteShop(user("A").shopId, { money: 50 });
  list.noteUser(user("New"));
  list.forget("gone", user("Gone").shopId);
  go();
  await ready;
  assert.equal(money(list, "a"), 50);
  assert.deepEqual([list.has("new"), list.has("gone")], [true, false]);
});

test("rankings: computed again when a save changed something, not on every request", async () => {
  seed("A", { money: 1 });
  const list = create();
  await list.ready();
  const first = list.rankings();
  list.noteShop(user("A").shopId, { money: 1, farm: { any: 1 } });
  clock += index.RANKINGS_MS;
  assert.equal(list.rankings(), first);
  list.noteShop(user("A").shopId, { money: 2 });
  assert.equal(money(list, "a"), 2);
  list.noteShop(user("A").shopId, { money: 3 });
  assert.equal(money(list, "a"), 2);
  clock += index.RANKINGS_MS;
  assert.equal(money(list, "a"), 3);
  list.forget("a", user("A").shopId); // at once: nobody may be ranked without a card
  assert.equal(money(list, "a"), undefined);
});

test("player list: search without accents, pages, online first, without oneself", async () => {
  seed("Đậu Đỏ", undefined);
  seed("dau xanh", undefined, { lastSeenAt: "2026-12-20T00:00:00.000Z" });
  seed("Bé", undefined, { lastSeenAt: "2026-12-10T00:00:00.000Z" });
  const list = create();
  await list.ready();
  const names = (search: string, rest = {}) =>
    list.page({ search, offset: 0, limit: 10, isOnline: (key) => key === "đậu đỏ", ...rest }).players.map((p) => p.name);
  assert.deepEqual(names(""), ["Đậu Đỏ", "dau xanh", "Bé"]);
  assert.deepEqual(names("ĐAU"), ["Đậu Đỏ", "dau xanh"]);
  assert.deepEqual(names("", { without: "đậu đỏ" }), ["dau xanh", "Bé"]);
  assert.deepEqual(names("", { offset: 1, limit: 1 }), ["dau xanh"]);
  assert.deepEqual(names("", { offset: 9 }), []);
  assert.equal(list.page({ search: "", offset: 9, limit: 1, isOnline: () => false }).total, 3);
});

test("friend requests by name: checked, stored in one command, deleted with the player", async () => {
  seed("Giang", { money: 1 });
  seed("Ngọc", { money: 2 });
  const ask = async (me: string, action: unknown, name?: unknown) => {
    const { result } = await service.handleFriendRequest(me, { action, name, requestId: 4 });
    assert.equal(result.requestId, 4);
    return result.outcome ?? result.error;
  };
  assert.equal(await ask("giang", "send", "Không có ai"), "unknown_player");
  assert.equal(await ask("giang", "send", "GIANG"), "self");
  assert.equal(await ask("nobody", "send", "Giang"), "no_character");
  for (const name of [undefined, 5, "", "<b>", {}]) assert.equal(await ask("giang", "send", name), "invalid");
  assert.equal(await ask("giang", "toString", "Ngọc"), "invalid");
  for (const payload of [undefined, null, 5, []]) assert.equal((await service.handleFriendRequest("giang", payload)).result.ok, false);

  commands = [];
  const sent = await service.handleFriendRequest("giang", { action: "send", name: "ngọc" });
  assert.deepEqual(commands, ["MGET", "MSET"]);
  assert.deepEqual(sent.refresh, ["giang", "ngọc"]);
  assert.deepEqual([sent.notice!.to, sent.notice!.notice.type, sent.notice!.notice.from.name], ["ngọc", "request", "Giang"]);
  assert.deepEqual((await service.friendState("ngọc")).incoming.map((f) => f.name), ["Giang"]);
  assert.equal(await ask("ngọc", "accept", "Giang"), "friends");

  // New players and saves are known at once, without reading everyone again.
  commands = [];
  await store.saveUser(user("Mới"));
  await store.saveShop(user("Mới").shopId, { version: 1, money: 0, decorations: [], progress: { xp: minExpForLevel(7) } } as unknown as ShopSave);
  assert.equal(await ask("mới", "send", "Giang"), "sent");
  assert.equal((await service.friendState("giang")).incoming[0].level, 7);
  assert.deepEqual(commands, ["SET", "SET", "MGET", "MSET"]);

  assert.deepEqual((await service.forgetFriendsOf("giang")).sort(), ["mới", "ngọc"]);
  await store.deleteUserRecords(user("Giang"));
  assert.deepEqual((await service.friendState("ngọc")).friends, []);
  assert.deepEqual((await service.friendState("mới")).outgoing, []);
  assert.equal(await ask("ngọc", "send", "Giang"), "unknown_player");
  assert.equal([...stored.keys()].includes(`boba:social:${store.userIdOf("giang")}`), false);
});

test("admin backup: deleting and restoring a player brings the friends back, on both sides", async () => {
  for (const name of ["Ann", "Ben", "Cat", "Dan"]) seed(name, { money: 1 });
  for (const name of ["Ann", "Ben", "Cat", "Dan"]) service.playerIndex.noteUser(user(name));
  const ask = async (me: string, action: string, name: string) => assert.ok((await service.handleFriendRequest(me, { action, name })).result.ok);
  await ask("ann", "send", "Ben");
  await ask("ben", "accept", "Ann");
  await ask("ann", "send", "Cat");
  await ask("dan", "send", "Ann");
  const backup = JSON.parse(JSON.stringify(await service.friendsBackup("ann")));
  await service.forgetFriendsOf("ann");
  service.playerIndex.forget("cat", user("Cat").shopId); // deleted since
  assert.deepEqual(await service.restoreFriends("ann", undefined), []); // a backup from before friends
  commands = [];
  assert.deepEqual(await service.restoreFriends("ann", backup), ["ben", "dan"]);
  assert.deepEqual(commands, ["MSET"]);
  const names = async (key: string) => Object.values(await service.friendState(key)).map((list) => list.map((f) => f.name).join());
  assert.deepEqual([await names("ann"), await names("ben"), await names("dan")], [["Ben", "Dan", ""], ["Ann", "", ""], ["", "", "Ann"]]);
  // They have friends again: an old backup doesn't bring back what was ended since.
  await ask("ben", "remove", "Ann");
  assert.deepEqual(await service.restoreFriends("ann", backup), []);
  assert.deepEqual((await names("ben"))[0], "");
});

test("asking again and again shows one notice, whatever happens in between; the lists still change", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  for (const name of ["Eve", "Fay", "Gus"]) service.playerIndex.noteUser(user(name));
  const ask = async (me: string, action: string, name: string) => {
    const { result, notice } = await service.handleFriendRequest(me, { action, name });
    assert.ok(result.ok, `${me} ${action} ${name}: ${result.error}`);
    return notice?.notice.type;
  };
  const incoming = async () => (await service.friendState("fay")).incoming.map((f) => f.name);
  const start = Date.now();
  assert.equal(await ask("eve", "send", "Fay"), "request");
  // Taken back and sent again, also with the name written differently.
  for (const name of ["Fay", "FAY", "fay", "Fay", "fAy", "Fay", "Fay", "Fay"]) {
    await ask("eve", "cancel", name);
    assert.deepEqual(await incoming(), []);
    t.mock.timers.tick(CANCELLED_COOLDOWN_MS);
    assert.equal(await ask("eve", "send", name), undefined);
    assert.deepEqual(await incoming(), ["Eve"]);
  }
  // Friends, ended, asked again at once. The answer is always told.
  assert.equal(await ask("fay", "accept", "Eve"), "accepted");
  await ask("eve", "remove", "Fay");
  assert.equal(await ask("eve", "send", "Fay"), undefined);
  // Refused, and asked again after the wait.
  await ask("fay", "decline", "Eve");
  t.mock.timers.tick(DECLINED_COOLDOWN_MS);
  assert.equal(await ask("eve", "send", "Fay"), undefined);
  // Other pairs, and the other direction, are not held back.
  assert.equal(await ask("gus", "send", "Fay"), "request");
  await ask("eve", "cancel", "Fay");
  assert.equal(await ask("fay", "send", "Eve"), "request");
  await ask("fay", "cancel", "Eve");
  // The quiet time counts from the notice, not from the last try.
  t.mock.timers.tick(start + service.REQUEST_NOTICE_MS - Date.now());
  assert.equal(await ask("eve", "send", "Fay"), "request");
});

test("notice limit: forgets what is over", () => {
  const limit = new NoticeLimit(1000);
  for (let i = 0; i < 500; i++) assert.equal(limit.take(`p${i}`, "x", i), true);
  assert.equal(limit.take("p0", "x", 999), false);
  assert.equal(limit.size, 500);
  assert.equal(limit.take("p0", "x", 1000), true); // p0 is over, p1 not yet
  assert.equal(limit.take("p1", "x", 1000), false);
  assert.equal(limit.size, 500);
  assert.equal(limit.take("new", "x", 5000), true);
  assert.equal(limit.size, 1);
});

test("too many requests in a row are refused, whatever they are", async () => {
  let last;
  for (let i = 0; i < 20; i++) last = (await service.handleFriendRequest("spam", { action: "get" })).result;
  assert.equal(last!.error, "rate");
});
