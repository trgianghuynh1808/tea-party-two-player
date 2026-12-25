import { readFile } from "node:fs/promises";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { Client } from "@colyseus/sdk";
import { LEGACY_CHARACTERS, FARM, FARM_BIRD_NEST, FARM_ENTRY_SPAWN, FARM_WORKER_HOME, PLAYER_CHARACTER_PATH, ROOM_NAME, SHOP_ENTRY_SPAWN, emptyFarmSave, farmLandSpot, getFarmCrop, type FarmSave } from "@boba/shared";
import { joinAsGuest, joinAsHost, writeShopSave } from "./helpers";
import { TEST_CLIENT_URL, TEST_SERVER_URL } from "./ports";

/**
 * The garden for newcomers, and news of what the hired workers do:
 * - T1: the three first steps are ticked off one by one; buying seeds too early is warned about but works.
 * - T2: a player clock 15 s off (either way) still shows the workers walking.
 * - T3: a crop picture that fails to load shows a stand-in, then itself once it can be fetched.
 * - T4: a worker's sowing and harvest reach the host with "+N EXP"; work done elsewhere / offline comes as one summary.
 * - T5: garden texts are >= 11 CSS px on a 640x360 phone and not on top of each other.
 * - T6: offline work is told even if the owner first played in someone else's room (their garden loaded there).
 * - T7: work done while only a guest was in the room is told after that room closed.
 * - T8: the scenery pictures are on screen, and buying a land swaps its picture for both players.
 * - T9: with the scenery blocked the garden is plain but playable, and the pictures come once they can be fetched.
 * - T10: seeds are bought 1 / 10 / 50 / 100 at a time; the price is the total and a double click buys one lot.
 * - T11: a server that takes fewer seeds at once refuses the lot: nothing is paid and the button works again.
 */

type Box = { left: number; top: number; right: number; bottom: number };
type Sign = Box & { text: string; fontSize: number };
type Hook = {
  room: { sessionId: string };
  state: { players: Map<string, { xp: number; money: number }>; farm: { workers: { plotId: number }[]; seeds: Map<string, number> } };
  send(type: string, payload?: unknown): void;
  farmWorkers(): unknown[];
  canvasUi(): { scale: number; signs: Sign[] };
};
type TestWindow = { __GAME__?: Hook };

let userSeq = 0;
const uniqueUser = () => `fo-${Date.now().toString(36)}-${userSeq++}`;
const carrot = getFarmCrop("carrot")!;

const send = (page: Page, type: string, payload?: unknown) =>
  page.evaluate(([t, p]) => (window as TestWindow).__GAME__!.send(t as string, p), [type, payload] as const);
const ui = (page: Page) => page.evaluate(() => (window as TestWindow).__GAME__!.canvasUi());
const xpOf = (page: Page) =>
  page.evaluate(() => {
    const g = (window as TestWindow).__GAME__!;
    return g.state.players.get(g.room.sessionId)!.xp;
  });

async function enterFarm(page: Page) {
  await page.waitForFunction(() => !!(window as TestWindow).__GAME__?.canvasUi?.());
  await send(page, "debug_warp", FARM_ENTRY_SPAWN);
  await expect(page.locator("#farm-panel")).toBeVisible();
}

/** A garden with its first land bought and `workers` hired, everyone free at home. */
function gardenSave(workers: number, now = Date.now()): FarmSave {
  const farm = emptyFarmSave(now);
  for (const plot of farm.plots.slice(0, 6)) plot.owned = true;
  for (let i = 0; i < workers; i++) farm.workers.push({ nextActAt: now, appearance: "sunflower" });
  return farm;
}
const saveOf = (farm: FarmSave) => ({ version: 1, money: 1000, decorations: [], farm });

