// Chat: who may write to whom, limits, history, unread counts and saving (server/src/chat/).
import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import {
  CHAT_CLOSED, CHAT_CONVERSATION, CHAT_HISTORY, CHAT_MESSAGE, CHAT_READ, CHAT_RESULT, CHAT_STATE, CHAT_TEXT_MAX, cleanChatText,
  type ChatConversationEvent, type ChatMessageEvent, type ChatState,
} from "../shared/src/index.ts";
import { ChatService } from "../server/src/chat/ChatService.ts";
import { CHAT_SAVE_MS, ChatStore } from "../server/src/chat/ChatStore.ts";
import { parseConversation } from "../server/src/chat/conversation.ts";

interface Sent { to: string; event: string; payload: any }

let saved: Map<string, string>;
let commands: string[];
let failing: boolean;
let clock: number;
let friends: Set<string>;
let players: Map<string, string>;
let online: Set<string>;
let sent: Sent[];
let chat: ChatService;
/** Runs while storage is being read. */
let duringRead: (() => void) | undefined;

const pair = (a: string, b: string) => [a, b].sort().join("+");
const open = (maxCached?: number) => {
  const store = new ChatStore(
    {
      async read(pairs) {
        commands.push(`read ${pairs.length}`);
        const found = pairs.map(([a, b]) => saved.get(pair(a, b)));
        await new Promise((r) => setImmediate(r));
        duringRead?.();
        if (failing) throw new Error("storage down");
        return found.map((json) => json && JSON.parse(json));
      },
      async write(records) {
        commands.push(`write ${records.length}`);
        await new Promise((r) => setImmediate(r));
        if (failing) throw new Error("storage down");
        for (const record of records) saved.set(pair(...record.players), JSON.stringify(record));
      },
      async delete([a, b]) {
        commands.push("delete");
        if (failing) throw new Error("storage down");
        saved.delete(pair(a, b));
      },
    },
    () => clock,
    maxCached,
  );
  return new ChatService(
    store,
    {
      friendsOf: async (key) => [...players.keys()].filter((other) => friends.has(pair(key, other)) && other !== key),
      ready: async () => {},
      exists: (key) => players.has(key),
      nameOf: (key) => players.get(key),
      send: (to, event, payload) => void (online.has(to) && sent.push({ to, event, payload })),
      broadcast: (event, payload) => online.forEach((to) => sent.push({ to, event, payload })),
    },
    () => clock,
  );
};
beforeEach(() => {
  saved = new Map();
  commands = [];
  failing = false;
  duringRead = undefined;
  clock = 1_800_000_000_000;
  players = new Map([["an", "An"], ["bo", "Bo"], ["cy", "Cy"]]);
  friends = new Set([pair("an", "bo")]);
  online = new Set(["an", "bo", "cy"]);
  sent = [];
  chat = open();
});

/** The error or "ok", and what was answered to the asking connection. */
async function ask(me: string, request: object, on = chat) {
  const answers: [string, any][] = [];
  await on.handle(me, request, (event, payload) => answers.push([event, payload]));
  const [event, result] = answers.pop()!;
  assert.equal(event, CHAT_RESULT);
  return { result: (result.error ?? "ok") as string, requestId: result.requestId, answers };
}
const say = async (me: string, text: unknown) => (await ask(me, { action: "say", text })).result;
const tell = async (me: string, to: unknown, text: unknown) => (await ask(me, { action: "tell", to, text })).result;
const state = async (me: string, on = chat): Promise<ChatState> => {
  const { answers } = await ask(me, { action: "get" }, on);
  assert.equal(answers[0][0], CHAT_STATE);
  return answers[0][1];
};
const history = async (me: string, other: string, on = chat): Promise<ChatConversationEvent> => {
  const { answers } = await ask(me, { action: "open", with: other }, on);
  assert.equal(answers[0][0], CHAT_CONVERSATION);
  return answers[0][1];
};
const texts = (list: { text: string }[]) => list.map((m) => m.text);
const quietly = async (run: () => Promise<unknown>) => {
  const original = console.error;
  console.error = () => {};
  try {
    await run();
  } finally {
    console.error = original;
  }
};

