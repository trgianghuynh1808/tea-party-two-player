import { expect, test, type Page } from "@playwright/test";
import { getVenue } from "@boba/shared";
import { joinAsHost, startRestaurantShift } from "./helpers";

type ChefRender = {
  x: number;
  y: number;
  textureKey: string;
  frame: number | string;
  bubbleVisible: boolean;
  bubbleWant: string;
  bubbleScale: number;
  bubbleDx: number;
  bubbleDy: number;
} | null;

/** A dish the chef never makes. */
const PLAYER_DISH = "salad";

type ChefState = { x: number; y: number; want: string; held: string; direction: string };
type Win = {
  __GAME__?: {
    send(type: string, payload?: unknown): void;
    state: {
      phase: string;
      orders: { drinks: string; servedMask: number }[];
      chef: ChefState;
      servedCount: number;
      shiftEarnings: number;
    };
    chefRender(): ChefRender;
  };
  __chefSeen?: { want: string[]; held: string[] };
};

/** Record every distinct chef.want / chef.held value seen, sampled every 100 ms inside the page. */
async function startSampling(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as Win;
    const seen = { want: [] as string[], held: [] as string[] };
    w.__chefSeen = seen;
    const add = (list: string[], v: string) => {
      if (!list.includes(v)) list.push(v);
    };
    setInterval(() => {
      const s = w.__GAME__?.state;
      if (!s) return;
      add(seen.want, s.chef.want);
      add(seen.held, s.chef.held);
    }, 100);
  });
}

const readSeen = (page: Page) => page.evaluate(() => (window as unknown as Win).__chefSeen!);

const startShift = (page: Page, venue: string) =>
  page.evaluate((v) => (window as unknown as Win).__GAME__!.send("start_shift", { venue: v }), venue);

test("T1: chef makes a latte end to end and serves it for the shift earnings", async ({ page }) => {
  test.setTimeout(90_000);
  await joinAsHost(page, `chef-${Date.now()}`);
  await startSampling(page);
  await startShift(page, "restaurant");
  await page.waitForFunction(() => ((window as unknown as Win).__GAME__?.state.phase ?? "") === "playing", undefined, {
    timeout: 20_000,
  });
  // Dishes only players can cook take every customer place of the shift, so nobody else comes in: with random customers,
  // 1 run in 7 had another glass drink ordered and the chef was rightly still busy when the last check gave up.
  await page.evaluate(
    ({ places, dish }) => {
      const g = (window as unknown as Win).__GAME__!;
      for (let i = 0; i < places; i++) g.send("debug_order", { drinks: [dish] });
      g.send("debug_order", { drinks: ["latte"] });
    },
    { places: getVenue("restaurant").maxOrders, dish: PLAYER_DISH },
  );

  await page.waitForFunction(() => ((window as unknown as Win).__GAME__?.state.servedCount ?? 0) >= 1, undefined, {
    timeout: 70_000,
  });
  const seen = await readSeen(page);

  for (const want of ["glass", "food:coffee", "process:brew", "food:milk", "serve"]) {
    expect(seen.want, `chef.want must reach "${want}"`).toContain(want);
  }
  for (const held of ["glass", "glass:coffee.brew", "glass:coffee.brew+milk"]) {
    expect(seen.held, `chef.held must reach "${held}"`).toContain(held);
  }

  const earned = await page.evaluate(() => (window as unknown as Win).__GAME__!.state.shiftEarnings);
  expect(earned).toBeGreaterThanOrEqual(20);

  // Back to idle with only the players' dishes left, and it leaves those alone.
  await page.waitForFunction(
    () => {
      const chef = (window as unknown as Win).__GAME__?.state.chef;
      return chef?.want === "" && chef.held === "";
    },
    undefined,
    { timeout: 30_000 },
  );
  const left = await page.evaluate(() => (window as unknown as Win).__GAME__!.state.orders.map((o) => o.drinks));
  expect(left).toEqual(Array(getVenue("restaurant").maxOrders).fill(PLAYER_DISH));
  const end = await page.evaluate(() => (window as unknown as Win).__GAME__!.state.chef);
  expect(end.held).toBe("");
  expect(end.want).toBe("");
});

