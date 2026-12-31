import { rm } from "node:fs/promises";
import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import {
  FARM_ENTRY_SPAWN,
  LIVESTOCK,
  LIVESTOCK_ENTRY_SPAWN,
  LIVESTOCK_MILL_PRICE,
  LIVESTOCK_WORKER_PRICE,
  SHOP_ENTRY_SPAWN,
  emptyFarmSave,
  emptyLivestockSave,
  encodeLivestockSave,
  getLivestockAnimal,
  getLivestockBarn,
  type LivestockAnimal,
  type LivestockSave,
  type LivestockSpecies,
  formatMoneyFull,
} from "@boba/shared";
import { MILL } from "../client/src/scenes/livestockMotion";
import { joinAsGuest, joinAsHost, shopFile, userFile, writeShopSave } from "./helpers";
import { TEST_CLIENT_URL } from "./ports";

/**
 * The livestock farm's panel, on state and answers of the real server, with real taps at 640x360 and 360x800 (page turned):
 * - T1: a newcomer sees the four steps and what is missing; each box leads to its section; young stay locked until barn
 *   and worker are there; everything is bought by tapping, and a double tap buys once.
 * - T2: animal cards: stage, level, growth, hunger, a pig's kg, price, advice; selling asks once more, a double tap sells nothing.
 * - T3: `livestock-open` with an id unfolds the panel on that card; the title button folds it; cards are refreshed in
 *   place and the scroll position stays.
 * - T4: store: kept amounts go out as one message, the crop that ran out is marked, "Bán hết" pays the total shown.
 * - T5: a guest sees everything and has nothing to trade with; the server's refusal is shown in words.
 * - T6: work done while away is kept until the farm is entered, with EXP and who is out of feed.
 * - T7: the garden's "Bán hết" warns about crops the animals eat and takes a second tap.
 * - T9: a running farm: on phones one line for the steps and a button for the kinds; the first card is whole without
 *   scrolling at every size.
 * - T10: a farm that only lacks the mill: a tap on the mill in the scene leads to buying it, once; the next tap says why
 *   it rests. The same from the box and from the store, where nothing moves under the finger; too little money; a guest.
 * - T8: texts >= 12px, touch targets >= 40px high, nothing wider than the panel.
 */

const SIZES = [
  { tag: "640x360", viewport: { width: 640, height: 360 }, phone: true },
  { tag: "360x800", viewport: { width: 360, height: 800 }, phone: true },
  { tag: "1280x800", viewport: { width: 1280, height: 800 }, phone: false },
];

type Sent = { action: string; crop?: string; amount?: number; requestId: number };
type Hook = {
  room: { sessionId: string; roomId: string; send(type: string, payload?: unknown): void };
  state: {
    players: Map<string, { money: number; xp: number }>;
    farm: { vegetables: Map<string, number> };
    livestock: { barns: string; animals: Map<string, { level: number }>; workers: unknown[]; hasMill: boolean; keep: Map<string, number> };
  };
  send(type: string, payload?: unknown): void;
  playerRender(id: string): unknown;
  livestock(): { ready: boolean; millLabel: string } | null;
  worldToScreen(x: number, y: number): { x: number; y: number } | null;
};
type TestWindow = { __GAME__?: Hook; __SENT__?: Sent[] };

let seq = 0;
const uniqueUser = () => `lp-${Date.now().toString(36)}-${seq++}`;
const send = (page: Page, type: string, payload?: unknown) =>
  page.evaluate(([t, p]) => (window as TestWindow).__GAME__!.send(t as string, p), [type, payload] as const);
const sentActions = (page: Page, action: string) => page.evaluate((a) => (window as TestWindow).__SENT__!.filter((m) => m.action === a), action);
const farm = (page: Page) =>
  page.evaluate(() => {
    const { state, room } = (window as TestWindow).__GAME__!;
    const l = state.livestock;
    return { money: state.players.get(room.sessionId)!.money, barns: l.barns, animals: l.animals.size, workers: l.workers.length, hasMill: l.hasMill };
  });
const scrollTop = (page: Page) => page.locator(".side-panel").evaluate((el) => el.scrollTop);

