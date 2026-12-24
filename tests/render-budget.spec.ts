import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test, type Browser, type BrowserContextOptions, type CDPSession, type Page } from "@playwright/test";
import {
  BUILD_TILES,
  DECORATION_CATALOG,
  FARM_BIRD_MAX,
  FARM_BIRD_MAX_LEVEL,
  FARM_BUILD_COL0,
  FARM_BUILD_COLS,
  FARM_BUILD_ROW0,
  FARM_BUILD_ROWS,
  FARM_CROPS,
  FARM_WORKER_MAX,
  GIFT_BOX_MAX,
  HOUSE,
  HOUSES,
  HOUSE_ENTRY_SPAWN,
  LIVESTOCK,
  LIVESTOCK_YARD_SPAWN,
  NOEL_ACTIVE,
  NOEL_ALL_PARTS,
  RESTAURANT,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  canBuildCell,
  canPlaceDecoration,
  decorationsForSale,
  emptyFarmSave,
  houseDoor,
  houseRect,
  tileKey,
  type Area,
} from "@boba/shared";
import { shopIdOf, submitPlayerName } from "./helpers";
import { fullLivestock } from "./livestockSave";
import { OWN_ADMIN_TOKEN, startOwnClient, startOwnServer, type OwnServer } from "./ownServer";

/**
 * What a frame costs on a phone with a full save, in counts (never in ms: those depend on the machine). The world is one
 * scene, so anything drawn off screen, or cut into triangles again on every frame, shows up here in every place.
 * On servers of its own: the event is switched on, and leaving rooms is watched from a page nobody else uses.
 */
const MAX_DRAWS = 150;
const MAX_VERTICES = 10_000;
const MAX_ALLOCATED_KB = 600;

/** The biggest house, right of the built land: "yard, built land" sees nearly all of it. */
const CASTLE = { kind: "castle", cx: 28, cy: 22 };
const PLACES: { name: string; area: Area; x: number; y: number }[] = [
  { name: "shop", area: "shop", x: 480, y: 480 },
  { name: "restaurant", area: "restaurant", x: 1900, y: 540 },
  { name: "yard, shop front", area: "yard", x: 260, y: 1500 },
  { name: "yard, restaurant front", area: "yard", x: -620, y: 1420 },
  { name: "yard, built land", area: "yard", x: 1080, y: 1980 },
  { name: "garden", area: "farm", x: 4680, y: 200 },
  { name: "pond", area: "pond", x: 3480, y: 110 },
  { name: "yard, livestock gate", area: "yard", x: LIVESTOCK_YARD_SPAWN.x, y: LIVESTOCK_YARD_SPAWN.y },
  { name: "livestock farm", area: "livestock", x: LIVESTOCK.x + 430, y: 332 },
  { name: "yard, castle door", area: "yard", ...houseDoor(CASTLE)!.outsideSpawn },
  { name: "house", area: "house", ...HOUSE_ENTRY_SPAWN },
];
const HOUSE_PIECES = 40;
const HOUSE_PETS = ["pet_corgi", "pet_rabbit", "pet_duckling"];
const NOEL_FURNITURE = DECORATION_CATALOG.filter((d) => d.event === "noel");
const PETS = decorationsForSale().filter((d) => d.pet).map((d) => d.kind);
/** No longer sold, still in older saves: it sleeps in its house under a "z z" text. */
const HOUSE_CAT = "pet_house";
/** On the open ground left of the built land, in view from "yard, shop front". */
const GIFT_BOXES = [-180, -100, -20].map((x) => ({ x, y: 1660 }));
const DAY = 0;
const NIGHT = 1;

