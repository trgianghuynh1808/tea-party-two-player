import { expect, test, type Page } from "@playwright/test";
import { ALL_STATIONS } from "@boba/shared";
import { joinAsHost, startRestaurantShift } from "./helpers";

test("T1: no /assets request fails during a restaurant shift", async ({ page }) => {
  const username = `junk-${Date.now()}`;
  const failed: string[] = [];

  page.on("response", (response) => {
    if (response.url().includes("/assets/") && response.status() >= 400) {
      failed.push(`${response.status()} ${response.url()}`);
    }
  });
  page.on("requestfailed", (request) => {
    if (request.url().includes("/assets/")) {
      failed.push(`FAILED ${request.url()} ${request.failure()?.errorText ?? ""}`);
    }
  });

  await joinAsHost(page, username);
  await page.waitForTimeout(2000);
  await startRestaurantShift(page);
  await page.waitForTimeout(1000);

  expect(failed).toEqual([]);
});

type Body = { id: string; art?: string; visible: boolean; width: number; height: number };
const bodies = (page: Page) =>
  page.evaluate(() => (window as unknown as { __GAME__: { stationBodies(): Body[] } }).__GAME__.stationBodies());

test("T2: stations whose picture fails to load stay as boxes of the same size, then get it once it loads", async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  let broken = true;
  await page.route("**/assets/scene/*.png*", (route) => (broken ? route.fulfill({ status: 404, body: "" }) : route.continue()));
  await joinAsHost(page, `junk2-${Date.now()}`);

  await expect.poll(async () => (await bodies(page)).length).toBe(ALL_STATIONS.length);
  const boxes = await bodies(page);
  for (const { id, art, visible, width, height } of boxes) {
    expect(art, `${id} without its picture`).toBeUndefined();
    expect(visible, id).toBe(true);
    expect(Math.min(width, height), id).toBeGreaterThan(40);
  }

  broken = false;
  await expect.poll(async () => (await bodies(page)).filter((b) => !b.art).map((b) => b.id), { timeout: 60_000 }).toEqual([]);
  expect((await bodies(page)).map(({ id, width, height }) => ({ id, width, height }))).toEqual(boxes.map(({ id, width, height }) => ({ id, width, height })));
  expect(errors).toEqual([]);
});
