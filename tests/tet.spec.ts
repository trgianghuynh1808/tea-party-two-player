import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import {
  ALL_STATIONS,
  DEBUG_GIFT_BOX,
  DECORATION_CATALOG,
  DECOR_ROOMS,
  DEFAULT_EVENTS,
  FARM_ENTRY_SPAWN,
  GIFT_BOX_DAILY_LIMIT,
  HOUSE_ENTRY_SPAWN,
  LIVESTOCK_ENTRY_SPAWN,
  PLAYER_RADIUS,
  POND,
  RESTAURANT,
  SHOP_ENTRY_SPAWN,
  StationType,
  TET_ALL_PARTS,
  TET_FURNITURE,
  TET_GIFT_BOXES,
  canPlaceDecoration,
  findInteractTarget,
  formatMoneyFull,
  getDrink,
  housesForSale,
  resolveCollisions,
  type StationDef,
} from "@boba/shared";
import { submitPlayerName } from "./helpers";
import { OWN_ADMIN_TOKEN, startOwnClient, startOwnServer, type OwnServer } from "./ownServer";

/**
 * Tet event e2e, on a server and a client of their own (see noel.spec):
 * - T1: decorations, falling blossoms and fireworks come and go with the switches, in every area and in the lobby.
 * - T2: a Tet drink is ordered, made and paid.
 * - T3: the lucky money is paid once; an envelope in the yard pays whoever walks onto it.
 * - T4: Tet furniture is sold by its own switch and stays when the event is over; its pictures come out of the atlas.
 * - T5: leaving rooms leaves nothing behind.
 * - T6: pictures for the owner, .claude/screenshots/tet-*.png, on a computer and a phone.
 */
const AUTH = { Authorization: `Bearer ${OWN_ADMIN_TOKEN}` };
const SHOTS = ".claude/screenshots";
const QUIET = { enabled: true, theme: true, fireworks: true, specialMenu: true, furniture: true, giftBoxes: false, gift: { enabled: false } };

let userSeq = 0;
const uniqueUser = () => `t-${Date.now().toString(36)}-${userSeq++}`;

let dataDir = "";
let server: Awaited<ReturnType<typeof startOwnServer>>;
let client: OwnServer | undefined;

test.beforeAll(async () => {
  test.setTimeout(120_000);
  dataDir = await mkdtemp(path.join(tmpdir(), "boba-tet-"));
  server = await startOwnServer(dataDir, undefined, { productionEvents: true });
  client = await startOwnClient(server.url);
});
test.afterAll(async () => {
  await client?.stop();
  await server?.stop();
  await rm(dataDir, { recursive: true, force: true });
});

async function setTet(request: APIRequestContext, change: Record<string, unknown>) {
  const res = await request.put(`${server.url}/admin/events/tet`, { headers: AUTH, data: change });
  expect(res.status()).toBe(200);
}

type Hook = {
  send(type: string, payload?: unknown): void;
  mapFrameStats(): { area: string; objects: number } | null;
  furniture(): { kind: string; textureKey?: string }[];
  room: { sessionId: string };
  state: {
    phase: string;
    tetParts: number;
    shiftEarnings: number;
    giftBoxes: { size: number };
    orders: { length: number };
    decorations: Iterable<{ kind: string }>;
    stations: { get(id: string): { item: string; progress: number } | undefined };
    players: { get(id: string): { x: number; y: number; money: number; heldItem: string } | undefined };
  };
};
type Win = { __GAME__: Hook };

const send = (page: Page, type: string, payload?: unknown) =>
  page.evaluate(([t, p]) => (window as unknown as Win).__GAME__.send(t as string, p), [type, payload] as const);
const me = (page: Page) =>
  page.evaluate(() => {
    const { state, room } = (window as unknown as Win).__GAME__;
    const { x, y, money, heldItem } = state.players.get(room.sessionId)!;
    return { x, y, money, heldItem };
  });
const stats = (page: Page) => page.evaluate(() => (window as unknown as Win).__GAME__.mapFrameStats());
const objects = async (page: Page) => (await stats(page))?.objects ?? -1;
const inGame = (page: Page) => page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);