const PHONE = {
  viewport: { width: 640, height: 360 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
  userAgent: "Mozilla/5.0 (Linux; Android 13; SM-A135F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36",
};

type Probe = { draws: number; vertices: number; frames: number; contexts: WeakRef<object>[]; listeners(): Record<string, number> };
type Hook = {
  send(type: string, payload?: unknown): void;
  room: { roomId: string };
  state: { giftBoxes: { size: number }; house: { kind: string; cx: number; cy: number }; players: { size: number } };
  house(): { kind: string; visible: boolean; box: { left: number; top: number; right: number; bottom: number } | null } | null;
  furniture(): { kind: string; textureKey?: string }[];
  pets(): { id: string; kind: string; mode: string; source: string; drawn?: boolean }[];
  mapFrameStats(): { area: Area } | null;
  livestock(): { ready: boolean; animals: { shown: boolean }[]; workers: { shown: boolean; dressed: boolean }[] } | null;
  textureStats(): { pending: boolean } | null;
};
type ProbedWindow = { __PROBE__: Probe; __GAME__?: Hook };

/** Runs in the page before anything else: counts what reaches WebGL, live WebGL contexts, and window / document listeners. */
function probe() {
  const live: Probe = { draws: 0, vertices: 0, frames: 0, contexts: [], listeners: () => ({}) };
  (window as unknown as ProbedWindow).__PROBE__ = live;
  for (const { prototype } of [WebGLRenderingContext, WebGL2RenderingContext] as { prototype: WebGLRenderingContext }[]) {
    const { drawArrays, drawElements } = prototype;
    prototype.drawArrays = function (mode, first, count) {
      live.draws += 1;
      live.vertices += count;
      drawArrays.call(this, mode, first, count);
    };
    prototype.drawElements = function (mode, count, type, offset) {
      live.draws += 1;
      live.vertices += count;
      drawElements.call(this, mode, count, type, offset);
    };
  }
  const { getContext } = HTMLCanvasElement.prototype;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: [string, unknown?]) {
    const context = getContext.apply(this, args as never) as object | null;
    if (context && args[0].includes("webgl") && !live.contexts.some((c) => c.deref() === context)) live.contexts.push(new WeakRef(context));
    return context;
  } as typeof getContext;
  const held = new Map<unknown, Set<string>>();
  let ids = 0;
  const idOf = new WeakMap<object, number>();
  for (const target of [window, document]) {
    const { addEventListener, removeEventListener } = target;
    const keyOf = (type: string, fn: object, options: unknown) => {
      if (!idOf.has(fn)) idOf.set(fn, ids++);
      return `${type}/${idOf.get(fn)}/${typeof options === "object" && options ? !!(options as AddEventListenerOptions).capture : !!options}`;
    };
    held.set(target, new Set());
    target.addEventListener = function (this: Window, type: string, fn: EventListener, options?: AddEventListenerOptions) {
      if (fn && !options?.once) held.get(target)!.add(keyOf(type, fn, options));
      addEventListener.call(this, type, fn, options);
    } as typeof target.addEventListener;
    target.removeEventListener = function (this: Window, type: string, fn: EventListener, options?: EventListenerOptions) {
      if (fn) held.get(target)!.delete(keyOf(type, fn, options));
      removeEventListener.call(this, type, fn, options);
    } as typeof target.removeEventListener;
  }
  live.listeners = () => {
    const count: Record<string, number> = {};
    for (const [target, keys] of held) {
      for (const key of keys) {
        const name = `${target === window ? "window" : "document"} ${key.split("/")[0]}`;
        // Phaser itself never removes this one (VisibilityHandler); it only holds the old game's emptied event emitter.
        if (name === "document visibilitychange") continue;
        count[name] = (count[name] ?? 0) + 1;
      }
    }
    return count;
  };
  const frame = () => {
    live.frames += 1;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/** Money, both buildings furnished, a built yard, a garden and a livestock farm with everything in them. */
function fullSave(): Record<string, unknown> {
  const now = Date.now();
  let seed = 42;
  const random = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const decorations: { id: string; kind: string; x: number; y: number; rotation: number }[] = [];
  const catalog = DECORATION_CATALOG.filter((d) => d.image && !d.retired);
  const furnish = (box: { x: number; y: number; width: number; height: number }, count: number, only?: string) => {
    const until = decorations.length + count;
    for (let tries = 0; tries < 60_000 && decorations.length < until; tries++) {
      const kind = only ?? catalog[Math.floor(random() * catalog.length)].kind;
      const x = Math.round((box.x + random() * box.width) / 10) * 10;
      const y = Math.round((box.y + random() * box.height) / 10) * 10;
      if (canPlaceDecoration(kind, x, y, decorations, undefined, 0)) decorations.push({ id: `d${decorations.length}`, kind, x, y, rotation: 0 });
    }
  };
  const shop = { x: 0, y: 0, width: WORLD_WIDTH, height: WORLD_HEIGHT };
  for (const { kind } of NOEL_FURNITURE) furnish(shop, 1, kind);
  for (const kind of [...PETS, HOUSE_CAT]) furnish(shop, 1, kind);
  furnish(shop, 25 - decorations.length);
  furnish(RESTAURANT, 25);
  const before = decorations.length;
  for (const kind of HOUSE_PETS) furnish(HOUSE, 1, kind);
  furnish(HOUSE, before + HOUSE_PIECES - decorations.length);
  expect(decorations.length - before, "pieces in the house").toBe(HOUSE_PIECES);

  const tiles: Record<string, string> = {};
  const props = BUILD_TILES.filter((t) => t.shape === "prop" && !t.retired).map((t) => t.kind);
  let prop = 0;
  for (let cy = 14; cy < 30; cy++) {
    for (let cx = 2; cx < 26; cx++) {
      if (!canBuildCell(cx, cy)) continue;
      tiles[tileKey(cx, cy, "floor")] = ["floor_wood", "floor_stone", "path_dirt", "floor_pink"][(cx >> 2) % 4];
      if ((cx + cy * 3) % 5 === 0) tiles[tileKey(cx, cy, "structure")] = props[prop++ % props.length];
    }
  }
  for (let cx = 2; cx < 26; cx++) if (canBuildCell(cx, 31)) tiles[tileKey(cx, 31, "structure")] = cx % 6 ? "fence" : "wall_brick";
  let inGarden = 0;
  for (let cy = FARM_BUILD_ROW0; cy < FARM_BUILD_ROW0 + FARM_BUILD_ROWS; cy++) {
    for (let cx = FARM_BUILD_COL0; cx < FARM_BUILD_COL0 + FARM_BUILD_COLS; cx++) {
      if (inGarden < 12 && (cx + cy) % 4 === 0 && canBuildCell(cx, cy)) tiles[tileKey(cx, cy, "structure")] = props[(inGarden++ * 7) % props.length];
    }
  }

  // A house on cells of its own, furnished like the shop.
  const house = { kind: housesForSale()[0].id, cx: 25, cy: 14 };
  for (const key of Object.keys(tiles)) {
    const { cx, cy, layer } = parseTileKey(key)!;
    if (houseBlocksTile(house, cx, cy, layer)) delete tiles[key];
  }

  const farm = emptyFarmSave(now);
  farm.plots.forEach((plot, i) => {
    const phase = (["sown", "mature", "ripe"] as const)[i % 3];
    Object.assign(plot, {
      owned: true,
      tilled: true,
      crop: { species: FARM_CROPS[i % FARM_CROPS.length].id, phase, phaseEndsAt: phase === "mature" ? now + 20_000 : 0 },
      pest: i % 3 === 1,
    });
  });
  for (const crop of FARM_CROPS) farm.storage.seeds[crop.id] = 500;
  for (let i = 0; i < FARM_WORKER_MAX; i++) farm.workers.push({ nextActAt: now, appearance: i % 2 ? "sunflower" : "mushroom" });
  for (let i = 0; i < FARM_BIRD_MAX; i++) farm.birds.push({ level: 1 + (i % FARM_BIRD_MAX_LEVEL), nextActAt: now });
  return { version: 1, money: 500_000, rodLevel: 5, decorations, tiles, tileRotations: {}, caught: {}, farm, house: CASTLE, livestock: fullLivestock(now) };
}

// Recording a trace runs code of its own in the page, which would count as the game's.
test.use({ trace: "off" });

let dataDir = "";
let server: OwnServer | undefined;
let client: OwnServer | undefined;
let userSeq = 0;

test.beforeAll(async () => {
  test.setTimeout(120_000);
  dataDir = await mkdtemp(path.join(tmpdir(), "boba-budget-"));
  server = await startOwnServer(dataDir);
  client = await startOwnClient(server.url);
});
test.afterAll(async () => {
  await client?.stop();
  await server?.stop();
  await rm(dataDir, { recursive: true, force: true });
});

async function setNoel(on: boolean) {
  const res = await fetch(`${server!.url}/admin/events/noel`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${OWN_ADMIN_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ enabled: on, theme: on, snow: on, startAt: null, endAt: null, gift: { enabled: false } }),
  });
  expect(res.status).toBe(200);
}

