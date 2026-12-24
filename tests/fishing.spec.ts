import { expect, test, type Page } from "@playwright/test";
import { mkdir, readFile } from "node:fs/promises";
import {
  DOCK,
  FISH,
  FISH_COUNT,
  HOOK_SPEED,
  PLAYER_RADIUS,
  POND,
  POND_DOOR_X,
  POND_ENTER_ZONE,
  POND_ENTRY_SPAWN,
  POND_EXIT_ZONE,
  RODS,
  WATER,
  YARD,
  getFish,
  hookTouches,
} from "@boba/shared";
import { joinAsHost, shopFile, submitPlayerName, writeShopSave } from "./helpers";
import { TEST_SERVER_URL } from "./ports";

/**
 * Fishing pond e2e (task .agents/tasks/2026-11-26-task-19-...):
 * - T1 walks through the pond gate's doormat and back out through the dock mat.
 * - T2 lands a fish: cast, bite, hold the reel until it is sold into the catcher's own wallet.
 * - T3 runs a whole (20s, FISH_SECONDS) session to the summary and buys the next rod with money.
 * The server runs with FISH_SECONDS=20 FISH_TEST=1 DEBUG_WARP=1 (playwright.config.ts): every fish is
 * a Cá rô that always bites, and `debug_warp` can put the player on the pond's doormat.
 */

const ADMIN_TOKEN = "test-admin-token";

let userSeq = 0;
/** Unique per test run: shops persist per username in server/data/. Base36 keeps it within USERNAME_MAX. */
const uniqueUser = () => `p1-${Date.now().toString(36)}-${userSeq++}`;

type PlayerSnap = {
  x: number;
  y: number;
  money: number;
  rodLevel: number;
  hookState: string;
  hookX: number;
  hookY: number;
  reelProgress: number;
  reelPos: number;
  zoneCenter: number;
  zoneWidth: number;
  jerkSeq: number;
  fishCaught: number;
  fishEarned: number;
  lastCatch: string;
  escapeSeq: number;
  catchSeq: number;
  duetActive: boolean;
  duetBeat: number;
  duetHits: number;
  duetLast: string;
};
type FishSnap = { id: string; species: string; x: number; y: number; dir: number };
type Snap = { fishPhase: string; fishTimeLeft: number; fishSize: number; fish: FishSnap[]; me: PlayerSnap };

/** Read the local player + the pond from the live room state through the test hook. */
const snap = (page: Page): Promise<Snap> =>
  page.evaluate(() => {
    type P = PlayerSnap;
    type F = FishSnap;
    const g = (
      window as unknown as {
        __GAME__: {
          room: { sessionId: string };
          state: {
            fishPhase: string;
            fishTimeLeft: number;
            fish: { size: number; forEach(cb: (f: F) => void): void };
            players: { get(id: string): P };
          };
        };
      }
    ).__GAME__;
    const me = g.state.players.get(g.room.sessionId);
    const fish: F[] = [];
    g.state.fish.forEach((f) => fish.push({ id: f.id, species: f.species, x: f.x, y: f.y, dir: f.dir }));
    return {
      fishPhase: g.state.fishPhase,
      fishTimeLeft: g.state.fishTimeLeft,
      fishSize: g.state.fish.size,
      fish,
      me: {
        x: me.x,
        y: me.y,
        money: me.money,
        rodLevel: me.rodLevel,
        hookState: me.hookState,
        hookX: me.hookX,
        hookY: me.hookY,
        reelProgress: me.reelProgress,
        reelPos: me.reelPos,
        zoneCenter: me.zoneCenter,
        zoneWidth: me.zoneWidth,
        jerkSeq: me.jerkSeq,
        fishCaught: me.fishCaught,
        fishEarned: me.fishEarned,
        lastCatch: me.lastCatch,
        escapeSeq: me.escapeSeq,
        catchSeq: me.catchSeq,
        duetActive: me.duetActive,
        duetBeat: me.duetBeat,
        duetHits: me.duetHits,
        duetLast: me.duetLast,
      },
    };
  });

/** Send a client -> server message through the test hook. */
const send = (page: Page, type: string, payload?: unknown) =>
  page.evaluate(
    ({ type, payload }) =>
      (window as unknown as { __GAME__: { send(t: string, p?: unknown): void } }).__GAME__.send(type, payload),
    { type, payload },
  );

/** Test-only teleport (server env DEBUG_WARP=1). */
const warp = (page: Page, x: number, y: number) => send(page, "debug_warp", { x, y });

type RodRender = { visible: boolean; lineColor: number; texture: string | null; bent: boolean };
type FishRender = {
  id: string;
  x: number;
  y: number;
  mouth: { x: number; y: number } | null;
  dodging: boolean;
  species: string;
  texture: string;
  frame: number;
};
type PondRender = { hookY: number | null; fish: FishRender[]; biteFx: number; missFx: number };

/** A player's rod as `page` draws it at the pond, by default its own player's (must be idle before casting). */
const pondRod = (page: Page, sessionId?: string): Promise<RodRender | null> =>
  page.evaluate(
    (id) =>
      (
        window as unknown as {
          __GAME__: { pondRod(sessionId?: string): RodRender | null };
        }
      ).__GAME__.pondRod(id),
    sessionId,
  );

const sessionIdOf = (page: Page): Promise<string> =>
  page.evaluate(() => (window as unknown as { __GAME__: { room: { sessionId: string } } }).__GAME__.room.sessionId);

/** `host` opens a room, `guest` joins it, both walk into the pond (no session started yet). */
async function twoAtThePond(host: Page, guest: Page, hostName: string, guestName: string): Promise<void> {
  await joinAsHost(host, hostName);
  const roomId = await host.evaluate(
    () => (window as unknown as { __GAME__: { room: { roomId: string } } }).__GAME__.room.roomId,
  );
  await guest.goto(`/?test=1&room=${encodeURIComponent(roomId)}`);
  await submitPlayerName(guest, guestName);
  await guest.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
  await enterPond(host);
  await enterPond(guest);
}

/** What the pond view drew this frame: the local hook, the fish and the running bite-effect count. */
const pondRender = (page: Page): Promise<PondRender | null> =>
  page.evaluate(
    () =>
      (
        window as unknown as {
          __GAME__: { pondRender(): PondRender | null };
        }
      ).__GAME__.pondRender(),
  );

const enterPond = async (page: Page): Promise<void> => {
  await warp(page, POND_DOOR_X, (POND_ENTER_ZONE.top + POND_ENTER_ZONE.bottom) / 2);
  await expect.poll(async () => (await snap(page)).me.x, { timeout: 10_000 }).toBeGreaterThanOrEqual(POND.x);
};

const exitPond = async (page: Page): Promise<void> =>
  warp(page, (POND_EXIT_ZONE.left + POND_EXIT_ZONE.right) / 2, (POND_EXIT_ZONE.top + POND_EXIT_ZONE.bottom) / 2);

/** The x a cast should drop at so its straight fall meets a fish (see the hook drop in BobaShopRoom). */
const HOOK_SAFE_LEFT = DOCK.left + PLAYER_RADIUS + 2;
const HOOK_SAFE_RIGHT = DOCK.right - PLAYER_RADIUS - 2;
/** On the dock, above the water but clear of the exit mat (its top edge is y=110). */
const DOCK_CAST_Y = DOCK.top + 20;

/**
 * Pick the easiest fish to intercept: the one whose lane the hook reaches soonest, aimed at where that
 * fish will be by then (the species' swim speed is shared data, the hook falls at HOOK_SPEED).
 */
function aimAt(fish: FishSnap[]): number | undefined {
  const aimed = fish
    .map((f) => {
      const speed = getFish(f.species)?.speed ?? 40;
      const fall = Math.max(0, (f.y - WATER.top) / HOOK_SPEED);
      return { fall, x: f.x + f.dir * speed * fall };
    })
    .filter((o) => o.x >= HOOK_SAFE_LEFT && o.x <= HOOK_SAFE_RIGHT)
    .sort((a, b) => a.fall - b.fall);
  if (aimed[0]) return aimed[0].x;

  // Every fish is near a bank: aim at the closest reachable spot and let the loop try again.
  const any = fish.map((f) => {
    const speed = getFish(f.species)?.speed ?? 40;
    const fall = Math.max(0, (f.y - WATER.top) / HOOK_SPEED);
    const x = f.x + f.dir * speed * fall;
    return Math.min(HOOK_SAFE_RIGHT, Math.max(HOOK_SAFE_LEFT, x));
  });
  return any[0];
}

/** Cast again and again (aiming at a fish) until one takes the hook; a missed hook reels itself in. */
async function castUntilBite(page: Page, deadlineMs = 40_000): Promise<void> {
  const deadline = Date.now() + deadlineMs;
  while (Date.now() < deadline) {
    const state = await snap(page);
    if (state.me.hookState === "reel") return;
    if (state.me.hookState === "") {
      const targetX = aimAt(state.fish);
      if (targetX !== undefined) await warp(page, targetX, DOCK_CAST_Y);
      await send(page, "cast");
    }
    await page.waitForTimeout(120);
  }
}

test("T1: the pond gate's doormat takes the player into the pond, the dock mat takes them back to the yard", async ({
  page,
}) => {
  await joinAsHost(page, uniqueUser());
  await enterPond(page);

  await expect.poll(async () => (await snap(page)).me.x).toBe(POND_ENTRY_SPAWN.x);
  await expect.poll(async () => (await snap(page)).me.y).toBe(POND_ENTRY_SPAWN.y);
  await expect(page.locator("#fishing-start")).toBeVisible();

  await exitPond(page);
  await expect.poll(async () => (await snap(page)).me.y).toBeGreaterThanOrEqual(YARD.y);
  await expect(page.locator("#fishing-start")).toBeHidden();
});

test("T1: the Câu cá card in the shift picker warps the player to the pond and starts a session", async ({
  page,
}) => {
  await joinAsHost(page, uniqueUser());
  const before = await snap(page);
  expect(before.fishPhase).not.toBe("fishing");
  expect(before.me.x).toBeLessThan(POND.x);

  await expect(page.locator("#shift-overlay")).toBeVisible();
  await expect(page.locator("#shift-fish-pick")).toBeVisible();
  await page.locator("#shift-fish-pick").click();

  await expect.poll(async () => (await snap(page)).fishPhase, { timeout: 10_000 }).toBe("fishing");
  const after = await snap(page);
  expect(after.fish.length).toBe(FISH_COUNT);
  expect(Math.abs(after.me.x - POND_ENTRY_SPAWN.x)).toBeLessThanOrEqual(40);
  expect(Math.abs(after.me.y - POND_ENTRY_SPAWN.y)).toBeLessThanOrEqual(40);
  await expect(page.locator("#shift-overlay")).toBeHidden();
});

