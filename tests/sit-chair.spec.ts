import { readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import {
  ARRIVAL_SPAWN_POINTS,
  DECOR_GRID,
  DECOR_ROOMS,
  DECORATION_CATALOG,
  PROP_ART_DROP,
  RESTAURANT_ENTRY_SPAWN,
  VIEW_ORDER,
  SHOP_ENTRY_SPAWN,
  YARD,
  YARD_COLS,
  YARD_ROWS,
  YARD_SEAT_PREFIX,
  YARD_SPAWN,
  areaOf,
  canBuildCell,
  canPlaceDecoration,
  findInteractTarget,
  getDecorationDef,
  planSit,
  propAnchor,
  rotationCount,
  seatSitLift,
  seatSpots,
  tileKey,
  type SeatSpot,
} from "@boba/shared";
import { joinAsGuest, joinAsHost, shopFile, userFile } from "./helpers";
import { TEST_SERVER_URL } from "./ports";

/**
 * Sitting on chairs (task .agents/tasks/2026-11-28-task-49-lam-chuc-nang-ngoi-ghe.md):
 * - T1: the action key sits the player on a nearby chair, movement is ignored while seated, and
 *   leave_seat stands them up in front of it.
 * - T2: only one player fits on a chair; the second is refused until the first stands up.
 * - T59 T1: shop and restaurant chairs accept sitting outside a shift, but not while one is running.
 * - T60 T1: a chair built in the yard can be sat on before and during a shift, and selling it frees the sitter.
 * - T126 T1: two players soak in one bath tub, each in its own slot; leaving is independent.
 * - T126 T2: seat capacity rules (tub has 2 slots, chair has 1) and the "full" wording for tubs.
 * - T133 T1: potion_boy sits on a chair with the sit sheet, the other player sees it, standing up restores the walk sprite.
 * - T133 T2: a character without a sit sheet keeps the walking sprite while seated.
 * - T141 T1: on an ordinary chair the sit sheet is drawn uncropped (cropHeight null).
  * - T143 T1: the sitter is lifted onto the seat top by seatSitLift while seated and returns to the floor on standing up.
  * - T144 T1: a bath tub sitter is lifted 14 px and shows more of the body (sitVisibleShare 0.75, cut line unchanged).
  * - T15 T1-T3: sitting / lying points stay on the picture of a turned piece, indoors and in the yard.
  * - T15 T4: only the furniture and built cells of the area the player is in are shown.
   * - T145 T1: the lilac sofa (sofa_lilac) is a seat: the action key sits the player on it at the seat point, leave_seat stands them up.
   */

type Venue = "shop" | "restaurant";

const SERVER = TEST_SERVER_URL;
const ADMIN_TOKEN = "test-admin-token";
const AUTH = { Authorization: `Bearer ${ADMIN_TOKEN}` };

/** Unique per test run; shops persist per username in server/data/. */
let userSeq = 0;
const uniqueUser = () => `p1-${Date.now().toString(36)}-${userSeq++}`;

type PlacedState = { id: string; kind: string; x: number; y: number; rotation: number };
type PlayerState = {
  x: number;
  y: number;
  seatId: string;
  seatSlot: number;
  heldItem: string;
  direction: string;
  teleportSeq: number;
};

/** The part of `window.__GAME__` these tests use (full shape: client/src/testHook.ts). */
type GameHook = {
  room: { roomId: string; sessionId: string };
  send(type: string, payload?: unknown): void;
  state: {
    phase: string;
    venue: string;
    players: Map<string, PlayerState>;
    decorations: Iterable<PlacedState>;
  };
  tiles(): Record<string, string>;
};

const playersSize = (page: Page) =>
  page.evaluate(() => (window as { __GAME__?: GameHook }).__GAME__?.state.players.size ?? 0);
const me = (page: Page) =>
  page.evaluate(() => {
    const g = (window as { __GAME__?: GameHook }).__GAME__;
    const p = g?.state.players.get(g.room.sessionId);
    return p
      ? {
          x: p.x,
          y: p.y,
          seatId: p.seatId,
          seatSlot: p.seatSlot,
          heldItem: p.heldItem,
          direction: p.direction,
          teleportSeq: p.teleportSeq,
        }
      : null;
  });
const roomPhase = (page: Page) =>
  page.evaluate(() => {
    const state = (window as { __GAME__?: GameHook }).__GAME__?.state;
    return { phase: state?.phase ?? "", venue: state?.venue ?? "" };
  });
const decorationsOf = (page: Page) =>
  page.evaluate(() => {
    const g = (window as { __GAME__?: GameHook }).__GAME__;
    return g ? Array.from(g.state.decorations, (d) => ({ id: d.id, kind: d.kind, x: d.x, y: d.y, rotation: d.rotation })) : [];
  });
const send = (page: Page, type: string, payload?: unknown) =>
  page.evaluate(([t, p]) => (window as { __GAME__?: GameHook }).__GAME__?.send(t, p), [type, payload] as const);
const tilesOf = (page: Page) => page.evaluate(() => (window as { __GAME__?: GameHook }).__GAME__?.tiles() ?? {});

/** Give a user money through the admin API (mirrors live into an open room). */
async function setMoney(request: APIRequestContext, name: string, money: number): Promise<void> {
  const patch = await request.patch(`${SERVER}/admin/users/${encodeURIComponent(name)}/money`, {
    headers: AUTH,
    data: { set: money },
  });
  expect(patch.status()).toBe(200);
}

/** A free spot for `kind` in `venue` (copy of guest-decorate.spec's helpers). */
function decorSpot(
  kind: string,
  others: PlacedState[],
  rotation = 0,
  ignoreId?: string,
  avoid?: { x: number; y: number },
  venue: Venue = "shop",
): { x: number; y: number } {
  const def = getDecorationDef(kind);
  expect(def, kind).toBeDefined();
  const room = DECOR_ROOMS.find((r) => r.area === venue)!;
  const area = def!.layer === "wall" ? room.wall : room.floor;
  // The server snaps positions to DECOR_GRID, so only offer grid-aligned spots (the wall box starts at y=4).
  const startX = Math.ceil(area.minX / DECOR_GRID) * DECOR_GRID;
  const startY = Math.ceil(area.minY / DECOR_GRID) * DECOR_GRID;
  for (let y = startY; y <= area.maxY; y += DECOR_GRID)
    for (let x = startX; x <= area.maxX; x += DECOR_GRID) {
      if (avoid && x === avoid.x && y === avoid.y) continue;
      if (!canPlaceDecoration(kind, x, y, others, ignoreId, rotation)) continue;
      // Only take a spot the action key actually picks over a nearby station when standing below it.
      const seat = { id: "candidate", kind, x, y, rotation } as SeatSpot;
      if (findInteractTarget({ x, y: y + 24 }, [], [], "up", [seat])?.type !== "seat") continue;
      return { x, y };
    }
  throw new Error(`no free spot for ${kind}`);
}

/** Buy a seat of `kind` (default a pink chair) at the first free spot in `venue` and return the placed decoration. */
async function placeChair(page: Page, venue: Venue = "shop", kind = "chair_pink"): Promise<PlacedState> {
  const spot = decorSpot(kind, [], 0, undefined, undefined, venue);
  await send(page, "buy_decoration", { kind, x: spot.x, y: spot.y });
  await expect.poll(async () => (await decorationsOf(page)).length).toBe(1);
  const chair = (await decorationsOf(page)).find((d) => d.kind === kind);
  expect(chair).toBeDefined();
  return chair!;
}

/** Drop the player 24 px below `at` (a seat's centre or a yard prop's anchor), facing up at it. */
async function warpNextToSeat(page: Page, at: { x: number; y: number }): Promise<void> {
  await send(page, "debug_warp", { x: at.x, y: at.y + 24 });
  await expect.poll(async () => (await me(page))?.y).toBe(at.y + 24);
  // Let the client settle after the teleport, then face up at the chair: the action key picks the chair
  // instead of a station that happens to sit in front of the default "down" facing.
  await page.waitForTimeout(150);
  await faceUp(page);
}

/**
 * Face up and make sure it sticks before an action key. The client re-sends its own `position`
 * (with its own direction, "down" after a teleport) once it has settled on the new spot, which can land
 * after a single facing message. The action key then misses the chair and may even pick a cup from a
 * station, after which the player cannot sit ("Đặt ly xuống trước rồi hẵng ngồi"). Re-face until the
 * direction is still "up" after a quiet moment.
 */
async function faceUp(page: Page): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt++) {
    await page.evaluate(() => {
      const g = (window as { __GAME__?: GameHook }).__GAME__;
      const p = g?.state.players.get(g.room.sessionId);
      if (p) g!.send("position", { x: p.x, y: p.y, direction: "up", teleportSeq: p.teleportSeq });
    });
    // The server drops a position message whose teleportSeq is stale, so give each try a short window and send again.
    const seen = await expect
      .poll(async () => (await me(page))?.direction, { timeout: 1500 })
      .toBe("up")
      .then(() => true, () => false);
    if (!seen) continue;
    await page.waitForTimeout(250);
    if ((await me(page))?.direction === "up") return;
  }
  expect((await me(page))?.direction, "the facing stays up").toBe("up");
}

