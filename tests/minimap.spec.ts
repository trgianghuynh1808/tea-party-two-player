import { rm } from "node:fs/promises";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { POND_ENTRY_SPAWN, SHOP_ENTRY_SPAWN, areaOf, houseRoom, scaled } from "@boba/shared";
import { joinAsGuest, joinAsHost, shopFile, userFile, writeShopSave } from "./helpers";
import { TEST_CLIENT_URL } from "./ports";

/**
 * The little map and the big one (client/src/ui/map/, rules in shared/src/mapPlaces.ts):
 * - T1: both players go to places in several areas, from the picture and from the list, and stand where the other sees them.
 * - T2: the friend's face follows them on the little and the big map, and the little map says where they are when elsewhere.
 * - T3: a bought house turns up on the open map, can be gone into, and is gone again once sold.
 * - T4: during a shift the map says why not and nobody moves; a mini game hides the little map and closes the big one.
 * - T5: an older server (no state.mapTravel): the map opens, nothing can be pressed and nothing is sent.
 * - T6: phones (844x390, 360x800 turned): the menu opens over the little map, a tap on the big one travels, all is on screen.
 */

type Point = { x: number; y: number };
type Hook = {
  room: { roomId: string; sessionId: string; send(type: string, payload?: unknown): void };
  state: { phase: string; mapTravel: boolean; players: Map<string, Point> };
  send(type: string, payload?: unknown): void;
  playerRender(id: string): Point | null;
};
type TestWindow = { __GAME__?: Hook; __travels?: unknown[] };

let userSeq = 0;
const uniqueUser = () => `mm-${Date.now().toString(36)}-${userSeq++}`;

const send = (page: Page, type: string, payload?: unknown) => page.evaluate(([t, p]) => (window as TestWindow).__GAME__!.send(t as string, p), [type, payload] as const);
/** Where the server has this page's own player. */
const place = (page: Page): Promise<Point> =>
  page.evaluate(() => {
    const g = (window as TestWindow).__GAME__!;
    const { x, y } = g.state.players.get(g.room.sessionId)!;
    return { x, y };
  });
const myId = (page: Page) => page.evaluate(() => (window as TestWindow).__GAME__!.room.sessionId);
const placeOf = (page: Page, id: string) =>
  page.evaluate((who) => {
    const { x, y } = (window as TestWindow).__GAME__!.state.players.get(who)!;
    return { x, y };
  }, id);

const panel = (page: Page) => page.locator("#map-panel");
const tab = (page: Page, key: string) => page.locator(`.map-tab[data-key="${key}"]`);
const pin = (page: Page, id: string) => page.locator(`.map-pin[data-place="${id}"]`);

async function ready(page: Page) {
  await page.waitForFunction(() => {
    const g = (window as TestWindow).__GAME__;
    return !!g && document.querySelector<HTMLElement>("#game-loading")!.hidden && g.playerRender(g.room.sessionId) !== null;
  });
  await page.locator("#shift-overlay .link-btn").click();
}

/** A host with `save`, and a friend in the same room. */
async function two(browser: Browser, save: Record<string, unknown>, body: (host: Page, guest: Page) => Promise<void>) {
  const users = [uniqueUser(), uniqueUser()];
  const contexts = await Promise.all(users.map(() => browser.newContext({ baseURL: TEST_CLIENT_URL, viewport: { width: 1280, height: 720 } })));
  try {
    await writeShopSave(users[0], { version: 1, money: 0, decorations: [], ...save });
    const [host, guest] = await Promise.all(contexts.map((c) => c.newPage()));
    await joinAsHost(host, users[0], "Mai");
    await ready(host);
    await joinAsGuest(guest, await host.evaluate(() => (window as TestWindow).__GAME__!.room.roomId), users[1], "Khoa");
    await ready(guest);
    await body(host, guest);
  } finally {
    await Promise.all(contexts.map((c) => c.close()));
    await Promise.all(users.flatMap((u) => [rm(shopFile(u), { force: true }), rm(userFile(u), { force: true })]));
  }
}

async function openMap(page: Page, key?: string) {
  if (!(await panel(page).count())) await page.locator("#mini-map").click();
  await expect(panel(page)).toBeVisible();
  if (key) await tab(page, key).click();
}

async function arrive(page: Page, area: string) {
  await expect(panel(page)).toHaveCount(0);
  await expect.poll(async () => areaOf(await place(page))).toBe(area);
}

