import { expect, test, type Browser, type Page } from "@playwright/test";
import { LIVESTOCK, LIVESTOCK_ENTER_ZONE, LIVESTOCK_ENTRY_SPAWN, LIVESTOCK_EXIT_ZONE, LIVESTOCK_GATE, LIVESTOCK_MILL_PRICE, LIVESTOCK_YARD_SPAWN, emptyFarmSave, emptyLivestockSave, encodeLivestockSave, formatMoneyFull } from "@boba/shared";
import type { LivestockRenderInfo } from "../client/src/scenes/LivestockView";
import noelAtlas from "../client/src/noel/atlas.json" with { type: "json" };
import { NOEL_LAYOUT } from "../client/src/noel/noelLayout";
import { MILL, PEN_PLANS } from "../client/src/scenes/livestockMotion";
import { createCharacter, joinAsGuest, joinAsHost, writeShopSave } from "./helpers";
import { fullLivestock, makeAnimal } from "./livestockSave";

/**
 * The livestock farm as a place (its rules are in unit-tests/livestock*.test.ts):
 * - T1: through the gate in the street and out again; the gate blocks the way; its pictures load only near it.
 * - T2: both players see the same herd and the same workers, every animal in the picture of its age and state.
 * - T3: pens and mill that are not bought yet.
 * - T4: workers feed, mill, collect eggs, milk and shear with the right tool in hand.
 * - T5: petting: a heart on both screens; a second tap, a far animal and a worker open the panel.
 * - T6: a sold animal is led to the truck, which drives off and comes back.
 * - T7: a client that does not know the farm stays outside and stays connected.
 * - T8: carrying, dancing, hugging and jumping between places in the farm; no lamp glow at "Siêu nhẹ".
 * - T9: farm and panel together on phones: a tapped animal opens on its card, a sale in the panel starts the truck, and
 *   the panel covers neither the farm nor the action button.
 * - T10: the signs in the street around the gate are clear of each other and of the Noel pieces, on phones too.
 * - T11: a sold animal never shows up in its pen again, however late the change of the state arrives.
 * - T12: a player from before the wardrobe creates a character and then opens a farm; workers and player are dressed.
 * - T13: the mill's sign: how to buy it for the host, that it is missing for a guest, then its name and whether it runs;
 *   a tap on the mill or its sign opens the panel at the mill. On phones the sign is clear of the barns' signs, the
 *   coop and the door of the workers' house.
 */

type Hook = {
  room: { roomId: string; sessionId: string };
  state: {
    players: Map<string, { x: number; y: number; money: number; dancing: boolean; carrying: string; carriedBy: string; hugWith: string }>;
    livestock: { enabled: boolean; animals: Map<string, { id: number; petUntil: number }> };
  };
  send(type: string, payload?: unknown): void;
  livestock(): LivestockRenderInfo | null;
  mapFrameStats(): { area: string } | null;
  worldToScreen(x: number, y: number): { x: number; y: number } | null;
  canvasUi(): { signs: { text: string; left: number; right: number; top: number; bottom: number }[]; button: { x: number; y: number; radius: number } | null } | null;
  lights(): { kind: string; alpha: number }[];
};
type Win = { __GAME__?: Hook; __OPENED__?: unknown[] };

const user = (tag: string) => `${tag}${Math.random().toString(36).slice(2, 9)}`;
const send = (page: Page, type: string, payload?: unknown) => page.evaluate(([t, p]) => (window as Win).__GAME__!.send(t as string, p), [type, payload] as const);
const area = (page: Page) => page.evaluate(() => (window as Win).__GAME__!.mapFrameStats()?.area);
const farm = (page: Page) => page.evaluate(() => (window as Win).__GAME__!.livestock()!);
const me = (page: Page) =>
  page.evaluate(() => {
    const g = (window as Win).__GAME__!;
    const { x, y, money, dancing, carrying, carriedBy, hugWith } = g.state.players.get(g.room.sessionId)!;
    return { x, y, money, dancing, carrying: !!carrying, carriedBy: !!carriedBy, hugging: !!hugWith };
  });
const ready = (page: Page) => page.waitForFunction(() => !!(window as Win).__GAME__?.mapFrameStats());
const middle = (r: { left: number; right: number; top: number; bottom: number }) => ({ x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 });

