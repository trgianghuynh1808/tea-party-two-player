import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test, type Browser, type BrowserContextOptions, type Page } from "@playwright/test";
import { CLIMB_BODY_HALF_WIDTH, CLIMB_BODY_HEIGHT, CLIMB_LEVEL, CLIMB_ROPE_TIE_RANGE, getClimbLevel, isClimbGateOpen, type ClimbLevelId, MINIGAME, MINIGAME_ENTER_ZONE, MINIGAME_GATE, MINIGAME_GATE_DOOR_X, MINIGAME_YARD_SPAWNS, WORLD_HEIGHT, WORLD_WIDTH, type ClimbPoint } from "@boba/shared";
import type { MiniGameRenderInfo } from "../client/src/scenes/MiniGameView";
import type { CanvasUiInfo } from "../client/src/testHook";
import { joinAsGuest, joinAsHost } from "./helpers";
import { startOwnClient, startOwnServer } from "./ownServer";

/**
 * The mini game gate and "Leo núi buộc dây" in the browser (rules: unit-tests/minigame*.test.ts, invites and leaving:
 * unit-tests/rooms/minigame-room.test.ts):
 * - T7: one player steps onto the gate's doormat: the list names the game, its button is locked.
 * - T8: two players: invite, accept, run and jump, walk up to each other, tie the rope; the same in both sessions.
 * - T9: one presses "Thoát": both stand outside the gate and can build again.
 * - T10: the start-shift board keeps out of the way at the gate and is back after walking away.
 * - T11: the Noel gift card waits outside the game (a server and a client of their own, the event is on there).
 * - T12: both at the cup: the finish card in both sessions, "Chơi lại" starts from zero, the gift card is back after leaving.
 * - T13: touch at 844x390: the rope and jump buttons work and don't cover each other.
 * - T14: on a very slow network one's own player still moves at once and smoothly, and the friend sees all of it later.
 * - T15: on a slow network: a level chosen at the gate, its spring; "Màn tiếp theo"; the whole level "gates" with real keys
 *   (buttons, doors, bridges, heads, rope); the best time shows at the gate.
 * - T16: a raft carries somebody over the water, in both sessions; a saw puts both back to the checkpoint.
 */

type Hook = {
  room: { roomId: string; sessionId: string };
  state: { players: Map<string, { x: number; y: number; teleportSeq: number }>; minigame: { rope: boolean; level: string; gates: number; clock: number } };
  send(type: string, payload?: unknown): void;
  mapFrameStats(): { area: string } | null;
  minigame(): MiniGameRenderInfo | null;
  canvasUi(): CanvasUiInfo | null;
};
/** `__LAG_MS__`: see slowNetwork; `__SEEN_X__`: see watchX. */
type Win = { __GAME__?: Hook; __LAG_MS__?: number; __SEEN_X__?: number[] };

const user = (tag: string) => `${tag}${Math.random().toString(36).slice(2, 9)}`;
const area = (page: Page) => page.evaluate(() => (window as Win).__GAME__!.mapFrameStats()?.area);
const id = (page: Page) => page.evaluate(() => (window as Win).__GAME__!.room.sessionId);
/** Where `page` has a player, by the synced state (world px). */
const position = (page: Page, sessionId: string) =>
  page.evaluate((s) => {
    const { x, y } = (window as Win).__GAME__!.state.players.get(s)!;
    return { x, y };
  }, sessionId);
/** Where `page` draws a player in the course. */
const drawn = async (page: Page, sessionId: string) => (await page.evaluate(() => (window as Win).__GAME__!.minigame()))!.players[sessionId];
const rope = (page: Page) =>
  page.evaluate(() => {
    const g = (window as Win).__GAME__!;
    return g.state.minigame.rope && !!g.minigame()?.rope;
  });
const board = (page: Page) => page.locator("#shift-overlay .shift-card");
const close = (...pages: Page[]) => Promise.all(pages.map((p) => p.context().close()));

/** `prepare` runs before the page loads anything. */
async function host(browser: Browser, options: BrowserContextOptions = {}, prepare?: (page: Page) => Promise<unknown>): Promise<Page> {
  const page = await (await browser.newContext(options)).newPage();
  await prepare?.(page);
  await joinAsHost(page, user("mgh"), "Linh");
  await page.waitForFunction(() => !!(window as Win).__GAME__?.mapFrameStats());
  return page;
}

