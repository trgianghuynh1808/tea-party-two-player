// The mini game through a real server (own port, own temporary data folder) with SDK clients, no browser.
// Not part of `npm run test:unit`; run: node --import tsx --test unit-tests/rooms/minigame-room.test.ts
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client, type Room } from "@colyseus/sdk";
import {
  areaOf, CLIMB_LEVEL, CLIMB_LEVELS, climbRespawnPoint, Messages, MINIGAME, MINIGAME_ENTER_ZONE, MINIGAME_GATE, MINIGAME_PROTOCOL, MINIGAME_YARD_SPAWNS, ROOM_NAME, ServerEvents, usernameKey,
  type ClimbInput, type ClimbReport, type MiniGameMessage, type MiniGameNews,
} from "../../shared/src/index.ts";
import { ClimbSim } from "../../client/src/scenes/climbSim.ts";

const root = path.resolve(import.meta.dirname, "../..");
let server: ChildProcess;
let data = "";
let port = 0;
let base = "";
let log = "";
const rooms: Room[] = [];
const loops: ReturnType<typeof setInterval>[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(what: string, get: () => T | Promise<T>, ms = 15_000): Promise<NonNullable<T>> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await get();
    if (value) return value;
    if (Date.now() > end) assert.fail(`timed out: ${what}\n${log.slice(-1500)}`);
    await sleep(25);
  }
}

async function start() {
  const env: NodeJS.ProcessEnv = { ...process.env, PORT: String(port), DATA_DIR: data, DEBUG_WARP: "1", EVENTS_DEFAULT: "off", EVENTS_RECORD: "" };
  for (const name of ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "NODE_TEST_CONTEXT"]) delete env[name];
  server = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], { cwd: path.join(root, "server"), env, stdio: ["ignore", "pipe", "pipe"] });
  for (const out of [server.stdout!, server.stderr!]) out.on("data", (d) => (log += d));
  await until("server up", () => fetch(`${base}/health`).then((r) => r.ok, () => false), 60_000);
}
async function stop() {
  const old = server; // `server` may already be the next one when the timer below runs out
  if (!old || old.exitCode !== null) return;
  const gone = new Promise((r) => old.once("exit", r));
  old.kill();
  const timer = setTimeout(() => old.kill("SIGKILL"), 20_000);
  await gone;
  clearTimeout(timer);
}
before(async () => {
  data = await mkdtemp(path.join(tmpdir(), "boba-minigame-"));
  const probe = createServer().listen(0);
  await new Promise((r) => probe.once("listening", r));
  ({ port } = probe.address() as AddressInfo);
  await new Promise((r) => probe.close(r));
  base = `http://localhost:${port}`;
  await start();
});
after(async () => {
  for (const loop of loops) clearInterval(loop);
  for (const room of rooms) await room.leave().catch(() => {});
  await stop();
  await rm(data, { recursive: true, force: true });
});

const idOf = (name: string) => `u_${createHash("sha256").update(usernameKey(name)).digest("hex").slice(0, 32)}`;
async function player(name: string, characterId: string) {
  for (const kind of ["users", "shops"]) await mkdir(path.join(data, kind), { recursive: true });
  const at = "2026-01-01T00:00:00.000Z";
  await writeFile(path.join(data, "users", `${idOf(name)}.json`), JSON.stringify({ version: 1, name, key: usernameKey(name), shopId: idOf(name), characterId, createdAt: at, lastSeenAt: at }));
  await writeFile(path.join(data, "shops", `${idOf(name)}.json`), JSON.stringify({ version: 1, money: 0, decorations: [] }));
}

