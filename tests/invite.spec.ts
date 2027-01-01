import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { Client } from "@colyseus/sdk";
import { LEGACY_CHARACTERS, GamePhase, JoinError, MAX_PLAYERS, PLAYER_CHARACTER_PATH, PRESENCE_ROOM_NAME, ROOM_NAME, type InvitePayload, type JoinOptions } from "@boba/shared";
import { joinAsHost, submitPlayerName } from "./helpers";
import { TEST_SERVER_URL } from "./ports";

/**
 * Invite flow e2e (task .agents/tasks/2026-11-28-task-39-...):
 * - T1: the host opens the invite panel, sees an online guest, invites them; the guest accepts the
 *   popup and ends up in the same room as the host.
 * - T2: the guest declines and stays in the lobby; the host's room in the lobby list offers the
 *   "Xin vào" ask-to-join button instead of a direct entry.
 * - T3–T5: a room never holds more than two players, however the joins are timed.
 * - T6: accepting an invite to a room that filled up keeps the current room and its running shift.
 * - T7: a refused invite works again once there is a seat.
 * - T8: the host leaves while a guest stays, and comes back with "Vào lại" (not while the room is full).
 * - T9: "Rời" while an invite's join is still under way, then a new room: never stuck in a room that let us go.
 * - T10: an invite that fails late does not replace the popup of a newer one.
 * - T11: a refresh (?room= link) comes back into the room; a stranger with the link stays in the lobby.
 * The e2e server runs with DEBUG_WARP=1, so onAuth lets anyone in: T1-T6 check the invite UI flow, not the
 * tokens. T7 starts its own game server without that flag.
 */

let userSeq = 0;
/** Unique per test run (shops persist per username) and within USERNAME_MAX (16). */
const uniqueName = (prefix: "host" | "guest") => `${prefix}-${Date.now().toString(36).slice(-6)}-${userSeq++}`;

const roomIdOf = (page: Page) =>
  page.evaluate(() => (window as { __GAME__?: { room: { roomId: string } } }).__GAME__?.room.roomId);

const roomNameOf = (page: Page) =>
  page.evaluate(() => (window as { __GAME__?: { state: { roomName: string } } }).__GAME__?.state.roomName ?? "");

const playersOf = (page: Page) =>
  page.evaluate(() => (window as { __GAME__?: { state: { players: { size: number } } } }).__GAME__?.state.players.size ?? 0);

/** Whether the named player is connected (undefined = not in the room). */
const onlineOf = (page: Page, name: string) =>
  page.evaluate((who) => {
    type Players = { values(): Iterable<{ name: string; online: boolean }> };
    const players = (window as { __GAME__?: { state: { players: Players } } }).__GAME__!.state.players;
    return [...players.values()].find((p) => p.name === who)?.online;
  }, name);

const hasGame = (page: Page) => page.evaluate(() => !!(window as { __GAME__?: unknown }).__GAME__);

/** Open the client in test mode, enter a name and stay in the lobby (no room created or joined). */
async function stayInLobby(page: Page, name: string): Promise<void> {
  await page.goto("/?test=1");
  await submitPlayerName(page, name);
  await expect(page.locator("#lobby-main")).toBeVisible();
}

