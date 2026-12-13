import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import {
  BUILD_TILE,
  FARM,
  FARM_ENTRY_SPAWN,
  POND_ENTRY_SPAWN,
  YARD,
  canBuildCell,
  cellsForTool,
  farmLandSpot,
  tileKey,
} from "@boba/shared";
import { joinAsHost, submitPlayerName } from "./helpers";
import { TEST_SERVER_URL } from "./ports";

/**
 * The "Xây" button in the garden (Build over the yard's grid, extended with negative rows over the FARM box):
 * - T2: build floors + a fence on free grass, refused over a land (money only for valid cells), erase refunds,
 *   a second session sees the tiles.
 * - T3: a built fence blocks the player in the garden; the build button stays off at the pond.
 */

const SERVER = TEST_SERVER_URL;
const AUTH = { Authorization: "Bearer test-admin-token" };
let userSeq = 0;
const uniqueUser = () => `fb-${Date.now().toString(36)}-${userSeq++}`;

type Hook = {
  send(type: string, payload?: unknown): void;
  tiles(): Record<string, string>;
  mapFrameStats(): { area: string } | null;
  room: { sessionId: string; roomId: string };
  state: { players: Map<string, { x: number; y: number; money: number }> };
};
const send = (page: Page, type: string, payload: unknown) =>
  page.evaluate(([t, p]) => (window as { __GAME__?: Hook }).__GAME__!.send(t, p), [type, payload] as const);
const tilesOf = (page: Page) => page.evaluate(() => (window as { __GAME__?: Hook }).__GAME__!.tiles());
const moneyOf = (page: Page) => page.evaluate(() => {
    const g = (window as { __GAME__?: Hook }).__GAME__!;
    return g.state.players.get(g.room.sessionId)?.money ?? -1;
  });
const meOf = (page: Page) =>
  page.evaluate(() => {
    const g = (window as { __GAME__?: Hook }).__GAME__!;
    const p = g.state.players.get(g.room.sessionId)!;
    return { x: p.x, y: p.y };
  });
const areaOf = (page: Page) => page.evaluate(() => (window as { __GAME__?: Hook }).__GAME__!.mapFrameStats()?.area ?? "");

async function giveMoney(request: APIRequestContext, user: string, page: Page, amount: number) {
  const patch = await request.patch(`${SERVER}/admin/users/${encodeURIComponent(user)}/money`, { headers: AUTH, data: { set: amount } });
  expect(patch.ok()).toBeTruthy();
  await expect.poll(() => moneyOf(page)).toBe(amount);
}

async function warp(page: Page, x: number, y: number) {
  await page.waitForFunction(() => {
    const g = (window as { __GAME__?: { room: { sessionId: string }; playerScreenPoint(s: string): unknown } }).__GAME__;
    return !!g && g.playerScreenPoint(g.room.sessionId) !== null;
  });
  await send(page, "debug_warp", { x, y });
}

const cellAtWorld = (x: number, y: number) => ({ cx: Math.floor(x / BUILD_TILE), cy: Math.floor((y - YARD.y) / BUILD_TILE) });