interface Seat { room: Room; me(): any; game(): any; news: MiniGameNews[]; failed: string[]; heard: ClimbReport[]; act(message: MiniGameMessage | object): void; keys(k: Partial<ClimbInput>): void }
/** `minigame`: what the client says it can play; `false` = from before the mini games, `true` = the first version of them. */
async function enter(username: string, { roomId, minigame = MINIGAME_PROTOCOL }: { roomId?: string; minigame?: number | boolean } = {}): Promise<Seat> {
  const options = { username, deviceId: username, livestock: true, bigRoom: true, ...(minigame ? { minigame } : {}) };
  const client = new Client(base);
  const room: Room = roomId ? await client.joinById(roomId, options) : await client.create(ROOM_NAME, options);
  rooms.push(room);
  const news: MiniGameNews[] = [];
  const failed: string[] = [];
  const heard: ClimbReport[] = [];
  // Plays like the game's client does, 60 frames a second.
  const sim = new ClimbSim(room.sessionId, (report) => room.send(Messages.MiniGameReport, report));
  room.onMessage("*", (type, message) => {
    if (type === ServerEvents.MiniGameNews) news.push(message as MiniGameNews);
    if (type === ServerEvents.MiniGameFriend) {
      heard.push(message as ClimbReport);
      sim.receive(message as ClimbReport, performance.now());
    }
    if (type === ServerEvents.InteractFailed) failed.push((message as { reason: string }).reason);
  });
  const me = () => (room.state as any)?.players?.get(room.sessionId);
  await until(`${username} in the room`, me);
  loops.push(setInterval(() => sim.update(performance.now(), room.state as any, room.connection.isOpen), 1000 / 60));
  return {
    room, me, news, failed, heard,
    game: () => (room.state as any).minigame,
    act: (message) => room.send(Messages.MiniGame, message),
    keys: (k) => sim.hold({ left: false, right: false, jump: false, ...k }),
  };
}
const mat = { x: (MINIGAME_ENTER_ZONE.left + MINIGAME_ENTER_ZONE.right) / 2, y: MINIGAME_ENTER_ZONE.top + 14 };
async function warp(seat: Seat, to: { x: number; y: number }) {
  const seq = seat.me().teleportSeq;
  seat.room.send("debug_warp", to);
  await until("warped", () => seat.me().teleportSeq > seq);
}
const refused = async (seat: Seat, message: object, why: RegExp) => {
  const from = seat.news.length;
  seat.act(message);
  const news = await until(`refusal ${why}`, () => seat.news[from]);
  assert.equal(news.type, "refused");
  assert.match(news.text, why);
};
const INVITE = { action: "invite", game: "rope_climb" };
const inGame = (seat: Seat) => areaOf(seat.me()) === "minigame";
let seq = 0;
async function pair(guestOptions: { minigame?: number | boolean } = {}): Promise<[Seat, Seat]> {
  const n = ++seq;
  await player(`Chu ${n}`, "potion_boy");
  await player(`Khach ${n}`, "bat_girl");
  const a = await enter(`Chu ${n}`);
  return [a, await enter(`Khach ${n}`, { roomId: a.room.roomId, ...guestOptions })];
}
async function play([a, b]: [Seat, Seat]) {
  await warp(a, mat);
  a.act(INVITE);
  await until("the invite", () => b.game().inviter === a.room.sessionId);
  b.act({ action: "accept" });
  await until("both in", () => [a, b].every((s) => inGame(a) && inGame(b) && s.game().game === "rope_climb"));
}
const outside = (seat: Seat) => MINIGAME_YARD_SPAWNS.some((p) => p.x === seat.me().x && p.y === seat.me().y);
/** Nothing of a game or an invite is left. */
async function clean(seat: Seat) {
  // Messages can arrive a moment before the state they tell about.
  await until("nothing going on", () => !seat.game().inviter && !seat.game().game);
  const { enabled, inviteGame, inviter, game, first, second, rope, airborne, checkpoint, respawns, finished, timeMs, paused, protocol, level, inviteLevel, gates, clock, newBest, invitee } = seat.game();
  assert.deepEqual(
    { enabled, inviteGame, inviter, game, first, second, rope, airborne, checkpoint, respawns, finished, timeMs, paused, protocol, level, inviteLevel, gates, clock, newBest, invitee },
    { enabled: false, inviteGame: "", inviter: "", game: "", first: "", second: "", rope: false, airborne: 0, checkpoint: 0, respawns: 0, finished: false, timeMs: 0, paused: false, protocol: MINIGAME_PROTOCOL, level: "", inviteLevel: "", gates: 0, clock: 0, newBest: false, invitee: "" },
  );
}

