import { rm } from "node:fs/promises";
import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import {
  BUILD_TILE,
  DECOR_ROOMS,
  DECORATION_REFUND_RATE,
  PET_ATLAS,
  RESTAURANT_ENTRY_SPAWN,
  SHOP_ENTRY_SPAWN,
  YARD_COLS,
  YARD_ROWS,
  canBuildCell,
  canPlaceDecoration,
  cellRect,
  decorationsForSale,
  getDecorationDef,
  houseCells,
  houseRect,
  houseRoom,
  houseRoomBoxes,
  petLifePose,
  petSeedOf,
  petTileId,
  tileKey,
} from "@boba/shared";
import { joinAsHost, openShopDecorate, shopFile, submitPlayerName, userFile, writeShopSave } from "./helpers";
import { TEST_CLIENT_URL, TEST_SERVER_URL } from "./ports";

/**
 * T34, the pets sold in the catalogs and patting:
 * - T1: the atlas only loads once pets are about; buying by dragging, moving, selling, saving and reloading.
 * - T2: every pet in the tea shop, the restaurant and the yard, one sprite each.
 * - T3: two players see the same poses, and the hearts of the other one's pat; the server drops pats that come too fast.
 * - T4: every kind can be patted, old ones from a save and sleeping ones too.
 * - T5: 640x360 phone: a tap pats; a tap on the action button, or a walk, never does.
 * - T6: decorating and building keep their presses.
 * - T10: every pet has its home and walks around it (shop, yard; computer, phone; four graphics levels), sleeps on its
 *   porch when nobody is near and wakes for a visitor; pets saved before they had homes are still there.
 * - T7: on a server without `petPats` (an older one) hearts stay on this screen and nothing is sent.
 * - T9: every pet lives in the player's house with its home (walks, takes pats under the closer camera), and those touching the house in the yard walk around it.
 * - T8: retired pieces can't be bought by message; those of a save move and sell.
 */

const AUTH = { Authorization: "Bearer test-admin-token" };
const KINDS = decorationsForSale().filter((d) => d.pet).map((d) => d.kind);
const OLD_KINDS = ["pet_house", "pet_cat_pochi"];

type Pet = {
  id: string;
  kind: string;
  homeX: number;
  homeY: number;
  x: number;
  y: number;
  t: number;
  mode: string;
  source: "tile" | "decor";
  frame?: number;
  drawn?: boolean;
  home?: boolean;
};
type Piece = { id: string; kind: string; x: number; y: number };
type Hook = {
  room: { roomId: string; sessionId: string; send(type: string, payload?: unknown): void; onMessage(type: string, cb: (m: unknown) => void): unknown };
  state: { decorations: Iterable<Piece>; players: Map<string, { money: number }> };
  send(type: string, payload?: unknown): void;
  tiles(): Record<string, string>;
  pets(): Pet[];
  petHearts(): string[];
  worldToScreen(x: number, y: number): { x: number; y: number } | null;
  mapFrameStats(): { area: string } | null;
};
type W = { __GAME__: Hook };

let seq = 0;
/** Short: longer names are cut, and the save would belong to someone else. */
const uniqueUser = (tag: string) => `${tag}-${Date.now().toString(36)}-${seq++}`;
const cleanup = async (...names: string[]) => {
  for (const n of names) {
    await rm(shopFile(n), { force: true });
    await rm(userFile(n), { force: true });
  }
};
const setMoney = async (request: APIRequestContext, name: string, money: number) => {
  const r = await request.patch(`${TEST_SERVER_URL}/admin/users/${encodeURIComponent(name)}/money`, { headers: AUTH, data: { set: money } });
  expect(r.status()).toBe(200);
};
const send = (page: Page, type: string, payload?: unknown) =>
  page.evaluate(([t, p]) => (window as unknown as W).__GAME__.send(t as string, p), [type, payload] as const);
const petsOf = (page: Page) => page.evaluate(() => (window as unknown as W).__GAME__?.pets() ?? []);
const heartsOf = (page: Page) => page.evaluate(() => (window as unknown as W).__GAME__.petHearts());
const piecesOf = (page: Page) =>
  page.evaluate(() => [...(window as unknown as W).__GAME__.state.decorations].map(({ id, kind, x, y }) => ({ id, kind, x, y })));
const moneyOf = (page: Page) =>
  page.evaluate(() => {
    const g = (window as unknown as W).__GAME__;
    return g.state.players.get(g.room.sessionId)?.money;
  });
const areaIs = (page: Page, area: string) =>
  expect.poll(() => page.evaluate(() => (window as unknown as W).__GAME__?.mapFrameStats()?.area)).toBe(area);
const screenOf = (page: Page, x: number, y: number) =>
  page.evaluate(([px, py]) => (window as unknown as W).__GAME__.worldToScreen(px, py)!, [x, y] as const);

