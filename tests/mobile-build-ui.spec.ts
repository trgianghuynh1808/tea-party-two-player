import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { devices, expect, test, type Browser, type CDPSession, type Page } from "@playwright/test";
import { BUILD_TILE, DECOR_ROOMS, WORLD_HEIGHT, WORLD_WIDTH, YARD_COLS, YARD_ROWS, canBuildCell, canPlaceDecoration, cellRect, tileKey } from "@boba/shared";
import { joinAsHost, openShopDecorate, shopFile, userFile } from "./helpers";
import { OWN_ADMIN_TOKEN, startOwnClient, startOwnServer, type OwnServer } from "./ownServer";
import { TEST_CLIENT_URL, TEST_SERVER_URL } from "./ports";

/**
 * Mobile build UI after the build/decorate parity update (task .agents/tasks/2026-11-25-task-04-mobile-build-ui-test.md):
 * - T1: the build panel fits a portrait phone (turned with body.force-landscape): no horizontal overflow,
 *   every card and the ⟳ Xoay button stay inside the panel, no tool is picked, the button reads "Xong".
 * - T2: pick a tool, build one pine through the room, re-click unpicks, closing build mode hides the panel.
 * With real touches at 740x360 and 360x800 (page turned), the same for the build and the decorate panel:
 * - T3: drag a card onto the canvas to place it, then move, turn and sell the piece.
 * - T4: a swipe that starts on a card scrolls the panel and places nothing.
 * - T5: sticky group tabs jump to their group, cards sit in two columns.
 * - T6: a placed piece let go over the panel stays where it was, and nothing is asked of the server.
 * On a server and a client of its own (it switches events):
 * - T7: in the yard's build panel only the running event has a tab, and it jumps to that event's group.
 */

const SERVER = TEST_SERVER_URL;
const ADMIN_TOKEN = "test-admin-token";
const AUTH = { Authorization: `Bearer ${ADMIN_TOKEN}` };

/** Unique per test run and <= USERNAME_MAX (16); shops persist per username in server/data/. */
let userSeq = 0;
const uniqueUser = () => `p1-${Date.now().toString(36)}-${userSeq++}`;

/** The part of `window.__GAME__` these tests use (full shape: client/src/testHook.ts). */
type GameHook = {
  send(type: string, payload?: unknown): void;
  tiles(): Record<string, string>;
};

const tilesOf = (page: Page) => page.evaluate(() => (window as { __GAME__?: GameHook }).__GAME__?.tiles() ?? {});

/** The first `count` yard cells (row-major from the origin) that allow building (canBuildCell). */
function buildableCells(count: number): { cx: number; cy: number }[] {
  const cells: { cx: number; cy: number }[] = [];
  for (let cy = 0; cy < YARD_ROWS && cells.length < count; cy++)
    for (let cx = 0; cx < YARD_COLS && cells.length < count; cx++) if (canBuildCell(cx, cy)) cells.push({ cx, cy });
  return cells;
}

/** A portrait phone turned with CSS; manual contexts don't inherit the config's use options, so pass baseURL. */
const phoneContext = (browser: Browser) =>
  browser.newContext({
    ...devices["iPhone 13"],
    deviceScaleFactor: 1,
    baseURL: TEST_CLIENT_URL,
  });

/** An element's box lies inside the viewport (the turned page's rects are already in screen space). */
async function isInsideViewport(page: Page, selector: string): Promise<boolean> {
  return page.locator(selector).evaluate((el) => {
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
    const r = el.getBoundingClientRect();
    return r.left >= -1 && r.top >= -1 && r.right <= window.innerWidth + 1 && r.bottom <= window.innerHeight + 1;
  });
}

