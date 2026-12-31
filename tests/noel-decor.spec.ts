import { rm } from "node:fs/promises";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import {
  BUILD_TILE,
  DECORATION_CATALOG,
  FARM_ENTRY_SPAWN,
  houseRoom,
  HOUSE_ENTRY_SPAWN,
  NOEL_ACTIVE,
  SHOP_ENTRY_SPAWN,
  areaOf,
  buildRefund,
  canBuildCell,
  cellRect,
  getBuildTile,
  getDecorationDef,
  housesForSale,
  refundFor,
  tileKey,
  weatherOfSlot,
} from "@boba/shared";
import { joinAsGuest, joinAsHost, openShopDecorate, shopFile, userFile } from "./helpers";
import { TEST_SERVER_URL } from "./ports";

/** T28: Christmas furniture. Sold only while the Noel event runs; owned pieces can be moved and sold any time. */

const AUTH = { Authorization: "Bearer test-admin-token" };
const NOEL = DECORATION_CATALOG.filter((d) => d.event === "noel");
const START_MONEY = 5000;
const WINTER_DAY = [0, 1, 2, 3, 4, 5, 6, 7].find((s) => weatherOfSlot(s).season === "winter" && weatherOfSlot(s).phase === "day")!;

let userSeq = 0;
const uniqueUser = () => `noel-${Date.now().toString(36)}-${userSeq++}`;

type Placed = { id: string; kind: string; x: number; y: number };
type GameHook = {
  room: { sessionId: string };
  send(type: string, payload?: unknown): void;
  state: { noelParts: number; players: Map<string, { money: number; seatId: string }>; decorations: Iterable<Placed>; tiles: Map<string, string> };
  worldToScreen(x: number, y: number): { x: number; y: number } | null;
  textureStats(): { pending: boolean } | null;
  furniture(): { kind: string; x: number; y: number; textureKey?: string; visible: boolean }[];
};
type W = { __GAME__?: GameHook };

const send = (page: Page, type: string, payload?: unknown) =>
  page.evaluate(([t, p]) => (window as unknown as W).__GAME__!.send(t as string, p), [type, payload] as const);
const money = (page: Page) =>
  page.evaluate(() => {
    const g = (window as unknown as W).__GAME__!;
    return g.state.players.get(g.room.sessionId)?.money ?? -1;
  });
const pieces = (page: Page) =>
  page.evaluate(() => Array.from((window as unknown as W).__GAME__!.state.decorations, (d) => ({ id: d.id, kind: d.kind, x: d.x, y: d.y })));
const tileAt = (page: Page, key: string) => page.evaluate((k) => (window as unknown as W).__GAME__!.state.tiles.get(k), key);

/** Reasons the server refused something since `start` (shown on the canvas, so read them from the message). */
const refusals = (page: Page) => page.evaluate(() => (window as unknown as { __refused: string[] }).__refused);

async function setEvent(page: Page, parts: number) {
  await send(page, "debug_noel", { parts });
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__GAME__!.state.noelParts)).toBe(parts);
}

async function start(page: Page, request: APIRequestContext, user: string) {
  await joinAsHost(page, user);
  await page.evaluate(() => {
    const w = window as unknown as { __refused: string[] } & { __GAME__: { room: { onMessage(t: string, cb: (m: { reason: string }) => void): void } } };
    w.__refused = [];
    w.__GAME__.room.onMessage("interact_failed", ({ reason }) => w.__refused.push(reason));
  });
  const patch = await request.patch(`${TEST_SERVER_URL}/admin/users/${encodeURIComponent(user)}/money`, { headers: AUTH, data: { set: START_MONEY } });
  expect(patch.status()).toBe(200);
  await expect.poll(() => money(page)).toBe(START_MONEY);
}

const cleanUp = async (user: string) => {
  await rm(shopFile(user), { force: true });
  await rm(userFile(user), { force: true });
};

/** Noel cards that exist / that are not hidden in a panel. */
const cards = (page: Page, panel: string) =>
  page.evaluate((sel) => {
    const all = [...document.querySelectorAll<HTMLElement>(`${sel} .decor-item[data-event="noel"]`)];
    return { all: all.length, shown: all.filter((el) => !el.closest("[hidden]")).length };
  }, panel);