/** `count` spots in a room's open floor, well apart, where a small piece fits. */
function spots(room: number | { minX: number; minY: number; maxX: number; maxY: number }, count: number, step = 90): { x: number; y: number }[] {
  const floor = typeof room === "number" ? DECOR_ROOMS[room].floor : room;
  const out: { x: number; y: number }[] = [];
  for (let y = floor.maxY - 60; y > floor.minY + 60; y -= 70)
    for (let x = floor.minX + 100; x < floor.maxX - 160 && out.length < count; x += step)
      if (canPlaceDecoration("pet_house", x, y, [])) out.push({ x, y });
  expect(out.length).toBe(count);
  return out;
}
/** Yard cells away from each other around where players walk. */
function yardCells(count: number): { cx: number; cy: number }[] {
  const out: { cx: number; cy: number }[] = [];
  for (let cy = 4; cy < YARD_ROWS && out.length < count; cy += 3)
    for (let cx = 1; cx < YARD_COLS && out.length < count; cx += 3)
      if ([0, 1].every((d) => canBuildCell(cx + d, cy)) && canBuildCell(cx, cy + 1)) out.push({ cx, cy });
  expect(out.length).toBe(count);
  return out;
}

/** Press on the pet where it is now (they walk: the point is read and pressed at once). */
async function pat(page: Page, id: string) {
  await expect
    .poll(
      async () => {
        const at = await page.evaluate((want) => {
          const g = (window as unknown as W).__GAME__;
          const p = g.pets().find((q) => q.id === want)!;
          // The old free cat reports the middle of its footprint, the others their feet.
          return g.worldToScreen(p.x, p.y - 10)!;
        }, id);
        await page.mouse.click(at.x, at.y);
        await page.waitForTimeout(60);
        return heartsOf(page);
      },
      { message: `hearts over ${id}`, intervals: [600], timeout: 30_000 }, // another pet may walk in front
    )
    .toContain(id);
}
/** Put the "start a shift" board away: it covers the pets. */
const hideBoard = (page: Page) => page.locator("#shift-overlay .link-btn").click();
const heartsGone = (page: Page) => expect.poll(() => heartsOf(page)).toEqual([]);

test("T1: buy by dragging, move, sell, save and reload; the atlas only loads when pets are about", async ({ page, request }) => {
  test.setTimeout(150_000);
  const name = uniqueUser("t1");
  const atlasLoads: string[] = [];
  page.on("request", (r) => r.url().includes(PET_ATLAS.sheet) && atlasLoads.push(r.url()));
  try {
    await joinAsHost(page, name);
    await hideBoard(page);
    await setMoney(request, name, 5000);
    await expect.poll(() => moneyOf(page)).toBe(5000);
    await openShopDecorate(page);
    await page.waitForTimeout(1000);
    expect(atlasLoads).toEqual([]); // no pets here

    // Opening the pets group loads it, once.
    await page.locator("#decor-panel details.decor-section", { hasText: "Thú cưng" }).locator("summary").click();
    await expect.poll(() => atlasLoads.length).toBe(1);
    const names = await page.locator("#decor-panel .decor-item:visible .name").allTextContents();
    for (const kind of KINDS) expect(names).toContain(getDecorationDef(kind)!.label);

    const [from, to] = spots(0, 2, 200);
    const card = page.locator("#decor-panel .decor-item", { hasText: "Chó Corgi" });
    await card.scrollIntoViewIfNeeded();
    const box = (await card.boundingBox())!;
    const drop = await screenOf(page, from.x, from.y);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(drop.x, drop.y, { steps: 8 });
    await page.mouse.up();
    await expect.poll(async () => (await piecesOf(page)).map((d) => d.kind)).toEqual(["pet_corgi"]);
    const price = getDecorationDef("pet_corgi")!.price;
    await expect.poll(() => moneyOf(page)).toBe(5000 - price);

    // Drag the still picture somewhere else.
    const [placed] = await piecesOf(page);
    expect((await petsOf(page))[0].drawn).toBe(false);
    const a = await screenOf(page, placed.x, placed.y - 8);
    const b = await screenOf(page, to.x, to.y - 8);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 8 });
    await page.mouse.up();
    await expect.poll(async () => Math.abs((await piecesOf(page))[0].x - to.x)).toBeLessThan(15);
    const moved = (await piecesOf(page))[0];

    // Done decorating: it lives around its new spot.
    await page.locator("#build-btn").click();
    await expect.poll(async () => (await petsOf(page))[0].drawn).toBe(true);
    expect((await petsOf(page))[0]).toMatchObject({ kind: "pet_corgi", homeX: moved.x, homeY: moved.y });

    // Saved, and back after a reload.
    await page.waitForTimeout(2500);
    await page.goto("/?test=1"); // the name is remembered: straight to the lobby
    await page.locator("#create-btn").click();
    await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
    await hideBoard(page);
    await expect.poll(async () => (await piecesOf(page)).map(({ kind, x, y }) => ({ kind, x, y }))).toEqual([{ kind: "pet_corgi", x: moved.x, y: moved.y }]);
    await expect.poll(async () => (await petsOf(page)).length).toBe(1);
    await expect.poll(() => atlasLoads.length).toBe(2); // a room with a pet loads it right away

    await send(page, "sell_decoration", { id: (await piecesOf(page))[0].id });
    await expect.poll(async () => (await petsOf(page)).length).toBe(0);
    await expect.poll(() => moneyOf(page)).toBe(5000 - price + Math.floor(price * DECORATION_REFUND_RATE));
  } finally {
    await cleanup(name);
  }
});

