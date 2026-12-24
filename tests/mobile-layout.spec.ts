import { rm } from "node:fs/promises";
import { expect, test, type Browser, type CDPSession, type Page } from "@playwright/test";
import { FARM_ENTRY_SPAWN, POND_ENTRY_SPAWN, RESTAURANT_ENTRY_SPAWN, SHOP_ENTRY_SPAWN, WORLD_HEIGHT, WORLD_WIDTH, YARD_SPAWN, stationsAt } from "@boba/shared";
import { joinAsHost, shopFile, userFile } from "./helpers";
import { TEST_CLIENT_URL } from "./ports";

/**
 * Compact HUD on phones (640x360, 740x304, 915x412 and 360x800 turned with CSS), two players side by side, with a
 * character that has all seven action buttons:
 * - T1: header row, ☰ menu, action grid + stop button, shift and results cards inside the screen, leaving.
 * - T2 / T3: during a tea shop / restaurant shift nothing in the DOM covers a station, the action button or the joystick.
 * - T4: the "Sẵn sàng mở quán?" card never shows in the garden, also after a reload, phone and 1280x800.
 */

const SIZES = [
  { width: 640, height: 360 },
  { width: 740, height: 304 },
  { width: 915, height: 412 },
  { width: 360, height: 800 },
];
/** Action button of the canvas (TouchControls), in the 960x600 screen: radius 52, up to 61 where the canvas is small. */
const ACTION = { x: WORLD_WIDTH - 80, y: WORLD_HEIGHT - 108, radius: 61 };
/** Canvas money: starts at x 16, this leaves room for "💰 $123456". */
const MONEY = { left: 16, top: 12, right: 150, bottom: 38 };

type Point = { x: number; y: number };
type Box = { left: number; top: number; right: number; bottom: number };
type Hook = {
  room: { roomId: string; sessionId: string };
  state: { phase: string; players: Map<string, { money: number; shiftShare: number }> };
  send(type: string, payload?: unknown): void;
  playerRender(id: string): Point | null;
  worldToScreen(x: number, y: number): Point | null;
};
type TestWindow = { __GAME__?: Hook; __full?: number };

let userSeq = 0;
const uniqueUser = () => `ml-${Date.now().toString(36)}-${userSeq++}`;
const cleanUp = async (user: string) => {
  await rm(shopFile(user), { force: true });
  await rm(userFile(user), { force: true });
};

const send = (page: Page, type: string, payload?: unknown) =>
  page.evaluate(([t, p]) => (window as TestWindow).__GAME__!.send(t as string, p), [type, payload] as const);

const ready = (page: Page) =>
  page.waitForFunction(() => {
    const g = (window as TestWindow).__GAME__;
    return !!g && document.querySelector<HTMLElement>("#game-loading")!.hidden && g.playerRender(g.room.sessionId) !== null;
  });

const playerAt = (page: Page) =>
  page.evaluate(() => {
    const g = (window as TestWindow).__GAME__!;
    const p = g.playerRender(g.room.sessionId)!;
    return { x: p.x, y: p.y };
  });

async function warp(page: Page, to: Point) {
  await send(page, "debug_warp", to);
  await expect.poll(async () => Math.hypot((await playerAt(page)).x - to.x, (await playerAt(page)).y - to.y)).toBeLessThan(60);
  await page.waitForTimeout(300);
}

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

/** A world position -> the 960x600 canvas (undoes the CSS turn). */
const onCanvas = (page: Page, at: Point): Promise<Point> =>
  page.evaluate(
    ([x, y, w]) => {
      const r = document.querySelector("#game canvas")!.getBoundingClientRect();
      const p = (window as TestWindow).__GAME__!.worldToScreen(x, y)!;
      return document.body.classList.contains("force-landscape")
        ? { x: ((p.y - r.top) * w) / r.height, y: ((r.right - p.x) * w) / r.height }
        : { x: ((p.x - r.left) * w) / r.width, y: ((p.y - r.top) * w) / r.width };
    },
    [at.x, at.y, WORLD_WIDTH] as const,
  );

/** What a finger would hit there: "CANVAS", or the id/class of the element in the way. */
const hitAt = (page: Page, p: Point) =>
  page.evaluate(({ x, y }) => {
    const e = document.elementFromPoint(x, y);
    return e?.tagName === "CANVAS" ? "CANVAS" : `${e?.tagName}#${e?.id}.${e?.className}`;
  }, p);

