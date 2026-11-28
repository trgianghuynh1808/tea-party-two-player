import { expect, test, type Page } from "@playwright/test";
import { joinAsHost } from "./helpers";

/**
 * Ask-to-join e2e (task .agents/tasks/2026-11-28-task-47-...):
 * - T1: a lobby player asks the host of a room to let them in; the host accepts and the guest joins
 *   straight away (auto invite, no invite popup).
 * - T2: the host declines; the guest stays in the lobby with a refusal notice and can ask again.
 * The e2e server runs with DEBUG_WARP=1, so onAuth lets anyone in: these specs check the ask UI
 * flow, not the token rejection.
 */

let userSeq = 0;
/** Unique per test run (shops persist per username) and within USERNAME_MAX (16). */
const uniqueName = (prefix: "host" | "guest") => `${prefix}-${Date.now().toString(36)}-${userSeq++}`;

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
  await page.locator("#username-input").fill(name);
  await page.locator("#name-form button[type=submit]").click();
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