async function openRoom(page: Page, user: string): Promise<void> {
  await page.goto(`${client!.url}/?test=1`);
  await page.locator("#name-form:not([hidden]), #lobby-main:not([hidden])").first().waitFor();
  if (await page.locator("#name-form").isVisible()) await submitPlayerName(page, user);
  await page.locator("#create-btn").click();
  await inGame(page);
  await expect.poll(async () => (await stats(page))?.area, { timeout: 30_000 }).toBe("yard");
  await hideBoard(page);
}

async function hideBoard(page: Page) {
  const hide = page.getByText("Ẩn bảng để đi dạo");
  await hide.waitFor({ timeout: 5000 }).catch(() => {});
  if (await hide.isVisible()) await hide.click();
}

async function goTo(page: Page, area: string, { x, y }: { x: number; y: number }) {
  await send(page, "debug_warp", { x, y });
  await expect.poll(async () => (await stats(page))?.area).toBe(area);
  if (area === "house") return; // the server puts them at the same place of today's bigger room
  await expect.poll(async () => { const p = await me(page); return Math.hypot(p.x - x, p.y - y); }).toBeLessThan(40);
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

const SPOTS = {
  farm: FARM_ENTRY_SPAWN,
  livestock: LIVESTOCK_ENTRY_SPAWN,
  pond: { x: POND.x + 480, y: 120 },
  shop: SHOP_ENTRY_SPAWN,
  restaurant: { x: RESTAURANT.x + 500, y: 480 },
} as const;

test("T1: decorations, blossoms and fireworks come and go with their switches, no reload; the lobby too", async ({ page, browser, request }) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await setTet(request, { ...QUIET, enabled: false });
  const lobbyContext = await browser.newContext();
  try {
    const lobby = await lobbyContext.newPage();
    await lobby.goto(client!.url);
    await openRoom(page, uniqueUser());
    await page.evaluate(() => ((window as unknown as { __stayed: boolean }).__stayed = true));
    for (const area of ["yard", "farm", "livestock", "pond", "shop", "restaurant"] as const) {
      if (area !== "yard") await goTo(page, area, SPOTS[area]);
      const plain = await steadyObjects(page);
      await setTet(request, { enabled: true });
      await expect.poll(() => objects(page), { timeout: 20_000, message: area }).toBeGreaterThan(plain + 3);
      await setTet(request, { enabled: false });
      await expect.poll(() => objects(page), { timeout: 20_000, message: area }).toBe(plain);
    }
    // Blossoms and fireworks alone: outdoors only.
    const indoors = await objects(page);
    await setTet(request, { enabled: true, theme: false });
    await page.waitForTimeout(7000); // more than one poll
    expect(await objects(page)).toBe(indoors);
    await setTet(request, { enabled: false });
    await page.waitForTimeout(7000);
    await goTo(page, "farm", SPOTS.farm);
    const outdoors = await steadyObjects(page);
    await setTet(request, { enabled: true });
    await expect.poll(() => objects(page), { timeout: 20_000 }).toBeGreaterThan(outdoors);
    await expect(lobby.locator("#tet-lobby")).toHaveCount(0);

    await setTet(request, { theme: true });
    await expect(lobby.locator("#tet-lobby .tet-piece").first()).toBeVisible({ timeout: 15_000 });
    await expect(lobby.locator("#tet-lobby .tet-firework")).not.toHaveCount(0);
    await setTet(request, { fireworks: false });
    await expect(lobby.locator("#tet-lobby .tet-firework, #tet-lobby .tet-petal")).toHaveCount(0, { timeout: 15_000 });
    await setTet(request, { enabled: false });
    await expect(lobby.locator("#tet-lobby")).toHaveCount(0, { timeout: 15_000 });
    await expect(lobby.locator("body")).not.toHaveClass(/tet-theme/);
    await expect.poll(() => objects(page), { timeout: 20_000 }).toBe(outdoors);

    expect(await page.evaluate(() => (window as unknown as { __stayed?: boolean }).__stayed)).toBe(true);
    expect(errors).toEqual([]);
  } finally {
    await lobbyContext.close();
  }
});

/** A free spot next to a station from which the action button uses that station. */
function standAt(def: StationDef): { x: number; y: number } {
  const [dx, dy] = [def.width / 2 + PLAYER_RADIUS + 1, def.height / 2 + PLAYER_RADIUS + 1];
  const spot = [[0, dy], [0, -dy], [dx, 0], [-dx, 0]]
    .map(([ox, oy]) => ({ x: def.x + ox, y: def.y + oy }))
    .find((p) => {
      const free = resolveCollisions(p);
      const target = findInteractTarget(p, [], [], "down");
      return free.x === p.x && free.y === p.y && target?.type === "station" && target.def.id === def.id;
    });
  if (!spot) throw new Error(`no place to stand at ${def.id}`);
  return spot;
}

