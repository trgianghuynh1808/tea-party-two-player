import { expect, test, type Page } from "@playwright/test";
import { BUILD_TILE, FARM_ENTRY_SPAWN, LIVESTOCK_ENTRY_SPAWN, MINIGAME_ENTER_ZONE, MINIGAME_GATE_DOOR_X, POND_ENTRY_SPAWN, YARD, canBuildCell, tileKey } from "@boba/shared";
import { joinAsHost, openShopDecorate, startRestaurantShift } from "./helpers";
import { TEST_CLIENT_URL, TEST_SERVER_URL } from "./ports";

/**
 * An upright browser window on a computer: the game on top over the whole width, the panel below (client/src/stacked.css).
 * - T1: nothing is cut, too small or covered: HUD, menu, cards, windows, orders, pond, garden, farm, mini game gate.
 * - T2: presses and drags on the canvas land where the mouse is, also after the window changed shape.
 * - T3: wide windows and phones (held either way) keep their layout.
 */

const SHOTS = "preview/narrow-window";
const UPRIGHT = [{ width: 360, height: 800 }, { width: 600, height: 900 }, { width: 820, height: 1180 }];

type Hook = {
  room: { sessionId: string };
  state: { players: { get(id: string): { x: number; y: number; money: number } }; decorations: { forEach(f: (d: { kind: string; x: number; y: number }) => void): void } };
  send(type: string, payload?: unknown): void;
  tiles(): Record<string, string>;
  canvasUi(): object | null;
  worldToScreen(x: number, y: number): { x: number; y: number } | null;
};
type Win = Window & { __GAME__?: Hook };

const uniqueUser = () => `nw-${Date.now().toString(36)}${Math.floor(Math.random() * 1e3)}`;
const isStacked = (page: Page) => page.evaluate(() => document.body.classList.contains("stacked"));
const shot = (page: Page, name: string) => {
  const { width, height } = page.viewportSize()!;
  return page.screenshot({ path: `${SHOTS}/${width}x${height}-${name}.png` });
};

async function enter(page: Page, user: string) {
  await joinAsHost(page, user);
  await expect(page.locator("#game-loading")).toBeHidden({ timeout: 30_000 });
  await page.waitForFunction(() => !!(window as Win).__GAME__!.canvasUi());
}

async function warp(page: Page, at: { x: number; y: number }) {
  await page.evaluate((to) => (window as Win).__GAME__!.send("debug_warp", to), at);
  await expect
    .poll(() => page.evaluate((to) => { const g = (window as Win).__GAME__!; const p = g.state.players.get(g.room.sessionId); return Math.hypot(p.x - to.x, p.y - to.y); }, at))
    .toBeLessThan(3);
  await page.waitForTimeout(400); // the camera and the panels follow
}

/** What is wrong with the shown elements: outside the window, or something else lies over their middle or corners. */
const outOfReach = (page: Page, selector: string) =>
  page.evaluate((s) => {
    const bad: string[] = [];
    const shown = [...document.querySelectorAll<HTMLElement>(s)].filter((el) => el.offsetParent || getComputedStyle(el).position === "fixed");
    if (!shown.length) bad.push(`nothing shown: ${s}`);
    for (const el of shown) {
      const r = el.getBoundingClientRect();
      const name = el.id || el.className || el.tagName;
      if (r.left < -0.5 || r.top < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5) bad.push(`outside: ${name}`);
      if (getComputedStyle(el).pointerEvents === "none") continue;
      for (const [fx, fy] of [[0.5, 0.5], [0.15, 0.5], [0.85, 0.5]]) {
        const top = document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy);
        if (!top || !(el.contains(top) || top.contains(el))) bad.push(`covered: ${name} by ${(top as HTMLElement | null)?.id || top?.className}`);
      }
    }
    return bad;
  }, selector);

