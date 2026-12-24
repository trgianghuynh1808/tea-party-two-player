import { createHash } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import {
  BUILD_TILE,
  BUILD_TILES,
  DECOR_ROOMS,
  WORLD_HEIGHT,
  canPlaceDecoration,
  cellRect,
  getDecorationDef,
  YARD_COLS,
  YARD_ROWS,
  buildRotationCount,
  canBuildCell,
  getBuildTile,
  normalizeTileRotation,
  tileKey,
  usernameKey,
} from "@boba/shared";
import { joinAsGuest, joinAsHost, openShopDecorate, submitPlayerName } from "./helpers";
import { TEST_SERVER_URL } from "./ports";

/**
 * Build/decorate parity (task .agents/tasks/2026-11-24-build-parity.md):
 * - T1: facing counts + clamping, and SharedShop restoring tileRotations from a save on disk
 *   (an old save without the field still loads). The save files are written exactly like SharedShop.flush
 *   (ShopStore's JSON backend under server/data/shops), then loaded back by the real server on join.
 * - T2 (two browsers): host move_tile / sell_tile through the room; guests can move/sell too, occupied targets refused.
 * - T6-T11: a drag is cancelled when the piece is sold or a shift starts, Esc / Delete in decorate mode, the build
 *   selection follows the server, refused drops say why, a second finger on a panel never buys
 *   nor interrupts a drag in the game.
 * - T12: a placed piece let go over the panel goes back to its place, on the 🗑 zone it is sold, in both modes.
 * - T3: the build panel starts with no tool picked, ⟳ badges + the ⟳ Xoay (R) button, re-click unpicks.
 */

const SERVER = TEST_SERVER_URL;
const ADMIN_TOKEN = "test-admin-token";
const AUTH = { Authorization: `Bearer ${ADMIN_TOKEN}` };

/** Unique per test run; shops persist per username in server/data/. */
let userSeq = 0;
const uniqueUser = () => `p1-${Date.now().toString(36)}-${userSeq++}`;

/** Same id ShopStore derives from a username key (users and new shops are keyed by it). */
const shopIdOf = (name: string) => `u_${createHash("sha256").update(usernameKey(name)).digest("hex").slice(0, 32)}`;
const shopFile = (name: string) => path.join("server/data/shops", `${shopIdOf(name)}.json`);
const userFile = (name: string) => path.join("server/data/users", `${shopIdOf(name)}.json`);

/** The part of `window.__GAME__` these tests use (full shape: client/src/testHook.ts). */
type GameHook = {
  send(type: string, payload?: unknown): void;
  tiles(): Record<string, string>;
  tileRotations(): Record<string, number>;
};

const tilesOf = (page: Page) => page.evaluate(() => (window as { __GAME__?: GameHook }).__GAME__?.tiles() ?? {});
const tileRotationsOf = (page: Page) =>
  page.evaluate(() => (window as { __GAME__?: GameHook }).__GAME__?.tileRotations() ?? {});
const sendTile = (page: Page, type: string, payload: Record<string, number | string>) =>
  page.evaluate(([t, p]) => (window as { __GAME__?: GameHook }).__GAME__?.send(t, p), [type, payload] as const);

/** The guest joins the host's room through its link. */
async function guestJoins(page: Page, host: Page, name: string) {
  const roomId = await host.evaluate(() => (window as { __GAME__?: { room: { roomId: string } } }).__GAME__!.room.roomId);
  expect(roomId).toBeTruthy();
  await joinAsGuest(page, roomId, name);
}

/** The first `count` yard cells (row-major from the origin) that allow building (canBuildCell). */
function buildableCells(count: number): { cx: number; cy: number }[] {
  const cells: { cx: number; cy: number }[] = [];
  for (let cy = 0; cy < YARD_ROWS && cells.length < count; cy++)
    for (let cx = 0; cx < YARD_COLS && cells.length < count; cx++) if (canBuildCell(cx, cy)) cells.push({ cx, cy });
  return cells;
}

/** Write a shop save exactly the way SharedShop.flush does (JSON files under server/data/shops). */
async function writeShopSave(name: string, save: Record<string, unknown>): Promise<void> {
  await mkdir(path.join("server/data/shops"), { recursive: true });
  await writeFile(shopFile(name), JSON.stringify(save, null, 2), "utf8");
}

// ---------------------------------------------------------------- T1: facings