test("T1: a newcomer sees the first steps and is warned before buying seeds too early", async ({ page }) => {
  const user = uniqueUser();
  await writeShopSave(user, saveOf(emptyFarmSave(Date.now())));
  await joinAsHost(page, user);
  await enterFarm(page);
  const steps = page.locator("#farm-guide li");
  await expect(steps).toHaveText(["Mua đất", "Thuê nhân viên", "Mua hạt"]);
  await expect(page.locator("#farm-guide li.done")).toHaveCount(0);
  await expect(page.locator("#farm-worker-status")).toContainText("Chưa thuê nhân viên nào");
  await expect(page.locator("#farm-bird-status")).toContainText("Chưa có chim nào");

  await page.locator('.farm-tab[data-tab="shop"]').click();
  const warning = page.locator("#farm-seed-warn");
  await expect(warning).toContainText("chưa mua đất và thuê nhân viên");
  // Still in view next to the last seed of the long list, and one click still buys.
  const last = page.locator(".farm-buy-seeds").last();
  await last.scrollIntoViewIfNeeded();
  await expect(warning).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: ".agents/screenshots/t7-warning.png" });
  await page.locator('.farm-buy-seeds[data-species="carrot"]').click();
  await expect(steps.nth(2)).toHaveClass(/done/);
  await expect(steps.nth(0)).toHaveClass(/next/);

  await page.locator("#farm-buy-plot").click();
  await expect(steps.nth(0)).toHaveClass(/done/);
  await expect(warning).toContainText("chưa thuê nhân viên:");
  await page.locator("#farm-hire-worker").click();
  await expect(page.locator("#farm-guide")).toBeHidden();
  await expect(warning).toBeHidden();
  await page.locator('.farm-tab[data-tab="garden"]').click();
  await expect(page.locator("#farm-worker-status")).not.toContainText("Chưa thuê nhân viên nào");
});

for (const skew of [15_000, -15_000]) {
  test(`T2: workers are seen walking with the player's clock ${skew / 1000} s off`, async ({ page }) => {
    await page.addInitScript((ms) => {
      const real = Date.now.bind(Date);
      Date.now = () => real() + ms;
    }, skew);
    const user = uniqueUser();
    await writeShopSave(user, saveOf(gardenSave(1)));
    await joinAsHost(page, user);
    await enterFarm(page);
    // While the server has the worker on a trip, it is drawn and the panel says what it does.
    await expect
      .poll(() => page.evaluate(() => (window as TestWindow).__GAME__!.farmWorkers().length), { timeout: 20_000, intervals: [100] })
      .toBe(1);
    await expect(page.locator(".farm-worker-state")).toContainText(/Đi tới ô|Đang sới/, { timeout: 20_000 });
  });
}

test("T3: a blocked crop picture shows a stand-in and then itself", async ({ page }) => {
  const user = uniqueUser();
  const farm = gardenSave(0);
  farm.plots[0].tilled = true;
  farm.plots[0].crop = { species: carrot.id, phase: "ripe", phaseEndsAt: Date.now() - 1000 };
  farm.storage.vegetables[carrot.id] = 1;
  await writeShopSave(user, saveOf(farm));
  const blocked = /\/crops\/carrot-[a-z]+\.png/;
  await page.route(blocked, (route) => route.abort());
  await joinAsHost(page, user);
  await enterFarm(page);
  const standIn = async () => (await ui(page)).signs.some((s) => s.text === "🌾");
  await expect.poll(standIn).toBe(true);
  const stored = page.locator('.farm-inv-cell[data-kind="vegetables"][data-species="carrot"] img');
  await expect(stored).toHaveAttribute("src", /^data:image/);
  await page.screenshot({ path: ".agents/screenshots/t7-fallback.png" });

  await page.unroute(blocked);
  await expect.poll(standIn, { timeout: 40_000 }).toBe(false);
  await expect(stored).toHaveAttribute("src", /carrot-item\.png$/, { timeout: 40_000 });
  await page.screenshot({ path: ".agents/screenshots/t7-fallback-gone.png" });
});

