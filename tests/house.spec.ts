import { readFile, rm } from "node:fs/promises";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import {
  BUILD_TILE,
  HOUSE,
  HOUSE_ENTRY_SPAWN,
  HOUSE_ZOOM,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  refundFor,
  PLAYER_RADIUS,
  YARD,
  YARD_COLS,
  YARD_ROWS,
  YARD_SPAWN,
  areaOf,
  cellRect,
  getDecorationDef,
  getHouse,
  houseDoor,
  housePlaceError,
  houseRefund,
  houseSwapAmount,
  housesForSale,
  type HouseAction,
  type HouseResultEvent,
  type PlacedHouse,
  formatMoneyFull,
} from "@boba/shared";
import { joinAsGuest, joinAsHost, shopFile, userFile } from "./helpers";
import { TEST_CLIENT_URL, TEST_SERVER_URL } from "./ports";

/**
 * The player's house (PLAN.md round 3, rules in shared/src/houses.ts):
 * - T1: the host buys and places it through the Build panel; both players see it and it blocks the way.
 * - T2: both walk in through the doormat, both furnish it, one walks out; house and furniture survive a new room.
 * - T3: selling asks first, refunds exactly once, puts people inside in the yard and keeps the furniture.
 * - T4: swapping pays / returns the difference, moving is free, refused ones change nothing.
 * - T5: buying with touches on a phone, at 640x360 and 360x800 (turned page).
 * - T6: a guest can't buy, move, swap or sell; too little money, a second house and a bad spot are refused.
 * - T7: a press on a buy / cancel button that lasts through re-checks of the spot and a money change still counts, once.
 * - T9: inside, where the camera is closer: a card dropped, moved, turned and sold lands exactly under the pointer.
 * - T8: Esc and "Xong" close the question about selling; the refund goes by the price paid, not by the catalog.
 */

const AUTH = { Authorization: "Bearer test-admin-token" };

/** Unique per test run and <= USERNAME_MAX (16); shops persist per username in server/data/. */
let userSeq = 0;
const uniqueUser = () => `p1-${Date.now().toString(36)}-${userSeq++}`;

/** The part of `window.__GAME__` these tests use (full shape: client/src/testHook.ts). */
type GameHook = {
  room: { roomId: string; sessionId: string; onMessage(type: string, cb: (payload: unknown) => void): unknown; onStateChange(cb: () => void): unknown };
  send(type: string, payload?: unknown): void;
  worldToScreen(x: number, y: number): { x: number; y: number } | null;
  playerRender(sessionId: string): { x: number; y: number } | null;
  house(): { kind: string; visible: boolean; placing: (PlacedHouse & { reason?: string }) | null } | null;
  state: {
    house: PlacedHouse & { enabled: boolean };
    players: Map<string, { x: number; y: number; money: number }>;
    decorations: Iterable<{ id: string; kind: string; x: number; y: number }>;
  };
};
type TestWindow = { __GAME__?: GameHook; __CAME_OUT__?: { x: number; y: number }; __HOUSE_RESULTS__?: HouseResultEvent[] };
/** T7: re-checks of the spot, what the house buttons asked for, house actions sent to the server. */
type PressWindow = TestWindow & { __PRESS__?: { checks: number; asked: string[]; sent: HouseAction[] } };

const send = (page: Page, type: string, payload?: unknown) =>
  page.evaluate(([t, p]) => (window as TestWindow).__GAME__!.send(t, p), [type, payload] as const);
/** The synced house, null = none. */
const houseOf = (page: Page) =>
  page.evaluate(() => {
    const h = (window as TestWindow).__GAME__!.state.house;
    return h.kind ? { kind: h.kind, cx: h.cx, cy: h.cy } : null;
  });
const meOf = (page: Page) =>
  page.evaluate(() => {
    const g = (window as TestWindow).__GAME__!;
    const p = g.state.players.get(g.room.sessionId)!;
    return { x: p.x, y: p.y, money: p.money };
  });
const moneyOf = async (page: Page) => (await meOf(page)).money;
const areaNow = async (page: Page) => areaOf(await meOf(page));
const furnitureOf = (page: Page) =>
  page.evaluate(() => Array.from((window as TestWindow).__GAME__!.state.decorations, (d) => ({ id: d.id, kind: d.kind, x: d.x, y: d.y })));
const roomIdOf = (page: Page) => page.evaluate(() => (window as TestWindow).__GAME__!.room.roomId);

