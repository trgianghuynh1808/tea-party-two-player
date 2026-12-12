import { mkdir } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import {
  ARRIVAL_SPAWN_POINTS,
  DECOR_GRID,
  DECOR_LIGHTS,
  DECOR_ROOMS,
  LIGHT_MAX_RADIUS,
  PLAYER_RADIUS,
  SEASONS,
  SHOP_ENTRY_SPAWN,
  WEATHER_SLOT_SECONDS,
  YARD,
  YARD_COLS,
  YARD_ROWS,
  YARD_SPAWN,
  areaOf,
  canBuildCell,
  canPlaceDecoration,
  getDecorationDef,
  propAnchor,
  weatherOfSlot,
} from "@boba/shared";
import { joinAsHost } from "./helpers";
import { TEST_SERVER_URL } from "./ports";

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

type LightInfo = { kind: string; x: number; y: number; alpha: number; radius: number; color: number };
const lightsOf = (page: Page) =>
  page.evaluate(() => (window as { __GAME__?: { lights(): LightInfo[] } }).__GAME__?.lights() ?? []);

/** A free grid-aligned floor spot in the tea shop for `kind`, avoiding the given pieces. */
function freeSpot(kind: string, others: { id: string; kind: string; x: number; y: number; rotation: number }[]) {
  const floor = DECOR_ROOMS[0].floor;
  for (let y = Math.ceil(floor.minY / DECOR_GRID) * DECOR_GRID; y <= floor.maxY; y += DECOR_GRID)
    for (let x = Math.ceil(floor.minX / DECOR_GRID) * DECOR_GRID; x <= floor.maxX; x += DECOR_GRID)
      if (canPlaceDecoration(kind, x, y, others, undefined, 0)) return { x, y };
  throw new Error(`no free spot for ${kind}`);
}

/** A world point far from every light, used as a control: the night tint darkens it but no lamp glows there. */
function controlPoint(lights: LightInfo[], near: { x: number; y: number }, cam = { dx: 0, dy: 0 }): { x: number; y: number } {
  const cands = [-220, -170, 170, 220].flatMap((dx) => [-60, 0, 60].map((dy) => ({ x: near.x + dx, y: near.y + dy }))).filter((c) => c.x + cam.dx > 40 && c.x + cam.dx < 920 && c.y + cam.dy > 40 && c.y + cam.dy < 560);
  const dist = (c: { x: number; y: number }) => Math.min(...lights.map((l) => Math.hypot(l.x - c.x, l.y - c.y)));
  return cands.sort((a, b) => dist(b) - dist(a))[0];
}

/** Mean brightness (0-255) of the screen area around a world point, read from a real screenshot. */
async function glowBrightness(page: Page, wx: number, wy: number, r: number, cam = { dx: 0, dy: 0 }): Promise<number> {
  const clip = await page.evaluate(
    ([x, y, rad, dx, dy]) => {
      const c = document.querySelector("canvas")!.getBoundingClientRect();
      const k = c.width / 960;
      return { x: Math.max(0, c.left + (x + dx - rad) * k), y: Math.max(0, c.top + (y + dy - rad) * k), width: 2 * rad * k, height: 2 * rad * k };
    },
    [wx, wy, r, cam.dx, cam.dy] as const,
  );
  const b64 = (await page.screenshot({ clip })).toString("base64");
  return page.evaluate(async (data) => {
    const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const cv = document.createElement("canvas");
    cv.width = bmp.width;
    cv.height = bmp.height;
    const ctx = cv.getContext("2d")!;
    ctx.drawImage(bmp, 0, 0);
    const px = ctx.getImageData(0, 0, cv.width, cv.height).data;
    let sum = 0;
    for (let i = 0; i < px.length; i += 4) sum += (px[i] + px[i + 1] + px[i + 2]) / 3;
    return sum / (px.length / 4);
  }, b64);
}

