import { devices, expect, test, type Page } from "@playwright/test";
import { GIFT_BOX_DAILY_LIMIT, GIFT_BOX_MAX, NOEL_ACTIVE, NOEL_ALL_PARTS } from "@boba/shared";
import { joinAsGuest, joinAsHost } from "./helpers";

type Win = {
  __GAME__?: {
    send(type: string, payload?: unknown): void;
    playerScreenPoint(id: string): { x: number; y: number } | null;
    room: { roomId: string; sessionId: string };
    state: {
      noelParts: number;
      giftBoxes: { size: number; values(): Iterable<{ x: number; y: number }> };
      players: { get(id: string): { x: number; y: number; money: number } | undefined };
    };
  };
};

/** Names are cut to 16 characters and saves are kept, so a whole Date.now() would come back as an earlier player. */
const uniqueName = (tag: string) => `${tag}-${Date.now().toString(36)}`;
const SHOTS = process.env.NOEL_SHOTS;
/** Open ground below the tea shop's lot. */
const BOX = { x: 260, y: 1620 };

const send = (page: Page, type: string, payload?: unknown) =>
  page.evaluate(([t, p]) => (window as unknown as Win).__GAME__!.send(t as string, p), [type, payload] as const);
const me = (page: Page) =>
  page.evaluate(() => {
    const g = (window as unknown as Win).__GAME__!;
    const { x, y, money } = g.state.players.get(g.room.sessionId)!;
    return { x, y, money };
  });
const boxes = (page: Page) => page.evaluate(() => [...(window as unknown as Win).__GAME__!.state.giftBoxes.values()].map(({ x, y }) => ({ x, y })));
const boxCount = (page: Page, n: number) => expect.poll(async () => (await boxes(page)).length, { timeout: 15_000 }).toBe(n);
/** The box the test itself dropped at BOX (others may fall by themselves meanwhile). */
const boxHere = (page: Page, there: boolean) =>
  expect.poll(async () => (await boxes(page)).some((b) => b.x === BOX.x && b.y === BOX.y), { timeout: 15_000 }).toBe(there);
/** Wait for the scene and put away the shift card, which lies over the yard (and takes the touches). */
async function sceneReady(page: Page) {
  await page.waitForFunction(() => {
    const g = (window as unknown as Win).__GAME__!;
    return g.playerScreenPoint(g.room.sessionId) !== null && !!g.state.players.get(g.room.sessionId);
  });
  await page.locator("#shift-overlay .link-btn").click();
  await expect(page.locator("#shift-overlay .shift-card")).toHaveCount(0);
  await send(page, "debug_weather", { slot: 0 }); // daylight for the screenshots
}

async function warp(page: Page, x: number, y: number) {
  await send(page, "debug_warp", { x, y });
  await expect.poll(async () => Math.hypot((await me(page)).x - x, (await me(page)).y - y), { timeout: 15_000 }).toBeLessThan(6);
}
/** Start from an empty yard (switching off and on also resets the clock of the first box). */
async function emptyYard(page: Page) {
  await send(page, "debug_noel", { parts: NOEL_ACTIVE });
  await boxCount(page, 0);
  await send(page, "debug_noel", { parts: NOEL_ALL_PARTS });
}

