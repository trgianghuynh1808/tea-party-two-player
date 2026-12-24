import { rm } from "node:fs/promises";
import { expect, test, type Browser, type CDPSession, type Page } from "@playwright/test";
import { DECOR_ROOMS, WORLD_HEIGHT, WORLD_WIDTH, canPlaceDecoration, getDecorationDef } from "@boba/shared";
import { joinAsHost, openShopDecorate, shopFile, userFile } from "./helpers";
import { TEST_CLIENT_URL, TEST_SERVER_URL } from "./ports";

/**
 * One tap gives one command on phones, held sideways (740x360) and upright (360x800, page turned with CSS):
 * - T1: a tap on a DOM button above the action button, or inside the modal, never sends `interact`.
 * - T2: a tap on the action button sends exactly one `interact`.
 * - T3: the joystick and the action button work together with two fingers.
 * - T4: lifting the joystick finger outside the canvas stops the player.
 * - T5: a touch drag from the decorate catalog onto the canvas still places the piece.
 */

const AUTH = { Authorization: "Bearer test-admin-token" };
const SIZES = [
  { width: 740, height: 360 },
  { width: 360, height: 800 },
];
/** Centre of the action button in the 960x600 world (TouchControls: radius 52, margins 28 / 56). */
const ACTION = { x: WORLD_WIDTH - 80, y: WORLD_HEIGHT - 108 };
/** Where the joystick thumb lands: left half, clear of the DOM panels. */
const STICK = { x: 200, y: 330 };
/** A floor piece for the palette drag. */
const KIND = "plant";

type Point = { x: number; y: number };
type Finger = Point & { id: number };
type Hook = {
  room: { sessionId: string; send(type: string, payload?: unknown): void };
  state: { decorations: Iterable<{ kind: string }> };
  playerRender(id: string): Point | null;
  worldToScreen(x: number, y: number): Point | null;
};
type TestWindow = { __GAME__?: Hook; __sent?: string[]; __domClicks?: number };

let userSeq = 0;
const uniqueUser = () => `mt-${Date.now().toString(36)}-${userSeq++}`;

/** A point of the 960x600 screen -> client pixels, following the CSS turn on an upright phone. */
const canvasPoint = (page: Page, at: Point): Promise<Point> =>
  page.evaluate(
    ([fx, fy]) => {
      const r = document.querySelector("#game canvas")!.getBoundingClientRect();
      return document.body.classList.contains("force-landscape")
        ? { x: r.right - fy * r.width, y: r.top + fx * r.height }
        : { x: r.left + fx * r.width, y: r.top + fy * r.height };
    },
    [at.x / WORLD_WIDTH, at.y / WORLD_HEIGHT] as const,
  );

const isCanvasAt = (page: Page, p: Point) =>
  page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName === "CANVAS", p);

/** `touchEnd` lifts the listed fingers, or all of them for an empty list. */
const touch = (cdp: CDPSession, type: "touchStart" | "touchMove" | "touchEnd", fingers: Finger[]) =>
  cdp.send("Input.dispatchTouchEvent", { type, touchPoints: fingers });

async function tap(page: Page, cdp: CDPSession, p: Point) {
  await touch(cdp, "touchStart", [{ ...p, id: 0 }]);
  await page.waitForTimeout(60);
  await touch(cdp, "touchEnd", []);
  await page.waitForTimeout(300); // several frames: a queued action would have been sent by now
}

const interacts = (page: Page) =>
  page.evaluate(() => (window as TestWindow).__sent!.filter((t) => t === "interact").length);

const playerAt = (page: Page) =>
  page.evaluate(() => {
    const g = (window as TestWindow).__GAME__!;
    const p = g.playerRender(g.room.sessionId)!;
    return { x: p.x, y: p.y };
  });
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Run `body` on a phone that hosts a room, with every sent message type recorded in `__sent`. */
async function onPhone(
  browser: Browser,
  viewport: { width: number; height: number },
  body: (page: Page, cdp: CDPSession, user: string) => Promise<void>,
) {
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
      const g = (window as TestWindow).__GAME__!;
      return document.querySelector<HTMLElement>("#game-loading")!.hidden && g.playerRender(g.room.sessionId) !== null;
    });
    // The shift card covers the canvas until it is put away.
    await page.locator("#shift-overlay .link-btn").click();
    await expect(page.locator("#shift-overlay")).toHaveClass(/collapsed/);
    await expect(page.locator("body.force-landscape")).toHaveCount(viewport.height > viewport.width ? 1 : 0);
    await page.evaluate(() => {
      const w = window as TestWindow;
      const room = w.__GAME__!.room;
      const send = room.send.bind(room);
      w.__sent = [];
      room.send = (type, payload) => {
        w.__sent!.push(type);
        send(type, payload);
      };
    });
    await body(page, await context.newCDPSession(page), user);
  } finally {
    await context.close();
    await rm(shopFile(user), { force: true });
    await rm(userFile(user), { force: true });
  }
}

