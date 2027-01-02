// A name with a PIN needs its token at every way in: a real server, SDK clients. DEBUG_WARP=1 as in e2e runs: no way round.
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { Client, type Room } from "@colyseus/sdk";
import {
  CHAT_PROTOCOL, CHAT_REQUEST, GIFT_OUTFITS, LEGACY_CHARACTERS, Messages, PIN_PATH, PLAYER_CHARACTER_PATH, PLAYER_FASHION_PATH, PRESENCE_ROOM_NAME, PinJoinError, REPLACED_CLOSE_CODE, ROOM_NAME, ROOMS_PATH,
  SOCIAL_PROTOCOL, ServerEvents, defaultLook, type OnlinePlayer, type RoomsResponse,
} from "@boba/shared";

let server: ChildProcess;
let data = "";
let url = "";
let log = "";
const open = new Set<Room>();

async function until<T>(what: string, get: () => T | Promise<T>, ms = 15_000): Promise<NonNullable<T>> {
  for (const end = Date.now() + ms; ; await new Promise((r) => setTimeout(r, 25))) {
    const value = await get();
    if (value) return value as NonNullable<T>;
    if (Date.now() > end) assert.fail(`timed out: ${what}\n${log.slice(-1500)}`);
  }
}

before(async () => {
  data = await mkdtemp(join(tmpdir(), "boba-pin-rooms-"));
  const probe = createServer().listen(0);
  await new Promise((r) => probe.once("listening", r));
  const { port } = probe.address() as AddressInfo;
  await new Promise((r) => probe.close(r));
  url = `http://127.0.0.1:${port}`;
  const env: NodeJS.ProcessEnv = { ...process.env, TSX_TSCONFIG_PATH: join("server", "tsconfig.json"), PORT: String(port), DATA_DIR: data, ADMIN_TOKEN: "t", DEBUG_WARP: "1", EVENTS_DEFAULT: "off" };
  for (const name of ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "NODE_TEST_CONTEXT", "RENDER"]) delete env[name];
  server = spawn(process.execPath, ["--import", "tsx", join("server", "src", "index.ts")], { env, stdio: ["ignore", "pipe", "pipe"] });
  for (const out of [server.stdout!, server.stderr!]) out.on("data", (d) => (log += d));
  await until("server up", () => fetch(`${url}/health`).then((r) => r.ok, () => false), 60_000);
});
after(async () => {
  for (const room of open) await room.leave().catch(() => {});
  server?.kill("SIGKILL");
  await rm(data, { recursive: true, force: true });
});

