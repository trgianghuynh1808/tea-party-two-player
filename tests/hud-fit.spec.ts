import { expect, test, type Page } from "@playwright/test";
import { ALL_STATIONS, RESTAURANT } from "@boba/shared";
import { joinAsHost } from "./helpers";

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