test("T1: the build panel does not overflow on a portrait phone", async ({ browser }) => {
  const context = await phoneContext(browser);
  const page = await context.newPage();
  try {
    await joinAsHost(page, uniqueUser());
    await expect(page.locator("body.force-landscape")).toBeAttached();

    await page.locator("#build-btn").click();
    const panel = page.locator("#build-panel");
    await expect(panel).toBeVisible();
    await panel.locator(".build-item").first().waitFor();

    // Screenshot first so it exists even when an assert below fails.
    await page.screenshot({ path: ".agents/screenshots/task-04-build-panel.png" });

    // No horizontal scroll inside the panel.
    const overflowX = await panel.evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflowX).toBeLessThanOrEqual(0);

    // Every card and the shared ⟳ Xoay button sit inside the panel frame (the page is turned,
    // so rects come back rotated too; containment survives the transform). Bring each into view
    // before measuring, 1px slack for sub-pixel rounding. Hidden cards have no box to measure.
    const contained = await panel.evaluate((el) => {
      return Array.from(el.querySelectorAll<HTMLElement>(".build-item, .rotate-btn")).filter((node) => !node.closest("[hidden]")).map((node) => {
        node.scrollIntoView({ block: "nearest", inline: "nearest" });
        const panelRect = el.getBoundingClientRect();
        const r = node.getBoundingClientRect();
        return {
          name: node.textContent ?? "",
          inside:
            r.left >= panelRect.left - 1 &&
            r.right <= panelRect.right + 1 &&
            r.top >= panelRect.top - 1 &&
            r.bottom <= panelRect.bottom + 1,
        };
      });
    });
    expect(contained.length).toBeGreaterThan(0);
    for (const item of contained) expect(item.inside, item.name).toBe(true);

    // The toggle button and the rotate button are on screen.
    expect(await isInsideViewport(page, "#build-btn")).toBe(true);
    expect(await isInsideViewport(page, "#build-panel .rotate-btn")).toBe(true);

    // No tool is picked to start with.
    expect(await page.locator("#build-panel .decor-list .build-item.selected, #build-panel .decor-list .build-item.active").count()).toBe(0);

    // The toggle now closes the panel.
    await expect(page.locator("#build-btn")).toContainText("Xong");

  } finally {
    await context.close();
  }
});

test("T2: build and pick a tool on a phone: pick a card, build a pine, re-click unpicks, closing hides the panel", async ({
  browser,
  request,
}) => {
  const context = await phoneContext(browser);
  const page = await context.newPage();
  const user = uniqueUser();
  try {
    await joinAsHost(page, user);
    await expect(page.locator("body.force-landscape")).toBeAttached();

    // Wallets start at $0: give the user money through the admin API (mirrors live into the room).
    const patch = await request.patch(`${SERVER}/admin/users/${encodeURIComponent(user)}/money`, {
      headers: AUTH,
      data: { set: 500 },
    });
    expect(patch.status()).toBe(200);

    await page.locator("#build-btn").click();
    const panel = page.locator("#build-panel");
    await expect(panel).toBeVisible();

    // Pick the pine ("Thông nhỏ") card.
    const pine = panel.locator(".build-item", { hasText: "Thông nhỏ" });
    await pine.scrollIntoViewIfNeeded();
    await pine.click();
    await expect(pine).toHaveClass(/selected/);

    await page.screenshot({ path: ".agents/screenshots/task-04-build-selected.png" });

    // Build one pine on the first buildable cell through the room, then wait for it to appear.
    const [{ cx, cy }] = buildableCells(1);
    const key = tileKey(cx, cy, "structure");
    await page.evaluate(
      ([x0, y0]) => (window as { __GAME__?: GameHook }).__GAME__?.send("build_tiles", { tool: "pine_s", x0, y0, x1: x0, y1: y0, rotation: 0 }),
      [cx, cy] as const,
    );
    await expect.poll(async () => (await tilesOf(page))[key]).toBe("pine_s");

    // Pressing the same card again unpicks it.
    await pine.click();
    await expect(page.locator("#build-panel .build-item.selected")).toHaveCount(0);

    // Closing build mode hides the panel and turns the button back to "Xây".
    await page.locator("#build-btn").click();
    await expect(page.locator("#build-panel")).toBeHidden();
    await expect(page.locator("#build-btn")).toContainText("Xây");
  } finally {
    await context.close();
  }
});

// ---------------------------------------------------------------- T3-T5: both catalogs with real touches

type Point = { x: number; y: number };
type Piece = Point & { kind: string; rotation: number };
type TouchHook = {
  room: { sessionId: string; send(type: string, payload?: unknown): void };
  state: { decorations: Iterable<Piece>; players: Map<string, { money: number }> };
  tiles(): Record<string, string>;
  tileRotations(): Record<string, number>;
  playerRender(id: string): Point | null;
  worldToScreen(x: number, y: number): Point | null;
};
type TouchWindow = { __GAME__?: TouchHook; __sent?: string[] };

