import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  BUILD_TILES,
  DECORATION_CATALOG,
  FARM_BIRD_MAX,
  FARM_CROPS,
  FARM_ENTRY_SPAWN,
  FARM_WORKER_MAX,
  FARM_YARD_SPAWN,
  POND_ENTRY_SPAWN,
  RESTAURANT,
  RESTAURANT_ENTRY_SPAWN,
  SHOP_ENTRY_SPAWN,
  canBuildCell,
  canPlaceDecoration,
  emptyFarmSave,
  tileKey,
} from "@boba/shared";
import { joinAsHost, submitPlayerName, writeShopSave } from "./helpers";
import { TEST_CLIENT_URL } from "./ports";

/**
 * Graphics levels (client/src/graphics.ts):
 * - T1: the "Đồ hoạ" menu on two phone sizes and a computer: from the lobby and during a shift, four levels, the one in
 *   use is marked, a press applies at once and a reload keeps it.
 * - T2: the "Máy hơi chậm?" line leaves the game's buttons free, opens the menu and changes nothing by itself.
 * - T3: BUDGET. What one frame may cost at Bình thường, Nhẹ and Siêu nhẹ in every place, with a full shop, yard and
 *   garden on a snowy night, and nothing drawn again while standing still. New art or effects that break it belong to
 *   the level Đẹp, or must be made cheaper: do not raise the numbers.
 * - T4: switching levels back and forth leaves no objects behind.
 * - T5: an older browser (no Object.hasOwn, sessionStorage blocked) with a stored level still gets into a room.
 */

type Level = "ultra" | "low" | "normal" | "high";
type Stats = { level: Level; drawCalls: number; vertices: number; drawn: number; objects: number; graphicsRedraws: number; textureMB: number };
type Hook = {
  room: { sessionId: string };
  state: { phase: string };
  send(type: string, payload?: unknown): void;
  graphics(): Stats | null;
  slowHint(): void;
  mapFrameStats(): { area: string; textRedraws: number } | null;
  textureStats(): { pending: boolean } | null;
  weatherRender(): { particles: number; particle: string } | null;
};
type TestWindow = { __GAME__?: Hook };

let seq = 0;
/** At most USERNAME_MAX characters: a longer name is cut, and its save would not be found. */
const uniqueUser = (tag: string) => `g${tag}-${Date.now().toString(36)}${seq++}`;
const send = (page: Page, type: string, payload?: unknown) =>
  page.evaluate(([t, p]) => (window as TestWindow).__GAME__!.send(t as string, p), [type, payload] as const);
const stats = (page: Page) => page.evaluate(() => (window as TestWindow).__GAME__!.graphics()!);
const areaOfPage = (page: Page) => page.evaluate(() => (window as TestWindow).__GAME__?.mapFrameStats()?.area);
const setLevel = async (page: Page, level: Level) => {
  await page.evaluate((level) => {
    for (const s of ["#graphics-btn", `.graphics-level[data-level=${level}]`, "#modal-close"]) document.querySelector<HTMLElement>(s)!.click();
  }, level);
};

const PLACES = [
  { area: "shop", at: SHOP_ENTRY_SPAWN },
  { area: "restaurant", at: RESTAURANT_ENTRY_SPAWN },
  { area: "yard", at: FARM_YARD_SPAWN },
  { area: "pond", at: POND_ENTRY_SPAWN },
  { area: "farm", at: FARM_ENTRY_SPAWN },
] as const;
async function goTo(page: Page, { area, at }: (typeof PLACES)[number]) {
  await send(page, "debug_warp", at);
  await expect.poll(() => areaOfPage(page), { timeout: 20_000 }).toBe(area);
  await page.waitForTimeout(900);
}

/** The "Sẵn sàng mở quán?" card opens by itself on arrival and lies over the canvas. */
async function hideShiftCard(page: Page) {
  await page.locator("#shift-overlay .link-btn").click();
  await expect(page.locator("#shift-overlay .shift-card")).toHaveCount(0);
}

const PHONE_UA = "Mozilla/5.0 (Linux; Android 13; SM-A135F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36";
const phone = (browser: Browser, width: number, height: number) =>
  browser.newContext({ baseURL: TEST_CLIENT_URL, viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: PHONE_UA });

const SCREENS = [
  { name: "640x360", width: 640, height: 360, touch: true },
  { name: "360x800", width: 360, height: 800, touch: true },
  { name: "1280x800", width: 1280, height: 800, touch: false },
];

/** Every element is on screen, on top, and at least `min` px high for a finger. */
async function expectPressable(page: Page, selector: string, min: number) {
  const bad = await page.locator(selector).evaluateAll(
    (els, min) =>
      els.flatMap((el) => {
        const r = el.getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        const inside = r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1;
        return inside && Math.min(r.width, r.height) >= min && top && el.contains(top) ? [] : [`${el.textContent} ${JSON.stringify(r)} under ${top?.className}`];
      }),
    min,
  );
  expect(bad).toEqual([]);
}