test("LIGHT T1: lamps glow only at night and a sold lamp loses its glow", async ({ page, request }) => {
  const name = `p1-${Date.now()}`;
  await joinAsHost(page, name);
  const patch = await request.patch(`${TEST_SERVER_URL}/admin/users/${encodeURIComponent(name)}/money`, {
    headers: { Authorization: "Bearer test-admin-token" },
    data: { set: 5000 },
  });
  expect(patch.status()).toBe(200);
  await send(page, "debug_warp", SHOP_ENTRY_SPAWN);

  type Placed = { id: string; kind: string; x: number; y: number; rotation: number };
  const placed = () =>
    page.evaluate(() => {
      const g = (window as { __GAME__?: { state: { decorations: Iterable<Placed> } } }).__GAME__;
      return g ? Array.from(g.state.decorations, (d) => ({ id: d.id, kind: d.kind, x: d.x, y: d.y, rotation: d.rotation })) : [];
    });
  const pieces: Placed[] = [];
  for (const kind of ["lamp", "floor_lamp_blue"]) {
    expect(getDecorationDef(kind)).toBeDefined();
    const spot = freeSpot(kind, pieces);
    await send(page, "buy_decoration", { kind, x: spot.x, y: spot.y });
    await expect.poll(async () => (await placed()).length).toBe(pieces.length + 1);
    pieces.splice(0, pieces.length, ...(await placed()));
  }

  // Step 1: day (even slot) -> two glows, all invisible.
  await setSlot(page, 2);
  await expect.poll(async () => (await lightsOf(page)).length).toBe(2);
  expect((await lightsOf(page)).every((l) => l.alpha === 0)).toBe(true);
  const lampLight = (await lightsOf(page)).find((l) => l.kind === "lamp")!;
  const ctl = controlPoint(await lightsOf(page), lampLight);
  const dayBrightness = await glowBrightness(page, lampLight.x, lampLight.y, 40);
  const dayControl = await glowBrightness(page, ctl.x, ctl.y, 40);

  // Step 2: night (odd slot) -> the glows fade in.
  await setSlot(page, 3);
  await expect.poll(async () => (await lightsOf(page)).every((l) => l.alpha > 0.05), { timeout: 4000 }).toBe(true);
  const night = await lightsOf(page);
  expect(night).toHaveLength(2);
  for (const l of night) {
    expect(l.radius).toBe(DECOR_LIGHTS[l.kind].radius);
    expect(l.radius).toBeLessThanOrEqual(LIGHT_MAX_RADIUS);
  }

  // Real pixels: the glow must be visible on screen, not just present in the hook data.
  await expect.poll(async () => (await lightsOf(page)).every((l) => l.alpha > 0.2), { timeout: 5000 }).toBe(true);
  const nightBrightness = await glowBrightness(page, lampLight.x, lampLight.y, 40);
  const nightControl = await glowBrightness(page, ctl.x, ctl.y, 40);
  // The tint darkens everything at night; the lamp area must keep a larger share of its day brightness than the control.
  expect(nightBrightness / dayBrightness).toBeGreaterThan(nightControl / dayControl + 0.03);

  // Step 3: selling the lamp removes its glow.
  const lamp = pieces.find((p) => p.kind === "lamp")!;
  await send(page, "sell_decoration", { id: lamp.id });
  await expect.poll(async () => (await lightsOf(page)).length).toBe(1);
});