test("general: everyone online gets it under the name of the session, whatever the client claims", async () => {
  assert.equal((await ask("an", { action: "say", text: " chào \n cả nhà ", from: "Bo", requestId: 7 })).requestId, 7);
  assert.deepEqual(sent.map((s) => s.to).sort(), ["an", "bo", "cy"]);
  const event = sent[0].payload as ChatMessageEvent;
  assert.deepEqual(event, { channel: "general", message: { id: clock, from: "An", at: clock, text: "chào cả nhà" } });
  assert.deepEqual(texts((await state("cy")).general), ["chào cả nhà"]);
  assert.equal(await say("stranger", "hi"), "no_character");
});

test("private: only friends, and only those two see it", async () => {
  assert.equal(await tell("an", "BO", "bí mật"), "ok");
  assert.deepEqual(sent.map((s) => [s.to, s.payload.with, s.payload.unread, s.payload.message.from]), [["an", "Bo", 0, "An"], ["bo", "An", 1, "An"]]);
  sent = [];
  assert.equal(await tell("cy", "An", "hi"), "not_friends");
  assert.equal((await ask("cy", { action: "open", with: "An" })).result, "not_friends");
  assert.equal((await ask("cy", { action: "read", with: "An", id: 5 })).result, "not_friends");
  assert.equal(await tell("an", "nobody", "hi"), "not_friends");
  assert.equal(await tell("an", "An", "hi"), "self");
  assert.deepEqual(sent, []);
  assert.deepEqual(await state("cy"), { general: [], conversations: [] });
});

test("a private message with a broken receiver never ends up in the general channel", async () => {
  for (const to of [undefined, null, "", 5, {}]) {
    clock += 10_000;
    assert.equal(await tell("an", to, "bí mật"), "invalid");
  }
  for (const request of [null, 5, "x", [], {}, { action: "shout", text: "x" }, { action: "read", with: "Bo", id: "x" }]) {
    assert.equal((await ask("an", request as object)).result, "invalid");
  }
  assert.deepEqual(sent, []);
  assert.deepEqual((await state("bo")).general, []);
});

test("a friendship that ends while storage answers stops the message", async () => {
  duringRead = () => friends.clear();
  assert.equal(await tell("an", "Bo", "hi"), "not_friends");
  assert.deepEqual(sent, []);
});

test("length and content of a text", () => {
  assert.deepEqual(cleanChatText("ă".normalize("NFD").repeat(CHAT_TEXT_MAX)), { text: "ă".repeat(CHAT_TEXT_MAX) });
  assert.deepEqual(cleanChatText("🧋".repeat(CHAT_TEXT_MAX)), { text: "🧋".repeat(CHAT_TEXT_MAX) });
  assert.deepEqual(cleanChatText("a".repeat(CHAT_TEXT_MAX + 1)), { error: "too_long" });
  assert.deepEqual(cleanChatText("a".repeat(1_000_000)), { error: "too_long" });
  for (const empty of ["", " \n\t", "\u200b\u200d", "\u202e", "\u0301"]) assert.deepEqual(cleanChatText(empty), { error: "empty" });
  assert.deepEqual(cleanChatText(5), { error: "invalid" });
  assert.deepEqual(cleanChatText("a\u0000b \u202e c\ud800 <b>"), { text: "ab c <b>" });
  assert.deepEqual(cleanChatText("👨‍👩‍👧"), { text: "👨‍👩‍👧" });
  for (const emoji of ["1\ufe0f\u20e3", "🇻🇳", "❤\ufe0f\u200d🔥", "👩🏽\u200d❤\ufe0f\u200d💋\u200d👨🏿", "🏴\u{e0067}\u{e0062}\u{e0065}\u{e006e}\u{e0067}\u{e007f}"])
    assert.deepEqual(cleanChatText(emoji.repeat(3)), { text: emoji.repeat(3) });
});

test("marks don't pile up, Vietnamese stays as typed", () => {
  const marks = (text: string) => text.match(/\p{M}/gu)?.length ?? 0;
  assert.deepEqual(cleanChatText("Z" + "\u030d".repeat(180)), { text: "Z" + "\u030d".repeat(3) });
  assert.deepEqual(cleanChatText("Z" + "\u030d".repeat(50) + " b"), { text: "Z" + "\u030d".repeat(3) + " b" });
  // Invisible characters in between don't help.
  for (const between of ["\u200d", "\u200b", "\u2060", "\u202e", "\u0000", "\u034f"]) {
    const cleaned = cleanChatText("Z" + `\u030d${between}`.repeat(60));
    assert.ok("text" in cleaned && marks(cleaned.text) <= 3, JSON.stringify(between));
  }
  const vietnamese = "Ễ Ậ Ữ Ặ Ỗ ỡ: Nguyễn đặt trà sữa, uống nước rồi nghỉ tí nhé! TIỆM TRÀ RỘNG RÃI, KỂ CẢ BUỔI TỐI";
  for (const form of ["NFC", "NFD"]) assert.deepEqual(cleanChatText(vietnamese.normalize(form)), { text: vietnamese.normalize("NFC") });
});