const SIZES = [
  { width: 740, height: 360 },
  { width: 360, height: 800 },
];
/** A piece both catalogs sell, with artwork for the four facings. */
const KIND = "sofa_lilac";
const LABEL = "Sofa tím oải hương";

const touch = (cdp: CDPSession, type: "touchStart" | "touchMove" | "touchEnd", points: Point[]) =>
  cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map((p) => ({ ...p, id: 0 })) });

/** One finger along `path`, in small steps like a real one (the browser decides early whether it is a scroll). */
async function swipe(page: Page, cdp: CDPSession, path: Point[]) {
  await touch(cdp, "touchStart", [path[0]]);
  for (let i = 1; i < path.length; i++)
    for (let step = 1; step <= 8; step++) {
      const [a, b] = [path[i - 1], path[i]];
      await touch(cdp, "touchMove", [{ x: a.x + ((b.x - a.x) * step) / 8, y: a.y + ((b.y - a.y) * step) / 8 }]);
      await page.waitForTimeout(16);
    }
  await page.waitForTimeout(100);
  await touch(cdp, "touchEnd", []);
}

const isTurned = (page: Page) => page.evaluate(() => document.body.classList.contains("force-landscape"));
/** `p` shifted by (dx, dy) as the player sees the page (turned a quarter on an upright phone). */
const shifted = (turned: boolean, p: Point, dx: number, dy: number): Point =>
  turned ? { x: p.x - dy, y: p.y + dx } : { x: p.x + dx, y: p.y + dy };

/** A place on the 960x600 game screen (as fractions) -> client pixels, following the CSS turn. */
const canvasPoint = (page: Page, fx: number, fy: number): Promise<Point> =>
  page.evaluate(
    ([u, v]) => {
      const r = document.querySelector("#game canvas")!.getBoundingClientRect();
      return document.body.classList.contains("force-landscape")
        ? { x: r.right - v * r.width, y: r.top + u * r.height }
        : { x: r.left + u * r.width, y: r.top + v * r.height };
    },
    [fx, fy] as const,
  );

/** A world position on the bare canvas, clear of the HUD at the top and the sell zone at the bottom. */
async function onCanvas(page: Page, at: Point): Promise<Point | null> {
  // The place on the game screen, as fractions (undoes the CSS turn).
  const f = await page.evaluate(
    (w) => {
      const p = (window as TouchWindow).__GAME__!.worldToScreen(w.x, w.y)!;
      const r = document.querySelector("#game canvas")!.getBoundingClientRect();
      return document.body.classList.contains("force-landscape")
        ? { x: (p.y - r.top) / r.height, y: (r.right - p.x) / r.width }
        : { x: (p.x - r.left) / r.width, y: (p.y - r.top) / r.height };
    },
    at,
  );
  if (f.x < 0.05 || f.x > 0.95 || f.y < 0.25 || f.y > 0.75) return null;
  const p = await canvasPoint(page, f.x, f.y);
  return (await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName === "CANVAS", p)) ? p : null;
}

/** Two free places for the piece that show on the canvas, away from the player and from each other. */
async function freeSpots(page: Page, mode: Mode): Promise<Point[]> {
  const me = await page.evaluate(() => {
    const g = (window as TouchWindow).__GAME__!;
    const p = g.playerRender(g.room.sessionId)!;
    return { x: p.x, y: p.y };
  });
  const candidates: Point[] = [];
  if (mode === "build") {
    for (const { cx, cy } of buildableCells(YARD_COLS * YARD_ROWS)) {
      const r = cellRect(cx, cy);
      candidates.push({ x: r.left + BUILD_TILE / 2, y: r.top + BUILD_TILE / 2 });
    }
  } else {
    const { floor } = DECOR_ROOMS[0];
    for (let y = floor.minY + 60; y < floor.maxY - 40; y += 20)
      for (let x = floor.minX + 60; x < floor.maxX - 40; x += 20)
        if ([0, 1].every((rotation) => canPlaceDecoration(KIND, x, y, [], undefined, rotation))) candidates.push({ x, y });
  }
  const spots: Point[] = [];
  for (const c of candidates) {
    if (Math.abs(c.x - me.x) > 480 || Math.abs(c.y - me.y) > 600) continue;
    if ([me, ...spots].some((o) => Math.hypot(o.x - c.x, o.y - c.y) < 130)) continue;
    if (await onCanvas(page, c)) spots.push(c);
    if (spots.length === 2) break;
  }
  expect(spots).toHaveLength(2);
  return spots;
}