/** Press "Tạo phòng" and wait until everything of the room is loaded and drawn. */
async function enterRoom(page: Page) {
  await page.evaluate(() => document.querySelector<HTMLButtonElement>("#create-btn")!.click());
  await page.waitForFunction(
    () => {
      const game = (window as unknown as ProbedWindow).__GAME__;
      return !!game?.mapFrameStats() && game.textureStats()?.pending === false && document.querySelector<HTMLElement>("#game-loading")!.hidden;
    },
    null,
    { timeout: 90_000 },
  );
}

async function leaveRoom(page: Page) {
  await page.evaluate(() => document.querySelector<HTMLButtonElement>("#leave-btn")!.click());
  await expect(page.locator("#lobby-main")).toBeVisible();
}

/** A phone with a full save, in the lobby. */
async function openPhone(browser: Browser, device: BrowserContextOptions = PHONE): Promise<{ page: Page; cdp: CDPSession; errors: string[] }> {
  const user = `rb-${Date.now().toString(36)}-${userSeq++}`;
  await mkdir(path.join(dataDir, "shops"), { recursive: true });
  await writeFile(path.join(dataDir, "shops", `${shopIdOf(user)}.json`), JSON.stringify(fullSave()), "utf8");
  const page = await (await browser.newContext(device)).newPage();
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.addInitScript(probe);
  await page.goto(`${client!.url}/?test=1&petSleepSeconds=2`);
  await submitPlayerName(page, user);
  return { page, cdp: await page.context().newCDPSession(page), errors };
}