test("T2: cast, bite, hold the reel -> one Cá rô sold into the catcher's wallet", async ({ page }) => {
  test.setTimeout(90_000);
  await joinAsHost(page, uniqueUser());
  await enterPond(page);

  await send(page, "start_fishing");
  await expect.poll(async () => (await snap(page)).fishPhase).toBe("fishing");
  await expect.poll(async () => (await snap(page)).fishSize).toBe(FISH_COUNT);

  // Cast again and again (aiming at a fish) until one takes the hook; a missed hook reels itself in.
  const deadline = Date.now() + 40_000;
  while (Date.now() < deadline) {
    const state = await snap(page);
    if (state.me.hookState === "reel") break;
    if (state.me.hookState === "") {
      const targetX = aimAt(state.fish);
      if (targetX !== undefined) await warp(page, targetX, DOCK_CAST_Y);
      await send(page, "cast");
    }
    await page.waitForTimeout(120);
  }

  await expect.poll(async () => (await snap(page)).me.hookState, { timeout: 10_000 }).toBe("reel");
  await expect(page.locator("#fishing-reel")).toBeVisible();

  await send(page, "reel", { holding: true });
  await expect.poll(async () => (await snap(page)).me.fishCaught, { timeout: 20_000 }).toBe(1);
  await send(page, "reel", { holding: false });

  const after = await snap(page);
  expect(after.me.money).toBe(8);
  expect(after.me.fishEarned).toBe(8);
  expect(after.me.hookState).toBe("");
  await expect(page.locator("#fishing-toast")).toContainText("Cá rô");
});

test("T3: the 20s session ends with a summary, and money buys the next rod", async ({ page, request }) => {
  test.setTimeout(90_000);
  const user = uniqueUser();
  // Fund the shop before the room opens it (the same shop-restore endpoint the admin portal uses).
  const put = await request.put(`${TEST_SERVER_URL}/admin/users/${encodeURIComponent(user)}/shop`, {
    headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
    data: { money: 500, decorations: [] },
  });
  expect(put.status()).toBe(200);

  await joinAsHost(page, user);
  await enterPond(page);
  await expect.poll(async () => (await snap(page)).me.money).toBe(500);

  await send(page, "start_fishing");
  await expect.poll(async () => (await snap(page)).fishPhase, { timeout: 40_000 }).toBe("ended");

  const summary = page.locator("#fishing-summary");
  await expect(summary).toBeVisible();
  await expect(summary).toContainText("0 con");
  await expect(summary).toContainText("$0");

  await send(page, "upgrade_rod");
  await expect.poll(async () => (await snap(page)).me.rodLevel).toBe(2);
  await expect.poll(async () => (await snap(page)).me.money).toBe(200);

  const upgrade = page.locator("#fishing-upgrade");
  await expect(upgrade).toContainText("Cần carbon");
  await expect(upgrade).toContainText("$900");
  await expect(upgrade).toBeDisabled();
});

test("T4: the sidebar fish/rod guide only lives at the pond, replacing the orders panel", async ({ page }) => {
  await joinAsHost(page, uniqueUser());

  const guide = page.locator("#fish-guide");
  const orders = page.locator("#orders-panel");

  // 1. In the yard: no guide, orders panel as usual.
  await expect(guide).toBeHidden();
  await expect(orders).toBeVisible();

  // 2. At the pond: every fish by tier (above), every rod below, the owned rod highlighted.
  await enterPond(page);
  await expect(guide).toBeVisible();
  await expect(page.locator("#fish-guide [data-fish]")).toHaveCount(FISH.length);
  await expect(page.locator("#fish-guide [data-rod]")).toHaveCount(RODS.length);
  await expect(page.locator('#fish-guide [data-rod="1"]')).toHaveAttribute("data-current", "true");
  const fishBox = await page.locator('[data-testid="fish-guide-fish"]').boundingBox();
  const rodsBox = await page.locator('[data-testid="fish-guide-rods"]').boundingBox();
  expect(fishBox).not.toBeNull();
  expect(rodsBox).not.toBeNull();
  if (fishBox && rodsBox) expect(fishBox.y).toBeLessThan(rodsBox.y);
  await expect(orders).toBeHidden();

  // 3. Back in the yard: the guide hides and the orders panel returns.
  await exitPond(page);
  await expect.poll(async () => (await snap(page)).me.y).toBeGreaterThanOrEqual(YARD.y);
  await expect(guide).toBeHidden();
  await expect(orders).toBeVisible();
});

test("T1: T22 every fish species has its sprites and a FishGuide icon, every rod level its two poses", async ({ page }) => {
  await joinAsHost(page, uniqueUser());

  const files = [
    ...FISH.flatMap((f) => [`fish/${f.id}.png`, `fish/${f.id}_swim.png`]),
    ...RODS.flatMap((r) => [`rod/rod-${r.level}.png`, `rod/rod-${r.level}-bent.png`]),
  ];
  for (const file of files) {
    const res = await page.request.get(new URL(`assets/${file}`, page.url()).href);
    expect(res.status(), `${file} status`).toBe(200);
    expect(res.headers()["content-type"], `${file} content-type`).toContain("image/png");
  }

  await send(page, "start_fishing");
  await expect.poll(async () => (await snap(page)).fishPhase, { timeout: 10_000 }).toBe("fishing");

  await expect(page.locator(".fish-guide-row[data-fish]")).toHaveCount(FISH.length);
  await expect(page.locator(".fish-guide-row[data-fish] img.fish-guide-icon")).toHaveCount(FISH.length);
});

test("T2: T22 pond fish use valid species and load without errors", async ({ page }) => {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => pageErrors.push(err.message));

  await joinAsHost(page, uniqueUser());

  await send(page, "start_fishing");
  await expect.poll(async () => (await snap(page)).fishPhase, { timeout: 10_000 }).toBe("fishing");
  await expect.poll(async () => (await snap(page)).fishSize, { timeout: 10_000 }).toBe(FISH_COUNT);

  const state = await snap(page);
  const ids = FISH.map((f) => f.id);
  expect(state.fish).toHaveLength(FISH_COUNT);
  for (const fish of state.fish) {
    expect(ids, `fish ${fish.id} species ${fish.species}`).toContain(fish.species);
  }

  expect(pageErrors, "pageerror").toEqual([]);
  const bad = consoleErrors.filter((t) => t.includes("Failed to process file") || t.includes("404"));
  expect(bad, "console errors").toEqual([]);
});

test("T1: T23 long fish sprites lie flat (main axis within 12° of horizontal)", async ({ page }) => {
  await page.goto("/?test=1");
  const angles = await page.evaluate(async () => {
    const ids = ["ca_thu", "ca_he", "ca_tram", "ca_tre", "ca_rong", "ca_ro", "ca_loc", "ca_map", "ca_chep", "ca_koi"];
    const out: { id: string; angle: number }[] = [];
    for (const id of ids) {
      const img = new Image();
      img.src = `/assets/fish/${id}.png`;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("no 2d context");
      ctx.drawImage(img, 0, 0);
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      let n = 0;
      let mx = 0;
      let my = 0;
      for (let y = 0; y < canvas.height; y++) {
        for (let x = 0; x < canvas.width; x++) {
          if (data[(y * canvas.width + x) * 4 + 3] > 0) {
            n++;
            mx += x;
            my += y;
          }
        }
      }
      mx /= n;
      my /= n;
      let sxx = 0;
      let syy = 0;
      let sxy = 0;
      for (let y = 0; y < canvas.height; y++) {
        for (let x = 0; x < canvas.width; x++) {
          if (data[(y * canvas.width + x) * 4 + 3] > 0) {
            const dx = x - mx;
            const dy = y - my;
            sxx += dx * dx;
            syy += dy * dy;
            sxy += dx * dy;
          }
        }
      }
      const angle = (0.5 * Math.atan2(2 * sxy, sxx - syy) * 180) / Math.PI;
      out.push({ id, angle });
    }
    return out;
  });

  const tilted = angles.filter((a) => Math.abs(a.angle) >= 12);
  const detail = tilted.map((a) => `${a.id}=${a.angle.toFixed(1)}°`).join(", ");
  expect(tilted, `fish still tilted (>= 12°): ${detail}`).toEqual([]);
});

