import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import {
  DEBUG_GIFT_BOX,
  FARM_ENTRY_SPAWN,
  GIFT_BOX_DAILY_LIMIT,
  HOUSE_ENTRY_SPAWN,
  NOEL_ACTIVE,
  NOEL_ALL_PARTS,
  NOEL_GIFT_BOXES,
  NOEL_SPECIAL_MENU,
  SHOP_ENTRY_SPAWN,
  housesForSale,
  formatMoneyFull,
} from "@boba/shared";
import { submitPlayerName } from "./helpers";
import { OWN_ADMIN_TOKEN, startOwnClient, startOwnServer, type OwnServer } from "./ownServer";

/**
 * Noel event e2e. Gifts: paid once per player and round into their own wallet, whatever they do with the page.
 * Visuals (T5-T8): they come and go with the switches and the rooms, and a server without events changes nothing.
 * These tests run a server and a client of their own: on the shared ones the gift money would reach other spec files.
 */
const AUTH = { Authorization: `Bearer ${OWN_ADMIN_TOKEN}` };
const GIFT = 2000;

let userSeq = 0;
const uniqueUser = () => `n-${Date.now().toString(36)}-${userSeq++}`;

let dataDir = "";
let server: Awaited<ReturnType<typeof startOwnServer>>;
let client: OwnServer | undefined;

test.beforeAll(async () => {
  test.setTimeout(120_000);
  dataDir = await mkdtemp(path.join(tmpdir(), "boba-noel-"));
  server = await startOwnServer(dataDir);
  client = await startOwnClient(server.url);
});
test.afterAll(async () => {
  await client?.stop();
  await server?.stop();
  await rm(dataDir, { recursive: true, force: true });
});

async function setNoel(request: APIRequestContext, change: Record<string, unknown>) {
  const res = await request.put(`${server.url}/admin/events/noel`, { headers: AUTH, data: change });
  expect(res.status()).toBe(200);
}

/** Every test starts with the event running, its gift on with the default amount, and nobody inside yet. */
test.beforeEach(async ({ request }) => {
  await setNoel(request, { enabled: true, startAt: null, endAt: null, gift: { enabled: true, amount: GIFT } });
});

async function noelAdmin(request: APIRequestContext) {
  const res = await request.get(`${server.url}/admin/events`, { headers: AUTH });
  return ((await res.json()) as { events: { noel: { claimed: number; config: { gift: { round: number } } } } }).events.noel;
}

async function replay(request: APIRequestContext) {
  const { config } = await noelAdmin(request);
  const res = await request.post(`${server.url}/admin/events/noel/replay-gift`, { headers: AUTH, data: { round: config.gift.round } });
  expect(res.status()).toBe(200);
}

async function moneyOf(request: APIRequestContext, name: string): Promise<number> {
  const res = await request.get(`${server.url}/admin/users/${encodeURIComponent(name)}`, { headers: AUTH });
  return ((await res.json()) as { shop: { money: number } }).shop.money;
}

const inGame = (page: Page) => page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);

async function openRoom(page: Page, user: string): Promise<string> {
  await page.goto(`${client!.url}/?test=1`);
  // A browser that played before remembers the name and goes straight to the lobby.
  await page.locator("#name-form:not([hidden]), #lobby-main:not([hidden])").first().waitFor();
  if (await page.locator("#name-form").isVisible()) await submitPlayerName(page, user);
  await page.locator("#create-btn").click();
  await inGame(page);
  return new URL(page.url()).searchParams.get("room")!;
}

const card = (page: Page) => page.locator("#event-gift");

/** The gift has come: it may wait for the start-shift board to be put away. */
async function seeGift(page: Page) {
  await expect(card(page)).toBeAttached({ timeout: 30_000 });
  await hideBoard(page);
  await expect(card(page)).toBeVisible();
}

const board = (page: Page) => page.locator("#shift-overlay .shift-card");
async function hideBoard(page: Page) {
  if (!(await board(page).isVisible())) return;
  await page.getByText("Ẩn bảng để đi dạo").click();
  await expect(board(page)).toHaveCount(0);
}