test("T2: every pet lives in the tea shop, the restaurant and the yard, and yard pets can be moved and sold", async ({ page, request }) => {
  test.setTimeout(150_000);
  const name = uniqueUser("t2");
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.stack ?? e.message));
  try {
    await joinAsHost(page, name);
    await hideBoard(page);
    await setMoney(request, name, 20_000);
    await expect.poll(() => moneyOf(page)).toBe(20_000);
    const cells = yardCells(KINDS.length + 1);
    for (const [r, area, spawn] of [
      [0, "shop", SHOP_ENTRY_SPAWN],
      [1, "restaurant", RESTAURANT_ENTRY_SPAWN],
    ] as const) {
      await send(page, "debug_warp", spawn);
      await areaIs(page, area);
      const at = spots(r, KINDS.length);
      for (const [i, kind] of KINDS.entries()) await send(page, "buy_decoration", { kind, x: at[i].x, y: at[i].y, rotation: 0 });
      await expect.poll(async () => (await petsOf(page)).filter((p) => p.drawn).map((p) => p.kind)).toEqual(KINDS);
    }
    const c = cellRect(cells[3].cx, cells[3].cy);
    await send(page, "debug_warp", { x: c.left, y: c.bottom + 40 });
    await areaIs(page, "yard");
    for (const [i, kind] of KINDS.entries()) {
      const { cx, cy } = cells[i];
      await send(page, "build_tiles", { tool: `decor_${kind}`, x0: cx, y0: cy, x1: cx, y1: cy, rotation: 0 });
    }
    const drawnTiles = async () => (await petsOf(page)).filter((p) => p.drawn);
    await expect.poll(async () => (await drawnTiles()).map((p) => p.kind).sort()).toEqual([...KINDS].sort());
    expect((await drawnTiles()).every((p) => p.source === "tile")).toBe(true); // those indoors are hidden now
    expect((await petsOf(page)).length).toBe(3 * KINDS.length);

    const [first] = cells;
    const free = cells[KINDS.length];
    await send(page, "move_tile", { cx: first.cx, cy: first.cy, toCx: free.cx, toCy: free.cy, rotation: 0 });
    const ids = async () => (await petsOf(page)).filter((p) => p.source === "tile").map((p) => p.id);
    await expect.poll(ids).toContain(petTileId(free.cx, free.cy));
    expect(await ids()).not.toContain(petTileId(first.cx, first.cy));
    await send(page, "sell_tile", { cx: free.cx, cy: free.cy });
    await expect.poll(async () => (await ids()).length).toBe(KINDS.length - 1);
    expect(errors).toEqual([]);
  } finally {
    await cleanup(name);
  }
});

/** From now on the pets of this page think nobody is around, wherever the players are. */
const leaveAlone = (page: Page) =>
  page.evaluate(async () => {
    const { LifePet, PetActor } = await import(/* @vite-ignore */ `${location.origin}/src/scenes/petArt.ts`);
    for (const { prototype } of [LifePet, PetActor]) {
      const { update } = prototype;
      prototype.update = function (frame: object) {
        return update.call(this, { ...frame, players: [] });
      };
    }
  });

/** Enter as the host, with the pets falling asleep after `seconds` alone. */
async function joinWithSleep(page: Page, name: string, seconds: number) {
  await page.goto(`/?test=1&petSleepSeconds=${seconds}`);
  await submitPlayerName(page, name);
  await page.locator("#create-btn").click();
  await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
  await hideBoard(page);
}

async function twoPlayers(browser: Browser, hostName: string, guestName: string) {
  const host = await (await browser.newContext({ baseURL: TEST_CLIENT_URL })).newPage();
  const guest = await (await browser.newContext({ baseURL: TEST_CLIENT_URL })).newPage();
  // Awake all along, however slow the machine.
  await joinWithSleep(host, hostName, 3600);
  const roomId = await host.evaluate(() => (window as unknown as W).__GAME__.room.roomId);
  await guest.goto(`/?test=1&petSleepSeconds=3600&room=${encodeURIComponent(roomId)}`);
  await submitPlayerName(guest, guestName);
  await guest.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
  await hideBoard(guest);
  for (const [p, dx] of [[host, -60], [guest, 60]] as const) {
    await send(p, "debug_warp", { x: SHOP_ENTRY_SPAWN.x + dx, y: SHOP_ENTRY_SPAWN.y });
    await areaIs(p, "shop");
  }
  return { host, guest };
}