test("T5: invited, accepted, both play; walking messages and other actions do nothing there", async () => {
  const seats = await pair();
  const [a, b] = seats;
  assert.deepEqual([a.game().protocol, a.game().enabled], [MINIGAME_PROTOCOL, false]); // the first version goes by `enabled`
  await refused(a, INVITE, /cổng/);
  await refused(b, { action: "accept" }, /không còn/);

  // Asked from anywhere, even while being carried around.
  await warp(a, mat);
  await refused(a, { action: "invite", game: "chess" }, /Không có/);
  a.act(INVITE);
  await until("the invite", () => b.game().inviter === a.room.sessionId && b.game().inviteGame === "rope_climb");
  a.act({ action: "accept" }); // not theirs to answer
  b.act({ action: "decline" });
  await until("declined", () => a.news.some((n) => n.type === "declined"));
  await clean(a);
  await refused(a, INVITE, /Chờ/);
  await sleep(3100);
  a.act(INVITE);
  await until("the invite", () => b.game().inviter);
  a.act({ action: "cancel" });
  await until("taken back", () => !b.game().inviter);

  await warp(b, mat);
  a.room.send("carry");
  await until("carried", () => b.me().carriedBy === a.room.sessionId);
  await play(seats);
  assert.ok(!b.me().carriedBy && !a.me().carrying);
  assert.deepEqual([a.game().first, a.game().second], [a.room.sessionId, b.room.sessionId]);
  assert.deepEqual([a.me().x, a.me().y], [MINIGAME.x + climbRespawnPoint(0, 0).x, CLIMB_LEVEL.spawn.y]);
  const start = b.me().x;

  a.room.send("position", { x: a.me().x + 5, y: a.me().y, direction: "right", teleportSeq: a.me().teleportSeq });
  for (const type of ["dance", "hug", "carry", "cradle", "kiss", "sleep", "tantrum", "interact", "use_door", "start_fishing"]) a.room.send(type);
  for (const bad of [null, "RJ", { left: 1, right: "yes" }, []]) a.room.send(Messages.MiniGameReport, bad);
  for (const bad of [null, 5, "leave", {}, { action: "toString" }]) a.room.send(Messages.MiniGame, bad);
  await sleep(400);
  assert.equal(a.me().x, MINIGAME.x + climbRespawnPoint(0, 0).x);
  assert.ok(!a.me().dancing && !a.me().sleeping && !a.me().hugWith && !a.me().carrying);
  assert.equal((a.room.state as any).fishPhase, "idle");
  assert.deepEqual(a.failed, []);

  // Keys move the one who holds them, and both see it.
  b.keys({ right: true });
  await until("b runs", () => a.room.state && (a.room.state as any).players.get(b.room.sessionId).x > start + 100);
  b.keys({});
  assert.equal(b.me().direction, "right");
  assert.equal(a.me().x, MINIGAME.x + climbRespawnPoint(0, 0).x);
  // A tap within one server tick still jumps.
  a.keys({ jump: true });
  a.keys({});
  await until("jumped", () => b.game().airborne & 1);
  await until("landed", () => !b.game().airborne);
  // Passed on as it was sent, about 30 a second, without waiting for the patches.
  const from = a.heard.length;
  await sleep(1000);
  const heard = a.heard.slice(from);
  assert.ok(heard.length >= 20 && heard.length <= 40, `${heard.length} reports a second`);
  assert.ok(heard.every((r, i) => r.epoch === b.me().teleportSeq && (!i || r.tick > heard[i - 1].tick)));
  // Somewhere they can't have got to: back, for this player only.
  const [mine, theirs] = [a.me().teleportSeq, b.me().teleportSeq];
  a.room.send(Messages.MiniGameReport, { ...heard[0], tick: b.heard.at(-1)!.tick + 30, epoch: mine, x: 2320, y: 400 });
  await until("put back", () => a.me().teleportSeq === mine + 1);
  assert.equal(a.me().x, MINIGAME.x + climbRespawnPoint(0, 0).x);
  assert.equal(b.me().teleportSeq, theirs);
  for (const seat of seats) seat.act({ action: "leave" });
  await until("out", () => outside(a) && outside(b));
});