/** The game over the whole width, the panel right under it, no sideways scrolling. */
async function checkLayout(page: Page) {
  const { width, height } = page.viewportSize()!;
  await expect.poll(async () => (await page.locator("#game canvas").boundingBox())!.width).toBeGreaterThan(width - 36);
  const canvas = (await page.locator("#game canvas").boundingBox())!;
  const panel = (await page.locator(".side-panel").boundingBox())!;
  expect(panel.y, "panel below the game").toBeGreaterThanOrEqual(canvas.y + canvas.height);
  expect(panel.width).toBeGreaterThan(width - 36);
  expect(panel.y + panel.height).toBeLessThanOrEqual(height);
  expect(panel.height).toBeGreaterThan(200);
  expect(await page.evaluate(() => { const p = document.querySelector(".side-panel")!; return p.scrollWidth - p.clientWidth; }), "sideways scrolling").toBeLessThanOrEqual(0);
  // The HUD has its own row above the canvas.
  for (const chip of [".profile-button", ".weather-hud"]) {
    const box = await page.locator(chip).boundingBox();
    if (box) expect(box.y + box.height, chip).toBeLessThanOrEqual(canvas.y + 1);
  }
  expect(await outOfReach(page, ".profile-button, .tool-row > .tool:not(:disabled)")).toEqual([]);
}