test("T3: two players see the same poses and each other's pats, and pats sent too fast are dropped", async ({ browser }) => {
  test.setTimeout(150_000);
  const names = [uniqueUser("t3h"), uniqueUser("t3g")];
  const at = spots(0, KINDS.length);
  await writeShopSave(names[0], { version: 1, money: 0, decorations: KINDS.map((kind, i) => ({ kind, ...at[i], rotation: 0 })) });
  const { host, guest } = await twoPlayers(browser, names[0], names[1]);
  try {
    const { floor } = DECOR_ROOMS[0];
    for (const p of [host, guest]) await expect.poll(async () => (await petsOf(p)).filter((q) => q.drawn).length).toBe(KINDS.length);
    for (let i = 0; i < 6; i++) {
      const [a, b] = await Promise.all([petsOf(host), petsOf(guest)]);
      expect(b.map((p) => p.id)).toEqual(a.map((p) => p.id));
      // Each screen shows exactly what the shared rule says for its own moment: same time, same pose.
      for (const p of [...a, ...b]) {
        const def = getDecorationDef(p.kind)!;
        const home = { x: p.homeX, y: p.homeY + def.height / 2 };
        const bounds = { minX: floor.minX - home.x, maxX: floor.maxX - home.x, minY: floor.minY - home.y, maxY: floor.maxY - home.y };
        const want = petLifePose(petSeedOf(p.id), p.t, def.pet!, bounds);
        expect(p.x).toBeCloseTo(home.x + want.dx, 5);
        expect(p.y).toBeCloseTo(home.y + want.dy, 5);
        expect(p.mode).toBe(want.mode);
        expect(p.frame).toBe(def.pet!.life!.row * PET_ATLAS.columns + want.column);
      }
      await host.waitForTimeout(700);
    }

    const [first] = await petsOf(host);
    await pat(host, first.id);
    await expect.poll(() => heartsOf(guest)).toEqual([first.id]);
    await heartsGone(host);
    await heartsGone(guest);

    // Ten at once from a tampered client: one gets through. Junk is ignored and nobody is thrown out.
    await guest.evaluate(() => {
      const w = window as unknown as W & { pats: number };
      w.pats = 0;
      w.__GAME__.room.onMessage("pet_patted", () => w.pats++);
    });
    await host.waitForTimeout(600);
    await host.evaluate((id) => {
      const { room } = (window as unknown as W).__GAME__;
      for (let i = 0; i < 10; i++) room.send("pat_pet", { id });
    }, first.id);
    await expect.poll(() => guest.evaluate(() => (window as unknown as { pats: number }).pats)).toBe(1);
    for (const bad of [undefined, {}, { id: 5 }, { id: "nope" }, { id: "tile:0,0" }]) {
      await host.waitForTimeout(450);
      await send(host, "pat_pet", bad);
    }
    await host.waitForTimeout(500);
    expect(await guest.evaluate(() => (window as unknown as { pats: number }).pats)).toBe(1);
    expect((await petsOf(host)).length).toBe(KINDS.length);
  } finally {
    await host.context().close();
    await guest.context().close();
    await cleanup(...names);
  }
});

test("T4: every kind can be patted, the old cats of a save and sleeping pets too, and nothing is earned", async ({ page }) => {
  test.setTimeout(180_000);
  const name = uniqueUser("t4");
  const all = [...KINDS, ...OLD_KINDS];
  const at = spots(0, all.length);
  const cells = yardCells(2);
  const tiles = Object.fromEntries(OLD_KINDS.map((k, i) => [tileKey(cells[i].cx, cells[i].cy, "structure"), `decor_${k}`]));
  try {
    await writeShopSave(name, { version: 1, money: 70, decorations: all.map((kind, i) => ({ kind, ...at[i], rotation: 0 })), tiles });
    await joinWithSleep(page, name, 1);
    // The old pieces are all still there.
    await expect.poll(async () => (await piecesOf(page)).map((d) => d.kind)).toEqual(all);
    await send(page, "debug_warp", SHOP_ENTRY_SPAWN);
    await areaIs(page, "shop");
    await expect.poll(async () => (await petsOf(page)).filter((p) => p.drawn).length).toBe(KINDS.length);
    for (const piece of await piecesOf(page)) await pat(page, piece.id);

    // Asleep, new and old: hearts, and the nap goes on.
    await leaveAlone(page);
    let sleeper: Pet | undefined;
    await expect
      .poll(async () => (sleeper = (await petsOf(page)).find((p) => p.mode === "sleep" && p.kind !== "pet_house")), { timeout: 60_000 })
      .toBeTruthy();
    await pat(page, sleeper!.id);
    const house = (await petsOf(page)).find((p) => p.kind === "pet_house" && p.source === "decor")!;
    const houseMode = async () => (await petsOf(page)).find((p) => p.id === house.id)!.mode;
    await expect.poll(houseMode, { timeout: 30_000 }).toBe("sleep");
    await heartsGone(page);
    await pat(page, house.id);
    expect(await houseMode()).toBe("sleep");

    // In the yard: Pochi's house and the old cat built there.
    const c = cellRect(cells[0].cx, cells[0].cy);
    await send(page, "debug_warp", { x: c.left + BUILD_TILE * 3, y: c.bottom + 30 });
    await areaIs(page, "yard");
    const tileHouse = petTileId(cells[0].cx, cells[0].cy);
    await expect.poll(async () => (await petsOf(page)).some((p) => p.id === tileHouse)).toBe(true);
    await pat(page, tileHouse);
    const r = cellRect(cells[1].cx, cells[1].cy);
    const cat = await screenOf(page, (r.left + r.right) / 2, r.bottom - 14);
    await heartsGone(page); // a pat right after the last one would be dropped (PET_PAT_MS)
    await page.mouse.click(cat.x, cat.y);
    await expect.poll(() => heartsOf(page)).toContain(petTileId(cells[1].cx, cells[1].cy));
    expect(await moneyOf(page)).toBe(70);
  } finally {
    await cleanup(name);
  }
});