test("too fast is refused, both places together, and only for that player", async () => {
  const results = [];
  for (let i = 0; i < 4; i++) results.push(await say("an", `${i}`));
  results.push(await tell("an", "Bo", "4"), await tell("an", "Bo", "5"), await say("an", "6"));
  assert.deepEqual(results, ["ok", "ok", "ok", "ok", "ok", "rate", "rate"]);
  assert.equal(await say("bo", "x"), "ok");
  clock += 2000;
  assert.deepEqual([await say("an", "7"), await say("an", "8")], ["ok", "rate"]);
  let refused = 0;
  for (let i = 0; i < 40; i++) if ((await ask("cy", { action: "get" })).result === "rate") refused++;
  assert.equal(refused, 10);
});

test("histories keep the latest messages, with growing ids", async () => {
  for (let i = 1; i <= CHAT_HISTORY + 5; i++) {
    assert.equal(await say("cy", `g${i}`), "ok");
    assert.equal(await tell("an", "Bo", `p${i}`), "ok");
    clock += i % 2 ? 4000 : 0; // also several in the same millisecond
  }
  const { general, conversations } = await state("bo");
  const { messages, unread } = await history("bo", "An");
  for (const [list, prefix] of [[general, "g"], [messages, "p"]] as const) {
    assert.equal(list.length, CHAT_HISTORY);
    assert.deepEqual([list[0].text, list.at(-1)!.text], [`${prefix}6`, `${prefix}${CHAT_HISTORY + 5}`]);
    assert.ok(list.every((m, i) => !i || m.id > list[i - 1].id));
  }
  assert.deepEqual([unread, conversations[0].unread], [CHAT_HISTORY, CHAT_HISTORY]);
  await chat.store.flush();
  assert.equal(JSON.parse(saved.get(pair("an", "bo"))!).messages.length, CHAT_HISTORY);
});

test("unread: counted per friend until read, told to every tab once", async () => {
  for (const text of ["1", "2", "3"]) await tell("an", "Bo", text);
  const { messages } = await history("bo", "An");
  assert.equal((await state("bo")).conversations[0].unread, 3); // opening alone reads nothing
  assert.equal((await state("an")).conversations[0].unread, 0);
  sent = [];
  const read = (id: number) => ask("bo", { action: "read", with: "An", id });
  await read(messages[1].id);
  await read(messages[0].id); // late: must not bring any back
  await read(messages[1].id);
  assert.deepEqual(sent, [{ to: "bo", event: CHAT_READ, payload: { with: "An", unread: 1 } }]);
  await read(Number.MAX_SAFE_INTEGER); // not further than what is there
  await tell("an", "Bo", "4");
  assert.equal((await state("bo")).conversations[0].unread, 1);
  await chat.store.flush();
  assert.equal((await state("bo", open())).conversations[0].unread, 1);
});

test("offline: the message waits, also over a restart", async () => {
  online.delete("bo");
  await tell("an", "Bo", "về chưa?");
  assert.deepEqual(sent.map((s) => s.to), ["an"]);
  await chat.store.flushWithin(1000);
  assert.equal(chat.store.hasUnsavedChanges(), false);
  const restarted = open();
  const { conversations } = await state("bo", restarted);
  assert.deepEqual(conversations.map((c) => [c.with, c.unread, c.last.from, c.last.text]), [["An", 1, "An", "về chưa?"]]);
  assert.deepEqual(texts((await history("bo", "An", restarted)).messages), ["về chưa?"]);
});

