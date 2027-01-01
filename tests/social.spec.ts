import { rm } from "node:fs/promises";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { BASES, LEADERBOARD_IDS, defaultLook, LEADERBOARD_LABELS, type LeaderboardId, type LeaderboardResponse } from "@boba/shared";
import { joinAsHost, registerCharacter, shopFile, submitPlayerName, userFile } from "./helpers";
import { TEST_CLIENT_URL, TEST_SERVER_URL } from "./ports";

/**
 * Leaderboard and friends:
 * - T1: the leaderboard opens on its first player with their character; other tabs and rows change it.
 * - T2: two sessions: request, notice at once, accept, both see a friend; remove.
 * - T3: a request sent to someone offline waits for them; so does it after a refresh.
 * - T4: phones (844x390, 360x800 turned) and a narrow window: both panels fit, in the lobby and in a room.
 * - T5: a server without the lists (404): a message and "Thử lại".
 * - T6: typing in the search doesn't walk the character; the list grows while scrolling, without repeats.
 * - T7: the first three stand out, the character faces us, on every screen size; also with one or two players.
 * server/data holds the players of earlier runs: nothing here depends on who is first.
 */

let userSeq = 0;
const uniqueUser = () => `so-${Date.now().toString(36)}-${userSeq++}`;
const SHOTS = ".claude/screenshots";

async function inLobby(page: Page, name: string) {
  await page.goto("/?test=1");
  await submitPlayerName(page, name);
  await expect(page.locator("#lobby-main")).toBeVisible();
}

async function withPlayers(browser: Browser, count: number, body: (names: string[], open: (options?: Parameters<Browser["newContext"]>[0]) => Promise<Page>) => Promise<void>) {
  const names = Array.from({ length: count }, uniqueUser);
  const contexts: BrowserContext[] = [];
  try {
    await body(names, async (options) => {
      const context = await browser.newContext({ baseURL: TEST_CLIENT_URL, ...options });
      contexts.push(context);
      return context.newPage();
    });
  } finally {
    for (const context of contexts) await context.close();
    for (const name of names) for (const file of [shopFile(name), userFile(name)]) await rm(file, { force: true });
  }
}

async function setMoney(page: Page, name: string, set: number) {
  const res = await page.request.patch(`${TEST_SERVER_URL}/admin/users/${encodeURIComponent(name)}/money`, { headers: { Authorization: "Bearer test-admin-token" }, data: { set } });
  expect(res.ok()).toBe(true);
}

const row = (page: Page, name: string) => page.locator(`.friend-row[data-name="${name}"]`);

async function searchFor(page: Page, name: string) {
  await page.locator('.social-tab[data-tab="players"]').click();
  await page.locator(".friend-search").fill(name);
  await expect(row(page, name)).toBeVisible();
}

/** The character is drawn: some pixels of its canvas are not transparent. */
const isDrawn = (page: Page, canvas: string) =>
  page.evaluate((selector) => {
    const c = document.querySelector<HTMLCanvasElement>(selector);
    return !!c && getComputedStyle(c).visibility === "visible" && c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 0);
  }, canvas);