test("T5: on a 640x360 phone a tap pats a pet, and the action button and walking keep their touches", async ({ browser }) => {
  test.setTimeout(150_000);
  const name = uniqueUser("t5");
  const context = await browser.newContext({ baseURL: TEST_CLIENT_URL, viewport: { width: 640, height: 360 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  const BUTTON = { x: 960 - 80, y: 600 - 108 }; // TouchControls
  // Pets left of the middle (where the joystick starts) and under the action button.
  const under = [-20, 0, 20].flatMap((dx) => [0, 20, -20].map((dy) => ({ x: BUTTON.x + dx, y: BUTTON.y + dy + 10 }))).find((p) => canPlaceDecoration("pet_duckling", p.x, p.y, []));
  expect(under).toBeTruthy();
  const left = spots(0, 1)[0];
  try {
    await writeShopSave(name, {
      version: 1,
      money: 0,
      decorations: [
        { kind: "pet_rabbit", ...left, rotation: 0 },
        { kind: "pet_duckling", ...under!, rotation: 0 },
      ],
    });
    // Asleep: they lie in front of their homes, where they were put.
    await joinWithSleep(page, name, 1);
    await leaveAlone(page);
    await send(page, "debug_warp", SHOP_ENTRY_SPAWN);
    await areaIs(page, "shop");
    await expect.poll(async () => (await petsOf(page)).filter((p) => p.drawn && p.mode === "sleep").length, { timeout: 30_000 }).toBe(2);
    const [rabbit, duck] = await petsOf(page);
    await page.evaluate(() => {
      const w = window as unknown as W & { sent: string[] };
      w.sent = [];
      const { room } = w.__GAME__;
      const real = room.send.bind(room);
      room.send = (type: string, payload?: unknown) => (w.sent.push(type), real(type, payload));
    });
    const sent = (type: string) => page.evaluate((t) => (window as unknown as { sent: string[] }).sent.filter((s) => s === t).length, type);
    const now = async (id: string) => (await petsOf(page)).find((p) => p.id === id)!;

    await expect
      .poll(
        async () => {
          const p = await now(rabbit.id);
          const at = await screenOf(page, p.x, p.y - 12);
          await page.touchscreen.tap(at.x, at.y);
          await page.waitForTimeout(80);
          return heartsOf(page);
        },
        { intervals: [700] },
      )
      .toEqual([rabbit.id]);
    expect(await sent("interact")).toBe(0);
    await heartsGone(page);
    const pats = await sent("pat_pet");
    expect(pats).toBeGreaterThan(0);

    // The duckling is under the action button: one tap, one command, and it is the button's.
    await expect
      .poll(async () => {
        const p = await now(duck.id);
        return Math.hypot(p.x - BUTTON.x, p.y - 28 - BUTTON.y);
      }, { timeout: 60_000 })
      .toBeLessThan(35);
    const d = await now(duck.id);
    const onBoth = await screenOf(page, d.x, d.y - 28); // the top of its touch area
    await page.touchscreen.tap(onBoth.x, onBoth.y);
    await expect.poll(() => sent("interact")).toBe(1);
    expect(await sent("pat_pet")).toBe(pats);
    expect(await heartsOf(page)).toEqual([]);

    // A finger that starts on a pet and drags is the joystick.
    const cdp = await context.newCDPSession(page);
    const p = await now(rabbit.id);
    const start = await screenOf(page, p.x, p.y - 12);
    const moves = await sent("position");
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ ...start, id: 0 }] });
    for (let i = 1; i <= 6; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: start.x, y: start.y - i * 6, id: 0 }] });
      await page.waitForTimeout(50);
    }
    await expect.poll(() => sent("position")).toBeGreaterThan(moves);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(200);
    expect(await sent("pat_pet")).toBe(pats);
  } finally {
    await context.close();
    await cleanup(name);
  }
});

test("T6: decorating and building keep their presses: a click selects the pet's piece and shows no hearts", async ({ page }) => {
  test.setTimeout(120_000);
  const name = uniqueUser("t6");
  const [spot] = spots(0, 1);
  const [cell] = yardCells(1);
  const key = tileKey(cell.cx, cell.cy, "structure");
  try {
    await writeShopSave(name, {
      version: 1,
      money: 0,
      decorations: [{ kind: "pet_penguin", ...spot, rotation: 0 }],
      tiles: { [key]: "decor_pet_reindeer" },
    });
    await joinAsHost(page, name);
    await hideBoard(page);
    await openShopDecorate(page);
    await expect.poll(async () => (await petsOf(page)).find((p) => p.source === "decor")?.drawn).toBe(false);
    const at = await screenOf(page, spot.x, spot.y - 8);
    await page.mouse.click(at.x, at.y);
    await page.waitForTimeout(200);
    expect(await heartsOf(page)).toEqual([]);
    await page.keyboard.press("Delete"); // it was selected
    await expect.poll(async () => (await piecesOf(page)).length).toBe(0);
    await page.locator("#build-btn").click();

    const r = cellRect(cell.cx, cell.cy);
    await send(page, "debug_warp", { x: r.left - 40, y: r.bottom + 30 });
    await areaIs(page, "yard");
    await expect.poll(async () => (await petsOf(page))[0]?.drawn).toBe(true);
    await expect(page.locator("#build-btn")).toHaveAttribute("title", /Xây/);
    await page.locator("#build-btn").click();
    await expect(page.locator("#build-panel")).toBeVisible();
    await expect.poll(async () => (await petsOf(page))[0].drawn).toBe(false);
    const c = await screenOf(page, (r.left + r.right) / 2, (r.top + r.bottom) / 2);
    await page.mouse.click(c.x, c.y);
    await page.waitForTimeout(200);
    expect(await heartsOf(page)).toEqual([]);
    await page.keyboard.press("Delete");
    await expect.poll(() => page.evaluate((k) => (window as unknown as W).__GAME__.tiles()[k], key)).toBeUndefined();
    await expect.poll(async () => (await petsOf(page)).length).toBe(0);
  } finally {
    await cleanup(name);
  }
});