test("T4: the host is told what the workers sowed and harvested, with the EXP", async ({ page }) => {
  test.setTimeout(120_000);
  const user = uniqueUser();
  const now = Date.now();
  // Two hours away: the seven carrot seeds were sown and harvested offline.
  const farm = gardenSave(2, now - 2 * 3600_000);
  farm.storage.seeds[carrot.id] = 7;
  await writeShopSave(user, saveOf(farm));
  await joinAsHost(page, user);
  await enterFarm(page);
  const log = page.locator("#farm-staff-log");
  await expect(log).toContainText("Lúc bạn vắng", { timeout: 15_000 });
  await expect(log).toContainText(`thu hoạch 7 ${carrot.name} (+${7 * carrot.exp} EXP)`);
  await expect(log).toContainText(`gieo 7 ${carrot.name}`);
  expect(await xpOf(page)).toBe(7 * carrot.exp);

  // Live: one seed is sown, then harvested about half a minute later.
  await send(page, "farm_action", { action: "buy_seed", species: carrot.id, count: 1 });
  await expect(log).toHaveText(`Nhân viên vừa 🌱 gieo 1 ${carrot.name}`, { timeout: 30_000 });
  await expect(log).toHaveText(`Nhân viên vừa 🧺 thu hoạch 1 ${carrot.name} (+${carrot.exp} EXP)`, { timeout: 60_000 });
  expect(await xpOf(page)).toBe(8 * carrot.exp);
  await page.screenshot({ path: ".agents/screenshots/t7-log.png" });

  // Outside the garden nothing pops up; the summary waits at the garden's door.
  await send(page, "farm_action", { action: "buy_seed", species: carrot.id, count: 1 });
  await expect.poll(() => page.evaluate(() => (window as TestWindow).__GAME__!.state.farm.seeds.get("carrot"))).toBe(1);
  await send(page, "debug_warp", SHOP_ENTRY_SPAWN);
  await expect(page.locator("#farm-panel")).toBeHidden();
  await expect
    .poll(() => page.evaluate(() => (window as TestWindow).__GAME__!.state.farm.seeds.get("carrot") ?? 0), { timeout: 30_000 })
    .toBe(0);
  await page.waitForTimeout(7_000);
  await enterFarm(page);
  await expect(log).toHaveText(`Lúc bạn vắng, nhân viên đã 🌱 gieo 1 ${carrot.name}`);
});

test("T5: garden texts are readable on a small phone", async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: TEST_CLIENT_URL,
    viewport: { width: 640, height: 360 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    const page = await context.newPage();
    const user = uniqueUser();
    await writeShopSave(user, saveOf(gardenSave(0)));
    await joinAsHost(page, user);
    await enterFarm(page);
    await page.waitForTimeout(500);
    await page.screenshot({ path: ".agents/screenshots/t7-phone.png" });
    const { scale, signs } = await ui(page);
    const garden = signs.filter((s) => s.left > FARM_ENTRY_SPAWN.x - 600);
    const texts = garden.map((s) => s.text);
    expect(texts).toEqual(expect.arrayContaining(["⬅ Ra về", "Ô 1", "Ô 4", "Đã mua"]));
    expect(texts.filter((t) => t.startsWith("— $"))).toHaveLength(3);
    for (const s of garden) expect(s.fontSize * scale, s.text).toBeGreaterThanOrEqual(11);
    const overlap = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    expect(garden.flatMap((a, i) => garden.slice(i + 1).filter((b) => overlap(a, b)).map((b) => `${a.text} x ${b.text}`))).toEqual([]);
    await page.locator('.farm-tab[data-tab="shop"]').tap();
    await page.screenshot({ path: ".agents/screenshots/t7-phone-shop.png" });
  } finally {
    await context.close();
  }
});