test("T1: facing counts/clamping are right, and SharedShop saves + reloads tileRotations (old saves still load)", async ({
  browser,
  page,
}) => {
  // Facing counts: only furniture props with all 4 view artwork turn; one-image props and shapes can't.
  expect(buildRotationCount(getBuildTile("decor_sofa_lilac")!)).toBe(4); // views furniture
  expect(buildRotationCount(getBuildTile("decor_bed_red_2")!)).toBe(1); // one-image furniture
  expect(buildRotationCount(getBuildTile("decor_plant")!)).toBe(1); // rotation "none"
  expect(buildRotationCount(getBuildTile("pine_s")!)).toBe(1); // one-image outdoor prop
  expect(buildRotationCount(getBuildTile("floor_wood")!)).toBe(1);
  expect(buildRotationCount(getBuildTile("wall_wood")!)).toBe(1);
  expect(buildRotationCount(getBuildTile("door")!)).toBe(1);
  // normalizeTileRotation clamps untrusted input into the supported range.
  expect(normalizeTileRotation(getBuildTile("pine_s")!, 0)).toBe(0);
  expect(normalizeTileRotation(getBuildTile("pine_s")!, 1)).toBe(0);
  expect(normalizeTileRotation(getBuildTile("pine_s")!, 2)).toBe(0);
  expect(normalizeTileRotation(getBuildTile("pine_s")!, -1)).toBe(0);
  expect(normalizeTileRotation(getBuildTile("decor_sofa_lilac")!, 0)).toBe(0);
  expect(normalizeTileRotation(getBuildTile("decor_sofa_lilac")!, 1)).toBe(1);
  expect(normalizeTileRotation(getBuildTile("decor_sofa_lilac")!, 3)).toBe(3);
  expect(normalizeTileRotation(getBuildTile("decor_sofa_lilac")!, 4)).toBe(0);

  // A save on disk (written like SharedShop.flush) with a prop facing sideways: the server
  // restores the tiles and the facings when the shop's owner opens a room.
  const facingUser = uniqueUser();
  const [cellA, cellB] = buildableCells(2);
  const keyA = tileKey(cellA.cx, cellA.cy, "structure");
  const keyB = tileKey(cellB.cx, cellB.cy, "structure");
  await writeShopSave(facingUser, {
    version: 1,
    money: 300,
    decorations: [],
    tiles: { [keyA]: "decor_sofa_lilac", [keyB]: "bench" },
    tileRotations: { [keyA]: 1 },
  });
  await joinAsHost(page, facingUser);
  await expect.poll(async () => (await tilesOf(page))[keyA]).toBe("decor_sofa_lilac");
  const facings = await tileRotationsOf(page);
  expect(facings[keyA]).toBe(1); // restored from the save
  expect(facings[keyB]).toBeUndefined(); // a prop without a facing entry keeps the default

  // An old save without the tileRotations field still loads: its props just keep facing front.
  const oldCtx = await browser.newContext();
  const oldUser = uniqueUser();
  try {
    const oldPage = await oldCtx.newPage();
    await writeShopSave(oldUser, {
      version: 1,
      money: 300,
      decorations: [],
      tiles: { [keyB]: "bench" },
    });
    await joinAsHost(oldPage, oldUser);
    await expect.poll(async () => (await tilesOf(oldPage))[keyB]).toBe("bench");
    expect((await tileRotationsOf(oldPage))[keyB]).toBeUndefined();
  } finally {
    await oldCtx.close();
  }

  // Clean up this test's saves and user records.
  await rm(shopFile(facingUser), { force: true });
  await rm(userFile(facingUser), { force: true });
  await rm(shopFile(oldUser), { force: true });
  await rm(userFile(oldUser), { force: true });
});

// ---------------------------------------------------------------- T2: move / sell through the room (2 browsers)