/** An element's box in 960x600 canvas units, upright whatever the page turn. */
const boxOf = (page: Page, selector: string): Promise<Box> =>
  page.evaluate(
    ([sel, w, h]) => {
      const c = document.querySelector("#game canvas")!.getBoundingClientRect();
      const r = document.querySelector(sel)!.getBoundingClientRect();
      if (!document.body.classList.contains("force-landscape")) {
        const k = w / c.width;
        return { left: (r.left - c.left) * k, right: (r.right - c.left) * k, top: (r.top - c.top) * k, bottom: (r.bottom - c.top) * k };
      }
      const k = h / c.width;
      return { left: (r.top - c.top) * k, right: (r.bottom - c.top) * k, top: (c.right - r.right) * k, bottom: (c.right - r.left) * k };
    },
    [selector, WORLD_WIDTH, WORLD_HEIGHT] as const,
  );
const overlap = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** The element (all matches) lies fully on screen and is what a tap on its middle hits. */
async function expectReachable(page: Page, selector: string) {
  const bad = await page.evaluate((sel) => {
    const all = [...document.querySelectorAll<HTMLElement>(sel)];
    if (!all.length) return ["no match"];
    return all.flatMap((el) => {
      const r = el.getBoundingClientRect();
      const inside = r.width > 0 && r.left >= -0.5 && r.top >= -0.5 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5;
      const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
      return inside && hit && el.contains(hit) ? [] : [`${el.id || el.className} ${JSON.stringify(r)} hit ${hit?.id || hit?.className}`];
    });
  }, selector);
  expect(bad, selector).toEqual([]);
}

async function pickCharacter(page: Page, user: string, tab: "female" | "male", name: string) {
  await page.locator("#username-input").fill(user);
  await page.locator("#name-form button[type=submit]").click();
  await page.locator("#character-step").waitFor();
  await page.locator(`[data-gender="${tab}"]`).click();
  await page.locator("#char-picker .char-option", { hasText: name }).click();
  await page.locator("#confirm-character-btn").click();
}

/** Host on a phone (Cô bé dơi: all seven actions) and a guest (Cậu bé pha thuốc) in the same room. */
async function twoPlayers(browser: Browser, viewport: { width: number; height: number }, body: (host: Page, guest: Page, cdp: CDPSession) => Promise<void>) {
  const phone = await browser.newContext({ baseURL: TEST_CLIENT_URL, viewport, hasTouch: true, isMobile: true });
  const other = await browser.newContext({ baseURL: TEST_CLIENT_URL });
  const users = [uniqueUser(), uniqueUser()];
  try {
    const host = await phone.newPage();
    // Fullscreen would resize the page: count the requests instead.
    await host.addInitScript(() => {
      Element.prototype.requestFullscreen = () => {
        (window as TestWindow).__full = ((window as TestWindow).__full ?? 0) + 1;
        return Promise.reject(new Error("off in tests"));
      };
    });
    await host.goto("/?test=1");
    await pickCharacter(host, users[0], "female", "Cô bé dơi");
    await host.locator("#create-btn").click();
    await ready(host);
    const roomId = await host.evaluate(() => (window as TestWindow).__GAME__!.room.roomId);
    const guest = await other.newPage();
    await guest.goto(`/?test=1&room=${encodeURIComponent(roomId)}`);
    await pickCharacter(guest, users[1], "male", "Cậu bé pha thuốc"); // then joins straight from the link
    await ready(guest);
    await expect(host.locator("#player-count")).toHaveText("2/2");
    await body(host, guest, await phone.newCDPSession(host));
  } finally {
    await phone.close();
    await other.close();
    for (const u of users) await cleanUp(u);
  }
}

/** Players next to each other, `at` for the host. */
async function sideBySide(host: Page, guest: Page, at: Point) {
  await warp(host, at);
  await warp(guest, { x: at.x + 40, y: at.y });
}