for (const viewport of UPRIGHT) {
  test(`T1: everything fits (${viewport.width}x${viewport.height})`, async ({ page }) => {
    test.setTimeout(150_000);
    await page.setViewportSize(viewport);
    await enter(page, uniqueUser());
    expect(await isStacked(page)).toBe(true);
    await checkLayout(page);
    await shot(page, "01-start");
    expect(await outOfReach(page, ".shift-card .venue-pick, .shift-card .link-btn")).toEqual([]);
    await page.locator("#shift-overlay .link-btn").click();

    await page.locator("#menu-btn").click();
    await shot(page, "02-menu");
    expect(await outOfReach(page, "#game-menu .tool:not([hidden])")).toEqual([]);
    for (const [button, name] of [["#leaderboard-btn", "03-leaderboard"], ["#friends-btn", "04-friends"], ["#graphics-btn", "05-graphics"]]) {
      if (!(await page.locator(button).isVisible())) await page.locator("#menu-btn").click();
      await page.locator(button).click();
      await expect(page.locator("#modal .modal-card")).toBeVisible();
      await page.waitForTimeout(500);
      await shot(page, name);
      expect(await outOfReach(page, ".modal-card, #modal-close"), name).toEqual([]);
      await page.locator("#modal-close").click();
    }
    if (!(await page.locator("#fashion-btn").isVisible())) await page.locator("#menu-btn").click();
    await page.locator("#fashion-btn").click();
    await expect(page.locator(".fashion-layer")).toBeVisible();
    await page.waitForTimeout(800);
    await shot(page, "06-fashion");
    expect(await outOfReach(page, ".fw-card")).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(page.locator(".fashion-layer")).toHaveCount(0);
    const chatButton = page.locator("#chat-hud-btn, #chat-btn").filter({ visible: true });
    if (!(await chatButton.count())) await page.locator("#menu-btn").click();
    await chatButton.click();
    await expect(page.locator(".chat-panel")).toBeVisible();
    await shot(page, "07-chat");
    expect(await outOfReach(page, ".chat-panel")).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(page.locator(".chat-panel")).toBeHidden();

    // A window longer than the screen scrolls under its title.
    await page.locator(".profile-button").click();
    await page.locator("#modal-body").evaluate((el) => el.append(Object.assign(document.createElement("div"), { id: "filler", style: "height: 2000px" })));
    await page.locator("#modal-body").evaluate((el) => (el.scrollTop = 600));
    expect(await page.locator("#modal-body").evaluate((el) => el.scrollTop)).toBe(600);
    expect(await outOfReach(page, ".modal-card, #modal-close")).toEqual([]);
    await page.locator("#filler").evaluate((el) => el.remove());
    await shot(page, "07b-profile");
    await page.locator("#modal-close").click();

    await page.locator("#emote-btn").click();
    await shot(page, "08-emotes");
    expect(await outOfReach(page, "#action-bar, #action-bar .action-btn:not(.away):not([hidden])")).toEqual([]);
    await page.locator("#emote-btn").click();

    // The yard's build panel.
    await page.locator("#build-btn").click();
    await expect(page.locator("#build-panel")).toBeVisible();
    await checkLayout(page);
    await shot(page, "09-build");
    await page.locator("#build-btn").click();

    // The mini game gate.
    await page.keyboard.press("Escape");
    await warp(page, { x: MINIGAME_GATE_DOOR_X, y: MINIGAME_ENTER_ZONE.bottom + 60 });
    await page.keyboard.down("KeyW");
    await expect(page.locator("#minigame-panel")).toBeVisible();
    await page.keyboard.up("KeyW");
    await shot(page, "10-minigame");
    expect(await outOfReach(page, ".minigame-card, .minigame-close")).toEqual([]);
    await page.locator(".minigame-close").click();

    await warp(page, FARM_ENTRY_SPAWN);
    await checkLayout(page);
    await shot(page, "11-garden");
    await warp(page, LIVESTOCK_ENTRY_SPAWN);
    await checkLayout(page);
    await shot(page, "12-livestock");

    await warp(page, POND_ENTRY_SPAWN);
    await expect(page.locator("#fishing-start")).toBeVisible();
    await shot(page, "13-pond");
    expect(await outOfReach(page, "#fishing-start, #fishing-hud, .tool-row > .tool:not(:disabled)")).toEqual([]);
    await page.locator("#fishing-start").click();
    await expect(page.locator("#fishing-start")).toBeHidden();
    await page.evaluate(() => {
      const g = (window as Win).__GAME__!;
      (g.state.players.get(g.room.sessionId) as unknown as { hookState: string }).hookState = "reel";
    });
    await expect(page.locator("#fishing-reel")).toBeVisible();
    await shot(page, "14-reel");
    expect(await outOfReach(page, "#fishing-hold")).toEqual([]);
    const toast = (await page.locator("#fishing-toast").boundingBox())!;
    expect((await page.locator("#fishing-reel").boundingBox())!.y, "reel under the toast").toBeGreaterThanOrEqual(toast.y + toast.height);
    await expect(page.locator("#fishing-summary")).toBeVisible({ timeout: 40_000 });
    await shot(page, "15-fish-results");
    expect(await outOfReach(page, "#fishing-summary, #fishing-again, #fishing-close")).toEqual([]);
    await page.locator("#fishing-close").click();

    // Orders: the panel scrolls, its buttons stay.
    await openShopDecorate(page);
    await checkLayout(page);
    await shot(page, "16-decorate");
    await page.locator("#build-btn").click();
    await startRestaurantShift(page);
    await page.evaluate(() => { for (let i = 0; i < 4; i++) (window as Win).__GAME__!.send("debug_order", { drinks: ["latte"] }); });
    await expect.poll(() => page.locator("#orders-panel .order").count()).toBeGreaterThan(2);
    await shot(page, "17-orders");
    await page.locator(".side-panel").evaluate((el) => (el.scrollTop = el.scrollHeight));
    await checkLayout(page);
    expect(await outOfReach(page, "#orders-panel .order:last-child")).toEqual([]);
  });
}

/** Page point of a world point once the camera stands still. */
async function pagePoint(page: Page, x: number, y: number) {
  const at = () => page.evaluate(([wx, wy]) => (window as Win).__GAME__!.worldToScreen(wx, wy)!, [x, y] as const);
  let last = await at();
  await expect
    .poll(async () => {
      const before = last;
      last = await at();
      return Math.hypot(last.x - before.x, last.y - before.y);
    }, { intervals: [250] })
    .toBeLessThan(0.3);
  return last;
}