/** Another player, connected over the SDK (no browser). */
async function sdkPlayer(request: APIRequestContext) {
  const username = uniqueUser();
  const res = await request.post(`${TEST_SERVER_URL}${PLAYER_CHARACTER_PATH}`, { data: { username, characterId: LEGACY_CHARACTERS[0].id } });
  expect(res.ok()).toBe(true);
  return { client: new Client(TEST_SERVER_URL), options: { username, deviceId: `device-${username}` } };
}

/** Back to the lobby, then into a new room of their own. */
async function leaveAndOpenRoom(page: Page, between: () => Promise<void> = async () => {}) {
  await page.evaluate(() => document.querySelector<HTMLButtonElement>("#leave-btn")!.click());
  await expect(page.locator("#lobby-main")).toBeVisible();
  await between();
  await page.locator("#create-btn").click();
  await enterFarm(page);
}

test("T6: offline work is still told when the garden was loaded in someone else's room first", async ({ page, request }) => {
  const user = uniqueUser();
  const farm = gardenSave(2, Date.now() - 2 * 3600_000);
  farm.storage.seeds[carrot.id] = 7;
  await writeShopSave(user, saveOf(farm));
  const other = await sdkPlayer(request);
  const room = await other.client.create(ROOM_NAME, other.options);
  room.onMessage("*", () => {});
  await joinAsGuest(page, room.roomId, user);
  await expect.poll(() => xpOf(page)).toBe(7 * carrot.exp); // caught up already

  await leaveAndOpenRoom(page);
  const log = page.locator("#farm-staff-log");
  await expect(log).toContainText("Lúc bạn vắng", { timeout: 15_000 });
  await expect(log).toContainText(`thu hoạch 7 ${carrot.name} (+${7 * carrot.exp} EXP)`);
  await expect(log).toContainText(`gieo 7 ${carrot.name}`);
  await room.leave();
});

test("T7: work done while only a guest was around is told after the room closed", async ({ page, request }) => {
  test.setTimeout(90_000);
  const user = uniqueUser();
  const farm = gardenSave(1);
  farm.plots[0].tilled = true;
  farm.plots[0].crop = { species: carrot.id, phase: "mature", phaseEndsAt: Date.now() + 20_000 };
  farm.plots[0].pestCooldownUntil = Date.now() + 3600_000;
  await writeShopSave(user, saveOf(farm));
  await joinAsHost(page, user);
  const roomId = await page.evaluate(() => (window as unknown as { __GAME__: { room: { roomId: string } } }).__GAME__.room.roomId);
  const mate = await sdkPlayer(request);
  const stays = await mate.client.joinById<{ farm: { vegetables: Map<string, number> } }>(roomId, mate.options);
  stays.onMessage("*", () => {});
  const harvested = () => stays.state.farm?.vegetables.get(carrot.id) ?? 0;

  await leaveAndOpenRoom(page, async () => {
    expect(harvested()).toBe(0);
    await expect.poll(harvested, { timeout: 40_000 }).toBe(1);
    await stays.leave();
    await expect
      .poll(async () => (await (await request.get(`${TEST_SERVER_URL}/rooms`)).text()).includes(roomId), { timeout: 10_000 })
      .toBe(false);
  });
  const log = page.locator("#farm-staff-log");
  await expect(log).toHaveText(`Lúc bạn vắng, nhân viên đã 🧺 thu hoạch 1 ${carrot.name} (+${carrot.exp} EXP)`, { timeout: 15_000 });
});

/** Scenery pictures and where their top-left corner goes, relative to the garden box. */
const home = { x: FARM_WORKER_HOME.x - FARM.x - 64, y: FARM_WORKER_HOME.y - FARM.y - 130 };
const nest = { x: FARM_BIRD_NEST.x - FARM.x - 32, y: FARM_BIRD_NEST.y - FARM.y - 32 };
const landAt = (land: number, height: number) => ({ x: farmLandSpot(land).x - FARM.x - 166, y: farmLandSpot(land).y - FARM.y - height / 2 });