async function host(browser: Browser, livestock?: Record<string, unknown>): Promise<Page> {
  const name = user("lsh");
  if (livestock) await writeShopSave(name, { version: 1, money: 100_000, decorations: [], tiles: {}, livestock });
  const page = await (await browser.newContext()).newPage();
  await joinAsHost(page, name, "Linh");
  await ready(page);
  return page;
}
async function guest(browser: Browser, of: Page, before?: (page: Page) => Promise<void>): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await before?.(page);
  await joinAsGuest(page, await of.evaluate(() => (window as Win).__GAME__!.room.roomId), user("lsg"), "Khoa");
  await ready(page);
  return page;
}
/** Stand in the farm (area coordinates) with everything drawn. */
async function enter(page: Page, x = 430, y = 332) {
  await send(page, "debug_warp", { x: LIVESTOCK.x + x, y });
  await expect.poll(async () => (await farm(page)).ready, { timeout: 20_000 }).toBe(true);
}
const close = (...pages: Page[]) => Promise.all(pages.map((p) => p.context().close()));
const tap = async (page: Page, x: number, y: number) => {
  const p = await page.evaluate(([px, py]) => (window as Win).__GAME__!.worldToScreen(px, py)!, [LIVESTOCK.x + x, y]);
  await page.mouse.click(p.x, p.y);
};
const listen = (page: Page) =>
  page.evaluate(() => {
    const opened: unknown[] = ((window as Win).__OPENED__ = []);
    window.addEventListener("livestock-open", (e) => opened.push((e as CustomEvent).detail));
  });
const opened = (page: Page) => page.evaluate(() => (window as Win).__OPENED__!);

test("T1: through the gate and out again; it blocks the way; pictures only load near it", async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  const fetched: string[] = [];
  page.on("request", (r) => void (/assets\/livestock\/.*png/.test(r.url()) && fetched.push(r.url())));
  await joinAsHost(page, user("lsh"), "Linh");
  await ready(page);
  await send(page, "debug_warp", { x: 260, y: 1500 });
  await expect.poll(() => area(page)).toBe("yard");
  await page.waitForTimeout(500);
  expect(fetched).toEqual([]);

  await send(page, "debug_warp", { x: LIVESTOCK_GATE.left + 50, y: LIVESTOCK_GATE.bottom + 60 });
  await expect.poll(async () => (await farm(page)).gate, { timeout: 15_000 }).toBe(true);
  expect(fetched.length).toBe(3);
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(1500);
  await page.keyboard.up("KeyW");
  const stopped = await me(page);
  expect(stopped.y).toBeGreaterThanOrEqual(LIVESTOCK_GATE.bottom);
  expect(stopped.y).toBeLessThan(LIVESTOCK_GATE.bottom + 40);

  await send(page, "debug_warp", middle(LIVESTOCK_ENTER_ZONE));
  await expect.poll(() => area(page)).toBe("livestock");
  expect((await me(page)).x).toBe(LIVESTOCK_ENTRY_SPAWN.x);
  await expect(page.locator("#build-btn")).toBeDisabled();
  await expect(page.locator("#shift-overlay")).toBeHidden();
  await page.waitForTimeout(800); // the door does not answer twice in a row
  await page.keyboard.down("KeyS"); // down the path to the exit
  await expect.poll(() => area(page), { timeout: 10_000 }).toBe("yard");
  await page.keyboard.up("KeyS");
  expect(Math.abs((await me(page)).x - LIVESTOCK_YARD_SPAWN.x)).toBeLessThan(40);
  expect((await farm(page)).animals).toEqual([]);
  await close(page);
});

