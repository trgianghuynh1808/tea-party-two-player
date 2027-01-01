import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { GIFT_OUTFITS, PLAYER_FASHION_PATH, SHOP_ENTRY_SPAWN, defaultLook, usernameKey, type BaseId } from "@boba/shared";
import { TEST_SERVER_URL } from "./ports";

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
  // A save always belongs to somebody the server has met: without the profile it would treat the name as a new one.
  const now = new Date().toISOString();
  const profile = { version: 1, name, key: usernameKey(name), shopId: shopIdOf(name), createdAt: now, lastSeenAt: now };
  await mkdir(path.dirname(userFile(name)), { recursive: true });
  await writeFile(userFile(name), JSON.stringify(profile, null, 2), { encoding: "utf8", flag: "wx" }).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== "EEXIST") throw e;
  });
}

/** The four base characters, as named in the character creator. */
export type BaseName = "Mai" | "Linh" | "Khoa" | "Tuấn";

/** Create a character directly on the server, like the creator does ("mai" + "áo dài trắng" as the gift when one is due). */
export async function registerCharacter(request: APIRequestContext, username: string, base: BaseId = "mai", server = TEST_SERVER_URL): Promise<void> {
  const res = await request.post(`${server}${PLAYER_FASHION_PATH}`, { data: { username, look: defaultLook(base), gift: GIFT_OUTFITS[0] } });
  expect(res.ok()).toBe(true);
  expect((await res.json()).created).toBe(true);
}

/** Finish the open character creator: pick a base character, and the first gift when one is due. */
export async function createCharacter(page: Page, base: BaseName = "Mai"): Promise<void> {
  const creator = page.locator(".fw-creator");
  await creator.locator(".fw-item", { hasText: base }).click();
  const gift = creator.locator(".gifts .fw-item").first();
  if (await gift.count()) await gift.click();
  await creator.locator(".fw-foot .primary").click();
  await expect(creator).toHaveCount(0);
}

/**
 * Submit a player name and create the character of a new one, without navigating anywhere. Opened through a room link
 * (`?room=`), the page goes on into the game by itself: the lobby is only on screen for a moment then, so waiting for it
 * alone can miss it.
 */
export async function submitPlayerName(page: Page, username: string, base?: BaseName): Promise<void> {
  await page.locator("#username-input").fill(username);
  await page.locator("#name-form button[type=submit]").click();
  const shown = (selector: string) =>
    page.waitForFunction((s) => !!document.querySelector(s) || !!(window as { __GAME__?: unknown }).__GAME__, selector);
  await shown(".pin-form, .fw-creator, #lobby-main:not([hidden])");
  // Only without ?test=1: like every player, a new name sets its PIN first (typed twice).
  if (await page.locator(".pin-form").isVisible()) {
    for (const title of ["Đặt mã PIN cho", "Nhập lại mã PIN"]) {
      await page.locator(".pin-title", { hasText: title }).waitFor();
      await page.locator(".pin-input").fill("1234");
      await page.locator(".pin-next").click();
    }
    await shown(".fw-creator, #lobby-main:not([hidden])");
  }
  if (await page.locator(".fw-creator").isVisible()) await createCharacter(page, base);
  await shown("#lobby-main:not([hidden])");
}

/** Open the client in e2e test mode and create a room as its only (host) player. */
export async function joinAsHost(page: Page, username: string, base?: BaseName): Promise<void> {
  await page.goto("/?test=1");
  await submitPlayerName(page, username, base);
  await page.locator("#create-btn").click();
  // Evaluate callbacks cannot close over Node-scope values, so the cast is inlined in each.
  await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
}

/** Join a room through its link as a second player (the e2e server has DEBUG_WARP=1, so no invite is needed). */
export async function joinAsGuest(page: Page, roomId: string, username: string, base?: BaseName): Promise<void> {
  await page.goto(`/?test=1&room=${encodeURIComponent(roomId)}`);
  await submitPlayerName(page, username, base);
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