test("T7: a server that does not say it takes pats is never sent one, and the hearts still show", async ({ page }) => {
  const name = uniqueUser("t7");
  try {
    await writeShopSave(name, { version: 1, money: 0, decorations: [{ kind: "pet_rabbit", ...spots(0, 1)[0], rotation: 0 }] });
    await joinAsHost(page, name);
    await hideBoard(page);
    await send(page, "debug_warp", SHOP_ENTRY_SPAWN);
    await areaIs(page, "shop");
    await expect.poll(async () => (await petsOf(page)).filter((p) => p.drawn).length).toBe(1);
    // What the state reads as when the server's schema has no such field.
    const before = await page.evaluate(() => {
      const w = window as unknown as W & { sent: string[]; left: number };
      const room = w.__GAME__.room as unknown as { state: { petPats?: boolean }; onLeave(cb: () => void): unknown } & Hook["room"];
      const flag = room.state.petPats;
      Object.defineProperty(room.state, "petPats", { configurable: true, get: () => undefined });
      w.left = 0;
      room.onLeave(() => w.left++);
      w.sent = [];
      const real = room.send.bind(room);
      room.send = (type: string, payload?: unknown) => (w.sent.push(type), real(type, payload));
      return flag;
    });
    expect(before).toBe(true); // this server does take them
    const sent = () => page.evaluate(() => (window as unknown as { sent: string[] }).sent.filter((t) => t === "pat_pet").length);
    const [rabbit] = await petsOf(page);
    await pat(page, rabbit.id);
    await heartsGone(page);
    expect(await sent()).toBe(0);
    expect(await page.evaluate(() => (window as unknown as { left: number }).left)).toBe(0);

    // The same tap goes out once the flag is there.
    await page.evaluate(() => {
      const { state } = (window as unknown as W).__GAME__.room as unknown as { state: object };
      Object.defineProperty(state, "petPats", { configurable: true, get: () => true });
    });
    await pat(page, rabbit.id);
    expect(await sent()).toBeGreaterThan(0);
  } finally {
    await cleanup(name);
  }
});

test("T8: retired pieces are refused by message in both modes, and those of a save still move and sell", async ({ page, request }) => {
  const name = uniqueUser("t8");
  const [from, to, other] = spots(0, 3, 200);
  const [cell, free, empty] = yardCells(3);
  const key = (c: { cx: number; cy: number }) => tileKey(c.cx, c.cy, "structure");
  const tiles = () => page.evaluate(() => (window as unknown as W).__GAME__.tiles());
  try {
    await writeShopSave(name, {
      version: 1,
      money: 0,
      decorations: [{ kind: "pet_house", ...from, rotation: 0 }],
      tiles: { [key(cell)]: "decor_pet_house" },
    });
    await joinAsHost(page, name);
    await setMoney(request, name, 5000);
    await expect.poll(() => moneyOf(page)).toBe(5000);
    await page.evaluate(() => {
      const w = window as unknown as W & { refused: string[] };
      w.refused = [];
      w.__GAME__.room.onMessage("interact_failed", (m) => w.refused.push((m as { reason: string }).reason));
    });
    const refused = () => page.evaluate(() => (window as unknown as { refused: string[] }).refused);
    await send(page, "buy_decoration", { kind: "pet_house", x: other.x, y: other.y, rotation: 0 });
    await expect.poll(refused).toEqual(["Món này không còn bán"]);
    await send(page, "build_tiles", { tool: "decor_pet_house", x0: empty.cx, y0: empty.cy, x1: empty.cx, y1: empty.cy, rotation: 0 });
    await expect.poll(refused).toEqual(["Món này không còn bán", "Món này không còn bán"]);
    expect((await piecesOf(page)).length).toBe(1);
    expect((await tiles())[key(empty)]).toBeUndefined();
    expect(await moneyOf(page)).toBe(5000);

    const [{ id }] = await piecesOf(page);
    await send(page, "move_decoration", { id, x: to.x, y: to.y, rotation: 0 });
    await expect
      .poll(async () => {
        const [p] = await piecesOf(page);
        return Math.hypot(p.x - to.x, p.y - to.y); // drops snap to the grid
      })
      .toBeLessThan(15);
    await send(page, "sell_decoration", { id });
    await expect.poll(async () => (await piecesOf(page)).length).toBe(0);
    await send(page, "move_tile", { cx: cell.cx, cy: cell.cy, toCx: free.cx, toCy: free.cy, rotation: 0 });
    await expect.poll(async () => (await tiles())[key(free)]).toBe("decor_pet_house");
    await send(page, "sell_tile", { cx: free.cx, cy: free.cy });
    await expect.poll(async () => (await tiles())[key(free)]).toBeUndefined();
    expect(await moneyOf(page)).toBeGreaterThan(5000);
  } finally {
    await cleanup(name);
  }
});

