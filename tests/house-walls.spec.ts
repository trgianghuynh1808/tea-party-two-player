import { rm } from "node:fs/promises";
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import {
  BUILD_TILE,
  HOUSE_WALLS,
  PLAYER_RADIUS,
  YARD_COLS,
  YARD_ROWS,
  YARD_SPAWN,
  areaOf,
  formatMoneyFull,
  getHouse,
  houseCellRect,
  housePlaceError,
  houseRoom,
  houseWallKey,
  houseWallRefund,
  type HouseRoom,
} from "@boba/shared";
import { joinAsGuest, joinAsHost, shopFile, userFile } from "./helpers";
import { TEST_CLIENT_URL, TEST_SERVER_URL } from "./ports";

/**
 * Partition walls inside a house (rules in shared/src/houseWalls.ts, unit-tests/house-walls.test.ts):
 * - T1: the host draws a wall across the room through the panel, puts a door in it, walks through the door but not through the
 *   wall, lies down behind it, erases a piece, and finds the rest in a room opened later; the friend sees the same walls and draws one for the price shown.
 * - T2: the same gestures with touches at 844x390; drawing never walks, and "Đi lại" stays on from the house to the yard.
 * - T3: in the yard Esc gives up the drag, then puts the material down, like inside.
 */

const AUTH = { Authorization: "Bearer test-admin-token" };
let userSeq = 0;
const uniqueUser = () => `hw-${Date.now().toString(36)}-${userSeq++}`;
const KIND = "tent";
const SLOT = 0;
const room: HouseRoom = houseRoom(SLOT, KIND);
const price = (kind: string) => HOUSE_WALLS.find((w) => w.kind === kind)!.price;

type DrawnWall = { key: string; frame: string; alpha: number; ends: string };
type GameHook = {
  room: { roomId: string; sessionId: string };
  send(type: string, payload?: unknown): void;
  worldToScreen(x: number, y: number): { x: number; y: number } | null;
  playerRender(sessionId: string): { x: number; y: number } | null;
  house(): { walls: DrawnWall[]; wallTool: string; wallPreview: string } | null;
  state: {
    house: { kind: string };
    houses: { wallsOn: boolean; walls: Map<string, string> };
    players: Map<string, { x: number; y: number; money: number }>;
  };
};
type TestWindow = { __GAME__?: GameHook };

const send = (page: Page, type: string, payload?: unknown) => page.evaluate(([t, p]) => (window as TestWindow).__GAME__!.send(t, p), [type, payload] as const);
const me = (page: Page) =>
  page.evaluate(() => {
    const g = (window as TestWindow).__GAME__!;
    const { x, y, money } = g.state.players.get(g.room.sessionId)!;
    return { x, y, money };
  });
const walls = (page: Page) => page.evaluate(() => Object.fromEntries((window as TestWindow).__GAME__!.state.houses.walls.entries()));
const view = (page: Page) => page.evaluate(() => (window as TestWindow).__GAME__!.house()!);
const drawn = async (page: Page) => Object.fromEntries((await view(page)).walls.map((w) => [w.key, w]));
const key = (cx: number, cy: number) => houseWallKey(SLOT, cx, cy);
const centre = (cx: number, cy: number) => {
  const r = houseCellRect(room, cx, cy);
  return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 };
};
const toPage = (page: Page, p: { x: number; y: number }) => page.evaluate(([x, y]) => (window as TestWindow).__GAME__!.worldToScreen(x, y)!, [p.x, p.y] as const);
const tool = (page: Page, name: string): Locator => page.locator(`#decor-panel [data-house-wall=${name}]`);
const shot = (name: string) => `.claude/screenshots/house-walls-${name}.png`;

async function setMoney(request: APIRequestContext, page: Page, name: string, money: number) {
  const res = await request.patch(`${TEST_SERVER_URL}/admin/users/${encodeURIComponent(name)}/money`, { headers: AUTH, data: { set: money } });
  expect(res.status()).toBe(200);
  await expect.poll(async () => (await me(page)).money).toBe(money);
}

async function sceneReady(page: Page) {
  await page.waitForFunction(() => {
    const g = (window as TestWindow).__GAME__!;
    return document.querySelector<HTMLElement>("#game-loading")!.hidden && g.playerRender(g.room.sessionId) !== null;
  });
}