test("T2: both players see the same herd and workers, each animal as its age and state", async ({ browser }) => {
  const now = Date.now();
  const a = await host(browser, fullLivestock(now));
  const b = await guest(browser, a);
  for (const page of [a, b]) {
    await send(page, "debug_weather", { slot: 0 });
    await enter(page, page === a ? 400 : 440);
  }
  await expect.poll(async () => (await farm(b)).workers.filter((w) => w.shown && w.dressed).length, { timeout: 20_000 }).toBe(3);
  let near = 0;
  let total = 0;
  for (let i = 0; i < 6; i++) {
    await a.waitForTimeout(1500);
    const [one, two] = await Promise.all([farm(a), farm(b)]);
    expect(one.animals.map((v) => v.id).sort()).toEqual(two.animals.map((v) => v.id).sort());
    for (const v of one.animals) {
      const w = two.animals.find((o) => o.id === v.id)!;
      total += 1;
      if (Math.hypot(v.x - w.x, v.y - w.y) < 45) near += 1;
    }
    expect(one.workers.map((w) => w.task)).toEqual(two.workers.map((w) => w.task));
  }
  expect(near / total).toBeGreaterThan(0.9);
  const { animals, barns, troughs } = await farm(a);
  expect(animals).toHaveLength(24);
  expect(animals.every((v) => v.shown && v.x > 200 && v.x < 960 && v.y > 80 && v.y < 580)).toBe(true);
  const sets = new Set(animals.map((v) => v.set));
  for (const age of ["non", "choai", "lon", "gia"]) expect([...sets].some((s) => s.includes(`_${age}`)), age).toBe(true);
  for (const [id, set] of [[18, "heo_non"], [21, "bo_gia"]] as const) expect(animals.find((v) => v.id === id)?.set).toContain(set.split("_")[0]);
  expect(barns.coop).toEqual({ owned: true, label: "Gà, vịt 10/10" });
  expect(troughs).toEqual({ coop: "full", pen: "full", sty: "full", cowshed: "full" });

  // At night everybody sleeps where nobody else does.
  await send(a, "debug_weather", { slot: 1 });
  await expect.poll(async () => (await farm(a)).animals.filter((v) => v.pose.startsWith("sleep")).length, { timeout: 30_000 }).toBeGreaterThan(18);
  await expect.poll(() => a.evaluate(() => (window as Win).__GAME__!.lights().filter((l) => l.kind.startsWith("livestock") && l.alpha > 0.1).length), { timeout: 15_000 }).toBe(8);
  await close(a, b);
});

test("T3: what is not bought is a sign with a faint picture; hungry animals show what they miss", async ({ browser }) => {
  const now = Date.now();
  const save = emptyLivestockSave(now);
  save.barns = ["coop"];
  save.workers = [{ look: "braids", freeAt: now }];
  save.animals = [makeAnimal(1, "chicken", now, { eatUntil: 0, trough: 0 }), makeAnimal(2, "duck", now, { eatUntil: 0, trough: 0 })];
  save.nextId = 3;
  const page = await host(browser, encodeLivestockSave(save));
  await send(page, "debug_weather", { slot: 0 });
  await enter(page);
  const info = await farm(page);
  expect(info.barns).toEqual({
    coop: { owned: true, label: "Gà, vịt 2/10" }, pen: { owned: false, label: "Dê, cừu: chưa có chuồng" },
    sty: { owned: false, label: "Heo: chưa có chuồng" }, cowshed: { owned: false, label: "Bò: chưa có chuồng" },
  });
  expect(info.mill).toBe("none");
  expect(info.troughs).toEqual({ coop: "empty", pen: "none", sty: "none", cowshed: "none" });
  expect(info.animals.map((v) => v.act)).toEqual(["hungry", "hungry"]);
  // Buying shows at once: the new barn, its first animal walking in through the gate.
  await send(page, "livestock_action", { action: "buy_barn", barn: "cowshed" });
  await expect.poll(async () => (await farm(page)).barns.cowshed.owned).toBe(true);
  await send(page, "livestock_action", { action: "buy_animal", species: "cow", count: 1 });
  await expect.poll(async () => (await farm(page)).animals.find((v) => v.species === "cow")?.set).toBe("bo_non");
  await close(page);
});