/** The pieces of this kind on screen here: the texture each is drawn with (null = a placeholder). */
const drawn = (page: Page, kind: string) =>
  page.evaluate(
    (k) => (window as unknown as W).__GAME__!.furniture().filter((f) => f.kind === k && f.visible).map((f) => f.textureKey ?? null),
    kind,
  );
const expectDrawn = (page: Page, kind: string, art: string, count = 1) =>
  expect.poll(() => drawn(page, kind), { message: `${kind} drawn`, timeout: 20_000 }).toEqual(Array(count).fill(`decor-${art}`));

/** A free stretch of the yard, `length` cells wide. */
const yardRow = (length: number) =>
  [...Array(60).keys()]
    .flatMap((cy) => [...Array(60).keys()].map((cx) => ({ cx, cy })))
    .find(({ cx, cy }) => cy > 4 && [...Array(length).keys()].every((d) => canBuildCell(cx + d, cy)))!;
const buildAt = (page: Page, tool: string, cx: number, cy: number) => send(page, "build_tiles", { tool, x0: cx, y0: cy, x1: cx, y1: cy });
const standBelow = async (page: Page, cx: number, cy: number) => {
  const r = cellRect(cx, cy);
  const at = { x: r.left + BUILD_TILE / 2, y: r.top + 70 };
  await send(page, "debug_warp", at);
  await expect
    .poll(() => page.evaluate(({ x, y }) => {
      const g = (window as unknown as W).__GAME__!;
      const p = g.state.players.get(g.room.sessionId) as unknown as { x: number; y: number };
      return Math.hypot(p.x - x, p.y - y);
    }, at), { timeout: 15_000 })
    .toBeLessThan(40);
};
/** Everything loaded in the background is there, so what comes later was fetched on demand. */
const settled = (page: Page) =>
  page.waitForFunction(() => (window as unknown as W).__GAME__!.textureStats()?.pending === false, undefined, { timeout: 60_000 });

