import { rm } from "node:fs/promises";
import { expect, test, type Browser, type CDPSession, type Page } from "@playwright/test";
import { ALL_STATIONS, RESTAURANT_ENTRY_SPAWN, SHOP_ENTRY_SPAWN, WORLD_HEIGHT, WORLD_WIDTH } from "@boba/shared";
import { joinAsHost, shopFile, userFile } from "./helpers";
import { TEST_CLIENT_URL } from "./ports";

/**
 * Canvas size and canvas text on phones:
 * - T1: turning the phone 800x360 <-> 360x800 twice in game: the canvas fills its area within 1 s, touches stay exact.
 * - T2: action button >= 56 px, its text >= 14 px, station labels >= 11 px, never on top of each other nor condensed
 *   below 80% (also with the page turned).
 * - T4: playerScreenPoint / worldToScreen give the pixel the finger has to touch, upright and turned.
 * - T3: the Full button of the ☰ menu enters, leaves and enters fullscreen again.
 */

const LANDSCAPE = { width: 800, height: 360 };
const PORTRAIT = { width: 360, height: 800 };

type Point = { x: number; y: number };
type Label = { id: string; text: string; fontSize: number; squeeze: number; left: number; right: number; top: number; bottom: number };
type Button = Point & { radius: number; text: string; fontSize: number; width: number; height: number };
type Hook = {
  room: { sessionId: string; send(type: string, payload?: unknown): void };
  send(type: string, payload?: unknown): void;
  playerRender(id: string): Point | null;
  playerScreenPoint(id: string): Point | null;
  worldToScreen(x: number, y: number): Point | null;
  /** Added by ShopScene: canvas texts as drawn, in world px, and the scale they were sized for. */
  canvasUi(): { scale: number; button: Button; labels: Label[] };
};
type TestWindow = { __GAME__?: Hook; __sent?: string[] };

let userSeq = 0;
const uniqueUser = () => `mr-${Date.now().toString(36)}-${userSeq++}`;

const ui = (page: Page) => page.evaluate(() => (window as TestWindow).__GAME__!.canvasUi());
const interacts = (page: Page) => page.evaluate(() => (window as TestWindow).__sent!.filter((t) => t === "interact").length);
const playerAt = (page: Page) =>
  page.evaluate(() => {
    const g = (window as TestWindow).__GAME__!;
    const p = g.playerRender(g.room.sessionId)!;
    return { x: p.x, y: p.y };
  });

/** Canvas and its area in upright layout px, and CSS px per world px. */
const canvasFit = (page: Page) =>
  page.evaluate((w) => {
    const turned = document.body.classList.contains("force-landscape");
    const size = (sel: string) => {
      const r = document.querySelector(sel)!.getBoundingClientRect();
      return turned ? { w: r.height, h: r.width } : { w: r.width, h: r.height };
    };
    const canvas = size("#game canvas");
    const area = size("#game");
    return { turned, canvas, area, scale: canvas.w / w, fill: Math.max(canvas.w / area.w, canvas.h / area.h) };
  }, WORLD_WIDTH);

/** A point of the 960x600 canvas -> client pixels (follows the CSS turn). */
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

const touch = (cdp: CDPSession, type: "touchStart" | "touchMove" | "touchEnd", at?: Point) =>
  cdp.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [{ ...at, id: 0 }] : [] });

async function tapCanvas(page: Page, cdp: CDPSession, at: Point) {
  await touch(cdp, "touchStart", await canvasPoint(page, at));
  await page.waitForTimeout(60);
  await touch(cdp, "touchEnd");
  await page.waitForTimeout(300); // several frames: a queued action would have been sent by now
}

async function warp(page: Page, to: Point) {
  await page.evaluate((p) => (window as TestWindow).__GAME__!.send("debug_warp", p), to);
  await expect.poll(async () => Math.hypot((await playerAt(page)).x - to.x, (await playerAt(page)).y - to.y)).toBeLessThan(60);
  await page.waitForTimeout(300);
}