test("T5: the rope, the spikes and the finish show in the state; again from the start", async () => {
  const seats = await pair();
  const [a, b] = seats;
  await play(seats);
  const { x } = a.me();
  a.act({ action: "restart" }); // only once finished
  await warp(a, { x: MINIGAME.x + 900, y: 400 });
  await refused(a, { action: "rope" }, /gần/);
  await warp(b, { x: MINIGAME.x + 980, y: 400 });
  a.act({ action: "rope" });
  await until("tied", () => a.game().rope && b.game().rope);
  const { teleportSeq } = b.me();
  for (const seat of seats) seat.keys({ right: true });
  await until("back at the start", () => a.game().respawns === 1);
  for (const seat of seats) seat.keys({});
  assert.equal(a.game().rope, true);
  assert.ok(b.me().teleportSeq > teleportSeq);
  assert.equal(a.me().y, CLIMB_LEVEL.spawn.y);
  assert.ok(Math.abs(a.me().x - x) < 60);
  a.act({ action: "rope" });
  await until("untied", () => !b.game().rope);
  const flag = { x: MINIGAME.x + CLIMB_LEVEL.flag.x, y: CLIMB_LEVEL.flag.y };
  await warp(a, flag);
  await sleep(200);
  assert.equal(a.game().finished, false);
  await warp(b, flag);
  await until("finished", () => a.game().finished && b.game().finished);
  assert.ok(a.game().timeMs > 0);
  b.act({ action: "restart" });
  await until("again", () => !a.game().finished && a.me().x === MINIGAME.x + climbRespawnPoint(0, 0).x);
  assert.equal(a.game().respawns, 0);
});

test("T39: a chosen level, the one after it, and the host's best time, also in their next room", async () => {
  const seats = await pair();
  const [a, b] = seats;
  const last = CLIMB_LEVELS.at(-1)!;
  const before = CLIMB_LEVELS.at(-2)!;
  await warp(b, mat);
  b.act({ ...INVITE, level: before.id }); // the guest may ask too
  await until("the invite", () => a.game().inviteLevel === before.id);
  a.act({ action: "accept" });
  await until("both in", () => seats.every((s) => inGame(s) && s.game().level === before.id));
  await until("the clock runs", () => a.game().clock > 0);
  const at = before.buttons[0];
  await warp(a, { x: MINIGAME.x + at.x, y: at.y });
  await until("the door opens", () => b.game().gates === 1);
  for (const s of seats) await warp(s, { x: MINIGAME.x + before.flag.x, y: before.flag.y });
  await until("finished", () => seats.every((s) => s.game().finished && s.game().newBest));
  const { timeMs } = a.game();
  for (const s of seats) await until("the best time", () => s.game().best.get(before.id) === timeMs);
  a.act({ action: "play", level: last.id });
  await until("the next level", () => seats.every((s) => s.game().level === last.id && !s.game().finished && !s.game().newBest));
  await until("there", () => a.me().y === last.spawn.y);
  a.act({ action: "checkpoint" });
  await until("back", () => b.game().respawns === 1);
  a.act({ action: "leave" });
  await clean(a);
  for (const s of [b, a]) await s.room.leave();
  const again = await until("in again", () => enter(`Chu ${seq}`).catch(() => undefined));
  await until("still there", () => again.game().best.get(before.id) === timeMs);
});

test("T5: a client of the first version is refused and walks through where the gate stands", async () => {
  const [host, old] = await pair({ minigame: true });
  await warp(host, mat);
  await refused(host, INVITE, /tải lại/);
  await warp(old, { x: MINIGAME_GATE.left + 60, y: MINIGAME_GATE.bottom + 30 });
  const y = MINIGAME_GATE.bottom - 40;
  old.room.send("position", { x: old.me().x, y, direction: "up", teleportSeq: old.me().teleportSeq });
  await until("walked through", () => old.me().y === y);
});