test("T1: tea shop: every piece is bought with the event on; moved and sold, but not bought, with it off", async ({ page, request }) => {
  test.setTimeout(150_000);
  const user = uniqueUser();
  try {
    await start(page, request, user);
    await setEvent(page, NOEL_ACTIVE);
    await openShopDecorate(page);
    await expect.poll(() => cards(page, "#decor-panel")).toEqual({ all: NOEL.length, shown: NOEL.length });

    const layout: Record<string, [number, number]> = {
      noel_tree_large: [150, 460],
      noel_fireplace: [270, 460],
      noel_reindeer_chair: [380, 460],
      noel_tree_small: [450, 450],
      noel_snowman: [530, 460],
      noel_gifts: [630, 460],
      noel_rug: [280, 530],
      noel_stockings: [300, 50],
      noel_wreath: [480, 50],
      noel_lights: [700, 40],
    };
    expect(Object.keys(layout).sort()).toEqual(NOEL.map((d) => d.kind).sort());
    let left = START_MONEY;
    for (const [kind, [x, y]] of Object.entries(layout)) {
      await send(page, "buy_decoration", { kind, x, y });
      left -= getDecorationDef(kind)!.price;
      await expect.poll(async () => (await pieces(page)).some((p) => p.kind === kind && p.x === x && p.y === y), { message: kind }).toBe(true);
      await expect.poll(() => money(page)).toBe(left);
    }
    // Drag a piece in from the panel with the real mouse.
    await page.locator('#decor-panel .decor-item[data-event="noel"]').first().evaluate((el) => ((el.closest("details") as HTMLDetailsElement).open = true));
    const card = page.locator("#decor-panel .decor-item", { hasText: getDecorationDef("noel_tree_small")!.label });
    await card.scrollIntoViewIfNeeded();
    const box = (await card.boundingBox())!;
    const to = (await page.evaluate(() => (window as unknown as W).__GAME__!.worldToScreen(420, 380)))!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
    left -= getDecorationDef("noel_tree_small")!.price;
    await expect.poll(async () => (await pieces(page)).filter((p) => p.kind === "noel_tree_small").length).toBe(2);
    await expect.poll(() => money(page)).toBe(left);

    await page.waitForFunction(() => (window as unknown as W).__GAME__!.textureStats()?.pending === false, undefined, { timeout: 60_000 });
    await page.screenshot({ path: ".claude/screenshots/noel-noi-that-bang.png" });
    await page.locator("#build-btn").click();
    // Sit in the reindeer chair, in daylight.
    await send(page, "debug_weather", { slot: WINTER_DAY });
    await send(page, "debug_warp", { x: 380, y: 495 });
    await page.waitForTimeout(500);
    await page.keyboard.press("Space");
    const chair = (await pieces(page)).find((p) => p.kind === "noel_reindeer_chair")!;
    await expect.poll(() => page.evaluate(() => {
      const g = (window as unknown as W).__GAME__!;
      return g.state.players.get(g.room.sessionId)?.seatId;
    })).toBe(chair.id);
    await page.waitForTimeout(3500); // the night tint fades out
    await page.screenshot({ path: ".claude/screenshots/noel-noi-that.png" });
    await page.locator("#build-btn").click();

    // Event off, live: the cards go away, buying is refused, owned pieces stay.
    await setEvent(page, 0);
    await expect.poll(() => cards(page, "#decor-panel")).toEqual({ all: NOEL.length, shown: 0 });
    await expect(page.locator('#decor-panel .catalog-tab[title="🎄 Noel"]')).toBeHidden();
    const owned = await pieces(page);
    expect(owned).toHaveLength(NOEL.length + 1);
    await send(page, "buy_decoration", { kind: "noel_snowman", x: 560, y: 380 });
    await expect.poll(() => refusals(page)).toContain("Đồ Noel chỉ bán trong mùa Noel");
    expect(await pieces(page)).toHaveLength(owned.length);
    expect(await money(page)).toBe(left);

    const snowman = owned.find((p) => p.kind === "noel_snowman")!;
    await send(page, "move_decoration", { id: snowman.id, x: 560, y: 380 });
    await expect.poll(async () => (await pieces(page)).find((p) => p.id === snowman.id)).toMatchObject({ x: 560, y: 380 });
    await send(page, "sell_decoration", { id: snowman.id });
    left += refundFor(getDecorationDef("noel_snowman")!);
    await expect.poll(async () => (await pieces(page)).some((p) => p.id === snowman.id)).toBe(false);
    await expect.poll(() => money(page)).toBe(left);

    // On again without a reload; selling works too.
    await setEvent(page, NOEL_ACTIVE);
    await expect.poll(async () => (await cards(page, "#decor-panel")).shown).toBe(NOEL.length);
    const wreath = owned.find((p) => p.kind === "noel_wreath")!;
    await send(page, "sell_decoration", { id: wreath.id });
    left += refundFor(getDecorationDef("noel_wreath")!);
    await expect.poll(() => money(page)).toBe(left);
  } finally {
    await cleanUp(user);
  }
});