async function warp(page: Page, p: { x: number; y: number }) {
  await send(page, "debug_warp", p);
  await expect.poll(async () => { const at = await me(page); return Math.hypot(at.x - p.x, at.y - p.y) < 2; }).toBe(true);
  await page.waitForTimeout(400); // the camera and the drawn player get there
}

/** The host's house is bought and they stand in it. */
async function enterNewHouse(page: Page, request: APIRequestContext, user: string) {
  await joinAsHost(page, user);
  await sceneReady(page);
  await setMoney(request, page, user, getHouse(KIND)!.price + 5000);
  const site = { tiles: new Map<string, string>(), people: [YARD_SPAWN], radius: PLAYER_RADIUS };
  let spot: { kind: string; cx: number; cy: number } | undefined;
  for (let cy = 0; cy < YARD_ROWS && !spot; cy++)
    for (let cx = 0; cx < YARD_COLS && !spot; cx++) if (!housePlaceError({ kind: KIND, cx, cy }, site)) spot = { kind: KIND, cx, cy };
  await send(page, "house_action", { action: "buy", ...spot!, slot: SLOT });
  await expect.poll(() => page.evaluate(() => (window as TestWindow).__GAME__!.state.house.kind)).toBe(KIND);
  await warp(page, room.entry);
}

const hold = async (page: Page, arrow: string, ms: number) => {
  await page.keyboard.down(arrow);
  await page.waitForTimeout(ms);
  await page.keyboard.up(arrow);
  await page.waitForTimeout(250);
  return me(page);
};

/** Row of the wall across the room, and its door's column. */
const ROW = 9;
const DOOR = 13;
const LAST = room.width / BUILD_TILE - 1;