/**
 * A free yard cell (canBuildCell) far from the shop door and spawns, where the point 24 px below the
 * prop's anchor is still inside the yard (the debug warp does not resolve collisions).
 */
function yardSeatCell(): { cx: number; cy: number } {
  const spawns = [YARD_SPAWN, ...ARRIVAL_SPAWN_POINTS];
  for (let cy = 0; cy < YARD_ROWS; cy++)
    for (let cx = 0; cx < YARD_COLS; cx++) {
      if (!canBuildCell(cx, cy)) continue;
      const at = propAnchor(cx, cy);
      const below = { x: at.x, y: at.y + 24 };
      if (areaOf(below) !== "yard" || below.y > YARD.y + YARD.height) continue;
      if (spawns.some((s) => Math.hypot(below.x - s.x, below.y - s.y) < 200)) continue;
      return { cx, cy };
    }
  throw new Error("no free yard cell for a chair");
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
    await faceUp(guest);
    await send(guest, "interact");
    await guest.waitForTimeout(500);
    expect((await me(guest))?.seatId).toBe("");

    // Once the host stands up, the guest can sit down.
    await send(host, "leave_seat");
    await expect.poll(async () => (await me(host))?.seatId).toBe("");
    await faceUp(guest);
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

test("T125 T2: a player sits on the new cream bed and stands up again", async ({ page, request }) => {
  const name = uniqueUser();
  try {
    await joinAsHost(page, name);
    await setMoney(request, name, 5000);
    await send(page, "debug_warp", SHOP_ENTRY_SPAWN);
    const bed = await placeChair(page, "shop", "cream_bed");

    await warpNextToSeat(page, bed);
    await send(page, "interact");
    await expect.poll(async () => (await me(page))?.seatId).toBe(bed.id);

    await send(page, "leave_seat");
    await expect.poll(async () => (await me(page))?.seatId).toBe("");
  } finally {
    await rm(shopFile(name), { force: true });
    await rm(userFile(name), { force: true });
  }
});

test("T59 T1: shop and restaurant chairs only accept sitting outside a shift", async ({ browser, request }) => {
  for (const venue of ["shop", "restaurant"] as const) {
    const name = uniqueUser();
    const context = await browser.newContext();
    const page = await context.newPage();
    try {
      await joinAsHost(page, name);
      await setMoney(request, name, 5000);
      await send(page, "debug_warp", venue === "restaurant" ? RESTAURANT_ENTRY_SPAWN : SHOP_ENTRY_SPAWN);
      const chair = await placeChair(page, venue);

      // Outside a shift the chair is a normal seat.
      await warpNextToSeat(page, chair);
      await send(page, "interact");
      await expect
        .poll(async () => (await me(page))?.seatId, { message: `${venue} chair sits before a shift` })
        .toBe(chair.id);

      // Opening a shift stands the player up; sitting on the same chair is then refused.
      await send(page, "start_shift", { venue });
      await expect
        .poll(async () => (await roomPhase(page)).phase, { message: `${venue} shift starts` })
        .toBe("playing");
      expect((await roomPhase(page)).venue).toBe(venue);
      expect((await me(page))?.seatId).toBe("");

      await warpNextToSeat(page, chair);
      await send(page, "interact");
      await page.waitForTimeout(500);
      expect((await roomPhase(page)).phase).toBe("playing");
      expect((await me(page))?.seatId, `${venue} chair stays locked during a shift`).toBe("");
    } finally {
      await context.close();
      await rm(shopFile(name), { force: true });
      await rm(userFile(name), { force: true });
    }
  }
});

test("T60 T1: a yard chair can be sat on before and during a shift, and selling it frees the sitter", async ({
  page,
  request,
}) => {
  const name = uniqueUser();
  try {
    await joinAsHost(page, name);
    await setMoney(request, name, 5000);

    const { cx, cy } = yardSeatCell();
    const key = tileKey(cx, cy, "structure");
    const seatId = `${YARD_SEAT_PREFIX}${cx},${cy}`;
    const at = propAnchor(cx, cy);

    await send(page, "build_tiles", { tool: "decor_chair_pink", x0: cx, y0: cy, x1: cx, y1: cy, rotation: 0 });
    await expect.poll(async () => (await tilesOf(page))[key]).toBe("decor_chair_pink");

    // Outside a shift the yard chair is a normal seat.
    await warpNextToSeat(page, at);
    await send(page, "interact");
    await expect.poll(async () => (await me(page))?.seatId).toBe(seatId);
    await send(page, "leave_seat");
    await expect.poll(async () => (await me(page))?.seatId).toBe("");

    // A shift moves everyone inside the shop; the yard chair still works when they walk back out.
    await send(page, "start_shift", { venue: "shop" });
    await expect.poll(async () => (await roomPhase(page)).phase).toBe("playing");
    expect((await me(page))?.seatId).toBe("");
    await warpNextToSeat(page, at);
    await send(page, "interact");
    await expect.poll(async () => (await me(page))?.seatId).toBe(seatId);

    // Selling the chair while seated frees the sitter through the tick, with the shift still running.
    await send(page, "sell_tile", { cx, cy });
    await expect.poll(async () => (await tilesOf(page))[key]).toBeUndefined();
    await expect.poll(async () => (await me(page))?.seatId).toBe("");
    expect((await roomPhase(page)).phase).toBe("playing");
  } finally {
    await rm(shopFile(name), { force: true });
    await rm(userFile(name), { force: true });
  }
});

test("T126 T1: two players soak in one bath tub, each in its own slot, and leave independently", async ({
  browser,
  request,
}) => {
  const hostName = uniqueUser();
  const guestName = uniqueUser();
  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    await joinAsHost(host, hostName);
    await setMoney(request, hostName, 5000);
    const roomId = await host.evaluate(() => (window as { __GAME__?: GameHook }).__GAME__!.room.roomId);
    expect(roomId).toBeTruthy();
    await send(host, "debug_warp", SHOP_ENTRY_SPAWN);
    const tub = await placeChair(host, "shop", "bath_tub_water");

    await joinAsGuest(guest, roomId, guestName);
    await expect.poll(() => playersSize(guest)).toBe(2);
    await warpNextToSeat(host, tub);
    await warpNextToSeat(guest, tub);

    // The host takes the first slot.
    await send(host, "interact");
    await expect.poll(async () => (await me(host))?.seatId).toBe(tub.id);
    expect((await me(host))?.seatSlot).toBe(0);

    // The guest takes the second slot, away from the host.
    await faceUp(guest);
    await send(guest, "interact");
    await expect.poll(async () => (await me(guest))?.seatId).toBe(tub.id);
    expect((await me(guest))?.seatSlot).toBe(1);
    const hostPos = (await me(host))!;
    const guestPos = (await me(guest))!;
    expect(Math.abs(hostPos.x - guestPos.x)).toBeGreaterThanOrEqual(30);

    // The host leaves; the guest stays in the tub.
    await send(host, "leave_seat");
    await expect.poll(async () => (await me(host))?.seatId).toBe("");
    await guest.waitForTimeout(300);
    expect((await me(guest))?.seatId).toBe(tub.id);

    // The guest leaves afterwards.
    await send(guest, "leave_seat");
    await expect.poll(async () => (await me(guest))?.seatId).toBe("");
  } finally {
    await hostCtx.close();
    await guestCtx.close();
    await rm(shopFile(hostName), { force: true });
    await rm(userFile(hostName), { force: true });
    await rm(shopFile(guestName), { force: true });
    await rm(userFile(guestName), { force: true });
  }
});