/** Longer than the server takes to check (or repeat) a gift. */
const settle = (page: Page) => page.waitForTimeout(4500);

test("T1: the gift is paid once through reload, lost connection, a second tab and a second room; closed cards stay closed", async ({ page, context, request }) => {
  test.setTimeout(150_000);
  const user = uniqueUser();
  await openRoom(page, user);
  await expect(card(page)).toContainText(`+${formatMoneyFull(GIFT)}`, { timeout: 20_000 });
  await expect(card(page)).toContainText("Giáng sinh an lành");
  expect(await moneyOf(request, user)).toBe(GIFT);

  // Not closed yet: a reload shows the card again, without money.
  await page.reload();
  await seeGift(page);
  expect(await moneyOf(request, user)).toBe(GIFT);

  // The connection drops and the SDK comes back by itself.
  await page.waitForTimeout(6000); // the SDK only reconnects a room that was up for a while
  const reconnected = await page.evaluate(async () => {
    const { room } = (window as unknown as { __GAME__: { room: { connection: { close(code: number): void }; onReconnect: { once(cb: () => void): void } } } }).__GAME__;
    const back = new Promise<boolean>((resolve) => room.onReconnect.once(() => resolve(true)));
    room.connection.close(4010); // what a server closes with to make its clients reconnect
    return Promise.race([back, new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 15_000))]);
  });
  expect(reconnected).toBe(true);
  await settle(page);
  expect(await moneyOf(request, user)).toBe(GIFT);

  // The same player in a second tab (takes the seat over), then in a second room.
  const tab = await context.newPage();
  await tab.goto(page.url());
  await inGame(tab);
  await seeGift(tab);
  await tab.locator("#event-gift-close").click();
  await expect(card(tab)).toHaveCount(0);
  const other = await context.newPage();
  await other.goto(`${client!.url}/?test=1`);
  await other.locator("#create-btn").click();
  await inGame(other);
  await settle(other);
  await expect(card(other)).toHaveCount(0);
  expect(await moneyOf(request, user)).toBe(GIFT);
});

test("T2: host and guest each get their own; a gift switched on and sent again mid-game arrives without rejoining", async ({ page, browser, request }) => {
  test.setTimeout(150_000);
  await setNoel(request, { gift: { enabled: false } });
  const [host, guest] = [uniqueUser(), uniqueUser()];
  const roomId = await openRoom(page, host);
  const guestContext = await browser.newContext();
  try {
    const guestPage = await guestContext.newPage();
    await guestPage.goto(`${client!.url}/?test=1&room=${encodeURIComponent(roomId)}`);
    await submitPlayerName(guestPage, guest);
    await inGame(guestPage);
    await settle(page);
    await expect(card(page)).toHaveCount(0);
    expect([await moneyOf(request, host), await moneyOf(request, guest)]).toEqual([0, 0]);

    const before = (await noelAdmin(request)).claimed;
    await setNoel(request, { gift: { enabled: true } });
    for (const p of [page, guestPage]) {
      await seeGift(p);
      await p.locator("#event-gift-close").click();
    }
    expect([await moneyOf(request, host), await moneyOf(request, guest)]).toEqual([GIFT, GIFT]);
    expect((await noelAdmin(request)).claimed).toBe(before + 2);

    await setNoel(request, { gift: { amount: 300 } });
    await settle(page);
    await expect(card(page)).toHaveCount(0); // same round: a new amount alone pays nobody
    await replay(request);
    for (const p of [page, guestPage]) await expect(card(p)).toContainText("+$300", { timeout: 20_000 });
    expect([await moneyOf(request, host), await moneyOf(request, guest)]).toEqual([GIFT + 300, GIFT + 300]);
    expect((await noelAdmin(request)).claimed).toBe(2);
  } finally {
    await guestContext.close();
  }
});