test("T1: a wall with a door splits the house: through the door, not through the wall, erased pieces go, the rest stays", async ({ browser, request }) => {
  test.setTimeout(150_000);
  const user = uniqueUser();
  const friend = uniqueUser();
  const context = await browser.newContext({ baseURL: TEST_CLIENT_URL, viewport: { width: 1280, height: 800 } });
  const other = await browser.newContext({ baseURL: TEST_CLIENT_URL });
  try {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await enterNewHouse(page, request, user);
    const money = (await me(page)).money;
    await warp(page, centre(DOOR, 12));
    await page.locator("#build-btn").click();
    // Nothing is picked to start with, pressing twice drops it again, and so does Esc.
    await expect(tool(page, "house_wall_cream")).toBeVisible();
    await expect(page.locator("#decor-panel .build-item.selected")).toHaveCount(0);
    await tool(page, "house_wall_wood").click();
    await expect(tool(page, "house_wall_wood")).toHaveClass(/selected/);
    await tool(page, "house_wall_wood").click();
    await expect(page.locator("#decor-panel .build-item.selected")).toHaveCount(0);
    await tool(page, "house_wall_wood").click();
    await page.keyboard.press("Escape");
    await expect(page.locator("#decor-panel .build-item.selected")).toHaveCount(0);
    expect((await view(page)).wallTool).toBe("");

    /** Drag from cell to cell with what is picked; the view is only part of the room, so long walls take several. */
    const drag = async (from: [number, number], to: [number, number], before?: () => Promise<void>) => {
      const [a, b] = [await toPage(page, centre(...from)), await toPage(page, centre(...to))];
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
      await page.mouse.move(b.x, b.y, { steps: 4 });
      await before?.();
      await page.mouse.up();
    };
    await tool(page, "house_wall_cream").click();
    // Let go over the panel, or given up with Esc: nothing is built.
    await drag([DOOR - 2, ROW], [DOOR + 2, ROW], () => page.keyboard.press("Escape"));
    expect(await walls(page)).toEqual({});
    await expect(tool(page, "house_wall_cream")).toHaveClass(/selected/);

    await drag([DOOR - 6, ROW], [DOOR + 6, ROW], async () => void (await page.screenshot({ path: shot("preview-1280x800") })));
    await expect.poll(async () => Object.keys(await walls(page)).length).toBe(13);
    // The rest up to both side walls, then the door in the middle.
    await warp(page, centre(4, 12));
    await drag([0, ROW], [DOOR - 7, ROW]);
    await warp(page, centre(LAST - 4, 12));
    await drag([DOOR + 7, ROW], [LAST, ROW]);
    await expect.poll(async () => Object.keys(await walls(page)).length).toBe(LAST + 1);
    await warp(page, centre(DOOR, 12));
    // A door only goes into a wall that runs across.
    await tool(page, "house_door").click();
    await drag([DOOR, 6], [DOOR, 6]);
    await page.waitForTimeout(400);
    expect((await walls(page))[key(DOOR, 6)]).toBeUndefined();
    await drag([DOOR, ROW], [DOOR, ROW]);
    await expect.poll(async () => (await walls(page))[key(DOOR, ROW)]).toBe("house_door");
    const wall = price("house_wall_cream");
    const paid = (LAST + 1) * wall + price("house_door") - houseWallRefund(HOUSE_WALLS[0]);
    await expect.poll(async () => (await me(page)).money).toBe(money - paid);
    await page.locator("#build-btn").click();
    await expect(page.locator("#decor-panel")).toBeHidden();

    // Drawn: straight pieces, ends at the side walls, the door shut.
    await expect.poll(async () => (await drawn(page))[key(DOOR, ROW)]?.frame).toBe("house_wall_cream-door-closed");
    expect((await drawn(page))[key(5, ROW)].frame).toBe("house_wall_cream-10");
    expect((await drawn(page))[key(0, ROW)].frame).toBe("house_wall_cream-10"); // on into the side wall

    // Up against the wall from below, then through the door and against it from above.
    const line = houseCellRect(room, 0, ROW);
    await warp(page, centre(DOOR - 3, 11));
    expect((await hold(page, "ArrowUp", 1200)).y).toBeGreaterThan(line.top + BUILD_TILE / 2);
    await warp(page, centre(DOOR, 11));
    await page.screenshot({ path: shot("front-1280x800") });
    await page.keyboard.down("ArrowUp");
    try {
      await expect.poll(async () => (await drawn(page))[key(DOOR, ROW)].frame, { intervals: [30] }).toBe("house_wall_cream-door-open");
      await expect.poll(async () => (await me(page)).y).toBeLessThan(line.top - 60);
    } finally {
      await page.keyboard.up("ArrowUp");
    }
    await expect.poll(async () => (await drawn(page))[key(DOOR, ROW)].frame).toBe("house_wall_cream-door-closed");
    await warp(page, centre(DOOR, ROW));
    await page.screenshot({ path: shot("doorway-1280x800") });
    await warp(page, centre(DOOR - 3, 7));
    expect((await hold(page, "ArrowDown", 1200)).y).toBeLessThan(line.top + BUILD_TILE / 2);
    expect(areaOf(await me(page))).toBe("house");
    // Standing right behind the low wall they show; lying there they don't, so it goes see-through, and only there.
    await page.screenshot({ path: shot("behind-wall-1280x800") });
    const alpha = async (cx: number) => (await drawn(page))[key(cx, ROW)].alpha;
    expect(await alpha(DOOR - 3)).toBe(1);
    await page.getByRole("button", { name: "Ngủ" }).first().click();
    await expect.poll(() => alpha(DOOR - 3)).toBeLessThan(0.5);
    expect(await alpha(DOOR + 4)).toBe(1);
    await hold(page, "ArrowLeft", 300);
    await expect.poll(() => alpha(DOOR - 3)).toBe(1);
    expect((await drawn(page))[key(DOOR - 1, ROW)].frame).toBe("house_wall_cream-10-post2");
    expect((await drawn(page))[key(DOOR + 1, ROW)].frame).toBe("house_wall_cream-10-post1");

    // The friend sees the same walls, may add to them and has no eraser.
    const guest = await other.newPage();
    await joinAsGuest(guest, await page.evaluate(() => (window as TestWindow).__GAME__!.room.roomId), friend);
    await sceneReady(guest);
    await warp(guest, centre(DOOR + 2, 11));
    await expect.poll(async () => Object.keys(await drawn(guest)).length).toBe(LAST + 1);
    await guest.locator("#build-btn").click();
    await expect(tool(guest, "house_door")).toBeVisible();
    await expect(tool(guest, "erase")).toBeHidden();
    await page.screenshot({ path: shot("behind-1280x800") });
    // They draw one too: it costs them what the preview says, and nobody else.
    await setMoney(request, guest, friend, 1000);
    const hostMoney = (await me(page)).money;
    await tool(guest, "house_wall_wood").click();
    const [from, to] = [await toPage(guest, centre(DOOR + 1, 12)), await toPage(guest, centre(DOOR + 3, 12))];
    await guest.mouse.move(from.x, from.y);
    await guest.mouse.down();
    await guest.mouse.move(to.x, to.y, { steps: 5 });
    const shown = (await view(guest)).wallPreview;
    expect(shown).toBe(`3 ô · ${formatMoneyFull(3 * price("house_wall_wood"))}`);
    await guest.mouse.up();
    await expect.poll(async () => (await me(guest)).money).toBe(1000 - 3 * price("house_wall_wood"));
    expect((await me(page)).money).toBe(hostMoney);
    await expect.poll(async () => (await walls(page))[key(DOOR + 2, 12)]).toBe("house_wall_wood");
    // The mouse rests there: the preview doesn't go on offering what is built already.
    await guest.mouse.move(to.x + 1, to.y);
    await expect.poll(async () => (await view(guest)).wallPreview).toBe("");
    // Somebody takes it down again: it is offered again, still without moving the mouse.
    await send(page, "build_house_walls", { slot: SLOT, tool: "erase", x0: DOOR + 1, y0: 12, x1: DOOR + 3, y1: 12 });
    await expect.poll(async () => (await view(guest)).wallPreview).toContain("1 ô");
    await other.close();

    // A second wall down to the first one, papered, then the eraser takes out two cells for a way through.
    await expect.poll(() => page.evaluate(() => (window as TestWindow).__GAME__!.state.houses.wallsOn)).toBe(true);
    await warp(page, centre(DOOR, 7));
    await page.locator("#build-btn").click();
    await tool(page, "house_wall_blue").click();
    await drag([DOOR - 4, 3], [DOOR - 4, ROW - 1]);
    await expect.poll(async () => (await walls(page))[key(DOOR - 4, ROW - 1)]).toBe("house_wall_blue");
    await expect.poll(async () => (await drawn(page))[key(DOOR - 4, ROW)].frame).toBe("house_wall_cream-10"); // another look: it ends at the wall
    expect((await drawn(page))[key(DOOR - 4, ROW)].ends).toBe("||house_wall_blue|");
    const before = (await me(page)).money;
    await tool(page, "erase").click();
    await drag([DOOR - 4, 4], [DOOR - 4, 5]);
    await expect.poll(async () => (await walls(page))[key(DOOR - 4, 5)]).toBeUndefined();
    const blue = HOUSE_WALLS.find((w) => w.kind === "house_wall_blue")!;
    await expect.poll(async () => (await me(page)).money).toBe(before + 2 * houseWallRefund(blue));
    // Furniture goes right behind and in front of a wall, not on it.
    for (const [cx, cy] of [[DOOR - 7, ROW - 1], [DOOR - 7, ROW], [DOOR - 7, ROW + 1], [DOOR - 3, ROW - 2]]) await send(page, "buy_decoration", { kind: "plant", ...centre(cx, cy) });
    const plants = () => page.evaluate(() => Array.from((window as unknown as { __GAME__: { state: { decorations: Iterable<{ y: number }> } } }).__GAME__.state.decorations, (d) => d.y));
    await expect.poll(async () => (await plants()).length).toBe(3);
    expect(await plants()).not.toContain(centre(0, ROW).y);
    await page.locator("#build-btn").click();
    await warp(page, centre(DOOR - 6, 6));
    await page.screenshot({ path: shot("gap-1280x800") });
    const kept = await walls(page);
    expect(Object.keys(kept)).toHaveLength(LAST + 1 + 4);
    expect(errors).toEqual([]);
    await context.close();

    // Back in a room opened later.
    const again = await browser.newContext({ baseURL: TEST_CLIENT_URL });
    try {
      const later = await again.newPage();
      await joinAsHost(later, user);
      await sceneReady(later);
      await expect.poll(() => walls(later), { timeout: 15_000 }).toEqual(kept);
      await warp(later, room.entry);
      await expect.poll(async () => Object.keys(await drawn(later)).length).toBe(Object.keys(kept).length);
    } finally {
      await again.close();
    }
  } finally {
    await context.close();
    await other.close();
    for (const n of [user, friend]) for (const f of [shopFile(n), userFile(n)]) await rm(f, { force: true });
  }
});