/** Pick a character in the first-time picker and confirm it (same flow as tests/dance.spec.ts). */
async function selectAndConfirm(page: Page, gender: "female" | "male", name: string): Promise<void> {
  await page.locator(`.gender-tab[data-gender="${gender}"]`).click();
  const option = page.locator("#char-picker .char-option", { hasText: name });
  await expect(option).toHaveCount(1);
  await option.click();
  await expect(option).toHaveAttribute("aria-checked", "true");
  await page.locator("#confirm-character-btn").click();
  await expect(page.locator("#character-step")).toBeHidden();
}

/** Texture key the scene draws for `sessionId` on this page (char-<id> walking, char-sit-<id> seated). */
const textureOf = (page: Page, sessionId: string) =>
  page.evaluate(
    (id) =>
      (window as { __GAME__?: { playerRender(s: string): { textureKey: string } | null } }).__GAME__?.playerRender(id)?.textureKey ?? null,
    sessionId,
  );

const sessionIdOf = (page: Page) =>
  page.evaluate(() => (window as { __GAME__?: GameHook }).__GAME__?.room.sessionId ?? "");

const frameOf = (page: Page, sessionId: string) =>
  page.evaluate(
    (id) => (window as { __GAME__?: { playerRender(s: string): { frame: number } | null } }).__GAME__?.playerRender(id)?.frame ?? null,
    sessionId,
  );

