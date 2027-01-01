import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { formatMoney, BUILD_TILES, HOUSE, emptyFarmSave, YARD_COLS, YARD_ROWS, canBuildCell, getBuildTile, getDecorationDef, housesForSale, minExpForLevel, tileKey, DEFAULT_EVENTS, MAX_GIFT_AMOUNT, type EventConfig } from "@boba/shared";
import { joinAsHost, shopFile, shopIdOf, submitPlayerName, writeShopSave } from "./helpers";
import { startOwnServer } from "./ownServer";
import { TEST_SERVER_URL } from "./ports";

/**
 * Admin portal e2e (task .agents/tasks/2026-11-22-admin-portal.md):
 * - T1 drives the admin API directly (the request fixture, "Authorization: Bearer" header).
 * - T2 drives the /portal page the server itself serves (page fixture + the game hook to buy furniture).
 * - T4/T5 cover deleting a user (task .agents/tasks/2026-11-22-admin-delete-user.md): the API rules
 *   (token, confirm, 404/409, the storage endpoint removed) and the portal row's Xoá button.
 * - T6/T7 cover the yard-tile admin (task .agents/tasks/2026-11-22-admin-tiles.md): the tiles API
 *   rules (kinds/all, refund, 400) and the portal's tile column + tile card with delete-all.
 * - T11/T12 cover setting a user's level: the API rules, and the portal with the player in a room.
 * - T13 covers scrolling: a detail view opens at the top, messages stay on screen, ghost hover is readable.
 * - T15-T17 cover seasonal events: the API rules and a restart, the portal's Event section on a phone, and a
 *   change reaching a player in a room. T15/T16 run their own server: the shared one would hand out gifts and snow
 *   to the players of spec files running at the same time.
 * - T18 covers the house: its kind, the furniture inside as its own group, and PUT / GET keeping it.
 * - T19 covers how money is written and typed: short amounts, commas while typing, whole numbers sent.
 * playwright.config.ts starts the server with ADMIN_TOKEN set, so these tests need a server
 * started by Playwright: a dev server without the token would answer 404 instead of 401.
 */
const SERVER = TEST_SERVER_URL;
const ADMIN_TOKEN = "test-admin-token";
const AUTH = { Authorization: `Bearer ${ADMIN_TOKEN}` };

/** Unique per test run; shops persist per username in server/data/.
 *  Base36 keeps the name within USERNAME_MAX (16): longer names get truncated by the join form,
 *  and the admin API (no form) would then not find the user the room actually created. */
let userSeq = 0;
const uniqueUser = () => `p1-${Date.now().toString(36)}-${userSeq++}`;

/** The part of `window.__GAME__` these tests use (full shape: client/src/testHook.ts). */
type GameHook = { send(type: string, payload?: unknown): void };

/** Buy furniture through the in-page test hook (the host, outside a shift). */
async function buyDecoration(page: Page, piece: { kind: string; x: number; y: number }): Promise<void> {
  // Evaluate callbacks cannot close over Node-scope values, so the cast is inlined.
  await page.evaluate((p) => (window as { __GAME__?: GameHook }).__GAME__?.send("buy_decoration", p), piece);
}

/** That user's pieces with venue info, via the admin API. */
async function decorationsOf(request: APIRequestContext, name: string) {
  const res = await request.get(`${SERVER}/admin/users/${encodeURIComponent(name)}/decorations`, { headers: AUTH });
  expect(res.status()).toBe(200);
  return (await res.json()) as { money: number; pieces: { venue: string }[] };
}

/** Buys are async game messages: poll the admin API until the user owns `count` pieces. */
async function waitForPieceCount(request: APIRequestContext, name: string, count: number): Promise<void> {
  await expect.poll(async () => (await decorationsOf(request, name)).pieces.length).toBe(count);
}

/** A "plant" in the open middle of the restaurant (x >= 1400, clear of the kitchen columns and rows). */
const RESTAURANT_PLANT = { kind: "plant", x: 1800, y: 400 };
/** A "plant" in the open middle of the tea shop (x <= 960, clear of the machines and counters). */
const SHOP_PLANT = { kind: "plant", x: 500, y: 450 };
const PLANT_PRICE = getDecorationDef("plant")!.price;

/** Yard-tile fixtures for T6/T7: the wood floor and a bed prop (any decor_* tile if the bed is renamed). */
const FLOOR_TILE = getBuildTile("floor_wood")!;
const PROP_TILE = getBuildTile("decor_bed_red_2") ?? BUILD_TILES.find((t) => t.kind.startsWith("decor_"))!;

/** The first `count` yard cells (row-major from the origin) that allow building (canBuildCell). */
function buildableCells(count: number): { cx: number; cy: number }[] {
  const cells: { cx: number; cy: number }[] = [];
  for (let cy = 0; cy < YARD_ROWS && cells.length < count; cy++) {
    for (let cx = 0; cx < YARD_COLS && cells.length < count; cx++) {
      if (canBuildCell(cx, cy)) cells.push({ cx, cy });
    }
  }
  return cells;
}

/** A shop-save tiles field: two wood-floor cells and one bed prop, on three separate buildable cells. */
function sampleTiles(): Record<string, string> {
  const [floorA, floorB, prop] = buildableCells(3);
  return {
    [tileKey(floorA.cx, floorA.cy, "floor")]: FLOOR_TILE.kind,
    [tileKey(floorB.cx, floorB.cy, "floor")]: FLOOR_TILE.kind,
    [tileKey(prop.cx, prop.cy, "structure")]: PROP_TILE.kind,
  };
}

test("T1: admin API — no token is 401, pieces come back per venue, deleting a venue refunds the full price, reset rejects the shop venue", async ({ page, request }) => {
  // No token: the admin middleware answers 401 before any route runs.
  expect((await request.get(`${SERVER}/admin/users`)).status()).toBe(401);
  expect((await request.patch(`${SERVER}/admin/users/x/money`, { data: { set: 1 } })).status()).toBe(401);
  expect((await request.delete(`${SERVER}/admin/users/x/decorations`, { data: { venue: "shop" } })).status()).toBe(401);

  // A fresh player has $0: create them by opening a room, then top the wallet up through the API.
  const user = uniqueUser();
  await joinAsHost(page, user);
  const patch = await request.patch(`${SERVER}/admin/users/${encodeURIComponent(user)}/money`, {
    headers: AUTH,
    data: { set: 1000 },
  });
  expect(patch.status()).toBe(200);
  expect(await patch.json()).toMatchObject({ ok: true, money: 1000 });

  // Buy one piece in each venue.
  await buyDecoration(page, RESTAURANT_PLANT);
  await buyDecoration(page, SHOP_PLANT);
  await waitForPieceCount(request, user, 2);
  const before = await decorationsOf(request, user);
  expect(before.money).toBe(1000 - 2 * PLANT_PRICE);
  expect(before.pieces.filter((p) => p.venue === "restaurant")).toHaveLength(1);
  expect(before.pieces.filter((p) => p.venue === "shop")).toHaveLength(1);

  // Delete the restaurant pieces (default refund: the FULL price). The tea-shop piece stays.
  const del = await request.delete(`${SERVER}/admin/users/${encodeURIComponent(user)}/decorations`, {
    headers: AUTH,
    data: { venue: "restaurant" },
  });
  expect(del.status()).toBe(200);
  expect(await del.json()).toMatchObject({ ok: true, removed: 1, refunded: PLANT_PRICE, money: before.money + PLANT_PRICE });

  const after = await decorationsOf(request, user);
  expect(after.pieces).toHaveLength(1);
  expect(after.pieces[0].venue).toBe("shop");

  // The bulk reset only ever accepts the restaurant venue.
  const reset = await request.post(`${SERVER}/admin/decorations/reset`, { headers: AUTH, data: { venue: "shop" } });
  expect(reset.status()).toBe(400);
});