/** Put `page`'s own player somewhere in the course (needs DEBUG_WARP, like every e2e server). */
const warpInCourse = (page: Page, { x, y }: ClimbPoint) =>
  page.evaluate((at) => (window as Win).__GAME__!.send("debug_warp", at), { x: MINIGAME.x + x, y: MINIGAME.y + y });

/** Walk from the street onto the doormat of the gate. */
async function stepOntoMat(page: Page) {
  const start = { x: MINIGAME_GATE_DOOR_X, y: MINIGAME_ENTER_ZONE.bottom + 60 };
  await page.evaluate((at) => (window as Win).__GAME__!.send("debug_warp", at), start);
  await expect.poll(async () => position(page, await id(page))).toEqual(start);
  await expect.poll(() => area(page)).toBe("yard");
  await expect(page.locator("#minigame-panel")).toBeHidden();
  await page.keyboard.down("KeyW");
  await expect(page.locator("#minigame-panel")).toBeVisible();
  await page.keyboard.up("KeyW");
}

/** From now on every WebSocket message of a page waits `__LAG_MS__` in each direction (0 until it is set). Call before the page loads. */
const slowNetwork = (page: Page) =>
  page.addInitScript(() => {
    const later = (run: () => void) => {
      const ms = (window as Win).__LAG_MS__ ?? 0;
      if (ms) setTimeout(run, ms);
      else run();
    };
    window.WebSocket = class extends WebSocket {
      override send(data: Parameters<WebSocket["send"]>[0]) {
        const copy = data instanceof Uint8Array ? data.slice() : data; // the SDK uses its buffer again
        later(() => this.readyState === WebSocket.OPEN && super.send(copy));
      }
      override set onmessage(listener: ((event: MessageEvent) => unknown) | null) {
        super.onmessage = listener && ((event: MessageEvent) => later(() => listener(event)));
      }
    };
  });

/** Notes in `__SEEN_X__` where `page` draws a player, on every frame. */
const watchX = (page: Page, sessionId: string) =>
  page.evaluate((s) => {
    const seen: number[] = ((window as Win).__SEEN_X__ = []);
    const look = () => {
      const x = (window as Win).__GAME__?.minigame()?.players[s]?.x;
      if (x !== undefined) seen.push(x);
      requestAnimationFrame(look);
    };
    look();
  }, sessionId);

/** Two players in the climb; `a` invited, so they are player 1. */
async function startClimb(browser: Browser, options: BrowserContextOptions = {}, prepare?: (page: Page) => Promise<unknown>, level?: ClimbLevelId): Promise<{ a: Page; b: Page; idA: string; idB: string }> {
  const a = await host(browser, options, prepare);
  const b = await (await browser.newContext(options)).newPage();
  await prepare?.(b);
  await joinAsGuest(b, await a.evaluate(() => (window as Win).__GAME__!.room.roomId), user("mgg"), "Khoa");
  await stepOntoMat(a);
  if (level) await a.locator(`.minigame-level[data-level="${level}"]`).click();
  await a.locator("#minigame-panel .minigame-play").click();
  if (level) await expect(b.locator("#minigame-invite")).toContainText(getClimbLevel(level)!.name);
  await expect(b.locator("#minigame-invite")).toContainText("Leo núi buộc dây");
  await expect(board(b)).toBeHidden();
  await b.locator("#minigame-accept").click();
  for (const page of [a, b]) {
    await expect.poll(() => area(page)).toBe("minigame");
    await expect.poll(() => page.evaluate(() => Object.keys((window as Win).__GAME__!.minigame()?.players ?? {}).length)).toBe(2);
    await expect(board(page)).toBeHidden();
  }
  return { a, b, idA: await id(a), idB: await id(b) };
}