test("T133 T1: potion_boy sits with the sit sheet, the other player sees it, and standing up restores the walk sprite", async ({
  browser,
  request,
}) => {
  const hostName = uniqueUser();
  const guestName = uniqueUser();
  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    // Host: potion_boy (Cậu bé pha thuốc), creates the room.
    await host.goto("/?test=1");
    await host.locator("#username-input").fill(hostName);
    await host.locator("#name-form button[type=submit]").click();
    await selectAndConfirm(host, "male", "Cậu bé pha thuốc");
    await host.locator("#lobby-main").waitFor();
    await host.locator("#create-btn").click();
    await host.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
    const roomId = await host.evaluate(() => (window as { __GAME__?: GameHook }).__GAME__!.room.roomId);
    const hostId = await sessionIdOf(host);
    expect(roomId).toBeTruthy();

    await setMoney(request, hostName, 5000);
    await send(host, "debug_warp", SHOP_ENTRY_SPAWN);
    const chair = await placeChair(host);

    // Guest: default character, joins the same room.
    await joinAsGuest(guest, roomId, guestName);
    await expect.poll(() => playersSize(guest)).toBe(2);

    // 1. Standing, potion_boy draws the walking sheet.
    await warpNextToSeat(host, chair);
    await expect.poll(() => textureOf(host, hostId)).toBe("char-potion_boy");

    // 2. Sit on the chair.
    await send(host, "interact");
    await expect.poll(async () => (await me(host))?.seatId).toBe(chair.id);

    // 3. Both pages draw the sit sheet.
    await expect.poll(() => textureOf(host, hostId)).toBe("char-sit-potion_boy");
    await expect.poll(() => textureOf(guest, hostId)).toBe("char-sit-potion_boy");

    // 4. The guest samples the frame while the host sits: the sit sheet has rows 0-3 and the first row is "down".
    const seen = new Set<number>();
    for (let i = 0; i < 16; i++) {
      const frame = await frameOf(guest, hostId);
      if (frame !== null) seen.add(frame);
      await guest.waitForTimeout(250);
    }
    expect(seen.size).toBeGreaterThanOrEqual(2);
    for (const f of seen) {
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThanOrEqual(2);
    }

    // 5. Standing up clears the seat.
    await send(host, "leave_seat");
    await expect.poll(async () => (await me(host))?.seatId).toBe("");

    // 6. Both pages go back to the walking sprite.
    await expect.poll(() => textureOf(host, hostId)).toBe("char-potion_boy");
    await expect.poll(() => textureOf(guest, hostId)).toBe("char-potion_boy");
  } finally {
    await hostCtx.close();
    await guestCtx.close();
    await rm(shopFile(hostName), { force: true });
    await rm(userFile(hostName), { force: true });
    await rm(shopFile(guestName), { force: true });
    await rm(userFile(guestName), { force: true });
  }
});

