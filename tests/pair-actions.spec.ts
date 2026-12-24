import { expect, test, type Browser, type Page } from "@playwright/test";
import { POND_ENTER_ZONE, POND_ENTRY_SPAWN, POND_YARD_SPAWN } from "@boba/shared";

/**
 * Actions that used to leave players stuck (two players: host = bat_girl, guest = potion_boy):
 * - T1: carried through the pond's gate during a fishing session, the put-down button is there and works; no cast meanwhile.
 * - T2: a shift refused because of a fishing session doesn't lock the start button; starting a shift wakes a sleeper.
 * - T3: a sleeper at the pond when a session starts can't cast but can wake up; actions that would be refused are hidden.
 * - T4: casting stops a dance or a tantrum that was going on when the session started, for both players' screens.
 */

type P = { x: number; y: number; hookState: string; carrying: string; carriedBy: string; sleeping: boolean; hugWith: string; dancing: boolean; tantrum: boolean };
type Hook = {
  room: { roomId: string; sessionId: string };
  state: { phase: string; fishPhase: string; players: Map<string, P> };
  send(type: string, payload?: unknown): void;
  canvasUi?(): { toast: { text: string } };
};
type TestWindow = { __GAME__?: Hook };

/** Usernames are at most 16 characters (USERNAME_MAX). */
const uniqueUser = (tag: string) => `${tag}${Math.random().toString(36).slice(2, 10)}`;

const send = (page: Page, type: string, payload?: unknown) =>
  page.evaluate(([t, p]) => (window as TestWindow).__GAME__!.send(t as string, p), [type, payload] as const);
const me = (page: Page) =>
  page.evaluate(() => {
    const g = (window as TestWindow).__GAME__!;
    const p = g.state.players.get(g.room.sessionId)!;
    return {
      x: p.x, y: p.y, hook: p.hookState, carrying: !!p.carrying, carried: !!p.carriedBy, sleeping: p.sleeping, hugging: !!p.hugWith,
      phase: g.state.phase, fishPhase: g.state.fishPhase, toast: g.canvasUi!().toast.text,
    };
  });

async function join(page: Page, url: string, name: string, gender: "female" | "male", character: string) {
  await page.goto(url);
  await page.locator("#username-input").fill(name);
  await page.locator("#name-form button[type=submit]").click();
  await page.locator("#character-step").waitFor();
  await page.locator(`.gender-tab[data-gender="${gender}"]`).click();
  await page.locator("#char-picker .char-option", { hasText: character }).click();
  await page.locator("#confirm-character-btn").click();
  if (!url.includes("room=")) await page.locator("#create-btn").click();
  await page.waitForFunction(() => !!(window as TestWindow).__GAME__?.canvasUi?.());
}

async function withPair(browser: Browser, body: (host: Page, guest: Page) => Promise<void>) {
  const contexts = [await browser.newContext(), await browser.newContext()];
  try {
    const [host, guest] = [await contexts[0].newPage(), await contexts[1].newPage()];
    await join(host, "/?test=1", uniqueUser("pah"), "female", "Cô bé dơi");
    const roomId = await host.evaluate(() => (window as TestWindow).__GAME__!.room.roomId);
    await join(guest, `/?test=1&room=${encodeURIComponent(roomId)}`, uniqueUser("pag"), "male", "Cậu bé pha thuốc");
    await expect.poll(() => host.evaluate(() => (window as TestWindow).__GAME__!.state.players.size)).toBe(2);
    await body(host, guest);
  } finally {
    for (const context of contexts) await context.close();
  }
}

const MAT = { x: (POND_ENTER_ZONE.left + POND_ENTER_ZONE.right) / 2, y: (POND_ENTER_ZONE.top + POND_ENTER_ZONE.bottom) / 2 };

/** Both in the yard next to the pond's gate, off its mat and within each other's reach. */
async function standOutside(host: Page, guest: Page) {
  await send(host, "debug_warp", POND_YARD_SPAWN);
  await send(guest, "debug_warp", { x: POND_YARD_SPAWN.x + 40, y: POND_YARD_SPAWN.y });
  for (const page of [host, guest]) await expect.poll(async () => (await me(page)).y).toBe(POND_YARD_SPAWN.y);
}

test("T1: carried into the pond during a session, the other player can still be put down", async ({ browser }) => {
  await withPair(browser, async (host, guest) => {
    await send(host, "start_fishing");
    await expect.poll(async () => (await me(host)).fishPhase).toBe("fishing");
    await standOutside(host, guest);
    await send(host, "carry");
    await expect.poll(async () => (await me(host)).carrying).toBe(true);
    await send(host, "debug_warp", MAT); // stepping on the mat goes through the gate
    await expect.poll(async () => (await me(guest)).x).toBe(POND_ENTRY_SPAWN.x);
    expect((await me(host)).fishPhase).toBe("fishing");

    await expect(host.locator("#carry-btn")).toHaveText("⬇ Thả xuống");
    await expect(guest.locator("#carry-btn")).toHaveText("⬇ Xuống");
    for (const page of [host, guest]) {
      await expect(page.locator("#carry-btn")).toBeVisible();
      await expect(page.locator("#dance-btn")).toBeHidden();
      await send(page, "cast");
      await expect.poll(async () => (await me(page)).toast).toContain("mới câu được");
      expect((await me(page)).hook).toBe("");
    }
    await host.locator("#carry-btn").click();
    for (const page of [host, guest]) await expect.poll(async () => (await me(page)).carrying || (await me(page)).carried).toBe(false);
    expect((await me(host)).fishPhase).toBe("fishing");
    await expect(host.locator("#carry-btn")).toBeHidden(); // nothing new starts there during the session
    await send(guest, "cast");
    await expect.poll(async () => (await me(guest)).hook).not.toBe("");
  });
});

