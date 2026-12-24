import { expect, test, type Page } from "@playwright/test";
import { joinAsHost, submitPlayerName } from "./helpers";

/**
 * Ask-to-join e2e (task .agents/tasks/2026-11-28-task-47-...):
 * - T1: a lobby player asks the host of a room to let them in; the host accepts and the guest joins
 *   straight away (auto invite, no invite popup).
 * - T2: the host declines; the guest stays in the lobby with a refusal notice and can ask again.
 * - T3: a request nobody answers opens the button again after a minute, and a yes that comes once the guest
 *   plays elsewhere asks before pulling them anywhere.
 * - T4: two players asking at once queue up at the host, and both get their answer.
 * - T5: the host leaving answers whoever is still waiting.
 * - T6: the client opens the button by itself when the server's answer never comes.
 * - T7: an asker who got in by an invite meanwhile leaves the host's popup, and the next asker is shown.
 * - T8, T9: this client against a server one version older (the client is deployed first): `/rooms` has no `hostName`,
 *   a join request no `expiresIn` and a refusal no `roomId`.
 * The e2e server runs with DEBUG_WARP=1, so onAuth lets anyone in: these specs check the ask UI
 * flow, not the token rejection.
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

const hasGame = (page: Page) => page.evaluate(() => !!(window as { __GAME__?: unknown }).__GAME__);

/** Open the client in test mode, enter a name and stay in the lobby (no room created or joined). */
async function stayInLobby(page: Page, name: string): Promise<void> {
  await page.goto("/?test=1");
  await submitPlayerName(page, name);
  await expect(page.locator("#lobby-main")).toBeVisible();
}

/** Click "Xin vào" in the guest's lobby row for the host's room and wait for the host popup. */
async function askToJoin(guestPage: Page, hostPage: Page, roomName: string): Promise<void> {
  const roomRow = guestPage.locator(".room-item").filter({ hasText: roomName });
  await expect(roomRow).toBeVisible({ timeout: 20_000 });
  const btn = roomRow.locator("button");
  await expect(btn).toHaveText("Xin vào");
  await expect(btn).toBeEnabled();
  await btn.click();
  await expect(hostPage.locator("#join-request-popup")).toBeVisible({ timeout: 20_000 });
}