for (const size of SIZES) {
  const tag = `${size.width}x${size.height}`;
  test.describe(tag, () => {
    test("T1: menu, action grid, stop button, shift and results cards", async ({ browser }) => {
      test.setTimeout(300_000);
      await twoPlayers(browser, size, async (host, guest) => {
        // Shift card: above the HUD, every button on screen.
        const card = "#shift-overlay .shift-card";
        await expect(host.locator(card)).toBeVisible();
        await expectReachable(host, `${card} .venue-pick, ${card} .link-btn`);
        await expect(host.locator(`${card} .long`).first()).toBeHidden();
        await host.screenshot({ path: `.agents/screenshots/t2-${tag}-start.png` });
        await host.locator(`${card} .link-btn`).tap();
        await expect(host.locator(card)).toHaveCount(0);

        // Header: four buttons in one row, 40px at least; ☀️ opens and closes the card.
        await expectReachable(host, "#menu-btn, #build-btn, #shift-btn");
        const sizes = await host.evaluate(() =>
          ["menu-btn", "build-btn", "emote-btn", "shift-btn"].map((id) => {
            const el = document.getElementById(id)!;
            return { w: el.offsetWidth, h: el.offsetHeight, top: el.offsetTop, left: el.offsetLeft, fits: el.scrollWidth <= el.clientWidth };
          }),
        );
        for (const [i, s] of sizes.entries()) {
          expect(Math.min(s.w, s.h)).toBeGreaterThanOrEqual(40);
          expect(s.fits).toBe(true);
          expect(s.top).toBe(sizes[0].top);
          if (i) expect(s.left).toBeGreaterThan(sizes[i - 1].left);
        }
        await host.locator("#shift-btn").tap();
        await expectReachable(host, `${card} .venue-pick`);
        await host.locator("#shift-btn").tap();
        await expect(host.locator(card)).toHaveCount(0);

        // ☰: invite opens its modal, full asks for fullscreen; a tap elsewhere closes the menu.
        await host.locator("#menu-btn").tap();
        await expectReachable(host, "#invite-btn, #fullscreen-btn, #leave-btn, #room-title");
        await host.screenshot({ path: `.agents/screenshots/t2-${tag}-menu.png` });
        await host.locator("#invite-btn").tap();
        await expect(host.locator("#modal-title")).toContainText("Mời");
        await expect(host.locator("#invite-btn")).toBeHidden();
        await host.locator("#modal-close").tap();
        await host.locator("#menu-btn").tap();
        const asked = await host.evaluate(() => (window as TestWindow).__full ?? 0);
        await host.locator("#fullscreen-btn").tap();
        expect(await host.evaluate(() => (window as TestWindow).__full ?? 0)).toBe(asked + 1);

        // Pair actions only show with the partner close.
        await warp(host, SHOP_ENTRY_SPAWN);
        await warp(guest, YARD_SPAWN);
        await host.locator("#emote-btn").tap();
        await expect(host.locator("#action-bar .action-btn:visible")).toHaveCount(3);
        await host.locator("#emote-btn").tap();
        await expect(host.locator("#action-bar")).toBeHidden();
        await sideBySide(host, guest, { x: 420, y: 470 });

        const action = {
          left: ACTION.x - ACTION.radius,
          right: ACTION.x + ACTION.radius,
          top: ACTION.y - ACTION.radius,
          bottom: ACTION.y + ACTION.radius,
        };
        for (const name of ["dance", "tantrum", "sleep", "carry", "cradle", "hug", "kiss"]) {
          await expect(host.locator("#emote-btn")).toBeEnabled();
          await host.locator("#emote-btn").tap();
          await expect(host.locator("#action-bar .action-btn:visible")).toHaveCount(7);
          await expectReachable(host, "#action-bar .action-btn");
          if (name === "dance") await host.screenshot({ path: `.agents/screenshots/t2-${tag}-grid.png` });
          await host.locator(`#${name}-btn`).tap();
          await expect(host.locator("#action-bar")).toBeHidden();
          await expect(host.locator("#stop-action-btn"), name).toBeVisible();
          await expectReachable(host, "#stop-action-btn");
          expect(overlap(await boxOf(host, "#stop-action-btn"), action)).toBe(false);
          expect(await hitAt(host, await canvasPoint(host, ACTION))).toBe("CANVAS");
          if (name === "carry") await host.screenshot({ path: `.agents/screenshots/t2-${tag}-stop.png` });
          await host.locator("#stop-action-btn").tap();
          await expect(host.locator("#stop-action-btn"), name).toBeHidden();
          await sideBySide(host, guest, { x: 420, y: 470 });
        }

        // Results card. A real shift lasts 4 minutes: set the phase locally and let an area change redraw the card.
        await host.locator("#shift-btn").tap();
        await host.evaluate(() => ((window as TestWindow).__GAME__!.state.phase = "ended"));
        await warp(host, YARD_SPAWN);
        await expect(host.locator(`${card}.results`)).toBeVisible();
        await expectReachable(host, `${card} .venue-pick, ${card} .link-btn`);
        await host.screenshot({ path: `.agents/screenshots/t2-${tag}-results.png` });
        expect(await host.locator(card).evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0);
        await host.locator(`${card} .link-btn`).tap();

        await host.locator("#menu-btn").tap();
        await host.locator("#leave-btn").tap();
        await expect(host.locator("#lobby-main")).toBeVisible();
      });
    });

    for (const venue of [
      { id: "shop", at: SHOP_ENTRY_SPAWN, name: "T2: tea shop shift" },
      { id: "restaurant", at: RESTAURANT_ENTRY_SPAWN, name: "T3: restaurant shift" },
    ] as const) {
      test(`${venue.name}: stations, action button and joystick are free`, async ({ browser }) => {
        test.setTimeout(90_000);
        await twoPlayers(browser, size, async (host, guest, cdp) => {
          await send(host, "start_shift", { venue: venue.id });
          await expect(host.locator("#shift-overlay")).toBeHidden();
          await sideBySide(host, guest, { x: venue.at.x, y: venue.at.y - 30 });
          await expect(host.locator("#shift-btn")).toBeDisabled();
          await host.waitForTimeout(600); // buttons follow every 100 ms, the camera settles
          await host.screenshot({ path: `.agents/screenshots/t2-${tag}-${venue.id}.png` });

          let seen = 0;
          for (const s of stationsAt(venue.at)) {
            const p = await onCanvas(host, s);
            if (p.x < 0 || p.x > WORLD_WIDTH || p.y < 0 || p.y > WORLD_HEIGHT) continue;
            seen++;
            expect(await hitAt(host, await canvasPoint(host, p)), s.id).toBe("CANVAS");
          }
          expect(seen).toBeGreaterThan(5);
          expect(await hitAt(host, await canvasPoint(host, ACTION))).toBe("CANVAS");

          // The chip leaves the money and the row of machine labels (world y 77 and below) alone.
          const chip = await boxOf(host, "#profile-button");
          expect(overlap(chip, MONEY)).toBe(false);
          expect(chip.bottom).toBeLessThanOrEqual(78);
          expect(overlap(chip, await boxOf(host, "#weather-hud"))).toBe(false);

          // One round trip for the whole grid of points on the lower left half.
          const blocked = await host.evaluate(
            ([w, h]) => {
              const r = document.querySelector("#game canvas")!.getBoundingClientRect();
              const turned = document.body.classList.contains("force-landscape");
              const out: string[] = [];
              for (let x = 30; x < 480; x += 30)
                for (let y = 310; y < 600; y += 20) {
                  const [fx, fy] = [x / w, y / h];
                  const e = turned
                    ? document.elementFromPoint(r.right - fy * r.width, r.top + fx * r.height)
                    : document.elementFromPoint(r.left + fx * r.width, r.top + fy * r.height);
                  if (e?.tagName !== "CANVAS") out.push(`${x},${y}: ${e?.id || e?.className}`);
                }
              return out;
            },
            [WORLD_WIDTH, WORLD_HEIGHT] as const,
          );
          expect(blocked).toEqual([]);
          for (const [i, at] of [{ x: 100, y: 330 }, { x: 440, y: 330 }, { x: 100, y: 570 }, { x: 440, y: 570 }].entries()) {
            const before = await playerAt(host);
            const from = await canvasPoint(host, at);
            const to = await canvasPoint(host, { x: at.x + (i % 2 ? 60 : -60), y: at.y });
            await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ ...from, id: 0 }] });
            await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ ...to, id: 0 }] });
            await expect.poll(async () => Math.abs((await playerAt(host)).x - before.x), { message: `joystick at ${at.x},${at.y}` }).toBeGreaterThan(8);
            await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
          }

          if (venue.id === "shop") {
            await warp(host, POND_ENTRY_SPAWN);
            await host.waitForTimeout(400);
            await host.screenshot({ path: `.agents/screenshots/t2-${tag}-pond.png` });
            const pondChip = await boxOf(host, "#profile-button");
            expect(overlap(pondChip, MONEY)).toBe(false);
            expect(overlap(pondChip, await boxOf(host, "#fishing-hud"))).toBe(false);
          }
        });
      });
    }
  });
}

for (const viewport of [{ width: 740, height: 360 }, { width: 1280, height: 800 }]) {
  test(`T4: no shift card in the garden, also after a reload (${viewport.width}x${viewport.height})`, async ({ browser }) => {
    const phone = viewport.width < 1000;
    const context = await browser.newContext({ baseURL: TEST_CLIENT_URL, viewport, hasTouch: phone, isMobile: phone });
    const user = uniqueUser();
    try {
      const page = await context.newPage();
      await joinAsHost(page, user);
      await ready(page);
      await expect(page.locator("#shift-overlay .shift-card")).toBeVisible();
      await warp(page, FARM_ENTRY_SPAWN);
      await expect(page.locator("#shift-overlay")).toBeHidden();
      await expect(page.locator("#farm-panel")).toBeVisible();
      await page.reload();
      await ready(page);
      await expect(page.locator("#farm-panel")).toBeVisible();
      await expect(page.locator("#shift-overlay")).toBeHidden();
      await page.waitForTimeout(500);
      await expect(page.locator("#shift-overlay")).toBeHidden();
      await warp(page, YARD_SPAWN);
      await expect(page.locator("#shift-overlay .shift-card")).toBeVisible();
    } finally {
      await context.close();
      await cleanUp(user);
    }
  });
}
