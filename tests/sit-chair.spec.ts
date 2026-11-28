import { rm } from "node:fs/promises";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { DECOR_GRID, DECOR_ROOMS, SHOP_ENTRY_SPAWN, canPlaceDecoration, getDecorationDef } from "@boba/shared";
import { joinAsHost, shopFile, userFile } from "./helpers";
import { TEST_SERVER_URL } from "./ports";

/**
 * Sitting on chairs (task .agents/tasks/2026-11-28-task-49-lam-chuc-nang-ngoi-ghe.md):
 * - T1: the action key sits the player on a nearby chair, movement is ignored while seated, and
 *   leave_seat stands them up in front of it.
 * - T2: only one player fits on a chair; the second is refused until the first stands up.
 */

const SERVER = TEST_SERVER_URL;
const ADMIN_TOKEN = "test-admin-token";
const AUTH = { Authorization: `Bearer ${ADMIN_TOKEN}` };

/** Unique per test run; shops persist per username in server/data/. */
let userSeq = 0;
const uniqueUser = () => `p1-${Date.now().toString(36)}-${userSeq++}`;

type PlacedState = { id: string; kind: string; x: number; y: number; rotation: number };
type PlayerState = { x: number; y: number; seatId: string; heldItem: string; direction: string; teleportSeq: number };

/** The part of `window.__GAME__` these tests use (full shape: client/src/testHook.ts). */
type GameHook = {
  room: { roomId: string; sessionId: string };
  send(type: string, payload?: unknown): void;
  state: {
    players: Map<string, PlayerState>;
    decorations: Iterable<PlacedState>;
  };
};

const playersSize = (page: Page) =>
  page.evaluate(() => (window as { __GAME__?: GameHook }).__GAME__?.state.players.size ?? 0);
const me = (page: Page) =>
  page.evaluate(() => {
    const g = (window as { __GAME__?: GameHook }).__GAME__;
    const p = g?.state.players.get(g.room.sessionId);
    return p
      ? { x: p.x, y: p.y, seatId: p.seatId, heldItem: p.heldItem, direction: p.direction, teleportSeq: p.teleportSeq }
      : null;
  });
const decorationsOf = (page: Page) =>
  page.evaluate(() => {
    const g = (window as { __GAME__?: GameHook }).__GAME__;
    return g ? Array.from(g.state.decorations, (d) => ({ id: d.id, kind: d.kind, x: d.x, y: d.y, rotation: d.rotation })) : [];
  });
const send = (page: Page, type: string, payload?: unknown) =>
  page.evaluate(([t, p]) => (window as { __GAME__?: GameHook }).__GAME__?.send(t, p), [type, payload] as const);

/** Give a user money through the admin API (mirrors live into an open room). */
async function setMoney(request: APIRequestContext, name: string, money: number): Promise<void> {
  const patch = await request.patch(`${SERVER}/admin/users/${encodeURIComponent(name)}/money`, {
    headers: AUTH,
    data: { set: money },
  });
  expect(patch.status()).toBe(200);
}

/** A free spot for `kind` in the tea shop (copy of guest-decorate.spec's helpers). */
function decorSpot(
  kind: string,
  others: PlacedState[],
  rotation = 0,
  ignoreId?: string,
  avoid?: { x: number; y: number },
): { x: number; y: number } {
  const def = getDecorationDef(kind);
  expect(def, kind).toBeDefined();
  const room = DECOR_ROOMS[0];
  const area = def!.layer === "wall" ? room.wall : room.floor;
  // The server snaps positions to DECOR_GRID, so only offer grid-aligned spots (the wall box starts at y=4).
  const startX = Math.ceil(area.minX / DECOR_GRID) * DECOR_GRID;
  const startY = Math.ceil(area.minY / DECOR_GRID) * DECOR_GRID;
  for (let y = startY; y <= area.maxY; y += DECOR_GRID)
    for (let x = startX; x <= area.maxX; x += DECOR_GRID) {
      if (avoid && x === avoid.x && y === avoid.y) continue;
      if (canPlaceDecoration(kind, x, y, others, ignoreId, rotation)) return { x, y };
    }
  throw new Error(`no free spot for ${kind}`);
}

/** A guest joins the host's room through its id (the e2e server has DEBUG_WARP=1). */
async function joinAsGuest(page: Page, roomId: string, username: string): Promise<void> {
  await page.goto(`/?test=1&room=${encodeURIComponent(roomId)}`);
  await page.locator("#username-input").fill(username);
  await page.locator("#name-form button[type=submit]").click();
  await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
}

