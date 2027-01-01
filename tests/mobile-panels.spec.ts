import { rm } from "node:fs/promises";
import { Client } from "@colyseus/sdk";
import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import {
  LEGACY_CHARACTERS,
  DISHES,
  DOCK,
  DRINKS,
  FARM_ENTRY_SPAWN,
  FARM_YARD_SPAWN,
  PLAYER_CHARACTER_PATH,
  POND,
  POND_ENTRY_SPAWN,
  RESTAURANT,
  RESTAURANT_ENTRY_SPAWN,
  RESTAURANT_YARD_SPAWN,
  SHOP_ENTRY_SPAWN,
  WORLD_WIDTH,
} from "@boba/shared";
import { joinAsHost, shopFile, submitPlayerName, userFile } from "./helpers";
import { TEST_CLIENT_URL, TEST_SERVER_URL } from "./ports";

/**
 * The remaining phone screens, at 640x360 and 360x800 (page turned with CSS):
 * - T1: character picker: the confirm button is in view at once.
 * - T2: orders: "?" has a 40px touch area, texts >= 12px, no lagging timer; the guide's title and 44px ✕ stay in view.
 * - T3: a long delivery toast stays clear of the clock and the DOM row; the weather doesn't cover the restaurant's sign.
 * - T4: pond: "Bắt đầu câu" opens a session, toast and panels are inside the screen and on top.
 * - T5: garden shop: workers and birds above compact seed rows, #farm-msg in view when scrolled (also on 1280x800).
 * - T6: yard signs >= 11px, not on top of each other.
 * - T7: two orders in view at 740x360, tea shop and restaurant.
 * - T9: the Trang trí and Xây panels open on their first items, the instructions wait behind "?".
 * - T10: the corner message is gone 6 s into a restaurant shift (also on 1280x800) and never shows empty.
 * - T11: fish names and the pond's signs >= 11px, the signs clear of the HUD chips and the fishing HUD; the casting
 *   sign is gone during a session.
 * - T12: pond with two players in a session (also at 740x360): the fishing HUD clear of both players and the action
 *   button, names clear of the casting sign, the guide's title clear of its count; "Ra sân" inside its doormat.
 * - T8: results card after a shift that really ran out (4 minutes; `SHIFT_SECONDS=20` in the environment shortens it).
 */

const SIZES = [
  { width: 640, height: 360 },
  { width: 360, height: 800 },
];

type Point = { x: number; y: number };
type Box = { left: number; top: number; right: number; bottom: number };
type Text = Box & { text: string };
type Hook = {
  room: { roomId: string; sessionId: string; dispatchMessage(type: string, message: unknown): void };
  state: { phase: string; fishPhase: string; players: Map<string, { hookState: string }> };
  send(type: string, payload?: unknown): void;
  playerRender(id: string): Point | null;
  worldToScreen(x: number, y: number): Point | null;
  canvasUi(): { scale: number; toast: Text; clock: Text; status: Text | null; signs: (Text & { fontSize: number })[]; fish: (Text & { fontSize: number })[]; button: { x: number; radius: number } | null };
};
type TestWindow = { __GAME__?: Hook };

let userSeq = 0;
const uniqueUser = () => `mp-${Date.now().toString(36)}-${userSeq++}`;

const send = (page: Page, type: string, payload?: unknown) =>
  page.evaluate(([t, p]) => (window as TestWindow).__GAME__!.send(t as string, p), [type, payload] as const);
const ui = (page: Page) => page.evaluate(() => (window as TestWindow).__GAME__!.canvasUi());
const overlap = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

async function warp(page: Page, to: Point) {
  await send(page, "debug_warp", to);
  await expect
    .poll(() =>
      page.evaluate((p) => {
        const g = (window as TestWindow).__GAME__!;
        const at = g.playerRender(g.room.sessionId)!;
        return Math.hypot(at.x - p.x, at.y - p.y);
      }, to),
    )
    .toBeLessThan(60);
  await page.waitForTimeout(400);
}