test("T52: with three in the room only the one asked can answer; the third goes on as before", async () => {
  const [a, b] = await pair();
  await player(`Ba ${seq}`, "bat_girl");
  const c = await enter(`Ba ${seq}`, { roomId: a.room.roomId });
  const id = (seat: Seat) => seat.room.sessionId;
  const ask = (to: unknown) => ({ ...INVITE, to });
  await warp(a, mat);
  await refused(a, INVITE, /Chọn bạn/);
  await refused(a, ask("nobody"), /không còn/);
  await refused(a, ask(id(a)), /không còn/);
  await refused(a, ask(7), /không còn/);

  // Everybody's first choice is b: c is asked here.
  a.act(ask(id(c)));
  await until("the invite", () => b.game().inviter === id(a) && b.game().invitee === id(c));
  b.act({ action: "decline" });
  await refused(b, { action: "accept" }, /bạn khác/);
  await warp(b, mat);
  await refused(b, ask(id(a)), /lời mời chờ/); // no yes to an invite for somebody else
  assert.equal(a.game().invitee, id(c));

  // After a "no" from c somebody else can be asked at once.
  c.act({ action: "decline" });
  await until("declined", () => a.news.some((n) => n.type === "declined"));
  await refused(a, ask(id(c)), /Chờ/);
  a.act(ask(id(b)));
  await until("b asked", () => b.game().invitee === id(b));
  a.act({ action: "cancel" });
  await clean(b);

  // A page refreshed while asked is still the one asked.
  await sleep(3100);
  a.act(ask(id(c)));
  await until("c asked", () => c.game().invitee === id(c));
  const again = await enter(`Ba ${seq}`, { roomId: a.room.roomId });
  await until("still asked", () => a.game().invitee === id(again));

  const before = { x: b.me().x, y: b.me().y };
  again.act({ action: "accept" });
  await until("a and c play", () => inGame(a) && inGame(again) && b.game().game === "rope_climb");
  assert.deepEqual([b.game().first, b.game().second], [id(a), id(again)]);
  assert.deepEqual({ x: b.me().x, y: b.me().y }, before);
  // b has no say in their game, and walks about.
  await refused(b, ask(id(a)), /Đang chơi/);
  for (const action of ["leave", "checkpoint", "rope", "restart"]) b.act({ action });
  b.room.send("position", { x: before.x, y: before.y + 8, direction: "down", teleportSeq: b.me().teleportSeq });
  await until("b walks", () => a.room.state && b.me().y === before.y + 8);
  assert.ok(inGame(a) && inGame(again) && !a.game().rope && a.game().respawns === 0);
  await b.room.leave();
  await until("b is gone", () => (a.room.state as any).players.size === 2);
  await sleep(200);
  assert.ok(inGame(a) && inGame(again) && a.game().game === "rope_climb" && !a.game().paused);
});

test("T52: somebody else leaving keeps the invite, the one asked leaving ends it", async () => {
  const [a, b] = await pair();
  await player(`Ba ${seq}`, "bat_girl");
  const c = await enter(`Ba ${seq}`, { roomId: a.room.roomId });
  await player(`Bon ${seq}`, "bat_girl");
  const d = await enter(`Bon ${seq}`, { roomId: a.room.roomId });
  await warp(a, mat);
  a.act({ ...INVITE, to: d.room.sessionId });
  await until("the invite", () => d.game().invitee === d.room.sessionId);
  await b.room.leave();
  await until("b is gone", () => (a.room.state as any).players.size === 3);
  await sleep(200);
  assert.deepEqual([a.game().inviter, a.game().invitee, a.news.length], [a.room.sessionId, d.room.sessionId, 0]);
  await d.room.leave();
  await until("cancelled", () => a.news.some((n) => n.type === "cancelled"));
  await clean(c);
});