test("T2: chef is present from the start and shows a thought bubble", async ({ page }) => {
  test.setTimeout(90_000);
  await joinAsHost(page, `chef-vis-${Date.now()}`);

  await page.waitForFunction(() => (window as unknown as Win).__GAME__?.chefRender()?.textureKey.startsWith("fashion-"), undefined, { timeout: 15_000 });
  const before = await page.evaluate(() => (window as unknown as Win).__GAME__!.chefRender()!);
  expect(before.textureKey).toMatch(/^fashion-/);
  expect(before.bubbleVisible).toBe(false);
  expect(Number.isFinite(before.x)).toBe(true);
  expect(Number.isFinite(before.y)).toBe(true);

  await startShift(page, "restaurant");
  await page.waitForFunction(() => ((window as unknown as Win).__GAME__?.state.phase ?? "") === "playing", undefined, {
    timeout: 20_000,
  });
  await page.evaluate(() => (window as unknown as Win).__GAME__!.send("debug_order", { drinks: ["orange_juice"] }));

  await page.waitForFunction(() => (window as unknown as Win).__GAME__?.chefRender()?.bubbleVisible === true, undefined, {
    timeout: 30_000,
  });
  const during = await page.evaluate(() => {
    const g = (window as unknown as Win).__GAME__!;
    return { render: g.chefRender()!, chef: { x: g.state.chef.x, y: g.state.chef.y, want: g.state.chef.want } };
  });
  expect(during.render.bubbleWant).not.toBe("");
  expect(during.render.bubbleWant).toBe(during.chef.want);
  expect(during.render.bubbleScale).toBeGreaterThan(0);
  expect(during.render.bubbleScale).toBeLessThan(1);
  expect(Math.hypot(during.render.x - during.chef.x, during.render.y - during.chef.y)).toBeLessThan(60);
  // Bubble sits beside the head (clear of the held cup), level with it.
  expect(Math.abs(during.render.bubbleDx)).toBeGreaterThanOrEqual(40);
  expect(Math.abs(during.render.bubbleDx)).toBeLessThanOrEqual(60);
  expect(Math.abs(during.render.bubbleDy)).toBeLessThanOrEqual(20);
});

test("T3: restaurant orders panel labels the drink the chef is making and clears it once served", async ({ page }) => {
  test.setTimeout(90_000);
  await joinAsHost(page, `chef-menu-${Date.now()}`);
  await startRestaurantShift(page);
  await page.evaluate(() => (window as unknown as Win).__GAME__!.send("debug_order", { drinks: ["latte"] }));

  const badge = page.locator("#orders-panel .order-drink.staff-making .staff-badge").first();
  await badge.waitFor({ timeout: 40_000 });
  await expect(badge).toContainText("Đầu bếp");

  await page.waitForFunction(() => ((window as unknown as Win).__GAME__?.state.servedCount ?? 0) >= 1, undefined, {
    timeout: 70_000,
  });
  await expect(page.locator("#orders-panel .order-drink.served .staff-badge")).toBeHidden();
});

test("T4: chef stays idle during a tea-shop shift", async ({ page }) => {
  test.setTimeout(60_000);
  await joinAsHost(page, `chef-shop-${Date.now()}`);
  await startSampling(page);
  await startShift(page, "shop");
  await page.waitForFunction(() => ((window as unknown as Win).__GAME__?.state.orders.length ?? 0) > 0, undefined, {
    timeout: 20_000,
  });

  const first = await page.evaluate(() => (window as unknown as Win).__GAME__!.state.chef);
  await page.waitForTimeout(6000);
  const seen = await readSeen(page);
  const now = await page.evaluate(() => (window as unknown as Win).__GAME__!.state.chef);

  expect(seen.want).toEqual([""]);
  expect(seen.held).toEqual([""]);
  expect(now.x).toBe(first.x);
  expect(now.y).toBe(first.y);
});