/** An element's box in 960x600 canvas units, upright whatever the page turn. */
const boxOf = (page: Page, selector: string): Promise<Box> =>
  page.evaluate(
    ([sel, w]) => {
      const c = document.querySelector("#game canvas")!.getBoundingClientRect();
      const r = document.querySelector(sel)!.getBoundingClientRect();
      if (!document.body.classList.contains("force-landscape")) {
        const k = w / c.width;
        return { left: (r.left - c.left) * k, right: (r.right - c.left) * k, top: (r.top - c.top) * k, bottom: (r.bottom - c.top) * k };
      }
      const k = w / c.height;
      return { left: (r.top - c.top) * k, right: (r.bottom - c.top) * k, top: (c.right - r.right) * k, bottom: (c.right - r.left) * k };
    },
    [selector, WORLD_WIDTH] as const,
  );

/** Every match lies fully on screen; with `hit` it is also what a tap on its middle reaches. Returns the offenders. */
const outOfReach = (page: Page, selector: string, hit = true) =>
  page.evaluate(
    ([sel, checkHit]) => {
      const all = [...document.querySelectorAll<HTMLElement>(sel as string)];
      if (!all.length) return ["no match"];
      return all.flatMap((el) => {
        const r = el.getBoundingClientRect();
        const inside = r.width > 0 && r.left >= -0.5 && r.top >= -0.5 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5;
        const top = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
        const reached = !checkHit || (!!top && el.contains(top));
        return inside && reached ? [] : [`${el.id || el.className} ${JSON.stringify(r)} hit ${top?.id || top?.className}`];
      });
    },
    [selector, hit] as const,
  );

