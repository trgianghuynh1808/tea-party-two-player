import { expect, test, type Page } from "@playwright/test";
import {
  FARM_ENTER_ZONE,
  FARM_EXIT_ZONE,
  POND_ENTRY_SPAWN,
  RESTAURANT_ENTRY_SPAWN,
  SHOP_ENTRY_SPAWN,
} from "@boba/shared";
import { joinAsHost, startRestaurantShift } from "./helpers";
import { TEST_CLIENT_URL } from "./ports";

/**
 * T119: per-map Phaser Text redraw counts (idle maps, and maps with staff/chef working in a shift).
 * `textRedraws` counts Text.updateText calls (each one re-renders a canvas and re-uploads its texture).
 */

type Area = "shop" | "restaurant" | "yard" | "pond" | "farm";
type MapStats = {
  area: Area;
  pondUpdates: number;
  farmRenders: number;
  textRedraws: number;
  objects: number;
};
type Measurement = {
  area: Area;
  windowMs: number;
  textRedraws: number;
  perSecond: number;
  objects: number;
};

let seq = 0;
const uniquePerfUser = (tag: string) => `perf-${tag}-${Date.now().toString(36)}-${seq++}`;

const mapStats = (page: Page): Promise<MapStats | null> =>
  page.evaluate(() =>
    (window as unknown as { __GAME__?: { mapFrameStats(): MapStats | null } }).__GAME__?.mapFrameStats() ?? null,
  );

const send = (page: Page, type: string, payload?: unknown) =>
  page.evaluate(
    ({ type, payload }) =>
      (window as unknown as { __GAME__: { send(t: string, p?: unknown): void } }).__GAME__.send(type, payload),
    { type, payload },
  );

const warp = (page: Page, x: number, y: number) => send(page, "debug_warp", { x, y });

const FARM_GATE_CENTER = {
  x: (FARM_ENTER_ZONE.left + FARM_ENTER_ZONE.right) / 2,
  y: (FARM_ENTER_ZONE.top + FARM_ENTER_ZONE.bottom) / 2,
};
const FARM_EXIT_CENTER = {
  x: (FARM_EXIT_ZONE.left + FARM_EXIT_ZONE.right) / 2,
  y: (FARM_EXIT_ZONE.top + FARM_EXIT_ZONE.bottom) / 2,
};

/** Walk onto the garden gate and use the door; wait until the scene reports the farm. */
async function enterFarm(page: Page): Promise<void> {
  await warp(page, FARM_GATE_CENTER.x, FARM_GATE_CENTER.y);
  await send(page, "use_door");
  await expect.poll(async () => (await mapStats(page))?.area, { timeout: 10_000 }).toBe("farm");
  await expect(page.locator("#farm-panel")).toBeVisible();
}

/** Stand on the garden exit mat and use the door; wait until the scene reports the yard. */
async function exitFarm(page: Page): Promise<void> {
  await warp(page, FARM_EXIT_CENTER.x, FARM_EXIT_CENTER.y);
  await send(page, "use_door");
  await expect.poll(async () => (await mapStats(page))?.area, { timeout: 10_000 }).toBe("yard");
  await expect(page.locator("#farm-panel")).toBeHidden();
}

async function waitForArea(page: Page, area: Area): Promise<void> {
  await expect.poll(async () => (await mapStats(page))?.area, { timeout: 10_000 }).toBe(area);
}

/** Count Text redraws over a fixed wall-clock window (the count is per redraw, not per frame timing). */
async function measureRedraws(page: Page, area: Area, windowMs: number): Promise<Measurement> {
  await waitForArea(page, area);
  await page.waitForTimeout(500);
  const before = await mapStats(page);
  expect(before).not.toBeNull();
  await page.waitForTimeout(windowMs);
  const after = await mapStats(page);
  expect(after).not.toBeNull();
  const textRedraws = after!.textRedraws - before!.textRedraws;
  return {
    area,
    windowMs,
    textRedraws,
    perSecond: Math.round((textRedraws / (windowMs / 1000)) * 10) / 10,
    objects: after!.objects,
  };
}