test("T4: workers do each job with its tool in hand", async ({ browser }) => {
  test.setTimeout(150_000);
  const now = Date.now();
  const livestock = fullLivestock(now, (animals) => {
    const give = (id: number, more: object) => Object.assign(animals.find((a) => a.id === id)!, more);
    give(1, { level: 9, ready: 2, readyValue: 60 });
    give(9, { level: 9, ready: 1, readyValue: 40 });
    give(12, { level: 9, ready: 1, readyValue: 60 });
    give(14, { level: 9, ready: 1, readyValue: 90 });
    give(23, { level: 9, ready: 1, readyValue: 150 });
    give(19, { level: 9, kg: 95, ready: 1, readyValue: 60, unweighed: 9 });
    give(16, { trough: 0 });
  });
  const page = await host(browser, livestock);
  await send(page, "debug_weather", { slot: 0 });
  await enter(page);
  const seen = new Set<string>();
  const tools = { basket_ga: "basket_ga", bucket: "bucket", shears: "shears", stool: "stool", sack: "sack_" };
  await expect
    .poll(async () => {
      for (const w of (await farm(page)).workers) {
        if (!w.shown) continue;
        for (const [name, frame] of Object.entries(tools)) if (w.tool.includes(frame)) seen.add(name);
        if (w.task === "weigh") seen.add("weigh");
        // Whoever works holds something; the hand is part of the pose.
        if (w.phase === "working" && w.task !== "weigh") expect(w.tool, w.task).not.toBe("");
      }
      return [...seen].sort();
    }, { timeout: 100_000, intervals: [200] })
    .toEqual([...Object.keys(tools), "weigh"].sort());
  await close(page);
});

test("T5: a tap pets a near animal, on both screens; other taps open the panel", async ({ browser }) => {
  const save = emptyLivestockSave(Date.now());
  save.barns = ["cowshed", "pen"];
  save.workers = [{ look: "leaf_hat", freeAt: Date.now() }];
  save.animals = [makeAnimal(1, "cow", Date.now()), makeAnimal(2, "goat", Date.now())];
  save.nextId = 3;
  const a = await host(browser, encodeLivestockSave(save));
  const b = await guest(browser, a);
  for (const page of [a, b]) await enter(page);
  await send(a, "debug_weather", { slot: 1 }); // asleep they stay in one place
  await listen(b);
  await b.waitForTimeout(9000);
  const at = async (id: number) => (await farm(b)).animals.find((v) => v.id === id)!;
  // Far away: the panel opens for that animal, nobody is petted.
  const goat = await at(2);
  await tap(b, goat.x, goat.y - 8);
  await expect.poll(() => opened(b)).toEqual([{ id: 2 }]);

  const cow = await at(1);
  await send(b, "debug_warp", { x: LIVESTOCK.x + cow.x + 50, y: cow.y + 24 });
  await b.waitForTimeout(600);
  await tap(b, cow.x, cow.y - 10);
  for (const page of [a, b]) await expect.poll(async () => (await farm(page)).hearts, { intervals: [50] }).toEqual([1]);
  await expect.poll(() => b.evaluate(() => (window as Win).__GAME__!.state.livestock.animals.get("1")!.petUntil)).toBeGreaterThan(Date.now());
  expect(await opened(b)).toHaveLength(1);
  await b.waitForTimeout(1000);
  await tap(b, cow.x, cow.y - 10);
  await expect.poll(() => opened(b)).toEqual([{ id: 2 }, { id: 1 }]);
  const [worker] = (await farm(b)).workers;
  await tap(b, worker.x, worker.y - 20);
  await expect.poll(() => opened(b)).toEqual([{ id: 2 }, { id: 1 }, {}]);
  await close(a, b);
});

test("T6: a sold animal is led to the truck and driven off, on both screens", async ({ browser }) => {
  test.setTimeout(120_000);
  const a = await host(browser, fullLivestock());
  const b = await guest(browser, a);
  for (const page of [a, b]) await enter(page);
  const before = (await me(a)).money;
  await send(a, "livestock_action", { action: "sell_animal", id: 21 });
  await expect.poll(async () => (await me(a)).money).toBeGreaterThan(before);
  const phases = [new Set<string>(), new Set<string>()];
  await expect
    .poll(async () => {
      const both = await Promise.all([farm(a), farm(b)]);
      both.forEach(({ truck, animals }, i) => {
        phases[i].add(truck.phase);
        if (["fetch", "lead", "load"].includes(truck.phase)) expect(truck.cargo).toEqual([21]);
        expect(animals.some((v) => v.id === 21)).toBe(false);
      });
      return both.every((s, i) => s.truck.phase === "idle" && phases[i].size > 3);
    }, { timeout: 60_000, intervals: [150] })
    .toBe(true);
  for (const seen of phases) expect([...seen]).toEqual(expect.arrayContaining(["fetch", "lead", "drive", "away", "back", "idle"]));
  // Leaving in the middle of the next one leaves nothing behind.
  await send(a, "livestock_action", { action: "sell_animal", id: 22 });
  await expect.poll(async () => (await farm(a)).truck.phase, { intervals: [100] }).toBe("fetch");
  await send(a, "debug_warp", LIVESTOCK_YARD_SPAWN);
  await expect.poll(async () => (await farm(a)).truck).toEqual({ phase: "idle", cargo: [], waiting: 0 });
  await close(a, b);
});