test("T133 T2: a character without a sit sheet keeps the walking sprite while seated", async ({ page, request }) => {
  const name = uniqueUser();
  try {
    await joinAsHost(page, name);
    await setMoney(request, name, 5000);
    await send(page, "debug_warp", SHOP_ENTRY_SPAWN);
    const chair = await placeChair(page);
    const sessionId = await sessionIdOf(page);

    await warpNextToSeat(page, chair);
    await send(page, "interact");
    await expect.poll(async () => (await me(page))?.seatId).toBe(chair.id);

    const texture = await textureOf(page, sessionId);
    expect(texture).not.toBeNull();
    expect(texture!.startsWith("char-")).toBe(true);
    expect(texture!.includes("char-sit-")).toBe(false);
  } finally {
    await rm(shopFile(name), { force: true });
    await rm(userFile(name), { force: true });
  }
});

test("T141 T1: potion_boy on an ordinary chair draws the whole sit sheet, uncropped", async ({ page, request }) => {
  const name = uniqueUser();
  try {
    // Host: potion_boy (Cậu bé pha thuốc), creates the room.
    await page.goto("/?test=1");
    await page.locator("#username-input").fill(name);
    await page.locator("#name-form button[type=submit]").click();
    await selectAndConfirm(page, "male", "Cậu bé pha thuốc");
    await page.locator("#lobby-main").waitFor();
    await page.locator("#create-btn").click();
    await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
    const hostId = await sessionIdOf(page);

    await setMoney(request, name, 5000);
    await send(page, "debug_warp", SHOP_ENTRY_SPAWN);
    const chair = await placeChair(page);

    await warpNextToSeat(page, chair);
    await send(page, "interact");
    await expect.poll(async () => (await me(page))?.seatId).toBe(chair.id);

    // The ordinary chair shows the sit sheet with no crop (cropHeight null), now and after a moment.
    const cropOf = (sessionId: string) =>
      page.evaluate(
        (id) =>
          (window as { __GAME__?: { playerRender(s: string): { textureKey: string; cropHeight: number | null } | null } })
            .__GAME__?.playerRender(id) ?? null,
        sessionId,
      );
    await expect.poll(async () => (await cropOf(hostId))?.textureKey).toBe("char-sit-potion_boy");
    expect((await cropOf(hostId))?.cropHeight).toBeNull();
    await page.waitForTimeout(1000);
    const later = await cropOf(hostId);
    expect(later?.textureKey).toBe("char-sit-potion_boy");
    expect(later?.cropHeight).toBeNull();
  } finally {
    await rm(shopFile(name), { force: true });
    await rm(userFile(name), { force: true });
  }
});

test("T143 T1: the sitter is lifted onto the seat top while seated and drops back to the floor on standing up", async ({
  page,
  request,
}) => {
  const name = uniqueUser();
  try {
    // Host: potion_boy (Cậu bé pha thuốc), creates the room.
    await page.goto("/?test=1");
    await page.locator("#username-input").fill(name);
    await page.locator("#name-form button[type=submit]").click();
    await selectAndConfirm(page, "male", "Cậu bé pha thuốc");
    await page.locator("#lobby-main").waitFor();
    await page.locator("#create-btn").click();
    await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
    const hostId = await sessionIdOf(page);

    await setMoney(request, name, 5000);
    await send(page, "debug_warp", SHOP_ENTRY_SPAWN);
    const chair = await placeChair(page);
    const seat = seatSpots([chair])[0]!;
    const lift = seatSitLift("chair_pink");
    expect(lift).toBeGreaterThan(0);

    await warpNextToSeat(page, chair);
    await send(page, "interact");
    await expect.poll(async () => (await me(page))?.seatId).toBe(chair.id);

    // Seated: the sit sheet is drawn `lift` px above the seat point.
    const yOf = (sessionId: string) =>
      page.evaluate(
        (id) => (window as { __GAME__?: { playerRender(s: string): { y: number; textureKey: string } | null } }).__GAME__?.playerRender(id) ?? null,
        sessionId,
      );
    await expect.poll(async () => (await yOf(hostId))?.textureKey).toBe("char-sit-potion_boy");
    const seatedY = (await yOf(hostId))!.y;
    expect(seatedY).toBe(seat.sit.y - lift);

    // Standing up drops the player back to the floor, below the lifted position.
    await send(page, "leave_seat");
    await expect.poll(async () => (await me(page))?.seatId).toBe("");
    await expect.poll(async () => (await yOf(hostId))?.textureKey).toBe("char-potion_boy");
    expect((await yOf(hostId))!.y).toBeGreaterThan(seatedY);
  } finally {
    await rm(shopFile(name), { force: true });
    await rm(userFile(name), { force: true });
  }
});

