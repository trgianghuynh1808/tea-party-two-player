import { expect, test, type Page } from "@playwright/test";
import {
  DOCK,
  FARM_ENTRY_SPAWN,
  FARM_YARD_SPAWN,
  FISHING_EXP,
  HOOK_SPEED,
  PLAYER_RADIUS,
  SHIFT_EXP,
  SHOP_ENTRY_SPAWN,
  WATER,
  emptyFarmSave,
  getFarmCrop,
  getFish,
} from "@boba/shared";
import { joinAsHost, writeShopSave } from "./helpers";

/**
 * Another player's profile popup (task .agents/tasks/2026-12-06-task-129-lam-chuc-nang-khi-nguoi-choi-chon-vao-nh.md):
 * - T1: a real click on another player's sprite in the canvas opens their profile in the shared modal.
 * - T2: no profile opens while decorating, and never for the player's own sprite.
 * - EXP T1/T2: fishing EXP comes with the session's first fish, once per username. EXP T3: shift results with EXP and
 *   level-up, also in the garden (takes a real 4-minute shift). EXP T4: notices are green, refusals red.
 */

/** Usernames are at most 16 characters (USERNAME_MAX) and the shop save is keyed by the full name. */
const uniqueUser = (tag: string) => `${tag}${Math.random().toString(36).slice(2, 10)}`;

/**
 * Join an existing room as a guest. Like joinAsGuest in tests/sit-chair.spec.ts, but it waits for the
 * game predicate instead of `#lobby-main` alone: with ?room= the lobby can be hidden before the wait starts.
 */
async function joinAsGuest(page: Page, roomId: string, username: string): Promise<void> {
  await page.goto(`/?test=1&room=${encodeURIComponent(roomId)}`);
  await page.locator("#username-input").fill(username);
  await page.locator("#name-form button[type=submit]").click();
  await page.waitForFunction(
    () =>
      !!(window as { __GAME__?: unknown }).__GAME__ ||
      !!document.querySelector("#character-step:not([hidden])") ||
      !!document.querySelector("#lobby-main:not([hidden])"),
  );
  if (await page.locator("#character-step").isVisible()) {
    await page.locator("#confirm-character-btn").click();
  }
  await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
}

const send = (page: Page, type: string, payload?: unknown) =>
  page.evaluate(([t, p]) => (window as { __GAME__?: { send(type: string, payload?: unknown): void } }).__GAME__?.send(t, p), [type, payload] as const);

const playersSize = (page: Page) =>
  page.evaluate(() => (window as { __GAME__?: { state: { players: Map<string, unknown> } } }).__GAME__?.state.players.size ?? 0);

const sessionIdOf = (page: Page) =>
  page.evaluate(() => (window as { __GAME__?: { room: { sessionId: string } } }).__GAME__?.room.sessionId ?? "");

const screenPointOf = (page: Page, sessionId: string) =>
  page.evaluate(
    (id) => (window as { __GAME__?: { playerScreenPoint(s: string): { x: number; y: number } | null } }).__GAME__?.playerScreenPoint(id) ?? null,
    sessionId,
  );

/** Walk the page's own player to the right for a moment so the two sprites no longer overlap. */
async function walkRight(page: Page): Promise<void> {
  await page.keyboard.down("d");
  await page.waitForTimeout(600);
  await page.keyboard.up("d");
  await page.waitForTimeout(300);
}