/** Size in CSS px, before the page turn. */
const sizeOf = (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((el) => ({ w: (el as HTMLElement).offsetWidth, h: (el as HTMLElement).offsetHeight }));

async function onPhone(browser: Browser, viewport: { width: number; height: number }, body: (page: Page, user: string) => Promise<void>, join = true) {
  const context = await browser.newContext({ baseURL: TEST_CLIENT_URL, viewport, hasTouch: true, isMobile: true });
  const user = uniqueUser();
  try {
    const page = await context.newPage();
    // The first tap would go fullscreen and resize the page.
    await page.addInitScript(() => {
      Element.prototype.requestFullscreen = () => Promise.reject(new Error("off in tests"));
    });
    if (join) {
      await joinAsHost(page, user);
      await page.waitForFunction(() => {
        const g = (window as TestWindow).__GAME__!;
        return document.querySelector<HTMLElement>("#game-loading")!.hidden && g.playerRender(g.room.sessionId) !== null;
      });
      await page.locator("#shift-overlay .link-btn").tap();
    }
    await body(page, user);
  } finally {
    await context.close();
    await rm(shopFile(user), { force: true });
    await rm(userFile(user), { force: true });
  }
}

async function startShift(page: Page, venue: "shop" | "restaurant") {
  await send(page, "start_shift", { venue });
  await expect.poll(() => page.evaluate(() => (window as TestWindow).__GAME__!.state.phase)).toBe("playing");
}

for (const size of SIZES) {
  const tag = `${size.width}x${size.height}`;
  test.describe(tag, () => {
    test("T1: the character creator shows its confirm button at once", async ({ browser }) => {
      await onPhone(
        browser,
        size,
        async (page, user) => {
          await page.goto("/?test=1");
          await page.locator("#username-input").fill(user);
          await page.locator("#name-form button[type=submit]").tap();
          const creator = page.locator(".fw-creator");
          await expect(creator.locator(".fw-item").first()).toBeVisible();
          await page.screenshot({ path: `.agents/screenshots/t5-${tag}-picker.png` });
          expect(await outOfReach(page, ".fw-creator .fw-foot .primary, .fw-creator .fw-close")).toEqual([]);
          await creator.locator(".fw-item", { hasText: "Tuấn" }).tap();
          expect(await outOfReach(page, ".fw-creator .fw-foot .primary")).toEqual([]);
          await creator.locator(".fw-foot .primary").tap();
          await expect(page.locator("#lobby-main")).toBeVisible();
        },
        false,
      );
    });

    test("T2: order cards and the recipe pop-up", async ({ browser }) => {
      await onPhone(browser, size, async (page) => {
        await startShift(page, "restaurant");
        const biggest = [...DISHES].sort((a, b) => b.parts.length - a.parts.length)[0];
        await send(page, "debug_order", { drinks: [biggest.id] });
        await expect(page.locator("#orders-panel .order").first()).toBeVisible();
        await page.screenshot({ path: `.agents/screenshots/t5-${tag}-orders.png` });

        const small = await page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>("#orders-panel .order *")]
            .filter((el) => el.offsetWidth && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()))
            .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 12)
            .map((el) => `${el.className}: ${el.textContent}`),
        );
        expect(small).toEqual([]);
        expect(await page.locator("#orders-panel .timer div").first().evaluate((el) => getComputedStyle(el).transitionDuration)).toBe("0s");

        // 40px touch area around the "?".
        const missed = await page.locator("#orders-panel .help-btn").first().evaluate((btn) => {
          const r = btn.getBoundingClientRect();
          const [x, y] = [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
          return [[-19.5, 0], [19.5, 0], [0, -19.5], [0, 19.5]].filter(([dx, dy]) => document.elementFromPoint(x + dx, y + dy) !== btn);
        });
        expect(missed).toEqual([]);

        await page.locator("#orders-panel .help-btn").first().tap();
        await expect(page.locator("#modal")).toBeVisible();
        const close = await sizeOf(page, "#modal-close");
        expect(Math.min(close.w, close.h)).toBeGreaterThanOrEqual(44);
        await page.locator(".modal-card").evaluate((el) => (el.scrollTop = el.scrollHeight));
        await page.screenshot({ path: `.agents/screenshots/t5-${tag}-modal.png` });
        expect(await outOfReach(page, "#modal-title, #modal-close")).toEqual([]);
        // Stuck to the card's edge: no content shows above the title.
        const gap = await page.locator(".modal-card").evaluate((card) => {
          const [a, b] = [card, card.querySelector("header")!].map((el) => el.getBoundingClientRect());
          return document.body.classList.contains("force-landscape") ? a.right - b.right : b.top - a.top;
        });
        expect(Math.abs(gap)).toBeLessThanOrEqual(1);
        await page.locator("#modal-close").tap();
        await expect(page.locator("#modal")).toBeHidden();
      });
    });

    test("T3: long toasts, the clock and the restaurant's sign don't cover each other", async ({ browser }) => {
      await onPhone(browser, size, async (page) => {
        await startShift(page, "restaurant");
        await warp(page, RESTAURANT_ENTRY_SPAWN);
        // The same event the server broadcasts, with the longest texts it can carry.
        await page.evaluate(() =>
          (window as TestWindow).__GAME__!.room.dispatchMessage("delivered", {
            by: "someone",
            orderId: "none",
            drinkName: "Trà sữa trân châu kem cheese",
            served: 1,
            total: 1,
            amount: 120,
            notes: ["tip nhanh +$5", "combo x12 +$17", "khách VIP x2", "nội thất +$8"],
          }),
        );
        const { toast, clock, signs } = await ui(page);
        await page.screenshot({ path: `.agents/screenshots/t5-${tag}-toast.png` });
        expect(toast.text).toContain("Trà sữa");
        expect(overlap(toast, clock)).toBe(false);
        expect(toast.left).toBeGreaterThanOrEqual(0);
        expect(toast.right).toBeLessThanOrEqual(WORLD_WIDTH);
        for (const id of ["#profile-button", "#weather-hud"]) expect(overlap(toast, await boxOf(page, id)), id).toBe(false);

        // The sign on the wall, moved from the world to the canvas.
        const sign = signs.find((s) => s.text.includes("Nhà hàng") && s.top >= 0 && s.bottom < 120)!;
        const shift = await page.evaluate(
          ([x, w]) => {
            const r = document.querySelector("#game canvas")!.getBoundingClientRect();
            const p = (window as TestWindow).__GAME__!.worldToScreen(x, 0)!;
            const turned = document.body.classList.contains("force-landscape");
            return (turned ? ((p.y - r.top) * w) / r.height : ((p.x - r.left) * w) / r.width) - x;
          },
          [sign.left, WORLD_WIDTH] as const,
        );
        const onScreen = { ...sign, left: sign.left + shift, right: sign.right + shift };
        for (const id of ["#profile-button", "#weather-hud"]) expect(overlap(onScreen, await boxOf(page, id)), id).toBe(false);
      });
    });

    test("T4: pond: start a session, toast and panels are on top and inside the screen", async ({ browser }) => {
      test.setTimeout(90_000);
      await onPhone(browser, size, async (page) => {
        await warp(page, POND_ENTRY_SPAWN);
        await expect(page.locator("#fishing-start")).toBeVisible();
        await page.screenshot({ path: `.agents/screenshots/t5-${tag}-pond.png` });
        expect(await outOfReach(page, "#fishing-start, #fishing-upgrade")).toEqual([]);
        expect(await outOfReach(page, "#fishing-hud", false)).toEqual([]);
        await page.locator("#fishing-start").tap();
        await expect.poll(() => page.evaluate(() => (window as TestWindow).__GAME__!.state.fishPhase)).toBe("fishing");
        await expect(page.locator("#fishing-start")).toBeHidden();

        // A bite, on this client only: the longest toast and the reel panel.
        await page.evaluate(() => {
          const g = (window as TestWindow).__GAME__!;
          g.state.players.get(g.room.sessionId)!.hookState = "reel";
        });
        await expect(page.locator("#fishing-toast")).toContainText("Cá cắn câu");
        await expect(page.locator("#fishing-reel")).toBeVisible();
        await page.screenshot({ path: `.agents/screenshots/t5-${tag}-reel.png` });
        const game = await boxOf(page, "#game-wrap");
        const toast = await boxOf(page, "#fishing-toast");
        expect(toast.left).toBeGreaterThanOrEqual(game.left);
        expect(toast.right).toBeLessThanOrEqual(game.right);
        expect(await outOfReach(page, "#fishing-toast", false)).toEqual([]);
        expect(await outOfReach(page, "#fishing-hold, .reel-track")).toEqual([]);
        // Toasts don't take touches, so compare the layers: the whole pond panel is above the HUD row.
        const layers = await page.evaluate(() => ["fishing-panel", "hud-row"].map((id) => Number(getComputedStyle(document.getElementById(id)!).zIndex)));
        expect(layers[0]).toBeGreaterThan(layers[1]);
        await page.evaluate(() => {
          const g = (window as TestWindow).__GAME__!;
          g.state.players.get(g.room.sessionId)!.hookState = "";
        });

        // The test server's sessions last 20 s: wait for the real results.
        await expect(page.locator("#fishing-summary")).toBeVisible({ timeout: 30_000 });
        await page.screenshot({ path: `.agents/screenshots/t5-${tag}-fish-results.png` });
        expect(await outOfReach(page, "#fishing-summary, #fishing-again, #fishing-close")).toEqual([]);
      });
    });

    test("T5: garden shop order, compact seed rows and a message that stays in view", async ({ browser }) => {
      await onPhone(browser, size, async (page) => {
        await warp(page, FARM_ENTRY_SPAWN);
        await page.locator('.farm-tab[data-tab="shop"]').tap();
        await page.screenshot({ path: `.agents/screenshots/t5-${tag}-farm.png` });
        const rows = await page.locator(".farm-buy-seeds").evaluateAll((els) => els.map((el) => (el as HTMLElement).offsetHeight));
        expect(Math.min(...rows)).toBeGreaterThanOrEqual(40);
        expect(Math.max(...rows)).toBeLessThanOrEqual(56);
        await expectFarmShop(page);
        await page.screenshot({ path: `.agents/screenshots/t5-${tag}-farm-msg.png` });
      });
    });

    test("T6: yard signs are readable and apart", async ({ browser }) => {
      await onPhone(browser, size, async (page) => {
        const { scale, signs } = await ui(page);
        expect(signs.filter((s) => s.text.startsWith("Bước lên thảm"))).toHaveLength(6);
        for (const s of signs) expect(s.fontSize * scale, s.text).toBeGreaterThanOrEqual(11);
        const pairs = signs.flatMap((a, i) => signs.slice(i + 1).filter((b) => overlap(a, b)).map((b) => `${a.text} x ${b.text}`));
        expect(pairs).toEqual([]);
        await warp(page, RESTAURANT_YARD_SPAWN);
        await page.screenshot({ path: `.agents/screenshots/t5-${tag}-yard.png` });
        await warp(page, FARM_YARD_SPAWN);
        await page.screenshot({ path: `.agents/screenshots/t5-${tag}-yard-farm.png` });
      });
    });

    test("T9: Trang trí and Xây open on their first items", async ({ browser }) => {
      await onPhone(browser, size, async (page) => {
        for (const [panel, at] of [
          ["#build-panel", null],
          ["#decor-panel", SHOP_ENTRY_SPAWN],
        ] as const) {
          if (at) await warp(page, at);
          else await page.locator("#build-btn").tap();
          await expect(page.locator(panel)).toBeVisible();
          await page.locator(".side-panel").evaluate((el) => (el.scrollTop = 0));
          await page.screenshot({ path: `.agents/screenshots/t16-${tag}-${panel.slice(1)}.png` });
          // Xây starts with the house cards: the first two show whole, with the button that buys the first one.
          const items = page.locator(`${panel} :is(.house-card, .decor-item):visible`); // not a switched-off event's
          const first = await items.first().evaluate((el) => ((el as HTMLElement).id ||= "t9-first"));
          const second = await items.nth(1).evaluate((el) => ((el as HTMLElement).id ||= "t9-second"));
          expect(await outOfReach(page, `${panel} #${first}, ${panel} #${second}`)).toEqual([]);
          if (panel === "#build-panel") expect(await outOfReach(page, `${panel} #${first}.house-card .house-btn.buy`)).toEqual([]);
          for (const id of [first, second]) await page.locator(`${panel} #${id}`).evaluate((el) => el.removeAttribute("id"));

          const help = page.locator(`${panel} .catalog-help`).last();
          await expect(help).toBeHidden();
          await page.locator(`${panel} .help-btn`).tap();
          await expect(help).toBeVisible();
          await page.locator(`${panel} .help-btn`).tap();
          await expect(help).toBeHidden();
        }
      });
    });

    test("T10: the corner message leaves the restaurant's shelves", async ({ browser, request }) => {
      await onPhone(browser, size, async (page) => {
        await expectStatusGoes(page, request);
      });
    });

    test("T11: fish names are readable", async ({ browser }) => {
      await onPhone(browser, size, async (page) => {
        await warp(page, POND_ENTRY_SPAWN);
        const pond = (await ui(page)).signs.filter((s) => /Ra về|giữ để kéo/.test(s.text) && s.left < POND.x + POND.width); // the garden has a "⬅ Ra về" too
        await page.locator("#fishing-start").tap();
        await expect.poll(async () => (await ui(page)).fish.length).toBeGreaterThan(3);
        await page.waitForTimeout(500);
        await page.screenshot({ path: `.agents/screenshots/t16-${tag}-fish.png` });
        const { scale, fish } = await ui(page);
        for (const f of fish) expect(f.fontSize * scale, f.text).toBeGreaterThanOrEqual(11);
        expect((await ui(page)).signs.filter((s) => s.text.includes("giữ để kéo"))).toEqual([]);
        expect(pond.map((s) => s.text)).toEqual(expect.arrayContaining(["⬅ Ra về", "Thả câu · giữ để kéo"]));
        for (const s of pond) expect(s.fontSize * scale, s.text).toBeGreaterThanOrEqual(11);
        // The pond never scrolls, but it lies elsewhere in the world: place the signs on the canvas.
        const onCanvas = (s: Box): Box => ({ ...s, left: s.left - POND.x, right: s.right - POND.x, top: s.top - POND.y, bottom: s.bottom - POND.y });
        const howTo = onCanvas(pond.find((s) => s.text.includes("kéo"))!);
        for (const id of ["#profile-button", "#weather-hud", ".fishing-hud"]) expect(overlap(howTo, await boxOf(page, id)), id).toBe(false);
        const exit = onCanvas(pond.find((s) => s.text === "⬅ Ra về")!);
        await expect(page.locator(".fishing-hud")).toBeVisible();
        expect(overlap(exit, await boxOf(page, ".fishing-hud"))).toBe(false);
        // On the dock: no fish name reaches it.
        expect(exit.left).toBeGreaterThanOrEqual(0);
        expect(exit.top).toBeGreaterThanOrEqual(DOCK.top);
        expect(exit.bottom).toBeLessThanOrEqual(DOCK.bottom);
      });
    });
  });
}