test("T1: lobby player asks to join and the host accepts; guest joins the same room", async ({ browser }) => {
  const hostName = uniqueName("host");
  const guestName = uniqueName("guest");
  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  try {
    const hostPage = await hostCtx.newPage();
    const guestPage = await guestCtx.newPage();
    await joinAsHost(hostPage, hostName);
    await stayInLobby(guestPage, guestName);

    const roomName = await roomNameOf(hostPage);
    await askToJoin(guestPage, hostPage, roomName);
    const popup = hostPage.locator("#join-request-popup");
    await expect(popup).toContainText(guestName);

    await hostPage.locator("#join-request-accept").click();

    await guestPage.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
    const hostRoomId = await roomIdOf(hostPage);
    const guestRoomId = await roomIdOf(guestPage);
    expect(guestRoomId).toBeTruthy();
    expect(guestRoomId).toBe(hostRoomId);
    await expect.poll(() => playersOf(hostPage)).toBe(2);
    await expect(popup).toBeHidden();
    // Accepted through the ask flow: the guest joins straight away, no invite popup.
    await expect(guestPage.locator("#invite-popup")).toBeHidden();
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("T2: host declines, guest stays in the lobby with a notice and the button works again", async ({ browser }) => {
  const hostName = uniqueName("host");
  const guestName = uniqueName("guest");
  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  try {
    const hostPage = await hostCtx.newPage();
    const guestPage = await guestCtx.newPage();
    await joinAsHost(hostPage, hostName);
    await stayInLobby(guestPage, guestName);

    const roomName = await roomNameOf(hostPage);
    await askToJoin(guestPage, hostPage, roomName);
    await hostPage.locator("#join-request-decline").click();

    await expect(guestPage.locator("#lobby-status")).toContainText("từ chối", { timeout: 20_000 });
    expect(await hasGame(guestPage)).toBe(false);
    expect(await playersOf(hostPage)).toBe(1);
    const btn = guestPage.locator(".room-item").filter({ hasText: roomName }).locator("button");
    await expect(btn).toHaveText("Xin vào");
    await expect(btn).toBeEnabled();
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

/** The host's room row in that player's lobby. */
const rowButton = (page: Page, roomName: string) => page.locator(".room-item").filter({ hasText: roomName }).locator("button");

test("T3: an unanswered request opens the button again, and a late yes asks a guest who moved on", async ({ browser }) => {
  test.setTimeout(150_000);
  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  try {
    const hostPage = await hostCtx.newPage();
    const guestPage = await guestCtx.newPage();
    const guestName = uniqueName("guest");
    await joinAsHost(hostPage, uniqueName("host"));
    await stayInLobby(guestPage, guestName);
    const roomName = await roomNameOf(hostPage);
    const btn = rowButton(guestPage, roomName);

    // The server's own answer after a minute; the host's popup goes away with the request.
    await askToJoin(guestPage, hostPage, roomName);
    await expect(btn).toBeDisabled();
    await expect(guestPage.locator("#lobby-status")).toContainText("chưa trả lời", { timeout: 70_000 });
    await expect(btn).toBeEnabled();
    await expect(hostPage.locator("#join-request-popup")).toBeHidden();

    // Asked again, but the guest opens their own room; the host says yes only now.
    await askToJoin(guestPage, hostPage, roomName);
    await guestPage.locator("#create-btn").click();
    await guestPage.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
    const ownRoom = await roomIdOf(guestPage);
    await hostPage.locator("#join-request-accept").click();
    await expect(guestPage.locator("#invite-popup")).toContainText("đã đồng ý");
    expect(await roomIdOf(guestPage)).toBe(ownRoom);
    expect(await playersOf(hostPage)).toBe(1);

    await guestPage.locator("#invite-accept").click();
    const hostRoom = await roomIdOf(hostPage);
    await expect.poll(() => roomIdOf(guestPage), { timeout: 20_000 }).toBe(hostRoom);
    await expect.poll(() => playersOf(hostPage)).toBe(2);
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("T4: two players ask at once; the host answers both in turn", async ({ browser }) => {
  const ctxs = [await browser.newContext(), await browser.newContext(), await browser.newContext()];
  try {
    const [hostPage, first, second] = await Promise.all(ctxs.map((ctx) => ctx.newPage()));
    const [firstName, secondName] = [uniqueName("guest"), uniqueName("guest")];
    await joinAsHost(hostPage, uniqueName("host"));
    await stayInLobby(first, firstName);
    await stayInLobby(second, secondName);
    const roomName = await roomNameOf(hostPage);
    const popup = hostPage.locator("#join-request-popup");

    await askToJoin(first, hostPage, roomName);
    await rowButton(second, roomName).click();
    await expect(popup).toContainText("Còn 1 người");
    await expect(popup.locator("strong")).toHaveText(firstName);

    await hostPage.locator("#join-request-decline").click();
    await expect(first.locator("#lobby-status")).toContainText("từ chối");
    await expect(popup.locator("strong")).toHaveText(secondName);
    await hostPage.locator("#join-request-accept").click();
    await second.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
    expect(await roomIdOf(second)).toBe(await roomIdOf(hostPage));
    await expect(popup).toBeHidden();
    expect(await hasGame(first)).toBe(false);
  } finally {
    for (const ctx of ctxs) await ctx.close();
  }
});

test("T5: the host leaves without answering; the asker is told and can ask elsewhere", async ({ browser }) => {
  const ctxs = [await browser.newContext(), await browser.newContext(), await browser.newContext()];
  try {
    const [hostPage, matePage, guestPage] = await Promise.all(ctxs.map((ctx) => ctx.newPage()));
    await joinAsHost(hostPage, uniqueName("host"));
    await stayInLobby(guestPage, uniqueName("guest"));
    await askToJoin(guestPage, hostPage, await roomNameOf(hostPage));
    // Someone else keeps the room open, so it is the host's leaving (not the room closing) that answers.
    const roomId = await roomIdOf(hostPage);
    await matePage.goto(`/?test=1&room=${roomId}`);
    await submitPlayerName(matePage, uniqueName("guest")).catch(() => {}); // the lobby may be gone at once
    await expect.poll(() => playersOf(hostPage), { timeout: 20_000 }).toBe(2);

    await hostPage.evaluate(() => document.querySelector<HTMLButtonElement>("#leave-btn")!.click());
    await expect(guestPage.locator("#lobby-status")).toContainText("Chủ phòng đã rời phòng");
  } finally {
    for (const ctx of ctxs) await ctx.close();
  }
});

test("T6: without any answer from the server the button opens again by itself", async ({ browser }) => {
  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  try {
    const hostPage = await hostCtx.newPage();
    const guestPage = await guestCtx.newPage();
    await joinAsHost(hostPage, uniqueName("host"));
    await guestPage.clock.install();
    await stayInLobby(guestPage, uniqueName("guest"));
    const roomName = await roomNameOf(hostPage);
    await askToJoin(guestPage, hostPage, roomName);
    await expect(rowButton(guestPage, roomName)).toBeDisabled();
    // The guest's clock runs ahead: its own limit passes while the server still waits for the host.
    await guestPage.clock.fastForward(64_000);
    await expect(rowButton(guestPage, roomName)).toBeEnabled();
    await expect(guestPage.locator("#lobby-status")).toContainText("chưa trả lời");
    await expect(hostPage.locator("#join-request-popup")).toBeVisible();
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("T7: an asker who gets in another way leaves the host's popup", async ({ browser }) => {
  const ctxs = [await browser.newContext(), await browser.newContext(), await browser.newContext()];
  try {
    const [hostPage, first, second] = await Promise.all(ctxs.map((ctx) => ctx.newPage()));
    const [firstName, secondName] = [uniqueName("guest"), uniqueName("guest")];
    await joinAsHost(hostPage, uniqueName("host"));
    await stayInLobby(first, firstName);
    await stayInLobby(second, secondName);
    const roomName = await roomNameOf(hostPage);
    const popup = hostPage.locator("#join-request-popup");
    await askToJoin(first, hostPage, roomName);
    await rowButton(second, roomName).click();
    await expect(popup).toContainText("Còn 1 người");

    // The host had invited them too, and they take that way in.
    await hostPage.evaluate(
      (target) =>
        (window as { __GAME__?: { send(type: string, payload: unknown): void } }).__GAME__!.send("invite_player", { target }),
      firstName,
    );
    await first.locator("#invite-accept").click({ timeout: 20_000 });
    await expect.poll(() => playersOf(hostPage), { timeout: 20_000 }).toBe(2);
    await expect(popup.locator("strong")).toHaveText(secondName);
    await expect(popup).not.toContainText("đang chờ");
    // The one still waiting gets an answer as before.
    await hostPage.locator("#join-request-decline").click();
    await expect(popup).toBeHidden();
    await expect(second.locator("#lobby-status")).toContainText("từ chối");
  } finally {
    for (const ctx of ctxs) await ctx.close();
  }
});

/** Everything the page reports as an error from now on. */
function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  return errors;
}

/** Make a field unknown to the page in every message the server sends it, as if the server didn't know it yet. */
async function hideMessageField(page: Page, field: string): Promise<void> {
  const name = Buffer.from(field);
  await page.routeWebSocket(/.*/, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((message) => {
      if (typeof message === "string") return ws.send(message);
      // Same length, so the rest of the binary frame stays valid.
      const frame = Buffer.from(message);
      for (let at = frame.indexOf(name); at >= 0; at = frame.indexOf(name, at + 1)) frame[at] = "_".charCodeAt(0);
      ws.send(frame);
    });
  });
}

test("T8: a room list without hostName still shows the rooms and lets the player create one", async ({ browser }) => {
  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  try {
    const hostPage = await hostCtx.newPage();
    const guestPage = await guestCtx.newPage();
    const errors = collectErrors(guestPage);
    let stripped = 0;
    await guestPage.route("**/rooms", async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as { rooms: Record<string, unknown>[] };
      for (const room of body.rooms) {
        delete room.hostName;
        stripped++;
      }
      await route.fulfill({ response, json: body });
    });
    await joinAsHost(hostPage, uniqueName("host"));
    await stayInLobby(guestPage, uniqueName("guest"));

    const btn = rowButton(guestPage, await roomNameOf(hostPage));
    await expect(btn).toHaveText("Xin vào", { timeout: 20_000 });
    await expect(btn).toBeEnabled();
    expect(stripped).toBeGreaterThan(0);

    await guestPage.locator("#create-btn").click();
    await guestPage.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
    expect(await roomIdOf(guestPage)).not.toBe(await roomIdOf(hostPage));
    expect(errors).toEqual([]);
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("T9: a join request without expiresIn stays on screen, and a refusal without roomId is understood", async ({ browser }) => {
  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  try {
    const hostPage = await hostCtx.newPage();
    const guestPage = await guestCtx.newPage();
    const errors = [collectErrors(hostPage), collectErrors(guestPage)];
    await hideMessageField(hostPage, "expiresIn");
    await hideMessageField(guestPage, "roomId");
    await joinAsHost(hostPage, uniqueName("host"));
    await stayInLobby(guestPage, uniqueName("guest"));

    const btn = rowButton(guestPage, await roomNameOf(hostPage));
    await expect(btn).toBeEnabled({ timeout: 20_000 });
    await btn.click();
    const popup = hostPage.locator("#join-request-popup");
    // Without a time limit of its own the popup used to close within a frame or two.
    await popup.waitFor({ state: "attached" });
    await expect(popup.locator("strong")).toHaveCount(1);
    await hostPage.waitForTimeout(1500);
    await expect(popup).toBeVisible();

    await hostPage.locator("#join-request-decline").click();
    await expect(popup).toBeHidden();
    await expect(guestPage.locator("#lobby-status")).toContainText("từ chối");
    await expect(btn).toBeEnabled();
    expect(errors).toEqual([[], []]);
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});