test("T2: portal page — a wrong token shows the error, the user row lists their restaurant pieces, deleting them from the detail view refunds", async ({ page, request }) => {
  // Set the user up through the API + the game hook: $1000 and one piece in the restaurant.
  const user = uniqueUser();
  await joinAsHost(page, user);
  const patch = await request.patch(`${SERVER}/admin/users/${encodeURIComponent(user)}/money`, {
    headers: AUTH,
    data: { set: 1000 },
  });
  expect(patch.status()).toBe(200);
  await buyDecoration(page, RESTAURANT_PLANT);
  await waitForPieceCount(request, user, 1);

  await page.goto(`${SERVER}/portal`);

  // Wrong token: the portal reports it and stays on the login screen.
  await page.fill("#tokenInput", "wrong-token");
  await page.click("#loginBtn");
  await expect(page.locator("#msg")).toContainText("Sai token");

  // Right token: the user appears with 1 restaurant piece (column 5: name / money / level / shop pieces / restaurant pieces).
  await page.fill("#tokenInput", ADMIN_TOKEN);
  await page.click("#loginBtn");
  const row = page.locator("#usersBody tr", { hasText: user });
  await expect(row).toHaveCount(1);
  await expect(row.locator("td").nth(4)).toHaveText("1");

  // Detail view: deleting the user's restaurant pieces refunds the full price into the wallet.
  await row.click();
  await expect(page.locator("#detailMoney")).toHaveText(formatMoney(1000 - PLANT_PRICE));
  await expect(page.locator("#restaurantCount")).toHaveText("(1 món)");

  await page.click("#removeRestaurantBtn");
  await expect(page.locator("#restaurantCount")).toHaveText("(0 món)");
  await expect(page.locator("#detailMoney")).toHaveText("$1,000");
});

test("T4: delete user API — no token is 401, missing confirm is 400, with confirm the user is gone, /admin/storage is 404, a user in a room is 409", async ({ page, request }) => {
  // Create a user who never played, with money, through the shop-restore API.
  const user = uniqueUser();
  const put = await request.put(`${SERVER}/admin/users/${encodeURIComponent(user)}/shop`, {
    headers: AUTH,
    data: { money: 500, decorations: [] },
  });
  expect(put.status()).toBe(200);

  // No token: the admin middleware answers 401 before the route runs.
  expect((await request.delete(`${SERVER}/admin/users/${encodeURIComponent(user)}`)).status()).toBe(401);

  // A DELETE without confirm: true must not delete anything.
  const noConfirm = await request.delete(`${SERVER}/admin/users/${encodeURIComponent(user)}`, {
    headers: AUTH,
    data: {},
  });
  expect(noConfirm.status()).toBe(400);

  // The removed storage-diagnostics endpoint is gone (404 with a valid token).
  expect((await request.get(`${SERVER}/admin/storage`, { headers: AUTH })).status()).toBe(404);

  // With confirm: true the user is deleted: the response is 200...
  const del = await request.delete(`${SERVER}/admin/users/${encodeURIComponent(user)}`, {
    headers: AUTH,
    data: { confirm: true },
  });
  expect(del.status()).toBe(200);
  // ...their record is gone...
  expect((await request.get(`${SERVER}/admin/users/${encodeURIComponent(user)}`, { headers: AUTH })).status()).toBe(404);
  // ...and the user listing no longer has them.
  const list = (await (await request.get(`${SERVER}/admin/users`, { headers: AUTH })).json()) as { name: string }[];
  expect(list.some((u) => u.name === user)).toBe(false);

  // A user who is in a room (their game page is still open) cannot be deleted: 409, still there.
  const playing = uniqueUser();
  await joinAsHost(page, playing);
  const busy = await request.delete(`${SERVER}/admin/users/${encodeURIComponent(playing)}`, {
    headers: AUTH,
    data: { confirm: true },
  });
  expect(busy.status()).toBe(409);
  expect((await request.get(`${SERVER}/admin/users/${encodeURIComponent(playing)}`, { headers: AUTH })).status()).toBe(200);
});

test("T5: portal delete — the row's Xoá button (confirm dialog) removes the user, stays on the list, and the diag box is gone", async ({ page, request }) => {
  // A user with money, created through the API.
  const user = uniqueUser();
  const put = await request.put(`${SERVER}/admin/users/${encodeURIComponent(user)}/shop`, {
    headers: AUTH,
    data: { money: 300, decorations: [] },
  });
  expect(put.status()).toBe(200);

  await page.goto(`${SERVER}/portal`);
  await page.fill("#tokenInput", ADMIN_TOKEN);
  await page.click("#loginBtn");
  const row = page.locator("#usersBody tr", { hasText: user });
  await expect(row).toHaveCount(1);

  // The delete button asks for confirmation: accept it.
  page.once("dialog", (dialog) => void dialog.accept());
  await row.locator("button.danger").click();

  // The row disappears, the list view stays open (no detail view), and the diag box is gone.
  await expect(row).toHaveCount(0);
  await expect(page.locator("#detailView")).toBeHidden();
  await expect(page.locator("#diagBox")).toHaveCount(0);
});

test("T6: admin tiles API — the user list counts tiles, the tiles view groups them by kind, and deleting by kind or all refunds the full price per cell", async ({ request }) => {
  // A user who never played, with money and three yard tiles (two wood floors, one bed prop).
  const user = uniqueUser();
  const put = await request.put(`${SERVER}/admin/users/${encodeURIComponent(user)}/shop`, {
    headers: AUTH,
    data: { money: 100, decorations: [], tiles: sampleTiles() },
  });
  expect(put.status()).toBe(200);

  // The user listing counts their tiles.
  const list = (await (await request.get(`${SERVER}/admin/users`, { headers: AUTH })).json()) as {
    name: string;
    counts: { tiles: number };
  }[];
  expect(list.find((u) => u.name === user)?.counts.tiles).toBe(3);

  // The tiles view groups them into two kinds (2 floors + 1 bed) with the right total.
  const tilesRes = await request.get(`${SERVER}/admin/users/${encodeURIComponent(user)}/tiles`, { headers: AUTH });
  expect(tilesRes.status()).toBe(200);
  const tilesData = (await tilesRes.json()) as { money: number; tiles: { kind: string; count: number; price: number }[]; total: number };
  expect(tilesData.total).toBe(3);
  expect(tilesData.tiles).toHaveLength(2);
  expect(tilesData.tiles.find((t) => t.kind === FLOOR_TILE.kind)).toMatchObject({ count: 2, price: FLOOR_TILE.price });
  expect(tilesData.tiles.find((t) => t.kind === PROP_TILE.kind)).toMatchObject({ count: 1, price: PROP_TILE.price });

  // Deleting one kind removes both cells and refunds the FULL price of each into the wallet.
  const del = await request.delete(`${SERVER}/admin/users/${encodeURIComponent(user)}/tiles`, {
    headers: AUTH,
    data: { kinds: [FLOOR_TILE.kind] },
  });
  expect(del.status()).toBe(200);
  expect(await del.json()).toMatchObject({
    ok: true,
    removed: 2,
    refunded: 2 * FLOOR_TILE.price,
    money: 100 + 2 * FLOOR_TILE.price,
  });

  // A DELETE without kinds or all is rejected.
  const bad = await request.delete(`${SERVER}/admin/users/${encodeURIComponent(user)}/tiles`, {
    headers: AUTH,
    data: {},
  });
  expect(bad.status()).toBe(400);

  // Deleting the rest (all: true) removes the remaining cell and refunds its full price too.
  const delAll = await request.delete(`${SERVER}/admin/users/${encodeURIComponent(user)}/tiles`, {
    headers: AUTH,
    data: { all: true },
  });
  expect(delAll.status()).toBe(200);
  expect(await delAll.json()).toMatchObject({
    ok: true,
    removed: 1,
    refunded: PROP_TILE.price,
    money: 100 + 2 * FLOOR_TILE.price + PROP_TILE.price,
  });
});

