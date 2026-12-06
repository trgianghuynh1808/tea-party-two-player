import { expect, test, type Page } from "@playwright/test";
import { joinAsHost } from "./helpers";

/**
 * Dance action for bat_girl and potion_boy (task .agents/tasks/2026-12-06-task-130-lam-cho-toi-hanh-dong-mua-cho-2-nhan-vat.md):
 * - T1: two players, the dance button shows for their own character, the dance is synced to the other player,
 *   and walking stops it.
 * - T2: a character without a dance sheet gets no button, and the server refuses a dance message from it.
 */

/** Usernames are at most 16 characters (USERNAME_MAX) and the shop save is keyed by the full name. */
const uniqueUser = (tag: string) => `${tag}${Math.random().toString(36).slice(2, 10)}`;

/** Pick a character in the first-time picker and confirm it (same flow as tests/character-picker.spec.ts). */
async function selectAndConfirm(page: Page, gender: "female" | "male", name: string): Promise<void> {
  await page.locator(`.gender-tab[data-gender="${gender}"]`).click();
  const option = page.locator("#char-picker .char-option", { hasText: name });
  await expect(option).toHaveCount(1);
  await option.click();
  await expect(option).toHaveAttribute("aria-checked", "true");
  await page.locator("#confirm-character-btn").click();
  await expect(page.locator("#character-step")).toBeHidden();
}

/**
 * Join an existing room as a guest who picks a character. Mirrors joinAsGuest in tests/player-profile.spec.ts,
 * but a new username always lands on the character picker first.
 */
async function joinAsGuest(page: Page, roomId: string, username: string, gender: "female" | "male", name: string): Promise<void> {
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
    await selectAndConfirm(page, gender, name);
  }
  await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
}

const send = (page: Page, type: string, payload?: unknown) =>
  page.evaluate(([t, p]) => (window as { __GAME__?: { send(type: string, payload?: unknown): void } }).__GAME__?.send(t, p), [type, payload] as const);

const sessionIdOf = (page: Page) =>
  page.evaluate(() => (window as { __GAME__?: { room: { sessionId: string } } }).__GAME__?.room.sessionId ?? "");

const dancingOf = (page: Page, sessionId: string) =>
  page.evaluate(
    (id) =>
      (window as { __GAME__?: { state: { players: Map<string, { dancing: boolean }> } } }).__GAME__?.state.players.get(id)?.dancing ?? null,
    sessionId,
  );

const tantrumOf = (page: Page, sessionId: string) =>
  page.evaluate(
    (id) =>
      (window as { __GAME__?: { state: { players: Map<string, { tantrum: boolean }> } } }).__GAME__?.state.players.get(id)?.tantrum ?? null,
    sessionId,
  );

const sleepingOf = (page: Page, sessionId: string) =>
  page.evaluate(
    (id) =>
      (window as { __GAME__?: { state: { players: Map<string, { sleeping: boolean }> } } }).__GAME__?.state.players.get(id)?.sleeping ?? null,
    sessionId,
  );

const renderOf = (page: Page, sessionId: string) =>
  page.evaluate(
    (id) =>
      (window as { __GAME__?: { playerRender(s: string): { frame: number; moving: boolean; textureKey: string } | null } }).__GAME__?.playerRender(id) ??
      null,
    sessionId,
  );

/** Sample the sprite's frame index for `ms` milliseconds and return the distinct values seen. */
async function framesSeen(page: Page, sessionId: string, ms: number): Promise<Set<number>> {
  const seen = new Set<number>();
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const info = await renderOf(page, sessionId);
    if (info) seen.add(info.frame);
    await page.waitForTimeout(50);
  }
  return seen;
}

