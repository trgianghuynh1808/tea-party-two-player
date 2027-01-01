import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  ALL_STATIONS, findInteractTarget, getDrink, MAX_PLAYERS, MINIGAME_ENTER_ZONE, MINIGAME_GATE_DOOR_X, PLAYER_COLORS, PLAYER_RADIUS, resolveCollisions, YARD,
  type Player, type StationDef,
} from "@boba/shared";
import { joinAsGuest, joinAsHost } from "./helpers";
import { startOwnClient, startOwnServer } from "./ownServer";

/**
 * Rooms of more than two in real browsers, on a server with short shifts and a client of its own (rules:
 * unit-tests/rooms/five-players-room.test.ts; lag in numbers: scripts/room-load.mts):
 * - T1: 5 sessions: everybody is in and in their own color; they walk and talk at once and everyone sees all of it; a shift, in
 *   which one drops out and comes back to their seat and another serves a drink; the money is split five ways. No page errors.
 * - T2: 3 sessions: one picks whom to ask to the mini game; only that one is asked, the third goes on and reads why they can't play.
 */

const SHIFT_SECONDS = 45;

type Hook = {
  room: { roomId: string; sessionId: string };
  state: {
    phase: string;
    shiftEarnings: number;
    servedCount: number;
    players: Map<string, Player>;
    stations: { get(id: string): { item: string; progress: number } | undefined };
  };
  send(type: string, payload?: unknown): void;
  playerRender(id: string): { x: number; y: number } | null;
  mapFrameStats(): { area: string } | null;
};
type Win = { __GAME__?: Hook };

let dataDir = "";
let server: Awaited<ReturnType<typeof startOwnServer>> | undefined;
let client: Awaited<ReturnType<typeof startOwnClient>> | undefined;
test.beforeAll(async () => {
  test.setTimeout(120_000);
  dataDir = await mkdtemp(path.join(tmpdir(), "boba-five-e2e-"));
  await mkdir(path.join(dataDir, "events"), { recursive: true });
  await writeFile(path.join(dataDir, "events", "config.json"), JSON.stringify({ noel: { enabled: false }, tet: { enabled: false } }));
  process.env.SHIFT_SECONDS = String(SHIFT_SECONDS); // startOwnServer hands the environment on
  try {
    server = await startOwnServer(dataDir);
  } finally {
    delete process.env.SHIFT_SECONDS;
  }
  client = await startOwnClient(server.url);
});
test.afterAll(async () => {
  await client?.stop();
  await server?.stop();
  await rm(dataDir, { recursive: true, force: true });
});