test("T7: portal tiles — the users list shows the tile count, the detail card groups tiles by kind, deleting all of them empties the table and refunds", async ({ page, request }) => {
  // A user who never played, with money and three yard tiles (two wood floors, one bed prop).
  const user = uniqueUser();
  const put = await request.put(`${SERVER}/admin/users/${encodeURIComponent(user)}/shop`, {
    headers: AUTH,
    data: { money: 100, decorations: [], tiles: sampleTiles() },
  });
  expect(put.status()).toBe(200);

  await page.goto(`${SERVER}/portal`);
  await page.fill("#tokenInput", ADMIN_TOKEN);
  await page.click("#loginBtn");

  // The users list: column 6 (Ô xây) shows their tile count.
  const row = page.locator("#usersBody tr", { hasText: user });
  await expect(row).toHaveCount(1);
  await expect(row.locator("td").nth(5)).toHaveText("3");

  // Detail view: the yard-tiles card groups the two wood-floor cells into one "Sàn gỗ" row.
  await row.click();
  await expect(page.locator("#detailMoney")).toHaveText("$100");
  const floorRow = page.locator("#tilesBody tr", { hasText: "Sàn gỗ" });
  await expect(floorRow).toHaveCount(1);
  await expect(floorRow.locator("td").nth(3)).toHaveText("2");

  // Deleting all tiles (confirm dialog) empties the table and refunds the full price of every cell.
  page.once("dialog", (dialog) => void dialog.accept());
  await page.click("#removeTilesBtn");
  await expect(page.locator("#tilesBody")).toContainText("Chưa có ô xây nào");
  await expect(page.locator("#detailMoney")).toHaveText(formatMoney(100 + 2 * FLOOR_TILE.price + PROP_TILE.price));
});

test("T8: portal favicon — the icon link points at a loadable svg", async ({ page }) => {
  await page.goto(`${SERVER}/portal`);

  const icon = page.locator('link[rel="icon"]');
  await expect(icon).toHaveCount(1);
  await expect(icon).toHaveAttribute("type", "image/svg+xml");

  const href = await icon.getAttribute("href");
  expect(href).toBeTruthy();

  const url = new URL(href!, page.url()).toString();
  const response = await page.request.get(url);

  expect(response.ok()).toBeTruthy();
  expect(response.headers()["content-type"]).toContain("svg");
  expect(await response.text()).toContain("<svg");
});

test("T9: portal select — the option list keeps dark text on a light background with a dark color scheme", async ({ browser }) => {
  // The portal is a light UI: a browser/OS in dark mode must not make the select's text unreadable.
  const context = await browser.newContext({ colorScheme: "dark" });
  const page = await context.newPage();
  try {
    await page.goto(`${SERVER}/portal`);
    await page.evaluate(() => {
      document.body.insertAdjacentHTML("beforeend", "<select><option>A</option></select>");
    });

    const styles = await page.evaluate(() => {
      const select = document.querySelector("body > select")!;
      const option = select.querySelector("option")!;
      const selectStyle = getComputedStyle(select);
      const optionStyle = getComputedStyle(option);
      return {
        selectColor: selectStyle.color,
        selectBackground: selectStyle.backgroundColor,
        optionColor: optionStyle.color,
        optionBackground: optionStyle.backgroundColor,
        bodyColorScheme: getComputedStyle(document.body).colorScheme,
      };
    });

    expect(styles.selectColor).toBe("rgb(58, 47, 40)");
    expect(styles.selectBackground).toBe("rgb(255, 255, 255)");
    expect(styles.optionColor).toBe("rgb(58, 47, 40)");
    expect(styles.optionBackground).toBe("rgb(255, 255, 255)");
    expect(styles.bodyColorScheme).toContain("light");
  } finally {
    await context.close();
  }
});

/** The local player's wallet as the client sees it (window.__GAME__.state mirrors Player.money). */
async function myMoney(page: Page): Promise<number | undefined> {
  return page.evaluate(() => {
    const g = (window as unknown as { __GAME__?: { room: { sessionId: string }; state: { players: { get(id: string): { money: number } | undefined } } } }).__GAME__;
    return g?.state.players.get(g.room.sessionId)?.money;
  });
}

/** Admin PATCH /money with { set } while the player is in the room, then check client, save file and a fresh room. */
async function checkAdminMoney(page: Page, request: APIRequestContext, user: string): Promise<void> {
  const patch = await request.patch(`${SERVER}/admin/users/${encodeURIComponent(user)}/money`, { headers: AUTH, data: { set: 300000 } });
  expect(patch.status()).toBe(200);
  expect(await patch.json()).toMatchObject({ ok: true, money: 300000, shopId: shopIdOf(user), storage: expect.any(String) });
  // The write is awaited before the answer: the file already holds the money.
  expect(JSON.parse(await readFile(shopFile(user), "utf8")).money).toBe(300000);
  // The in-room player sees the new wallet.
  await expect.poll(() => myMoney(page), { timeout: 5000 }).toBe(300000);
  // Debounced save (1 s) lands in the shop file the admin API reports.
  const info = (await (await request.get(`${SERVER}/admin/users/${encodeURIComponent(user)}`, { headers: AUTH })).json()) as { user: { shopId: string } };
  expect(info.user.shopId).toBe(shopIdOf(user));
  await expect
    .poll(
      async () => {
        try {
          return JSON.parse(await readFile(path.join("server/data/shops", `${info.user.shopId}.json`), "utf8")).money;
        } catch {
          return undefined; // not written yet
        }
      },
      { timeout: 6000 },
    )
    .toBe(300000);
  // Leave, then open a brand-new room as the same user.
  await page.locator("#leave-btn").click();
  await page.locator("#lobby-main").waitFor();
  await page.locator("#create-btn").click();
  await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
  await expect.poll(() => myMoney(page), { timeout: 5000 }).toBe(300000);
  // Still correct after a few farm ticks and a debounce window.
  await page.waitForTimeout(3000);
  expect(await myMoney(page)).toBe(300000);
  expect(JSON.parse(await readFile(shopFile(user), "utf8")).money).toBe(300000);
}