test("T4: two players in the pond see the same fish and each other's hook", async ({ browser }) => {
  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    await joinAsHost(host, uniqueUser());
    const roomId = await host.evaluate(
      () => (window as unknown as { __GAME__: { room: { roomId: string } } }).__GAME__.room.roomId,
    );
    await guest.goto(`/?test=1&room=${encodeURIComponent(roomId)}`);
    await submitPlayerName(guest, uniqueUser());
    await guest.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);

    await enterPond(host);
    await enterPond(guest);
    await send(host, "start_fishing");
    await expect.poll(async () => (await snap(guest)).fishPhase, { timeout: 10_000 }).toBe("fishing");

    const h = await snap(host);
    const g = await snap(guest);
    expect(h.fishSize).toBe(10);
    expect(g.fish.map((f) => f.id).sort()).toEqual(h.fish.map((f) => f.id).sort());

    // The guest casts; the host's copy of the state shows the guest's hook.
    await warp(guest, (HOOK_SAFE_LEFT + HOOK_SAFE_RIGHT) / 2, DOCK_CAST_Y);
    await send(guest, "cast");
    const guestId = await guest.evaluate(
      () => (window as unknown as { __GAME__: { room: { sessionId: string } } }).__GAME__.room.sessionId,
    );
    await expect
      .poll(
        () =>
          host.evaluate(
            (id) =>
              (window as unknown as { __GAME__: { state: { players: { get(i: string): { hookState: string } } } } })
                .__GAME__.state.players.get(id)?.hookState,
            guestId,
          ),
        { timeout: 5_000 },
      )
      .not.toBe("");
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("T5: rod sprite shows while the hook is out", async ({ page }) => {
  await joinAsHost(page, `rod1-${Date.now().toString(36)}`);
  await enterPond(page);
  await send(page, "start_fishing");
  await expect.poll(async () => (await snap(page)).fishPhase).toBe("fishing");

  // 1. No rod in hand before casting.
  const before = await pondRod(page);
  expect(before === null || before.visible === false).toBe(true);

  // 2. Cast: the hook falls, so the player holds the rod out.
  await warp(page, (HOOK_SAFE_LEFT + HOOK_SAFE_RIGHT) / 2, DOCK_CAST_Y);
  await send(page, "cast");
  await expect.poll(async () => (await snap(page)).me.hookState, { timeout: 10_000 }).toBe("drop");

  // 3. The rod is visible while the hook is in the water.
  const during = await pondRod(page);
  expect(during?.visible).toBe(true);

  // 4. Retract the hook.
  await send(page, "retract");
  await expect.poll(async () => (await snap(page)).me.hookState, { timeout: 10_000 }).toBe("");

  // 5. The rod is gone once the line is back in.
  const after = await pondRod(page);
  expect(after === null || after.visible === false).toBe(true);
});

test("T6: line color changes after a rod upgrade", async ({ page, request }) => {
  const user = `rod2-${Date.now().toString(36)}`;
  // Fund the shop before the room opens it so the level-2 rod (300) is affordable.
  const put = await request.put(`${TEST_SERVER_URL}/admin/users/${encodeURIComponent(user)}/shop`, {
    headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
    data: { money: 500, decorations: [] },
  });
  expect(put.status()).toBe(200);

  await joinAsHost(page, user);
  await enterPond(page);
  await send(page, "start_fishing");
  await expect.poll(async () => (await snap(page)).fishPhase).toBe("fishing");

  // 1. Level-1 rod: cast and read the line colour.
  await warp(page, (HOOK_SAFE_LEFT + HOOK_SAFE_RIGHT) / 2, DOCK_CAST_Y);
  await send(page, "cast");
  await expect.poll(async () => (await snap(page)).me.hookState, { timeout: 10_000 }).toBe("drop");
  const c1 = (await pondRod(page))?.lineColor;
  expect(c1).toBe(RODS[0].lineColor);

  // 2. Retract, then buy the next rod.
  await send(page, "retract");
  await expect.poll(async () => (await snap(page)).me.hookState, { timeout: 10_000 }).toBe("");
  await send(page, "upgrade_rod");
  await expect.poll(async () => (await snap(page)).me.rodLevel).toBe(2);

  // 3. Cast again: the line now uses the level-2 colour.
  await send(page, "cast");
  await expect.poll(async () => (await snap(page)).me.hookState, { timeout: 10_000 }).toBe("drop");
  const c2 = (await pondRod(page))?.lineColor;
  expect(c2).toBe(RODS[1].lineColor);
  expect(c1).not.toBe(c2);
});

test("T1: T27 the sinking hook moves smoothly every frame (no stalls, no jumps)", async ({ page }) => {
  await joinAsHost(page, uniqueUser());
  await enterPond(page);
  await send(page, "start_fishing");
  await expect.poll(async () => (await snap(page)).fishPhase).toBe("fishing");

  // No bites: one would end the sinking before enough frames are sampled.
  await send(page, "debug_reel_mode", { real: false, miss: true });

  // 1. Cast from the dock: the hook sinks.
  await warp(page, (HOOK_SAFE_LEFT + HOOK_SAFE_RIGHT) / 2, DOCK_CAST_Y);
  await send(page, "cast");
  await expect.poll(async () => (await snap(page)).me.hookState, { timeout: 10_000 }).toBe("drop");

  // 2. Sample the drawn hook y once per frame until 40 samples or the hook stops dropping.
  const samples = await page.evaluate(
    () =>
      new Promise<number[]>((resolve) => {
        type Render = { hookY: number | null; fish: { id: string; x: number }[] };
        const g = (
          window as unknown as {
            __GAME__: {
              room: { sessionId: string };
              state: { players: { get(id: string): { hookState: string } } };
              pondRender(): Render | null;
            };
          }
        ).__GAME__;
        const out: number[] = [];
        const tick = () => {
          const hookY = g.pondRender()?.hookY;
          if (typeof hookY === "number") out.push(hookY);
          const state = g.state.players.get(g.room.sessionId)?.hookState;
          if (out.length >= 40 || state !== "drop") return resolve(out);
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
  );

  // 3. The hook is drawn moving on almost every frame and never teleports between frames.
  expect(samples.length).toBeGreaterThanOrEqual(20);
  let still = 0;
  let maxJump = 0;
  for (let i = 1; i < samples.length; i++) {
    const jump = Math.abs(samples[i] - samples[i - 1]);
    if (jump === 0) still++;
    if (jump > maxJump) maxJump = jump;
  }
  expect(still, `frames where the hook did not move (${still}/${samples.length})`).toBeLessThanOrEqual(samples.length * 0.1);
  expect(maxJump, "biggest hook move between two frames").toBeLessThanOrEqual(6);
});

test("T1: T28 a bite spawns the ripple effect and shows the Cá cắn câu toast", async ({ page }) => {
  test.setTimeout(90_000);
  await joinAsHost(page, uniqueUser());
  await enterPond(page);
  await send(page, "start_fishing");
  await expect.poll(async () => (await snap(page)).fishPhase, { timeout: 10_000 }).toBe("fishing");

  // 1. No bite effect yet.
  const b0 = (await pondRender(page))?.biteFx ?? 0;
  expect(b0).toBe(0);

  // 2. Cast until a fish takes the hook.
  await castUntilBite(page);
  await expect.poll(async () => (await snap(page)).me.hookState, { timeout: 10_000 }).toBe("reel");

  // 3. The pond view spawned a ripple and the panel toasted the bite.
  await expect
    .poll(async () => (await pondRender(page))?.biteFx ?? 0, { timeout: 10_000 })
    .toBeGreaterThanOrEqual(b0 + 1);
  await expect(page.locator("#fishing-toast")).toContainText("Cá cắn câu");
});

test("T2: T28 the session summary shows each player's biggest catch", async ({ page }) => {
  test.setTimeout(90_000);
  await joinAsHost(page, uniqueUser());
  await enterPond(page);
  await send(page, "start_fishing");
  await expect.poll(async () => (await snap(page)).fishPhase).toBe("fishing");

  // 1. Land one Cá rô early in the 20s session.
  await castUntilBite(page);
  await send(page, "reel", { holding: true });
  await expect.poll(async () => (await snap(page)).me.fishCaught, { timeout: 20_000 }).toBe(1);
  await send(page, "reel", { holding: false });

  // 2. Let the session end, then read the summary.
  await expect.poll(async () => (await snap(page)).fishPhase, { timeout: 40_000 }).toBe("ended");
  const summary = page.locator("#fishing-summary");
  await expect(summary).toBeVisible();
  await expect(summary).toContainText("Cá to nhất");
  await expect(summary).toContainText("Cá rô");
});

// ------------------------------------------------- T30: reel minigame (safe zone + jerks)

test("T30 T1: real reel safe zone only gains progress while the pointer is inside", async ({ page }) => {
  test.setTimeout(90_000);
  await joinAsHost(page, uniqueUser());
  await enterPond(page);
  await send(page, "start_fishing");
  await expect.poll(async () => (await snap(page)).fishPhase).toBe("fishing");
  // Real minigame for the next bite: a fixed 0..0.3 zone, no drift, no jerks (server debug_reel_mode).
  await send(page, "debug_reel_mode", { real: true });

  await castUntilBite(page);
  await expect.poll(async () => (await snap(page)).me.hookState, { timeout: 10_000 }).toBe("reel");

  // 1. The zone is the debug one (0.3 wide), not the FISH_TEST full bar; the pointer starts at 0.5.
  const bite = await snap(page);
  expect(bite.me.zoneWidth).toBeCloseTo(0.3, 5);
  expect(bite.me.zoneWidth).not.toBe(1);
  expect(bite.me.reelPos).toBeGreaterThan(0.3);

  // 2. The panel shows the safe zone and the tension pointer while a fish is on the line.
  await expect(page.locator("#fishing-reel")).toBeVisible();
  await expect(page.locator("#reel-zone")).toBeVisible();
  await expect(page.locator("#reel-marker")).toBeVisible();

  // 3. Hold for 2s: the pointer rises away from the zone, so progress only ever decays.
  await send(page, "reel", { holding: true });
  let maximum = bite.me.reelProgress;
  const deadline = Date.now() + 2_000;
  while (Date.now() < deadline) {
    const s = await snap(page);
    if (s.me.reelProgress > maximum) maximum = s.me.reelProgress;
    await page.waitForTimeout(100);
  }
  const held = await snap(page);
  await send(page, "reel", { holding: false });

  // 4. Outside the zone the pointer did not earn progress: it never reached 1 and ended lower.
  expect(held.me.reelPos).toBeGreaterThan(0.3);
  expect(maximum).toBeLessThan(1);
  expect(held.me.reelProgress).toBeLessThan(maximum);
  expect(held.me.fishCaught).toBe(0);
});

test("T30 T2: no real-zone flag keeps the FISH_TEST easy bar (full width, no jerks)", async ({ page }) => {
  test.setTimeout(90_000);
  await joinAsHost(page, uniqueUser());
  await enterPond(page);
  await send(page, "start_fishing");
  await expect.poll(async () => (await snap(page)).fishPhase).toBe("fishing");

  await castUntilBite(page);
  await expect.poll(async () => (await snap(page)).me.hookState, { timeout: 10_000 }).toBe("reel");

  // 1. The easy bar covers the whole track and never jerks.
  const bite = await snap(page);
  expect(bite.me.zoneWidth).toBe(1);
  expect(bite.me.jerkSeq).toBe(0);

  // 2. A Cá rô is still catchable by simply holding the reel (legacy hold-to-catch behaviour).
  await send(page, "reel", { holding: true });
  await expect.poll(async () => (await snap(page)).me.fishCaught, { timeout: 20_000 }).toBe(1);
  await send(page, "reel", { holding: false });
});

// ---------------------------------------------------------------- T29: caught-species log ("sổ cá")

/** The local player's caught log, e.g. "ca_ro:3,ca_chep:1" (mirrored from the shop). */
const caughtLog = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const g = (
      window as unknown as {
        __GAME__: { room: { sessionId: string }; state: { players: { get(id: string): { caughtLog: string } } } };
      }
    ).__GAME__;
    return g.state.players.get(g.room.sessionId)?.caughtLog ?? "";
  });

test("T29 T1: a landed fish is saved in the shop's caught log and survives a rejoin", async ({ page }) => {
  test.setTimeout(90_000);
  const user = uniqueUser();
  await joinAsHost(page, user);
  await enterPond(page);
  await send(page, "start_fishing");
  await expect.poll(async () => (await snap(page)).fishPhase).toBe("fishing");
  await expect.poll(async () => (await snap(page)).fishSize).toBe(FISH_COUNT);

  // 1. Land one Cá rô (FISH_TEST=1 makes every fish a Cá rô): the log mirror gets it.
  await castUntilBite(page);
  await send(page, "reel", { holding: true });
  await expect.poll(async () => (await snap(page)).me.fishCaught, { timeout: 20_000 }).toBe(1);
  await send(page, "reel", { holding: false });
  await expect.poll(() => caughtLog(page), { timeout: 10_000 }).toMatch(/^ca_ro:1(,|$)/);

  // 2. Refresh (the client rejoins the same room): the caught species is still remembered.
  await page.reload();
  await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
  await expect.poll(() => caughtLog(page), { timeout: 20_000 }).toMatch(/^ca_ro:1(,|$)/);
  await enterPond(page);
  await expect(page.locator('#fish-guide [data-fish="ca_ro"]')).toHaveAttribute("data-caught", "true");
});

test("T29 T2: the FishGuide marks caught species with their count and shows the progress", async ({ page, request }) => {
  const user = uniqueUser();
  const put = await request.put(`${TEST_SERVER_URL}/admin/users/${encodeURIComponent(user)}/shop`, {
    headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
    data: { money: 0, decorations: [], caught: { ca_ro: 2, ca_chep: 1 } },
  });
  expect(put.status()).toBe(200);

  await joinAsHost(page, user);
  await enterPond(page);

  const guide = page.locator("#fish-guide");
  await expect(guide).toBeVisible();
  // Caught species: marked with their catch count.
  await expect(guide.locator('[data-fish="ca_ro"]')).toHaveAttribute("data-caught", "true");
  await expect(guide.locator('[data-fish="ca_ro"] .fish-guide-count')).toHaveText("×2");
  await expect(guide.locator('[data-fish="ca_chep"]')).toHaveAttribute("data-caught", "true");
  // A species that was never caught stays unmarked (CSS dims its icon).
  await expect(guide.locator('[data-fish="ca_thu"]')).not.toHaveAttribute("data-caught", "true");
  await expect(guide.locator('[data-testid="fish-guide-progress"]')).toHaveText(`Đã bắt 2/${FISH.length} loài`);
});

test("T29 T3: bad caught-log data is filtered when the shop is restored", async ({ page, request }) => {
  const user = uniqueUser();
  const put = await request.put(`${TEST_SERVER_URL}/admin/users/${encodeURIComponent(user)}/shop`, {
    headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
    data: { money: 0, decorations: [], caught: { ca_ro: 1, khong_co: 5, ca_chep: -3 } },
  });
  expect(put.status()).toBe(200);

  await joinAsHost(page, user);
  await expect.poll(() => caughtLog(page)).toBe("ca_ro:1");
});

// ------------------------------------------------- T31: a rising (retracted) hook can still hook fish

/** Clear a fish that took the hook early so the next attempt starts from an empty rod. */
async function quickCatch(page: Page): Promise<void> {
  await send(page, "reel", { holding: true });
  await expect.poll(async () => (await snap(page)).me.hookState, { timeout: 25_000 }).not.toBe("reel");
  await send(page, "reel", { holding: false });
}

test("T31 T1: retracting the hook sends it rising and it clears at the surface", async ({ page }) => {
  test.setTimeout(90_000);
  await joinAsHost(page, uniqueUser());
  await enterPond(page);
  await send(page, "start_fishing");
  await expect.poll(async () => (await snap(page)).fishPhase).toBe("fishing");

  let sawRise = false;
  let risingY = 0;
  let laterY = 0;
  for (let attempt = 0; attempt < 6 && !sawRise; attempt++) {
    // Wait for an empty rod (an earlier attempt may have hooked a fish on the way up).
    let state = await snap(page);
    if (state.me.hookState === "reel") {
      await quickCatch(page);
    } else if (state.me.hookState !== "") {
      await expect.poll(async () => (await snap(page)).me.hookState, { timeout: 10_000 }).toBe("");
    }

    await warp(page, HOOK_SAFE_LEFT, DOCK_CAST_Y);
    await send(page, "cast");
    // Let it sink a little (but not to the floor) so the rise lasts long enough to sample. Stop
    // early if a fish takes the hook on the way down; that attempt is skipped.
    const sinkDeadline = Date.now() + 5_000;
    let before = await snap(page);
    while (Date.now() < sinkDeadline && before.me.hookState === "drop" && before.me.hookY <= WATER.top + 60) {
      await page.waitForTimeout(15);
      before = await snap(page);
    }
    if (before.me.hookState !== "drop") continue;

    await send(page, "retract");
    // A fish may still take the hook at the last moment; then this attempt is not a clean rise.
    await expect.poll(async () => (await snap(page)).me.hookState, { timeout: 5_000 }).not.toBe("drop");
    const a = await snap(page);
    if (a.me.hookState !== "rise") continue;
    await page.waitForTimeout(200);
    const b = await snap(page);
    if (b.me.hookState === "reel") continue;
    expect(b.me.hookY).toBeLessThan(a.me.hookY);
    sawRise = true;
    risingY = a.me.hookY;
    laterY = b.me.hookY;
  }

  expect(sawRise, `never observed a rising hook (y ${risingY} -> ${laterY})`).toBe(true);
  // The line finishes rising back in — or a fish took it before the surface.
  await expect.poll(async () => (await snap(page)).me.hookState, { timeout: 10_000 }).not.toBe("rise");
  expect(["", "reel"]).toContain((await snap(page)).me.hookState);
});

test("T31 T2: a fish that touches the rising hook still bites", async ({ page }) => {
  test.setTimeout(120_000);
  await joinAsHost(page, uniqueUser());
  await enterPond(page);
  await send(page, "start_fishing");
  await expect.poll(async () => (await snap(page)).fishPhase).toBe("fishing");

  // Wait by the line instead of predicting from far away: cast straight down from a fixed spot, then
  // pull back only when a fish is about to swim onto that line exactly as the hook rises past it.
  let sequence: string[] = [];
  let won = false;
  const attempts: string[] = [];

  for (let attempt = 0; attempt < 12 && !won; attempt++) {
    let state = await snap(page);
    // The test session is short (FISH_SECONDS=20): start a fresh one if it ran out.
    if (state.fishPhase !== "fishing") {
      await send(page, "start_fishing");
      await expect.poll(async () => (await snap(page)).fishPhase, { timeout: 10_000 }).toBe("fishing");
      state = await snap(page);
    }
    if (state.me.hookState === "reel") {
      await quickCatch(page);
      continue;
    }
    if (state.me.hookState !== "") {
      await expect.poll(async () => (await snap(page)).me.hookState, { timeout: 10_000 }).toBe("");
    }

    await warp(page, (HOOK_SAFE_LEFT + HOOK_SAFE_RIGHT) / 2, DOCK_CAST_Y);
    await send(page, "cast");

    let retracted = false;
    const sinkDeadline = Date.now() + 5_000;
    while (!retracted && Date.now() < sinkDeadline) {
      const cur = await snap(page);
      if (cur.me.hookState !== "drop") break;
      const h = cur.me.hookY;
      const plan = cur.fish
        .filter((f) => f.y <= h - 45 && f.y >= h - 170)
        .map((f) => {
          const speed = getFish(f.species)?.speed ?? 40;
          const lead = (h - f.y) / HOOK_SPEED;
          // Touching now, or within 8 px of it?
          const near = [-8, 0, 8].some((x) => [-8, 0, 8].some((y) => hookTouches(f.species, f.dir, cur.me.hookX + x - f.x, h + y - f.y)));
          return { f, lead, x: f.x + f.dir * speed * lead, near };
        })
        // The fish must be clear now (no bite on the way down) and still inside the water at the crossing.
        .filter((o) => !o.near && o.x >= WATER.left + 15 && o.x <= WATER.right - 15)
        .filter((o) => Math.abs(o.x - cur.me.hookX) <= 10)
        .sort((a, b) => Math.abs(a.x - cur.me.hookX) - Math.abs(b.x - cur.me.hookX));
      if (plan[0]) {
        await send(page, "retract");
        retracted = true;
      } else {
        await page.waitForTimeout(15);
      }
    }
    if (!retracted) continue;

    // Record the hook states until the line stops rising (landed or cleared).
    sequence = [];
    const riseDeadline = Date.now() + 6_000;
    while (Date.now() < riseDeadline) {
      const cur = await snap(page);
      if (cur.me.hookState !== sequence[sequence.length - 1]) sequence.push(cur.me.hookState);
      if (cur.me.hookState === "" || cur.me.hookState === "reel") break;
      await page.waitForTimeout(15);
    }
    attempts.push(`#${attempt} seq=${sequence.join(">")}`);
    for (let i = 1; i < sequence.length; i++) {
      if (sequence[i - 1] === "rise" && sequence[i] === "reel") won = true;
    }
  }

  expect(won, `never saw rise -> reel (last: ${sequence.join(" -> ")}; attempts: ${attempts.join(", ")})`).toBe(true);
  await expect(page.locator("#fishing-reel")).toBeVisible();
});

// ------------------------------------------------- T50: read the two reel bars + the hint at a glance

test("T50 T1: the reel panel shows the progress bar, the tension bar and an in-zone hint", async ({ page }) => {
  test.setTimeout(90_000);
  await joinAsHost(page, uniqueUser());
  await enterPond(page);
  await send(page, "start_fishing");
  await expect.poll(async () => (await snap(page)).fishPhase).toBe("fishing");

  // FISH_TEST=1: the safe zone covers the whole track, so the pointer is always inside it.
  await castUntilBite(page);
  await expect.poll(async () => (await snap(page)).me.hookState, { timeout: 10_000 }).toBe("reel");

  await expect(page.locator("#fishing-reel")).toBeVisible();
  await expect(page.locator("#reel-progress")).toBeVisible();
  await expect(page.locator(".reel-track")).toBeVisible();
  await expect(page.locator("#reel-hint")).toBeVisible();
  await expect(page.locator(".reel-track")).toHaveClass(/in-zone/);
  await expect(page.locator("#reel-hint")).toContainText("Đang kéo");
});

test("T51 T1: the summary card can be closed and Câu tiếp starts a fresh session", async ({ page }) => {
  test.setTimeout(120_000);
  await joinAsHost(page, uniqueUser());
  await enterPond(page);
  await page.setViewportSize({ width: 800, height: 480 });

  const summary = page.locator("#fishing-summary");
  const again = page.locator("#fishing-again");
  const close = page.locator("#fishing-close");
  const start = page.locator("#fishing-start");

  // 1. Run a whole (20s) session to the summary.
  await send(page, "start_fishing");
  await expect.poll(async () => (await snap(page)).fishPhase, { timeout: 40_000 }).toBe("ended");
  await expect(summary).toBeVisible();

  // 2. Both buttons are visible and inside the 800x480 viewport (nothing clipped or scrolled away).
  await expect(again).toBeVisible();
  await expect(close).toBeVisible();
  for (const loc of [again, close]) {
    const box = await loc.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(480);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(800);
    }
  }

  // 3. Đóng: the card hides, the start button comes back, the session is still over.
  await close.click();
  await expect(summary).toBeHidden();
  await expect(start).toBeVisible();
  expect((await snap(page)).fishPhase).toBe("ended");

  // 4. A new session hides the card; when it ends the card reappears (the dismissed flag was reset).
  await send(page, "start_fishing");
  await expect.poll(async () => (await snap(page)).fishPhase, { timeout: 10_000 }).toBe("fishing");
  await expect(summary).toBeHidden();
  await expect.poll(async () => (await snap(page)).fishPhase, { timeout: 40_000 }).toBe("ended");
  await expect(summary).toBeVisible();

  // 5. Câu tiếp starts another session and hides the card again.
  await again.click();
  await expect.poll(async () => (await snap(page)).fishPhase, { timeout: 10_000 }).toBe("fishing");
  await expect(summary).toBeHidden();
});

test("T50 T2: the pointer outside the safe zone turns the bar red and warns, the hint clears in-zone", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await joinAsHost(page, uniqueUser());
  await enterPond(page);
  await send(page, "start_fishing");
  await expect.poll(async () => (await snap(page)).fishPhase).toBe("fishing");
  // Real minigame for the next bite: a fixed 0..0.3 zone, the pointer starts at 0.5 (outside it).
  await send(page, "debug_reel_mode", { real: true });

  await castUntilBite(page);
  await expect.poll(async () => (await snap(page)).me.hookState, { timeout: 10_000 }).toBe("reel");

  // 1. The pointer starts outside the zone: the bar is flagged out-zone and the hint warns.
  await expect(page.locator(".reel-track")).toHaveClass(/out-zone/);
  await expect(page.locator("#reel-hint")).toContainText("tuột");

  // 2. Let the pointer fall into the zone: the bar turns in-zone and the hint says it is pulling.
  await send(page, "reel", { holding: false });
  await expect.poll(async () => (await snap(page)).me.reelPos, { timeout: 5_000 }).toBeLessThan(0.25);
  await expect(page.locator(".reel-track")).toHaveClass(/in-zone/);
  await expect(page.locator("#reel-hint")).toContainText("Đang kéo");
});