test("T2: build floors and a fence in the garden, land cells refused, erase refunds, guest syncs", async ({ browser, request }) => {
  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    const user = uniqueUser();
    await joinAsHost(host, user);
    await giveMoney(request, user, host, 500);
    await warp(host, FARM_ENTRY_SPAWN.x, FARM_ENTRY_SPAWN.y);
    await expect.poll(() => areaOf(host)).toBe("farm");

    // The button is on in the garden and shows the Build panel.
    const btn = host.locator("#build-btn");
    await expect(btn).toBeEnabled();
    await btn.click();
    await expect(host.locator("#build-panel")).toBeVisible();

    const roomId = await host.evaluate(() => (window as { __GAME__?: Hook }).__GAME__!.room.roomId);
    await guest.goto(`/?test=1&room=${encodeURIComponent(roomId)}`);
    await submitPlayerName(guest, `${user}g`);
    await guest.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);

    // Free grass along the garden's top edge (row cy -25).
    const a = cellAtWorld(FARM.x + 520, 10);
    const b = { cx: a.cx + 2, cy: a.cy };
    const free = cellsForTool("floor_wood", a.cx, a.cy, b.cx, b.cy);
    expect(free).toHaveLength(3);
    expect(a.cy).toBeLessThan(0);
    await send(host, "build_tiles", { tool: "floor_wood", x0: a.cx, y0: a.cy, x1: b.cx, y1: b.cy });
    await expect.poll(async () => Object.keys(await tilesOf(host)).length).toBe(3);
    expect((await tilesOf(host))[tileKey(a.cx, a.cy, "floor")]).toBe("floor_wood");
    await expect.poll(() => moneyOf(host)).toBe(500 - 3 * 2);

    // A floor dragged across land 0: only the legal cells are built and paid.
    const land = farmLandSpot(0);
    const l0 = cellAtWorld(land.x - 400, land.y);
    const l1 = cellAtWorld(land.x + 400, land.y);
    const legal = cellsForTool("floor_wood", l0.cx, l0.cy, l1.cx, l1.cy);
    expect(legal.length).toBeGreaterThan(0);
    expect(legal.length).toBeLessThan(l1.cx - l0.cx + 1);
    const landCell = cellAtWorld(land.x, land.y);
    expect(canBuildCell(landCell.cx, landCell.cy)).toBe(false);
    await send(host, "build_tiles", { tool: "floor_wood", x0: l0.cx, y0: l0.cy, x1: l1.cx, y1: l1.cy });
    await expect.poll(async () => Object.keys(await tilesOf(host)).length).toBe(3 + legal.length);
    expect((await tilesOf(host))[tileKey(landCell.cx, landCell.cy, "floor")]).toBeUndefined();
    await expect.poll(() => moneyOf(host)).toBe(500 - (3 + legal.length) * 2);

    // The second session sees them.
    await expect.poll(async () => Object.keys(await tilesOf(guest)).length).toBe(3 + legal.length);

    // The eraser removes a floor and refunds half.
    const before = await moneyOf(host);
    await send(host, "build_tiles", { tool: "erase", x0: a.cx, y0: a.cy, x1: a.cx, y1: a.cy });
    await expect.poll(async () => (await tilesOf(host))[tileKey(a.cx, a.cy, "floor")]).toBeUndefined();
    await expect.poll(() => moneyOf(host)).toBe(before + 1);
    await expect.poll(async () => (await tilesOf(guest))[tileKey(a.cx, a.cy, "floor")]).toBeUndefined();
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("T3: a garden fence blocks the player; the build button stays off at the pond", async ({ browser, request }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  try {
    const user = uniqueUser();
    await joinAsHost(page, user);
    await giveMoney(request, user, page, 500);
    await warp(page, POND_ENTRY_SPAWN.x, POND_ENTRY_SPAWN.y);
    await expect.poll(() => areaOf(page)).toBe("pond");
    await expect(page.locator("#build-btn")).toBeDisabled();

    // Vertical fence on free grass in the lower right of the garden; walk into it from the left.
    const top = cellAtWorld(FARM.x + 900, 380);
    for (let i = 0; i < 4; i++) expect(canBuildCell(top.cx, top.cy + i)).toBe(true);
    await warp(page, FARM.x + 840, 440);
    await expect.poll(() => areaOf(page)).toBe("farm");
    await expect(page.locator("#build-btn")).toBeEnabled();
    await send(page, "build_tiles", { tool: "fence", x0: top.cx, y0: top.cy, x1: top.cx, y1: top.cy + 3 });
    await expect.poll(async () => Object.keys(await tilesOf(page)).length).toBe(4);

    const wallX = top.cx * BUILD_TILE + BUILD_TILE / 2;
    await page.keyboard.down("ArrowRight");
    try {
      await expect.poll(async () => (await meOf(page)).x, { timeout: 10_000 }).toBeGreaterThan(wallX - 40);
      await page.waitForTimeout(1200);
    } finally {
      await page.keyboard.up("ArrowRight");
    }
    expect((await meOf(page)).x).toBeLessThan(wallX);
  } finally {
    await ctx.close();
  }
});