test("T10: admin money set reaches the in-room player, the shop file and a new room, also with a working farm", async ({ page, request, browser }) => {
  test.setTimeout(90_000);
  // Part 1: no farm. Accented name (stays within USERNAME_MAX 16).
  const user = `Bé ${Date.now().toString(36)}`;
  await joinAsHost(page, user);
  expect(await myMoney(page)).toBe(0);
  await checkAdminMoney(page, request, user);

  // Part 2: a host whose garden has a plot, a pot, workers and a bird (offline-shaped farm save).
  const user2 = `Bé2 ${Date.now().toString(36)}`;
  const base = Date.now();
  const farm = emptyFarmSave(base - 60_000);
  farm.plots[0].owned = true;
  farm.plots[0].tilled = true;
  farm.plots[0].pot = { level: 1 };
  farm.workers = [
    { task: "till", nextActAt: base },
    { task: "water", nextActAt: base },
    { task: "harvest", nextActAt: base },
  ] as unknown as typeof farm.workers;
  farm.birds = [{ level: 1, nextActAt: base }] as unknown as typeof farm.birds;
  await writeShopSave(user2, { version: 1, money: 500, decorations: [], farm });
  const ctx2 = await browser.newContext();
  const page2 = await ctx2.newPage();
  await page2.goto("/?test=1");
  await submitPlayerName(page2, user2);
  await page2.locator("#create-btn").click();
  await page2.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
  await expect.poll(() => myMoney(page2)).toBe(500);
  await checkAdminMoney(page2, request, user2);
  await ctx2.close();
});

test("T11: admin level API — 401/400/404, setting a level up or down stores its minimum xp and leaves everything else alone", async ({ request }) => {
  const user = uniqueUser();
  const url = `${SERVER}/admin/users/${encodeURIComponent(user)}`;
  const stats = { shopShifts: 3, restaurantShifts: 2, fishingSessions: 4, harvests: 6, earnedMoney: 777 };
  const put = await request.put(`${url}/shop`, { headers: AUTH, data: { money: 250, decorations: [], progress: { xp: 60, ...stats } } });
  expect(put.status()).toBe(200);

  expect((await request.patch(`${url}/level`, { data: { set: 5 } })).status()).toBe(401);
  for (const data of [{}, { set: 0 }, { set: -1 }, { set: 1000 }, { set: 2.5 }, { set: "5" }, { set: null }, { delta: 1 }]) {
    expect((await request.patch(`${url}/level`, { headers: AUTH, data })).status(), JSON.stringify(data)).toBe(400);
  }
  expect((await request.patch(`${SERVER}/admin/users/${uniqueUser()}/level`, { headers: AUTH, data: { set: 5 } })).status()).toBe(404);
  // Refused requests changed nothing: 60 xp is still level 2 with 10 inside it.
  expect(await decorationsOf(request, user)).toMatchObject({ level: 2, xp: 60, into: 10, needed: 100 });

  // Up, down, and the current level again (after which the xp bar is still empty).
  for (const level of [5, 2, 2, 999, 1]) {
    const xp = minExpForLevel(level);
    const patch = await request.patch(`${url}/level`, { headers: AUTH, data: { set: level } });
    expect(patch.status()).toBe(200);
    expect(await patch.json()).toMatchObject({ ok: true, level, xp, shopId: shopIdOf(user), storage: expect.any(String) });
    // The write is awaited before the answer; money and the other stats stay.
    const save = JSON.parse(await readFile(shopFile(user), "utf8"));
    expect(save.money).toBe(250);
    expect(save.progress).toEqual({ xp, ...stats });
    expect(await decorationsOf(request, user)).toMatchObject({ money: 250, level, xp, into: 0 });
    const list = (await (await request.get(`${SERVER}/admin/users`, { headers: AUTH })).json()) as { name: string }[];
    expect(list.find((u) => u.name === user)).toMatchObject({ money: 250, level, xp });
  }
});

/** The local player's xp as the client sees it (window.__GAME__.state mirrors Player.xp). */
async function myXp(page: Page): Promise<number | undefined> {
  return page.evaluate(() => {
    const g = (window as unknown as { __GAME__?: { room: { sessionId: string }; state: { players: { get(id: string): { xp: number } | undefined } } } }).__GAME__;
    return g?.state.players.get(g.room.sessionId)?.xp;
  });
}

test("T12: portal level — setting it on the page updates the detail view, the list and the in-room player, and survives a new room", async ({ page, browser }) => {
  const user = uniqueUser();
  await joinAsHost(page, user);
  expect(await myXp(page)).toBe(0);

  const adminContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const admin = await adminContext.newPage();
    await admin.goto(`${SERVER}/portal`);
    await admin.fill("#tokenInput", ADMIN_TOKEN);
    await admin.click("#loginBtn");
    const row = admin.locator("#usersBody tr", { hasText: user });
    await expect(row.locator("td").nth(2)).toHaveText("1");
    await row.click();
    await expect(admin.locator("#detailLevel")).toHaveText("1 (0/50 EXP)");

    // Out of range (or empty): an error, nothing sent.
    for (const bad of ["", "0", "1000"]) {
      await admin.fill("#setLevelInput", bad);
      await admin.click("#setLevelBtn");
      await expect(admin.locator("#msg")).toHaveText("Level phải là số nguyên từ 1 đến 999.");
    }
    await expect(admin.locator("#detailLevel")).toHaveText("1 (0/50 EXP)");

    await admin.fill("#setLevelInput", "7");
    await admin.click("#setLevelBtn");
    await expect(admin.locator("#msg")).toContainText(`Đã đặt level của ${user}: 7`);
    await expect(admin.locator("#detailLevel")).toHaveText("7 (0/350 EXP)");

    // The player in the room sees it without rejoining.
    await expect.poll(() => myXp(page), { timeout: 5000 }).toBe(minExpForLevel(7));

    await admin.click("#backBtn");
    await expect(row.locator("td").nth(2)).toHaveText("7");
  } finally {
    await adminContext.close();
  }

  // Leave, then open a brand-new room as the same user.
  await page.locator("#leave-btn").click();
  await page.locator("#lobby-main").waitFor();
  await page.locator("#create-btn").click();
  await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
  await expect.poll(() => myXp(page), { timeout: 5000 }).toBe(minExpForLevel(7));
});