async function use(page: Page, find: (s: StationDef) => boolean): Promise<StationDef> {
  const def = ALL_STATIONS.find(find)!;
  const at = standAt(def);
  await send(page, "debug_warp", at);
  await expect.poll(async () => { const p = await me(page); return Math.hypot(p.x - at.x, p.y - at.y); }, { timeout: 15_000 }).toBeLessThan(4);
  await send(page, "interact");
  return def;
}

async function makeDrink(page: Page, id: string) {
  await use(page, (s) => s.type === StationType.CupShelf);
  let cup = "cup";
  await expect.poll(async () => (await me(page)).heldItem).toBe(cup);
  for (const step of getDrink(id)!.steps) {
    const machine = (s: StationDef) => s.type === StationType.Machine && s.ingredient === step;
    const def = await use(page, machine);
    cup += `${cup === "cup" ? ":" : ","}${step}`;
    if (def.processSeconds) {
      await page.waitForFunction(
        ([station, item]) => {
          const s = (window as unknown as Win).__GAME__.state.stations.get(station);
          return s?.item === item && s.progress >= 1;
        },
        [def.id, cup] as const,
        { timeout: 15_000 },
      );
      await use(page, machine);
    }
    await expect.poll(async () => (await me(page)).heldItem).toBe(cup);
  }
}

test("T2: a customer orders a Tet drink; it is made, served and paid", async ({ page, request }) => {
  test.setTimeout(150_000);
  await setTet(request, QUIET);
  await openRoom(page, uniqueUser());
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__GAME__.state.tetParts)).toBe(TET_ALL_PARTS & ~TET_GIFT_BOXES);
  await goTo(page, "shop", SPOTS.shop);
  await send(page, "start_shift", { venue: "shop" });
  await page.waitForFunction(() => (window as unknown as Win).__GAME__.state.phase === "playing", undefined, { timeout: 20_000 });
  const drink = getDrink("tet_lotus_tea")!;
  await send(page, "debug_order", { drinks: [drink.id, drink.id] });
  const order = page.locator("#orders-panel .order-drink", { hasText: drink.name }).first();
  await expect(order).toBeVisible();
  await expect.poll(() => order.locator("img.thumb").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await makeDrink(page, drink.id);
  await use(page, (s) => s.id === "delivery_counter");
  await expect.poll(async () => (await me(page)).heldItem).toBe("");
  await expect(page.locator("#orders-panel .order-drink.served, #orders-panel .order-drink.done", { hasText: drink.name }).first()).toBeVisible();
});

test("T3: the lucky money is paid once, also after a reload; an envelope in the yard pays whoever walks onto it", async ({ page, request }) => {
  test.setTimeout(150_000);
  await setTet(request, { ...QUIET, giftBoxes: true, gift: { enabled: true } });
  const { amount } = DEFAULT_EVENTS.tet.gift;
  const user = uniqueUser();
  await openRoom(page, user);
  const card = page.locator("#event-gift");
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card).toContainText("Lì xì đầu năm");
  await expect(card).toContainText(`+${formatMoneyFull(amount)}`);
  await expect(card).toContainText("Chúc Mừng Năm Mới");
  expect((await me(page)).money).toBe(amount);
  await page.reload();
  await inGame(page);
  await hideBoard(page);
  await expect(card).toBeVisible({ timeout: 30_000 });
  expect((await me(page)).money).toBe(amount);
  await page.locator("#event-gift-close").click();
  await expect(card).toHaveCount(0);
  await page.reload();
  await inGame(page);
  await page.waitForTimeout(4500); // longer than the server takes to repeat a gift
  await expect(card).toHaveCount(0);
  expect((await me(page)).money).toBe(amount);

  const at = { x: 260, y: 1620 };
  await goTo(page, "yard", at);
  await send(page, DEBUG_GIFT_BOX, at);
  await expect.poll(async () => (await me(page)).money, { timeout: 15_000 }).toBeGreaterThan(amount);
  expect(GIFT_BOX_DAILY_LIMIT).toBeGreaterThan(1);
});

