import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  ALL_STATIONS,
  NOEL_ACTIVE,
  NOEL_ALL_PARTS,
  PLAYER_RADIUS,
  StationType,
  findInteractTarget,
  getDish,
  getDrink,
  isKitchenStation,
  parseFood,
  resolveCollisions,
  type StationDef,
} from "@boba/shared";
import { joinAsGuest, joinAsHost } from "./helpers";

type Delivered = { by: string; drinkName: string; served: number; total: number; amount: number };
type Win = {
  __GAME__?: {
    send(type: string, payload?: unknown): void;
    room: { roomId: string; sessionId: string; onMessage(type: string, cb: (e: Delivered) => void): void };
    state: {
      phase: string;
      noelParts: number;
      orders: { drinks: string; servedMask: number; timeLeft: number }[];
      players: { get(id: string): { heldItem: string; x: number; y: number } | undefined };
      stations: { get(id: string): { item: string; progress: number } | undefined };
    };
  };
  __delivered?: Delivered[];
};

const send = (page: Page, type: string, payload?: unknown) =>
  page.evaluate(([t, p]) => (window as unknown as Win).__GAME__!.send(t as string, p), [type, payload] as const);

const held = (page: Page) =>
  page.evaluate(() => {
    const g = (window as unknown as Win).__GAME__!;
    return g.state.players.get(g.room.sessionId)?.heldItem;
  });

const waitHeld = (page: Page, item: string) => expect.poll(() => held(page), { timeout: 15_000 }).toBe(item);

/** A free spot next to a station from which the action button uses that station. Nobody walks in these tests, so players keep facing down. */
function standAt(def: StationDef): { x: number; y: number } {
  const [dx, dy] = [def.width / 2 + PLAYER_RADIUS + 1, def.height / 2 + PLAYER_RADIUS + 1];
  const spots = [[0, dy], [0, -dy], [dx, 0], [-dx, 0]].map(([ox, oy]) => ({ x: def.x + ox, y: def.y + oy }));
  const spot = spots.find((p) => {
    const free = resolveCollisions(p);
    if (free.x !== p.x || free.y !== p.y) return false;
    const target = findInteractTarget(p, [], [], "down");
    return target?.type === "station" && target.def.id === def.id;
  });
  if (!spot) throw new Error(`no place to stand at ${def.id}`);
  return spot;
}

/** Stand at a station and press the action button. */
async function use(page: Page, find: (s: StationDef) => boolean): Promise<StationDef> {
  const def = ALL_STATIONS.find(find)!;
  const { x, y } = standAt(def);
  await send(page, "debug_warp", { x, y });
  await page.waitForFunction(
    ([px, py]) => {
      const g = (window as unknown as Win).__GAME__!;
      const p = g.state.players.get(g.room.sessionId);
      return !!p && Math.hypot(p.x - px, p.y - py) < 4;
    },
    [x, y] as const,
    { timeout: 15_000 },
  );
  await send(page, "interact");
  return def;
}

const waitDone = (page: Page, def: StationDef, item: string) =>
  page.waitForFunction(
    ([id, want]) => {
      const s = (window as unknown as Win).__GAME__!.state.stations.get(id);
      return s?.item === want && s.progress >= 1;
    },
    [def.id, item] as const,
    { timeout: 15_000 },
  );

async function makeDrink(page: Page, id: string) {
  await use(page, (s) => s.type === StationType.CupShelf);
  await waitHeld(page, "cup");
  const done: string[] = [];
  for (const step of getDrink(id)!.steps) {
    const machine = (s: StationDef) => s.type === StationType.Machine && s.ingredient === step;
    const def = await use(page, machine);
    done.push(step);
    const cup = `cup:${done.join(",")}`;
    if (def.processSeconds) {
      await waitDone(page, def, cup);
      await use(page, machine);
    }
    await waitHeld(page, cup);
  }
}

async function makeDish(page: Page, id: string) {
  const dish = getDish(id)!;
  // Every part is taken off its last cooker right away and parked on a counter, so nothing burns.
  const counters = ALL_STATIONS.filter((s) => isKitchenStation(s) && s.type === StationType.Counter);
  for (const [i, part] of dish.parts.entries()) {
    const { food, steps } = parseFood(part)!;
    await use(page, (s) => s.food === food);
    let item = `food:${food}`;
    await waitHeld(page, item);
    for (const process of steps) {
      const def = await use(page, (s) => s.process === process);
      item += `.${process}`;
      await waitDone(page, def, item);
      await use(page, (s) => s.process === process);
      await waitHeld(page, item);
    }
    await use(page, (s) => s.id === counters[i].id);
    await waitHeld(page, "");
  }
  await use(page, (s) => s.container === dish.container);
  await waitHeld(page, dish.container);
  for (const i of dish.parts.keys()) await use(page, (s) => s.id === counters[i].id);
  await expect.poll(() => held(page)).toContain(dish.parts[0]);
}

