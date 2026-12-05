import { expect, test, type Page } from "@playwright/test";
import { YARD } from "@boba/shared";
import { joinAsHost, submitPlayerName } from "./helpers";

/**
 * T128: walking looks smooth (task .agents/tasks/2026-12-05-task-128-hien-tai-da-do-giat-lag-nhung-nhan-vat-d.md).
 * - T1: the scene's update loop runs ~60 times per second, with no FPS limiter dropping frames.
 * - T2: a remote player who keeps walking stays in the walking pose (no flicker back to standing).
 */

let userSeq = 0;
const uniqueUser = (tag: string) => `p-${tag}-${Date.now().toString(36)}-${userSeq++}`;

type FrameStats = { updates: number; slowFrames: number };
type PlayerRender = { x: number; y: number; frame: number; moving: boolean };
type GameHook = {
  room: { roomId: string; sessionId: string };
  send(type: string, payload?: unknown): void;
  state: { players: Map<string, unknown> };
  frameStats(): FrameStats | null;
  playerRender(sessionId: string): PlayerRender | null;
};

const frameStats = (page: Page) =>
  page.evaluate(() => (window as unknown as { __GAME__?: GameHook }).__GAME__?.frameStats() ?? null);
const send = (page: Page, type: string, payload?: unknown) =>
  page.evaluate(
    ({ type, payload }) => (window as unknown as { __GAME__: GameHook }).__GAME__.send(type, payload),
    { type, payload },
  );
const playersSize = (page: Page) =>
  page.evaluate(() => (window as unknown as { __GAME__?: GameHook }).__GAME__?.state.players.size ?? 0);
const myRoomInfo = (page: Page) =>
  page.evaluate(() => {
    const g = (window as unknown as { __GAME__: GameHook }).__GAME__;
    return { roomId: g.room.roomId, sessionId: g.room.sessionId };
  });
const renderOf = (page: Page, sessionId: string) =>
  page.evaluate((id) => (window as unknown as { __GAME__: GameHook }).__GAME__.playerRender(id), sessionId);

/** A free stretch of the yard, well away from the tea-shop building, for walking in a straight line. */
const WALK_START = { x: YARD.x + 300, y: YARD.y + 900 };

/** A guest joins the host's room through its id (the e2e server has DEBUG_WARP=1). */
async function joinAsGuest(page: Page, roomId: string, username: string): Promise<void> {
  await page.goto(`/?test=1&room=${encodeURIComponent(roomId)}`);
  await submitPlayerName(page, username);
  await page.waitForFunction(() => !!(window as unknown as { __GAME__?: unknown }).__GAME__);
}

test("T128 T1: the update loop runs about 60 times per second without dropping frames", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await joinAsHost(page, uniqueUser("t1"));
  await expect.poll(() => frameStats(page)).not.toBeNull();

  await page.waitForTimeout(500);
  // Count the page's own animation frames in the same 2 s window as the game's update calls.
  // Absolute FPS depends on the machine, so the check is the ratio: every browser frame should run one update.
  const m = await page.evaluate(
    () =>
      new Promise<{ rafs: number; a: FrameStats; b: FrameStats }>((resolve) => {
        const g = (window as unknown as { __GAME__: GameHook }).__GAME__;
        const a = g.frameStats()!;
        const t0 = performance.now();
        let rafs = 0;
        const tick = () => {
          rafs += 1;
          if (performance.now() - t0 < 2000) requestAnimationFrame(tick);
          else resolve({ rafs, a, b: g.frameStats()! });
        };
        requestAnimationFrame(tick);
      }),
  );

  const updates = m.b.updates - m.a.updates;
  const slow = m.b.slowFrames - m.a.slowFrames;
  // 0.8 rather than 1: the window edges and a busy headless renderer cost a few frames (measured 0.89 once).
  expect(updates / m.rafs).toBeGreaterThanOrEqual(0.8);
  expect(slow / updates).toBeLessThanOrEqual(0.1);
  expect(errors).toEqual([]);
});

test("T128 T2: a walking remote player keeps the walking pose", async ({ browser }) => {
  const hostName = uniqueUser("t2h");
  const guestName = uniqueUser("t2g");
  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    await joinAsHost(host, hostName);
    const { roomId, sessionId: hostSession } = await myRoomInfo(host);
    expect(roomId).toBeTruthy();

    await joinAsGuest(guest, roomId, guestName);
    await expect.poll(() => playersSize(host)).toBe(2);
    await expect.poll(() => playersSize(guest)).toBe(2);

    // Both players are in the yard; the host walks along a free lane while the guest watches.
    await send(host, "debug_warp", WALK_START);
    await expect
      .poll(async () => {
        const r = await renderOf(guest, hostSession);
        return r ? Math.abs(r.x - WALK_START.x) + Math.abs(r.y - WALK_START.y) < 10 : false;
      })
      .toBe(true);

    await host.keyboard.down("KeyD");
    let samples: PlayerRender[] = [];
    try {
      await guest.waitForTimeout(400);
      samples = await guest.evaluate(
        (id) =>
          new Promise<PlayerRender[]>((resolve) => {
            const out: PlayerRender[] = [];
            const g = (window as unknown as { __GAME__: GameHook }).__GAME__;
            const start = performance.now();
            const tick = () => {
              const r = g.playerRender(id);
              if (r) out.push(r);
              if (performance.now() - start < 1500) requestAnimationFrame(tick);
              else resolve(out);
            };
            requestAnimationFrame(tick);
          }),
        hostSession,
      );
    } finally {
      await host.keyboard.up("KeyD");
    }

    expect(samples.length).toBeGreaterThan(20);
    expect(samples.every((s) => s.moving === true)).toBe(true);
    const first = samples[0];
    const last = samples[samples.length - 1];
    expect(last.x - first.x).toBeGreaterThanOrEqual(100);

    await guest.waitForTimeout(500);
    const after = await renderOf(guest, hostSession);
    expect(after?.moving).toBe(false);
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});