test("T1: the leaderboard shows its first player, tabs and rows change it", async ({ browser }) => {
  await withPlayers(browser, 2, async ([name, other], open) => {
    const page = await open();
    await registerCharacter(page.request, other);
    await inLobby(page, name);
    await setMoney(page, name, 12_345);
    await setMoney(page, other, 12_345);
    // Rankings are worked out again at most every 2 s.
    await page.waitForTimeout(2100);
    const answer = page.waitForResponse((r) => r.url().includes("/leaderboard?"));
    await page.locator("#lobby-leaderboard-btn").click();
    const data = (await (await answer).json()) as LeaderboardResponse;
    const nameOf = (id: LeaderboardId, i: number) => data.players[data.boards[id].top[i].player].name;

    await expect(page.locator(".lb-tabs [role=tab]")).toHaveCount(LEADERBOARD_IDS.length);
    for (const id of ["overall", "level", "money", "earned", "fish"] as const) {
      const tab = page.locator(`.social-tab[data-board="${id}"]`);
      await expect(tab).toContainText(LEADERBOARD_LABELS[id]);
      await tab.click();
      await expect(tab).toHaveAttribute("aria-selected", "true");
      const { top, me } = data.boards[id];
      await expect(page.locator(".lb-row")).toHaveCount(top.length);
      await expect(page.locator(".lb-me")).toContainText(me ? `#${me.rank}` : "chưa có hạng");
      if (!top.length) continue;
      await expect(page.locator(".lb-row").first()).toHaveAttribute("aria-current", "true");
      await expect(page.locator(".lb-name")).toHaveText(nameOf(id, 0));
      await expect(page.locator(".lb-figure canvas")).toHaveCount(1);
      await expect.poll(() => isDrawn(page, ".lb-figure canvas")).toBe(true);
    }
    await expect(page.locator(".lb-hint")).toBeHidden();

    // Two players have money, so this board has two rows on an empty server too.
    await page.locator('.social-tab[data-board="money"]').click();
    expect(data.boards.money.me?.value).toBe(12_345);
    await expect(page.locator(".lb-me")).toContainText("$12.3K");
    await page.locator(".lb-row").nth(1).click();
    await expect(page.locator(".lb-row[aria-current]")).toHaveCount(1);
    await expect(page.locator(".lb-row").nth(1)).toHaveAttribute("aria-current", "true");
    await expect(page.locator(".lb-name")).toHaveText(nameOf("money", 1));
    await expect.poll(() => isDrawn(page, ".lb-figure canvas")).toBe(true);
    await page.locator('.social-tab[data-board="overall"]').click();
    await expect(page.locator(".lb-hint")).toBeVisible();
    await expect.poll(() => isDrawn(page, ".lb-figure canvas")).toBe(true);
    await page.screenshot({ path: `${SHOTS}/vong2-desktop-leaderboard.png` });

    await page.keyboard.press("Escape");
    await expect(page.locator("#modal")).toBeHidden();
    await expect(page.locator(".look-preview")).toHaveCount(1); // the lobby's own
  });
});

test("T2: request, notice, accept, both are friends, remove", async ({ browser }) => {
  await withPlayers(browser, 2, async ([a, b], open) => {
    const [pageA, pageB] = [await open(), await open()];
    await inLobby(pageA, a);
    await joinAsHost(pageB, b);
    await expect(pageB.locator("#game-loading")).toBeHidden({ timeout: 30_000 });

    await pageA.locator("#lobby-friends-btn").click();
    await searchFor(pageA, b);
    await expect(row(pageA, b)).toHaveClass(/online/);
    await row(pageA, b).locator('[data-action="send"]').click();
    await expect(row(pageA, b).locator('[data-action="cancel"]')).toBeVisible();
    await expect(pageA.locator(".friend-message")).toContainText("Đã gửi lời mời");

    // The other side hears at once, in the middle of the game.
    const toast = pageB.locator("#social-toast");
    await expect(toast).toContainText(a);
    await expect(pageB.locator("#friends-btn")).toHaveAttribute("data-badge", "1");
    await pageB.screenshot({ path: `${SHOTS}/vong2-desktop-toast.png` });
    await toast.click();
    await expect(pageB.locator('.social-tab[data-tab="requests"]')).toHaveAttribute("aria-selected", "true");
    await row(pageB, a).locator('[data-action="accept"]').click();
    await expect(pageB.locator("#friends-btn")).not.toHaveAttribute("data-badge");

    for (const [page, friend] of [[pageA, b], [pageB, a]] as const) {
      await page.locator('.social-tab[data-tab="friends"]').click();
      await expect(row(page, friend).locator('[data-action="remove"]')).toBeVisible();
      await expect(row(page, friend)).toContainText("Đang online");
    }
    await pageB.screenshot({ path: `${SHOTS}/vong2-desktop-friends.png` });

    // Going offline shows without reopening.
    await pageB.context().close();
    await expect(row(pageA, b)).toContainText(/vừa xong|phút trước/);

    // Removing asks once more.
    await row(pageA, b).locator('[data-action="remove"]').click();
    await expect(row(pageA, b).locator('[data-action="remove"]')).toHaveText("Xoá thật?");
    await row(pageA, b).locator('[data-action="remove"]').click();
    await expect(row(pageA, b)).toHaveCount(0);
  });
});