test("a steady chat is written together, not per message", async () => {
  await state("an");
  commands = [];
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    friends.add(pair("bo", "cy"));
    for (let i = 0; i < 10; i++) {
      await tell("an", "Bo", `${i}`);
      await tell("bo", "Cy", `${i}`);
      clock += 2000;
    }
    mock.timers.tick(CHAT_SAVE_MS - 1);
    assert.deepEqual(commands, ["read 1"]);
    mock.timers.tick(1);
    await chat.store.flush();
    assert.deepEqual(commands, ["read 1", "write 2"]);
  } finally {
    mock.timers.reset();
  }
});

test("a failed write is kept and tried again; what was written meanwhile isn't lost", async () => {
  await tell("an", "Bo", "1");
  failing = true;
  await quietly(() => chat.store.flush());
  assert.equal(chat.store.hasUnsavedChanges(), true);
  failing = false;
  await tell("an", "Bo", "2");
  const writing = chat.store.flush();
  await tell("bo", "An", "3");
  await writing;
  await chat.store.flushWithin(1000);
  assert.deepEqual(texts(JSON.parse(saved.get(pair("an", "bo"))!).messages), ["1", "2", "3"]);
});

test("storage that can't be read is an answer, not an empty history", async () => {
  await tell("an", "Bo", "1");
  await chat.store.flush();
  const restarted = open();
  failing = true;
  await quietly(async () => {
    assert.equal((await ask("bo", { action: "get" }, restarted)).result, "unavailable");
    assert.equal((await ask("bo", { action: "tell", to: "An", text: "x" }, restarted)).result, "unavailable");
  });
  failing = false;
  assert.equal((await state("bo", restarted)).conversations.length, 1);
});

test("messages sent at once keep their order", async () => {
  await Promise.all(["1", "2", "3"].map((text) => tell("an", "Bo", text)));
  assert.deepEqual(texts((await history("bo", "An")).messages), ["1", "2", "3"]);
});

test("ending a friendship deletes the messages for both, also ones that were not in memory", async () => {
  await tell("an", "Bo", "1");
  await chat.store.flush();
  chat = open();
  sent = [];
  friends.clear();
  chat.close("an", "bo");
  assert.deepEqual(sent.map((s) => [s.to, s.event, s.payload.with]), [["an", CHAT_CLOSED, "Bo"], ["bo", CHAT_CLOSED, "An"]]);
  await chat.store.flush();
  assert.equal(saved.size, 0);
  friends.add(pair("an", "bo"));
  assert.deepEqual((await state("an")).conversations, []);
  assert.equal(await tell("an", "Bo", "2"), "ok");
  assert.deepEqual(texts((await history("bo", "An")).messages), ["2"]);
});

test("a deleted player's messages go everywhere, once storage works again", async () => {
  friends.add(pair("an", "cy"));
  await say("an", "g");
  await say("bo", "stays");
  await tell("an", "Bo", "1");
  await tell("cy", "An", "2");
  await chat.store.flush();
  assert.equal(saved.size, 2);
  failing = true;
  await quietly(() => chat.forgetPlayer("an", ["bo", "cy"]));
  assert.equal(saved.size, 2);
  failing = false;
  await chat.store.flushWithin(5000);
  assert.equal(saved.size, 0);
  assert.deepEqual(texts((await state("bo")).general), ["stays"]);
});

test("memory is limited without losing anything", async () => {
  for (let i = 0; i < 6; i++) {
    players.set(`f${i}`, `F${i}`);
    friends.add(pair("an", `f${i}`));
  }
  chat = open(2);
  for (let i = 0; i < 6; i++) {
    clock += 2000;
    assert.equal(await tell("an", `F${i}`, `${i}`), "ok");
  }
  await chat.store.flush();
  assert.equal(saved.size, 6);
  commands = [];
  assert.deepEqual(texts((await history("f0", "An")).messages), ["0"]);
  assert.deepEqual(commands, ["read 1"]);
});

test("broken records are read as far as possible", () => {
  const empty = { version: 1, players: ["a", "b"], messages: [], read: [0, 0] };
  for (const raw of [undefined, null, 5, [], { messages: 3, read: "x" }, { messages: [null, {}, { id: 1, from: "c", text: "x" }] }]) {
    assert.deepEqual(parseConversation("b", "a", raw), empty);
  }
  const good = { id: 2, from: "a", at: 1, text: "x" };
  assert.deepEqual(parseConversation("a", "b", { messages: [good, good, { ...good, id: 1 }], read: [-1, 2] }), { ...empty, messages: [good], read: [0, 2] });
});