test("T7: alone at the gate: the list names the game, its button is locked", async ({ browser }) => {
  const page = await host(browser);
  await stepOntoMat(page);
  await expect(page.locator("#minigame-panel")).toContainText("Leo núi buộc dây");
  await expect(page.locator("#minigame-panel .minigame-play")).toBeDisabled();
  await expect(page.locator("#minigame-panel .minigame-why")).toContainText("2 người");

  await page.keyboard.down("KeyS");
  await expect(page.locator("#minigame-panel")).toBeHidden();
  await page.keyboard.up("KeyS");
  await close(page);
});

test("T8: two players run, jump and tie the rope, the same in both sessions", async ({ browser }) => {
  const { a, b, idA, idB } = await startClimb(browser);
  const pages = [a, b];
  for (const page of pages) await expect(page.locator("#build-btn")).toBeHidden();
  const start = await position(a, idA);

  // Run until the box on the way stops them.
  const box = CLIMB_LEVEL.solids.find((r) => r.y === 480 && r.x < 560)!;
  const besideBox = MINIGAME.x + box.x - CLIMB_BODY_HALF_WIDTH;
  await a.keyboard.down("KeyD");
  for (const page of pages) await expect.poll(async () => (await position(page, idA)).x).toBeCloseTo(besideBox, 0);
  await a.keyboard.up("KeyD");
  expect(besideBox).toBeGreaterThan(start.x + 100);

  // Jump: both sessions draw them in the air, then back on the ground.
  const jumps = pages.map((page) => page.waitForFunction(([s, y]) => (window as Win).__GAME__!.minigame()!.players[s].y < y, [idA, start.y - MINIGAME.y - 40] as const));
  await a.keyboard.press("Space", { delay: 250 });
  await Promise.all(jumps);
  for (const page of pages) await expect.poll(async () => (await drawn(page, idA)).y).toBe(start.y - MINIGAME.y);

  // The friend goes back to the left end, too far for the rope, then comes close.
  const gap = async () => (await position(b, idA)).x - (await position(b, idB)).x;
  await b.keyboard.down("KeyA");
  await expect.poll(gap).toBeGreaterThan(CLIMB_ROPE_TIE_RANGE + 40);
  await b.keyboard.up("KeyA");
  await expect.poll(() => b.evaluate(() => (window as Win).__GAME__!.minigame()!.rope)).toBe(false);
  await b.keyboard.down("KeyD");
  await expect.poll(gap, { intervals: [20] }).toBeLessThan(CLIMB_ROPE_TIE_RANGE - 40);
  await b.keyboard.up("KeyD");
  for (const page of pages) expect(await rope(page)).toBe(false);
  await b.keyboard.press("KeyE");
  for (const page of pages) await expect.poll(() => rope(page)).toBe(true);

  // Everybody at rest: both sessions have, and draw, both players at the same place.
  for (const s of [idA, idB]) {
    await expect
      .poll(async () => {
        const [here, there, drawnHere, drawnThere] = await Promise.all([position(a, s), position(b, s), drawn(a, s), drawn(b, s)]);
        return Math.max(...[there, ...[drawnHere, drawnThere].map((p) => ({ x: p.x + MINIGAME.x, y: p.y + MINIGAME.y }))].map((p) => Math.hypot(p.x - here.x, p.y - here.y)));
      })
      .toBeLessThan(1);
  }

  // The friend comes to the box as well; a jump on the spot ends on their head, whose number makes room.
  await b.keyboard.down("KeyD");
  await expect.poll(async () => (await position(b, idB)).x).toBeCloseTo(besideBox, 0);
  await b.keyboard.up("KeyD");
  for (const page of pages) expect((await drawn(page, idB)).numberSide).toBe(0);
  await a.keyboard.press("Space", { delay: 250 });
  for (const page of pages) {
    await expect.poll(async () => (await drawn(page, idA)).y).toBe(start.y - MINIGAME.y - CLIMB_BODY_HEIGHT);
    await expect.poll(async () => (await drawn(page, idB)).numberSide).not.toBe(0);
    expect((await drawn(page, idA)).numberSide).toBe(0);
  }
  await close(a, b);
});

