import { rm } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { FARM_ENTRY_SPAWN, emptyFarmSave, emptyLivestockSave, encodeLivestockSave, formatMoney, formatMoneyFull, getHouse, housesForSale } from "@boba/shared";
import { joinAsHost, openShopDecorate, shopFile, userFile, writeShopSave } from "./helpers";

/**
 * Money on screen (shared/src/money.ts): short everywhere, every digit after a tap or on hover and in the question
 * before a house is bought. A rich player on a desktop and on two phones: no button or line may lose a part of its amount.
 * PRICE_SCALE=10 VITE_PRICE_SCALE=10 runs it with the real prices.
 */
const SIZES = [
  { width: 1280, height: 720, phone: false },
  { width: 740, height: 360, phone: true },
  { width: 640, height: 360, phone: true },
  { width: 360, height: 800, phone: true },
];
const RICH = 98_765_432;
const EARNED = 1_250_999;
const [SHORT, FULL] = ["$98.76M", "$98,765,432"];

type Box = { text: string; left: number; right: number; top: number; bottom: number };
type Hook = {
  room: { sessionId: string };
  send(type: string, payload?: unknown): void;
  playerRender(id: string): unknown;
  canvasUi(): { money: Box } | null;
};
type TestWindow = { __GAME__?: Hook };

const send = (page: Page, type: string, payload?: unknown) =>
  page.evaluate(([t, p]) => (window as TestWindow).__GAME__!.send(t as string, p), [type, payload] as const);
const money = (page: Page) => page.evaluate(() => (window as TestWindow).__GAME__!.canvasUi()!.money);
const moneyText = async (page: Page) => (await money(page)).text;

/** Middle of the canvas money in client pixels (follows the CSS turn of an upright phone). */
async function moneyPoint(page: Page) {
  const b = await money(page);
  return page.evaluate(
    ([fx, fy]) => {
      const r = document.querySelector("#game canvas")!.getBoundingClientRect();
      return document.body.classList.contains("force-landscape")
        ? { x: r.right - fy * r.width, y: r.top + fx * r.height }
        : { x: r.left + fx * r.width, y: r.top + fy * r.height };
    },
    [(b.left + 12) / 960, (b.top + b.bottom) / 2 / 600] as const,
  );
}

/** Visible elements with an amount in them whose text sticks out of their own box or of the panel around them. */
const cutOff = (page: Page, panel: string) =>
  page.evaluate((selector) => {
    const root = document.querySelector<HTMLElement>(selector)!;
    const turned = document.body.classList.contains("force-landscape");
    const span = (r: DOMRect) => (turned ? [r.top, r.bottom] : [r.left, r.right]);
    const [from, to] = span(root.getBoundingClientRect());
    return [...root.querySelectorAll<HTMLElement>("*")]
      .filter((el) => el.offsetWidth && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.includes("$")))
      .filter((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const [a, b] = span(range.getBoundingClientRect());
        const button = el.closest("button, li, .house-card, .fw-item") ?? el;
        const [c, d] = span(button.getBoundingClientRect());
        return a < from - 1 || b > to + 1 || a < c - 1 || b > d + 1;
      })
      .map((el) => `${el.className}: ${el.textContent}`);
  }, panel);

