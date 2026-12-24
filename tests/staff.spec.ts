import { expect, test, type Page } from "@playwright/test";
import { cupContents, matchDrink } from "@boba/shared";
import { joinAsHost } from "./helpers";

type StaffRender = {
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

type StaffState = { x: number; y: number; want: string; held: string; direction: string };
type Win = {
  __GAME__?: {
    send(type: string, payload?: unknown): void;
    state: {
      phase: string;
      orders: { length: number; some(fn: (o: { staffMask: number }) => boolean): boolean };
      servedCount: number;
      staff: StaffState;
      stations: { get(id: string): { item: string } | undefined };
    };
    staffRender(): StaffRender;
  };
  __staffSeen?: { want: string[]; held: string[]; counter: string[] };
};

const COUNTERS = ["counter_1", "counter_2", "counter_3", "counter_4", "counter_5"];

/** Record every distinct staff.want / staff.held / counter item seen, sampled every 100 ms inside the page. */
async function startSampling(page: Page): Promise<void> {
  await page.evaluate((counters) => {
    const w = window as unknown as Win;
    const seen = { want: [] as string[], held: [] as string[], counter: [] as string[] };
    w.__staffSeen = seen;
    const add = (list: string[], v: string) => {
      if (!list.includes(v)) list.push(v);
    };
    setInterval(() => {
      const s = w.__GAME__?.state;
      if (!s) return;
      add(seen.want, s.staff.want);
      add(seen.held, s.staff.held);
      for (const id of counters) add(seen.counter, s.stations.get(id)?.item ?? "");
    }, 100);
  }, COUNTERS);
}

const readSeen = (page: Page) => page.evaluate(() => (window as unknown as Win).__staffSeen!);

const startShift = (page: Page, venue: string) =>
  page.evaluate((v) => (window as unknown as Win).__GAME__!.send("start_shift", { venue: v }), venue);

const waitForOrder = (page: Page) =>
  page.waitForFunction(() => ((window as unknown as Win).__GAME__?.state.orders.length ?? 0) > 0, undefined, { timeout: 20_000 });

const waitForPlaying = (page: Page) =>
  page.waitForFunction(() => ((window as unknown as Win).__GAME__?.state.phase ?? "") === "playing", undefined, {
    timeout: 20_000,
  });

test("T1: staff makes the whole cup and delivers it, never setting one on a counter", async ({ page }) => {
  test.setTimeout(90_000);
  await joinAsHost(page, `staff-${Date.now()}`);
  await startSampling(page);
  await startShift(page, "shop");
  await waitForPlaying(page);
  await page.evaluate(() => (window as unknown as Win).__GAME__!.send("debug_order", { drinks: ["milk_tea_pearl"] }));

  await page.waitForFunction(() => ((window as unknown as Win).__GAME__?.state.servedCount ?? 0) >= 1, undefined, {
    timeout: 80_000,
  });
  const seen = await readSeen(page);

  expect(seen.want).toContain("cup");
  expect(seen.want).toContain("serve");
  const fullCups = seen.held.filter((item) => matchDrink(cupContents(item)) !== undefined);
  expect(fullCups.length, `held cups seen: ${JSON.stringify(seen.held)}`).toBeGreaterThan(0);
  expect(seen.counter.every((item) => item === "")).toBe(true);
});

test("T2: orders panel labels the drink the staff is making and clears it once served", async ({ page }) => {
  test.setTimeout(90_000);
  await joinAsHost(page, `staff-menu-${Date.now()}`);
  await startShift(page, "shop");
  await waitForPlaying(page);
  await page.evaluate(() => (window as unknown as Win).__GAME__!.send("debug_order", { drinks: ["juice_orange"] }));

  const making = page.locator("#orders-panel .order-drink.staff-making");
  await making.first().waitFor({ timeout: 30_000 });
  await expect(making.first().locator(".staff-badge")).toContainText("Nhân viên");
  const hasStaffMask = await page.evaluate(() => (window as unknown as Win).__GAME__!.state.orders.some((o) => o.staffMask !== 0));
  expect(hasStaffMask).toBe(true);

  await page.waitForFunction(() => ((window as unknown as Win).__GAME__?.state.servedCount ?? 0) >= 1, undefined, {
    timeout: 60_000,
  });
  await expect(page.locator("#orders-panel .order-drink.served .staff-badge")).toBeHidden();
});

test("T3: no staff work during a restaurant shift", async ({ page }) => {
  test.setTimeout(60_000);
  await joinAsHost(page, `staff-rest-${Date.now()}`);
  await startSampling(page);
  await startShift(page, "restaurant");
  await waitForOrder(page);
  await page.waitForTimeout(6000);

  const seen = await readSeen(page);
  expect(seen.want).toEqual([""]);
  expect(seen.held).toEqual([""]);
  expect(seen.counter.filter((item) => item.startsWith("cup"))).toEqual([]);
});

test("T4: staff is present and shows a thought bubble", async ({ page }) => {
  test.setTimeout(90_000);
  await joinAsHost(page, `staff-vis-${Date.now()}`);

  await page.waitForFunction(() => (window as unknown as Win).__GAME__?.staffRender()?.textureKey.startsWith("fashion-"), undefined, { timeout: 15_000 });
  const before = await page.evaluate(() => {
    const g = (window as unknown as Win).__GAME__!;
    return { render: g.staffRender(), staff: { x: g.state.staff.x, y: g.state.staff.y } };
  });
  expect(before.render).not.toBeNull();
  expect(before.render!.textureKey).toMatch(/^fashion-/);
  expect(before.render!.x).toBeGreaterThanOrEqual(0);
  expect(before.render!.x).toBeLessThanOrEqual(960);
  expect(before.render!.y).toBeGreaterThanOrEqual(0);
  expect(before.render!.y).toBeLessThanOrEqual(600);
  expect(before.render!.bubbleVisible).toBe(false);

  await startShift(page, "shop");
  await page.waitForFunction(() => (window as unknown as Win).__GAME__?.staffRender()?.bubbleVisible === true, undefined, {
    timeout: 30_000,
  });
  const during = await page.evaluate(() => {
    const g = (window as unknown as Win).__GAME__!;
    return { render: g.staffRender()!, staff: { x: g.state.staff.x, y: g.state.staff.y, want: g.state.staff.want } };
  });
  expect(during.render.bubbleWant).not.toBe("");
  expect(during.render.bubbleWant).toBe(during.staff.want);
  expect(during.render.bubbleScale).toBeGreaterThan(0);
  expect(during.render.bubbleScale).toBeLessThan(1);
  expect(Math.hypot(during.render.x - during.staff.x, during.render.y - during.staff.y)).toBeLessThan(60);
  // Bubble sits beside the head (clear of the held cup), level with it.
  expect(Math.abs(during.render.bubbleDx)).toBeGreaterThanOrEqual(40);
  expect(Math.abs(during.render.bubbleDx)).toBeLessThanOrEqual(60);
  expect(Math.abs(during.render.bubbleDy)).toBeLessThanOrEqual(20);
});
