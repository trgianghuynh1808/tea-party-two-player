import { expect, test, type Page } from "@playwright/test";
import { ALL_STATIONS, POND, RESTAURANT, areaOf } from "@boba/shared";
import { joinAsHost } from "./helpers";
import { TEST_SERVER_URL } from "./ports";

// Canvas texts against the DOM chips lying over the canvas, on screens where the canvas starts high up.

type Box = { left: number; right: number; top: number; bottom: number };
type Hook = {
  room: { sessionId: string };
  state: { players: { get(id: string): { x: number } } };
  send(type: string, payload?: unknown): void;
  canvasUi(): { money: Box; toast: Box & { text: string }; labels: (Box & { id: string; text: string })[] } | null;
  stationBodies(): { id: string; left: number; width: number }[];
};
type TestWindow = Window & { __GAME__?: Hook };

const ui = (page: Page) => page.evaluate(() => (window as TestWindow).__GAME__!.canvasUi()!);
/** A DOM element's box in canvas px. */
const domBox = (page: Page, selector: string): Promise<Box> =>
  page.evaluate((s) => {
    const canvas = document.querySelector("#game-wrap canvas")!.getBoundingClientRect();
    const box = document.querySelector(s)!.getBoundingClientRect();
    const px = 960 / canvas.width;
    return { left: (box.left - canvas.left) * px, right: (box.right - canvas.left) * px, top: (box.top - canvas.top) * px, bottom: (box.bottom - canvas.top) * px };
  }, selector);
const apart = (a: Box, b: Box) => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;

/** Press the action key away from everything: the refusal is shown as a toast. */
async function toast(page: Page) {
  await page.evaluate(() => (window as TestWindow).__GAME__!.send("interact"));
  await expect.poll(async () => (await ui(page)).toast.text).toContain("Không có quầy");
  return (await ui(page)).toast;
}

for (const viewport of [{ width: 1280, height: 720 }, { width: 1366, height: 768 }, { width: 1920, height: 1080 }]) {
  test(`T1: money, toasts and the restaurant's side stations can be read (${viewport.width}x${viewport.height})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await joinAsHost(page, `hud-${Date.now()}`);
    await page.waitForFunction(() => document.querySelector<HTMLElement>("#game-loading")!.hidden && !!(window as TestWindow).__GAME__!.canvasUi());

    await expect.poll(async () => apart((await ui(page)).money, await domBox(page, ".profile-button")), { message: "money clear of the profile chip" }).toBe(true);
    expect(apart((await ui(page)).money, await domBox(page, ".weather-hud")), "money clear of the weather").toBe(true);

    await page.evaluate(() => (window as TestWindow).__GAME__!.send("debug_warp", { x: 400, y: 440 }));
    await page.waitForTimeout(400);
    const chip = await domBox(page, ".weather-hud");
    expect((await toast(page)).top, "toast under the weather").toBeGreaterThanOrEqual(chip.bottom);

    const middle = RESTAURANT.x + RESTAURANT.width / 2;
    await page.evaluate((x) => (window as TestWindow).__GAME__!.send("debug_warp", { x, y: 380 }), middle);
    await page.waitForFunction((x) => { const g = (window as TestWindow).__GAME__!; return Math.abs(g.state.players.get(g.room.sessionId).x - x) < 2; }, middle);
    await page.waitForTimeout(400);
    const inRestaurant = await toast(page);
    expect(inRestaurant.top).toBeGreaterThanOrEqual(chip.bottom);
    expect(inRestaurant.top, "toast under the sign").toBeGreaterThanOrEqual(60);

    // What the camera shows to a player in the middle of the room.
    const [left, right] = [middle - 480, middle + 480];
    const kitchen = new Set(ALL_STATIONS.filter((s) => s.id.startsWith("r_")).map((s) => s.id));
    const bodies = (await page.evaluate(() => (window as TestWindow).__GAME__!.stationBodies())).filter((b) => kitchen.has(b.id));
    const labels = (await ui(page)).labels.filter((l) => kitchen.has(l.id));
    expect(bodies.length).toBe(kitchen.size);
    const cut = [...bodies.map((b) => ({ id: b.id, left: b.left, right: b.left + b.width })), ...labels].filter((b) => b.left < left || b.right > right).map((b) => b.id);
    expect(cut, "stations and labels cut by the view").toEqual([]);
  });
}

// The last two are narrow or nearly square: little room beside the chips, and at the pond the profile chip moves down onto the canvas.
for (const viewport of [{ width: 1280, height: 720 }, { width: 1366, height: 768 }, { width: 1000, height: 640 }, { width: 900, height: 860 }]) {
  test(`T2: any amount of money stays clear of the chips and the sign, in every place (${viewport.width}x${viewport.height})`, async ({ page, request }) => {
    const name = `hud-${Date.now().toString(36)}`;
    await page.setViewportSize(viewport);
    await joinAsHost(page, name);
    await page.waitForFunction(() => document.querySelector<HTMLElement>("#game-loading")!.hidden && !!(window as TestWindow).__GAME__!.canvasUi());
    const me = () =>
      page.evaluate(() => {
        const g = (window as TestWindow).__GAME__!;
        const { x, y, money } = g.state.players.get(g.room.sessionId) as { x: number; y: number; money: number };
        return { x, y, money };
      });
    const places = {
      shop: { x: 480, y: 440 },
      restaurant: { x: RESTAURANT.x + RESTAURANT.width / 2, y: 380 },
      pond: { x: POND.x + POND.width / 2, y: POND.y + POND.height - 60 },
    };
    for (const [area, spot] of Object.entries(places)) {
      await page.evaluate((to) => (window as TestWindow).__GAME__!.send("debug_warp", to), spot);
      await expect.poll(async () => areaOf(await me())).toBe(area);
      for (const money of [0, 500_000, 99_999_999]) {
        const res = await request.patch(`${TEST_SERVER_URL}/admin/users/${encodeURIComponent(name)}/money`, {
          headers: { Authorization: "Bearer test-admin-token" },
          data: { set: money },
        });
        expect(res.status()).toBe(200);
        await expect.poll(async () => (await me()).money).toBe(money);
        await page.waitForTimeout(150);
        const box = (await ui(page)).money;
        const profile = await domBox(page, ".profile-button");
        const weather = await domBox(page, ".weather-hud");
        const where = `$${money} in the ${area}: ${JSON.stringify({ box, profile, weather })}`;
        expect(apart(box, profile), `profile, ${where}`).toBe(true);
        expect(apart(box, weather), `weather, ${where}`).toBe(true);
        // The sign board: 370..630 px in the room, the view shows its middle 960 of 1000 px.
        if (area === "restaurant") {
          const sign = { left: 350, right: 610, top: 16, bottom: 60 };
          expect(apart(box, sign), `money on the sign, ${where}`).toBe(true);
          expect(apart(weather, sign), `weather on the sign, ${where}`).toBe(true);
        }
      }
    }
  });
}
