import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { FARM_ENTRY_SPAWN, LIVESTOCK_ENTRY_SPAWN, SHOP_ENTRY_SPAWN, emptyFarmSave, emptyLivestockSave, encodeLivestockSave, type LivestockAnimal } from "@boba/shared";
import { joinAsHost, writeShopSave } from "./helpers";
import { makeAnimal } from "./livestockSave";

/**
 * From the garden to the wallet, nothing sent by hand: only the hired workers and taps on the panel. Meals last minutes,
 * so the save starts a few seconds before the moments that matter.
 * - T1: corn ripens, is harvested (and sown again), ground and fed; a teen grows up; an egg is collected and sold; an old
 *   hen is sold for its meat and a pig by its weight.
 * - T2: the workers go on while the host is elsewhere, and after everybody left the room; the next visit sums it up.
 * (Rules and long absences: unit-tests/livestock*.test.ts; guests, restarts and older clients: unit-tests/rooms/.)
 */

type Hook = {
  room: { sessionId: string };
  state: {
    players: Map<string, { money: number; xp: number }>;
    farm: { vegetables: Map<string, number>; seeds: Map<string, number> };
    livestock: { animals: Map<string, { level: number; kg: number; eatUntil: number }>; feed: Map<string, number>; productCounts: Map<string, number>; millEndsAt: number };
  };
  send(type: string, payload?: unknown): void;
  mapFrameStats(): { area: string } | null;
};
type Win = { __GAME__?: Hook };

const user = (tag: string) => `${tag}${Math.random().toString(36).slice(2, 9)}`;
const send = (page: Page, type: string, payload?: unknown) => page.evaluate(([t, p]) => (window as Win).__GAME__!.send(t as string, p), [type, payload] as const);
const goTo = async (page: Page, spot: { x: number; y: number }, area: string) => {
  await send(page, "debug_warp", spot);
  await expect.poll(() => page.evaluate(() => (window as Win).__GAME__!.mapFrameStats()?.area)).toBe(area);
};
const look = (page: Page) =>
  page.evaluate(() => {
    const { state, room } = (window as Win).__GAME__!;
    const { money, xp } = state.players.get(room.sessionId)!;
    const { animals, feed, productCounts, millEndsAt } = state.livestock;
    return {
      money, xp, corn: state.farm.vegetables.get("corn") ?? 0, seeds: state.farm.seeds.get("corn") ?? 0,
      feed: feed.get("corn") ?? 0, milling: millEndsAt > 0, eggs: productCounts.get("egg") ?? 0,
      animals: Object.fromEntries([...animals].map(([id, { level, kg, eatUntil }]) => [id, { level, kg, eatUntil }])),
    };
  });

async function open(browser: Browser, save: Record<string, unknown>): Promise<Page> {
  const name = user("lsc");
  await writeShopSave(name, { version: 1, money: 1000, decorations: [], tiles: {}, ...save });
  const page = await (await browser.newContext({ viewport: { width: 640, height: 360 }, isMobile: true, hasTouch: true })).newPage();
  // The first tap would go fullscreen and resize the page.
  await page.addInitScript(() => (Element.prototype.requestFullscreen = () => Promise.reject(new Error("off in tests"))));
  await joinAsHost(page, name, "Linh");
  await page.waitForFunction(() => !!(window as Win).__GAME__?.mapFrameStats());
  return page;
}
const farmOf = (now: number, animals: LivestockAnimal[], feed: Record<string, number> = {}) => {
  const farm = emptyLivestockSave(now);
  Object.assign(farm, { barns: ["coop", "sty"], animals, nextId: 10, feed, mill: { crop: "", count: 0, endsAt: 0 }, workers: [{ look: "braids", freeAt: now }] });
  return encodeLivestockSave(farm);
};