/** WCAG contrast ratio between an element's computed text and background colours. */
async function contrastOf(page: Page, selector: string): Promise<number> {
  return page.locator(selector).evaluate((el) => {
    const luminance = (color: string) => {
      const [r, g, b] = color.match(/\d+(\.\d+)?/g)!.slice(0, 3).map((part) => {
        const c = Number(part) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const style = getComputedStyle(el);
    const [low, high] = [luminance(style.color), luminance(style.backgroundColor)].sort((a, b) => a - b);
    return (high + 0.05) / (low + 0.05);
  });
}

test("T13: portal scrolling — a detail opens at the top, messages stay in view while scrolled, ghost hover is readable", async ({ browser, request }) => {
  // Filler users make the list longer than the window; the target owns enough for a long detail view.
  const prefix = uniqueUser();
  for (let i = 0; i < 15; i++) {
    const res = await request.put(`${SERVER}/admin/users/${prefix.slice(3)}-${i}/shop`, { headers: AUTH, data: { money: 0, decorations: [] } });
    expect(res.status()).toBe(200);
  }
  const user = uniqueUser();
  const decorations = [300, 400, 500].flatMap((y) => [1500, 1600, 1700, 1800, 1900].map((x) => ({ kind: "plant", x, y })));
  const cells = buildableCells(BUILD_TILES.length);
  const tiles = Object.fromEntries(
    BUILD_TILES.map((t, i) => [tileKey(cells[i].cx, cells[i].cy, t.shape === "floor" ? "floor" : "structure"), t.kind]),
  );
  const put = await request.put(`${SERVER}/admin/users/${encodeURIComponent(user)}/shop`, {
    headers: AUTH,
    data: { money: 100, decorations, tiles },
  });
  expect(put.status()).toBe(200);
  expect((await decorationsOf(request, user)).pieces.length).toBeGreaterThanOrEqual(10);

  const context = await browser.newContext({ viewport: { width: 1280, height: 420 } });
  try {
    const page = await context.newPage();
    // The storage order of users is arbitrary: put the target last, so it is opened from the bottom of the list.
    await page.route(`${SERVER}/admin/users`, async (route) => {
      const response = await route.fetch();
      const rows = (await response.json()) as { name: string }[];
      rows.sort((a, b) => Number(a.name === user) - Number(b.name === user));
      await route.fulfill({ response, json: rows });
    });
    await page.goto(`${SERVER}/portal`);
    await page.fill("#tokenInput", ADMIN_TOKEN);
    await page.click("#loginBtn");
    const row = page.locator("#usersBody tr").last();
    await expect(row).toContainText(user);
    const scrollY = () => page.evaluate(() => window.scrollY);
    const scrollToBottom = () => page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await scrollToBottom();
    expect(await scrollY()).toBeGreaterThan(0);

    await row.click();
    await expect(page.locator("#detailTitle")).toHaveText(`User: ${user}`);
    await expect(page.getByRole("heading", { name: "Sửa tiền và level" })).toBeInViewport({ ratio: 1 });
    await expect(page.locator("#msg")).toBeHidden();

    // A wrong level while scrolled down. dispatchEvent: a real click would scroll back up to the button.
    await page.fill("#setLevelInput", "0");
    await scrollToBottom();
    await page.locator("#setLevelBtn").dispatchEvent("click");
    await expect(page.locator("#msg")).toContainText("Level phải là số nguyên");
    await expect(page.locator("#msg")).toBeInViewport({ ratio: 1 });
    expect(await scrollY()).toBeGreaterThan(0);

    // Deleting one piece reloads the detail: the message is on screen and the page does not jump to the top.
    await page.locator("#restaurantPiecesBody input[type=checkbox]").last().check();
    await page.click("#removeSelectedBtn");
    await expect(page.locator("#msg")).toContainText("Đã xoá 1 món");
    await expect(page.locator("#restaurantPiecesBody tr")).toHaveCount((await decorationsOf(request, user)).pieces.length);
    await expect(page.locator("#msg")).toBeInViewport({ ratio: 1 });
    expect(await scrollY()).toBeGreaterThan(0);

    // Hovered ghost buttons keep readable text (WCAG AA).
    for (const selector of ["#logoutBtn", "#backBtn"]) {
      await page.hover(selector);
      expect(await contrastOf(page, selector), selector).toBeGreaterThanOrEqual(4.5);
    }
  } finally {
    await context.close();
  }
});

test("T14: portal inputs — a saved field is cleared, a refused value stays, and another user's detail opens empty", async ({ page, request }) => {
  const user = uniqueUser();
  const other = uniqueUser();
  for (const name of [user, other]) {
    const put = await request.put(`${SERVER}/admin/users/${encodeURIComponent(name)}/shop`, {
      headers: AUTH,
      data: { money: 100, decorations: [] },
    });
    expect(put.status()).toBe(200);
  }

  await page.goto(`${SERVER}/portal`);
  await page.fill("#tokenInput", ADMIN_TOKEN);
  await page.click("#loginBtn");
  await page.locator("#usersBody tr", { hasText: user }).click();
  await expect(page.locator("#detailMoney")).toHaveText("$100");

  // Each successful save empties its own field only: the half-typed one survives the detail reload.
  await page.fill("#setLevelInput", "3");
  await page.fill("#setMoneyInput", "500");
  await page.click("#setMoneyBtn");
  await expect(page.locator("#detailMoney")).toHaveText("$500");
  await expect(page.locator("#setMoneyInput")).toHaveValue("");
  await expect(page.locator("#setLevelInput")).toHaveValue("3");

  await page.fill("#deltaMoneyInput", "-50");
  await page.click("#deltaMoneyBtn");
  await expect(page.locator("#detailMoney")).toHaveText("$450");
  await expect(page.locator("#deltaMoneyInput")).toHaveValue("");

  await page.click("#setLevelBtn");
  await expect(page.locator("#detailLevel")).toContainText(/^3 \(/);
  await expect(page.locator("#setLevelInput")).toHaveValue("");

  // Clicking "Đặt lại" again on the now empty field must not set the wallet to 0.
  await page.click("#setMoneyBtn");
  await expect(page.locator("#msg")).toContainText("Số tiền đặt lại phải là");
  expect((await decorationsOf(request, user)).money).toBe(450);

  // A refused level stays in the field to be corrected.
  await page.fill("#setLevelInput", "1000");
  await page.click("#setLevelBtn");
  await expect(page.locator("#msg")).toContainText("Level phải là số nguyên");
  await expect(page.locator("#setLevelInput")).toHaveValue("1000");

  // So does a value the API rejects.
  await page.route("**/money", (route) => route.fulfill({ status: 500, json: { error: "boom" } }));
  await page.fill("#setMoneyInput", "700");
  await page.click("#setMoneyBtn");
  await expect(page.locator("#msg")).toHaveText("Lỗi: boom");
  await expect(page.locator("#setMoneyInput")).toHaveValue("700");
  await page.unroute("**/money");

  // Opening another user's detail starts with all three fields empty.
  await page.fill("#deltaMoneyInput", "25");
  await page.click("#backBtn");
  await page.locator("#usersBody tr", { hasText: other }).click();
  await expect(page.locator("#detailTitle")).toHaveText(`User: ${other}`);
  for (const id of ["#setMoneyInput", "#deltaMoneyInput", "#setLevelInput"]) {
    await expect(page.locator(id)).toHaveValue("");
  }
});

// ---------------------------------------------------------------- Seasonal events

const publicEvents = async (url: string) =>
  ((await (await fetch(`${url}/events`)).json()) as { events: Record<"noel" | "tet", EventConfig> }).events;
const publicNoel = async (url: string) => (await publicEvents(url)).noel;

test("T15: events API — public read, writes need the token, bad data is cleaned, everything survives a restart", async ({ request }) => {
  test.setTimeout(120_000);
  const dataDir = await mkdtemp(path.join(tmpdir(), "boba-events-"));
  let server: Awaited<ReturnType<typeof startOwnServer>> | undefined;
  try {
    server = await startOwnServer(dataDir, undefined, { productionEvents: true });
    const res = await request.get(`${server.url}/events`);
    expect(res.headers()["access-control-allow-origin"]).toBe("*");
    expect(res.headers()["cache-control"]).toBe("no-store");
    // Nothing saved yet: Tet is on, with no end, and Noel is off.
    expect(await publicEvents(server.url)).toEqual(DEFAULT_EVENTS);

    const url = `${server.url}/admin/events`;
    for (const headers of [undefined, { Authorization: "Bearer wrong" }]) {
      expect((await request.get(url, { headers })).status()).toBe(401);
      expect((await request.put(`${url}/noel`, { headers, data: { enabled: true } })).status()).toBe(401);
      expect((await request.post(`${url}/noel/replay-gift`, { headers, data: { round: 1 } })).status()).toBe(401);
    }
    expect((await publicNoel(server.url)).enabled).toBe(false);

    // One event at a time: switching one on ends the other, by either route.
    const setEnabled = async (id: string, enabled: boolean) => {
      expect((await request.put(`${url}/${id}`, { headers: AUTH, data: { enabled } })).status()).toBe(200);
      const events = await publicEvents(server!.url);
      return [events.tet.enabled, events.noel.enabled];
    };
    const choose = async (on: unknown) => {
      expect((await request.put(url, { headers: AUTH, data: { on } })).status()).toBe(200);
      const events = await publicEvents(server!.url);
      return [events.tet.enabled, events.noel.enabled];
    };
    expect(await setEnabled("noel", true)).toEqual([false, true]);
    expect(await setEnabled("tet", false)).toEqual([false, true]);
    expect(await setEnabled("tet", true)).toEqual([true, false]);
    expect(await choose("noel")).toEqual([false, true]);
    expect(await choose(null)).toEqual([false, false]);
    expect(await choose("tet")).toEqual([true, false]);
    expect((await request.put(url, { data: { on: null } })).status()).toBe(401);
    for (const data of [{}, { on: "trung_thu" }, { on: true }]) expect((await request.put(url, { headers: AUTH, data })).status()).toBe(400);
    expect(await setEnabled("noel", true)).toEqual([false, true]);

    expect((await request.put(`${url}/trung_thu`, { headers: AUTH, data: {} })).status()).toBe(404);
    expect((await request.put(`${url}/noel`, { headers: AUTH, data: [] })).status()).toBe(400);
    expect((await request.put(`${url}/noel`, { headers: AUTH, data: { startAt: 2000, endAt: 1000 } })).status()).toBe(400);
    expect((await request.post(`${url}/noel/replay-gift`, { headers: AUTH, data: {} })).status()).toBe(400);

    const put = await request.put(`${url}/noel`, {
      headers: AUTH,
      data: { enabled: "x", snow: false, hack: 1, gift: { amount: 1e9, message: " Hi ", round: 50 } },
    });
    expect(put.status()).toBe(200);
    expect(await put.json()).toMatchObject({ saved: true, events: { noel: { running: true, claimed: 0 } } });
    expect(await publicNoel(server.url)).toEqual({
      ...DEFAULT_EVENTS.noel,
      enabled: true,
      snow: false,
      gift: { enabled: true, amount: MAX_GIFT_AMOUNT, message: "Hi", round: 1 },
    });

    expect((await request.post(`${url}/noel/replay-gift`, { headers: AUTH, data: { round: 1 } })).status()).toBe(200);
    expect((await request.post(`${url}/noel/replay-gift`, { headers: AUTH, data: { round: 1 } })).status()).toBe(409);
    expect((await request.put(`${url}/noel`, { headers: AUTH, data: { enabled: false } })).status()).toBe(200);
    const before = await publicNoel(server.url);
    expect(before).toMatchObject({ enabled: false, snow: false, gift: { round: 2 } });

    await server.stop();
    server = await startOwnServer(dataDir, undefined, { productionEvents: true });
    expect(await publicNoel(server.url)).toEqual(before);
  } finally {
    await server?.stop();
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("T16: portal events on a phone — switches apply at once, gift and dates are checked, replay asks first, no sideways scroll", async ({ browser }) => {
  test.setTimeout(120_000);
  const dataDir = await mkdtemp(path.join(tmpdir(), "boba-events-"));
  const server = await startOwnServer(dataDir, undefined, { productionEvents: true });
  const context = await browser.newContext({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });
  try {
    const page = await context.newPage();
    await page.goto(`${server.url}/portal`);
    await page.fill("#tokenInput", ADMIN_TOKEN);
    await page.click("#loginBtn");
    await page.click("#openEventsBtn");
    const status = page.locator("#evStatus");
    const msg = page.locator("#msg");
    const noel = () => publicNoel(server.url);
    const tet = async () => (await publicEvents(server.url)).tet;
    const pick = (name: string) => page.locator("#evPick").getByLabel(name);
    const tab = (id: string) => page.locator(`[data-event-tab=${id}]`);
    const enabled = async () => [(await tet()).enabled, (await noel()).enabled];

    // Tet comes first: it is the one running.
    await expect(pick("Tết")).toBeChecked();
    await expect(tab("tet")).toHaveAttribute("aria-pressed", "true");
    await expect(status).toContainText("Đang chạy");
    await expect(page.locator(".ev-switch:visible")).toHaveCount(6);
    for (const [label, field] of [
      ["Trang trí đường phố và trong tiệm", "theme"],
      ["Pháo hoa và hoa rơi", "fireworks"],
      ["Món Tết", "specialMenu"],
      ["Bán nội thất Tết", "furniture"],
      ["Lì xì rơi ngoài sân", "giftBoxes"],
    ] as const) {
      await page.getByLabel(label).uncheck();
      await expect.poll(async () => (await tet())[field]).toBe(false);
      await page.getByLabel(label).check();
      await expect.poll(async () => (await tet())[field]).toBe(true);
    }
    await page.fill("#evGiftAmount", "6868");
    await page.fill("#evGiftMessage", "Năm mới vui vẻ");
    await page.click("#evSaveGiftBtn");
    await expect(msg).toHaveText("Đã lưu quà: $6,868 mỗi người.");
    expect((await tet()).gift).toMatchObject({ enabled: true, amount: 6868, message: "Năm mới vui vẻ", round: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: "test-results/portal-events-tet-phone.png", fullPage: true });

    // Looking at Noel's settings changes nothing; choosing it ends Tet and the other way round.
    await tab("noel").click();
    await expect(status).toContainText("Đang tắt");
    await expect(page.locator("#evGiftAmount")).toHaveValue("2,000");
    await expect(pick("Tết")).toBeChecked();
    expect(await enabled()).toEqual([true, false]);
    await tab("tet").click();
    await pick("Noel").check();
    await expect(msg).toContainText("Đã bật sự kiện 🎄 Noel");
    await expect(tab("noel")).toHaveAttribute("aria-pressed", "true");
    await expect(pick("Tết")).not.toBeChecked();
    expect(await enabled()).toEqual([false, true]);
    await pick("Tết").check();
    await expect(tab("tet")).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#evGiftAmount")).toHaveValue("6,868");
    expect(await enabled()).toEqual([true, false]);
    await pick("Tắt sự kiện").check();
    await expect(status).toContainText("Đang tắt");
    expect(await enabled()).toEqual([false, false]);
    // A refused choice goes back to what the server has.
    await page.route("**/admin/events", (route) => route.fulfill({ status: 500, json: { error: "boom" } }));
    await pick("Tết").click();
    await expect(msg).toHaveText("Lỗi: boom");
    await expect(pick("Tắt sự kiện")).toBeChecked();
    await page.unroute("**/admin/events");
    await pick("Noel").check();
    await expect(status).toContainText("Đang chạy");
    await expect(status).toContainText("Chạy tới khi bạn tắt");
    await expect(page.locator("#evClaimed")).toHaveText("0 người đã nhận quà");
    await expect(page.locator(".ev-switch:visible")).toHaveCount(5);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await page.evaluate(() => window.innerWidth)).toBe(360);

    // Every switch reaches GET /events.
    await pick("Tắt sự kiện").check();
    await expect(status).toContainText("Đang tắt");
    expect((await noel()).enabled).toBe(false);
    for (const [label, field] of [
      ["Trang trí", "theme"],
      ["Tuyết rơi", "snow"],
      ["Menu Noel", "specialMenu"],
      ["Hộp quà ngoài sân", "giftBoxes"],
    ] as const) {
      await expect(page.getByLabel(label, { exact: true })).toBeChecked();
      await page.getByLabel(label, { exact: true }).uncheck();
      await expect.poll(async () => (await noel())[field]).toBe(false);
    }
    await page.getByLabel("Phát quà cho người chơi").uncheck();
    await expect.poll(async () => (await noel()).gift.enabled).toBe(false);
    await pick("Noel").check();
    await expect(status).toContainText("Đang chạy");

    // A refused change puts the switch back.
    await page.route("**/admin/events/noel", (route) => route.fulfill({ status: 500, json: { error: "boom" } }));
    await page.getByLabel("Trang trí").click();
    await expect(msg).toHaveText("Lỗi: boom");
    await expect(page.getByLabel("Trang trí")).not.toBeChecked();
    await page.unroute("**/admin/events/noel");

    for (const bad of ["", "-1", "1.5", String(MAX_GIFT_AMOUNT + 1)]) {
      await page.fill("#evGiftAmount", bad);
      await page.click("#evSaveGiftBtn");
      await expect(msg).toContainText("Số tiền quà phải là số nguyên");
    }
    await page.fill("#evGiftAmount", "");
    await page.locator("#evGiftAmount").pressSequentially("12500");
    await expect(page.locator("#evGiftAmount")).toHaveValue("12,500");
    await page.click("#evSaveGiftBtn");
    await expect(msg).toHaveText("Đã lưu quà: $12,500 mỗi người.");
    await expect(page.locator("#evGiftAmount")).toHaveValue("12,500");
    expect((await noel()).gift.amount).toBe(12_500);
    await page.fill("#evGiftAmount", "500");
    await page.fill("#evGiftMessage", "Chúc vui");
    await page.click("#evSaveGiftBtn");
    await expect(msg).toHaveText("Đã lưu quà: $500 mỗi người.");
    expect((await noel()).gift).toMatchObject({ amount: 500, message: "Chúc vui", round: 1 });

    // Replay: cancelling changes nothing, accepting starts round 2.
    page.once("dialog", (dialog) => void dialog.dismiss());
    await page.click("#evReplayBtn");
    expect((await noel()).gift.round).toBe(1);
    page.once("dialog", (dialog) => void dialog.accept());
    await page.click("#evReplayBtn");
    await expect(page.locator("#evRound")).toHaveText("(đợt 2)");
    expect((await noel()).gift.round).toBe(2);
    // Saving the gift left the switches alone.
    expect(await noel()).toMatchObject({ specialMenu: false, giftBoxes: false });

    await page.fill("#evStartAt", "2099-12-20T08:00");
    await page.fill("#evEndAt", "2099-12-19T08:00");
    await page.click("#evSaveDatesBtn");
    await expect(msg).toHaveText("Ngày kết thúc phải sau ngày bắt đầu.");
    await page.fill("#evEndAt", "2099-12-26T08:00");
    await page.click("#evSaveDatesBtn");
    await expect(status).toContainText("Chưa bắt đầu");
    await expect(page.locator("#evStartAt")).toHaveValue("2099-12-20T08:00");
    await page.click("[data-clear=evStartAt]");
    await page.click("[data-clear=evEndAt]");
    await page.click("#evSaveDatesBtn");
    await expect(status).toContainText("Chạy tới khi bạn tắt");
    expect(await noel()).not.toHaveProperty("endAt");
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: "test-results/portal-events-phone.png", fullPage: true });
  } finally {
    await context.close();
    await server.stop();
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("T17: switching the event on and off in the portal reaches a player in a room within seconds", async ({ page, browser, request }) => {
  const url = `${SERVER}/admin/events/noel`;
  // Decorations only: gift money or snow would disturb spec files running on this server at the same time.
  const quiet = { enabled: false, theme: true, snow: false, specialMenu: false, giftBoxes: false, gift: { enabled: false } };
  expect((await request.put(url, { headers: AUTH, data: quiet })).status()).toBe(200);
  const adminContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    await joinAsHost(page, uniqueUser());
    /** Asked from the game page itself (cross-origin, like the client's polling); the visuals are checked in noel.spec. */
    const seenByGame = () =>
      page.evaluate(async (eventsUrl) => (await (await fetch(eventsUrl)).json()).events.noel.enabled as boolean, `${SERVER}/events`);
    expect(await seenByGame()).toBe(false);

    const admin = await adminContext.newPage();
    await admin.goto(`${SERVER}/portal`);
    await admin.fill("#tokenInput", ADMIN_TOKEN);
    await admin.click("#loginBtn");
    await admin.click("#openEventsBtn");
    await admin.locator("[data-event-tab=noel]").click();
    await admin.locator("#evPick").getByLabel("Noel").check();
    await expect(admin.locator("#evStatus")).toContainText("Đang chạy");
    expect(await seenByGame()).toBe(true);
    await admin.locator("#evPick").getByLabel("Tắt sự kiện").check();
    await expect(admin.locator("#evStatus")).toContainText("Đang tắt");
    expect(await seenByGame()).toBe(false);
  } finally {
    await request.put(url, { headers: AUTH, data: quiet });
    await adminContext.close();
  }
});

test("T18: house — the API and the portal show its kind and count the furniture inside on its own, and PUT shop keeps, replaces or removes it", async ({ page, request }) => {
  const user = uniqueUser();
  const url = `${SERVER}/admin/users/${encodeURIComponent(user)}`;
  const def = housesForSale()[0];
  const house = { kind: def.id, cx: 30, cy: 20 };
  const inHouse = (id: string, dx: number) => ({ id, kind: "plant", x: HOUSE.x + dx, y: 400 });
  const putShop = async (data: Record<string, unknown>) => expect((await request.put(`${url}/shop`, { headers: AUTH, data })).status()).toBe(200);
  const savedHouse = async () => {
    const res = await request.get(url, { headers: AUTH });
    expect(res.status()).toBe(200);
    return ((await res.json()) as { shop: { house?: unknown } }).shop.house;
  };
  const listed = async () => {
    const list = (await (await request.get(`${SERVER}/admin/users`, { headers: AUTH })).json()) as {
      name: string;
      house: { kind: string } | null;
      counts: { shop: number; restaurant: number; house: number };
    }[];
    return list.find((u) => u.name === user);
  };

  await putShop({
    money: 100,
    decorations: [{ id: "d1", ...SHOP_PLANT }, { id: "d2", ...RESTAURANT_PLANT }, inHouse("d3", 300), inHouse("d4", 600)],
    house,
  });
  expect(await savedHouse()).toEqual(house);
  expect(await listed()).toMatchObject({ house: { ...house, label: def.label }, counts: { shop: 1, restaurant: 1, house: 2 } });
  expect((await decorationsOf(request, user)).pieces.map((p) => p.venue).sort()).toEqual(["house", "house", "restaurant", "shop"]);

  // A save without the field keeps the house.
  await putShop({ money: 200 });
  expect(await savedHouse()).toEqual(house);

  // Portal: columns 7 and 8 of the list, and the house card of the detail view.
  await page.goto(`${SERVER}/portal`);
  await page.fill("#tokenInput", ADMIN_TOKEN);
  await page.click("#loginBtn");
  const row = page.locator("#usersBody tr", { hasText: user });
  await expect(row.locator("td").nth(6)).toHaveText(def.label);
  await expect(row.locator("td").nth(7)).toHaveText("2");
  await row.click();
  await expect(page.locator("#houseKind")).toContainText(def.label);
  await expect(page.locator("#houseCount")).toHaveText("(2 món)");
  await expect(page.locator("#shopCount")).toHaveText("(1 món)");
  await expect(page.locator("#restaurantCount")).toHaveText("(1 món)");

  // Deleting the venue "house" takes only the furniture inside.
  const del = await request.delete(`${url}/decorations`, { headers: AUTH, data: { venue: "house" } });
  expect(del.status()).toBe(200);
  expect(await del.json()).toMatchObject({ removed: 2, refunded: 2 * PLANT_PRICE, money: 200 + 2 * PLANT_PRICE });
  expect(await savedHouse()).toEqual(house);
  expect((await listed())?.counts).toMatchObject({ shop: 1, restaurant: 1, house: 0 });

  // null removes the house, without a refund.
  await putShop({ house: null });
  expect((await savedHouse()) ?? null).toBeNull();
  const after = await listed();
  expect(after?.house).toBeNull();
  expect((await decorationsOf(request, user)).money).toBe(200 + 2 * PLANT_PRICE);
});

test("T19: portal money — short amounts with every digit on hover, commas while typing, whole numbers sent", async ({ browser, request }) => {
  const user = uniqueUser();
  const put = await request.put(`${SERVER}/admin/users/${encodeURIComponent(user)}/shop`, { headers: AUTH, data: { money: 12_599, decorations: [] } });
  expect(put.status()).toBe(200);

  const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
  try {
    const page = await context.newPage();
    const sent: unknown[] = [];
    page.on("request", (req) => { if (req.method() === "PATCH") sent.push(req.postDataJSON()); });
    await page.goto(`${SERVER}/portal`);
    await page.fill("#tokenInput", ADMIN_TOKEN);
    await page.click("#loginBtn");
    const row = page.locator("#usersBody tr", { hasText: user });
    await expect(row.locator("td").nth(1)).toHaveText("$12.5K");
    await expect(row.locator("td").nth(1)).toHaveAttribute("title", "$12,599");
    await row.click();

    const money = page.locator("#detailMoney");
    const set = page.locator("#setMoneyInput");
    const delta = page.locator("#deltaMoneyInput");
    const caret = (at?: number) => set.evaluate((el: HTMLInputElement, to) => {
      if (to !== undefined) el.setSelectionRange(to, to);
      return el.selectionStart;
    }, at);
    await expect(money).toHaveText("$12.5K");
    await money.click();
    await expect(money).toHaveText("$12,599");

    await set.pressSequentially("1250000");
    await expect(set).toHaveValue("1,250,000");
    // In the middle: the caret stays with its digit, and both delete keys get past a comma.
    await caret(3);
    await page.keyboard.type("9");
    await expect(set).toHaveValue("12,950,000");
    expect(await caret()).toBe(4);
    await page.keyboard.press("Backspace");
    await expect(set).toHaveValue("1,250,000");
    expect(await caret()).toBe(3);
    await caret(2);
    await page.keyboard.press("Backspace");
    await expect(set).toHaveValue("250,000");
    expect(await caret()).toBe(0);
    await page.keyboard.type("1");
    await expect(set).toHaveValue("1,250,000");
    await caret(5);
    await page.keyboard.press("Delete");
    await expect(set).toHaveValue("125,000");
    expect(await caret()).toBe(5);
    await page.keyboard.type("0");
    await expect(set).toHaveValue("1,250,000");
    await page.screenshot({ path: "test-results/portal-money-phone.png" });
    await page.click("#setMoneyBtn");
    await expect(page.locator("#msg")).toContainText(`${user}: $1,250,000 (`);
    await expect(money).toHaveText("$1.25M");
    await expect(money).toHaveAttribute("title", "$1,250,000");
    await expect(set).toHaveValue("");
    expect((await decorationsOf(request, user)).money).toBe(1_250_000);

    await delta.pressSequentially("-12500");
    await expect(delta).toHaveValue("-12,500");
    await page.click("#deltaMoneyBtn");
    await expect(page.locator("#msg")).toContainText(`Đã cộng/trừ -$12,500 cho ${user}: còn $1,237,500`);
    await delta.pressSequentially("2500");
    await page.click("#deltaMoneyBtn");
    await expect(page.locator("#msg")).toContainText("còn $1,240,000");
    expect((await decorationsOf(request, user)).money).toBe(1_240_000);
    expect(sent).toEqual([{ set: 1_250_000 }, { delta: -12_500 }, { delta: 2500 }]);

    // Pasted amounts lose their separators; what is no whole number stays as it is and is not sent.
    const paste = (text: string) => set.evaluate((el: HTMLInputElement, t) => {
      el.focus();
      el.select();
      document.execCommand("insertText", false, t);
    }, text);
    for (const [text, shown] of [["$1,250,000", "1,250,000"], ["1.250.000", "1,250,000"], [" 1250000 ", "1,250,000"]]) {
      await paste(text);
      await expect(set).toHaveValue(shown);
    }
    for (const bad of ["1.5", "12a", "-5", "99999999999999999999"]) {
      await paste(bad);
      await page.click("#setMoneyBtn");
      await expect(page.locator("#msg")).toContainText("Số tiền đặt lại phải là");
      await page.click("#backBtn");
      await row.click();
    }
    await page.click("#deltaMoneyBtn");
    await expect(page.locator("#msg")).toContainText("Cộng/trừ phải là số nguyên");
    expect(sent).toHaveLength(3);
    expect((await decorationsOf(request, user)).money).toBe(1_240_000);
  } finally {
    await context.close();
    await request.delete(`${SERVER}/admin/users/${encodeURIComponent(user)}`, { headers: AUTH, data: { confirm: true } });
  }
});