test("T3: a server restart pays nothing twice, also with the event switched off", async ({ page, request }) => {
  test.setTimeout(150_000);
  const user = uniqueUser();
  await openRoom(page, user);
  await seeGift(page);
  await page.locator("#event-gift-close").click();
  await expect.poll(() => moneyOf(request, user)).toBe(GIFT);
  const { claimed } = await noelAdmin(request);

  await server.stop();
  server = await startOwnServer(dataDir, server.port);
  expect((await noelAdmin(request)).claimed).toBe(claimed); // counted from the saves
  await openRoom(page, user);
  await settle(page);
  await expect(card(page)).toHaveCount(0);
  expect(await moneyOf(request, user)).toBe(GIFT);

  await setNoel(request, { enabled: false });
  const late = uniqueUser();
  const fresh = await page.context().browser()!.newContext();
  try {
    const latePage = await fresh.newPage();
    await openRoom(latePage, late);
    await settle(latePage);
    await expect(card(latePage)).toHaveCount(0);
    expect(await moneyOf(request, late)).toBe(0);
  } finally {
    await fresh.close();
  }
});

async function phoneOrDesktop(browser: Browser, width: number, height: number) {
  const touch = width < 900;
  return browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
}

test("T4: the card fits every screen, never covers the start-shift board, and is gone after closing", async ({ browser }) => {
  test.setTimeout(240_000);
  for (const [width, height] of [[1280, 800], [960, 600], [640, 360], [360, 800]]) {
    const context = await phoneOrDesktop(browser, width, height);
    try {
      const page = await context.newPage();
      const shot = (name: string) => page.screenshot({ path: `test-results/noel-gift-${width}x${height}-${name}.png` });
      await openRoom(page, uniqueUser());
      await expect(card(page)).toBeAttached({ timeout: 30_000 });
      await expect(board(page)).toBeVisible();
      await page.waitForTimeout(2000); // the box has opened
      await shot("board");
      const boardBox = (await board(page).boundingBox())!;
      const beside = await card(page).boundingBox(); // null while it waits
      if (beside) {
        const apart =
          beside.y >= boardBox.y + boardBox.height || beside.y + beside.height <= boardBox.y ||
          beside.x >= boardBox.x + boardBox.width || beside.x + beside.width <= boardBox.x;
        expect(apart).toBe(true);
        expect(beside.y + beside.height).toBeLessThanOrEqual(height);
      }

      await seeGift(page);
      await page.waitForTimeout(2000);
      await shot("play");
      const box = (await card(page).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y + box.height).toBeLessThanOrEqual(height);
      await expect(page.locator("#event-gift-close")).toBeInViewport({ ratio: 1 });
      // The game around the card stays reachable.
      const canvasHit = await page.evaluate(() => {
        const r = document.querySelector("#game canvas")!.getBoundingClientRect();
        const portrait = document.body.classList.contains("force-landscape");
        const at = portrait ? [r.left + r.width * 0.15, r.top + r.height * 0.5] : [r.left + r.width * 0.5, r.top + r.height * 0.85];
        return document.elementFromPoint(at[0], at[1])?.tagName;
      });
      expect(canvasHit).toBe("CANVAS");
      await page.locator("#event-gift-close").click();
      await expect(card(page)).toHaveCount(0);
    } finally {
      await context.close();
    }
  }
});

type SceneHook = {
  send(type: string, payload?: unknown): void;
  mapFrameStats(): { area: string; objects: number } | null;
};
const sceneStats = (page: Page) => page.evaluate(() => (window as unknown as { __GAME__: SceneHook }).__GAME__.mapFrameStats());
const objects = async (page: Page) => (await sceneStats(page))?.objects ?? -1;

/** Teleport and wait until the scene shows that area. */
async function goTo(page: Page, area: string, spot: { x: number; y: number }) {
  await page.evaluate(({ x, y }) => (window as unknown as { __GAME__: SceneHook }).__GAME__.send("debug_warp", { x, y }), spot);
  await expect.poll(async () => (await sceneStats(page))?.area).toBe(area);
}