const animal = (species: LivestockSpecies, id: number, more: Partial<LivestockAnimal> = {}): LivestockAnimal => ({
  id, species, level: 1, meals: 0, kg: species === "pig" ? 10 : 0, eatUntil: 0, trough: 0, progress: 0, ready: 0, readyValue: 0, petUntil: 0, unweighed: 0,
  paid: getLivestockAnimal(species)!.price, ...more,
});
const fed = { eatUntil: Date.now() + 86_400_000 }; // the server cuts this to one whole meal
/** A shop save with this farm and garden warehouse, both run up to `at`. */
const saveOf = (livestock: Partial<LivestockSave>, { money = 5000, vegetables = {} as Record<string, number>, at = Date.now() } = {}) => {
  const garden = emptyFarmSave(at);
  garden.storage.vegetables = vegetables;
  return { version: 1, money, decorations: [], farm: garden, livestock: encodeLivestockSave({ ...emptyLivestockSave(at), ...livestock }) };
};
/** Every kind of animal, no worker near enough to change them: they eat a long time and nothing is due. */
const zoo = (): Partial<LivestockSave> => ({
  barns: ["coop", "pen", "sty", "cowshed"],
  nextId: 9,
  animals: [
    animal("chicken", 1, { level: 2, ...fed }),
    animal("chicken", 2, { level: 15, ...fed }),
    animal("duck", 3, { level: 9, meals: 3, ...fed }),
    animal("goat", 4, { level: 5, ...fed }),
    animal("sheep", 5, { level: 10 }),
    animal("pig", 6, { level: 9, kg: 112, ...fed }),
    animal("cow", 7, { level: 8, ...fed }),
    animal("pig", 8, { level: 15, kg: 145, ...fed }),
  ],
  workers: [{ look: "braids", freeAt: 0 }],
  mill: { crop: "", count: 0, endsAt: 0 },
});

/** The game with this save; the client says it knows the farm (T40's client does so by itself). */
async function play(browser: Browser, size: (typeof SIZES)[number], save: Record<string, unknown> | undefined, body: (page: Page, user: string) => Promise<void>, join?: (page: Page, user: string) => Promise<void>) {
  const context = await browser.newContext({ baseURL: TEST_CLIENT_URL, viewport: size.viewport, hasTouch: size.phone, isMobile: size.phone });
  const user = uniqueUser();
  try {
    if (save) await writeShopSave(user, save);
    const page = await context.newPage();
    await page.addInitScript(() => {
      Element.prototype.requestFullscreen = () => Promise.reject(new Error("off in tests")); // the first tap would resize the page
    });
    await page.route("**/matchmake/**", (route) => {
      if (route.request().method() !== "POST") return route.continue();
      return route.continue({ postData: JSON.stringify({ ...route.request().postDataJSON(), livestock: true }) });
    });
    await (join ?? joinAsHost)(page, user);
    await page.waitForFunction(() => {
      const g = (window as TestWindow).__GAME__!;
      return document.querySelector<HTMLElement>("#game-loading")!.hidden && g.playerRender(g.room.sessionId) !== null;
    });
    await page.evaluate(() => {
      const w = window as TestWindow;
      const { room } = w.__GAME__!;
      const real = room.send.bind(room);
      w.__SENT__ = [];
      room.send = (type, payload) => {
        if (type === "livestock_action") w.__SENT__!.push(payload as Sent);
        real(type, payload);
      };
    });
    const later = page.locator("#shift-overlay .link-btn");
    if (await later.isVisible()) await later.click();
    await body(page, user);
  } finally {
    await context.close();
    await rm(shopFile(user), { force: true });
    await rm(userFile(user), { force: true });
  }
}
async function enter(page: Page) {
  await send(page, "debug_warp", LIVESTOCK_ENTRY_SPAWN);
  await expect(page.locator("#livestock-panel")).toBeVisible();
  await expect(page.locator("#orders-panel")).toBeHidden();
}

/** The element is inside the visible part of the side panel, below its sticky header, and a tap on its middle reaches it. */
const reachable = (target: Locator) =>
  expect
    .poll(() =>
      target.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
        return !!hit && el.contains(hit);
      }),
    )
    .toBe(true);

/** The message is on screen, clear of the panel's sticky header. */
const reachableMsg = (page: Page) =>
  expect
    .poll(() =>
      page.locator("#livestock-msg").evaluate((el) => {
        el.style.pointerEvents = "auto"; // it lets taps through, so it has to be asked for
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
        el.style.pointerEvents = "";
        return hit === el;
      }),
    )
    .toBe(true);