test("T11: a sold animal does not come back when the state arrives after the news", async ({ browser }) => {
  const LATE_MS = 1000;
  const STATE_PATCH = 15; // Colyseus Protocol.ROOM_STATE_PATCH
  const name = user("lsh");
  await writeShopSave(name, { version: 1, money: 100_000, decorations: [], tiles: {}, livestock: fullLivestock() });
  const page = await (await browser.newContext()).newPage();
  let late = 0;
  await page.routeWebSocket(/sessionId=/, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((message) => {
      if (typeof message === "string" || message[0] !== STATE_PATCH) return ws.send(message);
      late += 1;
      setTimeout(() => ws.send(message), LATE_MS);
    });
  });
  await joinAsHost(page, name, "Linh");
  await ready(page);
  await enter(page);
  // Every frame from the news of the sale until well after the state followed.
  const seen = await page.evaluate(async () => {
    const g = (window as Win).__GAME__!;
    g.send("livestock_action", { action: "sell_animal", id: 21 });
    const result = { inState: 0, drawnAgain: 0, gone: false };
    let from = 0;
    const started = performance.now();
    while (performance.now() - started < 15_000 && !(from && performance.now() - from > 4000)) {
      await new Promise(requestAnimationFrame);
      const { truck, animals } = g.livestock()!;
      if (!from && truck.cargo.includes(21)) from = performance.now();
      if (!from) continue;
      result.gone = !g.state.livestock.animals.has("21");
      if (!result.gone) result.inState += 1;
      if (animals.some((v) => v.id === 21)) result.drawnAgain += 1;
    }
    return result;
  });
  expect(late).toBeGreaterThan(0);
  expect(seen.inState, "the news came first").toBeGreaterThan(0);
  expect(seen).toMatchObject({ drawnAgain: 0, gone: true });
  expect((await farm(page)).animals).toHaveLength(23);
  await close(page);
});

test("T12: a player from before the wardrobe makes a character, then walks in and starts a farm", async ({ browser }) => {
  const name = user("lso");
  await writeShopSave(name, { version: 1, money: 5000, decorations: [], tiles: {}, progress: { xp: 260 } }); // neither wardrobe nor farm
  const page = await (await browser.newContext()).newPage();
  await page.goto("/?test=1");
  await page.locator("#username-input").fill(name);
  await page.locator("#name-form button[type=submit]").click();
  await expect(page.locator(".fw-creator .gifts .fw-item").first()).toBeVisible(); // known as a returning player
  await createCharacter(page, "Khoa");
  await page.locator("#create-btn").click();
  await ready(page);
  await send(page, "debug_warp", middle(LIVESTOCK_ENTER_ZONE));
  await expect.poll(() => area(page)).toBe("livestock");
  await send(page, "livestock_action", { action: "buy_barn", barn: "coop" });
  await send(page, "livestock_action", { action: "hire_worker", look: "leaf_hat" });
  await send(page, "livestock_action", { action: "buy_animal", species: "chicken", count: 1 });
  await expect.poll(async () => (await farm(page)).animals.length, { timeout: 20_000 }).toBe(1);
  await expect.poll(async () => (await farm(page)).workers.map((w) => w.shown && w.dressed), { timeout: 20_000 }).toEqual([true]);
  await page.screenshot({ path: ".agents/screenshots/t42-old-player-farm.png" });
  await close(page);
});

test("T7: a client that does not know the farm stays outside, connected", async ({ browser }) => {
  const a = await host(browser, fullLivestock());
  const b = await guest(browser, a, (page) =>
    page.route("**/matchmake/**", (route) => {
      const body = route.request().postDataJSON() as Record<string, unknown> | null;
      if (!body || !("livestock" in body)) return route.continue();
      delete body.livestock;
      return route.continue({ postData: JSON.stringify(body) });
    }),
  );
  await enter(a);
  await send(b, "debug_warp", middle(LIVESTOCK_ENTER_ZONE));
  await b.waitForTimeout(2500);
  expect(await area(b)).toBe("yard");
  await send(a, "livestock_action", { action: "sell_animal", id: 21 });
  await b.waitForTimeout(1000);
  expect(await b.evaluate(() => (window as Win).__GAME__!.state.players.size)).toBe(2);
  expect(await area(a)).toBe("livestock");
  await close(a, b);
});