test("T1: walking onto a box gives its money to that player only", async ({ page }) => {
  test.setTimeout(120_000);
  await joinAsHost(page, uniqueName("gwalk"));
  await sceneReady(page);
  await emptyYard(page);
  await warp(page, BOX.x - 130, BOX.y);
  await send(page, "debug_gift_box", BOX);
  await boxHere(page, true);
  const before = (await me(page)).money;
  await page.waitForTimeout(1500); // it lands
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/gift-1.png` });
  await page.keyboard.down("ArrowRight");
  await boxHere(page, false);
  await page.keyboard.up("ArrowRight");
  if (SHOTS) await page.waitForTimeout(150).then(() => page.screenshot({ path: `${SHOTS}/gift-2.png` }));
  const gain = (await me(page)).money - before;
  expect(gain).toBeGreaterThanOrEqual(15);
  expect(gain).toBeLessThanOrEqual(40);
});

test("T2: two players grab the same box: exactly one is paid; switching off clears the yard for both", async ({ browser }) => {
  test.setTimeout(180_000);
  const contexts = [await browser.newContext(), await browser.newContext()];
  try {
    const [host, guest] = [await contexts[0].newPage(), await contexts[1].newPage()];
    await joinAsHost(host, uniqueName("gh"));
    const roomId = await host.evaluate(() => (window as unknown as Win).__GAME__!.room.roomId);
    await joinAsGuest(guest, roomId, uniqueName("gg"));
    await Promise.all([sceneReady(host), sceneReady(guest)]);
    await emptyYard(host);
    for (let round = 0; round < 3; round++) {
      await Promise.all([warp(host, BOX.x - 100, BOX.y), warp(guest, BOX.x + 100, BOX.y)]);
      await send(host, "debug_gift_box", BOX);
      await boxHere(host, true);
      const before = (await me(host)).money + (await me(guest)).money;
      const [h0, g0] = [(await me(host)).money, (await me(guest)).money];
      await Promise.all([send(host, "debug_warp", BOX), send(guest, "debug_warp", BOX)]);
      await boxHere(host, false);
      await expect.poll(async () => (await me(host)).money + (await me(guest)).money).toBeGreaterThan(before);
      const gains = [(await me(host)).money - h0, (await me(guest)).money - g0];
      expect(gains.filter((g) => g > 0), `${gains}`).toHaveLength(1);
      expect(Math.max(...gains)).toBeLessThanOrEqual(40);
    }
    // Dropped where the server likes, near the players, never more than three.
    await Promise.all([warp(host, 300, 1700), warp(guest, 340, 1700)]);
    for (let i = 0; i < GIFT_BOX_MAX + 2; i++) await send(host, "debug_gift_box");
    await boxCount(guest, GIFT_BOX_MAX);
    await host.waitForTimeout(1500);
    if (SHOTS) await host.screenshot({ path: `${SHOTS}/gift-3.png` });
    await send(host, "debug_noel", { parts: NOEL_ACTIVE });
    await Promise.all([boxCount(host, 0), boxCount(guest, 0)]);
  } finally {
    await Promise.all(contexts.map((c) => c.close()));
  }
});

test("T3: the daily limit still holds after leaving and opening another room", async ({ browser }) => {
  test.setTimeout(180_000);
  const name = uniqueName("gday");
  let money = 0;
  for (const visit of [1, 2]) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await joinAsHost(page, name);
    await sceneReady(page);
    await emptyYard(page);
    await warp(page, BOX.x, BOX.y);
    if (visit === 1) {
      for (let i = 1; i <= GIFT_BOX_DAILY_LIMIT; i++) {
        const before = (await me(page)).money;
        await send(page, "debug_gift_box", BOX);
        await expect.poll(async () => (await me(page)).money, { timeout: 15_000 }).toBeGreaterThan(before);
      }
      money = (await me(page)).money;
    }
    // One too many: it stays on the ground and pays nothing.
    await send(page, "debug_gift_box", BOX);
    await boxHere(page, true);
    await page.waitForTimeout(1000);
    await boxHere(page, true);
    expect((await me(page)).money).toBe(money);
    if (SHOTS && visit === 2) await page.screenshot({ path: `${SHOTS}/gift-4.png` });
    await context.close();
  }
});

test("T4: on a phone the box is picked up with the joystick", async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({ ...devices["Pixel 5"], viewport: { width: 740, height: 360 } });
  try {
    const page = await context.newPage();
    await joinAsHost(page, uniqueName("gm"));
    await sceneReady(page);
    await emptyYard(page);
    await warp(page, BOX.x - 130, BOX.y);
    await send(page, "debug_gift_box", BOX);
    await boxHere(page, true);
    const before = (await me(page)).money;
    await page.waitForTimeout(1500);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/gift-5.png` });
    // Drag to the right in the lower left of the canvas, where the joystick appears.
    const box = (await page.locator("canvas").first().boundingBox())!;
    const [x, y] = [box.x + box.width * 0.2, box.y + box.height * 0.75];
    const touch = await context.newCDPSession(page);
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let i = 1; i <= 5; i++) await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + i * 12, y }] });
    await boxHere(page, false);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/gift-6.png` });
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    expect((await me(page)).money).toBeGreaterThan(before);
  } finally {
    await context.close();
  }
});

test("T5: the boxes' pictures failed: they are fetched again without waiting for another box", async ({ page }) => {
  test.setTimeout(120_000);
  let asked = 0;
  await page.route("**/items/noel/gift_box_0.png", (route) => (asked++ ? route.continue() : route.fulfill({ status: 404, body: "" })));
  await joinAsHost(page, uniqueName("gart"));
  await sceneReady(page);
  await emptyYard(page);
  await warp(page, BOX.x - 130, BOX.y);
  await send(page, "debug_gift_box", BOX);
  await boxHere(page, true);
  await expect.poll(() => asked, { timeout: 20_000 }).toBe(2);
});
