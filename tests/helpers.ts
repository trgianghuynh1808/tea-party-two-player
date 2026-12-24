import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Page } from "@playwright/test";
import { SHOP_ENTRY_SPAWN, usernameKey } from "@boba/shared";

/** The part of `window.__GAME__` these helpers use (full shape: client/src/testHook.ts). */
type GameHook = { send(type: string, payload?: unknown): void };

/** Same id ShopStore derives from a username key (users and new shops are keyed by it). */
export const shopIdOf = (name: string) => `u_${createHash("sha256").update(usernameKey(name)).digest("hex").slice(0, 32)}`;
export const shopFile = (name: string) => path.join("server/data/shops", `${shopIdOf(name)}.json`);
export const userFile = (name: string) => path.join("server/data/users", `${shopIdOf(name)}.json`);

/** Write a shop save exactly the way SharedShop.flush does (JSON files under server/data/shops). */
export async function writeShopSave(name: string, save: Record<string, unknown>): Promise<void> {
  await mkdir(path.join("server/data/shops"), { recursive: true });
  await writeFile(shopFile(name), JSON.stringify(save, null, 2), "utf8");
}

/**
 * Submit a player name and finish first-time character confirmation, without navigating anywhere. Opened through a room
 * link (`?room=`), the page goes on into the game by itself: the lobby is only on screen for a moment then, so waiting
 * for it alone can miss it.
 */
export async function submitPlayerName(page: Page, username: string): Promise<void> {
  await page.locator("#username-input").fill(username);
  const viaRoomLink = new URL(page.url()).searchParams.has("room");
  await page.locator("#name-form button[type=submit]").click();
  if (viaRoomLink) {
    const shown = (selector: string) =>
      page.waitForFunction(
        (s) => !!document.querySelector(s) || !!(window as { __GAME__?: unknown }).__GAME__,
        selector,
      );
    await shown("#character-step:not([hidden]), #lobby-main:not([hidden])");
    if (await page.locator("#character-step").isVisible()) await page.locator("#confirm-character-btn").click();
    await shown("#lobby-main:not([hidden])");
    return;
  }
  await page.locator("#character-step:not([hidden]), #lobby-main:not([hidden])").waitFor();
  if (await page.locator("#character-step").isVisible()) {
    await page.locator("#confirm-character-btn").click();
  }
  await page.locator("#lobby-main").waitFor();
}

/** Open the client in e2e test mode and create a room as its only (host) player. */
export async function joinAsHost(page: Page, username: string): Promise<void> {
  await page.goto("/?test=1");
  await submitPlayerName(page, username);
  await page.locator("#create-btn").click();
  // Evaluate callbacks cannot close over Node-scope values, so the cast is inlined in each.
  await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
}

/** Join a room through its link as a second player (the e2e server has DEBUG_WARP=1, so no invite is needed). */
export async function joinAsGuest(page: Page, roomId: string, username: string): Promise<void> {
  await page.goto(`/?test=1&room=${encodeURIComponent(roomId)}`);
  await submitPlayerName(page, username);
  await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
}

/**
 * Start a restaurant shift through the test hook (the server accepts it from any client,
 * the first order arrives ~2s later), then wait until the orders panel renders one.
 */
export async function startRestaurantShift(page: Page): Promise<void> {
  await page.evaluate(() => (window as { __GAME__?: GameHook }).__GAME__?.send("start_shift", { venue: "restaurant" }));
  await page.locator("#orders-panel .order .part-into").first().waitFor({ timeout: 20_000 });
}

/**
 * Walk into the tea shop and press the single "Xây" button, which then shows the furniture catalog (#decor-panel,
 * drag-and-drop decorating). In the yard the same button shows the Build panel (#build-panel) instead.
 */
export async function openShopDecorate(page: Page): Promise<void> {
  // The scene boots after __GAME__ exists: wait for the local player's sprite, or the mode toggle would be missed.
  await page.waitForFunction(() => {
    const g = (window as { __GAME__?: { room: { sessionId: string }; playerScreenPoint(s: string): unknown } }).__GAME__;
    return !!g && g.playerScreenPoint(g.room.sessionId) !== null;
  });
  await page.evaluate((spawn) => (window as { __GAME__?: GameHook }).__GAME__?.send("debug_warp", spawn), SHOP_ENTRY_SPAWN);
  const btn = page.locator("#build-btn");
  await btn.waitFor();
  await page.waitForFunction(() => {
    const b = document.querySelector<HTMLButtonElement>("#build-btn");
    return !!b && !b.disabled && /trang trí/i.test(b.title);
  });
  if (!(await btn.evaluate((el) => el.classList.contains("active")))) await btn.click();
  await page.locator("#decor-panel").waitFor({ state: "visible" });
}