test("LIGHT T2: lamps placed with Build also glow at night", async ({ page, request }) => {
  const name = `p1-${Date.now()}`;
  await joinAsHost(page, name);
  const patch = await request.patch(`${TEST_SERVER_URL}/admin/users/${encodeURIComponent(name)}/money`, {
    headers: { Authorization: "Bearer test-admin-token" },
    data: { set: 5000 },
  });
  expect(patch.status()).toBe(200);

  // Two free yard cells away from the spawn points, three cells apart.
  const spawns = [YARD_SPAWN, ...ARRIVAL_SPAWN_POINTS];
  const cells: { cx: number; cy: number }[] = [];
  for (let cy = 0; cy < YARD_ROWS && cells.length < 2; cy++)
    for (let cx = 0; cx < YARD_COLS && cells.length < 2; cx++) {
      if (!canBuildCell(cx, cy)) continue;
      const at = propAnchor(cx, cy);
      const below = { x: at.x, y: at.y + 24 };
      if (areaOf(below) !== "yard" || below.y > YARD.y + YARD.height) continue;
      if (spawns.some((s) => Math.hypot(below.x - s.x, below.y - s.y) < 200)) continue;
      cells.push({ cx, cy });
      cx += 2;
    }
  expect(cells).toHaveLength(2);
  const [a, b] = cells;
  await send(page, "build_tiles", { tool: "decor_lamp", x0: a.cx, y0: a.cy, x1: a.cx, y1: a.cy, rotation: 0 });
  await send(page, "build_tiles", { tool: "decor_floor_lamp_blue", x0: b.cx, y0: b.cy, x1: b.cx, y1: b.cy, rotation: 0 });

  // Stand just below the lamps so the camera shows them.
  const pa = propAnchor(a.cx, a.cy);
  const pb = propAnchor(b.cx, b.cy);
  await send(page, "debug_warp", { x: (pa.x + pb.x) / 2, y: Math.max(pa.y, pb.y) + 60 });

  // Offset that turns a world point into the 960x600 screen space (camera follows the local player).
  const camOffset = async () =>
    page.evaluate((radius) => {
      const g = (window as unknown as {
        __GAME__: {
          room: { sessionId: string };
          state: { players: Map<string, { x: number; y: number }> };
          playerScreenPoint(id: string): { x: number; y: number } | null;
        };
      }).__GAME__;
      const me = g.state.players.get(g.room.sessionId)!;
      const ps = g.playerScreenPoint(g.room.sessionId)!;
      const c = document.querySelector("canvas")!.getBoundingClientRect();
      const k = c.width / 960;
      const bodyY = me.y + (radius - 2) - 30; // FEET_Y - CHARACTER_BODY_PX / 2
      return { dx: (ps.x - c.left) / k - me.x, dy: (ps.y - c.top) / k - bodyY };
    }, PLAYER_RADIUS);

  // Hide the shift picker and let the camera settle on the warped player.
  await page.getByText("Ẩn bảng để đi dạo").click({ timeout: 3000 }).catch(() => undefined);
  let last = await camOffset();
  await expect
    .poll(async () => {
      const now = await camOffset();
      const still = Math.abs(now.dx - last.dx) < 0.5 && Math.abs(now.dy - last.dy) < 0.5;
      last = now;
      return still;
    })
    .toBe(true);

  // Day: two glows, invisible.
  await setSlot(page, 2);
  await expect.poll(async () => (await lightsOf(page)).length).toBe(2);
  await expect.poll(async () => (await lightsOf(page)).every((l) => l.alpha === 0)).toBe(true);
  const lamp = (await lightsOf(page)).find((l) => l.kind === "lamp")!;
  const cam = await camOffset();
  const ctl = controlPoint(await lightsOf(page), lamp, cam);
  const dayBrightness = await glowBrightness(page, lamp.x, lamp.y, 14, cam);
  const dayControl = await glowBrightness(page, ctl.x, ctl.y, 14, cam);

  // Night: glows fade in with the radius and colour of DECOR_LIGHTS.
  await setSlot(page, 3);
  await expect.poll(async () => (await lightsOf(page)).every((l) => l.alpha > 0.2), { timeout: 8000 }).toBe(true);
  const night = await lightsOf(page);
  expect(night).toHaveLength(2);
  for (const l of night) {
    expect(l.radius).toBe(DECOR_LIGHTS[l.kind].radius);
    expect(l.color).toBe(DECOR_LIGHTS[l.kind].color);
  }
  expect(night.find((l) => l.kind === "lamp")!.radius).toBe(100);
  expect(night.find((l) => l.kind === "floor_lamp_blue")!.radius).toBe(125);
  const nightBrightness = await glowBrightness(page, lamp.x, lamp.y, 14, await camOffset());
  const nightControl = await glowBrightness(page, ctl.x, ctl.y, 14, await camOffset());
  expect(nightBrightness / dayBrightness).toBeGreaterThan(nightControl / dayControl + 0.03);

  // Selling the lamp tile removes its glow.
  await send(page, "sell_tile", { cx: a.cx, cy: a.cy });
  await expect.poll(async () => (await lightsOf(page)).length).toBe(1);
});