type HeapNode = { selfSize: number; children: HeapNode[] };
const sizeOf = (node: HeapNode): number => node.children.reduce((sum, child) => sum + sizeOf(child), node.selfSize);

/** Averages per frame over two seconds, garbage included. */
async function frameCost(page: Page, cdp: CDPSession) {
  await cdp.send("HeapProfiler.startSampling", {
    samplingInterval: 4096,
    includeObjectsCollectedByMajorGC: true,
    includeObjectsCollectedByMinorGC: true,
  });
  const cost = await page.evaluate(async () => {
    const live = (window as unknown as ProbedWindow).__PROBE__;
    const { draws, vertices, frames } = live;
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const n = Math.max(1, live.frames - frames);
    return { frames: live.frames - frames, draws: (live.draws - draws) / n, vertices: (live.vertices - vertices) / n };
  });
  const { profile } = await cdp.send("HeapProfiler.stopSampling");
  return { ...cost, allocatedKB: sizeOf(profile.head) / Math.max(1, cost.frames) / 1000 };
}

const send = (page: Page, type: string, payload: unknown) =>
  page.evaluate(([t, p]) => (window as unknown as ProbedWindow).__GAME__!.send(t as string, p), [type, payload] as const);

/** Three gift boxes at GIFT_BOXES; clears the yard first, one may have fallen by itself. */
async function dropGiftBoxes(page: Page) {
  const boxes = () => page.evaluate(() => (window as unknown as ProbedWindow).__GAME__!.state.giftBoxes.size);
  await send(page, "debug_noel", { parts: NOEL_ACTIVE });
  await expect.poll(boxes, { timeout: 15_000 }).toBe(0);
  await send(page, "debug_noel", { parts: NOEL_ALL_PARTS });
  for (const at of GIFT_BOXES) await send(page, "debug_gift_box", at);
  await page.waitForTimeout(500); // long enough for the server to take away one that can't lie there
  expect(await boxes()).toBe(GIFT_BOX_MAX);
}

/** A second player in the same room, standing in the house for good. */
async function joinInHouse(browser: Browser, host: Page): Promise<Page> {
  const roomId = await host.evaluate(() => (window as unknown as ProbedWindow).__GAME__!.room.roomId);
  const page = await (await browser.newContext({ viewport: { width: 640, height: 360 } })).newPage();
  await page.goto(`${client!.url}/?test=1&room=${encodeURIComponent(roomId)}`);
  await submitPlayerName(page, `rg-${Date.now().toString(36)}-${userSeq++}`);
  await page.waitForFunction(() => !!(window as unknown as ProbedWindow).__GAME__?.mapFrameStats(), null, { timeout: 90_000 });
  await send(page, "debug_warp", { x: HOUSE_ENTRY_SPAWN.x + 60, y: HOUSE_ENTRY_SPAWN.y });
  await expect.poll(() => host.evaluate(() => (window as unknown as ProbedWindow).__GAME__!.state.players.size)).toBe(2);
  return page;
}

/** All the pets on sale walk about in the tea shop. */
async function petsDrawn(page: Page) {
  const drawn = () => page.evaluate(() => (window as unknown as ProbedWindow).__GAME__!.pets().filter((p) => p.source === "decor" && p.drawn).map((p) => p.kind));
  await expect.poll(async () => { const kinds = await drawn(); return PETS.filter((kind) => !kinds.includes(kind)); }, { message: "pets not drawn", timeout: 30_000 }).toEqual([]);
}

