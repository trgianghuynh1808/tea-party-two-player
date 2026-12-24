import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { DECOR_GRID, DECOR_ROOMS, SHOP_ENTRY_SPAWN, canPlaceDecoration, getDecorationDef } from "@boba/shared";
import { joinAsHost } from "./helpers";
import { TEST_SERVER_URL } from "./ports";

/**
 * T146 loading overlay and background decor texture loading:
 * - T1: the "Đang tải..." overlay (#game-loading) is shown while the scene is still loading and hidden once it is ready.
 * - T2: after entering the room the background load finishes (loaded === total) and a placed piece still gets art after a turn.
 */

const SERVER = TEST_SERVER_URL;
const ADMIN_TOKEN = "test-admin-token";
const AUTH = { Authorization: `Bearer ${ADMIN_TOKEN}` };

/** Unique per test run; shops persist per username in server/data/. */
let userSeq = 0;
const uniqueUser = () => `t146-${Date.now().toString(36)}-${userSeq++}`;

type PlacedState = { id: string; kind: string; x: number; y: number; rotation: number };

/** The part of `window.__GAME__` these tests use (full shape: client/src/testHook.ts). */
type GameHook = {
  room: { roomId: string; sessionId: string };
  send(type: string, payload?: unknown): void;
  textureStats(): { total: number; loaded: number; pending: boolean } | null;
  state: {
    players: Map<string, { money: number; host: boolean }>;
    decorations: Iterable<PlacedState>;
  };
};

const playersSize = (page: Page) =>
  page.evaluate(() => (window as { __GAME__?: GameHook }).__GAME__?.state.players.size ?? 0);
const moneyOf = (page: Page) =>
  page.evaluate(() => {
    const g = (window as { __GAME__?: GameHook }).__GAME__;
    return g?.state.players.get(g.room.sessionId)?.money ?? -1;
  });
const decorationsCount = (page: Page) =>
  page.evaluate(() => {
    const g = (window as { __GAME__?: GameHook }).__GAME__;
    return g ? Array.from(g.state.decorations).length : -1;
  });
const textureStats = (page: Page) => page.evaluate(() => (window as { __GAME__?: GameHook }).__GAME__?.textureStats() ?? null);
const send = (page: Page, type: string, payload?: unknown) =>
  page.evaluate(([t, p]) => (window as { __GAME__?: GameHook }).__GAME__?.send(t, p), [type, payload] as const);

/** Give a user money through the admin API (mirrors live into an open room). */
async function setMoney(request: APIRequestContext, name: string, money: number): Promise<void> {
  const patch = await request.patch(`${SERVER}/admin/users/${encodeURIComponent(name)}/money`, {
    headers: AUTH,
    data: { set: money },
  });
  expect(patch.status()).toBe(200);
}

/** A free grid spot for `kind` in the tea shop, avoiding the pieces in `others`. */
function freeSpot(kind: string, others: PlacedState[], rotation: number): { x: number; y: number } {
  const def = getDecorationDef(kind);
  expect(def, kind).toBeDefined();
  const room = DECOR_ROOMS[0];
  const area = def!.layer === "wall" ? room.wall : room.floor;
  const startX = Math.ceil(area.minX / DECOR_GRID) * DECOR_GRID;
  const startY = Math.ceil(area.minY / DECOR_GRID) * DECOR_GRID;
  for (let y = startY; y <= area.maxY; y += DECOR_GRID)
    for (let x = startX; x <= area.maxX; x += DECOR_GRID) {
      if (canPlaceDecoration(kind, x, y, others, undefined, rotation)) return { x, y };
    }
  throw new Error(`no free spot for ${kind}`);
}

test("T1: the loading overlay shows while the scene loads and hides once it is ready", async ({ page }) => {
  const name = uniqueUser();
  // Delay one scenery texture so the preload takes long enough to observe the overlay.
  await page.route("**/assets/scene/rooms.png*", async (route) => {
    await new Promise((s) => setTimeout(s, 1500));
    await route.continue();
  });

  await page.goto("/?test=1");
  await page.locator("#username-input").fill(name);
  await page.locator("#name-form button[type=submit]").click();
  await page.locator("#character-step:not([hidden]), #lobby-main:not([hidden])").waitFor();
  if (await page.locator("#character-step").isVisible()) {
    await page.locator("#confirm-character-btn").click();
  }
  await page.locator("#lobby-main").waitFor();
  await page.locator("#create-btn").click();

  // Right after the game screen appears, the overlay is still up (the preload is delayed).
  await expect(page.locator("#game-screen")).toBeVisible();
  await expect(page.locator("#game-loading")).toBeVisible();

  await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
  await expect(page.locator("#game-loading")).toBeHidden({ timeout: 20_000 });
  await expect.poll(() => playersSize(page), { timeout: 20_000 }).toBe(1);
});

test("T2: background decor loading finishes and a placed piece keeps its art after a turn", async ({ page, request }) => {
  const name = uniqueUser();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });

  await joinAsHost(page, name);
  await setMoney(request, name, 500);
  await expect.poll(() => moneyOf(page)).toBe(500);

  // Decorating is open inside the tea shop, so warp there first (test-only message, as in guest-decorate).
  await send(page, "debug_warp", SHOP_ENTRY_SPAWN);

  const kind = "sofa_lilac";
  const first = freeSpot(kind, [], 0);
  await send(page, "buy_decoration", { kind, x: first.x, y: first.y, rotation: 0 });
  await expect.poll(() => decorationsCount(page), { timeout: 20_000 }).toBe(1);

  // Step 2: the background load of the whole catalog finishes. `pending` alone is not enough: it reads false
  // before create() starts the background load, so wait for every texture as well.
  await expect
    .poll(
      async () => {
        const s = await textureStats(page);
        return !!s && !s.pending && s.loaded === s.total;
      },
      { timeout: 60_000 },
    )
    .toBe(true);
  const stats = await textureStats(page);
  expect(stats).not.toBeNull();
  expect(stats!.total).toBeGreaterThan(0);
  expect(stats!.loaded).toBe(stats!.total);

  // Step 3: buy a second copy of the same piece with another facing (rotation 1 is valid for views pieces).
  const placed = await page.evaluate(() => {
    const g = (window as { __GAME__?: GameHook }).__GAME__;
    return g ? Array.from(g.state.decorations, (d) => ({ id: d.id, kind: d.kind, x: d.x, y: d.y, rotation: d.rotation })) : [];
  });
  const second = freeSpot(kind, placed, 1);
  await send(page, "buy_decoration", { kind, x: second.x, y: second.y, rotation: 1 });
  await expect.poll(() => decorationsCount(page), { timeout: 20_000 }).toBe(2);

  expect(errors).toEqual([]);
});