test("T8: carrying, dancing and hugging in the farm, in and out together; Siêu nhẹ has no glow", async ({ browser }) => {
  const a = await host(browser, fullLivestock());
  const b = await guest(browser, a);
  await send(a, "debug_warp", { x: LIVESTOCK_YARD_SPAWN.x, y: LIVESTOCK_YARD_SPAWN.y + 20 });
  await send(b, "debug_warp", { x: LIVESTOCK_YARD_SPAWN.x + 36, y: LIVESTOCK_YARD_SPAWN.y + 20 });
  await a.waitForTimeout(500);
  await send(a, "carry");
  await expect.poll(async () => (await me(a)).carrying).toBe(true);
  await send(a, "debug_warp", middle(LIVESTOCK_ENTER_ZONE));
  for (const page of [a, b]) await expect.poll(() => area(page)).toBe("livestock");
  await send(a, "carry");
  await expect.poll(async () => (await me(b)).carriedBy).toBe(false);
  await send(b, "dance");
  await expect.poll(async () => (await me(b)).dancing).toBe(true);
  await send(b, "dance");
  await send(a, "debug_warp", { x: LIVESTOCK.x + 560, y: 332 });
  await send(b, "debug_warp", { x: LIVESTOCK.x + 596, y: 332 });
  await a.waitForTimeout(500);
  await send(a, "hug");
  await expect.poll(async () => (await me(a)).hugging).toBe(true);
  await send(a, "hug");

  await send(a, "debug_weather", { slot: 1 });
  const glows = () => a.evaluate(() => (window as Win).__GAME__!.lights().filter((l) => l.kind.startsWith("livestock")).length);
  await expect.poll(glows).toBe(8);
  await a.evaluate(() => ["#graphics-btn", ".graphics-level[data-level=ultra]", "#modal-close"].forEach((s) => document.querySelector<HTMLElement>(s)!.click()));
  await a.waitForTimeout(500);
  expect((await farm(a)).animals).toHaveLength(24);
  await send(a, "debug_warp", middle(LIVESTOCK_EXIT_ZONE));
  await expect.poll(() => area(a)).toBe("yard");
  expect(await glows()).toBe(0);
  await close(a, b);
});

for (const viewport of [{ width: 640, height: 360 }, { width: 360, height: 800 }]) {
  const size = `${viewport.width}x${viewport.height}`;
  test(`T9: farm and panel together at ${size}`, async ({ browser }) => {
    const name = user("lsp");
    await writeShopSave(name, { version: 1, money: 100_000, decorations: [], tiles: {}, livestock: fullLivestock() });
    const page = await (await browser.newContext({ viewport, isMobile: true, hasTouch: true })).newPage();
    // The first tap would go fullscreen and resize the page.
    await page.addInitScript(() => (Element.prototype.requestFullscreen = () => Promise.reject(new Error("off in tests"))));
    await joinAsHost(page, name, "Linh");
    await ready(page);
    await send(page, "debug_weather", { slot: 1 }); // asleep they stay in one place
    await enter(page);
    await expect(page.locator("#livestock-panel")).toBeVisible();
    await page.waitForTimeout(9000);

    /** Where a point of the farm is on the page, and whether a finger there reaches the canvas. */
    const at = (x: number, y: number) =>
      page.evaluate(([px, py]) => {
        const p = (window as Win).__GAME__!.worldToScreen(px, py)!;
        return { ...p, free: document.elementFromPoint(p.x, p.y)?.tagName === "CANVAS" };
      }, [LIVESTOCK.x + x, y]);
    const herd = (await farm(page)).animals;
    const covered: number[] = [];
    for (const v of herd) if (!(await at(v.x, v.y - 8)).free) covered.push(v.id);
    expect(covered, "animals under a panel or a button").toEqual([]);
    // The action button is drawn on the canvas: no place where an animal stops lies under it (46 x 28 px of a grown pig).
    const button = (await page.evaluate(() => (window as Win).__GAME__!.canvasUi()!.button))!;
    const under = (p: { x: number; y: number }) => Math.abs(p.x - button.x) < button.radius + 23 && p.y > button.y - button.radius && p.y - 28 < button.y + button.radius;
    for (const plan of Object.values(PEN_PLANS)) expect([...plan.spots, ...plan.beds, ...plan.service].filter(under)).toEqual([]);
    expect(herd.filter(under).map((v) => v.id)).toEqual([]);

    const cow = herd.find((v) => v.id === 22)!;
    const spot = await at(cow.x, cow.y - 8);
    await page.touchscreen.tap(spot.x, spot.y);
    const card = page.locator('.ls-card[data-id="22"]');
    await expect(card).toBeInViewport();
    await page.screenshot({ path: `.agents/screenshots/t40-${size}-card.png` });
    await card.locator(".ls-sell").tap();
    await page.waitForTimeout(500); // the first moment of the question ignores taps
    await card.locator(".ls-yes").tap();
    await expect.poll(async () => (await farm(page)).truck.cargo, { intervals: [100] }).toEqual([22]);
    await expect(card).toHaveCount(0);
    await page.waitForTimeout(3000);
    await page.screenshot({ path: `.agents/screenshots/t40-${size}-sold.png` });
    await expect.poll(async () => (await farm(page)).truck.phase, { timeout: 40_000 }).toBe("idle");
    await close(page);
  });
}