// ------------------------------------------------- T54: hold directly on the reel control bar

test("T54 T1: holding the reel bar runs the pointer right, releasing outside runs it back", async ({ page }) => {
  test.setTimeout(90_000);
  await joinAsHost(page, uniqueUser());
  await enterPond(page);
  await send(page, "start_fishing");
  await expect.poll(async () => (await snap(page)).fishPhase).toBe("fishing");
  // Real minigame for the next bite: a fixed 0..0.3 zone, the pointer starts at 0.5 (outside it).
  await send(page, "debug_reel_mode", { real: true });

  await castUntilBite(page);
  await expect.poll(async () => (await snap(page)).me.hookState, { timeout: 10_000 }).toBe("reel");
  await expect(page.locator("#fishing-reel")).toBeVisible();
  await expect.poll(async () => (await snap(page)).me.zoneWidth).toBeCloseTo(0.3, 5);

  const track = page.locator(".reel-track");
  const marker = page.locator("#reel-marker");
  const markerPct = () =>
    marker.evaluate((node) => (parseFloat((node as HTMLElement).style.left) || 0) / 100);

  const box = await track.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  const centerX = box.x + box.width / 2;
  const centerY = box.y + box.height / 2;

  let pressed = false;
  try {
    // 1. Press and hold the bar itself (not the button, no Reel through the test hook): the pointer
    //    rises right, away from the 0..0.3 zone, so the bar turns out-zone.
    await page.mouse.move(centerX, centerY);
    await page.mouse.down();
    pressed = true;

    await expect.poll(async () => (await snap(page)).me.reelPos, { timeout: 5_000 }).toBeGreaterThan(0.65);
    await expect.poll(markerPct, { timeout: 2_000 }).toBeGreaterThan(0.65);
    await expect(track).toHaveClass(/out-zone/);

    // 2. Drag off the bar and release there: the captured hold still ends, so the pointer falls left
    //    back into the zone and the bar turns in-zone.
    await page.mouse.move(box.x + box.width + 120, centerY);
    await page.mouse.up();
    pressed = false;

    await expect.poll(async () => (await snap(page)).me.reelPos, { timeout: 5_000 }).toBeLessThan(0.25);
    await expect.poll(markerPct, { timeout: 2_000 }).toBeLessThan(0.25);
    await expect(track).toHaveClass(/in-zone/);
  } finally {
    if (pressed) await page.mouse.up();
  }
});