test("T9: every pet lives in the player's house and can be patted there, and yard pets stay out of its walls", async ({ page }) => {
  test.setTimeout(180_000);
  const name = uniqueUser("t9");
  const house = { kind: "castle", cx: 28, cy: 22 };
  // Touching the castle: on both sides, and behind it (Pochi's cage too).
  const beside = [{ cx: house.cx - 1, cy: house.cy + 3 }, { cx: house.cx + 12, cy: house.cy + 3 }, { cx: house.cx + 3, cy: house.cy - 1 }, { cx: house.cx + 7, cy: house.cy - 1 }];
  expect(houseCells(house)).not.toContainEqual(beside[0]);
  try {
    await writeShopSave(name, { version: 1, money: 20_000, decorations: [], tiles: Object.fromEntries(beside.map((c, i) => [tileKey(c.cx, c.cy, "structure"), i === 3 ? "decor_pet_house" : "decor_pet_corgi"])), tileRotations: {}, caught: {}, house });
    await joinWithSleep(page, name, 3600);
    const room = houseRoom(0, house.kind);
    await send(page, "debug_warp", room.entry);
    await areaIs(page, "house");
    // On the screen together with the player at the door.
    const at = spots({ minX: room.entry.x - 300, maxX: room.entry.x + 300, minY: room.y + room.height - 270, maxY: room.y + room.height }, KINDS.length);
    for (const [i, kind] of KINDS.entries()) await send(page, "buy_decoration", { kind, x: at[i].x, y: at[i].y, rotation: 0 });
    const inside = async () => (await petsOf(page)).filter((p) => p.source === "decor");
    await expect.poll(async () => (await inside()).filter((p) => p.drawn).map((p) => p.kind)).toEqual(KINDS);
    expect((await inside()).every((p) => p.home)).toBe(true);
    for (const { id } of await inside()) await pat(page, id);
    await page.screenshot({ path: ".claude/screenshots/house-pets.png" });

    /** Where all pets are over ten minutes of their lives, by turning this page's clock. */
    const live = () =>
      page.evaluate(async () => {
        const now = Date.now;
        const seen: Pet[] = [];
        try {
          for (let s = 0; s < 600; s += 3) {
            Date.now = () => now() + s * 1000;
            await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
            seen.push(...(window as unknown as W).__GAME__.pets());
          }
        } finally {
          Date.now = now;
        }
        return seen;
      });
    const seen = await live();
    const { floor } = houseRoomBoxes(room);
    for (const kind of KINDS) {
      const poses = seen.filter((p) => p.kind === kind && p.source === "decor");
      expect([...new Set(poses.map((p) => p.mode))], kind).toEqual(expect.arrayContaining(["walk", "stand"]));
      for (const p of poses) expect(p.x >= floor.minX && p.x <= floor.maxX && p.y >= floor.minY && p.y <= floor.maxY, `${kind} at ${p.x},${p.y}`).toBe(true);
    }
    const wall = houseRect(house)!;
    const outside = seen.filter((p) => p.source === "tile");
    expect(new Set(outside.map((p) => p.id)).size).toBe(beside.length);
    for (const id of new Set(outside.map((p) => p.id))) {
      const way = outside.filter((p) => p.id === id);
      const size = (of: number[]) => Math.max(...of) - Math.min(...of);
      expect(Math.hypot(size(way.map((p) => p.x)), size(way.map((p) => p.y))), `${id} stands still`).toBeGreaterThan(40);
    }
    for (const p of outside) expect(p.x > wall.left && p.x < wall.right && p.y > wall.top && p.y < wall.bottom, `${p.id} in the wall at ${p.x},${p.y}`).toBe(false);
  } finally {
    await cleanup(name);
  }
});