test("T1: garden, mill, meals, growing up, eggs, meat and a pig by weight", async ({ browser }) => {
  test.setTimeout(240_000);
  const now = Date.now();
  const garden = emptyFarmSave(now);
  garden.plots.slice(0, 12).forEach((plot) => Object.assign(plot, { owned: true, tilled: true, crop: { species: "corn", phase: "mature", phaseEndsAt: now + 25_000 } }));
  garden.storage.seeds = { corn: 4 };
  for (let i = 0; i < 4; i++) garden.workers.push({ nextActAt: now, appearance: "sunflower" });
  const hungrySoon = { trough: 0, meals: 0 };
  const animals = [
    makeAnimal(1, "chicken", now, { level: 6, eatUntil: now + 20_000, ...hungrySoon }),
    makeAnimal(2, "chicken", now, { level: 9, eatUntil: now + 22_000, ...hungrySoon }),
    makeAnimal(3, "chicken", now, { level: 15, eatUntil: now + 400_000, ...hungrySoon }),
    makeAnimal(4, "pig", now, { level: 9, kg: 112, eatUntil: now + 24_000, ...hungrySoon }),
  ];
  const page = await open(browser, { farm: garden, livestock: farmOf(now, animals) });
  await goTo(page, LIVESTOCK_ENTRY_SPAWN, "livestock");
  const start = await look(page);
  expect(start.feed).toBe(0);
  const line = page.locator('.ls-alert[data-step="feed"]');
  await expect(line).toContainText("Hết cám: gà");

  // Ripe corn goes to the warehouse, the seeds into the ground, the corn through the mill.
  await expect.poll(async () => (await look(page)).milling, { timeout: 90_000, intervals: [300] }).toBe(true);
  // Ground, carried over and eaten: the teen has grown up, the hen has laid an egg, both are eating again.
  await expect
    .poll(async () => {
      const { animals: herd, eggs } = await look(page);
      return { grown: herd[1].level, eats: herd[1].eatUntil > Date.now() && herd[2].eatUntil > Date.now(), eggs };
    }, { timeout: 100_000, intervals: [500] })
    .toEqual({ grown: 7, eats: true, eggs: 1 });
  await expect(page.locator('.ls-card[data-id="1"]')).toContainText("Trưởng thành");
  await expect(line).not.toContainText("gà"); // only the pig's potatoes are missing now
  await expect.poll(async () => (await look(page)).seeds, { timeout: 60_000 }).toBe(0);
  expect((await look(page)).xp).toBeGreaterThan(start.xp);

  const paid = async (target: Locator, amount: number) => {
    const { money } = await look(page);
    await target.tap();
    await expect.poll(async () => (await look(page)).money).toBe(money + amount);
  };
  await page.locator('.ls-tab[data-tab="store"]').tap();
  const sellAll = page.locator("#livestock-sell-all");
  await expect(sellAll).toContainText("Bán hết");
  await paid(sellAll, Number((await sellAll.textContent())!.replace(/\D/g, "")));
  await page.locator('.ls-tab[data-tab="animals"]').tap();
  for (const [id, label, price] of [[3, "Bán $200", 200], [4, "Bán $2.320", 2320]] as const) { // 112 kg and one meal of 4 kg
    const card = page.locator(`.ls-card[data-id="${id}"]`);
    await expect(card.locator(".ls-sell")).toHaveText(label);
    await card.locator(".ls-sell").tap();
    await page.waitForTimeout(500); // the first moment of the question ignores taps
    await paid(card.locator(".ls-yes"), price);
    await expect(card).toHaveCount(0);
  }
  await page.context().close();
});

test("T2: the workers go on without the host in the farm, and without anybody in the room", async ({ browser }) => {
  test.setTimeout(180_000);
  const now = Date.now();
  const hen = (id: number, seconds: number) => makeAnimal(id, "chicken", now, { level: 9, meals: 0, trough: 0, eatUntil: now + seconds * 1000 });
  const page = await open(browser, { livestock: farmOf(now, [hen(1, 25), hen(2, 90)], { corn: 60 }) });
  await goTo(page, LIVESTOCK_ENTRY_SPAWN, "livestock");
  await goTo(page, FARM_ENTRY_SPAWN, "farm");
  await goTo(page, SHOP_ENTRY_SPAWN, "shop");
  await expect.poll(async () => (await look(page)).eggs, { timeout: 40_000 }).toBe(1);
  // Told about it (at most 5 s later): what was not told yet would be told with the news of the absence.
  await expect(page.locator("#livestock-away li").first()).toBeAttached();
  expect(Date.now() - now, "the second egg is laid after leaving").toBeLessThan(85_000);

  await page.evaluate(() => document.querySelector<HTMLButtonElement>("#leave-btn")!.click());
  await expect(page.locator("#lobby-main")).toBeVisible();
  await page.waitForTimeout(Math.max(0, now + 115_000 - Date.now()));
  await page.locator("#create-btn").tap();
  await page.waitForFunction(() => !!(window as Win).__GAME__?.mapFrameStats());
  await expect.poll(async () => (await look(page)).eggs).toBe(2);
  const news = page.locator("#livestock-away");
  await expect(news.locator("li").first()).toBeAttached({ timeout: 20_000 });
  await goTo(page, LIVESTOCK_ENTRY_SPAWN, "livestock");
  await expect(news).toContainText("Thu 1 trứng gà"); // the first one was no news from an absence
  await page.context().close();
});