// ------------------------------------------------- T55: the start button must not move under the press

test("T55 T1: Bắt đầu câu stays put while pressed and starts the session when released", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 480 });
  await joinAsHost(page, uniqueUser());
  await enterPond(page);

  const start = page.locator("#fishing-start");
  await expect(start).toBeVisible();
  expect((await snap(page)).fishPhase).not.toBe("fishing");

  const box = await start.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;

  await mkdir(".agents/screenshots", { recursive: true });
  await page.screenshot({ path: ".agents/screenshots/task-55-fishing-start.png" });

  await page.mouse.move(x, y);
  await page.mouse.down();
  try {
    // Recompute the pressed style, then finish any CSS transition it started.
    await start.evaluate((node) => {
      void getComputedStyle(node).transform;
      for (const animation of node.getAnimations()) {
        try {
          animation.finish();
        } catch {
          animation.cancel();
        }
      }
    });

    // 1. The button keeps its box while it is held down.
    const held = await start.boundingBox();
    expect(held).not.toBeNull();
    if (held) {
      expect(Math.abs(held.x - box.x), "x drift").toBeLessThanOrEqual(1);
      expect(Math.abs(held.y - box.y), "y drift").toBeLessThanOrEqual(1);
      expect(Math.abs(held.width - box.width), "width drift").toBeLessThanOrEqual(1);
      expect(Math.abs(held.height - box.height), "height drift").toBeLessThanOrEqual(1);
    }

    // 2. The original press point is still on the button.
    const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.id ?? "", { x, y });
    expect(hit).toBe("fishing-start");
  } finally {
    await page.mouse.up();
  }

  // 3. Releasing at the same spot runs the click: the session opens and the button hides.
  await expect.poll(async () => (await snap(page)).fishPhase, { timeout: 10_000 }).toBe("fishing");
  await expect(start).toBeHidden();
});

// ------------------------------------------------- T81: EXP and lifetime earnings from fishing

type FishingProgress = {
  xp: number;
  shopShifts: number;
  restaurantShifts: number;
  fishingSessions: number;
  harvests: number;
  earnedMoney: number;
  money: number;
};

/** The local player's mirrored progression + wallet through the test hook. */
const readProgress = (page: Page): Promise<FishingProgress> =>
  page.evaluate(() => {
    type P = FishingProgress;
    const g = (
      window as unknown as {
        __GAME__: { room: { sessionId: string }; state: { players: { get(id: string): P } } };
      }
    ).__GAME__;
    const me = g.state.players.get(g.room.sessionId);
    return {
      xp: me.xp,
      shopShifts: me.shopShifts,
      restaurantShifts: me.restaurantShifts,
      fishingSessions: me.fishingSessions,
      harvests: me.harvests,
      earnedMoney: me.earnedMoney,
      money: me.money,
    };
  });