for (const size of SIZES) {
  test(`money is short, whole after a tap, and fits its buttons (${size.width}x${size.height})`, async ({ browser, baseURL }, testInfo) => {
    test.setTimeout(120_000);
    const { phone, ...viewport } = size;
    const context = await browser.newContext({ baseURL, viewport, hasTouch: phone, isMobile: phone });
    const user = `mf-${Date.now().toString(36)}`;
    const press = (page: Page, selector: string) => (phone ? page.locator(selector).tap() : page.locator(selector).click());
    const shot = (page: Page, name: string) => page.screenshot({ path: testInfo.outputPath(`${size.width}-${name}.png`) });
    try {
      const garden = emptyFarmSave(Date.now());
      garden.storage.vegetables = { carrot: 4321 };
      await writeShopSave(user, {
        version: 1,
        money: RICH,
        progress: { xp: 0, shopShifts: 0, restaurantShifts: 0, fishingSessions: 0, harvests: 0, earnedMoney: EARNED },
        decorations: [],
        farm: garden,
        livestock: encodeLivestockSave(emptyLivestockSave(Date.now())),
      });
      const page = await context.newPage();
      page.setDefaultTimeout(15_000);
      await page.addInitScript(() => {
        Element.prototype.requestFullscreen = () => Promise.reject(new Error("off in tests")); // the first tap would resize the page
      });
      await joinAsHost(page, user);
      await page.waitForFunction(() => {
        const g = (window as TestWindow).__GAME__!;
        return document.querySelector<HTMLElement>("#game-loading")!.hidden && g.playerRender(g.room.sessionId) !== null && !!g.canvasUi();
      });
      await page.locator("#shift-overlay .link-btn").click();

      // The wallet on the canvas.
      await expect.poll(() => moneyText(page)).toBe(`💰 ${SHORT}`);
      await shot(page, "short");
      const at = await moneyPoint(page);
      if (phone) await page.touchscreen.tap(at.x, at.y);
      else await page.mouse.move(at.x, at.y);
      await expect.poll(() => moneyText(page)).toBe(`💰 ${FULL}`);
      await shot(page, "full");
      // No chip lies over the digits.
      const covered = await page.evaluate(() => {
        const range = (el: Element) => el.getBoundingClientRect();
        const canvas = range(document.querySelector("#game canvas")!);
        const turned = document.body.classList.contains("force-landscape");
        const b = (window as TestWindow).__GAME__!.canvasUi()!.money;
        const px = (turned ? canvas.height : canvas.width) / 960;
        const box = turned
          ? { left: canvas.right - b.bottom * px, right: canvas.right - b.top * px, top: canvas.top + b.left * px, bottom: canvas.top + b.right * px }
          : { left: canvas.left + b.left * px, right: canvas.left + b.right * px, top: canvas.top + b.top * px, bottom: canvas.top + b.bottom * px };
        return ["#profile-button", ".weather-hud"].filter((s) => {
          const c = range(document.querySelector(s)!);
          return c.left < box.right && c.right > box.left && c.top < box.bottom && c.bottom > box.top;
        });
      });
      expect(covered).toEqual([]);
      if (!phone) {
        await page.mouse.move(at.x + 1, at.y);
        expect(await moneyText(page)).toBe(`💰 ${FULL}`);
        await page.mouse.move(640, 600);
      }
      await expect.poll(() => moneyText(page)).toBe(`💰 ${SHORT}`);

      // The profile.
      await press(page, "#profile-button");
      const amounts = page.locator(".profile-money-list b");
      await expect(amounts).toHaveText([SHORT, "$1.25M"]);
      await expect(amounts.first()).toHaveAttribute("title", FULL);
      await amounts.last().click();
      await expect(amounts).toHaveText([SHORT, formatMoneyFull(EARNED)]);
      await shot(page, "profile");
      expect(await cutOff(page, "#modal")).toEqual([]);
      await expect(amounts).toHaveText([SHORT, "$1.25M"]);
      await press(page, "#modal-close");

      // The yard's catalog and the question before a house is bought.
      await press(page, "#build-btn");
      const wallet = page.locator("#build-panel .decor-money");
      await expect(wallet).toHaveText(`💰 Ví của bạn có ${SHORT}`);
      const house = housesForSale().reduce((a, b) => (b.price > a.price ? b : a));
      const houseCard = page.locator(`[data-house="${house.id}"]`);
      await houseCard.scrollIntoViewIfNeeded();
      await expect(houseCard.locator("strong")).toHaveText(formatMoney(getHouse(house.id)!.price));
      await shot(page, "build");
      expect(await cutOff(page, "#build-panel")).toEqual([]);
      await houseCard.locator('[data-house-action="buy"]').click();
      await expect(page.locator("#house-bar")).toContainText(`trả ${formatMoneyFull(house.price)}?`);
      await shot(page, "house-bar");
      expect(await cutOff(page, "#house-bar")).toEqual([]);
      await page.locator('[data-house-bar="cancel"]').click();
      await press(page, "#build-btn");

      // The wardrobe.
      if (phone) await press(page, "#menu-btn");
      await press(page, "#fashion-btn");
      await expect(page.locator(".fw-money")).toHaveText(SHORT);
      await page.locator(".fw-grid .fw-item", { hasText: "$" }).last().click();
      await expect(page.locator(".fw-bar .fw-btn")).toHaveText(/^Mua \$([\d,]+|[\d.]+[KM])$/);
      await shot(page, "wardrobe");
      expect(await cutOff(page, ".fw-wardrobe")).toEqual([]);
      await page.locator(".fw-wardrobe .fw-close").click();

      // The garden's shop and store.
      await send(page, "debug_warp", FARM_ENTRY_SPAWN);
      await page.locator('.farm-tab[data-tab="shop"]').click();
      await page.locator('.farm-qty-btn[data-qty="100"]').click();
      await shot(page, "farm-shop");
      expect(await cutOff(page, ".side-panel")).toEqual([]);
      await page.locator('.farm-tab[data-tab="store"]').click();
      await expect(page.locator("#farm-sell-all")).toHaveText(/\+\$\d+,\d{3}$/);
      await shot(page, "farm-store");
      expect(await cutOff(page, ".side-panel")).toEqual([]);

      // Furniture.
      await openShopDecorate(page);
      await expect(page.locator("#decor-panel .decor-money")).toHaveText(`💰 Ví của bạn có ${SHORT}`);
      await shot(page, "decor");
      expect(await cutOff(page, "#decor-panel")).toEqual([]);
    } finally {
      await context.close();
      await rm(shopFile(user), { force: true });
      await rm(userFile(user), { force: true });
    }
  });
}