test("T144 T1: a bath tub sitter is lifted 14 px and shows more of the body, the cut line stays put", async ({
  page,
  request,
}) => {
  const name = uniqueUser();
  try {
    // Host: potion_boy (Cậu bé pha thuốc), creates the room.
    await page.goto("/?test=1");
    await page.locator("#username-input").fill(name);
    await page.locator("#name-form button[type=submit]").click();
    await selectAndConfirm(page, "male", "Cậu bé pha thuốc");
    await page.locator("#lobby-main").waitFor();
    await page.locator("#create-btn").click();
    await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
    const hostId = await sessionIdOf(page);

    await setMoney(request, name, 5000);
    await send(page, "debug_warp", SHOP_ENTRY_SPAWN);
    const tub = await placeChair(page, "shop", "bath_tub_water");
    const seat = seatSpots([tub])[0]!;
    const lift = seatSitLift("bath_tub_water");
    expect(lift).toBe(14);
    expect(getDecorationDef("bath_tub_water")!.sitVisibleShare).toBe(0.75);

    await warpNextToSeat(page, tub);
    await send(page, "interact");
    await expect.poll(async () => (await me(page))?.seatId).toBe(tub.id);

    // Seated: the sit sheet is drawn `lift` px above the first slot, cropped to 39.5 px (51 - (1 - 0.75) * 46).
    const renderOf = (sessionId: string) =>
      page.evaluate(
        (id) =>
          (window as { __GAME__?: { playerRender(s: string): { y: number; textureKey: string; cropHeight: number | null } | null } })
            .__GAME__?.playerRender(id) ?? null,
        sessionId,
      );
    await expect.poll(async () => (await renderOf(hostId))?.textureKey).toBe("char-sit-potion_boy");
    const render = (await renderOf(hostId))!;
    expect(render.y).toBe(seat.slots[0]!.y - lift);
    expect(render.cropHeight).not.toBeNull();
    expect(Math.abs(render.cropHeight! - 39.5)).toBeLessThanOrEqual(0.01);
    // The old crop (0.45 share, no lift) showed 51 - 0.55 * 46 = 25.7 px of the sheet; now more is visible.
    expect(render.cropHeight!).toBeGreaterThan(51 - 0.55 * 46);
  } finally {
    await rm(shopFile(name), { force: true });
    await rm(userFile(name), { force: true });
  }
});

test("T134 T1: bat_girl sits with the sit sheet, the other player sees it, and standing up restores the walk sprite", async ({
  browser,
  request,
}) => {
  const hostName = uniqueUser();
  const guestName = uniqueUser();
  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    // Host: bat_girl (Cô bé dơi, female tab), creates the room.
    await host.goto("/?test=1");
    await host.locator("#username-input").fill(hostName);
    await host.locator("#name-form button[type=submit]").click();
    await selectAndConfirm(host, "female", "Cô bé dơi");
    await host.locator("#lobby-main").waitFor();
    await host.locator("#create-btn").click();
    await host.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
    const roomId = await host.evaluate(() => (window as { __GAME__?: GameHook }).__GAME__!.room.roomId);
    const hostId = await sessionIdOf(host);
    expect(roomId).toBeTruthy();

    await setMoney(request, hostName, 5000);
    await send(host, "debug_warp", SHOP_ENTRY_SPAWN);
    const chair = await placeChair(host);

    // Guest: default character, joins the same room.
    await joinAsGuest(guest, roomId, guestName);
    await expect.poll(() => playersSize(guest)).toBe(2);

    // 1. Standing, bat_girl draws the walking sheet.
    await warpNextToSeat(host, chair);
    await expect.poll(() => textureOf(host, hostId)).toBe("char-bat_girl");

    // 2. Sit on the chair.
    await send(host, "interact");
    await expect.poll(async () => (await me(host))?.seatId).toBe(chair.id);

    // 3. Both pages draw the sit sheet.
    await expect.poll(() => textureOf(host, hostId)).toBe("char-sit-bat_girl");
    await expect.poll(() => textureOf(guest, hostId)).toBe("char-sit-bat_girl");

    // 4. The guest samples the frame while the host sits: the sit sheet has rows 0-3 and the first row is "down".
    const seen = new Set<number>();
    for (let i = 0; i < 16; i++) {
      const frame = await frameOf(guest, hostId);
      if (frame !== null) seen.add(frame);
      await guest.waitForTimeout(250);
    }
    expect(seen.size).toBeGreaterThanOrEqual(2);
    for (const f of seen) {
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThanOrEqual(2);
    }

    // 5. Standing up clears the seat.
    await send(host, "leave_seat");
    await expect.poll(async () => (await me(host))?.seatId).toBe("");

    // 6. Both pages go back to the walking sprite.
    await expect.poll(() => textureOf(host, hostId)).toBe("char-bat_girl");
    await expect.poll(() => textureOf(guest, hostId)).toBe("char-bat_girl");
  } finally {
    await hostCtx.close();
    await guestCtx.close();
    await rm(shopFile(hostName), { force: true });
    await rm(userFile(hostName), { force: true });
    await rm(shopFile(guestName), { force: true });
    await rm(userFile(guestName), { force: true });
  }
});

test("T126 T2: a bath tub has two slots, a chair has one, and a full tub is refused", () => {
  const tub = seatSpots([{ id: "tub1", kind: "bath_tub_water", x: 300, y: 300, rotation: 0 }])[0]!;
  const chair = seatSpots([{ id: "c1", kind: "chair_pink", x: 100, y: 300, rotation: 0 }])[0]!;

  expect(tub.slots).toHaveLength(2);
  expect(tub.slots[1]!.x - tub.slots[0]!.x).toBe(44);
  expect(tub.slots[1]!.y).toBe(tub.slots[0]!.y);

  expect(chair.slots).toHaveLength(1);
  expect(chair.slots[0]).toEqual(chair.sit);

  for (const kind of ["bath_tub_empty", "bath_tub_water"]) {
    const def = getDecorationDef(kind);
    expect(def?.role, kind).toBe("seat");
    expect(def?.playerOnly, kind).toBe(true);
  }

  expect(planSit({ held: "", occupied: true, soak: true })).toEqual({ ok: false, reason: "Bồn tắm đủ người rồi" });
  expect(planSit({ held: "", occupied: true })).toEqual({ ok: false, reason: "Ghế có người ngồi rồi" });
});