test("T10: every pet walks around its own home, on every device and graphics level, and sleeps in front of it when left alone", async ({ browser }) => {
  test.setTimeout(400_000);
  const at = spots(0, KINDS.length);
  const cells = yardCells(KINDS.length);
  /** Every pet's way over `ms`. */
  const watch = (page: Page, source: string, ms: number) =>
    page.evaluate(
      async ([source, ms]) => {
        const seen: Record<string, { path: number; moving: number; samples: number; home: boolean; drawn: boolean; inHome: number; last?: Pet }> = {};
        for (const end = Date.now() + (ms as number); Date.now() < end; await new Promise((done) => setTimeout(done, 100))) {
          for (const p of (window as unknown as W).__GAME__.pets()) {
            if (p.source !== source) continue;
            const s = (seen[p.kind] ??= { path: 0, moving: 0, samples: 0, home: true, drawn: true, inHome: 0 });
            if (s.last) s.path += Math.hypot(p.x - s.last.x, p.y - s.last.y);
            s.last = p;
            s.samples++;
            s.moving += Number(p.mode === "walk");
            s.home &&= !!p.home;
            s.drawn &&= !!p.drawn;
            // A decoration's spot is the middle of its 44x30 floor, a cell's the foot of the picture.
            const foot = p.homeY + (source === "decor" ? 15 : 0);
            s.inHome += Number(Math.abs(p.x - p.homeX) < 21 && p.y < foot - 1 && p.y > foot - 29);
          }
        }
        return seen;
      },
      [source, ms] as const,
    );
  for (const [device, options, levels] of [
    ["computer", {}, ["high", "normal"]],
    ["phone", { viewport: { width: 640, height: 360 }, hasTouch: true, isMobile: true }, ["low", "ultra"]],
  ] as const) {
    const name = uniqueUser("t10");
    const context = await browser.newContext({ baseURL: TEST_CLIENT_URL, ...options });
    const page = await context.newPage();
    try {
      // As saved before pets had homes: nothing but the kind and the spot.
      await writeShopSave(name, {
        version: 1,
        money: 0,
        decorations: KINDS.map((kind, i) => ({ kind, ...at[i], rotation: 0 })),
        tiles: Object.fromEntries(KINDS.map((kind, i) => [tileKey(cells[i].cx, cells[i].cy, "structure"), `decor_${kind}`])),
      });
      await joinWithSleep(page, name, 3600);
      expect((await piecesOf(page)).map(({ kind, x, y }) => ({ kind, x, y }))).toEqual(KINDS.map((kind, i) => ({ kind, ...at[i] })));
      const c = cellRect(cells[3].cx, cells[3].cy);
      for (const level of levels) {
        await page.evaluate((level) => {
          for (const s of ["#graphics-btn", `.graphics-level[data-level=${level}]`, "#modal-close"]) document.querySelector<HTMLElement>(s)!.click();
        }, level);
        for (const [source, area, spawn] of [
          ["decor", "shop", SHOP_ENTRY_SPAWN],
          ["tile", "yard", { x: c.left, y: c.bottom + 40 }],
        ] as const) {
          await send(page, "debug_warp", spawn);
          await areaIs(page, area);
          await expect.poll(async () => (await petsOf(page)).filter((p) => p.source === source && p.drawn && p.home).length).toBe(KINDS.length);
          const seen = await watch(page, source, 8000);
          for (const kind of KINDS) {
            const where = `${kind}, ${area}, ${device} ${level}: ${JSON.stringify(seen[kind])}`;
            expect(seen[kind].path, where).toBeGreaterThanOrEqual(30);
            expect(seen[kind].home && seen[kind].drawn, where).toBe(true);
            expect(seen[kind].inHome, where).toBe(0);
          }
        }
      }
    } finally {
      await context.close();
      await cleanup(name);
    }
  }

  // Company keeps them awake: anyone in the room, or within sight in the yard. Alone they go to bed.
  const name = uniqueUser("t10s");
  const page = await (await browser.newContext({ baseURL: TEST_CLIENT_URL })).newPage();
  try {
    const [cell] = cells;
    await writeShopSave(name, {
      version: 1,
      money: 0,
      decorations: ["pet_corgi", "pet_house"].map((kind, i) => ({ kind, ...at[i], rotation: 0 })),
      tiles: { [tileKey(cell.cx, cell.cy, "structure")]: "decor_pet_rabbit" },
    });
    await joinWithSleep(page, name, 2);
    const modes = async (source: string) => (await petsOf(page)).filter((p) => p.source === source).map((p) => p.mode);
    const asleep = (source: string) => expect.poll(async () => (await modes(source)).every((m) => m === "sleep"), { timeout: 25_000 }).toBe(true);
    const awakeFor = async (source: string, ms: number) => {
      await expect.poll(async () => (await modes(source)).some((m) => m === "sleep" || m === "go_sleep"), { timeout: 15_000 }).toBe(false);
      for (const end = Date.now() + ms; Date.now() < end; await page.waitForTimeout(250)) {
        for (const mode of await modes(source)) expect(["sleep", "go_sleep"]).not.toContain(mode);
      }
    };
    // The other end of the shop.
    const { floor } = DECOR_ROOMS[0];
    await send(page, "debug_warp", { x: at[0].x > (floor.minX + floor.maxX) / 2 ? floor.minX + 60 : floor.maxX - 60, y: floor.minY + 150 });
    await areaIs(page, "shop");
    await awakeFor("decor", 5000);
    await asleep("tile"); // nobody out there
    const r = cellRect(cell.cx, cell.cy);
    await send(page, "debug_warp", { x: r.left + 400, y: r.bottom });
    await areaIs(page, "yard");
    await awakeFor("tile", 5000);
    await asleep("decor");
    const corgi = (await petsOf(page)).find((p) => p.kind === "pet_corgi")!;
    expect([corgi.x, corgi.y]).toEqual([at[0].x, at[0].y + 15 + 8]);
    await send(page, "debug_warp", { x: r.left + 800, y: r.bottom });
    await asleep("tile");
    await send(page, "debug_warp", { x: r.left + 400, y: r.bottom });
    await awakeFor("tile", 1000);
  } finally {
    await page.context().close();
    await cleanup(name);
  }
});