for (const size of [...SIZES, { width: 740, height: 360 }]) {
  const tag = `${size.width}x${size.height}`;
  test(`T12: two players at the pond and the shop's doormat (${tag})`, async ({ browser, request }) => {
    test.setTimeout(90_000);
    await onPhone(browser, size, async (page) => {
      const username = uniqueUser();
      const saved = await request.post(`${TEST_SERVER_URL}${PLAYER_CHARACTER_PATH}`, { data: { username, characterId: LEGACY_CHARACTERS[0].id } });
      expect(saved.ok()).toBe(true);
      const roomId = await page.evaluate(() => (window as TestWindow).__GAME__!.room.roomId);
      const mate = await new Client(TEST_SERVER_URL).joinById(roomId, { username, deviceId: `device-${username}` });
      try {
        mate.onMessage("*", () => {});
        // The lowest and the highest place on the dock, the first one right above the HUD's middle.
        const spots = [
          { x: POND.x + 420, y: DOCK.bottom },
          { x: POND.x + 620, y: DOCK.top },
        ];
        await warp(page, POND_ENTRY_SPAWN);
        await warp(page, spots[0]);
        mate.send("debug_warp", spots[1]);
        const players = () =>
          page.evaluate(() => {
            const g = (window as TestWindow).__GAME__!;
            return [...g.state.players.keys()].map((id) => g.playerRender(id)!);
          });
        await expect.poll(async () => (await players()).filter((p) => p.x > POND.x && p.y < POND.height).length).toBe(2);
        await page.waitForTimeout(600);

        const check = async (inSession: boolean) => {
          // Body and name as one box: 60 px tall, the name above the head (HEAD_Y - 8), as wide as a long name.
          const { scale, signs, button } = await ui(page);
          const name = 14 / scale;
          const boxes = (await players()).map((p) => ({
            left: p.x - POND.x - 60 / scale,
            right: p.x - POND.x + 60 / scale,
            top: p.y - POND.y - 60 - name,
            bottom: p.y - POND.y + 24,
          }));
          const hud = await boxOf(page, "#fishing-hud");
          for (const b of boxes) expect(overlap(b, hud)).toBe(false);
          expect(hud.right).toBeLessThanOrEqual(button!.x - button!.radius);
          const howTo = signs.filter((s) => s.text.includes("giữ để kéo"));
          expect(howTo).toHaveLength(inSession ? 0 : 1);
          for (const s of howTo) {
            const sign = { left: s.left - POND.x, right: s.right - POND.x, top: s.top - POND.y, bottom: s.bottom - POND.y };
            for (const b of boxes) expect(overlap(b, sign)).toBe(false);
          }
          expect(await outOfReach(page, "#fishing-hud", false)).toEqual([]);
          expect(await outOfReach(page, "#fishing-upgrade")).toEqual([]);
        };
        await check(false);
        await page.locator("#fishing-start").tap();
        await expect.poll(() => page.evaluate(() => (window as TestWindow).__GAME__!.state.fishPhase)).toBe("fishing");
        await page.waitForTimeout(500);
        await check(true);
        await page.screenshot({ path: `.claude/screenshots/${tag}-pond.png` });

        const upgrade = await sizeOf(page, "#fishing-upgrade");
        expect(Math.min(upgrade.w, upgrade.h)).toBeGreaterThanOrEqual(40);
        const small = await page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>("#fishing-hud > *, #fish-guide *")]
            .filter((el) => el.offsetWidth && el.textContent!.trim() && parseFloat(getComputedStyle(el).fontSize) < 12)
            .map((el) => el.className),
        );
        expect(small).toEqual([]);
        const title = await page.locator("#fish-guide h2").first().evaluate((h2) => {
          const range = document.createRange();
          range.selectNodeContents(h2.firstChild!);
          const [a, b] = [range, h2.querySelector(".fish-guide-progress")!].map((o) => o.getBoundingClientRect());
          return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        });
        expect(title).toBe(false);

        // By day: the night's tint takes a third of the contrast the doormat is told by.
        await send(page, "debug_weather", { slot: 0 });
        // The tea shop during a shift, which can't start before the (20 s) fishing session is over.
        await expect.poll(() => page.evaluate(() => (window as TestWindow).__GAME__!.state.fishPhase), { timeout: 30_000 }).toBe("ended");
        await startShift(page, "shop");
        await warp(page, SHOP_ENTRY_SPAWN);
        mate.send("debug_warp", { x: SHOP_ENTRY_SPAWN.x + 90, y: SHOP_ENTRY_SPAWN.y - 40 });
        await expect(page.locator("#orders-panel .order").first()).toBeVisible({ timeout: 15_000 });
        await page.waitForTimeout(600);
        await page.screenshot({ path: `.claude/screenshots/${tag}-shop-shift.png` });
        await expectLabelOnMat(page, 0);
        await warp(page, RESTAURANT_ENTRY_SPAWN);
        await expectLabelOnMat(page, RESTAURANT.x);
      } finally {
        await mate.leave();
        await rm(shopFile(username), { force: true });
        await rm(userFile(username), { force: true });
      }
    });
  });
}