let seq = 0;
async function withPlayers(browser: Browser, count: number, body: (pages: Page[], names: string[], watch: (page: Page) => Page) => Promise<void>) {
  const names = Array.from({ length: count }, () => `ban${++seq}-${Date.now().toString(36).slice(-5)}`);
  const errors: string[] = [];
  const watch = (page: Page) => page.on("pageerror", (e) => errors.push(String(e)));
  const contexts = await Promise.all(names.map(() => browser.newContext({ baseURL: client!.url, viewport: { width: 1280, height: 720 } })));
  try {
    const pages: Page[] = [];
    for (const [i, context] of contexts.entries()) {
      const page = watch(await context.newPage());
      if (i === 0) await joinAsHost(page, names[0]);
      else await joinAsGuest(page, await roomOf(pages[0]), names[i], (["Mai", "Linh", "Khoa", "Tuấn"] as const)[i % 4]);
      await playing(page);
      pages.push(page);
    }
    await body(pages, names, watch);
    expect(errors).toEqual([]);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
}

const roomOf = (page: Page) => page.evaluate(() => (window as Win).__GAME__!.room.roomId);
const idOf = (page: Page) => page.evaluate(() => (window as Win).__GAME__!.room.sessionId);
const send = (page: Page, type: string, payload?: unknown) => page.evaluate(([t, p]) => (window as Win).__GAME__!.send(t as string, p), [type, payload]);
const phase = (page: Page) => page.evaluate(() => (window as Win).__GAME__!.state.phase);
const area = (page: Page) => page.evaluate(() => (window as Win).__GAME__!.mapFrameStats()?.area);
/** Everybody as `page` knows them, by name. */
const people = (page: Page) =>
  page.evaluate(() =>
    Object.fromEntries(
      [...(window as Win).__GAME__!.state.players.values()].map((p) => [p.name, { x: p.x, y: p.y, color: p.colorIndex, online: p.online, held: p.heldItem, share: p.shiftShare, money: p.money }]),
    ),
  );
/** Where `page` draws each of these players. */
const drawn = (page: Page, ids: string[]) =>
  page.evaluate((list) => list.map((id) => ({ x: (window as Win).__GAME__!.playerRender(id)!.x, y: (window as Win).__GAME__!.playerRender(id)!.y })), ids);

async function playing(page: Page) {
  await expect(page.locator("#game-loading")).toBeHidden({ timeout: 30_000 });
  await page.waitForFunction(() => {
    const g = (window as Win).__GAME__;
    return !!g?.playerRender(g.room.sessionId);
  });
}

/** Stand where the action button uses this station, and press it. */
async function use(page: Page, name: string, id: string) {
  const def: StationDef = ALL_STATIONS.find((s) => s.id === id)!;
  const [dx, dy] = [def.width / 2 + PLAYER_RADIUS + 1, def.height / 2 + PLAYER_RADIUS + 1];
  const at = [[0, dy], [0, -dy], [dx, 0], [-dx, 0]]
    .map(([x, y]) => ({ x: def.x + x, y: def.y + y }))
    .find((p) => {
      const free = resolveCollisions(p);
      const target = findInteractTarget(p, [], [], "down");
      return free.x === p.x && free.y === p.y && target?.type === "station" && target.def.id === id;
    })!;
  await send(page, "debug_warp", at);
  await expect.poll(async () => { const p = (await people(page))[name]; return Math.hypot(p.x - at.x, p.y - at.y); }).toBeLessThan(4);
  await send(page, "interact");
}

test("T1: five play together: walk, talk, a shift with somebody dropping out and coming back, equal shares", async ({ browser }) => {
  test.setTimeout(300_000);
  await withPlayers(browser, MAX_PLAYERS, async (pages, names, watch) => {
    const [host] = pages;
    const ids = await Promise.all(pages.map(idOf));
    for (const page of pages) {
      await expect.poll(async () => Object.keys(await people(page)).sort()).toEqual([...names].sort());
      await expect(page.locator("#player-count")).toContainText("5/5");
    }
    expect(Object.values(await people(host)).map((p) => p.color).sort()).toEqual(PLAYER_COLORS.map((_, i) => i));

    // All walk at the same time, with real keys; every screen ends up with everyone at the same places.
    const before = await drawn(host, ids);
    const keys = ["ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "ArrowDown"];
    await Promise.all(
      pages.map(async (page, i) => {
        await page.locator("#game-wrap canvas").first().focus().catch(() => {});
        await page.keyboard.down(keys[i]);
        await page.waitForTimeout(900);
        await page.keyboard.up(keys[i]);
      }),
    );
    await expect
      .poll(async () => {
        const views = await Promise.all(pages.map((page) => drawn(page, ids)));
        return Math.max(...views.flatMap((view) => view.map((p, i) => Math.hypot(p.x - views[0][i].x, p.y - views[0][i].y))));
      })
      .toBeLessThan(2);
    const after = await drawn(host, ids);
    for (const [i, p] of after.entries()) expect(Math.hypot(p.x - before[i].x, p.y - before[i].y), `${names[i]} walked`).toBeGreaterThan(20);

    // Side by side in the street (a bubble shows only while its speaker is in view), all talk at the same time: five bubbles on every screen.
    await Promise.all(pages.map((page, i) => send(page, "debug_warp", { x: -1240 + i * 70, y: YARD.y + 480 })));
    for (const page of pages) {
      await expect.poll(async () => (await drawn(page, ids)).every((p, i) => Math.hypot(p.x - (-1240 + i * 70), p.y - (YARD.y + 480)) < 4)).toBe(true);
      await page.locator("#shift-overlay .link-btn").click(); // the board covers them
    }
    for (const page of pages) await page.locator("#chat-btn").click();
    for (const [i, page] of pages.entries()) await page.locator(".chat-input").fill(`chào từ ${names[i]}`);
    await Promise.all(pages.map((page) => page.locator(".chat-input").press("Enter")));
    await Promise.all(pages.map((page) => Promise.all(names.map((name) => expect(page.locator(".chat-bubble", { hasText: `chào từ ${name}` })).toBeVisible()))));
    await host.screenshot({ path: ".claude/screenshots/five-players-chat.png" });
    for (const page of pages) for (const name of names) await expect(page.locator(".chat-message p", { hasText: `chào từ ${name}` })).toHaveCount(1);
    for (const page of pages) await page.locator(".chat-close").click();

    await send(host, "start_shift", { venue: "shop" });
    for (const page of pages) await expect.poll(() => phase(page)).toBe("playing");
    for (const page of pages) await expect.poll(() => area(page)).toBe("shop");

    // The fifth's tab is gone. The others see it, the seat stays theirs, and the link brings them back in the middle of the shift.
    const away = names[4];
    const context = pages[4].context();
    const link = `/?test=1&room=${encodeURIComponent(await roomOf(host))}`;
    const color = (await people(host))[away].color;
    await pages[4].close();
    for (const page of pages.slice(0, 4)) await expect.poll(async () => (await people(page))[away].online).toBe(false);

    // Meanwhile the second serves a drink.
    const [, barista] = pages;
    const lemonade = getDrink("lemonade")!;
    await send(barista, "debug_order", { drinks: [lemonade.id] });
    await use(barista, names[1], "cup_shelf_2");
    await expect.poll(async () => (await people(barista))[names[1]].held).toBe("cup");
    await use(barista, names[1], "lemon");
    await barista.waitForFunction(() => (window as Win).__GAME__!.state.stations.get("lemon")!.progress >= 1);
    await use(barista, names[1], "lemon");
    await expect.poll(async () => (await people(barista))[names[1]].held).toBe("cup:lemon");
    await use(barista, names[1], "delivery_counter");
    await expect.poll(async () => (await people(barista))[names[1]].held).toBe("");
    // At least: the shop's own staff may have served others.
    for (const page of pages.slice(0, 4)) await expect.poll(() => page.evaluate(() => (window as Win).__GAME__!.state.servedCount)).toBeGreaterThanOrEqual(1);

    const back = (pages[4] = watch(await context.newPage()));
    await back.goto(link);
    await back.waitForFunction(() => !!(window as Win).__GAME__);
    await playing(back);
    expect(await phase(back)).toBe("playing");
    for (const page of pages) {
      await expect.poll(async () => Object.values(await people(page)).map((p) => p.online)).toEqual(Array(5).fill(true));
      expect((await people(page))[away].color).toBe(color);
    }

    // Closing time: five shares, at most a dollar apart, which add up to what the shift made.
    for (const page of pages) await expect.poll(() => phase(page), { timeout: (SHIFT_SECONDS + 15) * 1000 }).toBe("ended");
    const total = await host.evaluate(() => (window as Win).__GAME__!.state.shiftEarnings);
    const shares = Object.values(await people(host)).map((p) => p.share);
    expect(total).toBeGreaterThanOrEqual(lemonade.price);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(total);
    expect(Math.max(...shares) - Math.min(...shares)).toBeLessThanOrEqual(1);
    for (const page of pages) {
      await expect(page.locator("#shift-overlay")).toContainText("Chia đều cho 5 người");
      await expect(page.locator("#shift-overlay .share")).toHaveCount(5);
    }
    // All of the card is in view, also on a small phone, and the weather doesn't cover its title.
    for (const [width, height] of [[1280, 720], [640, 360]]) {
      await host.setViewportSize({ width, height });
      await host.waitForTimeout(500);
      await host.screenshot({ path: `.claude/screenshots/five-players-shares-${width}x${height}.png` });
      const fit = await host.evaluate(() => {
        const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
        const [card, title, weather] = [box(".shift-card.results"), box(".shift-card.results h2"), box("#weather-hud")];
        const names = [...document.querySelectorAll(".shift-card.results .share")];
        return {
          inside: card.top >= 0 && card.bottom <= innerHeight && card.left >= 0 && card.right <= innerWidth,
          clear: title.top >= weather.bottom || title.bottom <= weather.top || title.left >= weather.right || title.right <= weather.left,
          shares: names.every((row) => row.scrollWidth <= row.clientWidth && row.getBoundingClientRect().bottom <= card.bottom),
        };
      });
      expect(fit, `${width}x${height}`).toMatchObject({ inside: true, clear: true, shares: true });
    }
  });
});

test("T2: with three in the room, one picks whom to ask to the mini game; the third is left alone", async ({ browser }) => {
  test.setTimeout(180_000);
  await withPlayers(browser, 3, async ([a, b, c], names) => {
    const stepOnMat = (page: Page, x = 0) => send(page, "debug_warp", { x: MINIGAME_GATE_DOOR_X + x, y: MINIGAME_ENTER_ZONE.top + 14 });
    await stepOnMat(a);
    const friends = a.locator("#minigame-panel .minigame-friend");
    await expect(friends).toHaveText([names[1], names[2]]);
    await friends.filter({ hasText: names[2] }).click();
    await a.locator("#minigame-panel .minigame-play").click();
    await expect(c.locator("#minigame-invite")).toBeVisible();
    await expect(b.locator("#minigame-invite")).toBeHidden();
    await c.locator("#minigame-accept").click();
    for (const page of [a, c]) await expect.poll(() => area(page)).toBe("minigame");
    expect(await area(b)).toBe("yard");

    await stepOnMat(b);
    await expect(b.locator("#minigame-panel .minigame-why")).toContainText("đang chơi");
    await expect(b.locator("#minigame-panel .minigame-play")).toBeDisabled();
    await expect(b.locator("#minigame-section")).toBeHidden();
    await a.locator("#minigame-leave").click();
    for (const page of [a, c]) await expect.poll(() => area(page)).toBe("yard");
  });
});