test("T2: host and guest move_tile with facing, sell_tile refunds 50%, occupied targets are refused", async ({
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
    // The host opens a room; the guest joins it through the invite link.
    await joinAsHost(host, hostName);
    await guestJoins(guest, host, guestName);

    // Wallets start at $0: give the host money through the admin API (mirrors live into the room).
    const patch = await request.patch(`${SERVER}/admin/users/${encodeURIComponent(hostName)}/money`, {
      headers: AUTH,
      data: { set: 500 },
    });
    expect(patch.status()).toBe(200);

    // Two sofa props: A facing sideways (rotation 1), B facing front on another cell.
    const [a, b, c] = buildableCells(3);
    const keyA = tileKey(a.cx, a.cy, "structure");
    const keyB = tileKey(b.cx, b.cy, "structure");
    const keyC = tileKey(c.cx, c.cy, "structure");
    await sendTile(host, "build_tiles", { tool: "decor_sofa_lilac", x0: a.cx, y0: a.cy, x1: a.cx, y1: a.cy, rotation: 1 });
    await sendTile(host, "build_tiles", { tool: "decor_sofa_lilac", x0: b.cx, y0: b.cy, x1: b.cx, y1: b.cy, rotation: 0 });
    await expect.poll(async () => (await tilesOf(host))[keyA]).toBe("decor_sofa_lilac");
    await expect.poll(async () => (await tileRotationsOf(host))[keyA]).toBe(1);
    await expect.poll(async () => (await tilesOf(host))[keyB]).toBe("decor_sofa_lilac");
    await expect.poll(async () => (await tileRotationsOf(host))[keyB]).toBe(0);
    const moneyOf = (page: Page) =>
      page.evaluate(() => {
        const g = (window as { __GAME__?: { room: { sessionId: string }; state: { players: Map<string, { money: number }> } } }).__GAME__;
        return g?.state.players.get(g.room.sessionId)?.money ?? -1;
      });
    await expect.poll(() => moneyOf(host)).toBe(180); // 500 - 2 x $160

    // The host moves A to the empty cell C: the facing follows the prop, the old cell is empty.
    await sendTile(host, "move_tile", { cx: a.cx, cy: a.cy, toCx: c.cx, toCy: c.cy });
    await expect.poll(async () => (await tilesOf(host))[keyC]).toBe("decor_sofa_lilac");
    await expect.poll(async () => (await tileRotationsOf(host))[keyC]).toBe(1);
    const tiles = await tilesOf(host);
    expect(tiles[keyA]).toBeUndefined();
    expect((await tileRotationsOf(host))[keyA]).toBeUndefined();

    // Guests may move placed props too: the guest moves the sofa from C back to the now-empty A.
    await sendTile(guest, "move_tile", { cx: c.cx, cy: c.cy, toCx: a.cx, toCy: a.cy });
    await expect.poll(async () => (await tilesOf(guest))[keyA]).toBe("decor_sofa_lilac");
    expect((await tilesOf(guest))[keyC]).toBeUndefined();
    await expect.poll(async () => (await tilesOf(host))[keyA]).toBe("decor_sofa_lilac");
    expect((await tileRotationsOf(host))[keyA]).toBe(1); // the facing follows the prop
    expect((await tilesOf(host))[keyC]).toBeUndefined();

    // Moving onto an occupied cell is refused: B stays where it is, the sofa stays on A.
    await sendTile(host, "move_tile", { cx: b.cx, cy: b.cy, toCx: a.cx, toCy: a.cy });
    await host.waitForTimeout(700);
    const refused = await tilesOf(host);
    expect(refused[keyB]).toBe("decor_sofa_lilac");
    expect(refused[keyA]).toBe("decor_sofa_lilac");
    expect((await tileRotationsOf(host))[keyB]).toBe(0);

    // A guest may sell too: the sofa on A disappears and the 50% refund goes to the host's wallet.
    await sendTile(guest, "sell_tile", { cx: a.cx, cy: a.cy });
    await expect.poll(async () => (await tilesOf(host))[keyA]).toBeUndefined();
    await expect.poll(() => moneyOf(host)).toBe(260); // 180 + $160 x 50%
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

// ---------------------------------------------------------------- T3: the build panel

test("T3: the build panel starts with no tool picked, rotatable cards carry the ⟳ badge, and re-clicking a tool unpicks it", async ({
  page,
}) => {
  await joinAsHost(page, uniqueUser());
  await expect(page.locator("#build-btn")).toBeEnabled(); // players start in the yard
  await page.locator("#build-btn").click();
  await page.locator("#build-panel .build-item").first().waitFor();

  // No tool is picked to start with.
  expect(await page.locator("#build-panel .build-item.selected").count()).toBe(0);

  // The shared ⟳ Xoay (R) button is there.
  await expect(page.locator("#build-panel .rotate-btn")).toHaveText("⟳ Xoay (R)");

  // Every tool card carries the ⟳ badge exactly when it can be turned (plus the eraser, which can't).
  const domItems = await page.evaluate(() =>
    [...document.querySelectorAll("#build-panel .build-item")].map((el) => ({
      label: el.querySelector(".name")?.textContent ?? "",
      badge: el.querySelector(".rotate-badge")?.textContent ?? "",
    })),
  );
  const expected = [
    ...BUILD_TILES.filter((def) => !def.retired).map((def) => ({ label: def.label, badge: buildRotationCount(def) > 1 ? "⟳" : "" })),
    { label: "Tẩy (kéo để dỡ)", badge: "" },
  ];
  const key = (item: { label: string; badge: string }) => `${item.label}\u0000${item.badge}`;
  expect(domItems.map(key).sort()).toStrictEqual(expected.map(key).sort());

  // Picking a tool selects it; pressing the same tool again unpicks it.
  const floor = page.locator("#build-panel .build-item", { hasText: "Sàn gỗ" });
  await floor.click();
  await expect(floor).toHaveClass(/selected/);
  expect(await page.locator("#build-panel .build-item.selected").count()).toBe(1);
  await floor.click();
  await expect(floor).not.toHaveClass(/selected/);
  expect(await page.locator("#build-panel .build-item.selected").count()).toBe(0);
});

// ---------------------------------------------------------------- T4/T5: drag furniture out of the build panel

const worldCenterOf = (cx: number, cy: number) => ({ x: cellRect(cx, cy).left + BUILD_TILE / 2, y: cellRect(cx, cy).top + BUILD_TILE / 2 });

/** Walk next to the cell so the camera shows it, then return the page point of its centre once the camera stands still. */
async function screenPointOfCell(page: Page, cx: number, cy: number) {
  const c = worldCenterOf(cx, cy);
  await sendTile(page, "debug_warp", { x: c.x + 120, y: c.y + 80 });
  const point = () =>
    page.evaluate(
      ([x, y]) => (window as { __GAME__?: { worldToScreen(x: number, y: number): { x: number; y: number } | null } }).__GAME__?.worldToScreen(x, y) ?? null,
      [c.x, c.y] as const,
    );
  let last = await point();
  await expect
    .poll(
      async () => {
        const before = last;
        last = await point();
        const canvas = (await page.locator("#game canvas").boundingBox())!;
        const shown = !!last && last.x > canvas.x && last.x < canvas.x + canvas.width && last.y > canvas.y && last.y < canvas.y + canvas.height;
        return shown && !!before && Math.hypot(last!.x - before.x, last!.y - before.y) < 0.5;
      },
      { message: "camera still, with the cell in view", timeout: 15_000, intervals: [250] },
    )
    .toBe(true);
  return last;
}

/** Press a furniture card of the build panel and drag it with the real mouse onto a page point. */
async function dragCardTo(page: Page, tool: string, to: { x: number; y: number }) {
  const card = page.locator(`#build-panel button[data-tool="${tool}"]`);
  await card.scrollIntoViewIfNeeded();
  const box = (await card.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
}

const moneyOfPage = (page: Page) =>
  page.evaluate(() => {
    const g = (window as { __GAME__?: { room: { sessionId: string; state: { players: Map<string, { money: number }> } } } }).__GAME__!;
    return g.room.state.players.get(g.room.sessionId)?.money ?? 0;
  });

test("T4: in the yard, dragging a furniture card from the build panel onto an empty cell buys it with no tool picked", async ({ page, request }) => {
  const user = uniqueUser();
  try {
    await joinAsHost(page, user);
    const patch = await request.patch(`${SERVER}/admin/users/${encodeURIComponent(user)}/money`, { headers: AUTH, data: { set: 500 } });
    expect(patch.status()).toBe(200);
    await expect.poll(() => moneyOfPage(page)).toBe(500);
    await page.locator("#build-btn").click();
    await expect(page.locator("#build-panel")).toBeVisible();
    await expect(page.locator("#build-panel .build-item.selected")).toHaveCount(0);

    const [{ cx, cy }] = buildableCells(1);
    const key = tileKey(cx, cy, "structure");
    const point = await screenPointOfCell(page, cx, cy);
    expect(point).not.toBeNull();
    await dragCardTo(page, "decor_plant", point!);
    await expect.poll(async () => (await tilesOf(page))[key]).toBe("decor_plant");
    expect(await moneyOfPage(page)).toBeLessThan(500);
    await expect(page.locator("#build-panel .build-item.selected")).toHaveCount(0);

    // Dropped outside the yard grid / on the panel: nothing is bought.
    const before = Object.keys(await tilesOf(page)).length;
    const box = (await page.locator("#build-panel").boundingBox())!;
    await dragCardTo(page, "decor_plant", { x: box.x + 5, y: box.y + 5 });
    await page.waitForTimeout(500);
    expect(Object.keys(await tilesOf(page)).length).toBe(before);
  } finally {
    await rm(shopFile(user), { force: true });
    await rm(userFile(user), { force: true });
  }
});

test("T5: a guest dragging furniture can fill an empty cell with their own money but not replace the host's piece", async ({ browser, request }) => {
  const hostName = uniqueUser();
  const guestName = uniqueUser();
  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    await joinAsHost(host, hostName);
    const [a, b] = buildableCells(2);
    const keyA = tileKey(a.cx, a.cy, "structure");
    const keyB = tileKey(b.cx, b.cy, "structure");
    await sendTile(host, "build_tiles", { tool: "decor_plant", x0: a.cx, y0: a.cy, x1: a.cx, y1: a.cy, rotation: 0 });
    // The host's wallet is $0 here, so the piece comes from a patched wallet: give money first if the build was refused.
    if (!(await tilesOf(host))[keyA]) {
      await request.patch(`${SERVER}/admin/users/${encodeURIComponent(hostName)}/money`, { headers: AUTH, data: { set: 500 } });
      await expect.poll(() => moneyOfPage(host)).toBe(500);
      await sendTile(host, "build_tiles", { tool: "decor_plant", x0: a.cx, y0: a.cy, x1: a.cx, y1: a.cy, rotation: 0 });
    }
    await expect.poll(async () => (await tilesOf(host))[keyA]).toBe("decor_plant");

    await guestJoins(guest, host, guestName);
    await expect.poll(async () => Object.keys(await tilesOf(guest)).length).toBeGreaterThan(0);
    const patch = await request.patch(`${SERVER}/admin/users/${encodeURIComponent(guestName)}/money`, { headers: AUTH, data: { set: 500 } });
    expect(patch.status()).toBe(200);
    await expect.poll(() => moneyOfPage(guest)).toBe(500);
    await guest.locator("#build-btn").click();
    await expect(guest.locator("#build-panel")).toBeVisible();

    // Onto the host's piece: refused, nothing changes and nothing is charged.
    const pointA = await screenPointOfCell(guest, a.cx, a.cy);
    await dragCardTo(guest, "decor_bed_red_2", pointA!);
    await guest.waitForTimeout(800);
    expect((await tilesOf(guest))[keyA]).toBe("decor_plant");
    expect(await moneyOfPage(guest)).toBe(500);

    // Onto an empty cell: placed and paid from the guest's own wallet.
    const pointB = await screenPointOfCell(guest, b.cx, b.cy);
    await dragCardTo(guest, "decor_bed_red_2", pointB!);
    await expect.poll(async () => (await tilesOf(host))[keyB]).toBe("decor_bed_red_2");
    expect(await moneyOfPage(guest)).toBeLessThan(500);
  } finally {
    await hostCtx.close();
    await guestCtx.close();
    for (const n of [hostName, guestName]) {
      await rm(shopFile(n), { force: true });
      await rm(userFile(n), { force: true });
    }
  }
});

test("pet house T2: a pet_house in the yard has a cat (source tile) that sleeps when nobody is near and wakes", async ({ page, request }) => {
  const user = uniqueUser();
  type Pet = { kind: string; homeX: number; homeY: number; x: number; y: number; mode: string; source: string };
  const petsOf = () => page.evaluate(() => (window as { __GAME__?: { pets(): Pet[] } }).__GAME__?.pets() ?? []);
  // No longer sold: it comes from an older save.
  const [{ cx, cy }] = buildableCells(1);
  const key = tileKey(cx, cy, "structure");
  try {
    await writeShopSave(user, { version: 1, money: 0, decorations: [], tiles: { [key]: "decor_pet_house" } });
    await page.goto("/?test=1&petSleepSeconds=2");
    await submitPlayerName(page, user);
    await page.locator("#create-btn").click();
    await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
    const patch = await request.patch(`${SERVER}/admin/users/${encodeURIComponent(user)}/money`, { headers: AUTH, data: { set: 5000 } });
    expect(patch.status()).toBe(200);
    await expect.poll(() => moneyOfPage(page)).toBe(5000);
    await sendTile(page, "debug_warp", { x: worldCenterOf(cx, cy).x, y: worldCenterOf(cx, cy).y + 50 });
    await expect.poll(async () => (await tilesOf(page))[key]).toBe("decor_pet_house");

    // Player right next to it: roaming.
    await expect.poll(async () => (await petsOf())[0]?.mode).toBe("roam");
    expect((await petsOf())[0]).toMatchObject({ kind: "pet_house", source: "tile" });

    // Far away (> 150 px): the cat goes to bed in front of the cage.
    const c = worldCenterOf(cx, cy);
    await sendTile(page, "debug_warp", { x: c.x + 600, y: c.y });
    await expect.poll(async () => (await petsOf())[0]?.mode, { timeout: 20_000 }).toBe("sleep");
    const [asleep] = await petsOf();
    expect(Math.abs(asleep.x - asleep.homeX)).toBeLessThanOrEqual(3);
    expect(asleep.y).toBeGreaterThan(asleep.homeY + 10);

    // Close (< 90 px): it wakes up.
    await sendTile(page, "debug_warp", { x: asleep.x, y: asleep.y + 40 });
    await expect.poll(async () => (await petsOf())[0]?.mode).not.toBe("sleep");
  } finally {
    await rm(shopFile(user), { force: true });
    await rm(userFile(user), { force: true });
  }
});

// ---------------------------------------------------------------- T6-T10: interrupted drags, keys, refusals, two fingers

type Point = { x: number; y: number };
type DragHook = {
  room: {
    send(type: string, payload?: unknown): void;
    onMessage(type: string, callback: (message: { reason: string }) => void): unknown;
    state: { phase: string; decorations: Iterable<{ id: string; kind: string; x: number; y: number }> };
  };
  lights(): Point[];
  worldToScreen(x: number, y: number): Point | null;
};
type DragWindow = { __GAME__?: DragHook; __sent?: { type: string; payload: unknown }[]; __refused?: string[] };

/** Lamps, because `__GAME__.lights()` tells where a lamp is drawn (not only where the server has it). */
const LAMP = "lamp";

/** Record what this page sends (except positions) and the refusals it is told about (shown as a toast). */
const record = (page: Page) =>
  page.evaluate(() => {
    const w = window as DragWindow;
    const { room } = w.__GAME__!;
    w.__sent = [];
    w.__refused = [];
    const send = room.send.bind(room);
    room.send = (type, payload) => {
      if (type !== "position") w.__sent!.push({ type, payload });
      send(type, payload);
    };
    room.onMessage("interact_failed", ({ reason }) => w.__refused!.push(reason));
  });
const sentTypes = (page: Page) => page.evaluate(() => (window as DragWindow).__sent!.map((m) => m.type));
const lastSent = (page: Page) => page.evaluate(() => (window as DragWindow).__sent!.at(-1));
const refusals = (page: Page) => page.evaluate(() => (window as DragWindow).__refused!);
const decorationsOf = (page: Page) =>
  page.evaluate(() => Array.from((window as DragWindow).__GAME__!.room.state.decorations, ({ id, kind, x, y }) => ({ id, kind, x, y })));
/** Where the first lamp of the room is drawn (glows keep the order of the decorations). */
const drawnLamp = (page: Page) =>
  page.evaluate(() => (window as DragWindow).__GAME__!.lights().map(({ x, y }) => ({ x, y }))[0] as Point | undefined);
const toScreen = async (page: Page, at: Point) =>
  (await page.evaluate(([x, y]) => (window as DragWindow).__GAME__!.worldToScreen(x, y), [at.x, at.y] as const))!;

/** `count` spots of the tea-shop floor, well apart, where a lamp fits. */
function lampSpots(count: number): Point[] {
  const { floor } = DECOR_ROOMS[0];
  const spots: Point[] = [];
  for (let y = floor.minY + 80; y <= floor.maxY - 60; y += 20)
    for (let x = floor.minX + 60; x <= floor.maxX - 60; x += 20) {
      if (spots.length === count) return spots;
      if (spots.some((s) => Math.hypot(s.x - x, s.y - y) < 120)) continue;
      const fits = [-10, 0, 10].every((dx) => [-10, 0, 10].every((dy) => canPlaceDecoration(LAMP, x + dx, y + dy, [])));
      if (fits) spots.push({ x, y });
    }
  throw new Error("not enough free floor");
}

/** Press at a world point and drag to another one, keeping the button down. */
async function pressAndDrag(page: Page, from: Point, to: Point) {
  const a = await toScreen(page, from);
  const b = await toScreen(page, to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await page.waitForTimeout(100);
}

const removeSaves = async (...names: string[]) => {
  for (const name of names) {
    await rm(shopFile(name), { force: true });
    await rm(userFile(name), { force: true });
  }
};
const shopSave = (extra: Record<string, unknown>) => ({ version: 1, money: 1000, decorations: [], ...extra });

test("T6: a decorate drag ends cleanly when the other player sells the piece or a shift starts", async ({ browser }) => {
  const hostName = uniqueUser();
  const guestName = uniqueUser();
  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    const [a, b, free, free2] = lampSpots(4);
    await writeShopSave(hostName, shopSave({ decorations: [a, b].map((s) => ({ kind: LAMP, ...s, rotation: 0 })) }));
    await joinAsHost(host, hostName);
    await guestJoins(guest, host, guestName);
    await openShopDecorate(host);
    await record(host);
    const [lampA] = await decorationsOf(host);
    expect(lampA).toMatchObject(a);

    // The guest sells the piece the host is holding: the drop does nothing.
    await pressAndDrag(host, a, free);
    await sendTile(guest, "sell_decoration", { id: lampA.id });
    await expect.poll(async () => (await decorationsOf(host)).length).toBe(1);
    await host.mouse.up();
    await host.waitForTimeout(200);
    expect(await sentTypes(host)).toStrictEqual([]);

    // The next drag works as usual.
    await expect.poll(() => host.evaluate(() => (window as DragWindow).__GAME__!.lights().length)).toBe(1);
    const home = (await drawnLamp(host))!;
    await pressAndDrag(host, b, free);
    await host.mouse.up();
    await expect.poll(async () => (await decorationsOf(host))[0]).toMatchObject(free);
    expect(await sentTypes(host)).toStrictEqual(["move_decoration"]);
    const placed = { x: home.x + free.x - b.x, y: home.y + free.y - b.y };
    await expect.poll(() => drawnLamp(host)).toStrictEqual(placed);

    // A shift starts while the host holds the piece: it is drawn back where the server has it.
    await pressAndDrag(host, free, free2);
    expect((await drawnLamp(host))!.x).not.toBe(placed.x);
    await sendTile(guest, "start_shift", { venue: "shop" });
    await expect(host.locator("#decor-panel")).toBeHidden();
    await expect.poll(() => drawnLamp(host)).toStrictEqual(placed);
    await host.mouse.up();
    await host.waitForTimeout(200);
    expect(await sentTypes(host)).toStrictEqual(["move_decoration"]);
    expect(await drawnLamp(host)).toStrictEqual(placed);
  } finally {
    await hostCtx.close();
    await guestCtx.close();
    await removeSaves(hostName, guestName);
  }
});

test("T7: in decorate mode Esc cancels a drag and deselects, Delete sells the selected piece", async ({ page }) => {
  const user = uniqueUser();
  try {
    const [a, free] = lampSpots(2);
    await writeShopSave(user, shopSave({ decorations: [{ kind: LAMP, ...a, rotation: 0 }] }));
    await joinAsHost(page, user);
    await openShopDecorate(page);
    await record(page);
    const home = (await drawnLamp(page))!;

    // Esc during a drag: back in place, nothing sent, and nothing left selected for Delete.
    await pressAndDrag(page, a, free);
    await page.keyboard.press("Escape");
    await expect.poll(() => drawnLamp(page)).toStrictEqual(home);
    await page.mouse.up();
    await page.keyboard.press("Delete");

    // Esc while dragging a new piece in: nothing is bought.
    const card = page.locator("#decor-panel .decor-item", { hasText: getDecorationDef(LAMP)!.label }).first();
    await page.evaluate(() => document.querySelectorAll<HTMLDetailsElement>("#decor-panel details.decor-section").forEach((s) => (s.open = true)));
    await card.scrollIntoViewIfNeeded();
    const box = (await card.boundingBox())!;
    const to = await toScreen(page, free);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await page.waitForTimeout(300);
    expect(await sentTypes(page)).toStrictEqual([]);

    // Selected with a click: Delete sells it.
    const at = await toScreen(page, a);
    await page.mouse.click(at.x, at.y, { delay: 60 });
    await page.waitForTimeout(100);
    await page.keyboard.press("Delete");
    await expect.poll(async () => (await decorationsOf(page)).length).toBe(0);
    expect(await sentTypes(page)).toStrictEqual(["sell_decoration"]);
  } finally {
    await removeSaves(user);
  }
});

test("T8: the build selection is dropped when the other player sells the prop and goes back when a move is refused", async ({ browser }) => {
  const hostName = uniqueUser();
  const guestName = uniqueUser();
  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    const a = { cx: 30, cy: 20 };
    const b = { cx: 32, cy: 20 };
    const target = { cx: 34, cy: 20 };
    const keyOf = (c: { cx: number; cy: number }) => tileKey(c.cx, c.cy, "structure");
    const center = (c: { cx: number; cy: number }) => worldCenterOf(c.cx, c.cy);
    await writeShopSave(hostName, shopSave({ tiles: { [keyOf(a)]: "crate", [keyOf(b)]: "crate" } }));
    await joinAsHost(host, hostName);
    await guestJoins(guest, host, guestName);
    await screenPointOfCell(host, b.cx, b.cy);
    await host.locator("#build-btn").click();
    await expect(host.locator("#build-panel")).toBeVisible();
    await record(host);

    // Selected, then sold by the guest: Delete has nothing left to sell.
    const atA = await toScreen(host, center(a));
    await host.mouse.click(atA.x, atA.y, { delay: 60 });
    await sendTile(guest, "sell_tile", a);
    await expect.poll(async () => (await tilesOf(host))[keyOf(a)]).toBeUndefined();
    await host.waitForTimeout(100);
    await host.keyboard.press("Delete");
    expect(await sentTypes(host)).toStrictEqual([]);

    // Moved onto the guest's feet: refused, the selection is back on the prop's real cell.
    await sendTile(guest, "debug_warp", center(target));
    await host.waitForTimeout(500);
    await pressAndDrag(host, center(b), center(target));
    await host.mouse.up();
    await expect.poll(() => refusals(host)).toStrictEqual(["Có người đứng trên ô đó"]);
    await host.waitForTimeout(800);
    await host.keyboard.press("Delete");
    expect(await lastSent(host)).toStrictEqual({ type: "sell_tile", payload: b });
    await expect.poll(async () => (await tilesOf(host))[keyOf(b)]).toBeUndefined();
  } finally {
    await hostCtx.close();
    await guestCtx.close();
    await removeSaves(hostName, guestName);
  }
});

test("T9: a drop onto another piece is refused with a message in both modes, and the old piece stays", async ({ page }) => {
  const user = uniqueUser();
  try {
    const a = { cx: 30, cy: 20 };
    const b = { cx: 32, cy: 20 };
    const keyA = tileKey(a.cx, a.cy, "structure");
    const keyB = tileKey(b.cx, b.cy, "structure");
    const [lampA, lampB] = lampSpots(2);
    await writeShopSave(
      user,
      shopSave({ tiles: { [keyA]: "crate", [keyB]: "bench" }, decorations: [lampA, lampB].map((s) => ({ kind: LAMP, ...s, rotation: 0 })) }),
    );
    await joinAsHost(page, user);
    await record(page);
    const money = await moneyOfPage(page);

    // Build: a furniture card, then a placed prop.
    const point = (await screenPointOfCell(page, a.cx, a.cy))!;
    await page.locator("#build-btn").click();
    await dragCardTo(page, "decor_plant", point);
    await expect.poll(async () => (await refusals(page)).length).toBe(1);
    await pressAndDrag(page, worldCenterOf(b.cx, b.cy), worldCenterOf(a.cx, a.cy));
    await page.mouse.up();
    await expect.poll(async () => (await refusals(page)).length).toBe(2);
    for (const reason of await refusals(page)) expect(reason).toMatch(/đã có đồ/);
    expect(await tilesOf(page)).toStrictEqual({ [keyA]: "crate", [keyB]: "bench" });
    await page.locator("#build-btn").click();

    // Decorate: a placed piece onto another one.
    await openShopDecorate(page);
    const before = await decorationsOf(page);
    const home = (await drawnLamp(page))!;
    await pressAndDrag(page, lampA, lampB);
    await page.mouse.up();
    await expect.poll(async () => (await refusals(page)).length).toBe(3);
    expect((await refusals(page))[2]).toMatch(/Không đặt được/);
    expect(await decorationsOf(page)).toStrictEqual(before);
    await expect.poll(() => drawnLamp(page)).toStrictEqual(home);
    expect(await moneyOfPage(page)).toBe(money);
  } finally {
    await removeSaves(user);
  }
});

test("T10: with two fingers on a panel only the first one drags, and nothing is bought by the second", async ({ page }) => {
  const user = uniqueUser();
  /** Finger 11 presses card `first`, finger 12 presses `second` and lets go over the game, then finger 11 lets go off the canvas or on it. */
  const twoFingers = (first: string, second: string, over: Point, firstDrops: boolean) =>
    page.evaluate(
      ([firstSel, secondSel, at, drops]) => {
        const fire = (target: EventTarget, type: string, pointerId: number, x: number, y: number) =>
          target.dispatchEvent(new PointerEvent(type, { pointerId, pointerType: "touch", clientX: x, clientY: y, bubbles: true, cancelable: true }));
        fire(document.querySelector(firstSel)!, "pointerdown", 11, 0, 0);
        fire(document.querySelector(secondSel)!, "pointerdown", 12, 0, 0);
        for (const type of ["pointermove", "pointerup"]) fire(document.body, type, 12, at.x, at.y);
        const end = drops ? at : { x: -50, y: -50 };
        for (const type of ["pointermove", "pointerup"]) fire(document.body, type, 11, end.x, end.y);
      },
      [first, second, over, firstDrops] as const,
    );
  try {
    await writeShopSave(user, shopSave({ money: 5000 }));
    await joinAsHost(page, user);
    await record(page);

    // Build panel.
    const cell = { cx: 30, cy: 20 };
    const point = (await screenPointOfCell(page, cell.cx, cell.cy))!;
    await page.locator("#build-btn").click();
    const plant = '#build-panel [data-tool="decor_plant"]';
    const lamp = '#build-panel [data-tool="decor_lamp"]';
    await twoFingers(plant, lamp, point, false);
    await page.waitForTimeout(300);
    expect(await sentTypes(page)).not.toContain("build_tiles");
    await twoFingers(plant, lamp, point, true);
    await expect.poll(async () => (await tilesOf(page))[tileKey(cell.cx, cell.cy, "structure")]).toBe("decor_plant");
    expect((await sentTypes(page)).filter((t) => t === "build_tiles")).toHaveLength(1);
    await page.locator("#build-btn").click();

    // Decorate panel.
    await openShopDecorate(page);
    const [spot] = lampSpots(1);
    const drop = await toScreen(page, spot);
    await page.evaluate(
      (labels) => {
        for (const el of document.querySelectorAll<HTMLElement>("#decor-panel .decor-item")) {
          const i = labels.indexOf(el.querySelector(".name")?.textContent ?? "");
          if (i >= 0) el.id = `t10-card-${i}`;
        }
      },
      ["plant", LAMP].map((kind) => getDecorationDef(kind)!.label),
    );
    await twoFingers("#t10-card-0", "#t10-card-1", drop, false);
    await page.waitForTimeout(300);
    expect(await sentTypes(page)).not.toContain("buy_decoration");
    await twoFingers("#t10-card-0", "#t10-card-1", drop, true);
    await expect.poll(async () => (await decorationsOf(page)).map((d) => d.kind)).toStrictEqual(["plant"]);
    expect((await sentTypes(page)).filter((t) => t === "buy_decoration")).toHaveLength(1);
  } finally {
    await removeSaves(user);
  }
});

test("T11: a second finger on the panel neither interrupts a drag in the game nor buys anything, in both modes", async ({ page }) => {
  const user = uniqueUser();
  /** Another finger presses a card, drags it over `over` and lets go there. */
  const secondFinger = (card: string, over: Point) =>
    page.evaluate(
      ([selector, at]) => {
        const fire = (target: EventTarget, type: string, x: number, y: number) =>
          target.dispatchEvent(new PointerEvent(type, { pointerId: 12, pointerType: "touch", clientX: x, clientY: y, bubbles: true, cancelable: true }));
        const el = document.querySelector<HTMLElement>(selector)!;
        fire(el, "pointerdown", 0, 0);
        for (const type of ["pointermove", "pointerup"]) fire(document.body, type, at.x, at.y);
        el.click();
      },
      [card, over] as const,
    );
  try {
    const a = { cx: 30, cy: 20 };
    const b = { cx: 32, cy: 20 };
    const free = { cx: 31, cy: 21 };
    const keyOf = (c: { cx: number; cy: number }) => tileKey(c.cx, c.cy, "structure");
    const center = (c: { cx: number; cy: number }) => worldCenterOf(c.cx, c.cy);
    const [lampA, lampB, lampFree] = lampSpots(3);
    await writeShopSave(user, shopSave({ money: 5000, tiles: { [keyOf(a)]: "crate" }, decorations: [{ kind: LAMP, ...lampA, rotation: 0 }] }));
    await joinAsHost(page, user);
    const money = await moneyOfPage(page);

    // Build: a placed prop is being dragged; the other finger tries a furniture card, then a material.
    const freeAt = (await screenPointOfCell(page, free.cx, free.cy))!;
    await record(page); // after the debug warp of screenPointOfCell
    await page.locator("#build-btn").click();
    const plant = '#build-panel [data-tool="decor_plant"]';
    const floor = '#build-panel [data-tool="floor_wood"]';
    const otherFloor = '#build-panel [data-tool="floor_stone"]';
    await pressAndDrag(page, center(a), center(b));
    await secondFinger(plant, freeAt);
    await secondFinger(floor, freeAt);
    await expect(page.locator(floor)).not.toHaveClass(/selected/);
    await page.mouse.up();
    await expect.poll(() => tilesOf(page)).toStrictEqual({ [keyOf(b)]: "crate" });
    await page.waitForTimeout(300);
    expect(await sentTypes(page)).toStrictEqual(["move_tile"]);
    expect(await moneyOfPage(page)).toBe(money);

    // Let go over the panel: the drag is over, nothing moved, and the panel works again.
    await pressAndDrag(page, center(b), center(a));
    const box = (await page.locator("#build-panel").boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + 10, { steps: 4 });
    await page.mouse.up();
    expect(await sentTypes(page)).toStrictEqual(["move_tile"]);

    // Build: a floor is being painted.
    await page.locator(floor).click();
    await expect(page.locator(floor)).toHaveClass(/selected/);
    await pressAndDrag(page, center(a), center(free));
    await secondFinger(plant, freeAt);
    await secondFinger(otherFloor, freeAt);
    await expect(page.locator(floor)).toHaveClass(/selected/);
    await page.mouse.up();
    const floors = [a, free, { cx: a.cx, cy: free.cy }, { cx: free.cx, cy: a.cy }].map((c) => [tileKey(c.cx, c.cy, "floor"), "floor_wood"]);
    await expect.poll(() => tilesOf(page)).toStrictEqual({ [keyOf(b)]: "crate", ...Object.fromEntries(floors) });
    expect(await sentTypes(page)).toStrictEqual(["move_tile", "build_tiles"]);
    const left = money - 4 * getBuildTile("floor_wood")!.price;
    expect(await moneyOfPage(page)).toBe(left);
    await page.locator("#build-btn").click();

    // Decorate: same with a placed piece.
    await openShopDecorate(page);
    await page.evaluate((label) => {
      const cards = [...document.querySelectorAll<HTMLElement>("#decor-panel .decor-item")];
      cards.find((el) => el.querySelector(".name")?.textContent === label)!.id = "t11-card";
    }, getDecorationDef("plant")!.label);
    const [lamp] = await decorationsOf(page);
    const sent = (await sentTypes(page)).length;
    await pressAndDrag(page, lampA, lampB);
    await secondFinger("#t11-card", await toScreen(page, lampFree));
    await page.mouse.up();
    await expect.poll(() => decorationsOf(page)).toStrictEqual([{ ...lamp, ...lampB }]);
    await page.waitForTimeout(300);
    expect((await sentTypes(page)).slice(sent)).toStrictEqual(["move_decoration"]);
    expect(await moneyOfPage(page)).toBe(left);
  } finally {
    await removeSaves(user);
  }
});

test("T12: a placed piece let go over the panel goes back to its place, and on the 🗑 zone it is sold, in both modes", async ({ page }) => {
  const user = uniqueUser();
  /** Keep holding the piece, move onto the panel and let go there. */
  const letGoOver = async (panel: string) => {
    const box = (await page.locator(panel).boundingBox())!;
    const at = { x: box.x + box.width / 2, y: box.y + 10 };
    await page.mouse.move(at.x, at.y, { steps: 4 });
    expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.tagName, [at.x, at.y] as const)).not.toBe("CANVAS");
    await page.mouse.up();
    await page.waitForTimeout(300);
  };
  /** Keep holding the piece, move onto the middle of the 🗑 zone (bottom centre of the canvas) and let go there. */
  const letGoOnTrash = async () => {
    const box = (await page.locator("#game canvas").boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * ((WORLD_HEIGHT - 40) / WORLD_HEIGHT), { steps: 4 });
    await page.mouse.up();
  };
  try {
    const a = { cx: 30, cy: 20 };
    const b = { cx: 32, cy: 20 };
    const keyA = tileKey(a.cx, a.cy, "structure");
    const center = (c: { cx: number; cy: number }) => worldCenterOf(c.cx, c.cy);
    const [lampA, lampB] = lampSpots(2);
    await writeShopSave(user, shopSave({ tiles: { [keyA]: "crate" }, decorations: [{ kind: LAMP, ...lampA, rotation: 0 }] }));
    await joinAsHost(page, user);

    // Build.
    await screenPointOfCell(page, a.cx, a.cy);
    await record(page);
    await page.locator("#build-btn").click();
    await expect(page.locator("#build-panel")).toBeVisible();
    await pressAndDrag(page, center(a), center(b));
    await letGoOver("#build-panel");
    expect(await sentTypes(page)).toStrictEqual([]);
    expect(await tilesOf(page)).toStrictEqual({ [keyA]: "crate" });
    await pressAndDrag(page, center(a), center(b));
    await letGoOnTrash();
    await expect.poll(() => tilesOf(page)).toStrictEqual({});
    expect(await sentTypes(page)).toStrictEqual(["sell_tile"]);
    await page.locator("#build-btn").click();

    // Decorate.
    await openShopDecorate(page);
    const before = await decorationsOf(page);
    const home = (await drawnLamp(page))!;
    const sent = (await sentTypes(page)).length;
    await pressAndDrag(page, lampA, lampB);
    expect(await drawnLamp(page)).not.toStrictEqual(home);
    await letGoOver("#decor-panel");
    expect((await sentTypes(page)).slice(sent)).toStrictEqual([]);
    expect(await decorationsOf(page)).toStrictEqual(before);
    expect(await drawnLamp(page)).toStrictEqual(home);
    await pressAndDrag(page, lampA, lampB);
    await letGoOnTrash();
    await expect.poll(() => decorationsOf(page)).toStrictEqual([]);
    expect((await sentTypes(page)).slice(sent)).toStrictEqual(["sell_decoration"]);
  } finally {
    await removeSaves(user);
  }
});