const post = (path: string, body: object) => fetch(url + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const character = (username: string, pinToken?: string) => post(PLAYER_CHARACTER_PATH, { username, characterId: LEGACY_CHARACTERS[0].id, pinToken });
async function setPin(username: string): Promise<string> {
  const res = await post(PIN_PATH.set, { username, pin: "1234" });
  assert.equal(res.status, 200);
  return (await res.json()).pinToken;
}
let seq = 0;
async function newPlayer(): Promise<string> {
  const name = `Pin Ban ${++seq}`;
  assert.equal((await character(name)).status, 200);
  return name;
}
async function keep(joining: Promise<Room>): Promise<Room & { left?: number }> {
  const room: Room & { left?: number } = await joining;
  room.reconnection.enabled = false;
  room.onMessage("*", () => {});
  room.onLeave((code) => {
    room.left = code;
    open.delete(room);
  });
  open.add(room);
  return room;
}
const options = (username: string, pinToken?: string, deviceId = username) => ({ username, deviceId, bigRoom: true, ...(pinToken === undefined ? {} : { pinToken }) });
const create = (username: string, pinToken?: string) => keep(new Client(url).create(ROOM_NAME, options(username, pinToken)));
const enter = (roomId: string, username: string, pinToken?: string) => keep(new Client(url).joinById(roomId, options(username, pinToken)));
const presence = (username: string, pinToken?: string) => keep(new Client(url).joinOrCreate(PRESENCE_ROOM_NAME, { ...options(username, pinToken), social: SOCIAL_PROTOCOL, chat: CHAT_PROTOCOL }));
/** What a page from before PINs shows is the message: it has to say what to do. */
const refused = (joining: Promise<Room>) => assert.rejects(joining, { code: PinJoinError.PIN_REQUIRED, message: /mã PIN.*tải lại trang/ });
const players = (room: Room): any[] => [...((room.state as any)?.players?.values() ?? [])];
const rooms = async () => ((await (await fetch(url + ROOMS_PATH)).json()) as RoomsResponse).rooms;

test("without a PIN everything works as before, a token or not", async () => {
  const [host, guest] = [await newPlayer(), await newPlayer()];
  const room = await create(host);
  await enter(room.roomId, guest, "left over from somewhere");
  await presence(host);
  await until("both in", () => players(room).length === 2);
  assert.equal((await character(host)).status, 200);
});

test("with a PIN: no token, a wrong one or another player's opens nothing", async () => {
  const [name, other] = [await newPlayer(), await newPlayer()];
  const token = await setPin(name);
  const others = await setPin(other);
  const theirs = await create(other, others);
  const before = (await rooms()).length;
  for (const bad of [undefined, "", "nonsense", others]) {
    for (const spelling of [name, ` ${name.toUpperCase()} `]) {
      await refused(create(spelling, bad));
      await refused(enter(theirs.roomId, spelling, bad));
      await refused(presence(spelling, bad));
      for (const res of [await character(spelling, bad), await post(PLAYER_FASHION_PATH, { username: spelling, look: defaultLook("mai"), gift: GIFT_OUTFITS[0], pinToken: bad })]) {
        assert.equal(res.status, 401);
        assert.deepEqual(await res.json(), { error: "pin_required" });
      }
    }
  }
  assert.equal((await rooms()).length, before, "no room was opened");

  assert.equal((await character(name, token)).status, 200);
  const made = await post(PLAYER_FASHION_PATH, { username: name, look: defaultLook("mai"), gift: GIFT_OUTFITS[0], pinToken: token });
  assert.equal((await made.json()).created, true);
  await presence(name, token);
  await enter(theirs.roomId, name, token);
  await until("both in", () => players(theirs).length === 2);
  // Their own room, and coming back to a seat.
  const own = await create(name, token);
  await refused(enter(own.roomId, name));
  const again = await enter(own.roomId, name, token);
  await until("the older tab is replaced", () => own.left === REPLACED_CLOSE_CODE);
  assert.equal(players(again).length, 1);
});

test("setting a PIN ends the sessions from before it, and only those", async () => {
  const [name, guest] = [await newPlayer(), await newPlayer()];
  const room = await create(name);
  const visitor = await enter(room.roomId, guest);
  const lobby = [await presence(name), await presence(name)];
  const watcher = await presence(guest);
  let online: OnlinePlayer[] = [];
  watcher.onMessage(ServerEvents.Online, (list: OnlinePlayer[]) => (online = list));
  watcher.send(Messages.ListOnline);
  await until("both online", () => online.some((p) => p.name === name));

  const token = await setPin(name);
  // What a closing connection still sends is not done in their name.
  lobby[0].send(CHAT_REQUEST, { action: "send", text: "x" });
  await until("put out", () => [room, ...lobby].every((r) => r.left === REPLACED_CLOSE_CODE));
  await until("gone for the others", () => players(visitor).length === 1 && !online.some((p) => p.name === name));
  assert.deepEqual([visitor.left, watcher.left], [undefined, undefined]);
  await refused(enter(room.roomId, name));

  const back = await enter(room.roomId, name, token);
  await until("the host is back", () => players(back).some((p) => p.name === name && p.host));
  // An admin reset lets the game go on; the old token is worth nothing once there is a new PIN.
  assert.equal((await fetch(`${url}/admin/users/${encodeURIComponent(name)}/pin`, { method: "DELETE", headers: { Authorization: "Bearer t" } })).status, 200);
  await presence(name);
  assert.equal(back.left, undefined);
  const renewed = await setPin(name);
  await until("put out again", () => back.left === REPLACED_CLOSE_CODE);
  await refused(enter(room.roomId, name, token));
  await enter(room.roomId, name, renewed);
});

test("a dropped player's seat is not waiting for the old session once the name has a PIN", async () => {
  const [name, guest] = [await newPlayer(), await newPlayer()];
  const room = await create(name);
  const visitor = await enter(room.roomId, guest);
  await until("both in", () => players(visitor).length === 2);
  const { reconnectionToken } = room;
  await room.leave(false);
  await until("seat kept", () => players(visitor).some((p) => p.name === name && !p.online));
  await setPin(name);
  await until("seat free", () => players(visitor).length === 1);
  await assert.rejects(new Client(url).reconnect(reconnectionToken));
});

test("deleting a player with a PIN frees the name at once, also when it was just refused", async () => {
  const name = await newPlayer();
  await setPin(name);
  await refused(presence(name));
  const res = await fetch(`${url}/admin/users/${encodeURIComponent(name)}`, {
    method: "DELETE",
    headers: { Authorization: "Bearer t", "Content-Type": "application/json" },
    body: JSON.stringify({ confirm: true }),
  });
  assert.equal(res.status, 200);
  await presence(name);
});