/** Send a house action and return the server's answer (it goes to the sender only). */
async function houseAction(page: Page, action: HouseAction): Promise<HouseResultEvent> {
  const seen = await page.evaluate((a) => {
    const w = window as TestWindow;
    if (!w.__HOUSE_RESULTS__) {
      const results: HouseResultEvent[] = (w.__HOUSE_RESULTS__ = []);
      w.__GAME__!.room.onMessage("house_result", (r) => results.push(r as HouseResultEvent));
    }
    const before = w.__HOUSE_RESULTS__.length;
    w.__GAME__!.send("house_action", a);
    return before;
  }, action);
  await page.waitForFunction((n) => (window as TestWindow).__HOUSE_RESULTS__!.length > n, seen);
  return page.evaluate((n) => (window as TestWindow).__HOUSE_RESULTS__![n], seen);
}

async function setMoney(request: APIRequestContext, name: string, money: number): Promise<void> {
  const res = await request.patch(`${TEST_SERVER_URL}/admin/users/${encodeURIComponent(name)}/money`, { headers: AUTH, data: { set: money } });
  expect(res.status()).toBe(200);
}

/** Spots (as `kinds[0]`) where each of `kinds` fits in an empty yard with a person at the spawn point, `gap` cells apart. */
function spots(kinds: string | string[], count: number, gap = 3): PlacedHouse[] {
  const [kind, ...others] = [kinds].flat();
  const all: PlacedHouse[] = [];
  const site = { tiles: new Map<string, string>(), people: [YARD_SPAWN], radius: PLAYER_RADIUS };
  for (let cy = 0; cy < YARD_ROWS && all.length < count; cy++)
    for (let cx = 0; cx < YARD_COLS && all.length < count; cx++) {
      const spot = { kind, cx, cy };
      const def = getHouse(kind)!;
      if (all.some((s) => Math.abs(s.cx - cx) < def.w + gap && Math.abs(s.cy - cy) < def.h + gap)) continue;
      if ([kind, ...others].every((k) => !housePlaceError({ ...spot, kind: k }, site))) all.push(spot);
    }
  expect(all, `spots for ${kind}`).toHaveLength(count);
  return all;
}

/** Taken from the catalog, so new houses, sizes and prices need no change here. */
const ON_SALE = [...housesForSale()].sort((a, b) => a.price - b.price);
const SMALL = ON_SALE[0];
/** The cheapest one worth more second-hand than SMALL costs: swapping down gives money back. */
const MEDIUM = ON_SALE.find((h) => houseRefund(h) > SMALL.price)!;
const PLANT = "plant";
const PLANT_PRICE = getDecorationDef(PLANT)!.price;

/** The game is drawn and listens to keys (they are lost while it still loads). */
async function sceneReady(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const g = (window as TestWindow).__GAME__!;
    return document.querySelector<HTMLElement>("#game-loading")!.hidden && g.playerRender(g.room.sessionId) !== null;
  });
}

/** Walk over the doormat: from below it upwards to get in, from the entry point downwards to get out. */
async function walkIn(page: Page, house: PlacedHouse): Promise<void> {
  await sceneReady(page);
  await send(page, "debug_warp", houseDoor(house)!.outsideSpawn);
  await expect.poll(() => areaNow(page)).toBe("yard");
  await page.keyboard.down("ArrowUp");
  try {
    await expect.poll(() => areaNow(page)).toBe("house");
  } finally {
    await page.keyboard.up("ArrowUp");
  }
}
/**
 * Returns where the server put them: the first synced position in the yard. The client only walks on (the key is still
 * down) after that update, so a slow machine can't shift it.
 */
async function walkOut(page: Page): Promise<{ x: number; y: number }> {
  await send(page, "debug_warp", HOUSE_ENTRY_SPAWN);
  await expect.poll(() => areaNow(page)).toBe("house");
  await page.evaluate((yardTop) => {
    const w = window as TestWindow;
    const g = w.__GAME__!;
    w.__CAME_OUT__ = undefined;
    g.room.onStateChange(() => {
      const p = g.state.players.get(g.room.sessionId)!;
      if (p.y >= yardTop) w.__CAME_OUT__ ??= { x: p.x, y: p.y };
    });
  }, YARD.y);
  await page.keyboard.down("ArrowDown");
  try {
    await expect.poll(() => page.evaluate(() => !!(window as TestWindow).__CAME_OUT__)).toBe(true);
  } finally {
    await page.keyboard.up("ArrowDown");
  }
  return page.evaluate(() => (window as TestWindow).__CAME_OUT__!);
}

/** Host and guest in one room, the host with `money`. */
async function twoPlayers(browser: Browser, request: APIRequestContext, money: number, run: (p: { host: Page; guest: Page; hostName: string; guestName: string }) => Promise<void>) {
  const hostName = uniqueUser();
  const guestName = uniqueUser();
  const contexts: BrowserContext[] = [await browser.newContext(), await browser.newContext()];
  try {
    const host = await contexts[0].newPage();
    const guest = await contexts[1].newPage();
    await joinAsHost(host, hostName);
    await setMoney(request, hostName, money);
    await joinAsGuest(guest, await roomIdOf(host), guestName);
    await expect.poll(() => moneyOf(host)).toBe(money);
    await run({ host, guest, hostName, guestName });
  } finally {
    for (const c of contexts) await c.close();
    for (const n of [hostName, guestName]) for (const f of [shopFile(n), userFile(n)]) await rm(f, { force: true });
  }
}