/** The scene's object count once it stopped changing (doors, toasts and loading settle). */
async function steadyObjects(page: Page): Promise<number> {
  let last = -1;
  await expect
    .poll(async () => {
      const now = await objects(page);
      const same = now === last;
      last = now;
      return same;
    }, { intervals: [1000], timeout: 20_000 })
    .toBe(true);
  return last;
}

test("T5: decorations and snow appear for someone playing and disappear completely, no reload; the lobby too", async ({ page, browser, request }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  const art: string[] = [];
  page.on("request", (req) => req.url().includes("/assets/noel/") && art.push(req.url()));
  // Boxes falling in the yard would change the object counts (noel-gift-boxes.spec has them).
  await setNoel(request, { enabled: false, theme: true, snow: true, giftBoxes: false, gift: { enabled: false } });
  const lobbyContext = await browser.newContext();
  try {
    const lobby = await lobbyContext.newPage();
    await lobby.goto(client!.url);
    await openRoom(page, uniqueUser());
    await expect.poll(async () => (await sceneStats(page))?.area, { timeout: 30_000 }).toBeTruthy();
    // A mark a reload would wipe.
    for (const p of [page, lobby]) await p.evaluate(() => ((window as unknown as { __stayed: boolean }).__stayed = true));

    const spots = [
      ["yard", undefined],
      ["farm", FARM_ENTRY_SPAWN],
      ["shop", SHOP_ENTRY_SPAWN],
    ] as const;
    for (const [area, spot] of spots) {
      if (spot) await goTo(page, area, spot);
      const plain = await steadyObjects(page);
      await setNoel(request, { enabled: true });
      await expect.poll(() => objects(page), { timeout: 20_000 }).toBeGreaterThan(plain + 3);
      await setNoel(request, { enabled: false });
      await expect.poll(() => objects(page), { timeout: 20_000 }).toBe(plain);
    }
    expect(art.length).toBeGreaterThan(0);

    // Each part has its own switch: snow alone is a single object, outdoors only.
    const indoors = await steadyObjects(page);
    await setNoel(request, { enabled: true, theme: false });
    await page.waitForTimeout(7000); // more than one poll
    expect(await objects(page)).toBe(indoors);
    await setNoel(request, { enabled: false });
    await goTo(page, "farm", FARM_ENTRY_SPAWN);
    await page.waitForTimeout(7000);
    const outdoors = await steadyObjects(page);
    await setNoel(request, { enabled: true });
    await expect.poll(() => objects(page), { timeout: 20_000 }).toBe(outdoors + 1);
    await expect(lobby.locator("body")).not.toHaveClass(/noel-theme/);
    await setNoel(request, { enabled: false });

    await expect(lobby.locator("#noel-lobby")).toHaveCount(0);
    await setNoel(request, { enabled: true, theme: true });
    await expect(lobby.locator("#noel-lobby .noel-tree")).toBeVisible({ timeout: 15_000 });
    await setNoel(request, { enabled: false });
    await expect(lobby.locator("#noel-lobby")).toHaveCount(0, { timeout: 15_000 });
    expect(await lobby.evaluate(() => [document.body.className, document.body.getAttribute("style") ?? ""].join(" "))).not.toContain("noel");

    for (const p of [page, lobby]) expect(await p.evaluate(() => (window as unknown as { __stayed?: boolean }).__stayed)).toBe(true);
    expect(errors).toEqual([]);
  } finally {
    await lobbyContext.close();
    await setNoel(request, { theme: true, snow: true, giftBoxes: true });
  }
});

test("T6: a server without /events (404, or the page from its catch-all) means no event and no errors", async ({ browser, request }) => {
  test.setTimeout(120_000);
  await setNoel(request, { gift: { enabled: false } });
  const answers = [
    { status: 404, contentType: "text/html", body: "Cannot GET /events" },
    { status: 200, contentType: "text/html", body: "<!doctype html><title>game</title>" },
  ];
  for (const answer of answers) {
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      const errors: string[] = [];
      let asked = 0;
      let art = 0;
      page.on("pageerror", (err) => errors.push(err.message));
      page.on("request", (req) => { if (req.url().includes("/assets/noel/")) art++; });
      await page.route(`${server.url}/events`, (route) => {
        asked++;
        return route.fulfill({ ...answer, headers: { "Access-Control-Allow-Origin": "*" } });
      });
      await openRoom(page, uniqueUser());
      await expect.poll(async () => (await sceneStats(page))?.area, { timeout: 30_000 }).toBeTruthy();
      await page.waitForTimeout(7000);
      expect(asked).toBeGreaterThan(0);
      expect(asked).toBeLessThanOrEqual(2); // it stops asking every few seconds
      expect(art).toBe(0);
      await expect(page.locator("#noel-lobby")).toHaveCount(0);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  }
});