test("T1: clicking another player's sprite opens their profile, and closing hides it", async ({ browser }) => {
  const hostName = uniqueUser("hostp");
  const guestName = uniqueUser("guestp");
  await writeShopSave(hostName, { version: 1, money: 200, decorations: [] });
  await writeShopSave(guestName, { version: 1, money: 40, decorations: [], progress: { xp: 45, shopShifts: 3 } });

  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    await joinAsHost(host, hostName);
    const roomId = await host.evaluate(() => (window as { __GAME__?: { room: { roomId: string } } }).__GAME__!.room.roomId);
    await joinAsGuest(guest, roomId, guestName);
    await expect.poll(() => playersSize(host)).toBe(2);
    await expect.poll(() => playersSize(guest)).toBe(2);

    // The shift card covers the sprites, and clicks on it no longer reach the canvas below.
    await host.locator("#shift-overlay .link-btn").click();

    // Separate the two sprites (they spawn on the same spot), then click the guest on the host's screen.
    await walkRight(guest);
    const guestId = await sessionIdOf(guest);
    await expect.poll(async () => (await screenPointOf(host, guestId)) !== null).toBe(true);
    const point = await screenPointOf(host, guestId);
    expect(point).not.toBeNull();
    await host.mouse.click(point!.x, point!.y);

    const modal = host.locator("#modal");
    await expect(modal).toBeVisible();
    await expect(host.locator("#modal-title")).toContainText(guestName);
    const popup = host.locator(".profile-popup.other");
    await expect(popup).toBeVisible();
    await expect(popup.locator(".profile-level")).toHaveText("Cấp 1");
    await expect(popup.locator(".profile-exp")).toHaveText("45 / 50 EXP · tổng 45 EXP");
    await expect(popup.locator(".profile-stats b").first()).toHaveText("3");
    await expect(popup.locator(".profile-money-list b")).toHaveText(["$40", "$0"]);
    await expect(popup.locator(".profile-name")).toHaveText(guestName);

    await host.locator("#modal-close").click();
    await expect(modal).toBeHidden();
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("T2: no profile opens while decorating or when clicking one's own sprite", async ({ browser }) => {
  const hostName = uniqueUser("hostq");
  const guestName = uniqueUser("guestq");
  await writeShopSave(hostName, { version: 1, money: 200, decorations: [] });
  await writeShopSave(guestName, { version: 1, money: 40, decorations: [] });

  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    await joinAsHost(host, hostName);
    const roomId = await host.evaluate(() => (window as { __GAME__?: { room: { roomId: string } } }).__GAME__!.room.roomId);
    await joinAsGuest(guest, roomId, guestName);
    await expect.poll(() => playersSize(host)).toBe(2);
    // Decorating is only open inside the shop: both players walk in, a little apart.
    await send(host, "debug_warp", SHOP_ENTRY_SPAWN);
    await send(guest, "debug_warp", { x: SHOP_ENTRY_SPAWN.x - 90, y: SHOP_ENTRY_SPAWN.y });
    await expect(host.locator("#build-btn")).toBeEnabled();
    const guestId = await sessionIdOf(guest);
    const hostId = await sessionIdOf(host);
    await expect.poll(async () => (await screenPointOf(host, guestId)) !== null).toBe(true);

    // Decorate mode on: clicking the guest must not open the profile.
    await host.locator("#build-btn").click();
    await expect(host.locator("#build-btn")).toHaveClass(/active/);
    const guestPoint = await screenPointOf(host, guestId);
    await host.mouse.click(guestPoint!.x, guestPoint!.y);
    await host.waitForTimeout(500);
    await expect(host.locator("#modal")).toBeHidden();

    // Decorate mode off: the same click opens the profile again, so the block was the mode, not the sprite.
    await host.locator("#build-btn").click();
    await expect(host.locator("#build-btn")).not.toHaveClass(/active/);
    const guestPointAgain = await screenPointOf(host, guestId);
    await host.mouse.click(guestPointAgain!.x, guestPointAgain!.y);
    await expect(host.locator("#modal")).toBeVisible();
    await host.locator("#modal-close").click();
    await expect(host.locator("#modal")).toBeHidden();

    // Clicking one's own sprite never opens a profile.
    const ownPoint = await screenPointOf(host, hostId);
    await host.mouse.click(ownPoint!.x, ownPoint!.y);
    await host.waitForTimeout(500);
    await expect(host.locator("#modal")).toBeHidden();
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

type FishTestHook = {
  room: { sessionId: string };
  state: {
    phase: string;
    fishPhase: string;
    fish: Map<string, { species: string; x: number; y: number; dir: number }>;
    players: Map<string, { xp: number; hookState: string; fishCaught: number }>;
  };
  canvasUi?(): { toast: { text: string; color: string } };
};

/** The local player's EXP and catch, and what the pond and the shift are doing. */
const status = (page: Page) =>
  page.evaluate(() => {
    const g = (window as unknown as { __GAME__: FishTestHook }).__GAME__;
    const me = g.state.players.get(g.room.sessionId)!;
    return {
      xp: me.xp,
      hook: me.hookState,
      caught: me.fishCaught,
      phase: g.state.phase,
      fishPhase: g.state.fishPhase,
      fish: [...g.state.fish.values()].map((f) => ({ species: f.species, x: f.x, y: f.y, dir: f.dir })),
    };
  });
const toastOf = (page: Page) => page.evaluate(() => (window as unknown as { __GAME__: FishTestHook }).__GAME__.canvasUi!().toast);
const sceneReady = (page: Page) => page.waitForFunction(() => !!(window as unknown as { __GAME__?: FishTestHook }).__GAME__?.canvasUi?.());

/** Cast where the soonest reachable fish will be and hold the reel until `total` fish are landed; false = the session ended first. */
async function fishUntil(page: Page, total: number): Promise<boolean> {
  const left = DOCK.left + PLAYER_RADIUS + 2;
  const right = DOCK.right - PLAYER_RADIUS - 2;
  await expect
    .poll(
      async () => {
        const s = await status(page);
        if (s.fishPhase !== "fishing" || s.caught >= total) return true;
        if (s.hook === "reel") await send(page, "reel", { holding: true });
        if (s.hook !== "") return false;
        const aims = s.fish
          .map((f) => {
            const fall = Math.max(0, (f.y - WATER.top) / HOOK_SPEED);
            return { fall, x: f.x + f.dir * (getFish(f.species)?.speed ?? 40) * fall };
          })
          .filter((a) => a.x >= left && a.x <= right)
          .sort((a, b) => a.fall - b.fall);
        if (aims[0]) {
          await send(page, "debug_warp", { x: aims[0].x, y: DOCK.top + 20 });
          await send(page, "cast");
        }
        return false;
      },
      { timeout: 25_000, intervals: [100] },
    )
    .toBe(true);
  await send(page, "reel", { holding: false });
  return (await status(page)).caught >= total;
}

test("EXP T1: the first fish gives +15 EXP at once, the next ones and the session's end give nothing more", async ({ page }) => {
  const user = uniqueUser("fexp");
  await writeShopSave(user, { version: 1, money: 0, decorations: [], progress: { xp: 40 } });
  await joinAsHost(page, user);
  await sceneReady(page);
  await send(page, "start_fishing");
  expect(await fishUntil(page, 1)).toBe(true);
  await expect.poll(async () => (await status(page)).xp).toBe(40 + FISHING_EXP);
  expect((await status(page)).fishPhase).toBe("fishing");
  await expect(page.locator("#fishing-toast")).toContainText(`+${FISHING_EXP} EXP`);
  // 40 + 15 passes the 50 EXP of level 1.
  await expect.poll(async () => (await toastOf(page)).text).toBe("🎉 Lên cấp 2!");
  expect(await fishUntil(page, 2)).toBe(true);
  expect((await status(page)).xp).toBe(40 + FISHING_EXP);
  await expect(page.locator("#fishing-summary")).toContainText(`+${FISHING_EXP} EXP`, { timeout: 30_000 });
  await page.waitForTimeout(500);
  expect((await status(page)).xp).toBe(40 + FISHING_EXP);
});

test("EXP T2: leaving and coming back in the same session keeps the catch and never gives the EXP twice", async ({ browser }) => {
  test.setTimeout(240_000);
  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    await joinAsHost(host, uniqueUser("hostf"));
    const guestName = uniqueUser("guestf");
    const roomId = await host.evaluate(() => (window as { __GAME__?: { room: { roomId: string } } }).__GAME__!.room.roomId);
    await joinAsGuest(guest, roomId, guestName);

    // The test server's sessions last 20 s: when one ends before the second fish, the same is played in a new one.
    let landedAgain = false;
    for (let attempt = 0; attempt < 5 && !landedAgain; attempt++) {
      const before = (await status(guest)).xp;
      await send(guest, "start_fishing");
      await expect.poll(async () => (await status(guest)).fishPhase).toBe("fishing");
      if (!(await fishUntil(guest, 1))) continue;
      await expect.poll(async () => (await status(guest)).xp).toBe(before + FISHING_EXP);

      await guest.locator("#leave-btn").click();
      await expect.poll(() => playersSize(host)).toBe(1);
      await guest.goto(`/?test=1&room=${encodeURIComponent(roomId)}`); // the name is remembered: straight back in
      await guest.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
      const back = await status(guest);
      expect(back).toMatchObject({ caught: 1, xp: before + FISHING_EXP });
      if (back.fishPhase === "fishing") {
        await send(guest, "start_fishing"); // walks to the pond, the session goes on
        landedAgain = await fishUntil(guest, 2);
      }
      await expect.poll(async () => (await status(guest)).fishPhase, { timeout: 25_000 }).toBe("ended");
      expect((await status(guest)).xp).toBe(before + FISHING_EXP);
    }
    expect(landedAgain).toBe(true);
    await expect(guest.locator("#fishing-summary")).toContainText(`+${FISHING_EXP} EXP`);
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("EXP T3: the shift results show +20 EXP and the level-up, also to a player in the garden, and stay closed", async ({ browser }) => {
  test.setTimeout(330_000); // a real shift: 4 minutes
  const hostName = uniqueUser("hosts");
  await writeShopSave(hostName, { version: 1, money: 0, decorations: [], progress: { xp: 45 } });
  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    await joinAsHost(host, hostName);
    const roomId = await host.evaluate(() => (window as { __GAME__?: { room: { roomId: string } } }).__GAME__!.room.roomId);
    await joinAsGuest(guest, roomId, uniqueUser("guests"));
    await sceneReady(host);
    await sceneReady(guest);
    await send(host, "start_shift", { venue: "shop" });
    await expect.poll(async () => (await status(guest)).phase).toBe("playing");
    await send(guest, "debug_warp", FARM_ENTRY_SPAWN);
    await expect(guest.locator("#farm-panel")).toBeVisible();
    await expect(guest.locator("#shift-overlay")).toBeHidden();
    await expect.poll(async () => (await status(host)).phase, { timeout: 270_000, intervals: [1000] }).toBe("ended");

    for (const page of [host, guest]) {
      const mine = page.locator("#shift-overlay .stats li", { hasText: "🫵 Bạn" });
      await expect(mine).toContainText(`+${SHIFT_EXP} EXP`);
    }
    await expect(host.locator("#shift-overlay .level-up")).toHaveText("🎉 Lên cấp 2!");
    await expect(guest.locator("#shift-overlay .level-up")).toHaveCount(0);
    expect((await toastOf(host)).text).toBe("🎉 Lên cấp 2!");
    expect((await status(host)).xp).toBe(45 + SHIFT_EXP);
    await expect(guest.locator("#farm-panel")).toBeVisible();
    await guest.screenshot({ path: ".agents/screenshots/t10-farm-results.png" });

    // Closed once, the card does not come back in the garden, also after a walk outside.
    await guest.locator("#shift-overlay .link-btn").click();
    await expect(guest.locator("#shift-overlay")).toBeHidden();
    await guest.waitForTimeout(1500);
    await expect(guest.locator("#shift-overlay")).toBeHidden();
    await send(guest, "debug_warp", FARM_YARD_SPAWN);
    await expect(guest.locator("#farm-panel")).toBeHidden();
    await expect(guest.locator("#shift-overlay .shift-card")).toHaveCount(0);
    await send(guest, "debug_warp", FARM_ENTRY_SPAWN);
    await expect(guest.locator("#farm-panel")).toBeVisible();
    await expect(guest.locator("#shift-overlay")).toBeHidden();
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("EXP T4: good news is green, refusals are red, and a new level is announced", async ({ page }) => {
  const user = uniqueUser("note");
  const now = Date.now();
  const farm = emptyFarmSave(now);
  for (const plot of farm.plots.slice(0, 2)) {
    plot.owned = true;
    plot.tilled = true;
    plot.crop = { species: "carrot", phase: "ripe", phaseEndsAt: now - 1000 };
  }
  const exp = getFarmCrop("carrot")!.exp;
  await writeShopSave(user, { version: 1, money: 0, decorations: [], farm, progress: { xp: 50 - 2 * exp } });
  await joinAsHost(page, user);
  await sceneReady(page);
  await send(page, "debug_warp", FARM_ENTRY_SPAWN);
  await expect(page.locator("#farm-panel")).toBeVisible();
  const msg = page.locator("#farm-msg");

  await send(page, "farm_action", { action: "harvest", plot: 0 });
  await expect(msg).toHaveText(`Thu hoạch Cà rốt: +${exp} EXP`);
  await expect(msg).toHaveClass("farm-msg ok");
  expect(await toastOf(page)).toMatchObject({ text: `Thu hoạch Cà rốt: +${exp} EXP`, color: "#2a9d8f" });

  await send(page, "farm_action", { action: "harvest", plot: 0 });
  await expect(msg).toHaveClass("farm-msg bad");
  expect(await toastOf(page)).toMatchObject({ color: "#e63946" });

  await send(page, "farm_action", { action: "harvest", plot: 1 });
  await expect.poll(() => toastOf(page)).toMatchObject({ text: "🎉 Lên cấp 2!", color: "#2a9d8f" });
  await send(page, "farm_action", { action: "sell_all" });
  await expect(msg).toContainText("Đã bán hết kho");
  await expect(msg).toHaveClass("farm-msg ok");
});