/** Hand it over at the take-away counter; true once the server says this player served it. */
async function serve(page: Page, name: string, counterId: string) {
  await use(page, (s) => s.id === counterId);
  await page.waitForFunction(
    (n) => {
      const w = window as unknown as Win;
      return w.__delivered!.some((d) => d.by === w.__GAME__!.room.sessionId && d.drinkName === n);
    },
    name,
    { timeout: 10_000 },
  );
  await waitHeld(page, "");
}

/** Keep every "delivered" event the page receives in `window.__delivered`. */
const collectDelivered = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as Win;
    w.__delivered = [];
    w.__GAME__!.room.onMessage("delivered", (e) => w.__delivered!.push(e));
  });

async function twoPlayers(browser: Browser, tag: string) {
  const contexts = [await browser.newContext(), await browser.newContext()];
  const [host, guest] = [await contexts[0].newPage(), await contexts[1].newPage()];
  await joinAsHost(host, `nh-${tag}-${Date.now().toString(36)}`);
  const roomId = await host.evaluate(() => (window as unknown as Win).__GAME__!.room.roomId);
  await joinAsGuest(guest, roomId, `ng-${tag}-${Date.now().toString(36)}`);
  for (const page of [host, guest]) await collectDelivered(page);
  return { host, guest, close: () => Promise.all(contexts.map((c) => c.close())) };
}

async function startShift(page: Page, venue: string) {
  await send(page, "start_shift", { venue });
  await page.waitForFunction(() => (window as unknown as Win).__GAME__!.state.phase === "playing", undefined, { timeout: 20_000 });
}

const noelParts = (page: Page) => page.evaluate(() => (window as unknown as Win).__GAME__!.state.noelParts);

/** The e2e server runs with events off: switch the Noel parts of this room only. */
async function setParts(page: Page, parts: number) {
  await send(page, "debug_noel", { parts });
  await expect.poll(() => noelParts(page)).toBe(parts);
}

test("T1: both players make and serve the Noel drinks", async ({ browser }) => {
  test.setTimeout(240_000);
  const { host, guest, close } = await twoPlayers(browser, "tea");
  try {
    await setParts(host, NOEL_ALL_PARTS);
    await startShift(host, "shop");
    for (const id of ["hot_cocoa", "ginger_cinnamon_tea"]) {
      const name = getDrink(id)!.name;
      // Three of them: one for each player, and one the staff member may take meanwhile.
      await send(host, "debug_order", { drinks: [id, id, id] });
      await expect(host.locator("#orders-panel .order-drink", { hasText: name }).first()).toBeVisible();
      for (const page of [host, guest]) {
        await makeDrink(page, id);
        await serve(page, name, "delivery_counter");
        // The served cup stays on the counter for a moment.
        await page.waitForFunction(() => (window as unknown as Win).__GAME__!.state.stations.get("delivery_counter")?.item === "");
      }
    }
  } finally {
    await close();
  }
});

test("T2: both players make and serve the yule log; its recipe guide opens", async ({ browser }) => {
  test.setTimeout(240_000);
  const { host, guest, close } = await twoPlayers(browser, "log");
  try {
    await startShift(host, "restaurant");
    const name = getDish("yule_log")!.name;
    await send(host, "debug_order", { drinks: ["yule_log", "yule_log", "yule_log"] });
    const card = host.locator("#orders-panel .order-drink", { hasText: name }).first();
    await card.locator(".help-btn").click();
    await expect(host.locator(".guide")).toContainText(name);
    await host.keyboard.press("Escape");
    for (const page of [host, guest]) {
      await makeDish(page, "yule_log");
      await serve(page, name, "r_delivery");
      await page.waitForFunction(() => (window as unknown as Win).__GAME__!.state.stations.get("r_delivery")?.item === "");
    }
  } finally {
    await close();
  }
});