test("T2: both walk in, both furnish it, one walks out, and house and furniture are there in a new room", async ({ browser, request }) => {
  await twoPlayers(browser, request, SMALL.price + 1000, async ({ host, guest, hostName, guestName }) => {
    await setMoney(request, guestName, 1000);
    const [house] = spots(SMALL.id, 1);
    expect(await houseAction(host, { action: "buy", ...house })).toMatchObject({ ok: true, amount: -SMALL.price });
    await expect.poll(() => houseOf(guest)).toEqual(house);

    await walkIn(host, house);
    await walkIn(guest, house);
    // Inside, the build button decorates like in the tea shop.
    await host.locator("#build-btn").click();
    await expect(host.locator("#decor-panel")).toBeVisible();
    await expect(host.locator("#build-panel")).toBeHidden();
    await host.locator("#build-btn").click();

    const hostPlant = { kind: PLANT, x: HOUSE.x + 120, y: 240 };
    const guestPlant = { kind: PLANT, x: HOUSE.x + 480, y: 240 };
    await send(host, "buy_decoration", hostPlant);
    await send(guest, "buy_decoration", guestPlant);
    for (const page of [host, guest]) {
      await expect.poll(async () => (await furnitureOf(page)).length).toBe(2);
      expect(await furnitureOf(page)).toEqual(expect.arrayContaining([expect.objectContaining(hostPlant), expect.objectContaining(guestPlant)]));
    }
    // Each paid for their own piece.
    await expect.poll(() => moneyOf(host)).toBe(1000 - PLANT_PRICE);
    await expect.poll(() => moneyOf(guest)).toBe(1000 - PLANT_PRICE);

    // Out right in front of this house's door.
    expect(await walkOut(guest)).toEqual(houseDoor(house)!.outsideSpawn);
    await expect.poll(() => areaNow(guest)).toBe("yard");
    expect(await areaNow(host)).toBe("house");

    // On disk, and back in a room opened later.
    await expect
      .poll(async () => {
        const save = JSON.parse(await readFile(shopFile(hostName), "utf8")) as { house?: PlacedHouse; decorations: unknown[] };
        return { house: save.house, pieces: save.decorations.length };
      })
      .toEqual({ house: { ...house, paid: SMALL.price }, pieces: 2 });
    await host.context().close();
    await guest.context().close();
    const again = await browser.newContext();
    try {
      const page = await again.newPage();
      await joinAsHost(page, hostName);
      await expect.poll(() => houseOf(page)).toEqual(house);
      await expect.poll(async () => (await furnitureOf(page)).map((d) => d.x).sort()).toEqual([hostPlant.x, guestPlant.x]);
      await walkIn(page, house);
    } finally {
      await again.close();
    }
  });
});

test("T4: swapping pays the difference and gives it back on the way down, moving is free, refused ones change nothing", async ({ browser, request }) => {
  const [from, to] = spots([MEDIUM.id, SMALL.id], 2);
  const start = { ...from, kind: SMALL.id };
  const up = houseSwapAmount(SMALL, MEDIUM);
  await twoPlayers(browser, request, SMALL.price - up - 1, async ({ host, guest, hostName }) => {
    expect(await houseAction(host, { action: "buy", ...start })).toMatchObject({ ok: true });
    await expect.poll(() => moneyOf(host)).toBe(-up - 1);

    // $1 short: neither the wallet nor the house changes.
    const swapUp: HouseAction = { action: "swap", from: SMALL.id, ...from };
    expect(await houseAction(host, swapUp)).toMatchObject({ action: "swap", ok: false, amount: 0 });
    expect(await moneyOf(host)).toBe(-up - 1);
    expect(await houseOf(host)).toEqual(start);

    await setMoney(request, hostName, -up);
    expect(await houseAction(host, swapUp)).toMatchObject({ ok: true, amount: up });
    await expect.poll(() => moneyOf(host)).toBe(0);
    await expect.poll(() => houseOf(guest)).toEqual(from);
    // The same message again is about a house that is gone.
    expect(await houseAction(host, swapUp)).toMatchObject({ ok: false, amount: 0 });

    // Moving costs nothing, also with an empty wallet; the door moves along.
    expect(await houseAction(host, { action: "move", cx: to.cx, cy: to.cy })).toMatchObject({ ok: true, amount: 0 });
    await expect.poll(() => houseOf(guest)).toEqual(to);
    expect(await moneyOf(host)).toBe(0);
    await walkIn(guest, to);

    // Over the shop's lot: refused, it stays.
    expect(await houseAction(host, { action: "move", cx: 0, cy: 0 })).toMatchObject({ ok: false });
    expect(await houseOf(host)).toEqual(to);

    // Down again: half of the bigger one's price minus the smaller one's price comes back.
    const down = houseSwapAmount(MEDIUM, SMALL);
    expect(down).toBeGreaterThan(0);
    expect(await houseAction(host, { action: "swap", from: MEDIUM.id, ...to, kind: SMALL.id })).toMatchObject({ ok: true, amount: down });
    await expect.poll(() => moneyOf(host)).toBe(down);
    await expect.poll(() => houseOf(guest)).toEqual({ ...to, kind: SMALL.id });
  });
});

