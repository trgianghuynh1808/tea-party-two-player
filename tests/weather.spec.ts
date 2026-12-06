import { mkdir } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { SEASONS, WEATHER_SLOT_SECONDS, weatherOfSlot } from "@boba/shared";
import { joinAsHost } from "./helpers";

/**
 * Global weather clock (task .agents/tasks/2026-12-06-task-139-toi-muon-lam-thoi-tiet-cho-game-cu-10-th.md):
 * - T1: the server clock gives season/phase/countdown, and debug_weather walks slots 0..7 (8-slot cycle).
 * - T2: the overlay and particles change with the weather, and indoors it is only a light tint without particles.
 * - T3: the HUD widget shows the season, day/night and countdown, and does not overlap the profile button.
 */

/** Usernames are at most 16 characters (USERNAME_MAX). */
const uniqueUser = () => `wt${Date.now()}`;

const send = (page: Page, type: string, payload?: unknown) =>
  page.evaluate(([t, p]) => (window as { __GAME__?: { send(type: string, payload?: unknown): void } }).__GAME__?.send(t, p), [type, payload] as const);

type WeatherInfo = { season: string; phase: string; tintAlpha: number; particle: string; particles: number; outdoor: boolean };

const weatherInfo = (page: Page) =>
  page.evaluate(() => (window as { __GAME__?: { weatherRender(): WeatherInfo | null } }).__GAME__?.weatherRender() ?? null);

/** Ask the server to show a slot, then wait until the synced state shows it. */
async function setSlot(page: Page, slot: number): Promise<void> {
  await send(page, "debug_weather", { slot });
  await page.waitForFunction(
    (s) => (window as { __GAME__?: { state: { weatherSlot: number } } }).__GAME__?.state.weatherSlot === s,
    slot,
  );
}

const SEQUENCE_ORDER = [
  "spring_day",
  "spring_night",
  "summer_day",
  "summer_night",
  "autumn_day",
  "autumn_night",
  "winter_day",
  "winter_night",
];

test.describe("T139 weather clock", () => {
  test("T1: server clock and 8-slot cycle", async ({ page }) => {
    await joinAsHost(page, uniqueUser());
    // The scene boots a moment after the room joins.
    await page.waitForFunction(() => (window as { __GAME__?: { weatherRender(): unknown } }).__GAME__?.weatherRender() != null);

    // Step 1: countdown and slot come from the server's wall clock (+-1 slot for clock skew).
    const first = await page.evaluate(() => {
      const s = (window as { __GAME__?: { state: { weatherSlot: number; weatherSecondsLeft: number } } }).__GAME__!.state;
      return { slot: s.weatherSlot, secondsLeft: s.weatherSecondsLeft };
    });
    expect(first.secondsLeft).toBeGreaterThanOrEqual(1);
    expect(first.secondsLeft).toBeLessThanOrEqual(WEATHER_SLOT_SECONDS);
    expect(Math.abs(first.slot - Math.floor(Date.now() / (WEATHER_SLOT_SECONDS * 1000)))).toBeLessThanOrEqual(1);

    // Step 2 and 3: slots 0..7 in order, each rendered with the matching season and phase.
    for (let slot = 0; slot < 8; slot++) {
      await setSlot(page, slot);
      const info = await weatherInfo(page);
      const expected = weatherOfSlot(slot);
      expect(info, `slot ${slot}`).not.toBeNull();
      expect(info!.season, `slot ${slot} season`).toBe(expected.season);
      expect(info!.phase, `slot ${slot} phase`).toBe(expected.phase);
      expect(SEASONS).toContain(info!.season);
      expect(`${info!.season}_${info!.phase}`).toBe(SEQUENCE_ORDER[slot]);
    }

    // Slot 8 starts the cycle again: spring day.
    await setSlot(page, 8);
    const wrapped = await weatherInfo(page);
    expect(wrapped).toMatchObject({ season: "spring", phase: "day" });
  });

  test("T2: overlay and particles change by season and indoors/outdoors", async ({ page }) => {
    await joinAsHost(page, uniqueUser());
    // Outdoors: the yard (the player is warped there with the test hook).
    await send(page, "debug_warp", { x: 480, y: 1400 });
    await page.waitForFunction(() => (window as { __GAME__?: { weatherRender(): { outdoor: boolean } | null } }).__GAME__?.weatherRender()?.outdoor === true);

    // Step 1: spring day (petals), summer night (fireflies), winter night (snow); wait out the 3 s fade each time.
    const particles: string[] = [];
    const outdoorTint: Record<string, number> = {};
    for (const slot of [0, 3, 7]) {
      await setSlot(page, slot);
      await page.waitForTimeout(3500);
      const info = await weatherInfo(page);
      expect(info, `slot ${slot}`).not.toBeNull();
      particles.push(info!.particle);
      outdoorTint[`${info!.season}_${info!.phase}`] = info!.tintAlpha;
      expect(info!.particles, `slot ${slot} particles outdoors`).toBeGreaterThan(0);
      expect(info!.outdoor).toBe(true);
    }
    expect(particles).toEqual(["petal", "firefly", "snow"]);
    expect(outdoorTint["winter_night"]).toBeGreaterThan(outdoorTint["spring_day"]);

    // Step 2: back inside the shop. Only a light tint, no particles.
    await send(page, "debug_warp", { x: 480, y: 300 });
    await page.waitForFunction(() => (window as { __GAME__?: { weatherRender(): { outdoor: boolean } | null } }).__GAME__?.weatherRender()?.outdoor === false);
    await page.waitForTimeout(3500);
    const indoor = await weatherInfo(page);
    expect(indoor).not.toBeNull();
    expect(indoor!.outdoor).toBe(false);
    expect(indoor!.particles).toBe(0);
    expect(indoor!.tintAlpha).toBeLessThan(outdoorTint["winter_night"]);
  });

  test("T3: HUD widget shows season, phase and countdown without covering the profile button", async ({ page }) => {
    await joinAsHost(page, uniqueUser());
    // Step 1: slot 5 = Thu ban dem (autumn night).
    await setSlot(page, 5);

    // Step 2: read the widget.
    const label = page.locator("#weather-label");
    await expect(label).toContainText("Thu");
    await expect(label).toContainText("Ban đêm");
    await expect(page.locator("#weather-timer")).toHaveText(/^\d{1,2}:\d{2}$/);
    const hud = page.locator("#weather-hud");
    await expect(hud).toBeVisible();

    // The widget must not sit on top of the profile button.
    const hudBox = await hud.boundingBox();
    const profileBox = await page.locator("#profile-button").boundingBox();
    expect(hudBox).not.toBeNull();
    expect(profileBox).not.toBeNull();
    const overlaps =
      hudBox!.x < profileBox!.x + profileBox!.width &&
      profileBox!.x < hudBox!.x + hudBox!.width &&
      hudBox!.y < profileBox!.y + profileBox!.height &&
      profileBox!.y < hudBox!.y + hudBox!.height;
    expect(overlaps).toBe(false);

    // Step 3: screenshot.
    await mkdir(".agents/screenshots", { recursive: true });
    await page.screenshot({ path: ".agents/screenshots/task-139-weather-hud.png" });
  });
});