test("T1: host invites an online player and the guest accepts into the same room", async ({ browser }) => {
  const hostName = uniqueName("host");
  const guestName = uniqueName("guest");
  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  try {
    const hostPage = await hostCtx.newPage();
    const guestPage = await guestCtx.newPage();
    await joinAsHost(hostPage, hostName);
    await stayInLobby(guestPage, guestName);

    await expect(hostPage.locator("#invite-btn")).toBeEnabled();
    await hostPage.locator("#invite-btn").click();
    await expect(hostPage.locator(".invite-row").filter({ hasText: guestName })).toBeVisible({ timeout: 20_000 });
    await expect(hostPage.locator(".invite-row").filter({ hasText: hostName })).toHaveCount(0);

    const roomName = await roomNameOf(hostPage);
    await hostPage.locator(".invite-row").filter({ hasText: guestName }).locator("button").click();

    const popup = guestPage.locator("#invite-popup");
    await expect(popup).toBeVisible({ timeout: 20_000 });
    await expect(popup).toContainText(hostName);
    await expect(popup).toContainText(roomName);
    await guestPage.locator("#invite-accept").click();

    await guestPage.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
    const hostRoomId = await roomIdOf(hostPage);
    const guestRoomId = await roomIdOf(guestPage);
    expect(guestRoomId).toBeTruthy();
    expect(guestRoomId).toBe(hostRoomId);
    await expect.poll(() => playersOf(hostPage)).toBe(2);
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("T2: guest declines and stays in the lobby; other rooms have no working entry button", async ({ browser }) => {
  const hostName = uniqueName("host");
  const guestName = uniqueName("guest");
  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  try {
    const hostPage = await hostCtx.newPage();
    const guestPage = await guestCtx.newPage();
    await joinAsHost(hostPage, hostName);
    await stayInLobby(guestPage, guestName);

    // The host's room shows up in the guest's lobby list with an enabled "Xin vào" (ask-to-join).
    const roomName = await roomNameOf(hostPage);
    const roomRow = guestPage.locator(".room-item").filter({ hasText: roomName });
    await expect(roomRow).toBeVisible({ timeout: 20_000 });
    await expect(roomRow.locator("button")).toBeEnabled();
    await expect(roomRow.locator("button")).toHaveText("Xin vào");

    // Host invites, guest declines.
    await expect(hostPage.locator("#invite-btn")).toBeEnabled();
    await hostPage.locator("#invite-btn").click();
    const guestRow = hostPage.locator(".invite-row").filter({ hasText: guestName });
    await expect(guestRow).toBeVisible({ timeout: 20_000 });
    await guestRow.locator("button").click();

    const popup = guestPage.locator("#invite-popup");
    await expect(popup).toBeVisible({ timeout: 20_000 });
    await guestPage.locator("#invite-decline").click();
    await expect(popup).toBeHidden();
    expect(await hasGame(guestPage)).toBe(false);
    expect(await playersOf(hostPage)).toBe(1);
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

// ---------------------------------------------------------------- Seats, whatever the timing
//
// sdkJoin without `bigRoom` is an older client: the room takes 2 while one is in.

/** Confirm a character for a new name, so an SDK client (no browser) can join with it. */
async function confirmCharacter(request: APIRequestContext, username: string, server = TEST_SERVER_URL): Promise<void> {
  const res = await request.post(`${server}${PLAYER_CHARACTER_PATH}`, { data: { username, characterId: LEGACY_CHARACTERS[0].id } });
  expect(res.ok()).toBe(true);
}

/** Join over the SDK as the browser would (own deviceId per name, so the same name counts as the same browser). */
const sdkJoin = (roomId: string, username: string, options: Partial<JoinOptions> = {}) =>
  new Client(TEST_SERVER_URL).joinById(roomId, { username, deviceId: `device-${username}`, ...options });

const FULL = "Phòng đã đủ người";

test("T3: guests joining at the same moment — exactly one gets in, the others are told the room is full", async ({ page, request }) => {
  await joinAsHost(page, uniqueName("host"));
  const roomId = (await roomIdOf(page))!;
  for (let round = 0; round < 5; round++) {
    const names = Array.from({ length: 4 }, () => uniqueName("guest"));
    for (const name of names) await confirmCharacter(request, name);
    const results = await Promise.allSettled(names.map((name) => sdkJoin(roomId, name)));
    const joined = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    const refused = results.flatMap((r) => (r.status === "rejected" ? [r.reason as { code?: number; message?: string }] : []));
    expect(joined).toHaveLength(1);
    expect(refused.map((e) => [e.code, e.message])).toEqual(Array(3).fill([JoinError.ROOM_FULL, FULL]));
    await expect.poll(() => playersOf(page)).toBe(2);
    // The seat is free again for the next round.
    await joined[0].leave();
    await expect.poll(() => playersOf(page)).toBe(1);
  }
});

test("T4: a dropped player keeps the seat — a stranger is refused, the player comes back", async ({ page, request }) => {
  await joinAsHost(page, uniqueName("host"));
  const roomId = (await roomIdOf(page))!;
  const guest = uniqueName("guest");
  const stranger = uniqueName("guest");
  for (const name of [guest, stranger]) await confirmCharacter(request, name);
  const first = await sdkJoin(roomId, guest);
  await expect.poll(() => playersOf(page)).toBe(2);
  first.reconnection.enabled = false; // the SDK must not come back by itself
  await first.leave(false); // not a "Rời": the server keeps the seat
  await expect.poll(() => onlineOf(page, guest)).toBe(false);

  await expect(sdkJoin(roomId, stranger)).rejects.toMatchObject({ code: JoinError.ROOM_FULL, message: FULL });
  // Coming back while strangers keep knocking still works.
  const [back, ...knocks] = await Promise.allSettled([sdkJoin(roomId, guest), sdkJoin(roomId, stranger), sdkJoin(roomId, stranger)]);
  expect(back.status).toBe("fulfilled");
  expect(knocks.map((k) => k.status)).toEqual(["rejected", "rejected"]);
  await expect.poll(() => onlineOf(page, guest)).toBe(true);
  expect(await playersOf(page)).toBe(2);
  if (back.status === "fulfilled") await back.value.leave();
});

test("T5: two invited guests accept the last seat together — one plays, the other stays in the lobby and reads that the room is full", async ({ browser, request }) => {
  test.setTimeout(90_000);
  const hostCtx = await browser.newContext();
  const guestCtxs = [await browser.newContext(), await browser.newContext()];
  try {
    const hostPage = await hostCtx.newPage();
    await joinAsHost(hostPage, uniqueName("host"));
    for (let i = 0; i < MAX_PLAYERS - 2; i++) {
      const name = uniqueName("guest");
      await confirmCharacter(request, name);
      await sdkJoin((await roomIdOf(hostPage))!, name, { bigRoom: true });
    }
    const guests: Page[] = [];
    await hostPage.locator("#invite-btn").click();
    for (const ctx of guestCtxs) {
      const name = uniqueName("guest");
      const guestPage = await ctx.newPage();
      await stayInLobby(guestPage, name);
      await hostPage.locator(".invite-row").filter({ hasText: name }).locator("button").click({ timeout: 20_000 });
      await expect(guestPage.locator("#invite-popup")).toBeVisible({ timeout: 20_000 });
      guests.push(guestPage);
    }
    await Promise.all(guests.map((g) => g.locator("#invite-accept").click()));
    const entered = async () => (await Promise.all(guests.map(hasGame))).filter(Boolean).length;
    await expect.poll(entered, { timeout: 20_000 }).toBe(1);
    const loser = (await hasGame(guests[0])) ? guests[1] : guests[0];
    await expect(loser.locator("#lobby-error")).toHaveText(FULL);
    expect(await entered()).toBe(1);
    expect(await playersOf(hostPage)).toBe(MAX_PLAYERS);
  } finally {
    await hostCtx.close();
    for (const ctx of guestCtxs) await ctx.close();
  }
});

test("T6: accepting an invite to a room that just filled up keeps the running shift; the invite works later", async ({ browser, request }) => {
  test.setTimeout(90_000);
  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const phaseOf = (page: Page) =>
    page.evaluate(() => (window as { __GAME__?: { state: { phase: string } } }).__GAME__?.state.phase);
  try {
    const hostPage = await hostCtx.newPage();
    const guestPage = await guestCtx.newPage();
    const guestName = uniqueName("guest");
    await joinAsHost(hostPage, uniqueName("host"));
    await joinAsHost(guestPage, guestName);
    const hostRoom = (await roomIdOf(hostPage))!;
    const ownRoom = await roomIdOf(guestPage);
    await guestPage.evaluate(() =>
      (window as { __GAME__?: { send(type: string, payload: unknown): void } }).__GAME__!.send("start_shift", { venue: "shop" }),
    );
    await expect.poll(() => phaseOf(guestPage)).toBe(GamePhase.Playing);

    await hostPage.locator("#invite-btn").click();
    await hostPage.locator(".invite-row").filter({ hasText: guestName }).locator("button").click({ timeout: 20_000 });
    const popup = guestPage.locator("#invite-popup");
    await expect(popup).toBeVisible({ timeout: 20_000 });
    const other = uniqueName("guest");
    await confirmCharacter(request, other);
    const taker = await sdkJoin(hostRoom, other);

    await guestPage.locator("#invite-accept").click();
    await expect(popup).toContainText(FULL);
    expect(await roomIdOf(guestPage)).toBe(ownRoom);
    expect(await playersOf(guestPage)).toBe(1);
    expect(await phaseOf(guestPage)).toBe(GamePhase.Playing);
    await expect(guestPage.locator("#game-screen")).toBeVisible();

    await taker.leave();
    await expect.poll(() => playersOf(hostPage)).toBe(1);
    await expect(guestPage.locator("#invite-accept")).toHaveText("Thử lại");
    await guestPage.locator("#invite-accept").click();
    await expect.poll(() => roomIdOf(guestPage), { timeout: 20_000 }).toBe(hostRoom);
    await expect.poll(() => playersOf(hostPage)).toBe(2);
    // One canvas: the old game is gone.
    await expect(guestPage.locator("#game canvas")).toHaveCount(1);
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

/** A game server of its own that does check invite tokens (no DEBUG_WARP), with its own data folder. */
async function startPrivateServer(): Promise<{ url: string; log(): string; stop(): Promise<void> }> {
  const port = await new Promise<number>((resolve) => {
    const probe = createServer().listen(0, () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });
  const dataDir = await mkdtemp(path.join(tmpdir(), "boba-invite-"));
  const env = { ...process.env, PORT: String(port), DATA_DIR: dataDir, DEBUG_WARP: "" };
  const child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], { cwd: "server", env, stdio: ["ignore", "pipe", "ignore"] });
  let log = "";
  child.stdout.on("data", (chunk) => (log += chunk));
  const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
  const stop = async () => {
    child.kill("SIGKILL");
    await exited;
    await rm(dataDir, { recursive: true, force: true });
  };
  const url = `http://localhost:${port}`;
  try {
    await expect.poll(() => fetch(`${url}/health`).then((r) => r.ok, () => false), { timeout: 30_000 }).toBe(true);
  } catch (err) {
    await stop();
    throw err;
  }
  return { url, log: () => log, stop };
}

test("T7: with invites enforced, whoever lost the race for the last seat gets in later with the same invite", async ({ request }) => {
  test.setTimeout(90_000);
  const server = await startPrivateServer();
  try {
    const optionsOf = (username: string) => ({ username, deviceId: `device-${username}` });
    const host = uniqueName("host");
    await confirmCharacter(request, host, server.url);
    const room = await new Client(server.url).create(ROOM_NAME, optionsOf(host));
    room.onMessage("*", () => {});

    for (let round = 0; round < 5; round++) {
      const guests = await Promise.all(
        [uniqueName("guest"), uniqueName("guest")].map(async (name) => {
          await confirmCharacter(request, name, server.url);
          const presence = await new Client(server.url).joinOrCreate(PRESENCE_ROOM_NAME, optionsOf(name));
          presence.onMessage("*", () => {});
          const invite = new Promise<InvitePayload>((resolve) => presence.onMessage("invite", resolve));
          room.send("invite_player", { target: name });
          const { token } = await invite;
          const join = (inviteToken?: string) =>
            new Client(server.url).joinById(room.roomId, { ...optionsOf(name), inviteToken });
          return { token, join, presence };
        }),
      );
      await expect(guests[0].join()).rejects.toMatchObject({ code: JoinError.NOT_INVITED });

      const results = await Promise.allSettled(guests.map((g) => g.join(g.token)));
      const won = results.findIndex((r) => r.status === "fulfilled");
      const lost = 1 - won;
      expect(results[lost]).toMatchObject({ status: "rejected", reason: { code: JoinError.ROOM_FULL } });
      await (results[won] as PromiseFulfilledResult<{ leave(): Promise<unknown> }>).value.leave();

      const second = await guests[lost].join(guests[lost].token);
      await second.leave();
      // Used up by now, for both of them.
      for (const g of guests) await expect(g.join(g.token)).rejects.toMatchObject({ code: JoinError.NOT_INVITED });
      for (const g of guests) await g.presence.leave();
    }
    // The losers were refused after their token was spent, and got it back (not refused before it was looked at).
    const handedBack = () => server.log().split("handed back").length - 1;
    await expect.poll(handedBack).toBeGreaterThan(0);

    // Every time, whatever the timing: a guest without a character spends the token, is refused, and gets it back.
    const before = handedBack();
    const late = uniqueName("guest");
    const presence = await new Client(server.url).joinOrCreate(PRESENCE_ROOM_NAME, optionsOf(late));
    presence.onMessage("*", () => {});
    const invite = new Promise<InvitePayload>((resolve) => presence.onMessage("invite", resolve));
    room.send("invite_player", { target: late });
    const inviteToken = (await invite).token;
    const join = () => new Client(server.url).joinById(room.roomId, { ...optionsOf(late), inviteToken });
    await expect(join()).rejects.toMatchObject({ code: JoinError.CHARACTER_REQUIRED });
    await expect.poll(handedBack).toBe(before + 1);
    await confirmCharacter(request, late, server.url);
    await (await join()).leave();
    await presence.leave();
    await room.leave();
  } finally {
    await server.stop();
  }
});

test("T8: the host leaves a room with a guest in it and comes back from the lobby", async ({ browser, request }) => {
  const hostCtx = await browser.newContext();
  try {
    const hostPage = await hostCtx.newPage();
    await joinAsHost(hostPage, uniqueName("host"));
    const roomId = (await roomIdOf(hostPage))!;
    const roomName = await roomNameOf(hostPage);
    const [guest, other] = [uniqueName("guest"), uniqueName("guest")];
    for (const name of [guest, other]) await confirmCharacter(request, name);
    const stays = await sdkJoin(roomId, guest);
    await expect.poll(() => playersOf(hostPage)).toBe(2);

    await hostPage.evaluate(() => document.querySelector<HTMLButtonElement>("#leave-btn")!.click());
    const row = hostPage.locator(".room-item").filter({ hasText: roomName });
    await expect(row.locator(".room-count")).toHaveText("1/2");
    await expect(row.locator("button")).toHaveText("Vào lại");
    await expect(row.locator("button")).toBeEnabled();

    // Someone took the host's place: no way in until they leave.
    const taker = await sdkJoin(roomId, other);
    await expect(row.locator("button")).toBeDisabled();
    await taker.leave();
    await expect(row.locator("button")).toBeEnabled();

    await row.locator("button").click();
    await expect.poll(() => roomIdOf(hostPage), { timeout: 20_000 }).toBe(roomId);
    await expect.poll(() => playersOf(hostPage)).toBe(2);
    await expect(hostPage.locator("#invite-btn")).toBeEnabled(); // still the host
    await stays.leave();
  } finally {
    await hostCtx.close();
  }
});

/** A room opened over the SDK by a new player, who can invite from there. */
async function sdkHost(request: APIRequestContext) {
  const name = uniqueName("host");
  await confirmCharacter(request, name);
  const room = await new Client(TEST_SERVER_URL).create(ROOM_NAME, { username: name, deviceId: `device-${name}` });
  room.onMessage("*", () => {});
  /** Invite the player on `page` until the popup is there (their presence connection may still be opening). */
  const invite = (page: Page, target: string) =>
    expect(async () => {
      room.send("invite_player", { target });
      await expect(page.locator("#invite-popup")).toContainText(name, { timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
  return { name, room, invite };
}

/** Keep the page's join of that room on hold until `release`; `asked` resolves once the page tried. */
async function holdJoin(page: Page, roomId: string) {
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  let onAsked = () => {};
  const asked = new Promise<void>((resolve) => (onAsked = resolve));
  await page.route(
    (url) => url.pathname.endsWith(`/matchmake/joinById/${roomId}`),
    async (route) => {
      onAsked();
      await gate;
      await route.continue();
    },
  );
  return { asked, release };
}

const openRooms = async (request: APIRequestContext) => JSON.stringify(await (await request.get(`${TEST_SERVER_URL}/rooms`)).json());

test("T9: leaving while an invite's join is under way and opening a new room never ends in a dead room", async ({ page, request }) => {
  const guest = uniqueName("guest");
  await joinAsHost(page, guest);
  const host = await sdkHost(request);
  await host.invite(page, guest);
  const join = await holdJoin(page, host.room.roomId);
  await page.locator("#invite-accept").click();
  await join.asked;

  await page.evaluate(() => document.querySelector<HTMLButtonElement>("#leave-btn")!.click());
  await page.locator("#create-btn").click();
  await expect.poll(() => hasGame(page)).toBe(true);
  const newer = (await roomIdOf(page))!;
  expect(await openRooms(request)).toContain(newer);

  // The late join takes our seat in the newer room, which closes: its game must not stay on screen.
  join.release();
  await expect.poll(() => openRooms(request), { timeout: 20_000 }).not.toContain(newer);
  await expect.poll(() => roomIdOf(page)).not.toBe(newer);
  await expect
    .poll(async () => (await roomIdOf(page)) === host.room.roomId || (await page.locator("#lobby-main").isVisible()))
    .toBe(true);
  await host.room.leave();
});

test("T10: an older invite failing leaves the newer invite's popup alone", async ({ page, request }) => {
  const guest = uniqueName("guest");
  await joinAsHost(page, guest);
  const [older, newer] = [await sdkHost(request), await sdkHost(request)];
  await older.invite(page, guest);
  const join = await holdJoin(page, older.room.roomId);
  const taker = uniqueName("guest");
  await confirmCharacter(request, taker);
  const taken = await sdkJoin(older.room.roomId, taker);
  await page.locator("#invite-accept").click();
  await join.asked;
  await newer.invite(page, guest);

  const failed = page.waitForEvent("console", { predicate: (m) => m.type() === "error" && m.text().includes(FULL) });
  join.release();
  await failed;
  const popup = page.locator("#invite-popup");
  await expect(popup).toContainText(newer.name);
  await expect(popup).not.toContainText(FULL);
  await page.locator("#invite-accept").click();
  await expect.poll(() => roomIdOf(page), { timeout: 20_000 }).toBe(newer.room.roomId);
  for (const room of [taken, older.room, newer.room]) await room.leave();
});

test("T11: a refresh comes back into the room by its link; a stranger opening the link stays in the lobby", async ({ browser, request }) => {
  test.setTimeout(90_000);
  const ctxs = [await browser.newContext(), await browser.newContext()];
  // Without ?test=1: test mode joins any linked room straight away, which is not what players get.
  const roomParam = (page: Page) => new URL(page.url()).searchParams.get("room");
  const playing = (page: Page) => expect(page.locator("#game-screen")).toBeVisible({ timeout: 30_000 });
  try {
    const [hostPage, guestPage] = await Promise.all(ctxs.map((ctx) => ctx.newPage()));
    const [hostName, guestName] = [uniqueName("host"), uniqueName("guest")];
    await hostPage.goto("/");
    await submitPlayerName(hostPage, hostName);
    await hostPage.locator("#create-btn").click();
    await playing(hostPage);
    const roomId = roomParam(hostPage)!;
    expect(roomId).toBeTruthy();
    const count = hostPage.locator("#player-count");

    await hostPage.reload();
    await playing(hostPage);
    expect(roomParam(hostPage)).toBe(roomId);
    await expect(hostPage.locator("#invite-btn")).toBeEnabled(); // still the host

    // Someone else with the link: the lobby, and the link is dropped.
    await guestPage.goto(`/?room=${roomId}`);
    await submitPlayerName(guestPage, guestName);
    await expect.poll(() => roomParam(guestPage), { timeout: 20_000 }).toBeNull();
    await expect(guestPage.locator("#lobby-main")).toBeVisible();
    await expect(count).toHaveText("1/5");

    // Let in by the host, they have a seat to come back to.
    await guestPage.locator(".room-item").filter({ hasText: hostName }).locator("button").click();
    await hostPage.locator("#join-request-accept").click({ timeout: 20_000 });
    await playing(guestPage);
    await expect(count).toHaveText("2/5");
    await guestPage.reload();
    await playing(guestPage);
    expect(roomParam(guestPage)).toBe(roomId);
    await expect(count).toHaveText("2/5");
    expect(await openRooms(request)).toContain(roomId);
  } finally {
    for (const ctx of ctxs) await ctx.close();
  }
});