/** Host a room on a phone, shift card put away, message types recorded in `__sent`. */
async function onPhone(
  browser: Browser,
  viewport: { width: number; height: number },
  body: (page: Page, cdp: CDPSession) => Promise<void>,
  realFullscreen = false,
) {
  const context = await browser.newContext({ baseURL: TEST_CLIENT_URL, viewport, hasTouch: true, isMobile: true });
  const user = uniqueUser();
  try {
    const page = await context.newPage();
    if (!realFullscreen) {
      await page.addInitScript(() => {
        Element.prototype.requestFullscreen = () => Promise.reject(new Error("off in tests"));
      });
    }
    await joinAsHost(page, user);
    await page.waitForFunction(() => {
      const g = (window as TestWindow).__GAME__!;
      return document.querySelector<HTMLElement>("#game-loading")!.hidden && g.playerRender(g.room.sessionId) !== null;
    });
    await page.locator("#shift-overlay .link-btn").click();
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
    await body(page, await context.newCDPSession(page));
  } finally {
    await context.close();
    await rm(shopFile(user), { force: true });
    await rm(userFile(user), { force: true });
  }
}

test("T1: turning the phone twice keeps the canvas full size and touches exact", async ({ browser }) => {
  test.setTimeout(90_000);
  await onPhone(browser, LANDSCAPE, async (page, cdp) => {
    for (const [i, size] of [PORTRAIT, LANDSCAPE, PORTRAIT, LANDSCAPE].entries()) {
      await page.setViewportSize(size);
      const turned = size === PORTRAIT;
      await expect
        .poll(
          async () => {
            const f = await canvasFit(page);
            return f.turned === turned && f.fill > 0.98 && f.fill < 1.01 && Math.abs((await ui(page)).scale / f.scale - 1) < 0.02;
          },
          { timeout: 1000, intervals: [50] },
        )
        .toBe(true);
      if (i < 2) await page.screenshot({ path: `.agents/screenshots/t4-turn-${size.width}x${size.height}.png` });

      // Just inside the button's edge counts, just outside doesn't: the touch lands where the finger is.
      const { button } = await ui(page);
      const before = await interacts(page);
      await tapCanvas(page, cdp, { x: button.x - button.radius + 8, y: button.y });
      expect(await interacts(page)).toBe(before + 1);
      await tapCanvas(page, cdp, { x: button.x - button.radius - 12, y: button.y });
      expect(await interacts(page)).toBe(before + 1);

      // The joystick pushed to the right / left walks that way.
      const from = await playerAt(page);
      const side = i % 2 ? -60 : 60;
      await touch(cdp, "touchStart", await canvasPoint(page, { x: 200, y: 330 }));
      await touch(cdp, "touchMove", await canvasPoint(page, { x: 200 + side, y: 330 }));
      await expect.poll(async () => ((await playerAt(page)).x - from.x) * Math.sign(side)).toBeGreaterThan(15);
      await touch(cdp, "touchEnd");
      expect(Math.abs((await playerAt(page)).y - from.y)).toBeLessThan(3);
    }
  });
});

test("T4: the test hook's screen points match what is drawn, also with the page turned", async ({ browser }) => {
  await onPhone(browser, LANDSCAPE, async (page) => {
    // The shop never scrolls: its world is the 960x600 canvas itself.
    await warp(page, SHOP_ENTRY_SPAWN);
    for (const size of [LANDSCAPE, PORTRAIT]) {
      await page.setViewportSize(size);
      await expect.poll(async () => (await canvasFit(page)).turned).toBe(size === PORTRAIT);
      await expect.poll(async () => (await canvasFit(page)).fill).toBeGreaterThan(0.98);
      for (const at of [{ x: 100, y: 100 }, { x: 860, y: 500 }]) {
        const want = await canvasPoint(page, at);
        const got = await page.evaluate((p) => (window as TestWindow).__GAME__!.worldToScreen(p.x, p.y)!, at);
        expect(Math.hypot(got.x - want.x, got.y - want.y)).toBeLessThan(1);
      }
      const { feet, body } = await page.evaluate(() => {
        const g = (window as TestWindow).__GAME__!;
        const p = g.playerRender(g.room.sessionId)!;
        return { feet: { x: p.x, y: p.y }, body: g.playerScreenPoint(g.room.sessionId)! };
      });
      const near = await canvasPoint(page, feet);
      const { scale } = await canvasFit(page);
      expect(Math.hypot(body.x - near.x, body.y - near.y)).toBeLessThan(60 * scale);
      expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName, body)).toBe("CANVAS");
    }
  });
});