/** The "Ra sân" of the room starting at world x `roomX` has the doormat's orange all around it, below it too. */
async function expectLabelOnMat(page: Page, roomX: number) {
  const label = (await ui(page)).signs.find((s) => s.text === "⬇ Ra sân" && s.left > roomX && s.left < roomX + WORLD_WIDTH)!;
  const [cx, cy] = [(label.left + label.right) / 2, (label.top + label.bottom) / 2];
  const shot = (await page.screenshot({ scale: "css" })).toString("base64");
  const colours = await page.evaluate(
    async ([png, points]) => {
      const img = new Image();
      img.src = `data:image/png;base64,${png}`;
      await img.decode();
      const ctx = Object.assign(document.createElement("canvas"), { width: img.width, height: img.height }).getContext("2d")!;
      ctx.drawImage(img, 0, 0);
      return points.map(({ x, y }) => {
        const p = (window as TestWindow).__GAME__!.worldToScreen(x, y)!;
        return [...ctx.getImageData(Math.floor(p.x), Math.floor(p.y), 1, 1).data];
      });
    },
    [shot, [{ x: label.left - 1, y: cy }, { x: label.right + 1, y: cy }, { x: cx, y: label.top }, { x: cx, y: label.bottom }]] as const,
  );
  // The mat is 0xe76f51; the floors are far less red.
  for (const [r, g] of colours) expect(r - g, JSON.stringify(colours)).toBeGreaterThan(70);
}