test("T6: a guest can't trade the house, and too little money, a second house or a bad spot are refused", async ({ browser, request }) => {
  await twoPlayers(browser, request, SMALL.price - 1, async ({ host, guest, hostName, guestName }) => {
    const rich = 10 * MEDIUM.price;
    await setMoney(request, guestName, rich);
    await expect.poll(() => moneyOf(guest)).toBe(rich);
    const [house, other] = spots([SMALL.id, MEDIUM.id], 2);
    const buy: HouseAction = { action: "buy", ...house };

    // Nobody can: the guest isn't the host, the host is $1 short.
    for (const page of [guest, host]) {
      const result = await houseAction(page, buy);
      expect(result).toMatchObject({ action: "buy", ok: false, amount: 0 });
      expect(result.reason).toBeTruthy();
    }
    expect(await houseOf(host)).toBeNull();
    expect(await moneyOf(host)).toBe(SMALL.price - 1);

    await setMoney(request, hostName, 3 * SMALL.price);
    expect(await houseAction(host, { action: "buy", kind: SMALL.id, cx: 0, cy: 0 })).toMatchObject({ ok: false });
    expect(await houseAction(host, { action: "buy", kind: "no_such_house", cx: house.cx, cy: house.cy })).toMatchObject({ ok: false });
    expect(await houseAction(host, buy)).toMatchObject({ ok: true, amount: -SMALL.price });
    // One house per yard.
    expect(await houseAction(host, { action: "buy", ...other })).toMatchObject({ ok: false, amount: 0 });
    await expect.poll(() => moneyOf(host)).toBe(2 * SMALL.price);

    const attempts: HouseAction[] = [
      { action: "move", cx: other.cx, cy: other.cy },
      { action: "swap", from: SMALL.id, kind: MEDIUM.id, cx: house.cx, cy: house.cy },
      { action: "sell", from: SMALL.id },
    ];
    for (const action of attempts) expect(await houseAction(guest, action), action.action).toMatchObject({ ok: false, amount: 0 });
    expect(await houseOf(host)).toEqual(house);
    expect(await moneyOf(host)).toBe(2 * SMALL.price);
    expect(await moneyOf(guest)).toBe(rich);
  });
});

const barButton = (page: Page, name: "ok" | "cancel") => page.locator(`#house-bar [data-house-bar=${name}]`);
const cardButton = (page: Page, kind: string, action: HouseAction["action"]) =>
  page.locator(`#build-panel [data-house="${kind}"] [data-house-action=${action}]`);
/** The spot being picked in the UI. */
const placingOf = (page: Page) =>
  page.evaluate(() => {
    const p = (window as TestWindow).__GAME__!.house()?.placing;
    return p ? { kind: p.kind, cx: p.cx, cy: p.cy, reason: p.reason } : null;
  });

/** Turn on "Xây" in the yard. */
async function openBuild(page: Page, press: "click" | "tap" = "click"): Promise<void> {
  await sceneReady(page);
  await page.locator("#build-btn")[press]();
  await expect(page.locator("#build-panel")).toBeVisible();
}