test("T1: idle maps do not redraw text every frame", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.stack ?? error.message));
  await joinAsHost(page, uniquePerfUser("t1"));

  const measurements: Measurement[] = [];
  const record = async (area: Area): Promise<void> => {
    const measurement = await measureRedraws(page, area, 2_000);
    measurements.push(measurement);
    console.log(`T119 T1 ${JSON.stringify(measurement)}`);
    expect.soft(measurement.textRedraws, `${area} textRedraws in 2s`).toBeLessThanOrEqual(30);
    expect.soft(measurement.objects, `${area} objects`).toBeGreaterThan(0);
  };

  await warp(page, SHOP_ENTRY_SPAWN.x, SHOP_ENTRY_SPAWN.y);
  await record("shop");

  await warp(page, RESTAURANT_ENTRY_SPAWN.x, RESTAURANT_ENTRY_SPAWN.y);
  await record("restaurant");

  await warp(page, POND_ENTRY_SPAWN.x, POND_ENTRY_SPAWN.y);
  await record("pond");

  await enterFarm(page);
  await record("farm");

  await exitFarm(page);
  await record("yard");

  await testInfo.attach("t119-t1-measurements", {
    body: Buffer.from(JSON.stringify(measurements, null, 2)),
    contentType: "application/json",
  });
  expect(pageErrors).toEqual([]);
});

test("T2: working staff and chef do not redraw text every frame", async ({ page, browser }, testInfo) => {
  test.setTimeout(150_000);
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.stack ?? error.message));
  await joinAsHost(page, uniquePerfUser("t2-shop"));

  const measurements: Measurement[] = [];

  // Tea shop: the staff NPC works during a shop shift.
  await warp(page, SHOP_ENTRY_SPAWN.x, SHOP_ENTRY_SPAWN.y);
  await waitForArea(page, "shop");
  await send(page, "start_shift", { venue: "shop" });
  await expect
    .poll(async () => await page.evaluate(() => (window as unknown as { __GAME__?: { staffRender(): { bubbleVisible: boolean } | null } }).__GAME__?.staffRender()?.bubbleVisible ?? false), { timeout: 20_000 })
    .toBe(true);
  const shopMeasurement = await measureRedraws(page, "shop", 3_000);
  shopMeasurement.area = "shop";
  measurements.push(shopMeasurement);
  console.log(`T119 T2 shop ${JSON.stringify(shopMeasurement)}`);
  expect.soft(shopMeasurement.textRedraws, "shop staff textRedraws in 3s").toBeLessThanOrEqual(45);

  // Restaurant: the chef works during a restaurant shift. A second room (new context, new name)
  // keeps this independent of the tea-shop shift running above.
  const context = await browser.newContext({ baseURL: TEST_CLIENT_URL, viewport: { width: 1280, height: 800 } });
  try {
    const chefPage = await context.newPage();
    chefPage.on("pageerror", (error) => pageErrors.push(error.stack ?? error.message));
    await joinAsHost(chefPage, uniquePerfUser("t2-restaurant"));
    await warp(chefPage, RESTAURANT_ENTRY_SPAWN.x, RESTAURANT_ENTRY_SPAWN.y);
    await waitForArea(chefPage, "restaurant");
    await startRestaurantShift(chefPage);
    // The chef only makes glass drinks; the random restaurant orders are plated food, so add a
    // test-only drink order (same as chef.spec.ts T2) to give the chef work.
    await send(chefPage, "debug_order", { drinks: ["orange_juice"] });
    await expect
      .poll(async () => await chefPage.evaluate(() => (window as unknown as { __GAME__?: { chefRender(): { bubbleVisible: boolean } | null } }).__GAME__?.chefRender()?.bubbleVisible ?? false), { timeout: 20_000 })
      .toBe(true);
    const restaurantMeasurement = await measureRedraws(chefPage, "restaurant", 3_000);
    measurements.push(restaurantMeasurement);
    console.log(`T119 T2 restaurant ${JSON.stringify(restaurantMeasurement)}`);
    expect.soft(restaurantMeasurement.textRedraws, "chef textRedraws in 3s").toBeLessThanOrEqual(45);
  } finally {
    await context.close();
  }

  await testInfo.attach("t119-t2-measurements", {
    body: Buffer.from(JSON.stringify(measurements, null, 2)),
    contentType: "application/json",
  });
  expect(pageErrors).toEqual([]);
});