/** Alone: no corner message at all. A second player joins a restaurant shift: it shows, then clears the shelves. */
async function expectStatusGoes(page: Page, request: APIRequestContext) {
  expect((await ui(page)).status).toBeNull();
  const username = uniqueUser();
  const saved = await request.post(`${TEST_SERVER_URL}${PLAYER_CHARACTER_PATH}`, { data: { username, characterId: LEGACY_CHARACTERS[0].id } });
  expect(saved.ok()).toBe(true);
  await startShift(page, "restaurant");
  await warp(page, RESTAURANT_ENTRY_SPAWN);
  const roomId = await page.evaluate(() => (window as TestWindow).__GAME__!.room.roomId);
  const mate = await new Client(TEST_SERVER_URL).joinById(roomId, { username, deviceId: `device-${username}` });
  try {
    mate.onMessage("*", () => {});
    await expect.poll(async () => (await ui(page)).status?.text).toBe("Đủ 2 người, cùng nấu ăn nào!");
    await expect.poll(async () => (await ui(page)).status, { timeout: 6000 }).toBeNull();
  } finally {
    await mate.leave();
    await rm(shopFile(username), { force: true });
    await rm(userFile(username), { force: true });
  }
}

test("T10: the corner message goes away on a computer too", async ({ page, request }) => {
  const user = uniqueUser();
  try {
    await joinAsHost(page, user);
    await page.waitForFunction(() => {
      const g = (window as TestWindow).__GAME__!;
      return document.querySelector<HTMLElement>("#game-loading")!.hidden && g.playerRender(g.room.sessionId) !== null;
    });
    await expectStatusGoes(page, request);
  } finally {
    await rm(shopFile(user), { force: true });
    await rm(userFile(user), { force: true });
  }
});