for (const screen of SCREENS) {
  test(`T1: Đồ hoạ menu in the lobby and during a shift, ${screen.name}`, async ({ browser }) => {
    test.setTimeout(120_000);
    const context = screen.touch ? await phone(browser, screen.width, screen.height) : await browser.newContext({ baseURL: TEST_CLIENT_URL, viewport: screen });
    try {
      const page = await context.newPage();
      const user = uniqueUser("t1");
      const press = (selector: string) => (screen.touch ? page.locator(selector).tap() : page.locator(selector).click());
      const inUse = () => page.locator('.graphics-level[aria-checked="true"]').getAttribute("data-level");

      await page.goto("/?test=1");
      await submitPlayerName(page, user);
      await press("#lobby-graphics-btn");
      await expect(page.locator("#modal-title")).toContainText("Đồ hoạ");
      await expect(page.locator(".graphics-level strong")).toHaveText(["Siêu nhẹ", "Nhẹ", "Bình thường", "Đẹp"]);
      for (const about of await page.locator(".graphics-level span").allTextContents()) expect(about.length).toBeGreaterThan(5);
      expect(await inUse()).toBe("normal"); // phones too
      await expectPressable(page, ".graphics-level", 40);
      await page.screenshot({ path: `.claude/screenshots/gfx-menu-${screen.name}.png` });
      await press(".graphics-level[data-level=low]");
      expect(await inUse()).toBe("low");
      await press("#modal-close");

      await press("#create-btn");
      await expect.poll(() => areaOfPage(page), { timeout: 30_000 }).toBeTruthy();
      expect((await stats(page)).level).toBe("low");

      // During a shift, outdoors in the snow: the change shows without a reload.
      await send(page, "start_shift", { venue: "shop" });
      await expect.poll(() => page.evaluate(() => (window as TestWindow).__GAME__!.state.phase)).toBe("playing");
      await send(page, "debug_weather", { slot: 7 });
      await goTo(page, PLACES[2]);
      const particles = () => page.evaluate(() => (window as TestWindow).__GAME__!.weatherRender()!.particles);
      await expect.poll(particles).toBe(30);
      await page.evaluate(() => ((window as TestWindow & { samePage?: boolean }).samePage = true));
      if (screen.touch) await press("#menu-btn");
      await expectPressable(page, "#graphics-btn", 40);
      await page.screenshot({ path: `.claude/screenshots/gfx-button-${screen.name}.png` });
      await press("#graphics-btn");
      await expectPressable(page, ".graphics-level", 40);
      for (const [level, count] of [["ultra", 0], ["high", 110], ["normal", 70]] as const) {
        await press(`.graphics-level[data-level=${level}]`);
        expect(await inUse()).toBe(level);
        await expect.poll(particles).toBe(count);
      }
      await press(".graphics-level[data-level=ultra]");
      expect(await page.evaluate(() => (window as TestWindow & { samePage?: boolean }).samePage)).toBe(true); // never reloaded

      await page.reload();
      // Straight back into the room, at the remembered level.
      await expect.poll(() => page.evaluate(() => (window as TestWindow).__GAME__?.graphics()?.level), { timeout: 30_000 }).toBe("ultra");
    } finally {
      await context.close();
    }
  });
}

test("T2: the slow-device line leaves the buttons free and only opens the menu", async ({ browser }) => {
  test.setTimeout(90_000);
  const context = await phone(browser, 640, 360);
  try {
    const page = await context.newPage();
    await joinAsHost(page, uniqueUser("t2"));
    await expect.poll(() => areaOfPage(page), { timeout: 30_000 }).toBeTruthy();
    await hideShiftCard(page);
    for (const place of [PLACES[0], PLACES[3]]) {
      await goTo(page, place);
      await page.evaluate(() => (window as TestWindow).__GAME__!.slowHint());
      const hint = page.locator(".graphics-hint");
      await expect(hint).toHaveText("Máy hơi chậm? Vào Đồ hoạ để giảm");
      const free = await page.evaluate(() => {
        const g = (window as unknown as { __GAME__: { canvasUi(): { button: { x: number; y: number; radius: number }; scale: number } } }).__GAME__;
        const { button, scale } = g.canvasUi();
        const canvas = document.querySelector("#game canvas")!.getBoundingClientRect();
        const r = document.querySelector(".graphics-hint")!.getBoundingClientRect();
        const others = [...document.querySelectorAll("#game-screen button:not(.graphics-hint)")].map((b) => b.getBoundingClientRect()).filter((b) => b.width > 0);
        return {
          // Above the lower half, where the thumbs are, and above the action button.
          thumbs: canvas.top + canvas.height / 2 - r.bottom,
          action: canvas.top + (button.y - button.radius) * scale - r.bottom,
          inside: Math.min(r.left - canvas.left, canvas.right - r.right),
          covered: others.filter((b) => b.left < r.right && r.left < b.right && b.top < r.bottom && r.top < b.bottom).length,
        };
      });
      expect(Math.min(free.thumbs, free.action, free.inside), JSON.stringify(free)).toBeGreaterThanOrEqual(0);
      expect(free.covered).toBe(0);
      await page.screenshot({ path: `.claude/screenshots/gfx-hint-${place.area}.png` });
      expect((await stats(page)).level).toBe("normal");
      await hint.tap();
      await expect(hint).toHaveCount(0);
      await expect(page.locator('.graphics-level[aria-checked="true"]')).toHaveAttribute("data-level", "normal");
      await page.locator("#modal-close").tap();
    }
  } finally {
    await context.close();
  }
});