test("T145 T1: the lilac sofa is a seat: the player sits on it at the seat point and stands up again", async ({
  page,
  request,
}) => {
  const name = uniqueUser();
  try {
    // Host: potion_boy (Cậu bé pha thuốc), creates the room.
    await page.goto("/?test=1");
    await page.locator("#username-input").fill(name);
    await page.locator("#name-form button[type=submit]").click();
    await selectAndConfirm(page, "male", "Cậu bé pha thuốc");
    await page.locator("#lobby-main").waitFor();
    await page.locator("#create-btn").click();
    await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);

    await setMoney(request, name, 5000);
    await send(page, "debug_warp", SHOP_ENTRY_SPAWN);
    const sofa = await placeChair(page, "shop", "sofa_lilac");
    expect(getDecorationDef("sofa_lilac")?.role).toBe("seat");
    const seat = seatSpots([sofa])[0]!;

    await warpNextToSeat(page, sofa);
    await send(page, "interact");
    await expect.poll(async () => (await me(page))?.seatId).toBe(sofa.id);
    expect((await me(page))?.seatSlot).toBe(0);
    expect((await me(page))?.y).toBe(seat.sit.y);

    await send(page, "leave_seat");
    await expect.poll(async () => (await me(page))?.seatId).toBe("");
  } finally {
    await rm(shopFile(name), { force: true });
    await rm(userFile(name), { force: true });
  }
});

// ---------------------------------------------------------------- T15: turned pieces, and hiding the other areas