test("T2: yard: a standing piece is built with the event on; moved and sold, but not built, with it off", async ({ page, request }) => {
  const user = uniqueUser();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await start(page, request, user);
    await setEvent(page, NOEL_ACTIVE);
    await page.locator("#build-btn").click();
    const standing = NOEL.filter((d) => d.layer === "object").length;
    await expect.poll(() => cards(page, "#build-panel")).toEqual({ all: standing, shown: standing });

    const row = [...Array(60).keys()].flatMap((cy) => [...Array(60).keys()].map((cx) => ({ cx, cy }))).find(({ cx, cy }) =>
      [0, 1, 2, 3, 4, 5, 6, 7].every((d) => canBuildCell(cx + d, cy)) && cy > 4,
    )!;
    const cell = (d: number) => ({ cx: row.cx + d, cy: row.cy });
    const key = (d: number) => tileKey(cell(d).cx, cell(d).cy, "structure");
    const tool = "decor_noel_tree_large";
    const def = getBuildTile(tool)!;
    const build = (d: number, t = tool) => send(page, "build_tiles", { tool: t, x0: cell(d).cx, y0: cell(d).cy, x1: cell(d).cx, y1: cell(d).cy });
    await build(0);
    await expect.poll(() => tileAt(page, key(0))).toBe(tool);
    await expect.poll(() => money(page)).toBe(START_MONEY - def.price);
    await build(6, "decor_noel_snowman");
    await expect.poll(() => tileAt(page, key(6))).toBe("decor_noel_snowman");
    const rect = cellRect(cell(3).cx, cell(3).cy);
    await send(page, "debug_warp", { x: rect.left + BUILD_TILE / 2, y: rect.top + 70 });
    for (const kind of ["noel_tree_large", "noel_snowman"]) await expectDrawn(page, `decor_${kind}`, kind);
    await page.waitForTimeout(1200);
    await page.screenshot({ path: ".claude/screenshots/noel-noi-that-san.png" });

    await setEvent(page, 0);
    await expect.poll(() => cards(page, "#build-panel")).toEqual({ all: standing, shown: 0 });
    await expect(page.locator("#build-panel h3", { hasText: "🎄 Noel" })).toBeHidden();
    const before = await money(page);
    await build(1);
    await expect.poll(() => refusals(page)).toContain("Đồ Noel chỉ bán trong mùa Noel");
    expect(await tileAt(page, key(1))).toBeUndefined();
    expect(await money(page)).toBe(before);

    await send(page, "move_tile", { cx: cell(0).cx, cy: cell(0).cy, toCx: cell(1).cx, toCy: cell(1).cy });
    await expect.poll(() => tileAt(page, key(1))).toBe(tool);
    await send(page, "sell_tile", { cx: cell(1).cx, cy: cell(1).cy });
    await expect.poll(() => tileAt(page, key(1))).toBeUndefined();
    await expect.poll(() => money(page)).toBe(before + buildRefund(def));
    expect(errors).toEqual([]);
  } finally {
    await cleanUp(user);
  }
});

test("T3: a client that does not know a placed piece just skips it", async ({ page, request }) => {
  const user = uniqueUser();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    // Pretend to be an older client: rename the gift pile and the snowman in the shared catalog it downloads.
    let patched = 0;
    await page.route(/shared\/src\/decor\.ts/, async (route) => {
      const res = await route.fetch();
      const body = await res.text();
      patched += Number(body.includes('"noel_gifts"'));
      await route.fulfill({ response: res, body: body.replace('"noel_gifts"', '"old_a"').replace('"noel_snowman"', '"old_b"') });
    });
    await start(page, request, user);
    expect(patched).toBeGreaterThan(0);
    await setEvent(page, NOEL_ACTIVE);
    await openShopDecorate(page);
    await send(page, "buy_decoration", { kind: "noel_gifts", x: 300, y: 460 });
    await send(page, "build_tiles", { tool: "decor_noel_snowman", x0: 10, y0: 10, x1: 10, y1: 10 });
    await send(page, "buy_decoration", { kind: "chair", x: 500, y: 460 });
    await expect.poll(async () => (await pieces(page)).map((p) => p.kind)).toEqual(["noel_gifts", "chair"]);
    await page.waitForTimeout(1000);
    await send(page, "sell_decoration", { id: (await pieces(page))[0].id });
    await expect.poll(async () => (await pieces(page)).map((p) => p.kind)).toEqual(["chair"]);
    expect(errors).toEqual([]);
  } finally {
    await cleanUp(user);
  }
});