test("T1: the host buys and places a house through the Build panel, both players see it and it blocks the way", async ({ browser, request }) => {
  await twoPlayers(browser, request, MEDIUM.price - 1, async ({ host, guest }) => {
    await openBuild(host);
    await openBuild(guest);
    await expect(host.locator("#build-panel [data-house]")).toHaveCount(ON_SALE.length);
    // $1 short of the medium one; a guest gets no buttons at all.
    await expect(cardButton(host, MEDIUM.id, "buy")).toBeDisabled();
    await expect(guest.locator("#build-panel [data-house]")).toHaveCount(ON_SALE.length);
    await expect(guest.locator("#build-panel [data-house-action]")).toHaveCount(0);

    // Cancel: nothing is bought.
    await cardButton(host, SMALL.id, "buy").click();
    await expect(host.locator("#house-bar")).toContainText(formatMoneyFull(SMALL.price));
    await barButton(host, "cancel").click();
    await expect(host.locator("#house-bar")).toBeHidden();
    expect(await placingOf(host)).toBeNull();
    expect(await houseOf(host)).toBeNull();

    await cardButton(host, SMALL.id, "buy").click();
    const spot = (await placingOf(host))!;
    expect(spot.reason).toBeUndefined();
    await barButton(host, "ok").click();
    const house = { kind: SMALL.id, cx: spot.cx, cy: spot.cy };
    for (const page of [host, guest]) {
      await expect.poll(() => houseOf(page)).toEqual(house);
      await expect
        .poll(() => page.evaluate(() => { const h = (window as TestWindow).__GAME__!.house(); return { kind: h?.kind, visible: h?.visible }; }))
        .toEqual({ kind: SMALL.id, visible: true });
    }
    await expect.poll(() => moneyOf(host)).toBe(MEDIUM.price - 1 - SMALL.price);
    await expect(host.locator(`#build-panel .house-card.owned[data-house="${SMALL.id}"]`)).toBeVisible();

    // Its front wall, next to the door, stops somebody walking up.
    const { left, bottom } = cellRect(house.cx, house.cy + SMALL.h - 1);
    await send(guest, "debug_warp", { x: left + PLAYER_RADIUS, y: bottom + 60 });
    await expect.poll(async () => Math.round((await meOf(guest)).y)).toBe(bottom + 60);
    await guest.keyboard.down("ArrowUp");
    await guest.waitForTimeout(1200);
    await guest.keyboard.up("ArrowUp");
    const at = await meOf(guest);
    expect(areaOf(at)).toBe("yard");
    expect(at.y).toBeLessThan(bottom + 60);
    expect(at.y).toBeGreaterThanOrEqual(bottom + PLAYER_RADIUS - 1);
  });
});

test("T7: a long press on the house buttons counts exactly once, also when the spot is re-checked and the money changes meanwhile", async ({ browser, request }) => {
  test.slow(); // four presses of over 2 s each
  await twoPlayers(browser, request, 2 * SMALL.price, async ({ host, hostName }) => {
    await openBuild(host);
    await host.evaluate(() => {
      const w = window as PressWindow;
      w.__PRESS__ = { checks: 0, asked: [], sent: [] };
      window.addEventListener("house-placing", () => w.__PRESS__!.checks++);
      window.addEventListener("house-place", (e) => w.__PRESS__!.asked.push((e as CustomEvent<{ action: string } | null>).detail?.action ?? "stop"));
      const { room } = w.__GAME__! as unknown as { room: { send(type: string, payload?: unknown): void } };
      const sendNow = room.send.bind(room);
      room.send = (type, payload) => {
        if (type === "house_action") w.__PRESS__!.sent.push(payload as HouseAction);
        sendNow(type, payload);
      };
    });
    const pressed = () => host.evaluate(() => (window as PressWindow).__PRESS__!);
    let money = 2 * SMALL.price;
    /** Hold the mouse on `button` for over 2 s while the wallet changes; `rechecked`: a spot is being picked, so it is checked too. */
    const longPress = async (button: Locator, rechecked: boolean) => {
      await button.scrollIntoViewIfNeeded();
      const node = (await button.elementHandle())!;
      const scroll = () => host.locator("#build-panel .decor-list").evaluate((list) => list.scrollTop);
      const box = (await button.boundingBox())!;
      const { checks } = await pressed();
      const scrolled = await scroll();
      await host.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await host.mouse.down();
      await setMoney(request, hostName, ++money);
      await expect.poll(() => moneyOf(host)).toBe(money);
      await host.waitForTimeout(2200);
      if (rechecked) await expect.poll(async () => (await pressed()).checks).toBeGreaterThan(checks);
      expect(await button.evaluate((now, before) => now === before, node), "same button").toBe(true);
      expect(await scroll()).toBe(scrolled);
      await host.mouse.up();
    };

    await longPress(cardButton(host, SMALL.id, "buy"), false);
    await expect(host.locator("#house-bar")).toBeVisible();
    expect((await pressed()).asked.filter((a) => a !== "stop")).toEqual(["buy"]);

    const stops = (await pressed()).asked.length;
    await longPress(barButton(host, "cancel"), true);
    await expect(host.locator("#house-bar")).toBeHidden();
    const after = await pressed();
    expect(after.asked.slice(stops)).toEqual(["stop"]);
    expect(after.sent).toEqual([]);

    await cardButton(host, SMALL.id, "buy").click();
    const { kind, cx, cy } = (await placingOf(host))!;
    await longPress(barButton(host, "ok"), true);
    await expect.poll(() => houseOf(host)).toEqual({ kind, cx, cy });
    await expect.poll(() => moneyOf(host)).toBe(money - SMALL.price);
    expect((await pressed()).sent).toEqual([{ action: "buy", kind, cx, cy }]);

    // The bar's buttons come back after it showed the outcome.
    money -= SMALL.price;
    await cardButton(host, SMALL.id, "sell").click();
    await longPress(barButton(host, "cancel"), false);
    await expect(host.locator("#house-bar")).toBeHidden();
    expect(await houseOf(host)).toEqual({ kind, cx, cy });
    expect((await pressed()).sent).toHaveLength(1);
  });
});