test("T2: a refused shift start stays clickable, and starting the shift wakes a sleeper", async ({ browser }) => {
  await withPair(browser, async (host, guest) => {
    await send(guest, "start_fishing");
    await expect.poll(async () => (await me(host)).fishPhase).toBe("fishing");
    const start = host.locator("#shift-overlay .venue-pick").first();
    await start.click();
    await expect.poll(async () => (await me(host)).toast).toContain("Đang câu cá");
    await expect(start).toBeEnabled();
    expect((await me(host)).phase).not.toBe("playing");
    await expect.poll(async () => (await me(host)).fishPhase, { timeout: 30_000 }).toBe("ended");

    await send(guest, "sleep");
    await expect.poll(async () => (await me(guest)).sleeping).toBe(true);
    await expect(start).toBeEnabled();
    await start.click();
    await expect.poll(async () => (await me(host)).phase).toBe("playing");
    await expect.poll(async () => (await me(guest)).sleeping).toBe(false);
  });
});

test("T3: a sleeper at the pond can wake up during a session, and refused actions are hidden", async ({ browser }) => {
  await withPair(browser, async (host, guest) => {
    await send(guest, "debug_warp", POND_ENTRY_SPAWN);
    await expect.poll(async () => (await me(guest)).x).toBe(POND_ENTRY_SPAWN.x);
    await send(guest, "sleep");
    await expect.poll(async () => (await me(guest)).sleeping).toBe(true);
    await send(host, "start_fishing");
    await expect.poll(async () => (await me(guest)).fishPhase).toBe("fishing");
    await send(guest, "cast");
    await expect.poll(async () => (await me(guest)).toast).toContain("Đang ngủ");
    expect((await me(guest)).hook).toBe("");
    await expect(guest.locator("#sleep-btn")).toHaveText("⏹ Thức dậy");
    await guest.locator("#sleep-btn").click();
    await expect.poll(async () => (await me(guest)).sleeping).toBe(false);
    await expect(guest.locator("#sleep-btn")).toBeHidden();

    // In the yard, hugging: only the hug's own button is left.
    await standOutside(host, guest);
    await expect(host.locator("#dance-btn")).toBeVisible();
    await send(host, "hug");
    await expect.poll(async () => (await me(host)).hugging).toBe(true);
    await expect(host.locator("#hug-btn")).toHaveText("✋ Buông ra");
    for (const id of ["dance", "tantrum", "sleep", "carry", "cradle", "kiss"]) await expect(host.locator(`#${id}-btn`)).toBeHidden();
  });
});

test("T4: casting stops the dance and the tantrum", async ({ browser }) => {
  test.setTimeout(120_000); // two fishing sessions
  await withPair(browser, async (host, guest) => {
    // Starting a session stops the starter's own emote, so it is the other player who is still at it.
    for (const [emote, doer, starter] of [
      ["dance", host, guest],
      ["tantrum", guest, host],
    ] as const) {
      const id = await doer.evaluate(() => (window as TestWindow).__GAME__!.room.sessionId);
      const emoting = (page: Page) =>
        page.evaluate((sid) => {
          const p = (window as TestWindow).__GAME__!.state.players.get(sid)!;
          return [p.dancing && "dance", p.tantrum && "tantrum"].filter(Boolean);
        }, id);
      await send(doer, "debug_warp", POND_ENTRY_SPAWN);
      await expect.poll(async () => (await me(doer)).x).toBe(POND_ENTRY_SPAWN.x);
      await send(doer, emote);
      for (const page of [host, guest]) await expect.poll(() => emoting(page)).toEqual([emote]);
      await send(starter, "start_fishing");
      await expect.poll(async () => (await me(doer)).fishPhase).toBe("fishing");
      // The session alone doesn't stop it, and its button is still there to do so.
      const button = doer.locator(`#${emote}-btn`);
      await expect(button).toContainText("⏹");
      expect(await emoting(doer)).toEqual([emote]);

      await send(doer, "cast");
      await expect.poll(async () => (await me(doer)).hook).not.toBe("");
      for (const page of [host, guest]) await expect.poll(() => emoting(page)).toEqual([]);
      await expect(button).toBeHidden();
      await expect.poll(async () => (await me(doer)).fishPhase, { timeout: 30_000 }).toBe("ended");
    }
  });
});