test("T5: refused alone, during a shift and with an older client; a shift ends the game first", async () => {
  await player("Mot Minh", "potion_boy");
  const alone = await enter("Mot Minh");
  await warp(alone, mat);
  await refused(alone, INVITE, /2 người/);

  const [host, old] = await pair({ minigame: false });
  await warp(host, mat);
  await refused(host, INVITE, /tải lại/);
  old.act(INVITE);
  // For the older client the gate is not there.
  const inGate = { x: MINIGAME_GATE.left + 60, y: MINIGAME_GATE.bottom - 40 };
  const walk = (seat: Seat) => seat.room.send("position", { ...inGate, direction: "up", teleportSeq: seat.me().teleportSeq });
  await warp(old, { x: inGate.x, y: MINIGAME_GATE.bottom + 30 });
  walk(old);
  await until("walked through", () => old.me().y === inGate.y);
  await warp(host, { x: inGate.x, y: MINIGAME_GATE.bottom + 30 });
  const { teleportSeq } = host.me();
  walk(host);
  await until("held back", () => host.me().teleportSeq > teleportSeq && host.me().y > MINIGAME_GATE.bottom);
  assert.deepEqual(old.news, []);

  const seats = await pair();
  const [a, b] = seats;
  await play(seats);
  b.room.send("start_shift", { venue: "shop" });
  await until("in the shop", () => areaOf(a.me()) === "shop" && areaOf(b.me()) === "shop");
  await clean(a);
  assert.equal(a.news.at(-1)?.type, "ended");
  await warp(a, mat);
  await refused(a, INVITE, /trong ca/);
});

test("T6: one leaves (button or room), the other is in front of the gate and nothing is left of the game", async () => {
  const seats = await pair();
  const [a, b] = seats;
  await play(seats);
  b.act({ action: "leave" });
  await until("both out", () => outside(a) && outside(b));
  assert.notEqual(a.me().x, b.me().x);
  await clean(a);
  await until("a is told", () => a.news.some((n) => n.type === "ended"));
  assert.ok(!b.news.some((n) => n.type === "ended"));

  await play(seats);
  a.act({ action: "rope" });
  await until("tied", () => a.game().rope);
  await b.room.leave();
  await until("a is out", () => outside(a) && (a.room.state as any).players.size === 1);
  await clean(a);
  // Walking works again.
  a.room.send("position", { x: a.me().x, y: a.me().y + 8, direction: "down", teleportSeq: a.me().teleportSeq });
  const { y } = MINIGAME_YARD_SPAWNS[0];
  await until("walks", () => a.me().y === y + 8);

  // Leaving with an invite open takes it back.
  const [c, d] = await pair();
  await warp(c, mat);
  c.act(INVITE);
  await until("the invite", () => d.game().inviter);
  await d.room.leave();
  await until("cancelled", () => c.news.some((n) => n.type === "cancelled"));
  await clean(c);
});

test("T6: a page refreshed in the middle goes on; back with an older client ends it", async () => {
  const seats = await pair();
  const [a, b] = seats;
  await play(seats);
  a.keys({ right: true });
  await until("a runs", () => a.me().x > MINIGAME.x + 150);
  const again = await enter(`Chu ${seq}`, { roomId: b.room.roomId });
  assert.ok(inGame(again));
  await until("under the new session", () => b.game().first === again.room.sessionId);
  await sleep(200);
  const { x } = again.me();
  await sleep(200);
  assert.equal(again.me().x, x); // the old page's keys are let go
  again.keys({ right: true });
  await until("goes on", () => again.me().x > x + 20);
  const old = await enter(`Chu ${seq}`, { roomId: b.room.roomId, minigame: false });
  await until("both out", () => outside(old) && outside(b));
  await clean(b);
});

test("T6: while one has lost their connection the game stands still", async () => {
  const seats = await pair();
  const [a, b] = seats;
  await play(seats);
  a.keys({ right: true });
  await until("a runs", () => a.me().x > MINIGAME.x + 150);
  (b.room as any).reconnection.enabled = false;
  (b.room.connection as any).transport.close(4010);
  await until("paused", () => a.game().paused);
  const { x } = a.me();
  a.act({ action: "rope" });
  await sleep(300);
  assert.equal(a.me().x, x);
  assert.equal(a.game().rope, false);
  assert.ok(inGame(a));
  // Whoever waits may give up.
  a.act({ action: "leave" });
  await until("out", () => outside(a));
  await clean(a);
});