async function drag(page: Page, card: string, to: { x: number; y: number }) {
  const from = page.locator(card).first();
  await from.scrollIntoViewIfNeeded();
  const box = (await from.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
}

test("T2: presses and drags land where the mouse is, also after the window changed shape", async ({ page, request }) => {
  test.setTimeout(120_000);
  const user = uniqueUser();
  await page.setViewportSize({ width: 1280, height: 800 });
  await enter(page, user);
  expect(await isStacked(page)).toBe(false);
  const money = await request.patch(`${TEST_SERVER_URL}/admin/users/${encodeURIComponent(user)}/money`, { headers: { Authorization: "Bearer test-admin-token" }, data: { set: 5000 } });
  expect(money.ok()).toBe(true);
  await page.locator("#build-btn").click();

  // A row of free cells in the yard, one or two for every window size.
  const row: { cx: number; cy: number }[] = [];
  for (let cy = 4; cy < 14 && row.length < 8; cy++) {
    row.length = 0;
    for (let cx = 0; cx < 60 && row.length < 8; cx++) canBuildCell(cx, cy) ? row.push({ cx, cy }) : (row.length = 0);
  }
  expect(row).toHaveLength(8);
  const centre = (c: { cx: number; cy: number }) => ({ x: (c.cx + 0.5) * BUILD_TILE, y: YARD.y + (c.cy + 0.5) * BUILD_TILE });
  const middle = centre(row[4]);
  await warp(page, { x: middle.x, y: middle.y + 90 });
  const tiles = () => page.evaluate(() => (window as Win).__GAME__!.tiles());

  for (const [i, size] of [...UPRIGHT, { width: 1280, height: 800 }].entries()) {
    await page.setViewportSize(size);
    await expect.poll(() => isStacked(page)).toBe(size.height > size.width);
    if (size.height > size.width) await checkLayout(page);
    // Dragged out of the panel.
    const [dropped, painted] = [row[2 * i], row[2 * i + 1]];
    const to = await pagePoint(page, centre(dropped).x, centre(dropped).y);
    await drag(page, '#build-panel button[data-tool="decor_plant"]', to);
    await expect.poll(async () => (await tiles())[tileKey(dropped.cx, dropped.cy, "structure")], `dropped at ${size.width}`).toBe("decor_plant");
    // Pressed on the canvas near the edge of a cell: an offset of a few pixels would hit its neighbour.
    await page.locator('#build-panel button[data-tool="floor_wood"]').click();
    const edge = await pagePoint(page, centre(painted).x - BUILD_TILE * 0.35, centre(painted).y - BUILD_TILE * 0.35);
    await page.mouse.click(edge.x, edge.y, { delay: 60 });
    await expect.poll(async () => (await tiles())[tileKey(painted.cx, painted.cy, "floor")], `painted at ${size.width}`).toBe("floor_wood");
    await page.keyboard.press("Escape");
    await shot(page, "20-built");
  }
  expect(Object.values(await tiles()).sort()).toEqual([...Array(4).fill("decor_plant"), ...Array(4).fill("floor_wood")]);
});

for (const { width, height, touch } of [
  { width: 1280, height: 800, touch: false },
  { width: 844, height: 390, touch: true },
  { width: 390, height: 844, touch: true },
]) {
  test(`T3: not stacked (${width}x${height}${touch ? " touch" : ""})`, async ({ browser }) => {
    const context = await browser.newContext({ baseURL: TEST_CLIENT_URL, viewport: { width, height }, hasTouch: touch, isMobile: touch });
    try {
      const page = await context.newPage();
      await enter(page, uniqueUser());
      expect(await isStacked(page)).toBe(false);
      expect(await page.evaluate(() => document.body.classList.contains("force-landscape"))).toBe(touch && height > width);
      // Side by side: along the long side of the screen.
      const canvas = (await page.locator("#game canvas").boundingBox())!;
      const panel = (await page.locator(".side-panel").boundingBox())!;
      if (height > width) expect(panel.y).toBeGreaterThanOrEqual(canvas.y + canvas.height);
      else expect(panel.x).toBeGreaterThanOrEqual(canvas.x + canvas.width);
      await shot(page, "30-side-by-side");
    } finally {
      await context.close();
    }
  });
}