type Mode = "build" | "decorate";
const MODES: Mode[] = ["build", "decorate"];

const moneyOf = (page: Page) =>
  page.evaluate(() => {
    const g = (window as TouchWindow).__GAME__!;
    return g.state.players.get(g.room.sessionId)!.money;
  });

/** Every placed piece in one shape: yard tiles by the centre of their cell, or shop furniture. */
const placed = async (page: Page, mode: Mode): Promise<Piece[]> => {
  if (mode === "decorate")
    return page.evaluate(() =>
      Array.from((window as TouchWindow).__GAME__!.state.decorations, ({ kind, x, y, rotation }) => ({ kind, x, y, rotation })),
    );
  const { tiles, rotations } = await page.evaluate(() => {
    const g = (window as TouchWindow).__GAME__!;
    return { tiles: g.tiles(), rotations: g.tileRotations() };
  });
  return buildableCells(YARD_COLS * YARD_ROWS).flatMap(({ cx, cy }) => {
    const key = tileKey(cx, cy, "structure");
    if (!tiles[key]) return [];
    const r = cellRect(cx, cy);
    return [{ kind: tiles[key].replace("decor_", ""), x: r.left + BUILD_TILE / 2, y: r.top + BUILD_TILE / 2, rotation: rotations[key] ?? 0 }];
  });
};

/** Host a room on a phone with money, in build (yard) or decorate (shop) mode. */
async function withCatalog(browser: Browser, viewport: { width: number; height: number }, mode: Mode, body: (page: Page, cdp: CDPSession) => Promise<void>) {
  const context = await browser.newContext({ baseURL: TEST_CLIENT_URL, viewport, hasTouch: true, isMobile: true });
  const user = uniqueUser();
  try {
    const page = await context.newPage();
    // The first tap would go fullscreen and resize the page in the middle of a gesture.
    await page.addInitScript(() => {
      Element.prototype.requestFullscreen = () => Promise.reject(new Error("off in tests"));
    });
    await joinAsHost(page, user);
    await page.waitForFunction(() => {
      const g = (window as TouchWindow).__GAME__!;
      return document.querySelector<HTMLElement>("#game-loading")!.hidden && g.playerRender(g.room.sessionId) !== null;
    });
    const patch = await context.request.patch(`${SERVER}/admin/users/${encodeURIComponent(user)}/money`, { headers: AUTH, data: { set: 5000 } });
    expect(patch.status()).toBe(200);
    await expect.poll(() => moneyOf(page)).toBe(5000);
    const card = page.locator("#shift-overlay .link-btn");
    if (await card.isVisible()) await card.click();
    if (mode === "decorate") await openShopDecorate(page);
    else await page.locator("#build-btn").click();
    await expect(page.locator(panelOf(mode))).toBeVisible();
    await page.waitForTimeout(500); // the camera settles
    await body(page, await context.newCDPSession(page));
  } finally {
    await context.close();
    await rm(shopFile(user), { force: true });
    await rm(userFile(user), { force: true });
  }
}

const panelOf = (mode: Mode) => (mode === "build" ? "#build-panel" : "#decor-panel");