test("T9: one leaves: both are outside the gate and can build again", async ({ browser }) => {
  const { a, b, idA, idB } = await startClimb(browser);
  await b.locator("#minigame-leave").click();
  for (const page of [a, b]) {
    await expect.poll(() => area(page)).toBe("yard");
    expect([await position(page, idA), await position(page, idB)]).toEqual(MINIGAME_YARD_SPAWNS);
    await expect(page.locator("#minigame-section")).toBeHidden();
    await expect(page.locator("#build-btn")).toBeVisible();
    await page.locator("#build-btn").click();
    await expect(page.locator("#build-btn")).toContainText("Xong");
    await page.locator("#build-btn").click();
    await expect(page.locator("#build-btn")).toContainText("Xây");
  }
  // Their own legs carry them again.
  await a.keyboard.down("KeyS");
  await expect.poll(async () => (await position(b, idA)).y).toBeGreaterThan(MINIGAME_GATE.bottom + 100);
  await a.keyboard.up("KeyS");
  await close(a, b);
});

test("T10: the start-shift board is hidden at the gate and back after walking away", async ({ browser }) => {
  const page = await host(browser);
  await expect(board(page)).toBeVisible();
  await stepOntoMat(page);
  await expect(board(page)).toBeHidden();
  await page.locator("#minigame-panel .minigame-close").click();
  await expect(page.locator("#minigame-panel")).toBeHidden();
  await expect(board(page)).toBeHidden(); // still on the doormat

  await page.keyboard.down("KeyS");
  await expect(board(page)).toBeVisible();
  await page.keyboard.up("KeyS");
  await expect(board(page)).toContainText("Sẵn sàng mở quán?");
  await close(page);
});

/** Run `play` against a server and a client of their own, where the Noel event (gift card) is on, as by default. */
async function withGiftEvent(play: (clientUrl: string) => Promise<void>) {
  const dataDir = await mkdtemp(path.join(tmpdir(), "boba-minigame-"));
  const server = await startOwnServer(dataDir);
  const client = await startOwnClient(server.url).catch(async (e) => {
    await server.stop();
    throw e;
  });
  try {
    await play(client.url);
  } finally {
    await client.stop();
    await server.stop();
    await rm(dataDir, { recursive: true, force: true });
  }
}

/** The gift card has arrived (the element is there), but does not show. */
async function expectGiftWaiting(page: Page) {
  await expect(page.locator("#event-gift")).toBeAttached();
  await expect(page.locator("#event-gift")).toBeHidden();
}

/** Back in the yard the gift card shows, and can be closed. */
async function expectGiftBack(page: Page) {
  await expect.poll(() => area(page)).toBe("yard");
  await page.locator("#shift-overlay .link-btn").click(); // the card never covers the board
  await expect(page.locator("#event-gift")).toBeVisible();
  await page.locator("#event-gift-close").click();
  await expect(page.locator("#event-gift")).toHaveCount(0);
}

test("T11: the Noel gift card waits until the game is left", async ({ browser }) => {
  test.setTimeout(150_000);
  await withGiftEvent(async (url) => {
    const { a, b } = await startClimb(browser, { baseURL: url });
    for (const page of [a, b]) await expectGiftWaiting(page);
    await b.locator("#minigame-leave").click();
    for (const page of [a, b]) await expectGiftBack(page);
    await close(a, b);
  });
});