test("T81 T2: a blank session counts a turn but no EXP; the next session pays the fish and the EXP at the catch, the turn at the end", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const user = uniqueUser();
  // An old save with a $40 wallet and no progression.
  await writeShopSave(user, { version: 1, money: 40, decorations: [] });
  await joinAsHost(page, user);
  await enterPond(page);
  await expect.poll(async () => (await snap(page)).me.money).toBe(40);

  // 1. A whole session with no cast: one turn, no EXP, wallet and lifetime earnings untouched.
  await send(page, "start_fishing");
  await expect.poll(async () => (await snap(page)).fishPhase, { timeout: 40_000 }).toBe("ended");
  await expect.poll(async () => (await readProgress(page)).fishingSessions).toBe(1);
  const blank = await readProgress(page);
  expect(blank.xp).toBe(0);
  expect(blank.earnedMoney).toBe(0);
  expect(blank.money).toBe(40);

  // 2. A second session lands exactly one Cá rô: the catch pays the fish into the wallet and
  //    gives the session's EXP at once, while the turn only counts when the 20s session ends.
  await send(page, "start_fishing");
  await expect.poll(async () => (await snap(page)).fishPhase, { timeout: 10_000 }).toBe("fishing");
  await castUntilBite(page);
  await expect.poll(async () => (await snap(page)).me.hookState, { timeout: 10_000 }).toBe("reel");
  await send(page, "reel", { holding: true });
  await expect.poll(async () => (await snap(page)).me.fishCaught, { timeout: 20_000 }).toBe(1);
  await send(page, "reel", { holding: false });

  await expect.poll(async () => (await readProgress(page)).money).toBe(48);
  await expect.poll(async () => (await readProgress(page)).earnedMoney).toBe(8);
  const midSession = await readProgress(page);
  expect(midSession.fishingSessions).toBe(1); // the second session has not ended yet
  expect(midSession.xp).toBe(15);

  await expect.poll(async () => (await snap(page)).fishPhase, { timeout: 40_000 }).toBe("ended");
  await expect.poll(async () => (await readProgress(page)).fishingSessions).toBe(2);
  const done = await readProgress(page);
  expect(done.xp).toBe(15);
  expect(done.money).toBe(48);
  expect(done.earnedMoney).toBe(8);

  // The save carries the same values after the debounce. Wait on the turn: the EXP was already
  // saved at the catch.
  type SavedShop = { money?: number; progress?: FishingProgress };
  await expect
    .poll(
      async () => {
        try {
          const save = JSON.parse(await readFile(shopFile(user), "utf8")) as SavedShop;
          return save.progress?.fishingSessions;
        } catch {
          return undefined;
        }
      },
      { timeout: 10_000 },
    )
    .toBe(2);
  const saved = JSON.parse(await readFile(shopFile(user), "utf8")) as SavedShop;
  expect(saved.money).toBe(48);
  expect(saved.progress).toEqual({
    xp: 15,
    shopShifts: 0,
    restaurantShifts: 0,
    fishingSessions: 2,
    harvests: 0,
    earnedMoney: 8,
  });
});

// ------------------------------------------------- T112: Nàng tiên cá (VIP mermaid, beat-matching duet)

const MERMAID_ID = "nang_tien_ca";

test("T112 T1: beat-matching the mermaid lands her and her price goes into the wallet", async ({ page }) => {
  test.setTimeout(90_000);
  await joinAsHost(page, uniqueUser());
  await enterPond(page);
  await send(page, "start_fishing");
  await expect.poll(async () => (await snap(page)).fishPhase).toBe("fishing");
  await expect.poll(async () => (await snap(page)).fishSize).toBe(FISH_COUNT);

  // 1. Summon the mermaid under the hook line: she is in the pond on top of the random fish.
  await send(page, "debug_spawn_mermaid");
  await expect.poll(async () => (await snap(page)).fishSize).toBe(FISH_COUNT + 1);
  expect((await snap(page)).fish.some((f) => f.species === MERMAID_ID)).toBe(true);

  // 2. Cast straight down: she takes the hook and the duet starts (the reel bar is replaced).
  await send(page, "cast");
  await expect.poll(async () => (await snap(page)).me.hookState, { timeout: 10_000 }).toBe("reel");
  await expect.poll(async () => (await snap(page)).me.duetActive).toBe(true);
  await expect(page.locator("#fishing-duet")).toBeVisible();

  // 3. Four presses: FISH_TEST is the easy duet, every press is a hit on the next beat.
  for (let i = 1; i <= 4; i++) {
    await send(page, "reel", { holding: true });
    await send(page, "reel", { holding: false });
    await expect.poll(async () => (await snap(page)).me.duetBeat, { timeout: 10_000 }).toBeGreaterThanOrEqual(i);
  }

  // 4. Four hits: she is landed, sold into the catcher's wallet and gone from the pond.
  await expect.poll(async () => (await snap(page)).me.fishCaught, { timeout: 10_000 }).toBe(1);
  const after = await snap(page);
  expect(after.me.duetHits).toBe(4);
  expect(after.me.money).toBe(getFish(MERMAID_ID)!.price);
  expect(after.me.lastCatch).toBe(MERMAID_ID);
  expect(after.me.hookState).toBe("");
  expect(after.fishSize).toBe(FISH_COUNT);
  expect(after.fish.some((f) => f.species === MERMAID_ID)).toBe(false);
  await expect(page.locator("#fishing-toast")).toContainText("Nàng tiên cá");
});

test("T112 T2: letting her go without a beat press ends the duet with no catch and no money", async ({ page }) => {
  test.setTimeout(90_000);
  await joinAsHost(page, uniqueUser());
  await enterPond(page);
  await send(page, "start_fishing");
  await expect.poll(async () => (await snap(page)).fishPhase).toBe("fishing");
  await expect.poll(async () => (await snap(page)).fishSize).toBe(FISH_COUNT);
  // Real judging for this session: beats are timed, so silence counts as misses.
  await send(page, "debug_reel_mode", { real: true });

  await send(page, "debug_spawn_mermaid");
  await expect.poll(async () => (await snap(page)).fishSize).toBe(FISH_COUNT + 1);
  const escapeBefore = (await snap(page)).me.escapeSeq;

  // 1. She bites and the duet is running.
  await send(page, "cast");
  await expect.poll(async () => (await snap(page)).me.hookState, { timeout: 10_000 }).toBe("reel");
  expect((await snap(page)).me.duetActive).toBe(true);

  // 2. No presses: the beats are missed until she gets away.
  await expect.poll(async () => (await snap(page)).me.hookState, { timeout: 10_000 }).toBe("");
  const after = await snap(page);
  expect(after.me.escapeSeq).toBe(escapeBefore + 1);
  expect(after.me.fishCaught).toBe(0);
  expect(after.me.money).toBe(0);
  expect(after.fish.some((f) => f.species === MERMAID_ID)).toBe(false);
  expect(after.me.duetActive).toBe(false);
});

test("T112 T3: the mermaid has both sprites and a VIP guide row, and is not in the random pond", async ({ page }) => {
  await joinAsHost(page, uniqueUser());
  await enterPond(page);
  await send(page, "start_fishing");
  await expect.poll(async () => (await snap(page)).fishPhase, { timeout: 10_000 }).toBe("fishing");

  // 1. Both PNGs load (static icon and the 4-frame swim strip).
  for (const file of [`${MERMAID_ID}.png`, `${MERMAID_ID}_swim.png`]) {
    const res = await page.request.get(new URL(`assets/fish/${file}`, page.url()).href);
    expect(res.status(), `${file} status`).toBe(200);
    expect(res.headers()["content-type"], `${file} content-type`).toContain("image/png");
  }

  // 2. She does not appear on her own: the pond has only the random fish.
  const state = await snap(page);
  expect(state.fishSize).toBe(FISH_COUNT);
  expect(state.fish.filter((f) => f.species === MERMAID_ID)).toEqual([]);

  // 3. The sổ cá has her row with its icon, under the VIP tier heading.
  const row = page.locator(`#fish-guide .fish-guide-row[data-fish="${MERMAID_ID}"]`);
  await expect(row).toHaveCount(1);
  await expect(row.locator("img.fish-guide-icon")).toHaveCount(1);
  const tierTitle = await row.evaluate((node) => {
    let n: Element | null = node.previousElementSibling;
    while (n && !n.classList.contains("fish-guide-tier")) n = n.previousElementSibling;
    return n?.textContent ?? "";
  });
  expect(tierTitle).toContain("VIP");
});

// ------------------------------------------------- T114: Chàng tiên cá (second VIP, same mechanics)

const MERMAN_ID = "chang_tien_ca";

test("T114 T1: beat-matching the merman lands him and his price goes into the wallet", async ({ page }) => {
  test.setTimeout(90_000);
  await joinAsHost(page, uniqueUser());
  await enterPond(page);
  await send(page, "start_fishing");
  await expect.poll(async () => (await snap(page)).fishPhase).toBe("fishing");
  await expect.poll(async () => (await snap(page)).fishSize).toBe(FISH_COUNT);

  // 1. Summon the merman: he is the only VIP in the pond.
  await send(page, "debug_spawn_mermaid", { species: MERMAN_ID });
  await expect.poll(async () => (await snap(page)).fishSize).toBe(FISH_COUNT + 1);
  const spawned = await snap(page);
  expect(spawned.fish.some((f) => f.species === MERMAN_ID)).toBe(true);
  expect(spawned.fish.some((f) => f.species === MERMAID_ID)).toBe(false);

  // 2. Cast straight down: he takes the hook and the duet starts.
  await send(page, "cast");
  await expect.poll(async () => (await snap(page)).me.hookState, { timeout: 10_000 }).toBe("reel");
  await expect.poll(async () => (await snap(page)).me.duetActive).toBe(true);
  await expect(page.locator("#fishing-duet")).toBeVisible();

  // 3. Four presses: the easy duet counts every press as a hit.
  for (let i = 1; i <= 4; i++) {
    await send(page, "reel", { holding: true });
    await send(page, "reel", { holding: false });
    await expect.poll(async () => (await snap(page)).me.duetBeat, { timeout: 10_000 }).toBeGreaterThanOrEqual(i);
  }

  // 4. Landed, sold at his price, gone from the pond.
  await expect.poll(async () => (await snap(page)).me.fishCaught, { timeout: 10_000 }).toBe(1);
  const after = await snap(page);
  expect(after.me.duetHits).toBe(4);
  expect(after.me.money).toBe(getFish(MERMAN_ID)!.price);
  expect(after.me.lastCatch).toBe(MERMAN_ID);
  expect(after.fishSize).toBe(FISH_COUNT);
  await expect(page.locator("#fishing-toast")).toContainText("Chàng tiên cá");
});