test("T3: the menu switched off mid-shift: the order stays, is made and paid by the guest", async ({ browser }) => {
  test.setTimeout(180_000);
  const { host, guest, close } = await twoPlayers(browser, "off");
  try {
    await setParts(host, NOEL_ALL_PARTS);
    await startShift(host, "shop");
    const drink = getDrink("hot_cocoa")!;
    await send(host, "debug_order", { drinks: [drink.id] });
    const card = guest.locator("#orders-panel .order-drink", { hasText: drink.name }).first();
    await expect(card).toBeVisible();
    // Half made when the event stops.
    await use(guest, (s) => s.type === StationType.CupShelf);
    await waitHeld(guest, "cup");
    await use(guest, (s) => s.ingredient === "milk");
    await waitHeld(guest, "cup:milk");

    for (const parts of [NOEL_ACTIVE, 0]) {
      await send(host, "debug_noel", { parts });
      await expect.poll(() => noelParts(guest)).toBe(parts);
    }
    await expect(card).toBeVisible();
    await use(guest, (s) => s.ingredient === "pearl");
    await waitHeld(guest, "cup:milk,pearl");
    const foam = await use(guest, (s) => s.ingredient === "cheese_foam");
    await waitDone(guest, foam, "cup:milk,pearl,cheese_foam");
    await use(guest, (s) => s.ingredient === "cheese_foam");
    await waitHeld(guest, "cup:milk,pearl,cheese_foam");
    await serve(guest, drink.name, "delivery_counter");
    const paid = await guest.evaluate(() => (window as unknown as Win).__delivered!.at(-1)!.amount);
    expect(paid).toBeGreaterThanOrEqual(drink.price);

    await setParts(guest, NOEL_ALL_PARTS);
  } finally {
    await close();
  }
});

for (const [venue, id, npc] of [["shop", "hot_cocoa", "staff"], ["restaurant", "yule_log", "chef"]] as const) {
  test(`T4: the ${npc} NPC makes and serves ${id}`, async ({ page }) => {
    test.setTimeout(180_000);
    await joinAsHost(page, `nn-${npc[0]}-${Date.now().toString(36)}`);
    await collectDelivered(page);
    await startShift(page, venue);
    // Ordered before the first customer comes in, so it is the NPC's first job.
    await send(page, "debug_order", { drinks: [id] });
    await page.waitForFunction(
      (name) => (window as unknown as Win).__delivered!.some((d) => d.by === "staff" && d.drinkName === name),
      (getDrink(id) ?? getDish(id)!).name,
      { timeout: 110_000 },
    );
  });
}

test("T5: order cards and guides show the pictures", async ({ browser }) => {
  test.setTimeout(240_000);
  const shots = process.env.NOEL_SHOTS;
  const missing: string[] = [];
  for (const [venue, ids] of [["shop", ["hot_cocoa", "ginger_cinnamon_tea"]], ["restaurant", ["yule_log"]]] as const) {
    const context = await browser.newContext();
    const page = await context.newPage();
    page.on("response", (r) => {
      if (r.url().includes("/items/noel/") && !r.ok()) missing.push(r.url());
    });
    await joinAsHost(page, `ns-${venue[0]}-${Date.now().toString(36)}`);
    await startShift(page, venue);
    if (venue === "shop") {
      await makeDrink(page, "hot_cocoa");
    } else {
      await makeDish(page, "yule_log");
    }
    for (const id of ids) await send(page, "debug_order", { drinks: [id] });
    for (const id of ids) {
      const item = getDrink(id) ?? getDish(id)!;
      const card = page.locator("#orders-panel .order-drink", { hasText: item.name }).first();
      const src = await card.locator("img.thumb").getAttribute("src");
      expect(src).toContain(item.image);
      if (shots) await page.screenshot({ path: `${shots}/${id}-order.png` });
      await card.locator(".help-btn").click();
      await expect(page.locator(".guide .guide-dish")).toBeVisible();
      if (shots) await page.screenshot({ path: `${shots}/${id}-guide.png` });
      await page.keyboard.press("Escape");
      await expect(page.locator(".guide")).toBeHidden();
    }
    await context.close();
  }
  expect(missing).toEqual([]);
});

test("T6: a drink whose picture never comes is asked for a few times at most and can still be made", async ({ page }) => {
  test.setTimeout(120_000);
  let asked = 0;
  await page.route("**/items/noel/hot_cocoa.png", (route) => {
    asked++;
    return route.fulfill({ status: 404, body: "" });
  });
  await joinAsHost(page, `nx-${Date.now().toString(36)}`);
  await startShift(page, "shop");
  await makeDrink(page, "hot_cocoa");
  await expect.poll(() => asked).toBe(1);
  if (process.env.NOEL_SHOTS) await page.screenshot({ path: `${process.env.NOEL_SHOTS}/hot_cocoa-no-picture.png` });
  await expect.poll(() => asked, { timeout: 20_000 }).toBe(2); // tried again after a pause
  await page.waitForTimeout(2000);
  expect(asked).toBe(2);
});