/** Share (0..1) of a scenery picture's solid pixels that the game canvas really shows at `at` (weather tint allowed for). */
async function shownShare(page: Page, art: string, at: { x: number; y: number }): Promise<number> {
  const png = (await readFile(`client/public/assets/farm/scene/${art}.png`)).toString("base64");
  return page.evaluate(
    async ({ png, at }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${png}`;
      await img.decode();
      const read = (source: CanvasImageSource, x: number, y: number) => {
        const copy = document.createElement("canvas");
        copy.width = img.width;
        copy.height = img.height;
        const ctx = copy.getContext("2d", { willReadFrequently: true })!;
        ctx.drawImage(source, -x, -y);
        return ctx.getImageData(0, 0, img.width, img.height).data;
      };
      const want = read(img, 0, 0);
      const game = document.querySelector<HTMLCanvasElement>("#game canvas")!;
      // Inside a frame, after Phaser drew it: the WebGL buffer is only readable until the frame is shown.
      const got = await new Promise<Uint8ClampedArray>((done) => requestAnimationFrame(() => done(read(game, at.x, at.y))));
      let solid = 0;
      let same = 0;
      for (let i = 0; i < want.length; i += 4) {
        if (want[i + 3] < 255) continue;
        solid += 1;
        if ([0, 1, 2].every((c) => Math.abs(want[i + c] - got[i + c]) <= 32)) same += 1;
      }
      return same / solid;
    },
    { png, at },
  );
}

test("T8: the scenery pictures are shown, and buying a land swaps its picture for both players", async ({ browser }) => {
  test.setTimeout(120_000);
  const hostCtx = await browser.newContext({ baseURL: TEST_CLIENT_URL });
  const guestCtx = await browser.newContext({ baseURL: TEST_CLIENT_URL });
  try {
    const host = await hostCtx.newPage();
    const guest = await guestCtx.newPage();
    const user = uniqueUser();
    await writeShopSave(user, saveOf(emptyFarmSave(Date.now())));
    await joinAsHost(host, user);
    const roomId = await host.evaluate(() => (window as unknown as { __GAME__: { room: { roomId: string } } }).__GAME__.room.roomId);
    await joinAsGuest(guest, roomId, `${user}g`);
    await send(host, "debug_weather", { slot: 0 }); // a spring day: a light tint and a few petals
    for (const page of [host, guest]) {
      await enterFarm(page);
      // The weather tint is still fading in (longer on a slow machine), so every picture is polled.
      const share = (art: string, at: { x: number; y: number }, message = art) =>
        expect.poll(() => shownShare(page, art, at), { message, timeout: 20_000 });
      await share("background", { x: 0, y: 0 }).toBeGreaterThan(0.6);
      await share("worker-house", home).toBeGreaterThan(0.6); // the money text covers part of the roof
      await share("bird-nest", nest).toBeGreaterThan(0.85);
      for (const land of [0, 1, 2, 3]) {
        await share(`land-wild-${land % 2}`, landAt(land, 224), `land ${land}`).toBeGreaterThan(0.85);
      }
      // Last: a "not shown" share only means something once the tint has faded enough for the ones above.
      await share("land-owned-0", landAt(0, 194)).toBeLessThan(0.5);
    }

    await host.locator('.farm-tab[data-tab="shop"]').click();
    await host.locator("#farm-buy-plot").click();
    for (const page of [host, guest]) {
      await expect.poll(() => shownShare(page, "land-owned-0", landAt(0, 194)), { timeout: 20_000 }).toBeGreaterThan(0.85);
      await expect.poll(() => shownShare(page, "land-wild-1", landAt(1, 224)), { timeout: 20_000 }).toBeGreaterThan(0.85);
      await expect.poll(() => shownShare(page, "land-wild-0", landAt(0, 224)), { timeout: 20_000 }).toBeLessThan(0.5);
    }
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

for (const size of [
  { width: 1280, height: 800 },
  { width: 640, height: 360 },
  { width: 360, height: 800 },
]) {
  const tag = `${size.width}x${size.height}`;
  test(`T10: buying seeds in lots at ${tag}`, async ({ browser }) => {
    const phone = size.width < 1000;
    const context = await browser.newContext({ baseURL: TEST_CLIENT_URL, viewport: size, hasTouch: phone, isMobile: phone });
    try {
      const page = await context.newPage();
      // The first tap would go fullscreen and resize the page.
      await page.addInitScript(() => {
        Element.prototype.requestFullscreen = () => Promise.reject(new Error("off in tests"));
      });
      const user = uniqueUser();
      await writeShopSave(user, { ...saveOf(emptyFarmSave(Date.now())), money: 120 });
      await joinAsHost(page, user);
      await enterFarm(page);
      const later = page.locator("#shift-overlay .link-btn");
      if (await later.isVisible()) await later.click();
      const stock = () =>
        page.evaluate(() => {
          const g = (window as TestWindow).__GAME__!;
          return { money: g.state.players.get(g.room.sessionId)!.money, seeds: Object.fromEntries(g.state.farm.seeds.entries()) };
        });
      const seed = (id: string) => page.locator(`.farm-buy-seeds[data-species="${id}"]`);
      const lot = (n: number) => page.locator(`.farm-qty-btn[data-qty="${n}"]`);

      await page.locator('.farm-tab[data-tab="shop"]').click();
      await expect(page.locator(".farm-qty-btn")).toHaveText(["1", "10", "50", "100"]);
      await expect(lot(1)).toHaveAttribute("aria-pressed", "true");
      await expect(seed("carrot")).toContainText("$5 · 30s");

      await lot(10).click();
      await expect(lot(10)).toHaveAttribute("aria-pressed", "true");
      await expect(lot(1)).toHaveAttribute("aria-pressed", "false");
      await expect(seed("carrot")).toContainText("x10 · $50 30s");
      // Two clicks in a row, as fast as they come: one lot.
      await seed("carrot").evaluate((btn: HTMLElement) => [1, 2].forEach(() => btn.click()));
      await expect.poll(stock).toEqual({ money: 70, seeds: { carrot: 10 } });
      await expect(seed("carrot")).toBeEnabled();
      expect(await stock()).toEqual({ money: 70, seeds: { carrot: 10 } });

      // Too little for the lot: locked, with what is missing, though one seed is affordable.
      await expect(seed("corn")).toBeDisabled();
      await expect(seed("corn")).toContainText("x10 · $80 Còn thiếu $10");
      await expect(seed("lettuce")).toBeEnabled();

      // Each lot size is a finger wide; the picker, the warning and the first two seeds fit one view.
      await page.locator("#farm-seed-warn").evaluate((el) => el.scrollIntoView({ block: "center" }));
      await page.screenshot({ path: `.agents/screenshots/t43-${tag}-lots.png` });
      const sizes = await page.locator(".farm-qty-btn").evaluateAll((els) => els.map((el) => [(el as HTMLElement).offsetWidth, (el as HTMLElement).offsetHeight, (el as HTMLElement).offsetTop]));
      if (phone) for (const [w, h] of sizes) expect(Math.min(w, h)).toBeGreaterThanOrEqual(40);
      expect(new Set(sizes.map(([, , top]) => top)).size).toBe(1);
      for (const it of [lot(1), lot(100), seed("carrot"), seed("lettuce")]) {
        await expect(it).toBeInViewport({ ratio: 1 });
        await it.click({ trial: true }); // nothing on top
      }
      const heights = await page.locator(".farm-buy-seeds").evaluateAll((els) => els.map((el) => (el as HTMLElement).offsetHeight));
      expect(Math.max(...heights)).toBeLessThanOrEqual(56);
      const wide = await page.locator(".farm-page[data-page=shop]").evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(wide).toBeLessThanOrEqual(0);
      await page.locator("#farm-buy-bird").evaluate((el) => el.scrollIntoView({ block: "end" }));
      await page.screenshot({ path: `.agents/screenshots/t43-${tag}-picks.png` });

      // The choice stays while the panel lives.
      await page.locator('.farm-tab[data-tab="store"]').click();
      await page.locator('.farm-tab[data-tab="shop"]').click();
      await expect(lot(10)).toHaveAttribute("aria-pressed", "true");
      await lot(50).click();
      await expect(seed("carrot")).toContainText("x50 · $250 Còn thiếu $180");
      await expect(seed("carrot")).toBeDisabled();
      await lot(1).click();
      await expect(seed("corn")).toBeEnabled();
      await seed("corn").click();
      await expect.poll(stock).toEqual({ money: 62, seeds: { carrot: 10, corn: 1 } });
    } finally {
      await context.close();
    }
  });
}

test("T11: a server with a smaller limit refuses the lot and nothing is stuck", async ({ page }) => {
  const user = uniqueUser();
  await writeShopSave(user, saveOf(emptyFarmSave(Date.now())));
  await joinAsHost(page, user);
  await enterFarm(page);
  // 101 is to this server what 50 is to one that still stops at 20.
  await page.evaluate(() => {
    const room = (window as TestWindow).__GAME__!.room as unknown as { send(type: string, payload?: object): void };
    const real = room.send.bind(room);
    room.send = (type, payload) => {
      room.send = real;
      real(type, { ...payload, count: 101 });
    };
  });
  const stock = () =>
    page.evaluate(() => {
      const g = (window as TestWindow).__GAME__!;
      return { money: g.state.players.get(g.room.sessionId)!.money, carrots: g.state.farm.seeds.get("carrot") ?? 0 };
    });
  await page.locator('.farm-tab[data-tab="shop"]').click();
  await page.locator('.farm-qty-btn[data-qty="50"]').click();
  const buy = page.locator('.farm-buy-seeds[data-species="carrot"]');
  await buy.click();
  await expect(page.locator("#farm-msg")).toContainText("Không rõ thao tác vườn");
  expect(await stock()).toEqual({ money: 1000, carrots: 0 });
  await expect(buy).toBeEnabled();
  await buy.click(); // same room, same button
  await expect.poll(stock).toEqual({ money: 750, carrots: 50 });
});

test("T9: without the scenery pictures the garden still works, and they show once they load", async ({ page }) => {
  test.setTimeout(90_000);
  const user = uniqueUser();
  await writeShopSave(user, saveOf(emptyFarmSave(Date.now())));
  const blocked = /\/farm\/scene\/[a-z0-9-]+\.png/;
  await page.route(blocked, (route) => route.abort());
  await joinAsHost(page, user);
  await send(page, "debug_weather", { slot: 0 });
  await enterFarm(page);
  // Plain grass is most of the background: the stand-in matches that part, a missing-texture box would not.
  await expect.poll(() => shownShare(page, "background", { x: 0, y: 0 })).toBeGreaterThan(0.25);
  expect(await shownShare(page, "worker-house", home)).toBeLessThan(0.5);
  await page.locator('.farm-tab[data-tab="shop"]').click();
  await page.locator("#farm-buy-plot").click();
  await expect.poll(async () => (await ui(page)).signs.filter((s) => s.text === "Đã mua").length).toBe(1);

  await page.unroute(blocked);
  await expect.poll(() => shownShare(page, "background", { x: 0, y: 0 }), { timeout: 40_000 }).toBeGreaterThan(0.6);
  await expect.poll(() => shownShare(page, "land-owned-0", landAt(0, 194)), { timeout: 40_000 }).toBeGreaterThan(0.85);
  await expect.poll(() => shownShare(page, "worker-house", home), { timeout: 40_000 }).toBeGreaterThan(0.6);
});