/** Workers and birds come before the seeds; a refused purchase is told in view with the list scrolled to its end. */
async function expectFarmShop(page: Page) {
  const tops = await page.evaluate(() =>
    ["farm-hire-worker", "farm-buy-bird"].map((id) => {
      const seeds = document.querySelector(".farm-buy-seeds")!;
      return !!(document.getElementById(id)!.compareDocumentPosition(seeds) & Node.DOCUMENT_POSITION_FOLLOWING);
    }),
  );
  expect(tops).toEqual([true, true]);
  const scrolled = await page.locator(".side-panel").evaluate((el) => (el.scrollTop = el.scrollHeight, el.scrollTop));
  expect(scrolled).toBeGreaterThan(100);
  await send(page, "farm_action", { action: "buy_bird", level: 1 });
  await expect(page.locator("#farm-msg")).toContainText("Không đủ tiền");
  expect(await outOfReach(page, "#farm-msg")).toEqual([]);
  expect(await page.locator(".side-panel").evaluate((el) => el.scrollTop)).toBe(scrolled);
}

test("T5: garden shop on a computer", async ({ page }) => {
  const user = uniqueUser();
  try {
    await page.goto("/?test=1");
    await submitPlayerName(page, user);
    await page.locator("#create-btn").click();
    await page.waitForFunction(() => {
      const g = (window as TestWindow).__GAME__;
      return !!g && g.playerRender(g.room.sessionId) !== null;
    });
    await warp(page, FARM_ENTRY_SPAWN);
    await page.locator('.farm-tab[data-tab="shop"]').click();
    await expectFarmShop(page);
    await page.screenshot({ path: ".agents/screenshots/t5-1280x800-farm-msg.png" });
  } finally {
    await rm(shopFile(user), { force: true });
    await rm(userFile(user), { force: true });
  }
});