test("T3: selling asks first, refunds exactly once, puts people inside in the yard and keeps the furniture for the next house", async ({ browser, request }) => {
  await twoPlayers(browser, request, SMALL.price + 500, async ({ host, guest, hostName }) => {
    const [house] = spots(SMALL.id, 1);
    expect(await houseAction(host, { action: "buy", ...house })).toMatchObject({ ok: true });
    await send(guest, "debug_warp", HOUSE_ENTRY_SPAWN);
    await expect.poll(() => areaNow(guest)).toBe("house");
    await setMoney(request, hostName, 500);
    const plant = { kind: PLANT, x: HOUSE.x + 120, y: 240 };
    await send(host, "debug_warp", HOUSE_ENTRY_SPAWN);
    await send(host, "buy_decoration", plant);
    await expect.poll(async () => (await furnitureOf(host)).length).toBe(1);
    await send(host, "debug_warp", YARD_SPAWN);
    await expect.poll(() => areaNow(host)).toBe("yard");
    const money = 500 - PLANT_PRICE;
    await expect.poll(() => moneyOf(host)).toBe(money);

    // Asks first, with the refund; "Huỷ" keeps the house.
    await openBuild(host);
    await cardButton(host, SMALL.id, "sell").click();
    await expect(host.locator("#house-bar")).toContainText(formatMoneyFull(houseRefund(SMALL)));
    await barButton(host, "cancel").click();
    await expect(host.locator("#house-bar")).toBeHidden();
    expect(await houseOf(host)).toEqual(house);
    expect(await moneyOf(host)).toBe(money);

    await cardButton(host, SMALL.id, "sell").click();
    // Two presses in a row.
    await barButton(host, "ok").evaluate((b: HTMLButtonElement) => {
      b.click();
      b.click();
    });
    for (const page of [host, guest]) await expect.poll(() => houseOf(page)).toBeNull();
    await expect.poll(() => areaNow(guest)).toBe("yard");
    // Sent again anyway: refused, no second refund.
    expect(await houseAction(host, { action: "sell", from: SMALL.id })).toMatchObject({ ok: false, amount: 0 });
    expect(await moneyOf(host)).toBe(money + houseRefund(SMALL));

    // The furniture waits for the next house.
    expect(await furnitureOf(host)).toEqual([expect.objectContaining(plant)]);
    await setMoney(request, hostName, MEDIUM.price);
    const [next] = spots(MEDIUM.id, 1);
    expect(await houseAction(host, { action: "buy", ...next })).toMatchObject({ ok: true });
    await walkIn(guest, next);
    expect(await furnitureOf(guest)).toEqual([expect.objectContaining(plant)]);
  });
});

for (const size of [
  { width: 640, height: 360 },
  { width: 360, height: 800 },
])
  test(`T5: buying, dragging the spot and selling with touches at ${size.width}x${size.height}`, async ({ browser, request }) => {
    const context = await browser.newContext({ baseURL: TEST_CLIENT_URL, viewport: size, hasTouch: true, isMobile: true });
    const user = uniqueUser();
    try {
      const page = await context.newPage();
      // The first tap would go fullscreen and resize the page in the middle of a gesture.
      await page.addInitScript(() => {
        Element.prototype.requestFullscreen = () => Promise.reject(new Error("off in tests"));
      });
      await joinAsHost(page, user);
      await setMoney(request, user, SMALL.price);
      await expect.poll(() => moneyOf(page)).toBe(SMALL.price);
      await openBuild(page, "tap");

      const buy = cardButton(page, SMALL.id, "buy");
      await buy.scrollIntoViewIfNeeded();
      await buy.tap();
      await expect(page.locator("#house-bar")).toBeVisible();
      const inside = (selector: string) =>
        page.locator(selector).evaluateAll((els) =>
          els.every((e) => {
            const r = e.getBoundingClientRect();
            return r.width > 0 && r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1;
          }),
        );
      expect(await inside("#house-bar, #house-bar button")).toBe(true);

      // Carry the house two cells to the right with a finger, then back.
      const start = (await placingOf(page))!;
      expect(start.reason).toBeUndefined();
      const cdp = await context.newCDPSession(page);
      const carry = async (fromCx: number, toCx: number) => {
        const point = (cx: number) => {
          const c = cellRect(cx, start.cy);
          return page.evaluate(([x, y]) => (window as TestWindow).__GAME__!.worldToScreen(x, y)!, [c.left + SMALL.w * (BUILD_TILE / 2), c.top + SMALL.h * (BUILD_TILE / 2)] as const);
        };
        const [a, b] = [await point(fromCx), await point(toCx)];
        const touch = (type: "touchStart" | "touchMove" | "touchEnd", points: { x: number; y: number }[]) =>
          cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map((p) => ({ ...p, id: 0 })) });
        await touch("touchStart", [a]);
        for (let i = 1; i <= 8; i++) {
          await touch("touchMove", [{ x: a.x + ((b.x - a.x) * i) / 8, y: a.y + ((b.y - a.y) * i) / 8 }]);
          await page.waitForTimeout(16);
        }
        await touch("touchEnd", []);
      };
      await page.waitForTimeout(500); // the camera settles
      await carry(start.cx, start.cx + 2);
      await expect.poll(async () => (await placingOf(page))?.cx).toBe(start.cx + 2);
      await carry(start.cx + 2, start.cx);
      await expect.poll(() => placingOf(page)).toEqual(start);
      // Picking a spot buys nothing.
      expect(await houseOf(page)).toBeNull();
      expect(await moneyOf(page)).toBe(SMALL.price);

      await barButton(page, "ok").tap();
      await expect.poll(() => houseOf(page)).toEqual({ kind: SMALL.id, cx: start.cx, cy: start.cy });
      await expect.poll(() => moneyOf(page)).toBe(0);

      const sell = cardButton(page, SMALL.id, "sell");
      await sell.scrollIntoViewIfNeeded();
      await sell.tap();
      await expect(page.locator("#house-bar")).toContainText(formatMoneyFull(houseRefund(SMALL)));
      expect(await inside("#house-bar, #house-bar button")).toBe(true);
      await barButton(page, "ok").tap();
      await expect.poll(() => houseOf(page)).toBeNull();
      await expect.poll(() => moneyOf(page)).toBe(houseRefund(SMALL));
    } finally {
      await context.close();
      for (const f of [shopFile(user), userFile(user)]) await rm(f, { force: true });
    }
  });

