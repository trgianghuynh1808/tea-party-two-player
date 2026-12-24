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

/**
 * The loop a sprite plays, every drawn frame of it: waits for the first frame from `first` on (the intro runs on the
 * game's clock, which falls behind the wall clock when the machine draws only a few frames a second), then watches for
 * at least `ms` and until a second frame is drawn. All frames must stay in `first`..`last` and the loop must move.
 */
async function expectLoop(page: Page, sessionId: string, first: number, last: number, ms: number): Promise<void> {
  await expect.poll(async () => (await renderOf(page, sessionId))?.frame ?? -1, { timeout: 20_000 }).toBeGreaterThanOrEqual(first);
  const seen = await page.evaluate(
    ([id, minMs]) =>
      new Promise<number[]>((resolve) => {
        const frames = new Set<number>();
        const start = performance.now();
        const step = () => {
          const info = (window as { __GAME__?: { playerRender(s: string): { frame: number } | null } }).__GAME__?.playerRender(id);
          if (info) frames.add(info.frame);
          const passed = performance.now() - start;
          if ((passed >= minMs && frames.size >= 2) || passed > 10_000) resolve([...frames]);
          else requestAnimationFrame(step);
        };
        step();
      }),
    [sessionId, ms] as const,
  );
  expect(seen.length).toBeGreaterThanOrEqual(2);
  for (const f of seen) {
    expect(f).toBeGreaterThanOrEqual(first);
    expect(f).toBeLessThanOrEqual(last);
  }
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
    await expectLoop(host, hostId, 0, 3, 1000);
    await expectLoop(guest, hostId, 0, 3, 600);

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

    // 2. Click to sleep, noting the first sleep frame drawn (the intro may be over before a poll gets to look).
    await host.evaluate((id) => {
      const w = window as { __GAME__?: { playerRender(s: string): { frame: number; textureKey: string } | null }; __firstSleepFrame?: number };
      const step = () => {
        const info = w.__GAME__?.playerRender(id);
        if (info?.textureKey === "char-sleep-bat_girl") w.__firstSleepFrame = info.frame;
        else requestAnimationFrame(step);
      };
      step();
    }, hostId);
    await host.locator("#sleep-btn").click();

    // 3. The guest sees the host asleep.
    await expect.poll(() => sleepingOf(guest, hostId)).toBe(true);

    // 4. Both pages draw the sleep sheet. The intro frames (0-4) come first, then the loop (5-9) keeps going.
    await expect.poll(async () => (await renderOf(host, hostId))?.textureKey).toBe("char-sleep-bat_girl");
    await expect.poll(async () => (await renderOf(guest, hostId))?.textureKey).toBe("char-sleep-bat_girl");
    await expect.poll(() => host.evaluate(() => (window as { __firstSleepFrame?: number }).__firstSleepFrame ?? -1)).toBeGreaterThanOrEqual(0);
    expect(await host.evaluate(() => (window as { __firstSleepFrame?: number }).__firstSleepFrame)).toBeLessThan(5);
    await expectLoop(host, hostId, 5, 9, 1000);
    await expectLoop(guest, hostId, 5, 9, 600);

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

const carryOf = (page: Page, sessionId: string) =>
  page.evaluate(
    (id) =>
      (window as { __GAME__?: { state: { players: Map<string, { carrying: string; carriedBy: string }> } } }).__GAME__?.state.players.get(id) ?? null,
    sessionId,
  ).then((p) => (p ? { carrying: p.carrying, carriedBy: p.carriedBy } : null));

const positionOf = (page: Page, sessionId: string) =>
  page.evaluate(
    (id) =>
      (window as { __GAME__?: { state: { players: Map<string, { x: number; y: number }> } } }).__GAME__?.state.players.get(id) ?? null,
    sessionId,
  );

test("carry T1: bat_girl carries potion_boy, both see the same sprite, the rider follows, and putting down ends it", async ({ browser }) => {
  const hostName = uniqueUser("ch");
  const guestName = uniqueUser("cg");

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
    await expect.poll(() => carryOf(guest, hostId)).toEqual({ carrying: "", carriedBy: "" });

    // 1. Both buttons show with the carry label.
    await expect(host.locator("#carry-btn")).toBeVisible();
    await expect(host.locator("#carry-btn")).toHaveText("🫂 Cõng");
    await expect(guest.locator("#carry-btn")).toBeVisible();
    await expect(guest.locator("#carry-btn")).toHaveText("🫂 Cõng");

    // 2. The host clicks to carry.
    await host.locator("#carry-btn").click();

    // 3. Both pages agree on the pair.
    await expect.poll(async () => (await carryOf(host, hostId))?.carrying).toBe(guestId);
    await expect.poll(async () => (await carryOf(guest, guestId))?.carriedBy).toBe(hostId);
    await expect.poll(async () => (await carryOf(guest, hostId))?.carrying).toBe(guestId);

    // 4. Both pages draw the carry sheet on the carrier, standing still after the intro (frame 5).
    await expect.poll(async () => (await renderOf(host, hostId))?.textureKey).toBe("char-carry-bat_girl");
    await expect.poll(async () => (await renderOf(guest, hostId))?.textureKey).toBe("char-carry-bat_girl");
    await expect.poll(async () => (await renderOf(host, hostId))?.frame, { timeout: 20_000 }).toBe(5);
    await expect.poll(async () => (await renderOf(guest, hostId))?.frame, { timeout: 20_000 }).toBe(5);
    await expect(host.locator("#carry-btn")).toHaveText("⬇ Thả xuống");
    await expect(guest.locator("#carry-btn")).toHaveText("⬇ Xuống");

    // 5. The host walks: the carrier's frames stay in the walking cycle (6..12), and the rider follows.
    const riderBefore = (await positionOf(guest, guestId))?.x ?? 0;
    await host.keyboard.down("d");
    await expectLoop(host, hostId, 6, 12, 500);
    await host.keyboard.up("d");
    await expect.poll(async () => (await positionOf(guest, guestId))?.x ?? 0).toBeGreaterThan(riderBefore);
    await expect
      .poll(async () => {
        const h = await positionOf(guest, hostId);
        const g = await positionOf(guest, guestId);
        return h && g ? Math.abs(g.x - h.x) : Infinity;
      })
      .toBeLessThan(2);

    // 6. The rider cannot dance while carried.
    await send(guest, "dance");
    await guest.waitForTimeout(500);
    expect(await dancingOf(guest, guestId)).toBe(false);

    // 7. The rider clicks to get down.
    await guest.locator("#carry-btn").click();

    // 8. Both pages clear the pair, and the carrier goes back to the walking sheet.
    await expect.poll(() => carryOf(host, hostId)).toEqual({ carrying: "", carriedBy: "" });
    await expect.poll(() => carryOf(guest, guestId)).toEqual({ carrying: "", carriedBy: "" });
    await expect.poll(async () => (await renderOf(host, hostId))?.textureKey).toBe("char-bat_girl");

    // The rider can walk again.
    const guestBefore = (await positionOf(guest, guestId))?.x ?? 0;
    await guest.keyboard.down("d");
    await guest.waitForTimeout(300);
    await guest.keyboard.up("d");
    await expect.poll(async () => (await positionOf(guest, guestId))?.x ?? 0).not.toBe(guestBefore);
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("carry T2: potion_boy carries bat_girl, a far player is refused, and the carrier puts down with the same button", async ({ browser }) => {
  const hostName = uniqueUser("kh");
  const guestName = uniqueUser("kg");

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

    // 1. The host moves far away (more than CARRY_REACH = 110 px).
    const hostPos = await positionOf(host, hostId);
    const guestPos = await positionOf(guest, guestId);
    expect(hostPos).not.toBeNull();
    expect(guestPos).not.toBeNull();
    await send(host, "debug_warp", { x: (hostPos?.x ?? 0) + 400, y: hostPos?.y ?? 0 });
    await expect.poll(async () => (await positionOf(guest, hostId))?.x ?? 0).toBeGreaterThan((guestPos?.x ?? 0) + 110);

    // 2. The guest tries to carry from afar: refused.
    await guest.locator("#carry-btn").click();
    await guest.waitForTimeout(500);
    expect(await carryOf(guest, guestId)).toEqual({ carrying: "", carriedBy: "" });
    expect(await carryOf(host, hostId)).toEqual({ carrying: "", carriedBy: "" });

    // 3. The host walks back next to the guest.
    const guestNow = (await positionOf(guest, guestId)) ?? { x: 0, y: 0 };
    await send(host, "debug_warp", { x: guestNow.x + 40, y: guestNow.y });
    await expect.poll(async () => Math.abs(((await positionOf(guest, hostId))?.x ?? 0) - guestNow.x)).toBeLessThan(110);

    // 4. The guest carries the host (potion_boy carries bat_girl).
    await guest.locator("#carry-btn").click();
    await expect.poll(async () => (await carryOf(guest, guestId))?.carrying).toBe(hostId);
    await expect.poll(async () => (await carryOf(host, hostId))?.carriedBy).toBe(guestId);
    await expect.poll(async () => (await renderOf(guest, guestId))?.textureKey).toBe("char-carry-potion_boy");
    await expect(guest.locator("#carry-btn")).toHaveText("⬇ Thả xuống");
    await expect(host.locator("#carry-btn")).toHaveText("⬇ Xuống");

    // 5. The carrier clicks again: the pair is cleared on both pages.
    await guest.locator("#carry-btn").click();
    await expect.poll(() => carryOf(guest, guestId)).toEqual({ carrying: "", carriedBy: "" });
    await expect.poll(() => carryOf(host, hostId)).toEqual({ carrying: "", carriedBy: "" });
    await expect.poll(async () => (await renderOf(guest, guestId))?.textureKey).toBe("char-potion_boy");
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("carry T3: two bat_girls cannot carry each other", async ({ browser }) => {
  const hostName = uniqueUser("nh");
  const guestName = uniqueUser("ng");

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

    // Guest: bat_girl too (Cô bé dơi).
    await joinAsGuest(guest, roomId, guestName, "female", "Cô bé dơi");
    const guestId = await sessionIdOf(guest);

    // 1. The host clicks carry: refused, nothing is paired.
    await host.locator("#carry-btn").click();
    await host.waitForTimeout(500);
    expect(await carryOf(host, hostId)).toEqual({ carrying: "", carriedBy: "" });
    expect(await carryOf(guest, guestId)).toEqual({ carrying: "", carriedBy: "" });
    expect((await renderOf(host, hostId))?.textureKey).toBe("char-bat_girl");
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

const carryArmsOf = (page: Page, sessionId: string) =>
  page.evaluate(
    (id) => (window as { __GAME__?: { state: { players: Map<string, { carryArms: boolean }> } } }).__GAME__?.state.players.get(id)?.carryArms ?? null,
    sessionId,
  );

test("cradle T1: bat_girl asks potion_boy to hold her, both see the same sprite, the held player follows, and the same button puts her down", async ({ browser }) => {
  const hostName = uniqueUser("bh");
  const guestName = uniqueUser("bg");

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
    await expect.poll(() => carryOf(guest, hostId)).toEqual({ carrying: "", carriedBy: "" });

    // 1. Both buttons show with the cradle label.
    await expect(host.locator("#cradle-btn")).toBeVisible();
    await expect(host.locator("#cradle-btn")).toHaveText("🤲 Bế");
    await expect(guest.locator("#cradle-btn")).toBeVisible();
    await expect(guest.locator("#cradle-btn")).toHaveText("🤲 Bế");

    // 2. The host clicks to be held.
    await host.locator("#cradle-btn").click();

    // 3. Both pages agree on the pair, and the carrier holds with arms.
    await expect.poll(async () => (await carryOf(host, hostId))?.carriedBy).toBe(guestId);
    await expect.poll(async () => (await carryOf(guest, guestId))?.carrying).toBe(hostId);
    await expect.poll(async () => (await carryOf(guest, guestId))?.carriedBy).toBe("");
    await expect.poll(() => carryArmsOf(guest, guestId)).toBe(true);
    await expect.poll(() => carryArmsOf(host, guestId)).toBe(true);

    // 4. Both pages draw the cradle sheet on the carrier, standing still after the intro (frames 3..6).
    await expect.poll(async () => (await renderOf(host, guestId))?.textureKey).toBe("char-cradle");
    await expect.poll(async () => (await renderOf(guest, guestId))?.textureKey).toBe("char-cradle");
    await host.waitForTimeout(1500);
    await expect.poll(async () => (await renderOf(host, guestId))?.frame ?? -1).toBeGreaterThanOrEqual(3);
    await expect.poll(async () => (await renderOf(host, guestId))?.frame ?? -1).toBeLessThanOrEqual(6);
    await expect.poll(async () => (await renderOf(guest, guestId))?.frame ?? -1).toBeGreaterThanOrEqual(3);
    await expect.poll(async () => (await renderOf(guest, guestId))?.frame ?? -1).toBeLessThanOrEqual(6);
    await expect(host.locator("#carry-btn")).toBeHidden();
    await expect(guest.locator("#carry-btn")).toBeHidden();
    await expect(guest.locator("#cradle-btn")).toHaveText("⬇ Thả xuống");
    await expect(host.locator("#cradle-btn")).toHaveText("⬇ Xuống");

    // 5. The carrier walks: the carrier's frames stay in the walking cycle (7..14), and the held player follows.
    const heldBefore = (await positionOf(guest, hostId))?.x ?? 0;
    await guest.keyboard.down("d");
    await expectLoop(guest, guestId, 7, 14, 500);
    await guest.keyboard.up("d");
    await expect.poll(async () => (await positionOf(host, hostId))?.x ?? 0).toBeGreaterThan(heldBefore);
    await expect
      .poll(async () => {
        const h = await positionOf(host, hostId);
        const g = await positionOf(host, guestId);
        return h && g ? Math.abs(g.x - h.x) : Infinity;
      })
      .toBeLessThan(2);

    // 6. The held player cannot dance while held.
    await send(host, "dance");
    await host.waitForTimeout(500);
    expect(await dancingOf(host, hostId)).toBe(false);

    // 7. The held player clicks to get down.
    await host.locator("#cradle-btn").click();

    // 8. Both pages clear the pair, and the carrier goes back to the walking sheet.
    await expect.poll(() => carryOf(host, hostId)).toEqual({ carrying: "", carriedBy: "" });
    await expect.poll(() => carryOf(guest, guestId)).toEqual({ carrying: "", carriedBy: "" });
    await expect.poll(() => carryArmsOf(guest, guestId)).toBe(false);
    await expect.poll(async () => (await renderOf(guest, guestId))?.textureKey).toBe("char-potion_boy");

    // The held player can walk again.
    const hostBefore = (await positionOf(host, hostId))?.x ?? 0;
    await host.keyboard.down("d");
    await expect.poll(async () => (await positionOf(host, hostId))?.x ?? 0).not.toBe(hostBefore);
    await host.keyboard.up("d");
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("cradle T2: potion_boy asks bat_girl to hold her, a far player is refused, and the carrier puts her down with the same button", async ({ browser }) => {
  const hostName = uniqueUser("ah");
  const guestName = uniqueUser("ag");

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

    // 1. The host moves far away (more than CARRY_REACH = 110 px).
    const hostPos = await positionOf(host, hostId);
    const guestPos = await positionOf(guest, guestId);
    expect(hostPos).not.toBeNull();
    expect(guestPos).not.toBeNull();
    await send(host, "debug_warp", { x: (hostPos?.x ?? 0) + 400, y: hostPos?.y ?? 0 });
    await expect.poll(async () => (await positionOf(guest, hostId))?.x ?? 0).toBeGreaterThan((guestPos?.x ?? 0) + 110);

    // 2. The guest tries to hold from afar: refused.
    await guest.locator("#cradle-btn").click();
    await guest.waitForTimeout(500);
    expect(await carryOf(guest, guestId)).toEqual({ carrying: "", carriedBy: "" });
    expect(await carryOf(host, hostId)).toEqual({ carrying: "", carriedBy: "" });

    // 3. The host walks back next to the guest.
    const guestNow = (await positionOf(guest, guestId)) ?? { x: 0, y: 0 };
    await send(host, "debug_warp", { x: guestNow.x + 40, y: guestNow.y });
    await expect.poll(async () => Math.abs(((await positionOf(guest, hostId))?.x ?? 0) - guestNow.x)).toBeLessThan(110);

    // 4. The guest holds the host (potion_boy always carries bat_girl).
    await guest.locator("#cradle-btn").click();
    await expect.poll(async () => (await carryOf(guest, guestId))?.carrying).toBe(hostId);
    await expect.poll(async () => (await carryOf(host, hostId))?.carriedBy).toBe(guestId);
    await expect.poll(() => carryArmsOf(guest, guestId)).toBe(true);
    await expect.poll(async () => (await renderOf(guest, guestId))?.textureKey).toBe("char-cradle");
    await expect(guest.locator("#cradle-btn")).toHaveText("⬇ Thả xuống");
    await expect(host.locator("#cradle-btn")).toHaveText("⬇ Xuống");

    // 5. The carrier clicks again: the pair is cleared on both pages.
    await guest.locator("#cradle-btn").click();
    await expect.poll(() => carryOf(guest, guestId)).toEqual({ carrying: "", carriedBy: "" });
    await expect.poll(() => carryOf(host, hostId)).toEqual({ carrying: "", carriedBy: "" });
    await expect.poll(() => carryArmsOf(guest, guestId)).toBe(false);
    await expect.poll(async () => (await renderOf(guest, guestId))?.textureKey).toBe("char-potion_boy");
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("cradle T3: a carrier cannot switch to piggyback, and two bat_girls cannot hold each other", async ({ browser }) => {
  // Case A: potion_boy holds bat_girl, then sends the piggyback toggle.
  {
    const hostName = uniqueUser("oh");
    const guestName = uniqueUser("og");

    const hostCtx = await browser.newContext();
    const guestCtx = await browser.newContext();
    const host = await hostCtx.newPage();
    const guest = await guestCtx.newPage();
    try {
      await host.goto("/?test=1");
      await host.locator("#username-input").fill(hostName);
      await host.locator("#name-form button[type=submit]").click();
      await selectAndConfirm(host, "female", "Cô bé dơi");
      await host.locator("#lobby-main").waitFor();
      await host.locator("#create-btn").click();
      await host.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
      const roomId = await host.evaluate(() => (window as { __GAME__?: { room: { roomId: string } } }).__GAME__!.room.roomId);
      const hostId = await sessionIdOf(host);

      await joinAsGuest(guest, roomId, guestName, "male", "Cậu bé pha thuốc");
      const guestId = await sessionIdOf(guest);

      // 1. The guest holds the host.
      await guest.locator("#cradle-btn").click();
      await expect.poll(() => carryArmsOf(guest, guestId)).toBe(true);

      // 2. The guest sends the piggyback toggle while holding: it must not become a piggyback.
      await send(guest, "carry");
      await guest.waitForTimeout(500);
      const armsNow = await carryArmsOf(guest, guestId);
      const carryNow = await carryOf(guest, guestId);
      expect(armsNow === true || carryNow?.carrying === "").toBe(true);
      expect((await renderOf(guest, guestId))?.textureKey).not.toBe("char-carry-potion_boy");
      expect((await renderOf(host, guestId))?.textureKey).not.toBe("char-carry-potion_boy");
    } finally {
      await hostCtx.close();
      await guestCtx.close();
    }
  }

  // Case B: two bat_girls in a new room.
  {
    const hostName = uniqueUser("nh");
    const guestName = uniqueUser("ng");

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

      // Guest: bat_girl too (Cô bé dơi).
      await joinAsGuest(guest, roomId, guestName, "female", "Cô bé dơi");
      const guestId = await sessionIdOf(guest);

      // 3. The host clicks the cradle button: refused, nothing is paired.
      await host.locator("#cradle-btn").click();
      await host.waitForTimeout(500);
      expect(await carryOf(host, hostId)).toEqual({ carrying: "", carriedBy: "" });
      expect(await carryOf(guest, guestId)).toEqual({ carrying: "", carriedBy: "" });
      expect((await renderOf(host, hostId))?.textureKey).toBe("char-bat_girl");
    } finally {
      await hostCtx.close();
      await guestCtx.close();
    }
  }
});

const hugOf = (page: Page, sessionId: string) =>
  page.evaluate(
    (id) => (window as { __GAME__?: { state: { players: Map<string, { hugWith: string }> } } }).__GAME__?.state.players.get(id)?.hugWith ?? null,
    sessionId,
  );

test("hug T1: bat_girl hugs potion_boy, both see the same sprite, and walking ends the hug", async ({ browser }) => {
  const hostName = uniqueUser("oh");
  const guestName = uniqueUser("og");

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
    // The player with the smaller sessionId draws the hug sprite for both.
    const anchorId = [hostId, guestId].sort()[0];
    const anchorTexture = anchorId === hostId ? "char-bat_girl" : "char-potion_boy";
    await expect.poll(() => hugOf(guest, hostId)).toBe("");

    // 1. Both buttons show with the hug label.
    await expect(host.locator("#hug-btn")).toBeVisible();
    await expect(host.locator("#hug-btn")).toHaveText("🤗 Ôm");
    await expect(guest.locator("#hug-btn")).toBeVisible();
    await expect(guest.locator("#hug-btn")).toHaveText("🤗 Ôm");

    // 2. The host clicks to hug.
    await host.locator("#hug-btn").click();

    // 3. Both pages agree on the pair.
    await expect.poll(() => hugOf(host, hostId)).toBe(guestId);
    await expect.poll(() => hugOf(guest, guestId)).toBe(hostId);

    // 4. Both pages draw the hug sheet on the anchor; after the intro (frames 0-7) the loop (8-15) plays.
    await expect.poll(async () => (await renderOf(host, anchorId))?.textureKey).toBe("char-hug");
    await expect.poll(async () => (await renderOf(guest, anchorId))?.textureKey).toBe("char-hug");
    await expectLoop(host, anchorId, 8, 15, 1000);
    await expectLoop(guest, anchorId, 8, 15, 600);
    await expect(host.locator("#hug-btn")).toHaveText("✋ Buông ra");
    await expect(guest.locator("#hug-btn")).toHaveText("✋ Buông ra");
    await expect
      .poll(async () => {
        const h = await positionOf(host, hostId);
        const g = await positionOf(host, guestId);
        return h && g ? Math.abs(g.x - h.x) : Infinity;
      })
      .toBeLessThanOrEqual(32);

    // 5. The guest cannot dance while hugging.
    await send(guest, "dance");
    await guest.waitForTimeout(500);
    expect(await dancingOf(guest, guestId)).toBe(false);

    // 6. The guest walks: the server ends the hug for both.
    await guest.keyboard.down("d");

    // 7. Both pages clear the pair, the sprite goes back to the walking sheet and the button shows the hug label again.
    await expect.poll(() => hugOf(host, hostId)).toBe("");
    await guest.keyboard.up("d");
    await expect.poll(() => hugOf(guest, guestId)).toBe("");
    await expect.poll(async () => (await renderOf(host, anchorId))?.textureKey).toBe(anchorTexture);
    await expect.poll(async () => (await renderOf(guest, anchorId))?.textureKey).toBe(anchorTexture);
    await expect(host.locator("#hug-btn")).toHaveText("🤗 Ôm");
    await expect(guest.locator("#hug-btn")).toHaveText("🤗 Ôm");
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("hug T2: potion_boy hugs bat_girl, a far player is refused, and either player ends the hug with the same button", async ({ browser }) => {
  const hostName = uniqueUser("ph");
  const guestName = uniqueUser("pg");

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
    const anchorId = [hostId, guestId].sort()[0];
    const anchorTexture = anchorId === hostId ? "char-bat_girl" : "char-potion_boy";

    // 1. The host moves far away (more than HUG_REACH = 110 px).
    const hostPos = await positionOf(host, hostId);
    expect(hostPos).not.toBeNull();
    await send(host, "debug_warp", { x: (hostPos?.x ?? 0) + 400, y: hostPos?.y ?? 0 });
    await expect
      .poll(async () => {
        const h = await positionOf(guest, hostId);
        const g = await positionOf(guest, guestId);
        return h && g ? Math.abs(h.x - g.x) : 0;
      })
      .toBeGreaterThan(110);

    // 2. The guest tries to hug from afar: refused, nothing is paired.
    await guest.locator("#hug-btn").click();
    await guest.waitForTimeout(500);
    expect(await hugOf(guest, guestId)).toBe("");
    expect(await hugOf(host, hostId)).toBe("");

    // 3. The host walks back next to the guest.
    const guestNow = (await positionOf(guest, guestId)) ?? { x: 0, y: 0 };
    await send(host, "debug_warp", { x: guestNow.x + 40, y: guestNow.y });
    await expect
      .poll(async () => {
        const h = await positionOf(guest, hostId);
        return h ? Math.abs(h.x - guestNow.x) : Infinity;
      })
      .toBeLessThan(110);

    // 4. The guest hugs the host (potion_boy with bat_girl): both pages agree and draw the hug sheet.
    await guest.locator("#hug-btn").click();
    await expect.poll(() => hugOf(guest, guestId)).toBe(hostId);
    await expect.poll(() => hugOf(host, hostId)).toBe(guestId);
    await expect.poll(async () => (await renderOf(guest, anchorId))?.textureKey).toBe("char-hug");
    await expect.poll(async () => (await renderOf(host, anchorId))?.textureKey).toBe("char-hug");
    await expect(guest.locator("#hug-btn")).toHaveText("✋ Buông ra");
    await expect(host.locator("#hug-btn")).toHaveText("✋ Buông ra");

    // 5. The host clicks the same button to let go: the hug is cleared on both pages.
    await host.locator("#hug-btn").click();
    await expect.poll(() => hugOf(host, hostId)).toBe("");
    await expect.poll(() => hugOf(guest, guestId)).toBe("");
    await expect.poll(async () => (await renderOf(guest, anchorId))?.textureKey).toBe(anchorTexture);
    await expect(guest.locator("#hug-btn")).toHaveText("🤗 Ôm");
    await expect(host.locator("#hug-btn")).toHaveText("🤗 Ôm");
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

const kissOf = (page: Page, sessionId: string) =>
  page.evaluate(
    (id) => (window as { __GAME__?: { state: { players: Map<string, { kissWith: string }> } } }).__GAME__?.state.players.get(id)?.kissWith ?? null,
    sessionId,
  );

test("kiss T1: bat_girl kisses potion_boy, both see the same sprite, and walking ends the kiss", async ({ browser }) => {
  const hostName = uniqueUser("kih");
  const guestName = uniqueUser("kig");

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
    // The player with the smaller sessionId draws the kiss sprite for both.
    const anchorId = [hostId, guestId].sort()[0];
    const anchorTexture = anchorId === hostId ? "char-bat_girl" : "char-potion_boy";
    await expect.poll(() => kissOf(guest, hostId)).toBe("");

    // 1. Both buttons show with the kiss label.
    await expect(host.locator("#kiss-btn")).toBeVisible();
    await expect(host.locator("#kiss-btn")).toHaveText("😘 Hôn");
    await expect(guest.locator("#kiss-btn")).toBeVisible();
    await expect(guest.locator("#kiss-btn")).toHaveText("😘 Hôn");

    // 2. The host clicks to kiss.
    await host.locator("#kiss-btn").click();

    // 3. Both pages agree on the pair.
    await expect.poll(() => kissOf(host, hostId)).toBe(guestId);
    await expect.poll(() => kissOf(guest, guestId)).toBe(hostId);

    // 4. Both pages draw the kiss sheet on the anchor; after the intro (frames 0-7) the loop (8-13) plays.
    await expect.poll(async () => (await renderOf(host, anchorId))?.textureKey).toBe("char-kiss");
    await expect.poll(async () => (await renderOf(guest, anchorId))?.textureKey).toBe("char-kiss");
    await expect.poll(async () => (await renderOf(host, anchorId))?.frame ?? -1, { timeout: 10000 }).toBeGreaterThanOrEqual(8);
    const kissFrames = await framesSeen(host, anchorId, 1000);
    expect(kissFrames.size).toBeGreaterThanOrEqual(2);
    for (const f of kissFrames) {
      expect(f).toBeGreaterThanOrEqual(8);
      expect(f).toBeLessThanOrEqual(13);
    }
    // The guest page's game clock can run behind wall time under load, so wait until its intro is done too.
    await expect.poll(async () => (await renderOf(guest, anchorId))?.frame ?? -1, { timeout: 10000 }).toBeGreaterThanOrEqual(8);
    const guestFrames = await framesSeen(guest, anchorId, 600);
    for (const f of guestFrames) {
      expect(f).toBeGreaterThanOrEqual(8);
      expect(f).toBeLessThanOrEqual(13);
    }
    await expect(host.locator("#kiss-btn")).toHaveText("✋ Dừng hôn");
    await expect(guest.locator("#kiss-btn")).toHaveText("✋ Dừng hôn");
    await expect
      .poll(async () => {
        const h = await positionOf(host, hostId);
        const g = await positionOf(host, guestId);
        return h && g ? Math.abs(g.x - h.x) : Infinity;
      })
      .toBeLessThanOrEqual(32);

    // 5. The guest cannot dance while kissing.
    await send(guest, "dance");
    await guest.waitForTimeout(500);
    expect(await dancingOf(guest, guestId)).toBe(false);

    // 6. The guest walks: the server ends the kiss for both.
    await guest.keyboard.down("d");
    await guest.waitForTimeout(300);
    await guest.keyboard.up("d");

    // 7. Both pages clear the pair, the sprite goes back to the walking sheet and the button shows the kiss label again.
    await expect.poll(() => kissOf(host, hostId)).toBe("");
    await expect.poll(() => kissOf(guest, guestId)).toBe("");
    await expect.poll(async () => (await renderOf(host, anchorId))?.textureKey).toBe(anchorTexture);
    await expect.poll(async () => (await renderOf(guest, anchorId))?.textureKey).toBe(anchorTexture);
    await expect(host.locator("#kiss-btn")).toHaveText("😘 Hôn");
    await expect(guest.locator("#kiss-btn")).toHaveText("😘 Hôn");
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("kiss T2: potion_boy kisses bat_girl, a far player is refused, a hug is refused during a kiss, and either player ends the kiss with the same button", async ({ browser }) => {
  const hostName = uniqueUser("kph");
  const guestName = uniqueUser("kpg");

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
    const anchorId = [hostId, guestId].sort()[0];
    const anchorTexture = anchorId === hostId ? "char-bat_girl" : "char-potion_boy";

    // 1. The host moves far away (more than KISS_REACH = 110 px).
    const hostPos = await positionOf(host, hostId);
    expect(hostPos).not.toBeNull();
    await send(host, "debug_warp", { x: (hostPos?.x ?? 0) + 400, y: hostPos?.y ?? 0 });
    await expect
      .poll(async () => {
        const h = await positionOf(guest, hostId);
        const g = await positionOf(guest, guestId);
        return h && g ? Math.abs(h.x - g.x) : 0;
      })
      .toBeGreaterThan(110);

    // 2. The guest tries to kiss from afar: refused, nothing is paired.
    await guest.locator("#kiss-btn").click();
    await guest.waitForTimeout(500);
    expect(await kissOf(guest, guestId)).toBe("");
    expect(await kissOf(host, hostId)).toBe("");

    // 3. The host walks back next to the guest.
    const guestNow = (await positionOf(guest, guestId)) ?? { x: 0, y: 0 };
    await send(host, "debug_warp", { x: guestNow.x + 40, y: guestNow.y });
    await expect
      .poll(async () => {
        const h = await positionOf(guest, hostId);
        return h ? Math.abs(h.x - guestNow.x) : Infinity;
      })
      .toBeLessThan(110);

    // 4. The guest kisses the host (potion_boy with bat_girl): both pages agree and draw the kiss sheet.
    await guest.locator("#kiss-btn").click();
    await expect.poll(() => kissOf(guest, guestId)).toBe(hostId);
    await expect.poll(() => kissOf(host, hostId)).toBe(guestId);
    await expect.poll(async () => (await renderOf(guest, anchorId))?.textureKey).toBe("char-kiss");
    await expect.poll(async () => (await renderOf(host, anchorId))?.textureKey).toBe("char-kiss");
    await expect(guest.locator("#kiss-btn")).toHaveText("✋ Dừng hôn");
    await expect(host.locator("#kiss-btn")).toHaveText("✋ Dừng hôn");

    // 5. A hug is refused while kissing: the server pairs nothing for hugging.
    await send(host, "hug");
    await host.waitForTimeout(500);
    expect(await hugOf(host, hostId)).toBe("");
    expect(await hugOf(guest, guestId)).toBe("");
    expect(await kissOf(host, hostId)).toBe(guestId);

    // 6. The host clicks the same button to stop: the kiss is cleared on both pages.
    await host.locator("#kiss-btn").click();
    await expect.poll(() => kissOf(host, hostId)).toBe("");
    await expect.poll(() => kissOf(guest, guestId)).toBe("");
    await expect.poll(async () => (await renderOf(guest, anchorId))?.textureKey).toBe(anchorTexture);
    await expect(guest.locator("#kiss-btn")).toHaveText("😘 Hôn");
    await expect(host.locator("#kiss-btn")).toHaveText("😘 Hôn");
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});