for (const size of SIZES) {
  test.describe(`${size.width}x${size.height}`, () => {
    test("T1: taps on DOM above the action button and in the modal send no interact", async ({ browser }) => {
      await onPhone(browser, size, async (page, cdp) => {
        const action = await canvasPoint(page, ACTION);

        // A button of our own, so the case doesn't depend on which buttons the layout puts there.
        await page.evaluate(({ x, y }) => {
          const b = document.createElement("button");
          b.id = "overlap-btn";
          b.style.cssText = `position:fixed;z-index:9999;width:40px;height:40px;left:${x - 20}px;top:${y - 20}px`;
          b.addEventListener("click", () => ((window as TestWindow).__domClicks = ((window as TestWindow).__domClicks ?? 0) + 1));
          document.documentElement.append(b); // outside the turned body: client pixels
        }, action);
        await tap(page, cdp, action);
        expect(await page.evaluate(() => (window as TestWindow).__domClicks)).toBe(1);
        expect(await interacts(page)).toBe(0);
        await page.evaluate(() => document.querySelector("#overlap-btn")!.remove());

        await page.locator("#profile-button").click();
        await expect(page.locator("#modal")).toBeVisible();
        expect(await isCanvasAt(page, action)).toBe(false);
        await tap(page, cdp, action);
        expect(await interacts(page)).toBe(0);
      });
    });

    test("T2: a tap on the action button sends exactly one interact", async ({ browser }) => {
      await onPhone(browser, size, async (page, cdp) => {
        const action = await canvasPoint(page, ACTION);
        expect(await isCanvasAt(page, action)).toBe(true);
        await tap(page, cdp, action);
        expect(await interacts(page)).toBe(1);
      });
    });

    test("T3: holding the joystick and tapping the action button walks and interacts", async ({ browser }) => {
      await onPhone(browser, size, async (page, cdp) => {
        const start = { ...(await canvasPoint(page, STICK)), id: 0 };
        const left = { ...(await canvasPoint(page, { x: STICK.x - 60, y: STICK.y })), id: 0 };
        const action = { ...(await canvasPoint(page, ACTION)), id: 1 };
        expect(await isCanvasAt(page, start)).toBe(true);
        const before = await playerAt(page);
        await touch(cdp, "touchStart", [start]);
        await touch(cdp, "touchMove", [left]);
        await expect.poll(async () => distance(await playerAt(page), before)).toBeGreaterThan(10);

        await touch(cdp, "touchStart", [left, action]);
        await page.waitForTimeout(60);
        await touch(cdp, "touchEnd", [action]); // the action finger lifts, the thumb stays
        await expect.poll(() => interacts(page)).toBe(1);
        const afterTap = await playerAt(page);
        await expect.poll(async () => distance(await playerAt(page), afterTap)).toBeGreaterThan(10);
        await touch(cdp, "touchEnd", []);
        expect(await interacts(page)).toBe(1);
      });
    });

    test("T4: lifting the joystick finger outside the canvas stops the player", async ({ browser }) => {
      await onPhone(browser, size, async (page, cdp) => {
        const start = { ...(await canvasPoint(page, STICK)), id: 0 };
        const left = { ...(await canvasPoint(page, { x: STICK.x - 60, y: STICK.y })), id: 0 };
        const outside = { ...(await canvasPoint(page, { x: -60, y: STICK.y })), id: 0 };
        expect(await isCanvasAt(page, start)).toBe(true);
        expect(await isCanvasAt(page, outside)).toBe(false);
        const before = await playerAt(page);
        await touch(cdp, "touchStart", [start]);
        await touch(cdp, "touchMove", [left]);
        await expect.poll(async () => distance(await playerAt(page), before)).toBeGreaterThan(10);
        await touch(cdp, "touchMove", [outside]);
        await touch(cdp, "touchEnd", []);
        await page.waitForTimeout(200);
        const stopped = await playerAt(page);
        await page.waitForTimeout(500);
        expect(distance(await playerAt(page), stopped)).toBeLessThan(1);
      });
    });

    test("T5: dragging a card from the decorate catalog onto the canvas still places it", async ({ browser, request }) => {
      await onPhone(browser, size, async (page, cdp, user) => {
        const patch = await request.patch(`${TEST_SERVER_URL}/admin/users/${encodeURIComponent(user)}/money`, {
          headers: AUTH,
          data: { set: 500 },
        });
        expect(patch.status()).toBe(200);
        await openShopDecorate(page);
        await page.evaluate(() =>
          document.querySelectorAll<HTMLDetailsElement>("#decor-panel details.decor-section").forEach((d) => (d.open = true)),
        );
        const card = page.locator("#decor-panel .decor-item", { hasText: getDecorationDef(KIND)!.label }).first();
        await expect(card).not.toHaveClass(/disabled/);
        await card.scrollIntoViewIfNeeded();
        const box = (await card.boundingBox())!;
        const from = { x: box.x + box.width / 2, y: box.y + box.height / 2, id: 0 };

        // A free spot of the shop floor that shows on the bare canvas.
        const { floor } = DECOR_ROOMS[0];
        let to: Point | undefined;
        for (let y = floor.minY + 40; y < floor.maxY && !to; y += 20)
          for (let x = floor.minX + 40; x < floor.maxX && !to; x += 20) {
            if (!canPlaceDecoration(KIND, x, y, [])) continue;
            const at = await page.evaluate(([wx, wy]) => (window as TestWindow).__GAME__!.worldToScreen(wx, wy), [x, y] as const);
            if (at && (await isCanvasAt(page, at))) to = at;
          }
        expect(to).toBeDefined();
        await touch(cdp, "touchStart", [from]);
        await touch(cdp, "touchMove", [{ ...to!, id: 0 }]);
        await page.waitForTimeout(100);
        await touch(cdp, "touchEnd", []);
        await expect
          .poll(() => page.evaluate(() => Array.from((window as TestWindow).__GAME__!.state.decorations, (d) => d.kind)))
          .toContain(KIND);
        expect(await interacts(page)).toBe(0);
      });
    });
  });
}