test("T8: Esc and Xong close the question about selling, and the refund goes by the price paid", async ({ browser, request }) => {
  await twoPlayers(browser, request, SMALL.price + 500, async ({ host, hostName }) => {
    const [house] = spots(SMALL.id, 1);
    // A save bought at another price.
    const res = await request.put(`${TEST_SERVER_URL}/admin/users/${encodeURIComponent(hostName)}/shop`, { headers: AUTH, data: { house: { ...house, paid: 700 } } });
    expect(res.status()).toBe(200);
    await expect.poll(() => houseOf(host)).toEqual(house);
    const bar = host.locator("#house-bar");
    await openBuild(host);
    const ask = async () => {
      await cardButton(host, SMALL.id, "sell").click();
      await expect(bar).toContainText("$350");
    };
    await ask();
    await host.keyboard.press("Escape");
    await expect(bar).toBeHidden();
    await ask();
    await host.locator("#build-btn").click();
    await expect(bar).toBeHidden();
    await openBuild(host);
    await expect(bar).toBeHidden();
    // Picking a spot still shows its own bar, and Esc closes it.
    await cardButton(host, SMALL.id, "move").click();
    await expect(bar).toContainText("Dời");
    await host.keyboard.press("Escape");
    await expect(bar).toBeHidden();
    await ask();
    const money = await moneyOf(host);
    await barButton(host, "ok").click();
    await expect.poll(() => moneyOf(host)).toBe(money + 350);
    expect(await houseOf(host)).toBeNull();
  });
});