/** Buy `kind` at the first free shop spot and return the placed decoration. */
async function placeChair(page: Page): Promise<PlacedState> {
  const spot = decorSpot("chair_pink", []);
  await send(page, "buy_decoration", { kind: "chair_pink", x: spot.x, y: spot.y });
  await expect.poll(async () => (await decorationsOf(page)).length).toBe(1);
  const chair = (await decorationsOf(page)).find((d) => d.kind === "chair_pink");
  expect(chair).toBeDefined();
  return chair!;
}

/** Drop the player just below the chair's footprint (within INTERACT_RANGE of it), facing the chair. */
async function warpNextToSeat(page: Page, chair: PlacedState): Promise<void> {
  await send(page, "debug_warp", { x: chair.x, y: chair.y + 24 });
  await expect.poll(async () => (await me(page))?.y).toBe(chair.y + 24);
  // Let the client settle after the teleport, then face up at the chair: the action key picks the chair
  // instead of a station that happens to sit in front of the default "down" facing.
  await page.waitForTimeout(150);
  await page.evaluate(() => {
    const g = (window as { __GAME__?: GameHook }).__GAME__;
    const p = g?.state.players.get(g.room.sessionId);
    if (p) g!.send("position", { x: p.x, y: p.y, direction: "up", teleportSeq: p.teleportSeq });
  });
  await expect.poll(async () => (await me(page))?.direction).toBe("up");
}

test("T1: sitting on a chair locks movement and leave_seat stands the player up", async ({ page, request }) => {
  const name = uniqueUser();
  try {
    await joinAsHost(page, name);
    await setMoney(request, name, 5000);
    await send(page, "debug_warp", SHOP_ENTRY_SPAWN);
    const chair = await placeChair(page);

    await warpNextToSeat(page, chair);
    await send(page, "interact");
    await expect.poll(async () => (await me(page))?.seatId).toBe(chair.id);

    // A movement report from the seated player is ignored (the server keeps them on the seat).
    const seated = (await me(page))!;
    await send(page, "position", {
      x: chair.x + 60,
      y: chair.y + 60,
      direction: "down",
      teleportSeq: seated.teleportSeq,
    });
    await page.waitForTimeout(300);
    const afterMove = (await me(page))!;
    expect(afterMove.x).toBe(seated.x);
    expect(afterMove.y).toBe(seated.y);

    // Standing up clears seatId and puts the player in front of the chair.
    await send(page, "leave_seat");
    await expect.poll(async () => (await me(page))?.seatId).toBe("");
    const afterUp = (await me(page))!;
    expect(Math.abs(afterUp.y - chair.y)).toBeGreaterThanOrEqual(10);
  } finally {
    await rm(shopFile(name), { force: true });
    await rm(userFile(name), { force: true });
  }
});

test("T2: only one player can sit on a chair; the second is refused until it is free", async ({ browser, request }) => {
  const hostName = uniqueUser();
  const guestName = uniqueUser();
  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    await joinAsHost(host, hostName);
    await setMoney(request, hostName, 5000);
    const roomId = await host.evaluate(
      () => (window as { __GAME__?: GameHook }).__GAME__!.room.roomId,
    );
    expect(roomId).toBeTruthy();
    await send(host, "debug_warp", SHOP_ENTRY_SPAWN);
    const chair = await placeChair(host);

    await joinAsGuest(guest, roomId, guestName);
    await expect.poll(() => playersSize(guest)).toBe(2);
    await warpNextToSeat(host, chair);
    await warpNextToSeat(guest, chair);

    // The host takes the only chair; the guest's action is refused.
    await send(host, "interact");
    await expect.poll(async () => (await me(host))?.seatId).toBe(chair.id);
    await send(guest, "interact");
    await guest.waitForTimeout(500);
    expect((await me(guest))?.seatId).toBe("");

    // Once the host stands up, the guest can sit down.
    await send(host, "leave_seat");
    await expect.poll(async () => (await me(host))?.seatId).toBe("");
    await send(guest, "interact");
    await expect.poll(async () => (await me(guest))?.seatId).toBe(chair.id);
  } finally {
    await hostCtx.close();
    await guestCtx.close();
    await rm(shopFile(hostName), { force: true });
    await rm(userFile(hostName), { force: true });
    await rm(shopFile(guestName), { force: true });
    await rm(userFile(guestName), { force: true });
  }
});