/** Every piece of Noel furniture is drawn with its artwork. */
async function noelFurnitureDrawn(page: Page) {
  const missing = async () => {
    const drawn = await page.evaluate(() => (window as unknown as ProbedWindow).__GAME__!.furniture().filter((f) => f.textureKey).map((f) => f.kind));
    return NOEL_FURNITURE.map((d) => d.kind).filter((kind) => !drawn.includes(kind));
  };
  await expect.poll(missing, { message: "Noel furniture without its artwork", timeout: 30_000 }).toEqual([]);
}

for (const noel of [false, true]) {
  test(`T${noel ? 2 : 1}: every place stays within the frame budget, day and night${noel ? ", with Noel on" : ""}`, async ({ browser }, testInfo) => {
    test.setTimeout(240_000);
    await setNoel(noel);
    const { page, cdp, errors } = await openPhone(browser);
    await enterRoom(page);
    await send(page, "debug_warp", { x: PLACES[0].x, y: PLACES[0].y });
    await petsDrawn(page);
    if (noel) {
      await dropGiftBoxes(page);
      await noelFurnitureDrawn(page);
    }
    // The house stands where the save put it, and is seen with two people in it.
    expect(await page.evaluate(() => (window as unknown as ProbedWindow).__GAME__!.house()?.kind)).toBe(CASTLE.kind);
    const guest = await joinInHouse(browser, page);
    const report: Record<string, unknown>[] = [];
    for (const slot of [DAY, NIGHT]) {
      await send(page, "debug_weather", { slot });
      for (const { name, area, x, y } of PLACES) {
        await send(page, "debug_warp", { x, y });
        await expect
          .poll(() => page.evaluate(() => (window as unknown as ProbedWindow).__GAME__!.mapFrameStats()?.area), { timeout: 20_000 })
          .toBe(area);
        await page.waitForTimeout(1500); // arrival, Noel pictures of the place
        if (area === "house") {
          const pets = await page.evaluate(() => (window as unknown as ProbedWindow).__GAME__!.pets().filter((p) => p.source === "decor" && p.drawn).map((p) => p.kind));
          expect(pets).toEqual(expect.arrayContaining(HOUSE_PETS));
        }
        if (area === "livestock") {
          const drawn = () =>
            page.evaluate(() => {
              const { ready, animals, workers } = (window as unknown as ProbedWindow).__GAME__!.livestock()!;
              return [ready, animals.filter((a) => a.shown).length, workers.filter((w) => w.shown && w.dressed).length];
            });
          await expect.poll(drawn, { timeout: 20_000 }).toEqual([true, 24, 3]);
        }
        const cost = await frameCost(page, cdp);
        const where = `${name}, ${slot === DAY ? "day" : "night"}`;
        report.push({ where, ...cost });
        expect.soft(cost.frames, `${where}: frames drawn`).toBeGreaterThan(2);
        expect.soft(cost.draws, `${where}: draw calls`).toBeGreaterThan(2);
        expect.soft(cost.draws, `${where}: draw calls`).toBeLessThanOrEqual(MAX_DRAWS);
        expect.soft(cost.vertices, `${where}: vertices`).toBeLessThanOrEqual(MAX_VERTICES);
        expect.soft(cost.allocatedKB, `${where}: KB allocated`).toBeLessThanOrEqual(MAX_ALLOCATED_KB);
      }
    }
    await testInfo.attach("frame-cost", { body: JSON.stringify(report, null, 2), contentType: "application/json" });
    console.log(report.map((r) => JSON.stringify(r)).join("\n"));
    expect(errors).toEqual([]);
    await guest.context().close();
    await page.context().close();
  });
}

test("T3: leaving and entering a room five times leaves nothing behind", async ({ browser }) => {
  test.setTimeout(240_000);
  await setNoel(true);
  const { page, cdp, errors } = await openPhone(browser);
  const listeners = () => page.evaluate(() => (window as unknown as ProbedWindow).__PROBE__.listeners());
  /** Phaser games still in memory (each holds the one WebGL context it draws with). */
  const games = async () => {
    await cdp.send("HeapProfiler.collectGarbage");
    return page.evaluate(() => (window as unknown as ProbedWindow).__PROBE__.contexts.filter((c) => c.deref()).length);
  };
  let inRoom = {};
  let inLobby = {};
  for (let round = 1; round <= 5; round++) {
    await enterRoom(page);
    await expect.poll(games, { message: `games in room ${round}`, timeout: 20_000 }).toBe(1);
    await expect(page.locator("#game canvas")).toHaveCount(1);
    // Leave from inside the house on some rounds, with its second camera on.
    if (round % 2) {
      await send(page, "debug_warp", HOUSE_ENTRY_SPAWN);
      await expect.poll(() => page.evaluate(() => (window as unknown as ProbedWindow).__GAME__!.mapFrameStats()?.area)).toBe("house");
    }
    if (round === 1) inRoom = await listeners();
    else expect(await listeners(), `listeners in room ${round}`).toEqual(inRoom);
    await leaveRoom(page);
    await expect(page.locator("#game canvas")).toHaveCount(0);
    await expect.poll(games, { message: `games after room ${round}`, timeout: 20_000 }).toBe(0);
    if (round === 1) inLobby = await listeners();
    else expect(await listeners(), `listeners after room ${round}`).toEqual(inLobby);
  }
  expect(errors).toEqual([]);
  await page.context().close();
});