/** A host who bought a lot: 25 pieces in the shop and in the restaurant, a floored yard with props, the whole garden. */
function fullSave() {
  const now = Date.now();
  let seed = 42;
  const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const farm = emptyFarmSave(now);
  farm.plots.forEach((p, i) => {
    Object.assign(p, { owned: true, tilled: true, pest: i % 3 === 1 });
    p.crop = { species: FARM_CROPS[i % FARM_CROPS.length].id, phase: (["sown", "mature", "ripe"] as const)[i % 3], phaseEndsAt: i % 3 === 1 ? now + 20_000 : 0 };
  });
  for (const c of FARM_CROPS) farm.storage.seeds[c.id] = 500; // the workers keep every plot planted
  for (let i = 0; i < FARM_WORKER_MAX; i++) farm.workers.push({ nextActAt: now, appearance: i % 2 ? "sunflower" : "mushroom" });
  for (let i = 0; i < FARM_BIRD_MAX; i++) farm.birds.push({ level: 1, nextActAt: now });
  const decorations: { id: string; kind: string; x: number; y: number; rotation: number }[] = [];
  const kinds = DECORATION_CATALOG.filter((d) => d.image);
  for (const room of [{ x: 0, y: 0, width: 960, height: 600 }, RESTAURANT]) {
    for (let tries = 0, placed = 0; tries < 60_000 && placed < 25; tries++) {
      const { kind } = kinds[Math.floor(rnd() * kinds.length)];
      const x = Math.round((room.x + rnd() * room.width) / 10) * 10;
      const y = Math.round((room.y + rnd() * room.height) / 10) * 10;
      if (!canPlaceDecoration(kind, x, y, decorations, undefined, 0)) continue;
      decorations.push({ id: `d${decorations.length}`, kind, x, y, rotation: 0 });
      placed += 1;
    }
  }
  const tiles: Record<string, string> = {};
  const props = BUILD_TILES.filter((t) => t.shape === "prop").map((t) => t.kind);
  const floors = ["floor_wood", "floor_stone", "path_dirt", "floor_pink"];
  let next = 0;
  // Both around the spot where T3 stands (left of the shop) and on the open land right of it.
  for (let cy = 0; cy < 30; cy++) {
    for (let cx = -12; cx < 26; cx++) {
      if (!canBuildCell(cx, cy)) continue;
      tiles[tileKey(cx, cy, "floor")] = floors[Math.abs(cx >> 2) % 4];
      if (Math.abs(cx + cy * 3) % 5 === 0) tiles[tileKey(cx, cy, "structure")] = props[next++ % props.length];
    }
  }
  return { version: 1, money: 500_000, rodLevel: 5, decorations, tiles, tileRotations: {}, caught: {}, farm };
}

/**
 * Ceilings per frame. Measured on commit 2aafe6a (before the levels) with the same kind of save and a phone:
 * draw calls 177 / 177 / 397 / 152 / 177, objects sent to the renderer 277 / 277 / 741 / 251 / 338, 80 000 vertices and
 * 143 MB of textures everywhere. Same order of places as PLACES.
 */
const BUDGET = {
  normal: { drawCalls: [130, 160, 150, 100, 120], drawn: [160, 200, 200, 110, 170], vertices: 12_000, textureMB: 120 },
  low: { drawCalls: [120, 150, 140, 90, 110], drawn: [150, 190, 190, 100, 160], vertices: 9_000, textureMB: 115 },
  ultra: { drawCalls: [110, 140, 130, 80, 100], drawn: [140, 180, 180, 90, 150], vertices: 8_000, textureMB: 115 },
};