test("T3: a request to someone offline waits for them", async ({ browser }) => {
  await withPlayers(browser, 2, async ([a, b], open) => {
    const pageA = await open();
    await registerCharacter(pageA.request, b);
    await inLobby(pageA, a);
    await pageA.locator("#lobby-friends-btn").click();
    await searchFor(pageA, b);
    await expect(row(pageA, b)).not.toHaveClass(/online/);
    await row(pageA, b).locator('[data-action="send"]').click();
    await expect(row(pageA, b).locator('[data-action="cancel"]')).toBeVisible();

    const pageB = await open();
    await inLobby(pageB, b);
    await expect(pageB.locator("#lobby-friends-btn")).toHaveAttribute("data-badge", "1");
    await expect(pageB.locator("#social-toast")).toContainText("1 lời mời kết bạn");
    await pageB.screenshot({ path: `${SHOTS}/vong2-desktop-lobby.png` });
    await pageB.setViewportSize({ width: 844, height: 390 });
    await pageB.reload();
    await expect(pageB.locator("#lobby-friends-btn")).toHaveAttribute("data-badge", "1");
    // On a small screen the notice may cover the title, but no button.
    await expect(pageB.locator("#social-toast")).toBeVisible();
    const [buttons, notice] = [await pageB.locator(".lobby-social").boundingBox(), await pageB.locator("#social-toast").boundingBox()];
    expect(notice!.y + notice!.height).toBeLessThan(buttons!.y);
    await pageB.screenshot({ path: `${SHOTS}/vong2-844x390-lobby.png` });
    await pageB.locator("#lobby-friends-btn").click();
    await expect(row(pageB, a)).toBeVisible(); // opens on the requests
    await row(pageB, a).locator('[data-action="decline"]').click();
    await expect(row(pageB, a)).toHaveCount(0);
    await expect(row(pageA, b).locator('[data-action="send"]')).toBeVisible();
  });
});

/** Visible parts that leave the screen or their row, and boxes that scroll sideways. */
const misfits = (page: Page) =>
  page.evaluate(() => {
    const bad: string[] = [];
    const card = document.querySelector<HTMLElement>(".modal-card")!;
    const parts = [card, ...card.querySelectorAll<HTMLElement>("#modal-close, .friend-tabs .social-tab, .friend-search, .lb-me, .lb-stage, .lb-figure canvas, .lb-caption > *")];
    for (const part of parts) {
      if (!part.offsetWidth) continue;
      const r = part.getBoundingClientRect();
      if (r.left < -0.5 || r.top < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5) bad.push(`off screen: ${part.className || part.id}`);
    }
    for (const box of card.querySelectorAll<HTMLElement>("#modal-body, .lb-list, .friend-list, .lb-row, .lb-me, .friend-row, .lb-stage, .friend-tabs .social-tab")) {
      if (box.scrollWidth > box.clientWidth + 1) bad.push(`too wide: ${box.className || box.id} ${box.textContent}`);
    }
    for (const list of card.querySelectorAll<HTMLElement>(".lb-list, .friend-list")) if (list.clientHeight < 100) bad.push(`list only ${list.clientHeight}px high`);
    for (const target of card.querySelectorAll<HTMLElement>(".lb-row, .social-tab, .friend-actions .btn")) if (target.offsetHeight < 40) bad.push(`small: ${target.textContent}`);
    return bad;
  });