test("T4: after leaving a room the lobby takes spaces again", async ({ browser }) => {
  test.setTimeout(120_000);
  await setNoel(false);
  const { page, errors } = await openPhone(browser);
  // Once while the room is still loading, once from the running game.
  await page.evaluate(() => document.querySelector<HTMLButtonElement>("#create-btn")!.click());
  await expect(page.locator("#game canvas")).toHaveCount(1);
  await leaveRoom(page);
  await enterRoom(page);
  await leaveRoom(page);
  const input = page.locator("#room-name-input");
  await input.click();
  await page.keyboard.type("Quan cua Be");
  await expect(input).toHaveValue("Quan cua Be");
  expect(errors).toEqual([]);
  await page.context().close();
});

test("T5: Noel follows the graphics level: all of it on a computer at Bình thường, lighter below", async ({ browser }) => {
  test.setTimeout(120_000);
  await setNoel(true);
  for (const [device, normalFlakes] of [["computer", 90], ["phone", 36]] as const) {
    const { page, errors } = await openPhone(browser, device === "phone" ? PHONE : { viewport: { width: 1280, height: 720 } });
    const setLevel = (level: string, button: string) =>
      page.evaluate((all) => all.forEach((s) => document.querySelector<HTMLElement>(s)!.click()), [button, `.graphics-level[data-level=${level}]`, "#modal-close"]);

    const lobby = page.locator("#noel-lobby");
    await expect(lobby).toHaveClass(/glowing/, { timeout: 15_000 });
    for (const [level, glows] of [["low", false], ["ultra", false], ["high", true], ["normal", true]] as const) {
      await setLevel(level, "#lobby-graphics-btn");
      expect(await lobby.evaluate((el) => el.classList.contains("glowing")), `${device} ${level}: lobby glow`).toBe(glows);
    }

    await enterRoom(page);
    // What the scene draws, read from the pieces themselves on every frame.
    await page.evaluate(async () => {
      const seen = ((window as unknown as { __NOEL__: object }).__NOEL__ = { at: 0, flakes: 0, glows: 0, twinkling: true });
      const { NoelView } = await import(/* @vite-ignore */ `${location.origin}/src/noel/NoelView.ts`);
      const { updateNight } = NoelView.prototype;
      NoelView.prototype.updateNight = function (dt: number) {
        updateNight.call(this, dt);
        const glows = this.nightLights.filter((l: { image: { visible: boolean } }) => l.image.visible).length;
        Object.assign(seen, { at: performance.now(), flakes: this.snow?.count ?? 0, glows, twinkling: this.twinkling });
      };
    });
    await send(page, "debug_weather", { slot: NIGHT });
    await send(page, "debug_warp", { x: 260, y: 1500 });
    const seen = () => page.evaluate(() => (window as unknown as { __NOEL__: { flakes: number; glows: number; twinkling: boolean } }).__NOEL__);
    await expect.poll(async () => (await seen()).glows, { timeout: 20_000 }).toBeGreaterThan(0);
    for (const [level, flakes, lit] of [["normal", normalFlakes, true], ["low", 24, false], ["ultra", 0, false], ["high", 90, true], ["normal", normalFlakes, true]] as const) {
      await setLevel(level, "#graphics-btn");
      await expect.poll(async () => (await seen()).flakes, { message: `${device} ${level}: flakes` }).toBe(flakes);
      const now = await seen();
      expect(now.glows > 0, `${device} ${level}: glows`).toBe(lit);
      expect(now.twinkling, `${device} ${level}: blinking`).toBe(lit);
    }
    expect(errors).toEqual([]);
    await page.context().close();
  }
});