for (const size of SIZES) {
  const { tag, phone } = size;
  const press = (target: Locator) => (phone ? target.tap() : target.click());
  /** Two quick taps on the same spot. */
  const pressTwice = async (page: Page, target: Locator) => {
    await target.scrollIntoViewIfNeeded();
    const box = (await target.boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    for (let i = 0; i < 2; i++) await (phone ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  };
  const shot = (page: Page, name: string) => page.screenshot({ path: `.agents/screenshots/t41-${tag}-${name}.png` });
  const tab = (page: Page, name: string) => page.locator(`.ls-tab[data-tab="${name}"]`);

  /** T8: what is on screen now is readable, big enough to touch and not cut off. */
  const checkLayout = async (page: Page, where: string) => {
    const bad = await page.evaluate((onPhone) => {
      const panel = document.querySelector<HTMLElement>("#livestock-panel")!;
      const side = panel.parentElement!;
      const out: string[] = [];
      if (side.scrollWidth > side.clientWidth) out.push(`side panel ${side.scrollWidth} > ${side.clientWidth}`);
      // Not looked at: the one-line log ends in "…", and the steps use the panel's own padding.
      for (const el of panel.querySelectorAll<HTMLElement>("*")) {
        if (!el.offsetWidth) continue;
        const name = `${el.tagName}.${el.className} "${el.textContent!.slice(0, 30)}"`;
        const ownText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
        const { fontSize } = getComputedStyle(el);
        if (ownText && parseFloat(fontSize) > 0 && parseFloat(fontSize) < 12) out.push(`${name} ${fontSize}`);
        if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth && !el.matches("#livestock-log, .ls-body")) out.push(`${name} cut ${el.scrollWidth} > ${el.clientWidth}`);
        if (onPhone && el.tagName === "BUTTON" && (el.offsetHeight < 40 || el.offsetWidth < 40)) out.push(`${name} ${el.offsetWidth}x${el.offsetHeight}`);
      }
      return out;
    }, phone);
    expect(bad, where).toEqual([]);
  };

  test.describe(tag, () => {
    test("T1: a newcomer is led from barn to worker to young to mill", async ({ browser }) => {
      test.setTimeout(90_000);
      const hen = getLivestockAnimal("chicken")!;
      const coop = getLivestockBarn("coop")!;
      const money = coop.price + LIVESTOCK_WORKER_PRICE + LIVESTOCK_MILL_PRICE + hen.price + 5;
      await play(browser, size, saveOf({}, { money }), async (page) => {
        await enter(page);
        const steps = page.locator(".ls-step");
        const box = (id: string) => page.locator(`.ls-alert[data-step="${id}"]`);
        const buy = (key: string) => page.locator(`[data-buy="${key}"]`);
        await expect(page.locator(".ls-step span")).toHaveText(["Chuồng", "Nhân viên", "Con giống", "Máy xay và nông sản"]);
        await expect(steps.nth(0)).toHaveClass(/next/);
        await expect(steps.nth(2)).toHaveClass(/locked/);
        await expect(box("barn")).toContainText("Chưa có chuồng");
        await expect(box("worker")).toContainText("Chưa có nhân viên");
        await expect(box("animal")).toBeHidden();
        await expect(box("feed")).toContainText("Chưa có máy xay");
        await shot(page, "new");
        await checkLayout(page, "newcomer");
        await expect(buy("chicken")).toBeDisabled();
        await expect(buy("chicken")).toContainText("Cần chuồng gà vịt trước");

        await press(box("barn"));
        await reachable(buy("coop"));
        await press(buy("coop"));
        await expect(steps.nth(0)).toHaveClass(/done/);
        await expect(box("barn")).toBeHidden();
        await expect(buy("chicken")).toContainText("Cần thuê nhân viên trước");

        await press(box("worker"));
        await reachable(page.locator('.ls-look[data-look="leaf_hat"]'));
        await shot(page, "worker");
        await press(page.locator('.ls-look[data-look="leaf_hat"]'));
        await pressTwice(page, buy("worker"));
        await expect(steps.nth(1)).toHaveClass(/done/);

        await press(box("animal"));
        await expect(buy("chicken")).toBeEnabled();
        await expect(buy("goat")).toContainText("Cần chuồng dê cừu trước");
        await pressTwice(page, buy("chicken"));
        await expect(steps.nth(2)).toHaveClass(/done/);
        await expect.poll(async () => (await farm(page)).money).toBe(LIVESTOCK_MILL_PRICE + 5);

        await press(box("feed"));
        await reachable(buy("mill"));
        await press(buy("mill"));
        await expect(buy("mill")).toContainText("Đã có");
        expect(await farm(page)).toEqual({ money: 5, barns: "coop", animals: 1, workers: 1, hasMill: true });
        for (const action of ["buy_barn", "hire_worker", "buy_animal", "buy_mill"]) expect(await sentActions(page, action), action).toHaveLength(1);

        // The mill is there but nothing to grind: the box leads to the crop.
        await expect(box("feed")).toContainText("Hết bắp, gà đang đói");
        await press(box("feed"));
        await expect(tab(page, "store")).toHaveClass(/selected/);
        await expect(page.locator('.ls-crop[data-crop="corn"]')).toHaveClass(/short/);
        await reachable(page.locator('.ls-crop[data-crop="corn"]'));
      });
    });

    test("T2: animal cards, and selling asks first", async ({ browser }) => {
      await play(browser, size, saveOf(zoo()), async (page) => {
        await enter(page);
        const card = (id: number) => page.locator(`.ls-card[data-id="${id}"]`);
        await expect(page.locator(".ls-card")).toHaveCount(8);
        await expect(card(1)).toContainText("Gà #1");
        await expect(card(1)).toContainText("Con non");
        await expect(card(1)).toContainText("Lv 2");
        await expect(card(1).locator(".ls-status")).toContainText(/No, ăn tiếp sau \d phút/);
        await expect(card(1).locator(".ls-hint")).toBeHidden();
        await expect(card(1).locator(".ls-sell")).toHaveText("Trả giống $5");
        await expect(card(2)).toContainText("Già");
        await expect(card(2).locator(".ls-hint")).toContainText("giữ thì vẫn cho sản phẩm");
        await expect(card(2).locator(".ls-sell")).toHaveText("Bán $200");
        await expect(card(5).locator(".ls-status")).toHaveText("Đói, chờ cám");
        await expect(card(6)).toContainText("112 kg");
        await expect(card(6).locator(".ls-hint")).toContainText("đúng tầm");
        await expect(card(6).locator(".ls-sell")).toHaveText("Bán $2,240");
        await expect(card(8).locator(".ls-hint")).toContainText("Đã già");
        expect(await card(3).locator(".ls-bar i").evaluate((el) => parseFloat(el.style.width))).toBeGreaterThanOrEqual(50);
        await shot(page, "animals");
        await checkLayout(page, "animals");
        // Nothing here feeds or collects.
        await expect(page.locator("#livestock-panel button", { hasText: /cho ăn|thu hoạch|nhặt/i })).toHaveCount(0);

        const pickKind = async (barn: string) => {
          if (phone) await press(page.locator("#livestock-pick"));
          await press(page.locator(`.ls-filter[data-barn="${barn}"]`));
          if (phone) await expect(page.locator(".ls-filters")).toBeHidden();
        };
        if (phone) {
          await press(page.locator("#livestock-pick"));
          await checkLayout(page, "kinds unfolded");
          await press(page.locator("#livestock-pick"));
        }
        await pickKind("sty");
        await expect(page.locator(".ls-card:visible")).toHaveCount(2);
        if (phone) await expect(page.locator("#livestock-pick")).toHaveText("Heo");
        await pickKind("");

        await pressTwice(page, card(2).locator(".ls-sell"));
        await page.waitForTimeout(450); // the second tap must not have answered the question
        await expect(card(2).locator(".ls-confirm")).toBeVisible();
        await expect(card(2).locator(".ls-confirm")).toContainText("Bán Gà #2 lấy $200?");
        await card(2).scrollIntoViewIfNeeded();
        await shot(page, "confirm");
        await checkLayout(page, "confirm");
        await press(card(2).locator(".ls-no"));
        await expect(card(2).locator(".ls-confirm")).toBeHidden();
        expect(await sentActions(page, "sell_animal")).toEqual([]);

        await press(card(2).locator(".ls-sell"));
        await page.waitForTimeout(450);
        await pressTwice(page, card(2).locator(".ls-yes"));
        await expect(card(2)).toHaveCount(0);
        await expect(page.locator("#livestock-msg")).toContainText("Đã bán gà: +$200");
        await reachableMsg(page);
        expect(await sentActions(page, "sell_animal")).toHaveLength(1);
        expect((await farm(page)).money).toBe(5200);
      });
    });

    test("T3: opened on one animal, refreshed in place, scroll kept", async ({ browser }) => {
      await play(browser, size, saveOf(zoo()), async (page) => {
        await enter(page);
        const open = (detail?: object) => page.evaluate((d) => window.dispatchEvent(new CustomEvent("livestock-open", { detail: d })), detail);
        await press(page.locator("#livestock-toggle"));
        await expect(page.locator(".ls-body")).toBeHidden();
        await open();
        await expect(page.locator(".ls-body")).toBeVisible();
        await press(tab(page, "shop"));
        await press(page.locator("#livestock-toggle"));
        await open({ id: 7 });
        const cow = page.locator('.ls-card[data-id="7"]');
        await expect(cow).toBeVisible();
        await reachable(cow.locator(".ls-head"));
        await expect(cow).toHaveClass(/ls-blink/);
        await shot(page, "opened-cow");
        await open({ id: 999 }); // sold meanwhile
        await expect(cow).toBeVisible();

        const top = await scrollTop(page);
        expect(top).toBeGreaterThan(0);
        const changes = await page.evaluate(async () => {
          const panel = document.querySelector("#livestock-panel")!;
          let built = 0;
          let all = 0;
          const watch = new MutationObserver((list) => {
            all += list.length;
            for (const m of list) built += [...m.addedNodes].filter((n) => n.nodeType === 1).length;
          });
          watch.observe(panel, { subtree: true, childList: true, attributes: true, characterData: true });
          await new Promise((r) => setTimeout(r, 3000));
          watch.disconnect();
          return { built, all };
        });
        expect(changes.built).toBe(0);
        expect(changes.all).toBeLessThan(40); // ten refreshes of eight cards: only what moved on
        expect(await scrollTop(page)).toBe(top);

        // Each page keeps its own place.
        await press(tab(page, "store"));
        await press(tab(page, "animals"));
        await expect(page.locator(".ls-card")).toHaveCount(8);
      });
    });

    test("T4: store: kept crops and selling the products", async ({ browser }) => {
      const save = {
        ...zoo(),
        feed: { corn: 500, wheat: 500, carrot: 500, potato: 500, sugarcane: 500 },
        keep: { corn: 20 },
        products: { egg: { count: 24, value: 700 }, wool: { count: 2, value: 166 } },
      };
      await play(browser, size, saveOf(save, { vegetables: { corn: 42 } }), async (page) => {
        await enter(page);
        await press(tab(page, "store"));
        const row = (crop: string) => page.locator(`.ls-crop[data-crop="${crop}"]`);
        await expect(page.locator('.ls-product[data-product="egg"] strong')).toHaveText("24");
        await expect(row("corn")).toContainText("kho 42");
        await expect(row("corn").locator(".ls-amount")).toHaveText("20");
        await expect(row("lettuce")).toHaveClass(/short/);
        await expect(row("wheat")).not.toHaveClass(/short/);
        // Neither feed nor crop: the row says what to plant.
        await expect(row("lettuce").getByText("Trồng xà lách ở vườn để có cám")).toBeVisible();
        await expect(page.locator(".ls-crop").getByText(/^Trồng/).filter({ visible: true })).toHaveCount(1);
        await shot(page, "store");
        await checkLayout(page, "store");

        const more = row("wheat").getByRole("button", { name: /nhiều/ });
        await more.evaluate((btn: HTMLElement) => [1, 2, 3].forEach(() => btn.click())); // quick taps
        await expect(row("wheat").locator(".ls-amount")).toHaveText("30");
        await expect.poll(() => page.evaluate(() => (window as TestWindow).__GAME__!.state.livestock.keep.get("wheat"))).toBe(30);
        expect((await sentActions(page, "set_keep")).map((m) => m.amount)).toEqual([30]);
        await press(row("corn").getByRole("button", { name: /ít/ }));
        await expect.poll(() => page.evaluate(() => (window as TestWindow).__GAME__!.state.livestock.keep.get("corn"))).toBe(10);
        await expect(row("corn").locator(".ls-amount")).toHaveText("10");
        await shot(page, "feed");

        const sellAll = page.locator("#livestock-sell-all");
        await expect(sellAll).toHaveText(/\+\$[\d,.]+[KM]?/);
        const total = Number((await sellAll.textContent())!.replace(/\D/g, ""));
        expect(total).toBeGreaterThanOrEqual(866);
        const { money } = await farm(page);
        await pressTwice(page, sellAll);
        await expect(sellAll).toBeDisabled();
        await expect.poll(async () => (await farm(page)).money).toBe(money + total);
        expect(await sentActions(page, "sell_products")).toHaveLength(1);
      });
    });

    test("T5: a guest looks but does not trade, and hears why", async ({ browser }) => {
      test.setTimeout(120_000);
      await play(browser, size, saveOf(zoo()), async (host, hostName) => {
        const roomId = await host.evaluate(() => (window as TestWindow).__GAME__!.room.roomId);
        await play(browser, size, undefined, async (page) => {
          await enter(page);
          await expect(page.locator("#livestock-guest")).toContainText(`mua bán là của ${hostName}`);
          await expect(page.locator(".ls-card")).toHaveCount(8);
          await expect(page.locator('.ls-card[data-id="6"]')).toContainText("giá $2,240");
          await expect(page.locator(".ls-sell:visible, .ls-confirm:visible")).toHaveCount(0);
          await shot(page, "guest");
          await checkLayout(page, "guest animals");
          await press(tab(page, "store"));
          await expect(page.locator(".ls-crop")).toHaveCount(6);
          await expect(page.locator("#livestock-sell-all:visible, .ls-step-btn:visible")).toHaveCount(0);
          await press(tab(page, "shop"));
          await expect(page.locator(".ls-buy:enabled")).toHaveCount(0);
          await expect(page.locator('[data-buy="chicken"]')).toContainText("Chỉ chủ trại mua được");
          await checkLayout(page, "guest shop");
          // Even a button forced open only gets the server's no, in words.
          await page.locator('[data-buy="chicken"]').evaluate((btn: HTMLButtonElement) => {
            btn.disabled = false;
            btn.click();
          });
          await expect(page.locator("#livestock-msg.bad")).toContainText("Chỉ chủ trại mới được làm việc này");
          await reachableMsg(page);
          await shot(page, "guest-refused");
          expect((await farm(page)).animals).toBe(8);
        }, (page, user) => joinAsGuest(page, roomId, user));
      });
    });

    test("T6: work done while away waits for the visit", async ({ browser }) => {
      test.setTimeout(90_000);
      const hens = [1, 2, 3].map((id) => animal("chicken", id, { level: 7 }));
      const save = saveOf({ barns: ["coop"], animals: hens, nextId: 4, workers: [{ look: "pigtails", freeAt: 0 }], mill: { crop: "", count: 0, endsAt: 0 } }, { vegetables: { corn: 10 }, at: Date.now() - 2 * 3600_000 });
      await play(browser, size, save, async (page) => {
        const news = page.locator("#livestock-away");
        // Told once, a few seconds after joining, while the player is still outside.
        await expect(news.locator("li").first()).toBeAttached({ timeout: 20_000 });
        await expect(page.locator("#livestock-panel")).toBeHidden();
        await page.waitForTimeout(1000);
        await enter(page);
        await expect(news).toBeVisible();
        await expect(news).toContainText(/Thu \d+ trứng gà, đáng \$[\d,.]+[KM]?/);
        await expect(news).toContainText("Xay cám từ 10 bắp");
        await expect(news).toContainText("Hết cám: gà");
        const xp = await page.evaluate(() => {
          const { state, room } = (window as TestWindow).__GAME__!;
          return state.players.get(room.sessionId)!.xp;
        });
        expect(xp).toBeGreaterThan(0);
        await expect(news).toContainText(`+${xp.toLocaleString("vi-VN")} EXP`);
        await shot(page, "away");
        await checkLayout(page, "away");
        // Still there after a walk outside, gone once closed.
        await send(page, "debug_warp", SHOP_ENTRY_SPAWN);
        await expect(page.locator("#livestock-panel")).toBeHidden();
        await enter(page);
        await expect(news).toBeVisible();
        await press(news.getByRole("button", { name: "Đóng" }));
        await expect(news).toBeHidden();
      });
    });

    test("T7: the garden warns before selling the animals' feed", async ({ browser }) => {
      const feed = { corn: 500, wheat: 500, carrot: 500, potato: 500, sugarcane: 500 };
      await play(browser, size, saveOf({ ...zoo(), feed }, { vegetables: { corn: 42 } }), async (page) => {
        await send(page, "debug_warp", FARM_ENTRY_SPAWN);
        await expect(page.locator("#farm-panel")).toBeVisible();
        await expect(page.locator("#livestock-panel")).toBeHidden();
        await press(page.locator('.farm-tab[data-tab="store"]'));
        const sell = page.locator("#farm-sell-all");
        const corn = () => page.evaluate(() => (window as TestWindow).__GAME__!.state.farm.vegetables.get("corn") ?? 0);
        await expect(page.locator("#farm-sell-warn")).toContainText("42 bắp để làm cám cho gà");
        await pressTwice(page, sell);
        await expect(sell).toContainText("Bấm lần nữa để bán hết");
        await shot(page, "garden-warning");
        await page.waitForTimeout(500);
        expect(await corn()).toBe(42);
        await press(sell);
        await expect.poll(corn).toBe(0);
        await expect(page.locator("#farm-sell-warn")).toBeHidden();
      });
    });

    test("T9: a running farm shows its first animal without scrolling", async ({ browser }) => {
      const inView = (page: Page) =>
        page.locator(".ls-card").first().evaluate((card) => {
          const { left, right, top, bottom } = card.getBoundingClientRect();
          const middle = [(left + right) / 2, (top + bottom) / 2];
          // All four edges (the page may be turned), so nothing of it is cut off or covered.
          const edges = [[left + 6, middle[1]], [right - 6, middle[1]], [middle[0], top + 6], [middle[0], bottom - 6]];
          return card.closest(".side-panel")!.scrollTop === 0 && edges.every(([x, y]) => card.contains(document.elementFromPoint(x, y)));
        });
      const line = (page: Page) => page.locator(".ls-now");
      const all = { corn: 500, wheat: 500, carrot: 500, lettuce: 500, potato: 500, sugarcane: 500 };
      await play(browser, size, saveOf(zoo()), async (page) => {
        await enter(page);
        await expect(page.locator(".ls-card")).toHaveCount(8);
        await expect.poll(() => inView(page)).toBe(true);
        await shot(page, "running-short");
        await expect(page.locator(".ls-steps")).toBeVisible({ visible: !phone });
        if (phone) {
          await expect(page.locator(".ls-alert:visible")).toHaveCount(1);
          expect((await line(page).evaluate((el) => (el as HTMLElement).offsetHeight))).toBe(40);
          await expect(page.locator(".ls-alert:visible .ls-short")).toHaveText("Hết cám: gà, vịt, dê, cừu, heo, bò");
          await press(page.locator(".ls-alert:visible"));
          await expect(tab(page, "store")).toHaveClass(/selected/);
        }
      });
      await play(browser, size, saveOf({ ...zoo(), feed: all }), async (page) => {
        await enter(page);
        await expect.poll(() => inView(page)).toBe(true);
        if (phone) await expect(page.locator("#livestock-calm")).toBeVisible();
        await checkLayout(page, "running");
        await shot(page, "running");
        // The guest reads who may trade below the cards.
        const roomId = await page.evaluate(() => (window as TestWindow).__GAME__!.room.roomId);
        await play(browser, size, undefined, async (guest) => {
          await enter(guest);
          await expect.poll(() => inView(guest)).toBe(true);
          await expect(guest.locator("#livestock-guest")).toBeVisible();
        }, (guest, user) => joinAsGuest(guest, roomId, user));
      });
    });

    test("T10: the mill is found, bought once and explains itself", async ({ browser }) => {
      test.setTimeout(180_000);
      const price = formatMoneyFull(LIVESTOCK_MILL_PRICE);
      const ready: Partial<LivestockSave> = { barns: ["coop"], nextId: 2, animals: [animal("chicken", 1)], workers: [{ look: "braids", freeAt: 0 }] };
      const picture = (page: Page, name: string) => page.screenshot({ path: `.claude/screenshots/t45-${tag}-${name}.png` });
      const box = (page: Page) => page.locator('.ls-alert[data-step="feed"]');
      const buy = (page: Page) => page.locator('[data-buy="mill"]');
      const buyInStore = (page: Page) => page.locator('[data-buy="mill-store"]');
      const card = (page: Page) => page.locator('[data-section="millwork"]');
      const sign = (page: Page) => page.evaluate(() => (window as TestWindow).__GAME__!.livestock()!.millLabel);
      const enterDrawn = async (page: Page) => {
        await enter(page);
        await send(page, "debug_weather", { slot: 0 });
        await expect.poll(() => page.evaluate(() => (window as TestWindow).__GAME__!.livestock()?.ready), { timeout: 20_000 }).toBe(true);
        await page.waitForTimeout(3000); // full daylight for the pictures
      };
      const tapMill = async (page: Page) => {
        const at = await page.evaluate(([x, y]) => (window as TestWindow).__GAME__!.worldToScreen(x, y)!, [LIVESTOCK.x + MILL.x, MILL.y - 20]);
        await (phone ? page.touchscreen.tap(at.x, at.y) : page.mouse.click(at.x, at.y));
      };
      /** Nothing of the box's text is cut off (on phones it has two lines). */
      const whole = (page: Page) => box(page).evaluate((el) => [el, ...el.children].every((n) => !n.clientHeight || n.scrollHeight <= n.clientHeight + 1));
      /** Its top left corner as the player sees it; on a turned page (360x800) that is the top right one. */
      const place = (target: Locator) =>
        target.evaluate((el, turned) => {
          const { left, right, top } = el.getBoundingClientRect();
          return [turned ? right : left, top];
        }, size.viewport.width < size.viewport.height);
      const still = async (target: Locator, before: number[]) => {
        const after = await place(target);
        expect(Math.hypot(after[0] - before[0], after[1] - before[1]), "moved under the finger").toBeLessThan(2);
      };

      await play(browser, size, saveOf(ready), async (page) => {
        await enterDrawn(page);
        await expect.poll(() => sign(page)).toContain("chạm để mua");
        await expect(box(page)).toContainText(`Mua máy xay cám ${price}`);
        expect(await whole(page)).toBe(true);
        await picture(page, "no-mill");
        await checkLayout(page, "no mill");
        await tapMill(page);
        await expect(tab(page, "shop")).toHaveClass(/selected/);
        await expect(page.locator('[data-page="shop"] .ls-section').first()).toHaveAttribute("data-section", "mill");
        await expect(buy(page)).toBeEnabled();
        await expect(buy(page)).toContainText(price);
        await reachable(buy(page));
        await page.waitForTimeout(1500); // the blink
        await picture(page, "shop");
        await checkLayout(page, "the mill in the shop");
        const before = await place(buy(page));
        await pressTwice(page, buy(page));
        await expect(buy(page)).toContainText("Đã có");
        await still(buy(page), before);
        expect(await sentActions(page, "buy_mill")).toHaveLength(1);
        expect(await farm(page)).toMatchObject({ money: 5000 - LIVESTOCK_MILL_PRICE, hasMill: true });
        await picture(page, "bought");

        await tapMill(page);
        await expect(tab(page, "store")).toHaveClass(/selected/);
        await expect(card(page).locator(".ls-mill-state")).toHaveText("Đang nghỉ: thiếu bắp cho gà");
        await expect(card(page).locator(".ls-mill-todo")).toHaveText("Trồng bắp ở vườn rồi thu hoạch");
        await reachable(card(page).locator(".ls-mill-state"));
        await expect(buyInStore(page)).toBeHidden();
        await page.waitForTimeout(1500);
        await picture(page, "resting");
        await checkLayout(page, "a resting mill");
      });

      // From the box to the shop; then from the store, with corn that is all kept back.
      await play(browser, size, saveOf({ ...ready, keep: { corn: 10 } }, { vegetables: { corn: 10 } }), async (page) => {
        await enterDrawn(page);
        await press(box(page));
        await reachable(buy(page));
        await press(tab(page, "store"));
        await expect(card(page)).toContainText("Chưa có máy xay cám");
        await buyInStore(page).scrollIntoViewIfNeeded();
        await reachable(buyInStore(page));
        await picture(page, "store-buy");
        await checkLayout(page, "the mill in the store");
        const next = page.locator('[data-section="feed"]');
        const before = await place(next);
        await pressTwice(page, buyInStore(page));
        await expect(card(page).locator(".ls-mill-state")).toHaveText("Đang nghỉ: đang giữ lại hết bắp cho gà");
        await still(next, before);
        expect(await sentActions(page, "buy_mill")).toHaveLength(1);
        expect((await farm(page)).money).toBe(5000 - LIVESTOCK_MILL_PRICE);
        await press(page.locator('.ls-crop[data-crop="corn"] .ls-step-btn').first());
        await expect(card(page).locator(".ls-mill-state")).toHaveText(/^Đang xay 10 bắp thành 60 phần cám, còn \d+ giây$/, { timeout: 20_000 });
        await tapMill(page);
        await reachable(card(page).locator(".ls-mill-state"));
        await page.waitForTimeout(1500);
        await picture(page, "running");
        await checkLayout(page, "a running mill");
      });

      // Too little money, and a guest who can only look.
      await play(browser, size, saveOf(ready, { money: LIVESTOCK_MILL_PRICE - 5 }), async (page) => {
        await enterDrawn(page);
        await tapMill(page);
        await expect(buy(page)).toBeDisabled();
        await expect(buy(page)).toContainText("Còn thiếu $5");
        await press(tab(page, "store"));
        await expect(buyInStore(page)).toBeDisabled();
        await expect(buyInStore(page)).toContainText("Còn thiếu $5");
        const roomId = await page.evaluate(() => (window as TestWindow).__GAME__!.room.roomId);
        await play(browser, size, undefined, async (guest) => {
          await enterDrawn(guest);
          await expect.poll(() => sign(guest)).toContain("chưa có");
          await expect(box(guest)).toContainText("chủ trại mua được");
          await expect(box(guest).locator(".ls-offer")).toBeHidden();
          expect(await box(guest).innerText()).not.toContain("$");
          expect(await whole(guest)).toBe(true);
          await picture(guest, "guest");
          await tapMill(guest);
          await expect(buy(guest)).toBeDisabled();
          await expect(buy(guest)).toContainText("Chỉ chủ trại mua được");
          await press(tab(guest, "store"));
          await expect(card(guest)).toContainText("Chưa có máy xay cám, chỉ chủ trại mua được");
          await expect(buyInStore(guest)).toBeHidden();
          await checkLayout(guest, "guest without a mill");
        }, (guest, user) => joinAsGuest(guest, roomId, user));
      });
    });
  });
}