test("T2: walls, the door and the eraser by touch at 844x390", async ({ browser, request }) => {
  test.setTimeout(120_000);
  const user = uniqueUser();
  const context = await browser.newContext({ baseURL: TEST_CLIENT_URL, viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
  try {
    const page = await context.newPage();
    await page.addInitScript(() => {
      Element.prototype.requestFullscreen = () => Promise.reject(new Error("off in tests"));
    });
    await enterNewHouse(page, request, user);
    await warp(page, centre(DOOR, 11));
    await page.locator("#build-btn").tap();
    const cdp = await context.newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", p?: { x: number; y: number }) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: p ? [{ ...p, id: 0 }] : [] });
    const drag = async (from: [number, number], to: [number, number]) => {
      const [a, b] = [await toPage(page, centre(...from)), await toPage(page, centre(...to))];
      await touch("touchStart", a);
      for (let i = 1; i <= 8; i++) {
        await touch("touchMove", { x: a.x + ((b.x - a.x) * i) / 8, y: a.y + ((b.y - a.y) * i) / 8 });
        await page.waitForTimeout(16);
      }
      await touch("touchEnd");
    };
    const pick = async (name: string) => {
      await tool(page, name).scrollIntoViewIfNeeded();
      await tool(page, name).tap();
      await expect(tool(page, name)).toHaveClass(/selected/);
    };
    await pick("house_wall_wood");
    await page.screenshot({ path: shot("panel-844x390") });
    await drag([DOOR - 4, ROW], [DOOR + 4, ROW]);
    await expect.poll(async () => Object.keys(await walls(page)).length).toBe(9);
    await pick("house_door");
    await drag([DOOR, ROW], [DOOR, ROW]);
    await expect.poll(async () => (await walls(page))[key(DOOR, ROW)]).toBe("house_door");
    await pick("erase");
    await drag([DOOR + 4, ROW], [DOOR + 4, ROW]);
    await expect.poll(async () => Object.keys(await walls(page)).length).toBe(8);
    const at = await me(page);
    expect(Math.hypot(at.x - centre(DOOR, 11).x, at.y - centre(DOOR, 11).y)).toBeLessThan(2); // drawing never walks
    await page.locator("#build-btn").tap();
    await warp(page, centre(DOOR - 2, 8));
    await page.screenshot({ path: shot("behind-844x390") });
    await warp(page, centre(DOOR, 10));
    await page.screenshot({ path: shot("door-844x390") });

    // "Đi lại" in the house, then out to the yard: the joystick still walks.
    await page.locator("#build-btn").tap();
    await page.waitForTimeout(300);
    const canvas = (await page.locator("#game canvas").boundingBox())!;
    const at960 = (x: number, y: number) => ({ x: canvas.x + (x / 960) * canvas.width, y: canvas.y + (y / 600) * canvas.height });
    await touch("touchStart", at960(900, 80));
    await touch("touchEnd");
    await warp(page, YARD_SPAWN);
    await expect(page.locator("#build-panel")).toBeVisible();
    const start = await me(page);
    const stick = at960(200, 400);
    await touch("touchStart", stick);
    for (let i = 1; i <= 8; i++) await touch("touchMove", { x: stick.x + 5 * i, y: stick.y });
    await expect.poll(async () => Math.hypot((await me(page)).x - start.x, (await me(page)).y - start.y)).toBeGreaterThan(30);
    await touch("touchEnd");
  } finally {
    await context.close();
    for (const f of [shopFile(user), userFile(user)]) await rm(f, { force: true });
  }
});

test("T3: in the yard Esc gives up the drag, then puts the material down", async ({ browser }) => {
  const user = uniqueUser();
  const context = await browser.newContext({ baseURL: TEST_CLIENT_URL, viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    await joinAsHost(page, user);
    await sceneReady(page);
    await warp(page, YARD_SPAWN);
    await page.locator("#build-btn").click();
    const card = page.locator("#build-panel .build-item[data-tool=floor_wood], #build-panel .build-item[data-tool^=wall_]").first();
    await card.click();
    await expect(card).toHaveClass(/selected/);
    const tiles = () => page.evaluate(() => (window as unknown as { __GAME__: { state: { tiles: Map<string, string> } } }).__GAME__.state.tiles.size);
    const before = await tiles();
    const at = await toPage(page, { x: YARD_SPAWN.x + 100, y: YARD_SPAWN.y + 100 });
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 60, at.y, { steps: 3 });
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await expect(card).toHaveClass(/selected/);
    await page.keyboard.press("Escape");
    await expect(page.locator("#build-panel .build-item.selected")).toHaveCount(0);
    // Nothing is picked for the game either: a press on the grass builds nothing.
    await page.mouse.click(at.x, at.y);
    await page.waitForTimeout(500);
    expect(await tiles()).toBe(before);
  } finally {
    await context.close();
    for (const f of [shopFile(user), userFile(user)]) await rm(f, { force: true });
  }
});