test("T4: the other player, already in the room, sees what is placed in the yard, the garden and the tea shop", async ({ browser, request }) => {
  test.setTimeout(180_000);
  const [hostName, guestName] = [uniqueUser(), uniqueUser()];
  const contexts = [await browser.newContext(), await browser.newContext()];
  try {
    const [host, guest] = [await contexts[0].newPage(), await contexts[1].newPage()];
    const errors: string[] = [];
    guest.on("pageerror", (e) => errors.push(e.message));
    await start(host, request, hostName);
    await setEvent(host, NOEL_ACTIVE);
    const roomId = await host.evaluate(() => (window as unknown as { __GAME__: { room: { roomId: string } } }).__GAME__.room.roomId);
    await joinAsGuest(guest, roomId, guestName);
    await settled(guest);

    const yard = yardRow(4);
    await standBelow(guest, yard.cx + 1, yard.cy);
    await buildAt(host, "decor_noel_tree_large", yard.cx, yard.cy);
    await buildAt(host, "decor_noel_snowman", yard.cx + 2, yard.cy);
    await expectDrawn(guest, "decor_noel_tree_large", "noel_tree_large");
    await expectDrawn(guest, "decor_noel_snowman", "noel_snowman");
    // A second one of a kind that is loaded by now.
    await buildAt(host, "decor_noel_snowman", yard.cx + 3, yard.cy);
    await expectDrawn(guest, "decor_noel_snowman", "noel_snowman", 2);

    const garden = [...Array(24).keys()]
      .flatMap((i) => [...Array(15).keys()].map((j) => ({ cx: 105 + i, cy: -25 + j })))
      .find(({ cx, cy }) => canBuildCell(cx, cy) && areaOf({ x: cellRect(cx, cy).left, y: cellRect(cx, cy).top }) === "farm")!;
    await buildAt(host, "decor_noel_gifts", garden.cx, garden.cy);
    await expect.poll(() => tileAt(guest, tileKey(garden.cx, garden.cy, "structure"))).toBe("decor_noel_gifts");
    expect(await drawn(guest, "decor_noel_gifts")).toEqual([]); // another area: not on screen
    await send(guest, "debug_warp", FARM_ENTRY_SPAWN);
    await expectDrawn(guest, "decor_noel_gifts", "noel_gifts");

    await send(guest, "debug_warp", SHOP_ENTRY_SPAWN);
    await send(host, "buy_decoration", { kind: "noel_fireplace", x: 270, y: 460 });
    await expectDrawn(guest, "noel_fireplace", "noel_fireplace");
    expect(errors).toEqual([]);
  } finally {
    await Promise.all(contexts.map((c) => c.close()));
    await cleanUp(hostName);
    await cleanUp(guestName);
  }
});

test("T5: dropped in the yard before its artwork came: a placeholder, then the real picture", async ({ page, request }) => {
  test.setTimeout(120_000);
  const user = uniqueUser();
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  try {
    await page.route("**/decor/noel/tree_large.png*", async (route) => {
      await held;
      await route.continue();
    });
    await start(page, request, user);
    await setEvent(page, NOEL_ACTIVE);
    await settled(page);
    await page.locator("#shift-overlay .link-btn").click();
    await page.locator("#build-btn").click();
    const row = yardRow(3);
    const target = { cx: row.cx + 1, cy: row.cy };
    await standBelow(page, row.cx + 1, row.cy);
    await page.waitForTimeout(800); // the camera arrives
    const card = page.locator("#build-panel .decor-item", { hasText: getDecorationDef("noel_tree_large")!.label });
    await card.evaluate((el) => { const box = el.closest("details"); if (box) box.open = true; });
    await card.scrollIntoViewIfNeeded();
    const from = (await card.boundingBox())!;
    const r = cellRect(target.cx, target.cy);
    const to = (await page.evaluate(([x, y]) => (window as unknown as W).__GAME__!.worldToScreen(x, y), [r.left + BUILD_TILE / 2, r.top + BUILD_TILE / 2]))!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
    await expect.poll(() => tileAt(page, tileKey(target.cx, target.cy, "structure"))).toBe("decor_noel_tree_large");
    await expect.poll(() => drawn(page, "decor_noel_tree_large")).toEqual([null]);
    release();
    await expectDrawn(page, "decor_noel_tree_large", "noel_tree_large");
  } finally {
    release();
    await cleanUp(user);
  }
});