for (const size of [
  { width: 640, height: 360 },
  { width: 740, height: 360 },
  PORTRAIT,
]) {
  test(`T2: canvas text and action button are big enough at ${size.width}x${size.height}`, async ({ browser }) => {
    test.setTimeout(90_000);
    await onPhone(browser, size, async (page) => {
      const { scale } = await canvasFit(page);
      await warp(page, SHOP_ENTRY_SPAWN);
      await page.screenshot({ path: `.agents/screenshots/t4-${size.width}x${size.height}-shop.png` });

      const { labels } = await ui(page);
      expect(labels.length).toBeGreaterThan(20);
      for (const l of labels) expect(l.fontSize * scale, l.text).toBeGreaterThanOrEqual(11);
      expect(labels.filter((l) => l.squeeze < 0.8).map((l) => `${l.id} "${l.text}" ${l.squeeze}`)).toEqual([]);
      const overlaps = labels.flatMap((a, i) =>
        labels
          .slice(i + 1)
          .filter((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
          .map((b) => `${a.text} x ${b.text}`),
      );
      expect(overlaps).toEqual([]);

      // The button keeps its text inside, also for long actions ("Lấy Rau xà lách").
      await page.evaluate(() => (window as TestWindow).__GAME__!.send("start_shift", { venue: "restaurant" }));
      await warp(page, RESTAURANT_ENTRY_SPAWN);
      const texts = new Set<string>();
      await page.screenshot({ path: `.agents/screenshots/t4-${size.width}x${size.height}-restaurant.png` });
      for (const id of ["r_crate_lettuce", "r_crate_tomato", "r_shelf_plate"]) {
        const s = ALL_STATIONS.find((d) => d.id === id)!;
        await warp(page, { x: s.x, y: s.y + (s.y < 300 ? 60 : -60) });
        await expect.poll(async () => (await ui(page)).button.text, { message: id }).toMatch(/^Lấy/);
        const { button } = await ui(page);
        texts.add(button.text);
        expect(button.radius * 2 * scale).toBeGreaterThanOrEqual(56);
        expect(button.fontSize * scale).toBeGreaterThanOrEqual(14);
        expect(Math.max(button.width, button.height)).toBeLessThanOrEqual(button.radius * 2);
        expect(button.x + button.radius).toBeLessThanOrEqual(WORLD_WIDTH);
        expect(button.y + button.radius).toBeLessThanOrEqual(WORLD_HEIGHT);
        await page.screenshot({ path: `.agents/screenshots/t4-${size.width}x${size.height}-${id}.png` });
      }
      expect(texts.size).toBeGreaterThan(0);
    });
  });
}

test("T3: the Full button enters, leaves and enters fullscreen again", async ({ browser }) => {
  await onPhone(
    browser,
    LANDSCAPE,
    async (page) => {
      const isFull = () => page.evaluate(() => !!document.fullscreenElement);
      const tapFull = async () => {
        if (!(await page.locator("#fullscreen-btn").isVisible())) await page.locator("#menu-btn").tap();
        await page.locator("#fullscreen-btn").tap();
      };
      // The very first tap in the lobby already went fullscreen.
      await expect.poll(isFull).toBe(true);
      await tapFull();
      await expect.poll(isFull).toBe(false);
      await tapFull();
      await expect.poll(isFull).toBe(true);
      // Left with the phone's own back gesture instead of the button.
      await page.evaluate(() => document.exitFullscreen());
      await expect.poll(isFull).toBe(false);
      await tapFull();
      await expect.poll(isFull).toBe(true);
      await expect.poll(async () => (await canvasFit(page)).fill).toBeGreaterThan(0.98);
    },
    true,
  );
});
