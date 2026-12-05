import { expect, test, type Page } from "@playwright/test";
import { DRINKS, cupContents } from "@boba/shared";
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
      orders: { length: number };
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

test("T1: staff pours the base drink, no toppings, and sets it on a counter", async ({ page }) => {
  test.setTimeout(90_000);
  await joinAsHost(page, `staff-${Date.now()}`);
  await startSampling(page);
  await startShift(page, "shop");
  await waitForOrder(page);

  await page.waitForFunction(
    (counters) => {
      const s = (window as unknown as Win).__GAME__?.state;
      return !!s && counters.some((id) => (s.stations.get(id)?.item ?? "").startsWith("cup:"));
    },
    COUNTERS,
    { timeout: 60_000 },
  );
  // The sampler runs every 100 ms: wait until it has recorded the cup too.
  await page.waitForFunction(
    () => (window as unknown as Win).__staffSeen!.counter.some((item) => item.startsWith("cup:")),
    undefined,
    { timeout: 5_000 },
  );
  const seen = await readSeen(page);

  expect(seen.want).toContain("cup");
  const baseIngredients = ["black_tea", "green_tea", "milk", "orange", "watermelon", "lemon"];
  expect(seen.want.some((w) => baseIngredients.includes(w))).toBe(true);

  const toppings = ["pearl", "cheese_foam", "passion"];
  for (const item of [...seen.held, ...seen.counter]) {
    for (const t of toppings) expect(item, `item "${item}" must not contain ${t}`).not.toContain(t);
  }

  const cups = seen.counter.filter((item) => item.startsWith("cup:"));
  expect(cups.length).toBeGreaterThan(0);
  for (const cup of cups) {
    const contents = cupContents(cup);
    const isPrefix = DRINKS.some(
      (d) => contents.length > 0 && contents.length <= d.steps.length && contents.every((c, i) => d.steps[i] === c),
    );
    expect(isPrefix, `cup "${cup}" is a prefix of a menu recipe`).toBe(true);
  }
});

test("T2: staff is present and shows a thought bubble", async ({ page }) => {
  test.setTimeout(90_000);
  await joinAsHost(page, `staff-vis-${Date.now()}`);

  await page.waitForFunction(() => (window as unknown as Win).__GAME__?.staffRender() != null, undefined, { timeout: 15_000 });
  const before = await page.evaluate(() => {
    const g = (window as unknown as Win).__GAME__!;
    return { render: g.staffRender(), staff: { x: g.state.staff.x, y: g.state.staff.y } };
  });
  expect(before.render).not.toBeNull();
  expect(before.render!.textureKey).toBe("char-staff");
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