test("T6: artwork that fails is tried again after a pause, not on every redraw, and then shown", async ({ page, request }) => {
  test.setTimeout(120_000);
  const user = uniqueUser();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let asked = 0;
  let broken = true;
  try {
    await page.route("**/decor/noel/snowman.png*", (route) => {
      if (route.request().resourceType() !== "image") asked++; // the panel's own card asks as an <img>
      return broken ? route.fulfill({ status: 404, body: "" }) : route.continue();
    });
    await start(page, request, user);
    await setEvent(page, NOEL_ACTIVE);
    await settled(page);
    const row = yardRow(5);
    await standBelow(page, row.cx + 1, row.cy);
    await buildAt(page, "decor_noel_snowman", row.cx, row.cy);
    await expect.poll(() => asked).toBe(1);
    await expect.poll(() => drawn(page, "decor_noel_snowman")).toEqual([null]);
    // Building next to it redraws it.
    for (const d of [1, 2]) await buildAt(page, "decor_noel_snowman", row.cx + d, row.cy);
    await expect.poll(() => drawn(page, "decor_noel_snowman")).toEqual([null, null, null]);
    expect(asked).toBeLessThanOrEqual(2); // at most the first retry has come by now
    broken = false;
    await expectDrawn(page, "decor_noel_snowman", "noel_snowman", 3);
    expect(asked).toBeLessThanOrEqual(3);
    expect(errors).toEqual([]);
  } finally {
    await cleanUp(user);
  }
});

test("T7: in the player's house: bought from the panel's catalog, artwork fetched on demand, kept in the save and drawn in a new room", async ({ page, request }) => {
  test.setTimeout(180_000);
  const user = uniqueUser();
  const house = { kind: housesForSale()[0].id, cx: 25, cy: 14 };
  const room = houseRoom(0, house.kind);
  const spots = [
    { kind: "noel_tree_large", x: room.x + 120, y: room.y + 200 },
    { kind: "noel_wreath", x: room.x + 300, y: room.y + 42 },
    { kind: "noel_rug", x: room.x + 420, y: room.y + 230 },
  ];
  const goIn = () => send(page, "debug_warp", HOUSE_ENTRY_SPAWN);
  try {
    await start(page, request, user);
    await setEvent(page, NOEL_ACTIVE);
    const put = await request.put(`${TEST_SERVER_URL}/admin/users/${encodeURIComponent(user)}/shop`, { headers: AUTH, data: { house } });
    expect(put.status()).toBe(200);
    await settled(page);
    await goIn();
    await page.locator("#build-btn").click();
    await expect.poll(() => cards(page, "#decor-panel")).toEqual({ all: NOEL.length, shown: NOEL.length });
    const fetched: string[] = [];
    page.on("request", (req) => req.url().includes("/decor/noel/") && fetched.push(new URL(req.url()).pathname));
    for (const { kind, x, y } of spots) {
      await send(page, "buy_decoration", { kind, x, y });
      await expectDrawn(page, kind, kind);
    }
    expect(fetched.map((p) => p.split("/").pop()).sort()).toEqual(["rug.png", "tree_large.png", "wreath.png"]);
    await page.screenshot({ path: ".claude/screenshots/noel-noi-that-trong-nha.png" });
    const bought = await pieces(page);

    const saved = async () => {
      const res = await request.get(`${TEST_SERVER_URL}/admin/users/${encodeURIComponent(user)}`, { headers: AUTH });
      const { shop } = (await res.json()) as { shop: { house: unknown; decorations: Placed[] } };
      return { house: shop.house, kinds: shop.decorations.map((d) => d.kind).sort() };
    };
    const kinds = spots.map((s) => s.kind).sort();
    expect(await saved()).toMatchObject({ house, kinds });
    await page.evaluate(() => localStorage.clear()); // or the page skips the name form
    await joinAsHost(page, user);
    await settled(page);
    await goIn();
    for (const { kind } of spots) await expectDrawn(page, kind, kind);
    expect((await pieces(page)).map(({ kind, x, y }) => ({ kind, x, y }))).toEqual(bought.map(({ kind, x, y }) => ({ kind, x, y })));
  } finally {
    await cleanUp(user);
  }
});