/** How many objects of a client class are still in memory (the browser collects garbage before it counts). */
async function alive(page: Page, module: string, name: string): Promise<number> {
  const cdp = await page.context().newCDPSession(page);
  try {
    const proto = await cdp.send("Runtime.evaluate", { expression: `import("${module}").then((m) => m.${name}.prototype)`, awaitPromise: true });
    const { objects: found } = await cdp.send("Runtime.queryObjects", { prototypeObjectId: proto.result.objectId! });
    const { result } = await cdp.send("Runtime.callFunctionOn", { objectId: found.objectId!, functionDeclaration: "function () { return this.length; }" });
    return result.value as number;
  } finally {
    await cdp.detach();
  }
}

test("T7: leaving a room takes its Noel visuals and gift card along; nothing piles up over four rooms", async ({ page, request }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  // Only the box dropped below, once the objects were counted.
  await setNoel(request, { theme: true, snow: true, giftBoxes: false });
  const kept = async () => ({
    boxes: await alive(page, "/src/noel/GiftBoxes.ts", "GiftBoxes"),
    view: await alive(page, "/src/noel/NoelView.ts", "NoelView"),
    snow: await alive(page, "/src/noel/SnowFall.ts", "SnowFall"),
    gift: await alive(page, "/src/ui/EventGift.ts", "EventGift"),
  });
  const user = uniqueUser();
  let decorated = -1;
  for (let round = 1; round <= 4; round++) {
    if (round === 1) await openRoom(page, user);
    else await page.locator("#create-btn").click();
    await inGame(page);
    await expect.poll(async () => (await sceneStats(page))?.area, { timeout: 30_000 }).toBe("yard");
    await expect.poll(kept, { message: `room ${round}`, timeout: 30_000 }).toEqual({ boxes: 1, view: 1, snow: 1, gift: 1 });
    // The same decorations every time.
    const now = await steadyObjects(page);
    if (round > 1) expect(Math.abs(now - decorated)).toBeLessThanOrEqual(2);
    decorated = now;
    await page.evaluate(
      ([parts, message]) => {
        const { send } = (window as unknown as { __GAME__: { send(type: string, payload?: unknown): void } }).__GAME__;
        send("debug_noel", { parts });
        send(message as string);
      },
      [NOEL_ALL_PARTS, DEBUG_GIFT_BOX] as const,
    );
    await expect.poll(() => objects(page), { timeout: 20_000 }).toBeGreaterThanOrEqual(now + 3); // box, shine, shadow
    await page.evaluate(() => document.querySelector<HTMLButtonElement>("#leave-btn")!.click());
    await expect(page.locator("#create-btn")).toBeVisible();
    await expect.poll(kept, { message: `lobby after room ${round}`, timeout: 30_000 }).toEqual({ boxes: 0, view: 0, snow: 0, gift: 0 });
    // The event still reaches the page: old rooms must not answer it (they would throw), the lobby must.
    await setNoel(request, { theme: false });
    await expect(page.locator("#noel-lobby")).toHaveCount(0, { timeout: 15_000 });
    await setNoel(request, { theme: true });
    await expect(page.locator("#noel-lobby")).toHaveCount(1, { timeout: 15_000 });
  }
  expect(errors).toEqual([]);
});