test("T12: at the cup both see the finish card, playing again starts from zero", async ({ browser }) => {
  test.setTimeout(150_000);
  await withGiftEvent(async (url) => {
    const { a, b, idA, idB } = await startClimb(browser, { baseURL: url });
    const pages = [a, b];
    const game = (page: Page) => page.evaluate(() => (window as Win).__GAME__!.minigame()!);
    const start = { a: await position(a, idA), b: await position(a, idB) };

    // One fall first, so there is something to reset.
    const spikes = CLIMB_LEVEL.spikes[0];
    await warpInCourse(b, { x: spikes.x + spikes.width / 2, y: spikes.y - 20 });
    for (const page of pages) await expect.poll(async () => (await game(page)).respawns).toBe(1);

    // One alone at the cup is not enough.
    const { flag } = CLIMB_LEVEL;
    await warpInCourse(a, { x: flag.x - 15, y: flag.y });
    for (const page of pages) await expect.poll(async () => (await position(page, idA)).x).toBe(MINIGAME.x + flag.x - 15);
    await a.waitForTimeout(500);
    for (const page of pages) await expect(page.locator("#minigame-finish")).toBeHidden();
    await warpInCourse(b, { x: flag.x + 15, y: flag.y });
    for (const page of pages) {
      await expect(page.locator("#minigame-finish")).toBeVisible();
      await expect(page.locator("#minigame-finish .minigame-result")).toContainText("rơi 1 lần");
      expect((await game(page)).finished).toBe(true);
      await expectGiftWaiting(page);
    }
    const { timeMs } = await game(a);
    expect(timeMs).toBeGreaterThan(500);
    expect((await game(b)).timeMs).toBe(timeMs);

    // Armed before the click: the new clock is seen near zero however slow the machine is.
    const fromZero = pages.map((page) =>
      page.waitForFunction((before) => {
        const g = (window as Win).__GAME__!.minigame()!;
        return !g.finished && g.respawns === 0 && g.checkpoint === 0 && g.timeMs < Math.min(before, 500);
      }, timeMs),
    );
    await b.locator("#minigame-restart").click();
    await Promise.all(fromZero);
    for (const page of pages) {
      await expect(page.locator("#minigame-finish")).toBeHidden();
      await expect(page.locator("#minigame-section")).toContainText("Rơi 0 lần");
      expect({ a: await position(page, idA), b: await position(page, idB) }).toEqual(start);
      await expectGiftWaiting(page);
    }

    await a.locator("#minigame-leave").click();
    for (const page of pages) await expectGiftBack(page);
    await close(a, b);
  });
});

test("T13: a phone (844x390) ties the rope and jumps with the two round buttons", async ({ browser }) => {
  const { a, b, idA } = await startClimb(browser, { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
  await expect.poll(() => a.evaluate(() => (window as Win).__GAME__!.canvasUi()?.extra?.text.replace("\n", " "))).toBe("Buộc dây");
  const ui = await a.evaluate(() => (window as Win).__GAME__!.canvasUi()!);
  const [button, extra] = [ui.button!, ui.extra!];
  expect(button.text).toContain("Nhảy");

  // Side by side, both whole on the canvas.
  expect(Math.hypot(button.x - extra.x, button.y - extra.y)).toBeGreaterThan(button.radius + extra.radius);
  for (const { x, y, radius } of [button, extra]) {
    expect(Math.min(x, WORLD_WIDTH - x, y, WORLD_HEIGHT - y)).toBeGreaterThanOrEqual(radius);
  }

  const canvas = (await a.locator("#game canvas").boundingBox())!;
  const onScreen = ({ x, y }: { x: number; y: number }) => ({ x: canvas.x + (x * canvas.width) / WORLD_WIDTH, y: canvas.y + (y * canvas.height) / WORLD_HEIGHT });
  const touch = await a.context().newCDPSession(a);
  const press = async (at: { x: number; y: number }, whileHeld: () => Promise<unknown>) => {
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [onScreen(at)] });
    await whileHeld();
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };

  // They start next to each other, close enough to tie. The rope button does not jump.
  const ground = (await position(a, idA)).y;
  await press(extra, () => a.waitForTimeout(100));
  for (const page of [a, b]) await expect.poll(() => rope(page)).toBe(true);
  expect((await position(a, idA)).y).toBe(ground);

  // Held until both sessions have them in the air; the rope stays tied.
  await press(button, () =>
    Promise.all([a, b].map((page) => page.waitForFunction(([s, y]) => (window as Win).__GAME__!.minigame()!.players[s].y < y, [idA, ground - MINIGAME.y - 40] as const))),
  );
  for (const page of [a, b]) {
    await expect.poll(async () => (await drawn(page, idA)).y).toBe(ground - MINIGAME.y);
    expect(await rope(page)).toBe(true);
  }
  await close(a, b);
});