test("T3: every place stays inside its frame budget at Bình thường, Nhẹ and Siêu nhẹ", async ({ browser }) => {
  test.setTimeout(240_000);
  const user = uniqueUser("t3");
  await writeShopSave(user, fullSave());
  const context = await phone(browser, 640, 360);
  try {
    const page = await context.newPage();
    await joinAsHost(page, user);
    await expect.poll(() => page.evaluate(() => (window as TestWindow).__GAME__!.textureStats()?.pending), { timeout: 60_000 }).toBe(false);
    await send(page, "debug_weather", { slot: 7 }); // snow at night: particles and lamps
    await hideShiftCard(page);
    await page.waitForTimeout(3500);
    // The save really is on screen: the numbers below mean nothing in an empty shop.
    expect((await stats(page)).objects).toBeGreaterThan(1000);
    for (const [i, place] of PLACES.entries()) {
      await goTo(page, place);
      for (const level of ["high", "normal", "low", "ultra"] as const) {
        await setLevel(page, level);
        await page.waitForTimeout(400);
        // The most of several frames: birds and workers come and go.
        const worst = { drawCalls: 0, drawn: 0, vertices: 0, textureMB: 0 };
        const before = await stats(page);
        const texts = await page.evaluate(() => (window as TestWindow).__GAME__!.mapFrameStats()!.textRedraws);
        for (let n = 0; n < 8; n++) {
          const now = await stats(page);
          for (const key of Object.keys(worst) as (keyof typeof worst)[]) worst[key] = Math.max(worst[key], now[key]);
          await page.waitForTimeout(200);
        }
        const redraws = (await stats(page)).graphicsRedraws - before.graphicsRedraws;
        const textRedraws = (await page.evaluate(() => (window as TestWindow).__GAME__!.mapFrameStats()!.textRedraws)) - texts;
        console.log(`GFX T3 ${place.area} ${level} ${JSON.stringify({ ...worst, redraws, textRedraws, objects: before.objects })}`);
        await page.screenshot({ path: `.claude/screenshots/gfx-${place.area}-${level}.png` });
        if (level === "high") continue; // Đẹp may cost more
        const max = BUDGET[level];
        const name = `${place.area} ${level}`;
        expect.soft(worst.drawCalls, `${name} draw calls`).toBeLessThanOrEqual(max.drawCalls[i]);
        expect.soft(worst.drawn, `${name} objects drawn`).toBeLessThanOrEqual(max.drawn[i]);
        expect.soft(worst.vertices, `${name} vertices`).toBeLessThanOrEqual(max.vertices);
        expect.soft(worst.textureMB, `${name} texture MB`).toBeLessThanOrEqual(max.textureMB);
        expect.soft(redraws, `${name} drawings made again while standing still`).toBeLessThanOrEqual(6);
        expect.soft(textRedraws, `${name} texts made again while standing still`).toBeLessThanOrEqual(25);
      }
    }
  } finally {
    await context.close();
  }
});

test("T4: switching levels back and forth leaves no objects behind", async ({ page }) => {
  test.setTimeout(120_000);
  await joinAsHost(page, uniqueUser("t4"));
  await expect.poll(() => areaOfPage(page), { timeout: 30_000 }).toBeTruthy();
  await send(page, "debug_weather", { slot: 7 });
  for (const place of [PLACES[2], PLACES[3]]) {
    await goTo(page, place);
    await setLevel(page, "high");
    await page.waitForTimeout(300);
    const before = await stats(page);
    for (let i = 0; i < 6; i++) for (const level of ["ultra", "normal", "low", "high"] as const) await setLevel(page, level);
    await page.waitForTimeout(300);
    const after = await stats(page);
    // Fish come and go with their name.
    expect(Math.abs(after.objects - before.objects), `${place.area}: ${before.objects} -> ${after.objects}`).toBeLessThanOrEqual(4);
    expect(Math.abs(after.textureMB - before.textureMB)).toBeLessThanOrEqual(0.5);
  }
});

test("T5: a stored level and a blocked sessionStorage do not stop an older browser", async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    Reflect.deleteProperty(Object, "hasOwn");
    Object.defineProperty(window, "sessionStorage", {
      get: () => {
        throw new DOMException("blocked", "SecurityError");
      },
    });
    localStorage.setItem("boba-graphics", "low");
  });
  // Without ?test=1: test mode never measures the frame rate, the part that reads sessionStorage.
  await page.goto("/");
  await submitPlayerName(page, uniqueUser("t5"));
  await page.locator("#lobby-graphics-btn").click();
  await expect(page.locator('.graphics-level[aria-checked="true"]')).toHaveAttribute("data-level", "low");
  await page.locator("#modal-close").click();
  await page.locator("#create-btn").click();
  await expect(page.locator("#game canvas")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("#game-loading")).toBeHidden({ timeout: 30_000 });
  expect(errors).toEqual([]);
});