for (const [venue, spawn] of [
  ["shop", SHOP_ENTRY_SPAWN],
  ["restaurant", RESTAURANT_ENTRY_SPAWN],
] as const) {
  test(`T7: two ${venue} orders are in view at 740x360`, async ({ browser }) => {
    await onPhone(browser, { width: 740, height: 360 }, async (page) => {
      await startShift(page, venue);
      await warp(page, spawn);
      // The longest recipes of the menu.
      const longest =
        venue === "shop"
          ? [...DRINKS].sort((a, b) => b.steps.length - a.steps.length).slice(0, 2)
          : [...DISHES].sort((a, b) => b.parts.length - a.parts.length).slice(0, 2);
      for (const item of longest) await send(page, "debug_order", { drinks: [item.id] });
      await expect(page.locator("#orders-panel .order").nth(1)).toBeVisible();
      await page.screenshot({ path: `.agents/screenshots/t5-740x360-orders-${venue}.png` });
      const cards = await page.locator("#orders-panel .order").evaluateAll((els) => els.slice(0, 2).map((el) => el.getBoundingClientRect().bottom));
      expect(Math.max(...cards)).toBeLessThanOrEqual(360);
    });
  });
}

test("T8: the results card of a shift that ran out fits at 640x360", async ({ browser }) => {
  const seconds = Number(process.env.SHIFT_SECONDS) || 240;
  test.setTimeout((seconds + 60) * 1000);
  await onPhone(browser, { width: 640, height: 360 }, async (page) => {
    await startShift(page, "shop");
    await warp(page, SHOP_ENTRY_SPAWN);
    await expect(page.locator("#orders-panel .order").first()).toBeVisible({ timeout: 15_000 });
    const card = "#shift-overlay .shift-card.results";
    await expect(page.locator(card)).toBeVisible({ timeout: (seconds + 20) * 1000 });
    expect(await page.evaluate(() => (window as TestWindow).__GAME__!.state.phase)).toBe("ended");
    await page.screenshot({ path: ".agents/screenshots/t5-640x360-results.png" });
    expect(await outOfReach(page, `${card} .venue-pick, ${card} .link-btn`)).toEqual([]);
    expect(await page.locator(card).evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0);
    await page.locator(`${card} .link-btn`).tap();
    await expect(page.locator(card)).toHaveCount(0);
  });
});