for (const viewport of [{ width: 640, height: 360 }, { width: 1280, height: 800 }]) {
  test(`T10: signs around the gate at ${viewport.width}x${viewport.height}`, async ({ browser }) => {
    const phone = viewport.width < 1000;
    const page = await (await browser.newContext({ viewport, isMobile: phone, hasTouch: phone })).newPage();
    await joinAsHost(page, user("lss"), "Linh");
    await ready(page);
    const all = () => page.evaluate(() => (window as Win).__GAME__!.canvasUi()!.signs);
    await expect.poll(async () => (await all()).some((s) => s.text === "Bước lên thảm để vào trại")).toBe(true);
    // Under the buildings, from the pond's gate to the garden's: the hints and the signposts.
    const signs = (await all()).filter((s) => s.top > LIVESTOCK_GATE.bottom && s.left > -1800 && s.right < 0);
    expect(signs.map((s) => s.text)).toEqual(expect.arrayContaining(["⬅ 🎣 Khu câu cá", "⬅ 🐄 Trại chăn nuôi", "Bước lên thảm để vào nhà hàng"]));
    type Box = { left: number; right: number; top: number; bottom: number };
    const over = (p: Box, q: Box) => p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom;
    const pictures = noelAtlas.pictures as unknown as Record<string, number[]>;
    const pieces = NOEL_LAYOUT.yard.standing.map(({ art, x, y, scale = 1 }) => {
      const width = (art === "tree" ? 96 : pictures[art][2]) * scale;
      return { text: `${art} ${x}`, left: x - width / 2, right: x + width / 2, top: y - pictures[art][3] * scale, bottom: y };
    });
    const clashes = signs.flatMap((s, i) => [...signs.slice(i + 1), ...pieces].filter((o) => over(s, o)).map((o) => `${s.text} x ${o.text}`));
    expect(clashes).toEqual([]);
    await close(page);
  });
}

const PRICE = formatMoneyFull(LIVESTOCK_MILL_PRICE);
const OFFER = `Máy xay cám\n${PRICE}\nchạm để mua`;