/** Jump to the seating group with its tab and return the middle of the piece's card. */
async function cardPoint(page: Page, mode: Mode): Promise<Point> {
  const panel = page.locator(panelOf(mode));
  await panel.locator(".catalog-tab", { hasText: "🪑" }).tap();
  const card = panel.locator(".decor-item", { hasText: LABEL }).first();
  await expect(card).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  await page.waitForTimeout(100);
  const box = (await card.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

const scrollTop = (page: Page) => page.locator(".side-panel").evaluate((el) => el.scrollTop);

for (const size of SIZES)
  for (const mode of MODES)
    test.describe(`${size.width}x${size.height} ${mode}`, () => {
      test("T3: a dragged card is placed, then the piece is moved, turned and sold", async ({ browser }) => {
        await withCatalog(browser, size, mode, async (page, cdp) => {
          const [spotA, spotB] = await freeSpots(page, mode);
          const [a, b] = [(await onCanvas(page, spotA))!, (await onCanvas(page, spotB))!];
          const from = await cardPoint(page, mode);
          const turned = await isTurned(page);
          await swipe(page, cdp, [from, shifted(turned, from, -70, 0), a]);
          await expect.poll(async () => (await placed(page, mode)).length).toBe(1);
          const [first] = await placed(page, mode);
          expect(first).toMatchObject({ kind: KIND, rotation: 0 });
          expect(Math.hypot(first.x - spotA.x, first.y - spotA.y)).toBeLessThan(30);
          expect(await moneyOf(page)).toBeLessThan(5000);

          await swipe(page, cdp, [a, b]);
          await expect.poll(async () => Math.hypot((await placed(page, mode))[0].x - spotB.x, (await placed(page, mode))[0].y - spotB.y)).toBeLessThan(30);

          // Still selected: ⟳ stays in reach although the panel is scrolled down.
          expect(await scrollTop(page)).toBeGreaterThan(0);
          await page.locator(`${panelOf(mode)} .rotate-btn`).tap();
          await expect.poll(async () => (await placed(page, mode))[0].rotation).toBe(1);

          const paid = await moneyOf(page);
          const sell = await canvasPoint(page, 0.5, (WORLD_HEIGHT - 40) / WORLD_HEIGHT);
          await swipe(page, cdp, [b, sell]);
          await expect.poll(async () => (await placed(page, mode)).length).toBe(0);
          await expect.poll(() => moneyOf(page)).toBeGreaterThan(paid);
        });
      });

      test("T4: a swipe that starts on a card scrolls the panel and places nothing", async ({ browser }) => {
        await withCatalog(browser, size, mode, async (page, cdp) => {
          const from = await cardPoint(page, mode);
          const turned = await isTurned(page);
          const before = await scrollTop(page);
          await swipe(page, cdp, [from, shifted(turned, from, 0, -120)]);
          await expect.poll(() => scrollTop(page)).toBeGreaterThan(before + 60);
          await page.waitForTimeout(500);
          expect(await placed(page, mode)).toHaveLength(0);
          expect(await moneyOf(page)).toBe(5000);
        });
      });

      test("T6: a placed piece let go over the panel stays where it was", async ({ browser }) => {
        await withCatalog(browser, size, mode, async (page, cdp) => {
          const [spotA, spotB] = await freeSpots(page, mode);
          const [a, b] = [(await onCanvas(page, spotA))!, (await onCanvas(page, spotB))!];
          const card = await cardPoint(page, mode);
          await swipe(page, cdp, [card, shifted(await isTurned(page), card, -70, 0), a]);
          await expect.poll(async () => (await placed(page, mode)).length).toBe(1);
          const before = await placed(page, mode);
          const paid = await moneyOf(page);

          await page.evaluate(() => {
            const w = window as TouchWindow;
            const { room } = w.__GAME__!;
            const send = room.send.bind(room);
            w.__sent = [];
            room.send = (type, payload) => {
              w.__sent!.push(type);
              send(type, payload);
            };
          });
          const sent = () => page.evaluate(() => (window as TouchWindow).__sent!.filter((t) => /decoration|tile/.test(t)));
          const overPanel = await page.evaluate(
            ([p, root]) => !!document.elementFromPoint(p.x, p.y)?.closest(root),
            [card, panelOf(mode)] as const,
          );
          expect(overPanel).toBe(true);
          await swipe(page, cdp, [a, b, card]);
          await page.waitForTimeout(800);
          expect({ sent: await sent(), placed: await placed(page, mode) }).toEqual({ sent: [], placed: before });
          expect(await moneyOf(page)).toBe(paid);

          // It is still there to be picked up: the same drag let go on the canvas moves it.
          await swipe(page, cdp, [a, b]);
          await expect.poll(async () => Math.hypot((await placed(page, mode))[0].x - spotB.x, (await placed(page, mode))[0].y - spotB.y)).toBeLessThan(30);

          if (mode === "decorate") return;
          // A stroke with a tool picked is dropped the same way.
          await page.locator(`${panelOf(mode)} .build-item`, { hasText: "Thông nhỏ" }).tap();
          await expect(page.locator(`${panelOf(mode)} .build-item.selected`)).toHaveCount(1);
          const asked = (await sent()).length;
          await swipe(page, cdp, [a, card]);
          await page.waitForTimeout(500);
          expect((await sent()).length).toBe(asked);
          expect(await placed(page, mode)).toHaveLength(1);
        });
      });

      test("T5: group tabs stick under the header and jump to their group, cards sit in two columns", async ({ browser }) => {
        await withCatalog(browser, size, mode, async (page) => {
          const panel = page.locator(panelOf(mode));
          const tabs = panel.locator(".catalog-tab:visible"); // a switched-off event's tab is hidden
          const count = await tabs.count();
          expect(count).toBeGreaterThan(8);
          for (const i of [count - 1, 2, Math.floor(count / 2)]) {
            await tabs.nth(i).tap();
            await page.waitForTimeout(150);
            await expect(panel.locator(".catalog-tab.active")).toHaveCount(1);
            await expect(tabs.nth(i)).toHaveClass(/active/);
            const at = await page.evaluate(
              ([root, title]) => {
                const turnedPage = document.body.classList.contains("force-landscape");
                const span = (el: Element) => {
                  const r = el.getBoundingClientRect();
                  return turnedPage ? { top: innerWidth - r.right, bottom: innerWidth - r.left } : { top: r.top, bottom: r.bottom };
                };
                const group = [...document.querySelectorAll(`${root} .build-group, ${root} summary`)].find((el) => el.textContent!.startsWith(title))!;
                return {
                  header: span(document.querySelector(".panel-header")!),
                  bar: span(document.querySelector(`${root} .catalog-bar`)!),
                  group: span(group),
                  panel: span(document.querySelector(".side-panel")!),
                };
              },
              [panelOf(mode), (await tabs.nth(i).getAttribute("title"))!] as const,
            );
            expect(Math.abs(at.bar.top - at.header.bottom)).toBeLessThanOrEqual(1);
            expect(at.group.top).toBeGreaterThanOrEqual(at.bar.bottom - 1);
            expect(at.group.bottom).toBeLessThanOrEqual(at.panel.bottom);
          }
          await cardPoint(page, mode);
          const columns = await panel.locator(".decor-item:visible").evaluateAll((els) => new Set(els.map((el) => (el as HTMLElement).offsetLeft)).size);
          expect(columns).toBe(2);
          await page.screenshot({ path: `.agents/screenshots/catalog-${mode}-${size.width}x${size.height}.png` });
        });
      });
    });

test.describe("event tabs", () => {
  let dataDir = "";
  let server: OwnServer | undefined;
  let client: OwnServer | undefined;

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    dataDir = await mkdtemp(path.join(tmpdir(), "boba-build-tabs-"));
    server = await startOwnServer(dataDir);
    client = await startOwnClient(server.url);
  });
  test.afterAll(async () => {
    await client?.stop();
    await server?.stop();
    await rm(dataDir, { recursive: true, force: true });
  });

  test("T7: the build panel on a phone shows the tab of the running event only", async ({ browser, request }) => {
    /** Switching one event on switches the other off. No gifts: their popups would cover the buttons. */
    const switchOn = async (id: "noel" | "tet") => {
      const res = await request.put(`${server!.url}/admin/events/${id}`, {
        headers: { Authorization: `Bearer ${OWN_ADMIN_TOKEN}` },
        data: { enabled: true, furniture: true, giftBoxes: false, gift: { enabled: false } },
      });
      expect(res.status()).toBe(200);
    };
    await switchOn("noel");

    const context = await browser.newContext({ ...devices["iPhone 13"], deviceScaleFactor: 1, baseURL: client!.url });
    try {
      const page = await context.newPage();
      await joinAsHost(page, uniqueUser());
      await page.locator("#build-btn").click();
      const panel = page.locator("#build-panel");
      await expect(panel).toBeVisible();

      const tabs = { noel: "🎄 Noel", tet: "🧧 Tết" };
      for (const [on, off] of [["noel", "tet"], ["tet", "noel"]] as const) {
        await switchOn(on);
        const tab = panel.locator(`.catalog-tab[title^="${tabs[on]}"]`);
        await expect(tab).toBeVisible();
        await expect(panel.locator(`.catalog-tab[title^="${tabs[off]}"]`)).toBeHidden();
        await tab.tap();
        await expect(tab).toHaveClass(/active/);
        await expect(panel.locator(".build-group", { hasText: tabs[on] })).toBeInViewport();
        await expect(panel.locator(".build-group", { hasText: tabs[off] })).toBeHidden();
        // Every other tab still belongs to a group that is on screen.
        for (const title of await panel.locator(".catalog-tab:visible").evaluateAll((els) => els.map((el) => el.getAttribute("title")!)))
          await expect(panel.locator(".build-group", { hasText: title })).toBeVisible();
      }
    } finally {
      await context.close();
    }
  });
});