test("T14: on a very slow network the own player moves at once, the friend sees it later", async ({ browser }) => {
  test.setTimeout(120_000);
  const { a, b, idA } = await startClimb(browser, {}, slowNetwork);
  const pages = [a, b];
  const start = await drawn(a, idA);
  const teleports = (page: Page) => page.evaluate((s) => (window as Win).__GAME__!.state.players.get(s)!.teleportSeq, idA);
  const teleported = await teleports(a);
  for (const page of pages) {
    await page.evaluate(() => ((window as Win).__LAG_MS__ = 1000));
    await watchX(page, idA);
  }

  const pressed = Date.now();
  // Counted in frames, not in time: however slow the machine, an answer from the server would take 2 s, far more than these.
  const frames = await a.evaluate(
    (s) =>
      new Promise<number>((done) => {
        const x = () => (window as Win).__GAME__!.minigame()!.players[s].x;
        const from = x();
        let count = 0;
        const look = () => {
          count++;
          if (x() > from || count >= 60) done(count);
          else requestAnimationFrame(look);
        };
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyD" }));
        requestAnimationFrame(look);
      }),
    idA,
  );
  expect(frames).toBeLessThanOrEqual(5);
  // The network was slow indeed: a second to the server, another one to the friend.
  await b.waitForFunction(([s, x]) => (window as Win).__GAME__!.minigame()!.players[s].x > x, [idA, start.x + 1] as const);
  expect(Date.now() - pressed).toBeGreaterThan(1900);

  // On to the box, in both sessions; smoothly: many places on the way and never back.
  const box = CLIMB_LEVEL.solids.find((r) => r.y === 480 && r.x < 560)!;
  const besideBox = box.x - CLIMB_BODY_HALF_WIDTH;
  for (const page of pages) await expect.poll(async () => (await drawn(page, idA)).x).toBeCloseTo(besideBox, 0);
  await a.evaluate(() => window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyD" })));
  for (const page of pages) {
    const seen = await page.evaluate(() => (window as Win).__SEEN_X__!);
    expect(new Set(seen.filter((x) => x > start.x + 1 && x < besideBox - 1)).size).toBeGreaterThanOrEqual(4);
    expect(Math.min(...seen.slice(1).map((x, i) => x - seen[i]))).toBeGreaterThan(-1);
  }

  // A jump arrives as well, and the server had nothing to correct.
  const jumps = pages.map((page) => page.waitForFunction(([s, y]) => (window as Win).__GAME__!.minigame()!.players[s].y < y, [idA, start.y - 40] as const));
  await a.keyboard.press("Space", { delay: 250 });
  await Promise.all(jumps);
  for (const page of pages) {
    await expect.poll(async () => (await drawn(page, idA)).y).toBe(start.y);
    expect(await teleports(page)).toBe(teleported);
  }
  await close(a, b);
});

/** Somebody in the game with their keyboard. */
type Climber = { page: Page; id: string };

const run = (page: Page) =>
  page.evaluate(() => {
    const g = (window as Win).__GAME__!;
    return { level: g.state.minigame.level, clock: g.state.minigame.clock, ...g.minigame()! };
  });

/** Hold "D" or "A" until their own screen shows them at least at `x`. */
async function runPast({ page, id }: Climber, x: number) {
  const right = x > (await drawn(page, id)).x;
  const key = right ? "KeyD" : "KeyA";
  await page.keyboard.down(key);
  await page.waitForFunction(([s, to, way]) => ((window as Win).__GAME__!.minigame()!.players[s].x - to) * way >= 0, [id, x, right ? 1 : -1] as const, { timeout: 30_000 });
  await page.keyboard.up(key);
}

/** Walk to about `x` and stand still there: most of the way, then with short taps. */
async function walkTo(who: Climber, x: number, near = 14) {
  const { page, id } = who;
  const off = async () => x - (await drawn(page, id)).x;
  for (let i = 0; i < 10; i++) {
    const dx = await off();
    if (Math.abs(dx) <= near) return;
    if (Math.abs(dx) > 60) await runPast(who, x - Math.sign(dx) * 20);
    // Speeds up and slows down by 1800 px/s².
    else await page.keyboard.press(dx > 0 ? "KeyD" : "KeyA", { delay: Math.sqrt(Math.abs(dx) / 1800) * 1000 });
    await page.waitForTimeout(200);
  }
  expect(Math.abs(await off()), `walk to ${x}`).toBeLessThanOrEqual(near);
}

const standsAt = ({ page, id }: Climber, y: number) => expect.poll(async () => (await drawn(page, id)).y).toBe(y);

/** `first` goes through while `last` stands on the button at `near`, then holds the one at `far` for them. */
async function passGate(gate: number, last: Climber, near: number, first: Climber, far: number) {
  const open = ({ page }: Climber) => expect.poll(() => page.evaluate(() => (window as Win).__GAME__!.state.minigame.gates).then((gates) => isClimbGateOpen(gates, gate))).toBe(true);
  await walkTo(last, near);
  await open(first);
  await walkTo(first, far);
  await walkTo(last, far - 40);
}

/** `up` jumps onto the other one's head, who stands at `x`, and from there to the right, up to `top`. Missed it: once more, as people do. */
async function overHead(up: Climber, low: Climber, x: number, top: number) {
  const { page, id } = up;
  const floor = (await drawn(low.page, low.id)).y;
  await walkTo(low, x, 8);
  await expect(async () => {
    await walkTo(up, x, 8);
    await page.keyboard.press("Space", { delay: 300 });
    await expect.poll(async () => (await drawn(page, id)).y, { timeout: 2000 }).toBe(floor - CLIMB_BODY_HEIGHT);
    await page.keyboard.down("Space");
    await page.keyboard.down("KeyD");
    try {
      // Let go on the very frame they land: the ledge is short.
      await page.waitForFunction(([s, y]) => (window as Win).__GAME__!.minigame()!.players[s].y === y, [id, top] as const, { timeout: 2500 });
    } finally {
      await page.keyboard.up("KeyD");
      await page.keyboard.up("Space");
    }
  }).toPass({ timeout: 40_000 });
  await standsAt(up, top);
}

/** Both at the cup at once, without playing up to there. */
async function warpToFlag(pages: Page[], level: ClimbLevelId) {
  const { flag } = getClimbLevel(level)!;
  await warpInCourse(pages[0], { x: flag.x - 15, y: flag.y });
  await warpInCourse(pages[1], { x: flag.x + 15, y: flag.y });
  for (const page of pages) await expect(page.locator("#minigame-finish")).toBeVisible();
}

/** "Màn tiếp theo": both are at the start of `level`. */
async function nextLevel(pages: Page[], level: ClimbLevelId) {
  await pages[1].locator("#minigame-next").click();
  for (const page of pages) {
    await expect.poll(async () => { const { level: now, finished, checkpoint, respawns } = await run(page); return { now, finished, checkpoint, respawns }; }).toEqual({ now: level, finished: false, checkpoint: 0, respawns: 0 });
    await expect(page.locator("#minigame-finish")).toBeHidden();
    await expect(page.locator("#minigame-section")).toContainText(getClimbLevel(level)!.name);
  }
}

test("T15: on a slow network: a chosen level, the next one played to the cup with real keys, its time at the gate", async ({ browser }) => {
  test.setTimeout(240_000);
  const { a, b, idA, idB } = await startClimb(browser, {}, slowNetwork, "springs");
  const pages = [a, b];
  const [linh, khoa]: Climber[] = [{ page: a, id: idA }, { page: b, id: idB }];
  // Some 300 ms from one player to the other.
  for (const page of pages) await page.evaluate(() => ((window as Win).__LAG_MS__ = 120));

  // The cliff of 140 is too high for a jump: only the spring at its foot throws them up there.
  expect((await run(b)).level).toBe("springs");
  await a.keyboard.down("KeyD");
  for (const page of pages) await expect.poll(async () => (await drawn(page, idA)).y).toBe(380);
  await a.keyboard.up("KeyD");
  await warpToFlag(pages, "springs");
  await nextLevel(pages, "gates");

  // A door, then a bridge: one holds the button for the other.
  await passGate(0, linh, 270, khoa, 760);
  await walkTo(linh, 900);
  await walkTo(khoa, 900);
  for (const page of pages) await expect.poll(async () => (await run(page)).checkpoint).toBe(1);
  await passGate(1, linh, 1040, khoa, 1640);
  await walkTo(linh, 1760);
  await walkTo(khoa, 1760);
  // The button of the second door lies on a ledge.
  await overHead(khoa, linh, 1934, 400);
  await passGate(2, khoa, 2020, linh, 2540);
  await walkTo(khoa, 2630);
  await walkTo(linh, 2630);
  for (const page of pages) await expect.poll(async () => (await run(page)).checkpoint).toBe(3);

  // The cliff: over the friend's head, then the rope pulls them up.
  await overHead(khoa, linh, 2702, 400);
  await walkTo(khoa, 2740);
  await b.keyboard.press("KeyE");
  for (const page of pages) await expect.poll(() => rope(page)).toBe(true);
  await a.keyboard.down("KeyD");
  await walkTo(khoa, 2900);
  await standsAt(linh, 400);
  await a.keyboard.up("KeyD");
  await a.keyboard.press("KeyE");
  for (const page of pages) await expect.poll(() => rope(page)).toBe(false);
  await walkTo(linh, 2900);
  await walkTo(khoa, 2900);
  for (const page of pages) await expect.poll(async () => (await run(page)).checkpoint).toBe(4);
  await passGate(3, linh, 2780, khoa, 3350);
  await walkTo(khoa, 3520);
  await walkTo(linh, 3520);

  for (const page of pages) {
    await expect(page.locator("#minigame-finish")).toBeVisible();
    await expect(page.locator("#minigame-finish")).toContainText("không rơi lần nào");
    await expect(page.locator("#minigame-finish .minigame-record")).toContainText("Kỷ lục mới");
  }
  await a.locator("#minigame-finish-leave").click();
  for (const page of pages) await expect.poll(() => area(page)).toBe("yard");

  // At the gate: what has been done, and the first level not done yet is chosen.
  await stepOntoMat(b);
  const tile = (level: ClimbLevelId) => b.locator(`.minigame-level[data-level="${level}"]`);
  for (const level of ["springs", "gates"] as const) await expect(tile(level)).toContainText("✓");
  await expect(tile("rafts")).toContainText("Chưa qua");
  await expect(tile("meadow")).toHaveAttribute("aria-pressed", "true");
  await close(a, b);
});

test("T16: a raft carries somebody over the water in both sessions, a saw puts both back", async ({ browser }) => {
  test.setTimeout(150_000);
  const { a, b, idA } = await startClimb(browser, {}, undefined, "rafts");
  const pages = [a, b];
  const linh: Climber = { page: a, id: idA };
  const [raft] = getClimbLevel("rafts")!.platforms;
  await walkTo(linh, 540, 8);

  // Step on as soon as it is back at the bank, which it is for `wait` ms.
  const told = (await run(a)).clock;
  await a.waitForFunction((t) => (window as Win).__GAME__!.state.minigame.clock !== t, told, { polling: 20 });
  const period = 2 * (raft.travel + raft.wait);
  await a.waitForTimeout(period - ((await run(a)).clock % period) + 100);
  await watchX(b, idA);
  await runPast(linh, raft.from.x + 40);
  const aboard = (await drawn(a, idA)).x;
  // No key held: over there by the raft alone.
  const overThere = aboard + raft.to.x - raft.from.x - 10;
  await a.waitForFunction(([s, x]) => (window as Win).__GAME__!.minigame()!.players[s].x > x, [idA, overThere] as const, { polling: 20 });
  await runPast(linh, 1000);
  for (const page of pages) {
    await expect.poll(async () => (await drawn(page, idA)).x).toBeGreaterThan(995);
    expect(await drawn(page, idA)).toMatchObject({ y: 520 });
    expect((await run(page)).respawns).toBe(0);
  }
  const seen = (await b.evaluate(() => (window as Win).__SEEN_X__!)).filter((x) => x > aboard + 20 && x < overThere);
  expect(new Set(seen).size).toBeGreaterThanOrEqual(10);

  // The next level: in the way of the first saw.
  await warpToFlag(pages, "rafts");
  await nextLevel(pages, "saws");
  const [saw] = getClimbLevel("saws")!.saws;
  await warpInCourse(a, { x: (saw.from.x + saw.to.x) / 2, y: getClimbLevel("saws")!.spawn.y });
  for (const page of pages) {
    await expect.poll(async () => (await run(page)).respawns).toBe(1);
    await expect.poll(async () => (await drawn(page, idA)).x).toBeLessThan(200);
  }
  await close(a, b);
});