test("T6: nothing in view is left out: gift boxes and their pointer, pets and their hearts, furniture whose artwork is missing, every house and the room inside", async ({ browser }) => {
  test.setTimeout(240_000);
  await setNoel(true);
  const { page, errors } = await openPhone(browser);
  await page.route(/\/assets\/decor\/.*noel/, (route) => route.fulfill({ status: 404, body: "" }));
  await enterRoom(page);
  await page.evaluate(async () => {
    const { GiftBoxes } = await import(/* @vite-ignore */ `${location.origin}/src/noel/GiftBoxes.ts`);
    const { PetActor, PetCare } = await import(/* @vite-ignore */ `${location.origin}/src/scenes/petArt.ts`);
    const { update } = PetCare.prototype;
    PetCare.prototype.update = function () {
      (window as unknown as { __CARE__: unknown }).__CARE__ = this;
      update.call(this);
    };
    // The house cat only sleeps when nobody is in the room to see it: tell it so.
    const { update: updateCat } = PetActor.prototype;
    PetActor.prototype.update = function (frame: object) {
      return updateCat.call(this, { ...frame, players: [] });
    };
    const { updatePointer } = GiftBoxes.prototype;
    GiftBoxes.prototype.updatePointer = function (time: number) {
      (window as unknown as { __BOXES__: unknown }).__BOXES__ = this;
      updatePointer.call(this, time);
    };
  });
  await send(page, "debug_weather", { slot: DAY });
  await dropGiftBoxes(page);

  /** Objects whose box touches the view but which no camera would draw, those drawn twice, and what is drawn. */
  const look = () =>
    page.evaluate(async () => {
      type View = { x: number; y: number; right: number; bottom: number };
      type Camera = { visible: boolean; worldView: View };
      type Piece = { type: string; visible: boolean; scrollFactorX: number; x: number; y: number; texture?: { key: string }; getBounds?(): View };
      type Boxes = { scene: { cameras: { main: Camera; cameras: Camera[]; getVisibleChildren(list: Piece[], camera: Camera): Piece[] }; children: { list: Piece[] } } };
      await new Promise((done) => requestAnimationFrame(done)); // the game's frame ran just before this one's
      const { scene } = (window as unknown as { __BOXES__: Boxes }).__BOXES__;
      const { main, cameras } = scene.cameras;
      const view = main.worldView;
      const drawn = new Set<Piece>();
      const twice: Piece[] = [];
      for (const camera of cameras.filter((c) => c.visible)) {
        for (const o of [...scene.cameras.getVisibleChildren(scene.children.list, camera)]) {
          if (drawn.has(o)) twice.push(o);
          drawn.add(o);
        }
      }
      const name = (o: Piece) => `${o.type} ${o.texture?.key ?? ""} ${Math.round(o.x)},${Math.round(o.y)}`;
      const left = scene.children.list.filter((o) => {
        if (!o.visible || drawn.has(o) || !o.getBounds || (o as unknown as { alpha: number }).alpha === 0) return false;
        const b = o.getBounds();
        return b.right > view.x && b.x < view.right && b.bottom > view.y && b.y < view.bottom;
      });
      const count = (key: string, fixed: boolean) => [...drawn].filter((o) => o.texture?.key === key && o.visible && (o.scrollFactorX === 0) === fixed).length;
      return {
        leftOut: left.map(name),
        twice: twice.map(name),
        cameras: cameras.filter((c) => c.visible).length,
        boxes: count("noel-gift-boxes", false),
        pointer: count("noel-gift-boxes", true),
        placeholders: count("__WHITE", false),
        petPieces: count("pets-atlas", false),
        asleep: [...drawn].flatMap((o) => (o as unknown as { list?: { text?: string; visible: boolean }[] }).list ?? []).filter((o) => o.text === "z z" && o.visible).length,
      };
    });

  // Next to the boxes: each is a picture, its shine and its shadow, and no pointer.
  await send(page, "debug_warp", { x: 260, y: 1500 });
  await expect.poll(async () => { const { boxes, pointer } = await look(); return { boxes, pointer }; }, { timeout: 20_000 }).toEqual({ boxes: 9, pointer: 0 });
  // Too far to see one: the pointer at the edge shows.
  await send(page, "debug_warp", { x: -1500, y: 1500 });
  await expect.poll(async () => { const { boxes, pointer } = await look(); return { boxes, pointer }; }, { timeout: 20_000 }).toEqual({ boxes: 0, pointer: 3 });
  // On the built land: props without artwork stand there as plain boxes.
  await send(page, "debug_warp", { x: 1080, y: 1980 });
  await expect.poll(async () => (await look()).placeholders, { timeout: 20_000 }).toBeGreaterThan(0);

  // In the shop: every pet, a heart over each, and the "z z" of the cat in its house once it is left alone.
  await send(page, "debug_warp", { x: PLACES[0].x, y: PLACES[0].y });
  await petsDrawn(page);
  const pets = await page.evaluate(() => (window as unknown as ProbedWindow).__GAME__!.pets().filter((p) => p.drawn && p.source === "decor").length);
  expect(pets).toBeGreaterThanOrEqual(PETS.length);
  await expect.poll(async () => (await look()).petPieces, { timeout: 20_000 }).toBe(pets);
  const withHearts = await page.evaluate(() => {
    const care = (window as unknown as { __CARE__: { showHeart(id: string): void } }).__CARE__;
    for (const pet of (window as unknown as ProbedWindow).__GAME__!.pets()) if (pet.drawn && pet.source === "decor") care.showHeart(pet.id);
  }).then(look);
  expect(withHearts.petPieces).toBe(pets * 2);
  expect(withHearts.leftOut).toEqual([]);
  await expect.poll(async () => (await look()).asleep, { timeout: 40_000 }).toBe(1);

  for (const { name, area, x, y } of PLACES) {
    await send(page, "debug_warp", { x, y });
    await expect.poll(() => page.evaluate(() => (window as unknown as ProbedWindow).__GAME__!.mapFrameStats()?.area), { timeout: 20_000 }).toBe(area);
    await page.waitForTimeout(700);
    const { leftOut, twice, cameras } = await look();
    expect(leftOut, `${name}: in view but not drawn`).toEqual([]);
    expect(twice, `${name}: drawn by both cameras`).toEqual([]);
    expect(cameras, `${name}: cameras`).toBe(area === "house" ? 2 : 1);
  }

  // Every house from outside, also when only an edge of it is in view. Swapped on this screen only.
  for (const { id } of HOUSES) {
    await page.evaluate((kind) => ((window as unknown as ProbedWindow).__GAME__!.state.house.kind = kind), id);
    await expect.poll(() => page.evaluate(() => (window as unknown as ProbedWindow).__GAME__!.house()?.kind)).toBe(id);
    const box = await page.evaluate(() => (window as unknown as ProbedWindow).__GAME__!.house()!.box!);
    const [cx, cy] = [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
    for (const [side, at] of Object.entries({
      // Clear of the castle's footprint: on the server it still stands there.
      "in front": { x: cx, y: Math.max(box.bottom, houseRect(CASTLE)!.bottom) + 60 },
      "right edge": { x: box.right + 470, y: cy },
      "left edge": { x: box.left - 470, y: cy },
      "bottom edge": { x: cx, y: box.bottom + 290 },
    })) {
      await send(page, "debug_warp", at);
      await expect
        .poll(() => page.evaluate(({ x, y }) => {
          const g = (window as unknown as { __GAME__: { room: { sessionId: string }; playerRender(id: string): { x: number; y: number } } }).__GAME__;
          const me = g.playerRender(g.room.sessionId);
          return Math.hypot(me.x - x, me.y - y) < 2;
        }, at), { message: `${id}, ${side}: arrival` })
        .toBe(true);
      expect((await look()).leftOut, `${id}, ${side}: in view but not drawn`).toEqual([]);
    }
  }

  // Leaving: the second camera's listener goes with SHUTDOWN, before the scene drops all of its own at DESTROY.
  await send(page, "debug_warp", HOUSE_ENTRY_SPAWN);
  await page.evaluate(() => {
    type Listener = { context: object };
    const { scene } = (window as unknown as { __BOXES__: { scene: { events: { once(e: string, f: () => void): void; _events: Record<string, Listener | Listener[]> } } } }).__BOXES__;
    const held = () => [scene.events._events.prerender ?? []].flat().filter((l) => "hud" in l.context).length;
    const w = window as unknown as { __HUD__: number[] };
    w.__HUD__ = [held()];
    scene.events.once("destroy", () => w.__HUD__.push(held()));
  });
  await leaveRoom(page);
  expect(await page.evaluate(() => (window as unknown as { __HUD__: number[] }).__HUD__)).toEqual([1, 0]);
  expect(errors).toEqual([]);
  await page.context().close();
});