test("T13: the mill says what it is, and a tap leads to it", async ({ browser }) => {
  const now = Date.now();
  const save = emptyLivestockSave(now);
  save.barns = ["coop"];
  save.workers = [{ look: "braids", freeAt: now }];
  save.animals = [makeAnimal(1, "chicken", now, { eatUntil: 0, trough: 0 })];
  save.nextId = 2;
  const garden = emptyFarmSave(now);
  garden.storage.vegetables = { corn: 10 };
  const name = user("lsh");
  await writeShopSave(name, { version: 1, money: 100_000, decorations: [], tiles: {}, farm: garden, livestock: encodeLivestockSave(save) });
  const a = await (await browser.newContext()).newPage();
  await joinAsHost(a, name, "Linh");
  await ready(a);
  const b = await guest(browser, a);
  const label = async (page: Page) => (await farm(page)).millLabel;
  for (const page of [a, b]) {
    await enter(page);
    await listen(page);
  }
  await expect.poll(() => label(a)).toBe(OFFER);
  await expect.poll(() => label(b)).toBe("Máy xay cám:\nchưa có");
  await tap(a, MILL.x, MILL.y - 20);
  await expect.poll(() => opened(a)).toEqual([{ section: "mill" }]);
  await expect(a.locator('[data-section="mill"]')).toBeInViewport();
  await tap(a, MILL.x, MILL.y - 90); // the sign
  await expect.poll(() => opened(a)).toEqual([{ section: "mill" }, { section: "mill" }]);
  await tap(b, MILL.x, MILL.y - 20);
  await expect.poll(() => opened(b)).toEqual([{ section: "mill" }]);
  await a.screenshot({ path: ".agents/screenshots/t44-host-no-mill.png" });
  await b.screenshot({ path: ".agents/screenshots/t44-guest-no-mill.png" });
  // The house and a barn still open the panel as it is.
  await tap(a, 40, 120);
  await tap(a, 262, 150);
  await expect.poll(() => opened(a)).toEqual([{ section: "mill" }, { section: "mill" }, {}, {}]);

  // Bought: the worker brings the corn, it runs for 20 s, then only its name is left.
  await send(a, "livestock_action", { action: "buy_mill" });
  for (const page of [a, b]) await expect.poll(() => label(page), { intervals: [100] }).toBe("Máy xay cám");
  for (const page of [a, b]) await expect.poll(() => label(page), { timeout: 20_000 }).toBe("Máy xay cám\nđang xay");
  await a.screenshot({ path: ".agents/screenshots/t44-running.png" });
  for (const page of [a, b]) await expect.poll(() => label(page), { timeout: 40_000 }).toBe("Máy xay cám");
  await tap(b, MILL.x, MILL.y - 40);
  await expect.poll(() => opened(b)).toEqual([{ section: "mill" }, { section: "mill" }]);
  await expect(b.locator('[data-section="millwork"]')).toBeInViewport();
  await close(a, b);
});

for (const viewport of [{ width: 640, height: 360 }, { width: 360, height: 800 }]) {
  const size = `${viewport.width}x${viewport.height}`;
  test(`T13: the mill's sign at ${size}`, async ({ browser }) => {
    const page = await (await browser.newContext({ viewport, isMobile: true, hasTouch: true })).newPage();
    const save = emptyLivestockSave(Date.now());
    save.workers = [{ look: "braids", freeAt: 0 }];
    const name = user("lsm");
    await writeShopSave(name, { version: 1, money: 100_000, decorations: [], tiles: {}, livestock: encodeLivestockSave(save) });
    await joinAsHost(page, name, "Linh");
    await ready(page);
    await enter(page);
    await send(page, "debug_weather", { slot: 0 });
    /** The sign stands clear of the other signs, the coop's picture and the door of the workers' house. */
    const clear = async (text: string) => {
      await expect.poll(async () => (await farm(page)).millLabel).toBe(text);
      const signs = await page.evaluate(() => (window as Win).__GAME__!.canvasUi()!.signs);
      const inFarm = signs.filter((s) => s.left >= LIVESTOCK.x && s.right <= LIVESTOCK.x + LIVESTOCK.width);
      const own = inFarm.find((s) => s.text === text)!;
      expect(own, "inside the farm").toBeTruthy();
      expect(inFarm.length).toBeGreaterThanOrEqual(6); // four barns, the way out
      const over = (o: { left: number; right: number; top: number; bottom: number }) => o.left < own.right && own.left < o.right && o.top < own.bottom && own.top < o.bottom;
      expect(inFarm.filter((s) => s !== own && over(s)).map((s) => s.text)).toEqual([]);
      const coop = { left: LIVESTOCK.x + 211, right: LIVESTOCK.x + 313, top: 82, bottom: 177 };
      const house = { left: LIVESTOCK.x + 12, right: LIVESTOCK.x + 140, top: 8, bottom: 138 };
      expect({ coop: over(coop), house: over(house) }, JSON.stringify(own)).toEqual({ coop: false, house: false });
    };
    await clear(OFFER);
    await page.waitForTimeout(3000); // full daylight
    await page.screenshot({ path: `.claude/screenshots/t45-${size}-sign.png` });
    await send(page, "livestock_action", { action: "buy_mill" });
    await clear("Máy xay cám");
    await close(page);
  });
}