/** Middle of an element in page px. */
async function middle(page: Page, selector: string): Promise<Point> {
  const box = (await page.locator(selector).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test("T1: both go to places all over, from the picture and from the list", async ({ browser }) => {
  await two(browser, {}, async (host, guest) => {
    for (const [page, key, id, area] of [
      [host, "shop", "station:trash", "shop"],
      [guest, "pond", "dock", "pond"],
      [guest, "restaurant", "entry:restaurant", "restaurant"],
      [host, "livestock", "workers:livestock", "livestock"],
      [host, "yard", "door:minigame", "yard"],
    ] as const) {
      await openMap(page, key);
      await pin(page, id).click();
      await arrive(page, area);
    }
    // The garden from the list.
    await openMap(guest, "farm");
    await guest.locator('.map-row[data-place="entry:farm"]').click();
    await arrive(guest, "farm");

    // Each sees the other where they went.
    for (const [page, other] of [[host, guest], [guest, host]]) {
      const at = await place(other);
      await expect.poll(async () => placeOf(page, await myId(other))).toEqual(at);
    }
    // Nobody fell through a door on landing, and walking still works.
    await host.waitForTimeout(800);
    const before = await place(host);
    expect(areaOf(before)).toBe("yard");
    await host.keyboard.down("s");
    await host.waitForTimeout(500);
    await host.keyboard.up("s");
    expect((await place(host)).y).toBeGreaterThan(before.y + 30);
  });
});

test("T2: the friend moves on both maps, and the little one says where they are", async ({ browser }) => {
  await two(browser, {}, async (host, guest) => {
    await send(guest, "debug_warp", { x: -200, y: 1700 });
    await send(host, "debug_warp", { x: 100, y: 1700 });
    await expect(host.locator("#mini-map .map-face:visible")).toHaveCount(2);
    await expect(host.locator(".mini-map-friend")).toBeHidden();

    await openMap(host, "yard");
    await expect(host.locator(".map-stage .map-face:visible")).toHaveCount(2);
    const friend = ".map-stage .map-face:not(.mine)";
    const mini = "#mini-map .map-face:not(.mine)";
    await expect.poll(async () => (await place(guest)).x).toBe(-200);
    await host.waitForTimeout(1000);
    const [big0, mini0] = [await middle(host, friend), await middle(host, mini)];
    await guest.keyboard.down("d");
    await guest.waitForTimeout(900);
    // While they still walk.
    const [big1, mini1] = [await middle(host, friend), await middle(host, mini)];
    await guest.keyboard.up("d");
    expect(big1.x).toBeGreaterThan(big0.x + 10);
    expect(Math.abs(big1.y - big0.y)).toBeLessThan(6);
    expect(mini1.x).toBeGreaterThan(mini0.x + 8);

    await send(guest, "debug_warp", POND_ENTRY_SPAWN);
    await expect(host.locator(".map-stage .map-face:visible")).toHaveCount(1);
    await expect(host.locator(".map-person", { hasNotText: "Bạn" }).locator("small")).toHaveText("Ao cá");
    await expect(host.locator(".mini-map-friend")).toContainText("Ao cá");
    // Their card opens the sheet they are on.
    await host.locator(".map-person", { hasNotText: "Bạn" }).click();
    await expect(tab(host, "pond")).toHaveAttribute("aria-pressed", "true");
    await expect(host.locator(friend)).toBeVisible();
    await host.keyboard.press("Escape");
    await expect(panel(host)).toHaveCount(0);
  });
});

test("T3: a bought house turns up, can be gone into, and goes away when it is sold", async ({ browser }) => {
  await two(browser, { money: scaled(1_000_000) }, async (host, guest) => {
    await openMap(guest);
    await expect(tab(guest, "house:0")).toHaveCount(0);
    await send(host, "house_action", { action: "buy", kind: "tent", slot: 0, cx: 12, cy: 12 });
    await expect(tab(guest, "house:0")).toHaveText("Lều vải");
    await expect(pin(guest, "door:house:0")).toBeVisible();
    await expect(tab(guest, "house:1")).toHaveCount(0);

    await tab(guest, "house:0").click();
    await pin(guest, "entry:house:0").click();
    await arrive(guest, "house");
    const room = houseRoom(0, "tent");
    const at = await place(guest);
    expect(at.x > room.x && at.x < room.x + room.width && at.y > room.y && at.y < room.y + room.height).toBe(true);

    await openMap(host, "house:0");
    await expect(host.locator(".map-stage .map-face:not(.mine)")).toBeVisible();
    await send(host, "house_action", { action: "sell", from: "tent", slot: 0 });
    await expect(tab(host, "house:0")).toHaveCount(0);
    await expect(tab(host, "yard")).toHaveAttribute("aria-pressed", "true");
  });
});

test("T4: a shift and a mini game", async ({ browser }) => {
  await two(browser, {}, async (host, guest) => {
    await send(host, "start_shift", { venue: "shop" });
    await expect.poll(() => guest.evaluate(() => (window as TestWindow).__GAME__!.state.phase)).toBe("playing");
    await openMap(guest, "pond");
    const before = await place(guest);
    await pin(guest, "dock").click();
    await expect(guest.locator(".map-note")).toHaveText("Đang trong ca làm, hết ca rồi hãy đi nhé");
    await expect(guest.locator('.map-note[data-tone="bad"]')).toBeVisible();
    await guest.waitForTimeout(500);
    expect(await place(guest)).toEqual(before);
    expect(areaOf(before)).toBe("shop");

    await send(guest, "debug_warp", { x: 7600, y: 300 });
    await expect(panel(guest)).toHaveCount(0);
    await expect(guest.locator("#mini-map")).toBeHidden();
    await expect(host.locator("#mini-map .map-face:visible")).toHaveCount(1);
  });
});

test("T5: an older server: the map is only for looking", async ({ browser }) => {
  await two(browser, {}, async (host) => {
    await host.evaluate(() => {
      const w = window as TestWindow;
      const { room, state } = w.__GAME__!;
      Object.defineProperty(state, "mapTravel", { value: undefined });
      const real = room.send.bind(room);
      w.__travels = [];
      room.send = (type, payload) => {
        if (type === "map_travel") w.__travels!.push(payload);
        real(type, payload);
      };
    });
    await openMap(host, "shop");
    await expect(host.locator(".map-pin").first()).toBeDisabled();
    await expect(host.locator(".map-pin:enabled, .map-list [data-place]:enabled")).toHaveCount(0);
    await expect(host.locator(".map-note")).toHaveText("");
    await pin(host, "station:trash").click({ force: true });
    await host.waitForTimeout(300);
    expect(await host.evaluate(() => (window as TestWindow).__travels)).toEqual([]);
  });
});

for (const size of [{ width: 844, height: 390 }, { width: 360, height: 800 }]) {
  test(`T6: phone ${size.width}x${size.height}`, async ({ browser }) => {
    const user = uniqueUser();
    const context = await browser.newContext({ baseURL: TEST_CLIENT_URL, viewport: size, hasTouch: true, isMobile: true });
    try {
      const page = await context.newPage();
      // The first tap would go fullscreen and resize the page.
      await page.addInitScript(() => {
        Element.prototype.requestFullscreen = () => Promise.reject(new Error("off in tests"));
      });
      await joinAsHost(page, user);
      await page.waitForFunction(() => document.querySelector<HTMLElement>("#game-loading")!.hidden);
      await page.locator("#shift-overlay .link-btn").tap();

      // tap() fails when something else would get the press.
      await page.locator("#menu-btn").tap();
      await expect(page.locator("#game-menu")).toHaveClass(/open/);
      await page.locator("#leave-btn").tap({ trial: true });
      await page.locator("#menu-btn").tap();

      await page.locator("#mini-map").tap();
      for (const key of ["yard", "shop", "restaurant", "pond", "farm", "livestock"]) {
        await tab(page, key).tap();
        const off = await page.evaluate(() => {
          const stage = document.querySelector(".map-stage")!.getBoundingClientRect();
          const within = (r: DOMRect, b: { left: number; top: number; right: number; bottom: number }) => r.left >= b.left - 2 && r.top >= b.top - 2 && r.right <= b.right + 2 && r.bottom <= b.bottom + 2;
          const names = [...document.querySelectorAll<HTMLElement>(".map-name:not(.quiet)")];
          const boxes = names.map((el) => el.getBoundingClientRect());
          const clash = boxes.flatMap((a, i) => boxes.slice(i + 1).flatMap((b, j) => (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1 ? [`${names[i].textContent} over ${names[i + 1 + j].textContent}`] : [])));
          return [...(within(stage, { left: 0, top: 0, right: innerWidth, bottom: innerHeight }) ? [] : ["stage"]), ...names.filter((_, i) => !within(boxes[i], stage)).map((el) => el.textContent!), ...clash];
        });
        expect(off, key).toEqual([]);
      }
      await tab(page, "shop").tap();
      await pin(page, "entry:shop").tap();
      await arrive(page, "shop");
      const at = await place(page);
      expect(Math.hypot(at.x - SHOP_ENTRY_SPAWN.x, at.y - SHOP_ENTRY_SPAWN.y)).toBeLessThan(80);
    } finally {
      await context.close();
      await rm(shopFile(user), { force: true });
      await rm(userFile(user), { force: true });
    }
  });
}