test("T4: Tet furniture is sold by its own switch and stays once the event is over", async ({ page, request }) => {
  test.setTimeout(150_000);
  await setTet(request, QUIET);
  const user = uniqueUser();
  await openRoom(page, user);
  expect((await request.patch(`${server.url}/admin/users/${encodeURIComponent(user)}/money`, { headers: AUTH, data: { set: 50_000 } })).ok()).toBe(true);
  await expect.poll(async () => (await me(page)).money).toBe(50_000);
  await goTo(page, "shop", SPOTS.shop);
  await page.locator("#build-btn").click();
  const cards = page.locator('#decor-panel .decor-item[data-event="tet"]');
  const hidden = () => cards.evaluateAll((els) => els.filter((el) => (el as HTMLElement).hidden).length);
  await expect(cards).toHaveCount(14);
  await expect.poll(hidden).toBe(0);
  const pieces = () => page.evaluate(() => [...(window as unknown as Win).__GAME__.state.decorations].map((d) => d.kind));
  const room = DECOR_ROOMS.find((r) => r.area === "shop")!;
  const bought: { id: string; kind: string; x: number; y: number; rotation: number }[] = [];
  for (const { kind, layer } of DECORATION_CATALOG.filter((d) => d.event === "tet")) {
    const box = layer === "wall" ? room.wall : room.floor;
    place: for (let y = Math.ceil(box.minY / 10) * 10; y <= box.maxY; y += 20)
      for (let x = Math.ceil(box.minX / 10) * 10; x <= box.maxX; x += 20)
        if (canPlaceDecoration(kind, x, y, bought, undefined, 0)) {
          bought.push({ id: kind, kind, x, y, rotation: 0 });
          await send(page, "buy_decoration", { kind, x, y });
          break place;
        }
  }
  const kinds = bought.map((b) => b.kind);
  expect(kinds).toHaveLength(14);
  await expect.poll(pieces).toEqual(kinds);
  const drawn = () =>
    page.evaluate(() => (window as unknown as Win).__GAME__.furniture().filter((f) => f.textureKey).map((f) => f.kind).sort());
  await expect.poll(drawn, { timeout: 15_000 }).toEqual([...kinds].sort());
  await page.evaluate(() => {
    const card = document.querySelector('#decor-panel .decor-item[data-event="tet"]')!;
    const group = card.closest("details");
    if (group) group.open = true;
    card.scrollIntoView();
  });
  const thumbs = () => cards.evaluateAll((els) => els.filter((el) => el.querySelector("img")!.naturalWidth > 0).length);
  await expect.poll(thumbs).toBeGreaterThan(5); // the rest when scrolled to
  await page.waitForTimeout(1000);
  await page.screenshot({ path: `${SHOTS}/tet-noi-that-may-tinh.png` });
  await setTet(request, { furniture: false });
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__GAME__.state.tetParts)).toBe(TET_ALL_PARTS & ~TET_FURNITURE & ~TET_GIFT_BOXES);
  await expect.poll(hidden).toBe(14);
  await send(page, "buy_decoration", { kind: "tet_drum", x: 600, y: 440 });
  await setTet(request, { enabled: false });
  await page.waitForTimeout(1500);
  expect(await pieces()).toEqual(kinds);
});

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

test("T5: leaving a room takes its Tet visuals along; the same number of objects every time; nothing in the player's house", async ({ page, request }) => {
  test.setTimeout(200_000);
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await setTet(request, QUIET);
  const kept = async () => [
    await alive(page, "/src/tet/TetView.ts", "TetView"),
    await alive(page, "/src/tet/PetalFall.ts", "PetalFall"),
    await alive(page, "/src/tet/Fireworks.ts", "Fireworks"),
  ];
  const user = uniqueUser();
  let decorated = -1;
  for (let round = 0; round < 3; round++) {
    await openRoom(page, user);
    await expect.poll(kept, { timeout: 30_000 }).toEqual([1, 1, 1]);
    const now = await steadyObjects(page);
    if (round > 0) expect(Math.abs(now - decorated)).toBeLessThanOrEqual(2);
    decorated = now;
    if (round === 2) {
      const res = await request.put(`${server.url}/admin/users/${encodeURIComponent(user)}/shop`, { headers: AUTH, data: { house: { kind: housesForSale()[0].id, cx: 25, cy: 14 } } });
      expect(res.status()).toBe(200);
      await goTo(page, "house", HOUSE_ENTRY_SPAWN);
      await expect.poll(async () => (await kept()).slice(1)).toEqual([0, 0]);
    }
    await page.evaluate(() => document.querySelector<HTMLButtonElement>("#leave-btn")!.click());
    await expect(page.locator("#create-btn")).toBeVisible();
    await expect.poll(kept, { timeout: 30_000 }).toEqual([0, 0, 0]);
  }
  expect(errors).toEqual([]);
});