test("T114 T2: the merman has both sprites and a VIP guide row, is not random, and only one VIP at a time", async ({ page }) => {
  test.setTimeout(60_000);
  await joinAsHost(page, uniqueUser());
  await enterPond(page);
  await send(page, "start_fishing");
  await expect.poll(async () => (await snap(page)).fishPhase, { timeout: 10_000 }).toBe("fishing");

  // 1. Both PNGs load.
  for (const file of [`${MERMAN_ID}.png`, `${MERMAN_ID}_swim.png`]) {
    const res = await page.request.get(new URL(`assets/fish/${file}`, page.url()).href);
    expect(res.status(), `${file} status`).toBe(200);
    expect(res.headers()["content-type"], `${file} content-type`).toContain("image/png");
  }

  // 2. No VIP at the start.
  const state = await snap(page);
  expect(state.fishSize).toBe(FISH_COUNT);
  expect(state.fish.filter((f) => getFish(f.species)?.vip)).toEqual([]);

  // 3. The sổ cá has his row with an icon, under the VIP tier heading.
  const row = page.locator(`#fish-guide .fish-guide-row[data-fish="${MERMAN_ID}"]`);
  await expect(row).toHaveCount(1);
  await expect(row.locator("img.fish-guide-icon")).toHaveCount(1);
  const tierTitle = await row.evaluate((node) => {
    let n: Element | null = node.previousElementSibling;
    while (n && !n.classList.contains("fish-guide-tier")) n = n.previousElementSibling;
    return n?.textContent ?? "";
  });
  expect(tierTitle).toContain("VIP");

  // 4. Only one VIP at a time: the mermaid summoned after the merman is ignored.
  await send(page, "debug_spawn_mermaid", { species: MERMAN_ID });
  await send(page, "debug_spawn_mermaid");
  await expect.poll(async () => (await snap(page)).fishSize).toBe(FISH_COUNT + 1);
  await page.waitForTimeout(500);
  const after = await snap(page);
  expect(after.fishSize).toBe(FISH_COUNT + 1);
  expect(after.fish.filter((f) => getFish(f.species)?.vip).map((f) => f.species)).toEqual([MERMAN_ID]);
});

// ------------------------------------------------- T127: smooth reel bar, fewer clock patches

test("T127 T1: the reel marker moves every frame, not 10 times a second", async ({ page }) => {
  test.setTimeout(90_000);
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));
  await joinAsHost(page, uniqueUser());
  await enterPond(page);
  await send(page, "start_fishing");
  await expect.poll(async () => (await snap(page)).fishPhase).toBe("fishing");
  await send(page, "debug_reel_mode", { real: true });

  await castUntilBite(page);
  await expect.poll(async () => (await snap(page)).me.hookState, { timeout: 10_000 }).toBe("reel");
  await expect(page.locator("#fishing-reel")).toBeVisible();

  const track = page.locator(".reel-track");
  const marker = page.locator("#reel-marker");
  const box = await track.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  const centerX = box.x + box.width / 2;
  const centerY = box.y + box.height / 2;

  let pressed = false;
  try {
    await page.mouse.move(centerX, centerY);
    await page.mouse.down();
    pressed = true;

    // Count the style changes of the marker over 700 ms while the pointer is held.
    await page.evaluate(() => {
      const w = window as unknown as { __markerChanges?: number; __markerObs?: MutationObserver };
      const node = document.getElementById("reel-marker");
      if (!node) throw new Error("#reel-marker missing");
      w.__markerChanges = 0;
      w.__markerObs?.disconnect();
      w.__markerObs = new MutationObserver(() => {
        w.__markerChanges = (w.__markerChanges ?? 0) + 1;
      });
      w.__markerObs.observe(node, { attributes: true, attributeFilter: ["style"] });
    });
    await page.waitForTimeout(700);
    const changes = await page.evaluate(() => {
      const w = window as unknown as { __markerChanges?: number; __markerObs?: MutationObserver };
      w.__markerObs?.disconnect();
      return w.__markerChanges ?? 0;
    });
    expect(changes).toBeGreaterThanOrEqual(12);
    expect(pageErrors).toEqual([]);
  } finally {
    if (pressed) await page.mouse.up();
  }
});

test("T127 T2: the quiet pond sends few state patches and the session clock is whole seconds", async ({ page }) => {
  test.setTimeout(90_000);
  await joinAsHost(page, uniqueUser());
  await enterPond(page);
  await send(page, "start_fishing");
  await expect.poll(async () => (await snap(page)).fishPhase).toBe("fishing");

  const first = await snap(page);
  await page.waitForTimeout(1_500);
  const second = await snap(page);
  expect(Number.isInteger(first.fishTimeLeft)).toBe(true);
  expect(Number.isInteger(second.fishTimeLeft)).toBe(true);
  expect(second.fishTimeLeft).toBeLessThan(first.fishTimeLeft);

  // Count the state patches the server sends in 3 s while nobody casts or moves.
  await page.evaluate(() => {
    const g = (window as unknown as { __GAME__: { room: { onStateChange: { (cb: () => void): unknown; remove(cb: () => void): void } } } }).__GAME__;
    const w = window as unknown as { __patches?: number; __countPatch?: () => void };
    w.__patches = 0;
    w.__countPatch = () => {
      w.__patches = (w.__patches ?? 0) + 1;
    };
    g.room.onStateChange(w.__countPatch);
  });
  await page.waitForTimeout(3_000);
  const patches = await page.evaluate(() => {
    const g = (window as unknown as { __GAME__: { room: { onStateChange: { remove(cb: () => void): void } } } }).__GAME__;
    const w = window as unknown as { __patches?: number; __countPatch?: () => void };
    if (w.__countPatch) g.room.onStateChange.remove(w.__countPatch);
    return w.__patches ?? 0;
  });
  expect(patches).toBeLessThanOrEqual(50);
});

// ------------------------------------------------- Pond art: swim frames, rods per level, guide icons, missing pictures

test("Pond art T1: every fish plays its own swim strip, the mermaid keeps hers", async ({ page }) => {
  await joinAsHost(page, uniqueUser());
  await enterPond(page);
  await send(page, "start_fishing");
  await expect.poll(async () => (await snap(page)).fishPhase).toBe("fishing");
  await send(page, "debug_spawn_mermaid");
  // The test pond only holds Cá rô: add one fish of every other species.
  const others = FISH.filter((f) => !f.vip && f.id !== "ca_ro").map((f) => f.id);
  for (const species of others) await send(page, "debug_spawn_mermaid", { species });
  const total = FISH_COUNT + 1 + others.length;
  await expect.poll(async () => (await snap(page)).fishSize).toBe(total);

  // The strips may still be loading: wait until every fish is drawn from its own one.
  await expect
    .poll(async () => (await pondRender(page))?.fish.filter((f) => f.texture === `fish_${f.species}_swim`).length ?? 0, {
      timeout: 20_000,
    })
    .toBe(total);

  // Collect the frames each fish shows for 3 s.
  const seen = await page.evaluate(
    () =>
      new Promise<{ species: string; frames: number[] }[]>((resolve) => {
        const g = (window as unknown as { __GAME__: { pondRender(): PondRender | null } }).__GAME__;
        const byId = new Map<string, { species: string; frames: Set<number> }>();
        const end = performance.now() + 3_000;
        const tick = () => {
          for (const f of g.pondRender()?.fish ?? []) {
            const entry = byId.get(f.id) ?? { species: f.species, frames: new Set<number>() };
            entry.frames.add(f.frame);
            byId.set(f.id, entry);
          }
          if (performance.now() < end) requestAnimationFrame(tick);
          else resolve([...byId.values()].map((e) => ({ species: e.species, frames: [...e.frames].sort() })));
        };
        tick();
      }),
  );
  const everyOrdinary = FISH.filter((f) => !f.vip).map((f) => f.id);
  expect([...new Set(seen.map((s) => s.species))].sort()).toEqual([...everyOrdinary, "nang_tien_ca"].sort());
  for (const { species, frames } of seen) {
    const count = getFish(species)?.vip ? 4 : 6;
    expect(frames.length, `${species} frames ${frames.join(",")}`).toBeGreaterThanOrEqual(3);
    expect(frames[0], `${species} first frame`).toBeGreaterThanOrEqual(0);
    expect(frames[frames.length - 1], `${species} last frame`).toBeLessThan(count);
  }
});

test("Pond art T2: the rod in hand changes with every level", async ({ page, request }) => {
  test.setTimeout(120_000);
  const user = uniqueUser();
  const put = await request.put(`${TEST_SERVER_URL}/admin/users/${encodeURIComponent(user)}/shop`, {
    headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
    data: { money: RODS.reduce((sum, r) => sum + r.price, 0), decorations: [] },
  });
  expect(put.status()).toBe(200);
  await joinAsHost(page, user);
  await enterPond(page);

  for (const { level } of RODS) {
    if (level > 1) {
      await send(page, "upgrade_rod");
      await expect.poll(async () => (await snap(page)).me.rodLevel).toBe(level);
    }
    // The test session is short (FISH_SECONDS=20): start a fresh one if it ran out.
    if ((await snap(page)).fishPhase !== "fishing") {
      await send(page, "start_fishing");
      await expect.poll(async () => (await snap(page)).fishPhase).toBe("fishing");
    }
    await warp(page, (HOOK_SAFE_LEFT + HOOK_SAFE_RIGHT) / 2, DOCK_CAST_Y);
    await send(page, "cast");
    // A fish may take the hook at once, so either pose of this level is right.
    await expect
      .poll(async () => (await pondRod(page))?.texture ?? "", { timeout: 10_000, intervals: [50] })
      .toMatch(new RegExp(`^rod_${level}(_bent)?$`));

    await send(page, "retract");
    await expect.poll(async () => (await snap(page)).me.hookState, { timeout: 10_000 }).not.toMatch(/^(drop|rise)$/);
    if ((await snap(page)).me.hookState === "reel") await quickCatch(page);
    await expect.poll(async () => (await snap(page)).me.hookState, { timeout: 10_000 }).toBe("");
  }
});

test("Pond art T3: the rod bends while a fish is on the line and is put away after the catch", async ({ page }) => {
  test.setTimeout(90_000);
  await joinAsHost(page, uniqueUser());
  await enterPond(page);
  await send(page, "start_fishing");
  await expect.poll(async () => (await snap(page)).fishPhase).toBe("fishing");

  // Nobody holds the reel, so the fish is gone after 3 s: on a slow machine that can be before the rod is read.
  // Then cast again; only a rod read while the fish was still on the line counts.
  let caught: RodRender | null = null;
  for (let attempt = 0; attempt < 6 && !caught; attempt++) {
    if ((await snap(page)).fishPhase !== "fishing") {
      await send(page, "start_fishing");
      await expect.poll(async () => (await snap(page)).fishPhase).toBe("fishing");
    }
    await castUntilBite(page);
    const seen = await pondRod(page);
    if ((await snap(page)).me.hookState === "reel") caught = seen;
  }
  expect(caught && { visible: caught.visible, texture: caught.texture, bent: caught.bent }).toEqual({
    visible: true,
    texture: "rod_1_bent",
    bent: true,
  });

  await quickCatch(page);
  await expect.poll(async () => (await pondRod(page))?.visible ?? false).toBe(false);
});