/** The house room's furniture is dragged by mouse at 1280x800 and by touch on phones (360x800: turned page). */
const CHAIR = "chair";
for (const { touch, ...size } of [
  { width: 1280, height: 800, touch: false },
  { width: 640, height: 360, touch: true },
  { width: 360, height: 800, touch: true },
])
  test(`T9: furniture inside goes exactly where it is dropped at ${size.width}x${size.height}`, async ({ browser, request }) => {
    test.setTimeout(120_000); // five slow drags
    const context = await browser.newContext({ baseURL: TEST_CLIENT_URL, viewport: size, hasTouch: touch, isMobile: touch });
    const user = uniqueUser();
    try {
      const page = await context.newPage();
      await page.addInitScript(() => {
        Element.prototype.requestFullscreen = () => Promise.reject(new Error("off in tests"));
      });
      await joinAsHost(page, user);
      await sceneReady(page);
      const money = SMALL.price + 5000;
      await setMoney(request, user, money);
      await expect.poll(() => moneyOf(page)).toBe(money);
      expect(await houseAction(page, { action: "buy", ...spots(SMALL.id, 1)[0] })).toMatchObject({ ok: true });
      await send(page, "debug_warp", HOUSE_ENTRY_SPAWN);
      await expect.poll(() => areaNow(page)).toBe("house");
      await page.locator("#build-btn")[touch ? "tap" : "click"]();
      const panel = page.locator("#decor-panel");
      await expect(panel).toBeVisible();
      await page.waitForTimeout(500); // the camera settles

      const at = (p: { x: number; y: number }) => page.evaluate(([x, y]) => (window as TestWindow).__GAME__!.worldToScreen(x, y)!, [p.x, p.y] as const);
      const canvas = await page.evaluate(() => {
        const r = document.querySelector("#game canvas, canvas")!.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      });
      // The room fills the view: its corners are the canvas's (left and right swap with top and bottom on a turned page).
      const corners = [await at({ x: HOUSE.x, y: 0 }), await at({ x: HOUSE.x + HOUSE.width, y: WORLD_HEIGHT / HOUSE_ZOOM })];
      const [xs, ys] = [corners.map((c) => c.x).sort((a, b) => a - b), corners.map((c) => c.y).sort((a, b) => a - b)];
      for (const [got, want] of [[xs[0], canvas.left], [xs[1], canvas.right], [ys[0], canvas.top], [ys[1], canvas.bottom]]) expect(Math.abs(got - want)).toBeLessThan(2);

      const cdp = await context.newCDPSession(page);
      const drag = async (points: { x: number; y: number }[]) => {
        const steps = points.slice(1).flatMap((to, i) => Array.from({ length: 8 }, (_, k) => ({ x: points[i].x + ((to.x - points[i].x) * (k + 1)) / 8, y: points[i].y + ((to.y - points[i].y) * (k + 1)) / 8 })));
        const event = (type: "touchStart" | "touchMove" | "touchEnd", p?: { x: number; y: number }) =>
          cdp.send("Input.dispatchTouchEvent", { type, touchPoints: p ? [{ ...p, id: 0 }] : [] });
        if (touch) await event("touchStart", points[0]);
        else {
          await page.mouse.move(points[0].x, points[0].y);
          await page.mouse.down();
        }
        for (const p of steps) {
          if (touch) await event("touchMove", p);
          else await page.mouse.move(p.x, p.y);
          await page.waitForTimeout(16);
        }
        if (touch) await event("touchEnd");
        else await page.mouse.up();
      };
      const pieces = async () => (await furnitureOf(page)).map(({ kind, x, y }) => ({ kind, x, y }));

      // Phones have a tab per group; on a computer the group itself is opened.
      if (touch) await panel.locator(".catalog-tab", { hasText: "🪑" }).tap();
      else await panel.locator("details.decor-section", { hasText: "🪑" }).evaluate((d: HTMLDetailsElement) => (d.open = true));
      const card = panel.locator(".decor-item", { hasText: getDecorationDef(CHAIR)!.label }).first();
      await card.scrollIntoViewIfNeeded();
      await page.waitForTimeout(150);
      const box = (await card.boundingBox())!;
      const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      // Off the panel sideways first (along the panel is scrolling); a turned page has its panel at the bottom.
      const turned = size.width < size.height;
      const off = turned ? { x: from.x, y: from.y - 70 } : { x: from.x - 70, y: from.y };
      const [a, b, corner] = [{ x: HOUSE.x + 100, y: 170 }, { x: HOUSE.x + 480, y: 260 }, { x: HOUSE.x + 580, y: 110 }];
      await drag([from, off, await at(a)]);
      await expect.poll(pieces).toEqual([{ kind: CHAIR, ...a }]);
      for (const [p, q] of [[a, b], [b, corner], [corner, a]]) {
        await drag([await at(p), await at(q)]);
        await expect.poll(pieces).toEqual([{ kind: CHAIR, ...q }]);
      }
      // Still selected: ⟳ turns it.
      await panel.locator(".rotate-btn")[touch ? "tap" : "click"]();
      const facing = () => page.evaluate(() => Array.from((window as TestWindow).__GAME__!.state.decorations, (d) => (d as unknown as { rotation: number }).rotation));
      await expect.poll(facing).toEqual([1]);
      // The sell zone is fixed on the screen, 40 px over the bottom of the 960 x 600 view.
      const paid = await moneyOf(page);
      await drag([await at(a), await at({ x: HOUSE.x + HOUSE.width / 2, y: (WORLD_HEIGHT - 40) / HOUSE_ZOOM })]);
      await expect.poll(pieces).toEqual([]);
      await expect.poll(() => moneyOf(page)).toBe(paid + refundFor(getDecorationDef(CHAIR)!));
      // Outside again the view is back to normal size.
      await send(page, "debug_warp", YARD_SPAWN);
      await expect.poll(() => areaNow(page)).toBe("yard");
      await expect.poll(async () => {
        const [p, q] = [await at({ x: 100, y: 1500 }), await at({ x: 200, y: 1500 })];
        return Math.abs(Math.hypot(q.x - p.x, q.y - p.y) / 100 - Math.max(canvas.right - canvas.left, canvas.bottom - canvas.top) / WORLD_WIDTH) < 0.02;
      }).toBe(true);
    } finally {
      await context.close();
      for (const f of [shopFile(user), userFile(user)]) await rm(f, { force: true });
    }
  });