const phoneOrDesktop = (browser: Browser, width: number, height: number) =>
  browser.newContext({ viewport: { width, height }, hasTouch: width < 900, isMobile: width < 900 });

test("T6: pictures for the owner, on a computer and a phone", async ({ browser, request }) => {
  test.setTimeout(400_000);
  await setTet(request, { ...QUIET, giftBoxes: true, gift: { enabled: true } });
  for (const [name, width, height] of [["may-tinh", 1280, 720], ["dien-thoai", 844, 390]] as const) {
    const context = await phoneOrDesktop(browser, width, height);
    try {
      const page = await context.newPage();
      const shot = (what: string) => page.screenshot({ path: `${SHOTS}/tet-${what}-${name}.png` });
      /** Spring by day (slot 0), or a spring night. */
      const daytime = (slot: number) => send(page, "debug_weather", { slot });
      await page.goto(client!.url);
      await expect(page.locator("#tet-lobby")).toHaveCount(1, { timeout: 15_000 });
      await page.waitForTimeout(2500);
      await shot("sanh");
      const user = uniqueUser();
      await openRoom(page, user);
      await daytime(0);
      await expect(page.locator("#event-gift")).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(2200);
      await shot("li-xi");
      await page.locator("#event-gift-close").click();
      for (const [what, x, y] of [["duong-tra-nha-hang", -190, 1400], ["duong-tiem-tra", 240, 1440], ["duong-nha-hang", -620, 1440], ["duong-trai", -1070, 1440], ["duong-cau-ca", -1500, 1440]] as const) {
        await goTo(page, "yard", { x, y });
        await page.waitForTimeout(4200);
        await shot(what);
      }
      await daytime(1);
      await goTo(page, "yard", { x: -620, y: 1440 });
      await page.waitForTimeout(6000);
      await shot("duong-ban-dem");
      await daytime(0);
      await goTo(page, "yard", { x: 300, y: 1600 });
      await send(page, DEBUG_GIFT_BOX, { x: 420, y: 1640 });
      await page.waitForTimeout(2500);
      await shot("li-xi-ngoai-san");
      await goTo(page, "yard", { x: 420, y: 1640 });
      await page.waitForTimeout(500);
      await shot("nhat-li-xi");
      for (const area of ["farm", "livestock", "pond", "shop", "restaurant"] as const) {
        await goTo(page, area, SPOTS[area]);
        await page.waitForTimeout(3000);
        await shot({ farm: "vuon", livestock: "trai", pond: "ho-cau", shop: "tiem", restaurant: "nha-hang" }[area]);
      }
      // The menus: orders with their pictures, the drink in the hand. A shift each, so a room each.
      for (const [venue, drinks] of [["shop", ["tet_lotus_tea", "tet_melon_seeds"]], ["restaurant", ["tet_banh_chung", "tet_candied_fruit", "tet_fruit_tray"]]] as const) {
        await page.evaluate(() => document.querySelector<HTMLButtonElement>("#leave-btn")!.click());
        await expect(page.locator("#create-btn")).toBeVisible();
        await openRoom(page, user);
        await daytime(0);
        await goTo(page, venue, SPOTS[venue]);
        await send(page, "start_shift", { venue });
        await page.waitForFunction(() => (window as unknown as Win).__GAME__.state.phase === "playing", undefined, { timeout: 20_000 });
        for (const id of drinks) await send(page, "debug_order", { drinks: [id] });
        if (venue === "shop") await makeDrink(page, "tet_lotus_tea");
        await page.waitForTimeout(2500);
        await shot(`menu-${venue === "shop" ? "tiem" : "nha-hang"}`);
      }
    } finally {
      await context.close();
    }
  }
});