for (const [index, { name, blocked }] of [
  { name: "the background", blocked: /\/assets\/pond\/background\.png/ },
  { name: "every pond, fish and rod picture", blocked: /\/assets\/(pond|fish|rod)\// },
].entries()) {
  test(`Pond art T${4 + index}: a fish can still be landed when ${name} cannot load`, async ({ page }) => {
    test.setTimeout(90_000);
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));
    let refused = 0;
    await page.route(blocked, (route) => {
      refused++;
      return route.abort();
    });

    await joinAsHost(page, uniqueUser());
    await enterPond(page);
    await expect.poll(() => refused, { timeout: 20_000 }).toBeGreaterThan(0);
    await send(page, "start_fishing");
    await expect.poll(async () => (await snap(page)).fishPhase).toBe("fishing");

    await castUntilBite(page);
    await send(page, "reel", { holding: true });
    await expect.poll(async () => (await snap(page)).me.fishCaught, { timeout: 20_000 }).toBe(1);
    await send(page, "reel", { holding: false });
    expect(pageErrors).toEqual([]);
  });
}

for (const [index, viewport] of [
  { width: 1280, height: 800 },
  { width: 740, height: 360 },
].entries()) {
  test(`Pond art T${6 + index}: the guide's pictures load undistorted and its rows fit (${viewport.width}x${viewport.height})`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize(viewport);
    const user = uniqueUser();
    // Every species caught many times: the widest rows the guide can show.
    const put = await request.put(`${TEST_SERVER_URL}/admin/users/${encodeURIComponent(user)}/shop`, {
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
      data: { money: 0, decorations: [], caught: Object.fromEntries(FISH.map((f) => [f.id, 88])) },
    });
    expect(put.status()).toBe(200);
    await joinAsHost(page, user);
    await enterPond(page);
    await expect(page.locator('#fish-guide [data-fish="ca_ro"] .fish-guide-count')).toHaveText("×88");

    const icons = page.locator("#fish-guide img.fish-guide-icon");
    await expect
      .poll(() => icons.evaluateAll((all) => all.filter((n) => (n as HTMLImageElement).naturalWidth > 0).length))
      .toBe(FISH.length);
    const rows = await page.locator("#fish-guide [data-fish]").evaluateAll((all) =>
      all.map((row) => {
        const icon = row.querySelector("img") as HTMLImageElement;
        const box = icon.getBoundingClientRect();
        return {
          id: (row as HTMLElement).dataset.fish,
          iconWidth: box.width,
          iconHeight: box.height,
          fit: getComputedStyle(icon).objectFit,
          overflow: row.scrollWidth - row.clientWidth,
          height: row.getBoundingClientRect().height,
        };
      }),
    );
    for (const row of rows) {
      expect(row.iconHeight, `${row.id} icon height`).toBe(32);
      expect(row.iconWidth, `${row.id} icon width`).toBe(viewport.width === 1280 ? 48 : 32);
      expect(row.fit, `${row.id} object-fit`).toBe("scale-down");
      expect(row.overflow, `${row.id} overflow`).toBeLessThanOrEqual(0);
      expect(row.height, `${row.id} row height`).toBeLessThanOrEqual(56);
    }
    const guide = await page.locator("#fish-guide").evaluate((n) => n.scrollWidth - n.clientWidth);
    expect(guide, "guide overflows sideways").toBeLessThanOrEqual(0);
    await page.locator(".side-panel").screenshot({ path: `.agents/screenshots/fish-guide-${viewport.width}.png` });
    await page.locator('#fish-guide [data-fish="chang_tien_ca"]').evaluate((n) => n.scrollIntoView({ block: "end" }));
    await page.locator(".side-panel").screenshot({ path: `.agents/screenshots/fish-guide-${viewport.width}-end.png` });
  });
}

test("Pond art T8: each player sees the other's rod level, also after an upgrade", async ({ browser, request }) => {
  test.setTimeout(120_000);
  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    const guestName = uniqueUser();
    const put = await request.put(`${TEST_SERVER_URL}/admin/users/${encodeURIComponent(guestName)}/shop`, {
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
      data: { money: RODS[1].price + RODS[2].price, decorations: [] },
    });
    expect(put.status()).toBe(200);
    await twoAtThePond(host, guest, uniqueUser(), guestName);
    const hostId = await sessionIdOf(host);
    const guestId = await sessionIdOf(guest);

    /** `angler` casts; `watcher` must see their rod of this level (straight, or bent if a fish bites at once). */
    const castSeenBy = async (watcher: Page, angler: Page, anglerId: string, level: number) => {
      if ((await snap(angler)).fishPhase !== "fishing") {
        await send(angler, "start_fishing");
        await expect.poll(async () => (await snap(angler)).fishPhase).toBe("fishing");
      }
      await warp(angler, (HOOK_SAFE_LEFT + HOOK_SAFE_RIGHT) / 2, DOCK_CAST_Y);
      await send(angler, "cast");
      await expect
        .poll(async () => (await pondRod(watcher, anglerId))?.texture ?? "", { timeout: 10_000, intervals: [50] })
        .toMatch(new RegExp(`^rod_${level}(_bent)?$`));
      expect((await pondRod(watcher, anglerId))?.lineColor).toBe(RODS[level - 1].lineColor);
      await send(angler, "retract");
      await expect.poll(async () => (await snap(angler)).me.hookState, { timeout: 10_000 }).not.toMatch(/^(drop|rise)$/);
      if ((await snap(angler)).me.hookState === "reel") await quickCatch(angler);
      await expect.poll(async () => (await snap(angler)).me.hookState, { timeout: 10_000 }).toBe("");
    };

    await castSeenBy(guest, host, hostId, 1);
    for (const level of [2, 3]) {
      await send(guest, "upgrade_rod");
      await expect.poll(async () => (await snap(guest)).me.rodLevel).toBe(level);
      await castSeenBy(host, guest, guestId, level);
    }
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("Hook T1: a fish that shakes the hook off dodges with a Hụt! that both players see", async ({ browser }) => {
  test.setTimeout(120_000);
  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    await twoAtThePond(host, guest, uniqueUser(), uniqueUser());
    await send(host, "debug_reel_mode", { real: false, miss: true });
    await send(host, "start_fishing");
    await expect.poll(async () => (await snap(guest)).fishPhase, { timeout: 10_000 }).toBe("fishing");
    // Remember on each page whether any fish was drawn dodging: it only lasts 0.7 s.
    for (const page of [host, guest]) {
      await page.evaluate(() => {
        const w = window as unknown as { __GAME__: { pondRender(): PondRender | null }; __dodged?: boolean };
        const tick = () => {
          if (w.__GAME__.pondRender()?.fish.some((f) => f.dodging)) w.__dodged = true;
          requestAnimationFrame(tick);
        };
        tick();
      });
    }

    for (let attempt = 0; attempt < 8 && ((await pondRender(host))?.missFx ?? 0) === 0; attempt++) {
      const state = await snap(host);
      if (state.fishPhase !== "fishing") {
        await send(host, "start_fishing");
        await expect.poll(async () => (await snap(host)).fishPhase).toBe("fishing");
      }
      const x = aimAt((await snap(host)).fish);
      if (x !== undefined) await warp(host, x, DOCK_CAST_Y);
      await send(host, "cast");
      await expect.poll(async () => (await snap(host)).me.hookState).not.toBe("");
      await expect.poll(async () => (await snap(host)).me.hookState, { timeout: 15_000 }).toBe("");
    }
    for (const page of [host, guest]) {
      await expect.poll(async () => (await pondRender(page))?.missFx ?? 0).toBeGreaterThan(0);
      await expect.poll(() => page.evaluate(() => (window as unknown as { __dodged?: boolean }).__dodged === true)).toBe(true);
      expect((await pondRender(page))?.biteFx).toBe(0);
    }
    expect((await snap(host)).me.fishCaught).toBe(0);
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("Hook T2: a caught fish glides until its mouth is on the hook, without a jump", async ({ page }) => {
  test.setTimeout(90_000);
  await joinAsHost(page, uniqueUser());
  await enterPond(page);
  await send(page, "start_fishing");
  await expect.poll(async () => (await snap(page)).fishPhase).toBe("fishing");

  // Record the caught fish frame by frame, from the frame before the bite to 1 s after it.
  const recording = page.evaluate(
    () =>
      new Promise<{ t: number; x: number; y: number; gap: number }[]>((resolve) => {
        const g = (
          window as unknown as {
            __GAME__: {
              room: { sessionId: string };
              state: {
                players: { get(id: string): { hookState: string; hookX: number; hookY: number } };
                fish: { forEach(cb: (f: { id: string; hooked: boolean }) => void): void };
              };
              pondRender(): PondRender | null;
            };
          }
        ).__GAME__;
        let before: { t: number; fish: FishRender[] } | undefined;
        let id = "";
        const out: { t: number; x: number; y: number; gap: number }[] = [];
        const tick = (t: number) => {
          const me = g.state.players.get(g.room.sessionId);
          const fish = g.pondRender()?.fish ?? [];
          if (!id) {
            g.state.fish.forEach((f) => {
              if (f.hooked) id = f.id;
            });
            const last = before?.fish.find((f) => f.id === id);
            if (before && last) out.push({ t: before.t, x: last.x, y: last.y, gap: Infinity });
            before = { t, fish };
          }
          const now = fish.find((f) => f.id === id);
          if (now?.mouth && me.hookState === "reel") {
            out.push({ t, x: now.x, y: now.y, gap: Math.hypot(now.mouth.x - me.hookX, now.mouth.y - me.hookY) });
          }
          if (id && (me.hookState !== "reel" || t - out[0].t > 1_000)) return resolve(out);
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
  );
  await castUntilBite(page);
  const frames = await recording;

  expect(frames.length).toBeGreaterThan(5);
  for (let i = 1; i < frames.length; i++) {
    const [a, b] = [frames[i - 1], frames[i]];
    const moved = Math.hypot(b.x - a.x, b.y - a.y);
    expect(moved, `frame ${i} moved ${moved.toFixed(1)} px in ${(b.t - a.t).toFixed(0)} ms`).toBeLessThanOrEqual(
      12 + 0.4 * (b.t - a.t),
    );
  }
  expect(frames[frames.length - 1].gap, "mouth to hook").toBeLessThanOrEqual(2);
});