for (const { tag, viewport, touch } of [
  { tag: "844x390", viewport: { width: 844, height: 390 }, touch: true },
  { tag: "360x800", viewport: { width: 360, height: 800 }, touch: true },
  { tag: "360x800-window", viewport: { width: 360, height: 800 }, touch: false },
]) {
  test(`T4: both panels fit (${tag})`, async ({ browser }) => {
    await withPlayers(browser, 3, async ([me, asker, asked], open) => {
      const page = await open({ viewport, hasTouch: touch, isMobile: touch });
      // The first tap would go fullscreen and resize the page.
      await page.addInitScript(() => {
        Element.prototype.requestFullscreen = () => Promise.reject(new Error("off in tests"));
      });
      await registerCharacter(page.request, asked);
      await joinAsHost(page, me);
      await expect(page.locator("#game-loading")).toBeHidden({ timeout: 30_000 });
      await page.locator("#shift-overlay .link-btn").click();

      // The buttons wait in the ☰ menu, not over the game.
      await expect(page.locator("#leaderboard-btn")).toBeHidden();
      await page.locator("#menu-btn").click();
      await page.screenshot({ path: `${SHOTS}/vong2-${tag}-menu.png` });
      await page.locator("#leaderboard-btn").click();
      await expect(page.locator(".lb-row").first()).toBeVisible();
      for (const id of LEADERBOARD_IDS) {
        await page.locator(`.social-tab[data-board="${id}"]`).click();
        expect(await misfits(page), id).toEqual([]);
      }
      await page.locator('.social-tab[data-board="money"]').click();
      await expect.poll(() => isDrawn(page, ".lb-figure canvas")).toBe(true);
      await page.screenshot({ path: `${SHOTS}/vong2-${tag}-leaderboard.png` });
      await page.locator("#modal-close").click();

      const other = await open();
      await inLobby(other, asker);
      await other.locator("#lobby-friends-btn").click();
      await searchFor(other, me);
      await row(other, me).locator('[data-action="send"]').click();
      await expect(page.locator("#social-toast")).toContainText(asker);
      await expect(page.locator("#menu-btn")).toHaveAttribute("data-badge", "1");
      await page.screenshot({ path: `${SHOTS}/vong2-${tag}-toast.png` });
      await page.locator("#social-toast").click();
      await expect(row(page, asker)).toBeVisible();
      expect(await misfits(page), "requests").toEqual([]);
      await page.screenshot({ path: `${SHOTS}/vong2-${tag}-requests.png` });
      await searchFor(page, asked);
      await row(page, asked).locator('[data-action="send"]').click();
      await expect(row(page, asked).locator('[data-action="cancel"]')).toBeVisible();
      expect(await misfits(page), "outgoing").toEqual([]);
      await page.locator(".friend-search").fill("");
      await expect(page.locator(".friend-row").nth(1)).toBeVisible();
      await expect.poll(() => isDrawn(page, ".friend-avatar")).toBe(true);
      expect(await misfits(page), "players").toEqual([]);
      await page.screenshot({ path: `${SHOTS}/vong2-${tag}-players.png` });
      await page.locator('.social-tab[data-tab="requests"]').click();
      await row(page, asker).locator('[data-action="accept"]').click();
      await page.locator('.social-tab[data-tab="friends"]').click();
      await row(page, asker).locator('[data-action="remove"]').click();
      expect(await misfits(page), "friends").toEqual([]);
    });
  });
}

test("T5: a server without the lists: a message and another try", async ({ browser }) => {
  await withPlayers(browser, 1, async ([name], open) => {
    const page = await open();
    const lists = /\/(leaderboard|players)\?/;
    await page.route(lists, (route) => route.fulfill({ status: 404, body: "Not found" }));
    await inLobby(page, name);
    await page.locator("#lobby-leaderboard-btn").click();
    await expect(page.locator(".lb-list")).toContainText("Chưa tải được");
    await page.locator("#modal-close").click();
    await page.locator("#lobby-friends-btn").click();
    await expect(page.locator(".friend-list")).toContainText("Chưa tải được");
    await page.unroute(lists);
    await page.locator(".friend-more").click();
    await expect(page.locator(".friend-row").first()).toBeVisible();
    await page.locator("#modal-close").click();
    await page.locator("#lobby-leaderboard-btn").click();
    await expect(page.locator(".lb-row").first()).toBeVisible();
  });
});

test("T6: search keeps the keys, the list grows without repeats", async ({ browser }) => {
  await withPlayers(browser, 1, async ([name], open) => {
    const page = await open();
    await joinAsHost(page, name);
    await expect(page.locator("#game-loading")).toBeHidden({ timeout: 30_000 });
    // Made-up pages whose order moved between two requests: the last name of a page comes again.
    await page.route(/\/players\?/, async (route) => {
      const url = new URL(route.request().url());
      const offset = Number(url.searchParams.get("offset"));
      const look = defaultLook("mai");
      const all = Array.from({ length: 75 }, (_, i) => ({ name: `fake ${offset && i === offset ? i - 1 : i}`, level: 1, look, online: false, lastSeenAt: 0 }));
      const players = all.slice(offset, offset + 30);
      await route.fulfill({ json: { players, total: all.length, offset }, headers: { "Access-Control-Allow-Origin": "*" } });
    });
    await page.locator("#friends-btn").click();
    await expect(page.locator(".friend-row")).toHaveCount(30);
    await page.locator(".friend-list").evaluate((el) => (el.scrollTop = el.scrollHeight));
    await expect(page.locator(".friend-row")).toHaveCount(59);
    await page.locator(".friend-list").evaluate((el) => (el.scrollTop = el.scrollHeight));
    await expect(page.locator(".friend-row")).toHaveCount(73);
    await expect(page.locator(".friend-more")).toHaveCount(0);

    const at = () =>
      page.evaluate(() => {
        type Hook = { room: { sessionId: string }; playerRender(id: string): { x: number; y: number } };
        const g = (window as unknown as { __GAME__: Hook }).__GAME__;
        const { x, y } = g.playerRender(g.room.sessionId);
        return [Math.round(x), Math.round(y)];
      });
    const before = await at();
    await page.locator(".friend-search").pressSequentially("dwa sd", { delay: 120 });
    await expect(page.locator(".friend-search")).toHaveValue("dwa sd");
    expect(await at()).toEqual(before);
    await page.keyboard.press("Escape");
    await expect(page.locator("#modal")).toBeHidden();
  });
});