test("T8: the portal's menu and gift box switches reach a player at once; the day's gift boxes stay counted over a restart", async ({ page, request }) => {
  test.setTimeout(240_000);
  type Hook = {
    send(type: string, payload?: unknown): void;
    room: { sessionId: string };
    state: {
      noelParts: number;
      giftBoxes: { size: number; values(): Iterable<{ x: number; y: number }> };
      players: { get(id: string): { x: number; y: number; money: number } | undefined };
    };
  };
  const BOX = { x: 260, y: 1620 };
  const send = (type: string, payload?: unknown) =>
    page.evaluate(([t, p]) => (window as unknown as { __GAME__: Hook }).__GAME__.send(t as string, p), [type, payload] as const);
  const look = () =>
    page.evaluate(({ x, y }) => {
      const { state, room } = (window as unknown as { __GAME__: Hook }).__GAME__;
      const me = state.players.get(room.sessionId);
      const here = [...state.giftBoxes.values()].some((b) => b.x === x && b.y === y);
      return { parts: state.noelParts, boxes: state.giftBoxes.size, here, money: me?.money ?? -1, far: me ? Math.hypot(me.x - x, me.y - y) : Infinity };
    }, BOX);
  const enter = async (user: string) => {
    await openRoom(page, user);
    await expect.poll(async () => (await sceneStats(page))?.area, { timeout: 30_000 }).toBe("yard");
    await send("debug_warp", BOX);
    await expect.poll(async () => (await look()).far, { timeout: 15_000 }).toBeLessThan(6);
  };
  await setNoel(request, { specialMenu: true, giftBoxes: true, gift: { enabled: false } });
  const user = uniqueUser();
  await enter(user);
  expect((await look()).parts).toBe(NOEL_ALL_PARTS);
  for (let i = 0; i < GIFT_BOX_DAILY_LIMIT; i++) {
    const { money } = await look();
    await send(DEBUG_GIFT_BOX, BOX);
    await expect.poll(async () => (await look()).money, { timeout: 15_000 }).toBeGreaterThan(money);
  }
  const { money } = await look();
  const refused = async () => {
    await send(DEBUG_GIFT_BOX, BOX);
    await expect.poll(async () => (await look()).here, { timeout: 15_000 }).toBe(true);
    await page.waitForTimeout(1500);
    expect(await look()).toMatchObject({ here: true, money });
  };
  await refused();

  await setNoel(request, { giftBoxes: false });
  await expect.poll(async () => { const { parts, boxes } = await look(); return [parts, boxes]; }, { timeout: 5000 }).toEqual([NOEL_ACTIVE | NOEL_SPECIAL_MENU, 0]);
  await setNoel(request, { specialMenu: false, giftBoxes: true });
  await expect.poll(async () => (await look()).parts, { timeout: 5000 }).toBe(NOEL_ACTIVE | NOEL_GIFT_BOXES);
  await setNoel(request, { specialMenu: true });

  await server.stop();
  server = await startOwnServer(dataDir, server.port);
  await enter(user);
  await refused();
  expect(await moneyOf(request, user)).toBe(money);
});

test("T9: no snow and no decorations inside the player's house", async ({ page, request }) => {
  test.setTimeout(120_000);
  await setNoel(request, { enabled: false, theme: true, snow: true, gift: { enabled: false } });
  const user = uniqueUser();
  await openRoom(page, user);
  const res = await request.put(`${server.url}/admin/users/${encodeURIComponent(user)}/shop`, {
    headers: AUTH,
    data: { house: { kind: housesForSale()[0].id, cx: 25, cy: 14 } },
  });
  expect(res.status()).toBe(200);
  await expect.poll(async () => (await sceneStats(page))?.area, { timeout: 30_000 }).toBe("yard");
  await goTo(page, "house", HOUSE_ENTRY_SPAWN);
  const plain = await steadyObjects(page);
  await setNoel(request, { enabled: true });
  await page.waitForTimeout(7000); // more than one poll
  expect(await steadyObjects(page)).toBe(plain);
  // The event did reach this page: walking out shows it.
  const seen = await page.evaluate(async (url) => (await (await fetch(url)).json()).events.noel.enabled as boolean, `${server.url}/events`);
  expect(seen).toBe(true);
});