/** Size of a PNG under client/public (from its header). */
function pngSize(file: string): { width: number; height: number } {
  const bytes = readFileSync(path.join("client/public", file));
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

/** World box of a piece's picture: centred on `x`, standing on `bottom`, every facing at the front picture's scale. */
function artBox(kind: string, rotation: number, x: number, bottom: number) {
  const def = getDecorationDef(kind)!;
  const scale = (def.imageHeight ?? def.height) / pngSize(def.image!).height;
  const art = pngSize(def.views && rotationCount(def) > 1 ? def.views[VIEW_ORDER[rotation]!] : def.image!);
  return { left: x - (art.width * scale) / 2, right: x + (art.width * scale) / 2, top: bottom - art.height * scale, bottom };
}
const inBox = (p: { x: number; y: number }, b: ReturnType<typeof artBox>) => p.x >= b.left && p.x <= b.right && p.y >= b.top && p.y <= b.bottom;

const drawnAt = (page: Page) =>
  page.evaluate(() => {
    const g = (window as { __GAME__?: GameHook & { playerRender(s: string): { x: number; y: number } | null } }).__GAME__!;
    const p = g.playerRender(g.room.sessionId);
    return p && { x: p.x, y: p.y };
  });

test("T15 T1: every seat's sitting points are on its picture, whichever way it faces", () => {
  const seats = DECORATION_CATALOG.filter((d) => d.role === "seat");
  expect(seats.some((d) => rotationCount(d) === 4)).toBe(true);
  const cell = { cx: 30, cy: 20 };
  const key = tileKey(cell.cx, cell.cy, "structure");
  for (const def of seats)
    for (let rotation = 0; rotation < rotationCount(def); rotation++) {
      const lift = seatSitLift(def.kind);
      const indoor = seatSpots([{ id: "s", kind: def.kind, x: 300, y: 300, rotation }])[0]!;
      const anchor = propAnchor(cell.cx, cell.cy);
      const outdoor = seatSpots([], [[key, `decor_${def.kind}`]], new Map([[key, rotation]]))[0]!;
      for (const [seat, art] of [
        [indoor, artBox(def.kind, rotation, 300, 300 + def.height / 2)],
        [outdoor, artBox(def.kind, rotation, anchor.x, anchor.y + PROP_ART_DROP)],
      ] as const)
        for (const at of seat.slots) {
          expect(inBox(at, art), `${def.kind} rotation ${rotation}`).toBe(true);
          expect(inBox({ x: at.x, y: at.y - lift }, art), `${def.kind} rotation ${rotation}, lifted`).toBe(true);
        }
    }
});

test("T15 T2: a player on a sofa turned sideways is drawn on the sofa", async ({ page, request }) => {
  const name = uniqueUser();
  try {
    await joinAsHost(page, name);
    await setMoney(request, name, 5000);
    await send(page, "debug_warp", SHOP_ENTRY_SPAWN);
    const spot = decorSpot("sofa_lilac", [], 1);
    await send(page, "buy_decoration", { kind: "sofa_lilac", ...spot, rotation: 1 });
    await expect.poll(async () => (await decorationsOf(page))[0]?.rotation).toBe(1);
    const [sofa] = await decorationsOf(page);
    await warpNextToSeat(page, sofa!);
    await send(page, "interact");
    await expect.poll(async () => (await me(page))?.seatId).toBe(sofa!.id);
    const art = artBox("sofa_lilac", 1, sofa!.x, sofa!.y + getDecorationDef("sofa_lilac")!.height / 2);
    await expect.poll(async () => inBox((await drawnAt(page))!, art)).toBe(true);
    expect(inBox((await me(page))!, art)).toBe(true);
  } finally {
    await rm(shopFile(name), { force: true });
    await rm(userFile(name), { force: true });
  }
});

test("T15 T3: a sleeper in a turned yard bed lies on its pillow", async ({ page, request }) => {
  const name = uniqueUser();
  try {
    await joinAsHost(page, name);
    await setMoney(request, name, 5000);
    const { cx, cy } = yardSeatCell();
    const key = tileKey(cx, cy, "structure");
    const anchor = propAnchor(cx, cy);
    const bedId = () =>
      page.evaluate(() => {
        const g = (window as { __GAME__?: GameHook }).__GAME__!;
        return (g.state.players.get(g.room.sessionId) as unknown as { bedId: string }).bedId;
      });
    for (const rotation of [1, 3]) {
      // Off the cell: nothing solid is built where somebody stands.
      await send(page, "debug_warp", { x: anchor.x, y: anchor.y + 120 });
      await expect.poll(async () => (await me(page))?.y).toBe(anchor.y + 120);
      await send(page, "build_tiles", { tool: "decor_bed_plaid", x0: cx, y0: cy, x1: cx, y1: cy, rotation });
      await expect.poll(async () => (await tilesOf(page))[key]).toBe("decor_bed_plaid");
      await warpNextToSeat(page, anchor);
      await send(page, "interact");
      await expect.poll(bedId).not.toBe("");
      const art = artBox("bed_plaid", rotation, anchor.x, anchor.y + PROP_ART_DROP);
      const pillow = getDecorationDef("bed_plaid")!.pillows![VIEW_ORDER[rotation]!];
      const at = { x: art.left + pillow.x * (art.right - art.left), y: art.top + pillow.y * (art.bottom - art.top) };
      await expect.poll(async () => Math.hypot((await drawnAt(page))!.x - at.x, (await drawnAt(page))!.y - at.y)).toBeLessThan(1.5);
      expect(inBox((await drawnAt(page))!, art)).toBe(true);
      await send(page, "sell_tile", { cx, cy });
      await expect.poll(bedId).toBe("");
      await expect.poll(async () => (await tilesOf(page))[key]).toBeUndefined();
    }
  } finally {
    await rm(shopFile(name), { force: true });
    await rm(userFile(name), { force: true });
  }
});

test("T15 T4: pieces of another area are not shown, and all of them are back when the player returns", async ({ page, request }) => {
  const name = uniqueUser();
  type Shown = { total: number; decor: number; tiles: number };
  const shown = () => page.evaluate(() => (window as unknown as { __GAME__: { shownObjects(): Shown } }).__GAME__.shownObjects());
  try {
    await joinAsHost(page, name);
    await setMoney(request, name, 50_000);
    // In the shop: the yard's tiles don't add anything to draw.
    await send(page, "debug_warp", SHOP_ENTRY_SPAWN);
    // The scene boots after __GAME__ exists: wait until it has drawn the shop.
    await page.waitForFunction(
      () => (window as unknown as { __GAME__: { mapFrameStats(): { area: string } | null } }).__GAME__.mapFrameStats()?.area === "shop",
    );
    await page.waitForTimeout(500);
    const emptyShop = await shown();
    const cell = yardSeatCell();
    await send(page, "build_tiles", { tool: "floor_wood", x0: cell.cx, y0: cell.cy, x1: cell.cx + 9, y1: cell.cy, rotation: 0 });
    await send(page, "build_tiles", { tool: "decor_plant", x0: cell.cx, y0: cell.cy, x1: cell.cx, y1: cell.cy, rotation: 0 });
    await expect.poll(async () => Object.keys(await tilesOf(page)).length).toBe(11);
    await page.waitForTimeout(300);
    expect(await shown()).toStrictEqual(emptyShop);

    // In the yard: its tiles are there, and furniture bought for the shop adds nothing.
    const yardAt = { x: propAnchor(cell.cx, cell.cy).x, y: propAnchor(cell.cx, cell.cy).y + 60 };
    await send(page, "debug_warp", yardAt);
    await expect.poll(async () => (await shown()).tiles).toBe(11);
    const inYard = await shown();
    const placed: PlacedState[] = [];
    for (let i = 0; i < 6; i++) {
      await send(page, "buy_decoration", { kind: "chair_pink", ...decorSpot("chair_pink", placed) });
      await expect.poll(async () => (await decorationsOf(page)).length).toBe(i + 1);
      placed.splice(0, placed.length, ...(await decorationsOf(page)));
    }
    await page.waitForTimeout(300);
    expect(await shown()).toStrictEqual(inYard);

    // Back in the shop: all of its furniture, none of the yard; and the yard is complete again afterwards.
    await send(page, "debug_warp", SHOP_ENTRY_SPAWN);
    await expect.poll(shown).toStrictEqual({ total: emptyShop.total + 6, decor: 6, tiles: 0 });
    await send(page, "debug_warp", yardAt);
    await expect.poll(shown).toStrictEqual(inYard);
  } finally {
    await rm(shopFile(name), { force: true });
    await rm(userFile(name), { force: true });
  }
});