for (const { tag, viewport, touch } of [
  { tag: "1280x800", viewport: { width: 1280, height: 800 }, touch: false },
  { tag: "844x390", viewport: { width: 844, height: 390 }, touch: true },
  { tag: "360x800", viewport: { width: 360, height: 800 }, touch: true },
  { tag: "360x800-window", viewport: { width: 360, height: 800 }, touch: false },
]) {
  test(`T7: the first three stand out (${tag})`, async ({ browser }) => {
    await withPlayers(browser, 1, async ([me], open) => {
      const page = await open({ viewport, hasTouch: touch, isMobile: touch });
      await page.addInitScript(() => {
        Element.prototype.requestFullscreen = () => Promise.reject(new Error("off in tests"));
      });
      // Made-up players: names of every length, both builds.
      const names = ["Ngọc Giang", "WWWWWWWWWWWWWWWW", "Bé Bơ", "Trân Châu Đen", "Cún Con", "Gia Huy", "Thảo My", "Tèo", "Đậu Đỏ"];
      const players = names.map((name, i) => ({ name, level: 43 - i * 4, look: defaultLook(BASES[i % BASES.length].id) }));
      const board = (count: number, value: (i: number) => number) => ({
        top: players.slice(0, count).map((_, i) => ({ rank: i + 1, value: value(i), player: i })),
        me: null,
        ranked: count,
      });
      const boards = Object.fromEntries(LEADERBOARD_IDS.map((id) => [id, board(9, (i) => 900 - i * 7)])) as LeaderboardResponse["boards"];
      boards.overall = { ...board(9, (i) => 97.5 - i * 6.3), me: { rank: 71, value: 40.4 }, ranked: 110 };
      boards.money = board(9, (i) => 98_765_432 - i * 9_876_543);
      boards.fish = board(1, () => 12);
      boards.harvests = board(2, (i) => 30 - i);
      await page.route(/\/leaderboard\?/, (route) => route.fulfill({ json: { boards, players }, headers: { "Access-Control-Allow-Origin": "*" } }));
      await inLobby(page, me);
      await page.locator("#lobby-leaderboard-btn").click();

      for (const [id, count] of [["overall", 9], ["money", 9], ["harvests", 2], ["fish", 1]] as const) {
        await page.locator(`.social-tab[data-board="${id}"]`).click();
        await expect(page.locator(".lb-row")).toHaveCount(count);
        await expect(page.locator(".lb-row[data-place]")).toHaveCount(Math.min(3, count));
        await expect(page.locator(".lb-stage")).toHaveAttribute("data-place", "1");
        await expect.poll(() => isDrawn(page, ".lb-figure canvas")).toBe(true);
        await expect.poll(() => isDrawn(page, ".lb-row .friend-avatar")).toBe(true);
        expect(await misfits(page), id).toEqual([]);
        // The character fills most of the height of its frame.
        const fill = await page.locator(".lb-figure").evaluate((el) => el.querySelector("canvas")!.offsetHeight / el.clientHeight);
        expect(fill, id).toBeGreaterThan(0.7);
        await page.screenshot({ path: `${SHOTS}/vong2-${tag}-${id}.png` });
      }
      // It doesn't turn away by itself.
      await page.waitForTimeout(1800);
      await expect(page.locator(".lb-figure .look-preview")).toHaveAttribute("aria-label", /phía trước/);

      await page.locator('.social-tab[data-board="money"]').click();
      await page.locator(".lb-row").nth(1).click();
      await expect(page.locator(".lb-stage")).toHaveAttribute("data-place", "2");
      expect(await misfits(page), "long name").toEqual([]);
      await page.screenshot({ path: `${SHOTS}/vong2-${tag}-hang2.png` });
      await page.locator(".lb-row").nth(3).click();
      await expect(page.locator(".lb-stage")).not.toHaveAttribute("data-place");
      await page.screenshot({ path: `${SHOTS}/vong2-${tag}-hang4.png` });
    });
  });
}