test("T1: dance is shown to the other player, and walking stops it", async ({ browser }) => {
  const hostName = uniqueUser("dh");
  const guestName = uniqueUser("dg");

  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    // Host: bat_girl (Cô bé dơi), creates the room.
    await host.goto("/?test=1");
    await host.locator("#username-input").fill(hostName);
    await host.locator("#name-form button[type=submit]").click();
    await selectAndConfirm(host, "female", "Cô bé dơi");
    await host.locator("#lobby-main").waitFor();
    await host.locator("#create-btn").click();
    await host.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
    const roomId = await host.evaluate(() => (window as { __GAME__?: { room: { roomId: string } } }).__GAME__!.room.roomId);
    const hostId = await sessionIdOf(host);

    // Guest: potion_boy (Cậu bé pha thuốc), joins the same room.
    await joinAsGuest(guest, roomId, guestName, "male", "Cậu bé pha thuốc");
    const guestId = await sessionIdOf(guest);
    await expect.poll(() => dancingOf(guest, hostId)).toBe(false);

    // 1. The button shows for the host's character, and the sprite is the walking sheet.
    await expect(host.locator("#dance-btn")).toBeVisible();
    await expect(host.locator("#dance-btn")).toHaveText("💃 Múa");
    expect((await renderOf(host, hostId))?.textureKey).toBe("char-bat_girl");

    // 2. Click to dance.
    await host.locator("#dance-btn").click();

    // 3. The guest sees the host dancing.
    await expect.poll(() => dancingOf(guest, hostId)).toBe(true);

    // 4. Both pages draw the dance sheet, and the frame advances.
    await expect.poll(async () => (await renderOf(host, hostId))?.textureKey).toBe("char-dance-bat_girl");
    await expect.poll(async () => (await renderOf(guest, hostId))?.textureKey).toBe("char-dance-bat_girl");
    const hostFrames = await framesSeen(host, hostId, 1000);
    expect(hostFrames.size).toBeGreaterThanOrEqual(2);
    for (const f of hostFrames) expect(f).toBeGreaterThanOrEqual(0);
    const guestFrames = await framesSeen(guest, hostId, 600);
    expect(guestFrames.size).toBeGreaterThanOrEqual(2);

    // The guest's own button shows for potion_boy.
    await expect(guest.locator("#dance-btn")).toBeVisible();

    // 5. Click again: the label flips, dancing stops on both pages and the walking sheet comes back.
    await expect(host.locator("#dance-btn")).toHaveText("⏹ Dừng múa");
    await host.locator("#dance-btn").click();
    await expect.poll(() => dancingOf(host, hostId)).toBe(false);
    await expect.poll(() => dancingOf(guest, hostId)).toBe(false);
    await expect.poll(async () => (await renderOf(host, hostId))?.textureKey).toBe("char-bat_girl");
    await expect.poll(async () => (await renderOf(guest, hostId))?.textureKey).toBe("char-bat_girl");

    // 6. Dance again, then walk: the server clears the dance on movement.
    await host.locator("#dance-btn").click();
    await expect.poll(() => dancingOf(host, hostId)).toBe(true);
    await host.keyboard.down("d");
    await host.waitForTimeout(400);
    await host.keyboard.up("d");
    await expect.poll(() => dancingOf(host, hostId)).toBe(false);
    await expect.poll(() => dancingOf(guest, hostId)).toBe(false);
    expect(guestId).not.toBe("");
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("T2: a character without a dance sheet has no button and the server refuses the dance", async ({ page }) => {
  const name = uniqueUser("dn");
  await joinAsHost(page, name);
  const sessionId = await sessionIdOf(page);

  // The default character must not be one of the dancing characters for this test to mean anything.
  const character = await page.evaluate(
    (id) => (window as { __GAME__?: { state: { players: Map<string, { character: string }> } } }).__GAME__?.state.players.get(id)?.character ?? "",
    sessionId,
  );
  expect(["bat_girl", "potion_boy"]).not.toContain(character);

  await expect(page.locator("#dance-btn")).toBeHidden();

  await send(page, "dance");
  await page.waitForTimeout(500);
  expect(await dancingOf(page, sessionId)).toBe(false);
  await expect(page.locator("#dance-btn")).toBeHidden();
});

test("tantrum T1: crying is shown to the other player, and dance, walking and the toggle stop it", async ({ browser }) => {
  const hostName = uniqueUser("th");
  const guestName = uniqueUser("tg");

  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    // Host: bat_girl (Cô bé dơi), creates the room.
    await host.goto("/?test=1");
    await host.locator("#username-input").fill(hostName);
    await host.locator("#name-form button[type=submit]").click();
    await selectAndConfirm(host, "female", "Cô bé dơi");
    await host.locator("#lobby-main").waitFor();
    await host.locator("#create-btn").click();
    await host.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
    const roomId = await host.evaluate(() => (window as { __GAME__?: { room: { roomId: string } } }).__GAME__!.room.roomId);
    const hostId = await sessionIdOf(host);

    // Guest: potion_boy (Cậu bé pha thuốc), joins the same room.
    await joinAsGuest(guest, roomId, guestName, "male", "Cậu bé pha thuốc");
    await expect.poll(() => tantrumOf(guest, hostId)).toBe(false);

    // 1. The button shows for the host's character, with the crying label, and the sprite is the walking sheet.
    await expect(host.locator("#tantrum-btn")).toBeVisible();
    await expect(host.locator("#tantrum-btn")).toHaveText("😭 Ăn vạ");
    expect((await renderOf(host, hostId))?.textureKey).toBe("char-bat_girl");

    // 2. Click to cry.
    await host.locator("#tantrum-btn").click();

    // 3. The guest sees the host crying.
    await expect.poll(() => tantrumOf(guest, hostId)).toBe(true);

    // 4. Both pages draw the tantrum sheet, and the frame advances.
    await expect.poll(async () => (await renderOf(host, hostId))?.textureKey).toBe("char-tantrum-bat_girl");
    await expect.poll(async () => (await renderOf(guest, hostId))?.textureKey).toBe("char-tantrum-bat_girl");
    const hostFrames = await framesSeen(host, hostId, 1000);
    expect(hostFrames.size).toBeGreaterThanOrEqual(2);
    const guestFrames = await framesSeen(guest, hostId, 600);
    expect(guestFrames.size).toBeGreaterThanOrEqual(2);

    // The guest's own button shows for potion_boy, and the two buttons do not overlap.
    await expect(guest.locator("#tantrum-btn")).toBeVisible();
    const danceBox = await host.locator("#dance-btn").boundingBox();
    const tantrumBox = await host.locator("#tantrum-btn").boundingBox();
    expect(danceBox).not.toBeNull();
    expect(tantrumBox).not.toBeNull();
    const overlaps =
      danceBox!.x < tantrumBox!.x + tantrumBox!.width &&
      tantrumBox!.x < danceBox!.x + danceBox!.width &&
      danceBox!.y < tantrumBox!.y + tantrumBox!.height &&
      tantrumBox!.y < danceBox!.y + danceBox!.height;
    expect(overlaps).toBe(false);

    // 5. Dance while crying: the crying stops on both pages and the dance sheet is drawn.
    await expect(host.locator("#tantrum-btn")).toHaveText("⏹ Dừng ăn vạ");
    await host.locator("#dance-btn").click();
    await expect.poll(() => tantrumOf(host, hostId)).toBe(false);
    await expect.poll(() => tantrumOf(guest, hostId)).toBe(false);
    await expect.poll(() => dancingOf(host, hostId)).toBe(true);
    await expect.poll(() => dancingOf(guest, hostId)).toBe(true);
    await expect.poll(async () => (await renderOf(host, hostId))?.textureKey).toBe("char-dance-bat_girl");
    await expect.poll(async () => (await renderOf(guest, hostId))?.textureKey).toBe("char-dance-bat_girl");

    // 6. Click the crying button while dancing: the dance stops and the crying starts.
    await host.locator("#tantrum-btn").click();
    await expect.poll(() => dancingOf(host, hostId)).toBe(false);
    await expect.poll(() => tantrumOf(host, hostId)).toBe(true);

    // 7. Click again: crying stops and the walking sheet comes back.
    await host.locator("#tantrum-btn").click();
    await expect.poll(() => tantrumOf(host, hostId)).toBe(false);
    await expect.poll(async () => (await renderOf(host, hostId))?.textureKey).toBe("char-bat_girl");
    await expect.poll(async () => (await renderOf(guest, hostId))?.textureKey).toBe("char-bat_girl");

    // 8. Cry again, then walk: the server clears the crying on movement.
    await host.locator("#tantrum-btn").click();
    await expect.poll(() => tantrumOf(host, hostId)).toBe(true);
    await host.keyboard.down("d");
    await host.waitForTimeout(400);
    await host.keyboard.up("d");
    await expect.poll(() => tantrumOf(host, hostId)).toBe(false);
    await expect.poll(() => tantrumOf(guest, hostId)).toBe(false);
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("tantrum T2: a character without a tantrum sheet has no button and the server refuses the tantrum", async ({ page }) => {
  const name = uniqueUser("tn");
  await joinAsHost(page, name);
  const sessionId = await sessionIdOf(page);

  // The default character must not be one of the crying characters for this test to mean anything.
  const character = await page.evaluate(
    (id) => (window as { __GAME__?: { state: { players: Map<string, { character: string }> } } }).__GAME__?.state.players.get(id)?.character ?? "",
    sessionId,
  );
  expect(["bat_girl", "potion_boy"]).not.toContain(character);

  await expect(page.locator("#tantrum-btn")).toBeHidden();

  await send(page, "tantrum");
  await page.waitForTimeout(500);
  expect(await tantrumOf(page, sessionId)).toBe(false);
  await expect(page.locator("#tantrum-btn")).toBeHidden();
});

test("sleep T1: sleep is shown to the other player, and dance, crying, walking and the toggle stop it", async ({ browser }) => {
  const hostName = uniqueUser("sh");
  const guestName = uniqueUser("sg");

  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    // Host: bat_girl (Cô bé dơi), creates the room.
    await host.goto("/?test=1");
    await host.locator("#username-input").fill(hostName);
    await host.locator("#name-form button[type=submit]").click();
    await selectAndConfirm(host, "female", "Cô bé dơi");
    await host.locator("#lobby-main").waitFor();
    await host.locator("#create-btn").click();
    await host.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
    const roomId = await host.evaluate(() => (window as { __GAME__?: { room: { roomId: string } } }).__GAME__!.room.roomId);
    const hostId = await sessionIdOf(host);

    // Guest: potion_boy (Cậu bé pha thuốc), joins the same room.
    await joinAsGuest(guest, roomId, guestName, "male", "Cậu bé pha thuốc");
    await expect.poll(() => sleepingOf(guest, hostId)).toBe(false);

    // 1. The button shows for the host's character, and the sprite is the walking sheet.
    await expect(host.locator("#sleep-btn")).toBeVisible();
    await expect(host.locator("#sleep-btn")).toHaveText("😴 Ngủ");
    expect((await renderOf(host, hostId))?.textureKey).toBe("char-bat_girl");

    // 2. Click to sleep.
    await host.locator("#sleep-btn").click();

    // 3. The guest sees the host asleep.
    await expect.poll(() => sleepingOf(guest, hostId)).toBe(true);

    // 4. Both pages draw the sleep sheet. The intro frames (0-4) come first, then the loop (5-9) keeps going.
    await expect.poll(async () => (await renderOf(host, hostId))?.textureKey).toBe("char-sleep-bat_girl");
    await expect.poll(async () => (await renderOf(guest, hostId))?.textureKey).toBe("char-sleep-bat_girl");
    expect((await renderOf(host, hostId))?.frame).toBeLessThan(5);
    await host.waitForTimeout(2500);
    const hostFrames = await framesSeen(host, hostId, 1000);
    expect(hostFrames.size).toBeGreaterThanOrEqual(2);
    for (const f of hostFrames) {
      expect(f).toBeGreaterThanOrEqual(5);
      expect(f).toBeLessThanOrEqual(9);
    }
    const guestFrames = await framesSeen(guest, hostId, 600);
    for (const f of guestFrames) {
      expect(f).toBeGreaterThanOrEqual(5);
      expect(f).toBeLessThanOrEqual(9);
    }

    // The guest's own button shows for potion_boy, and the three buttons in the action bar do not overlap.
    await expect(guest.locator("#sleep-btn")).toBeVisible();
    await expect(host.locator("#dance-btn")).toBeVisible();
    await expect(host.locator("#tantrum-btn")).toBeVisible();
    const boxes = [
      await host.locator("#dance-btn").boundingBox(),
      await host.locator("#tantrum-btn").boundingBox(),
      await host.locator("#sleep-btn").boundingBox(),
    ];
    for (const b of boxes) expect(b).not.toBeNull();
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!;
        const c = boxes[j]!;
        const overlaps = a.x < c.x + c.width && c.x < a.x + a.width && a.y < c.y + c.height && c.y < a.y + a.height;
        expect(overlaps).toBe(false);
      }
    }

    // 5. The label flips while asleep. Dance: sleeping stops on both pages and the dance sheet is drawn.
    await expect(host.locator("#sleep-btn")).toHaveText("⏹ Thức dậy");
    await host.locator("#dance-btn").click();
    await expect.poll(() => sleepingOf(host, hostId)).toBe(false);
    await expect.poll(() => sleepingOf(guest, hostId)).toBe(false);
    await expect.poll(() => dancingOf(host, hostId)).toBe(true);
    await expect.poll(() => dancingOf(guest, hostId)).toBe(true);
    await expect.poll(async () => (await renderOf(guest, hostId))?.textureKey).toBe("char-dance-bat_girl");

    // 6. Sleep while dancing: the dance stops. Then crying: the sleep stops and the crying starts.
    await host.locator("#sleep-btn").click();
    await expect.poll(() => dancingOf(host, hostId)).toBe(false);
    await expect.poll(() => sleepingOf(host, hostId)).toBe(true);
    await host.locator("#tantrum-btn").click();
    await expect.poll(() => sleepingOf(host, hostId)).toBe(false);
    await expect.poll(() => tantrumOf(host, hostId)).toBe(true);

    // 7. Sleep, then click again: sleeping stops and the walking sheet comes back.
    await host.locator("#sleep-btn").click();
    await expect.poll(() => sleepingOf(host, hostId)).toBe(true);
    await host.locator("#sleep-btn").click();
    await expect.poll(() => sleepingOf(host, hostId)).toBe(false);
    await expect.poll(async () => (await renderOf(host, hostId))?.textureKey).toBe("char-bat_girl");
    await expect.poll(async () => (await renderOf(guest, hostId))?.textureKey).toBe("char-bat_girl");

    // 8. Sleep again, then walk: the server clears the sleep on movement.
    await host.locator("#sleep-btn").click();
    await expect.poll(() => sleepingOf(host, hostId)).toBe(true);
    await host.keyboard.down("d");
    await host.waitForTimeout(400);
    await host.keyboard.up("d");
    await expect.poll(() => sleepingOf(host, hostId)).toBe(false);
    await expect.poll(() => sleepingOf(guest, hostId)).toBe(false);
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("sleep T2: a character without a sleep sheet has no button and the server refuses the sleep", async ({ page }) => {
  const name = uniqueUser("sn");
  await joinAsHost(page, name);
  const sessionId = await sessionIdOf(page);

  // The default character must not be one of the sleeping characters for this test to mean anything.
  const character = await page.evaluate(
    (id) => (window as { __GAME__?: { state: { players: Map<string, { character: string }> } } }).__GAME__?.state.players.get(id)?.character ?? "",
    sessionId,
  );
  expect(["bat_girl", "potion_boy"]).not.toContain(character);

  await expect(page.locator("#sleep-btn")).toBeHidden();

  await send(page, "sleep");
  await page.waitForTimeout(500);
  expect(await sleepingOf(page, sessionId)).toBe(false);
  await expect(page.locator("#sleep-btn")).toBeHidden();
});
