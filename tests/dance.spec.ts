import { expect, test, type Page } from "@playwright/test";
import { joinAsGuest, joinAsHost } from "./helpers";

/**
 * Dance action (task .agents/tasks/2026-12-06-task-130-lam-cho-toi-hanh-dong-mua-cho-2-nhan-vat.md):
 * - T1: two players, the dance button shows for their own character, the dance is synced to the other player,
 *   and walking stops it.
 * - T2: every character has the button and may dance.
 */

/** Usernames are at most 16 characters (USERNAME_MAX) and the shop save is keyed by the full name. */
const uniqueUser = (tag: string) => `${tag}${Math.random().toString(36).slice(2, 10)}`;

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
      (window as { __GAME__?: { playerRender(s: string): { pose: string; moving: boolean; look: { base: string } } | null } }).__GAME__?.playerRender(id) ??
      null,
    sessionId,
  );

/** Who is drawn and what they do, e.g. "linh walk" or "khoa cradle" (the pose without its direction and frame). */
const drawnOf = async (page: Page, sessionId: string) => {
  const info = await renderOf(page, sessionId);
  return info && `${info.look.base} ${info.pose.split("_")[0]}`;
};

/**
 * The pictures a sprite goes through, every drawn frame of it: watches for at least `ms` and until `min` different ones
 * were drawn (the game's clock falls behind the wall clock when the machine draws only a few frames a second).
 * All must match `wanted`. Sleeping, hugging and kissing have a single picture (min 1).
 */
async function expectPoses(page: Page, sessionId: string, wanted: RegExp, ms: number, min = 2): Promise<void> {
  await expect.poll(async () => (await renderOf(page, sessionId))?.pose ?? "", { timeout: 20_000 }).toMatch(wanted);
  const seen = await page.evaluate(
    ([id, minMs, count]) =>
      new Promise<string[]>((resolve) => {
        const poses = new Set<string>();
        const start = performance.now();
        const step = () => {
          const info = (window as { __GAME__?: { playerRender(s: string): { pose: string } | null } }).__GAME__?.playerRender(id);
          if (info) poses.add(info.pose);
          const passed = performance.now() - start;
          if ((passed >= minMs && poses.size >= count) || passed > 10_000) resolve([...poses]);
          else requestAnimationFrame(step);
        };
        step();
      }),
    [sessionId, ms, min] as const,
  );
  expect(seen.length).toBeGreaterThanOrEqual(min);
  for (const pose of seen) expect(pose).toMatch(wanted);
}

test("T1: dance is shown to the other player, and walking stops it", async ({ browser }) => {
  const hostName = uniqueUser("dh");
  const guestName = uniqueUser("dg");

  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    // Host: Linh, creates the room.
    await joinAsHost(host, hostName, "Linh");
    const roomId = await host.evaluate(() => (window as { __GAME__?: { room: { roomId: string } } }).__GAME__!.room.roomId);
    const hostId = await sessionIdOf(host);

    // Guest: Khoa, joins the same room.
    await joinAsGuest(guest, roomId, guestName, "Khoa");
    const guestId = await sessionIdOf(guest);
    await expect.poll(() => dancingOf(guest, hostId)).toBe(false);

    // 1. The button shows for the host's character, and the sprite is the walking art.
    await expect(host.locator("#dance-btn")).toBeVisible();
    await expect(host.locator("#dance-btn")).toHaveText("💃 Múa");
    expect(await drawnOf(host, hostId)).toBe("linh walk");

    // 2. Click to dance.
    await host.locator("#dance-btn").click();

    // 3. The guest sees the host dancing.
    await expect.poll(() => dancingOf(guest, hostId)).toBe(true);

    // 4. Both pages draw the dance sheet, and the frame advances.
    await expect.poll(() => drawnOf(host, hostId)).toBe("linh dance");
    await expect.poll(() => drawnOf(guest, hostId)).toBe("linh dance");
    await expectPoses(host, hostId, /^dance_[0-5]$/, 1000);
    await expectPoses(guest, hostId, /^dance_[0-5]$/, 600);

    // The guest's own button shows for Khoa.
    await expect(guest.locator("#dance-btn")).toBeVisible();

    // 5. Click again: the label flips, dancing stops on both pages and the walking art comes back.
    await expect(host.locator("#dance-btn")).toHaveText("⏹ Dừng múa");
    await host.locator("#dance-btn").click();
    await expect.poll(() => dancingOf(host, hostId)).toBe(false);
    await expect.poll(() => dancingOf(guest, hostId)).toBe(false);
    await expect.poll(() => drawnOf(host, hostId)).toBe("linh walk");
    await expect.poll(() => drawnOf(guest, hostId)).toBe("linh walk");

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

test("T2: every character has the dance button and the server accepts it", async ({ browser }) => {
  for (const base of ["Mai", "Linh", "Khoa", "Tuấn"] as const) {
    const context = await browser.newContext();
    const page = await context.newPage();
    try {
      await joinAsHost(page, uniqueUser("dn"), base);
      const sessionId = await sessionIdOf(page);
      await expect(page.locator("#dance-btn")).toBeVisible();
      await send(page, "dance");
      await expect.poll(() => dancingOf(page, sessionId)).toBe(true);
      await expect(page.locator("#dance-btn")).toContainText("⏹");
    } finally {
      await context.close();
    }
  }
});

test("tantrum T1: crying is shown to the other player, and dance, walking and the toggle stop it", async ({ browser }) => {
  const hostName = uniqueUser("th");
  const guestName = uniqueUser("tg");

  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    // Host: Linh, creates the room.
    await joinAsHost(host, hostName, "Linh");
    const roomId = await host.evaluate(() => (window as { __GAME__?: { room: { roomId: string } } }).__GAME__!.room.roomId);
    const hostId = await sessionIdOf(host);

    // Guest: Khoa, joins the same room.
    await joinAsGuest(guest, roomId, guestName, "Khoa");
    await expect.poll(() => tantrumOf(guest, hostId)).toBe(false);

    // 1. The button shows for the host's character, with the crying label, and the sprite is the walking art.
    await expect(host.locator("#tantrum-btn")).toBeVisible();
    await expect(host.locator("#tantrum-btn")).toHaveText("😭 Ăn vạ");
    expect(await drawnOf(host, hostId)).toBe("linh walk");

    // 2. Click to cry.
    await host.locator("#tantrum-btn").click();

    // 3. The guest sees the host crying.
    await expect.poll(() => tantrumOf(guest, hostId)).toBe(true);

    // 4. Both pages draw the tantrum sheet, and the frame advances.
    await expect.poll(() => drawnOf(host, hostId)).toBe("linh cry");
    await expect.poll(() => drawnOf(guest, hostId)).toBe("linh cry");
    await expectPoses(host, hostId, /^cry_[01]$/, 1000);
    await expectPoses(guest, hostId, /^cry_[01]$/, 600);

    // The guest's own button shows for Khoa, and the two buttons do not overlap.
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
    await expect.poll(() => drawnOf(host, hostId)).toBe("linh dance");
    await expect.poll(() => drawnOf(guest, hostId)).toBe("linh dance");

    // 6. Click the crying button while dancing: the dance stops and the crying starts.
    await host.locator("#tantrum-btn").click();
    await expect.poll(() => dancingOf(host, hostId)).toBe(false);
    await expect.poll(() => tantrumOf(host, hostId)).toBe(true);

    // 7. Click again: crying stops and the walking art comes back.
    await host.locator("#tantrum-btn").click();
    await expect.poll(() => tantrumOf(host, hostId)).toBe(false);
    await expect.poll(() => drawnOf(host, hostId)).toBe("linh walk");
    await expect.poll(() => drawnOf(guest, hostId)).toBe("linh walk");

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

test("tantrum T2: every character has the tantrum button and the server accepts it", async ({ browser }) => {
  for (const base of ["Mai", "Linh", "Khoa", "Tuấn"] as const) {
    const context = await browser.newContext();
    const page = await context.newPage();
    try {
      await joinAsHost(page, uniqueUser("tn"), base);
      const sessionId = await sessionIdOf(page);
      await expect(page.locator("#tantrum-btn")).toBeVisible();
      await send(page, "tantrum");
      await expect.poll(() => tantrumOf(page, sessionId)).toBe(true);
      await expect(page.locator("#tantrum-btn")).toContainText("⏹");
    } finally {
      await context.close();
    }
  }
});

test("sleep T1: sleep is shown to the other player, and dance, crying, walking and the toggle stop it", async ({ browser }) => {
  const hostName = uniqueUser("sh");
  const guestName = uniqueUser("sg");

  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    // Host: Linh, creates the room.
    await joinAsHost(host, hostName, "Linh");
    const roomId = await host.evaluate(() => (window as { __GAME__?: { room: { roomId: string } } }).__GAME__!.room.roomId);
    const hostId = await sessionIdOf(host);

    // Guest: Khoa, joins the same room.
    await joinAsGuest(guest, roomId, guestName, "Khoa");
    await expect.poll(() => sleepingOf(guest, hostId)).toBe(false);

    // 1. The button shows for the host's character, and the sprite is the walking art.
    await expect(host.locator("#sleep-btn")).toBeVisible();
    await expect(host.locator("#sleep-btn")).toHaveText("😴 Ngủ");
    expect(await drawnOf(host, hostId)).toBe("linh walk");

    // 2. Click to sleep.
    await host.locator("#sleep-btn").click();

    // 3. The guest sees the host asleep.
    await expect.poll(() => sleepingOf(guest, hostId)).toBe(true);

    // 4. Both pages draw the host asleep.
    await expect.poll(() => drawnOf(host, hostId)).toBe("linh sleep");
    await expect.poll(() => drawnOf(guest, hostId)).toBe("linh sleep");
    await expectPoses(host, hostId, /^sleep_0$/, 1000, 1);
    await expectPoses(guest, hostId, /^sleep_0$/, 600, 1);

    // The guest's own button shows for Khoa, and the three buttons in the action bar do not overlap.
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
    await expect.poll(() => drawnOf(guest, hostId)).toBe("linh dance");

    // 6. Sleep while dancing: the dance stops. Then crying: the sleep stops and the crying starts.
    await host.locator("#sleep-btn").click();
    await expect.poll(() => dancingOf(host, hostId)).toBe(false);
    await expect.poll(() => sleepingOf(host, hostId)).toBe(true);
    await host.locator("#tantrum-btn").click();
    await expect.poll(() => sleepingOf(host, hostId)).toBe(false);
    await expect.poll(() => tantrumOf(host, hostId)).toBe(true);

    // 7. Sleep, then click again: sleeping stops and the walking art comes back.
    await host.locator("#sleep-btn").click();
    await expect.poll(() => sleepingOf(host, hostId)).toBe(true);
    await host.locator("#sleep-btn").click();
    await expect.poll(() => sleepingOf(host, hostId)).toBe(false);
    await expect.poll(() => drawnOf(host, hostId)).toBe("linh walk");
    await expect.poll(() => drawnOf(guest, hostId)).toBe("linh walk");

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

test("sleep T2: every character has the sleep button and the server accepts it", async ({ browser }) => {
  for (const base of ["Mai", "Linh", "Khoa", "Tuấn"] as const) {
    const context = await browser.newContext();
    const page = await context.newPage();
    try {
      await joinAsHost(page, uniqueUser("sn"), base);
      const sessionId = await sessionIdOf(page);
      await expect(page.locator("#sleep-btn")).toBeVisible();
      await send(page, "sleep");
      await expect.poll(() => sleepingOf(page, sessionId)).toBe(true);
      await expect(page.locator("#sleep-btn")).toContainText("⏹");
    } finally {
      await context.close();
    }
  }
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

test("carry T1: Linh carries Khoa, both see the same sprite, the rider follows, and putting down ends it", async ({ browser }) => {
  const hostName = uniqueUser("ch");
  const guestName = uniqueUser("cg");

  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    // Host: Linh, creates the room.
    await joinAsHost(host, hostName, "Linh");
    const roomId = await host.evaluate(() => (window as { __GAME__?: { room: { roomId: string } } }).__GAME__!.room.roomId);
    const hostId = await sessionIdOf(host);

    // Guest: Khoa, joins the same room.
    await joinAsGuest(guest, roomId, guestName, "Khoa");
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

    // 4. Both pages draw the carry sheet on the carrier, standing still.
    await expect.poll(() => drawnOf(host, hostId)).toBe("linh carry");
    await expect.poll(() => drawnOf(guest, hostId)).toBe("linh carry");
    await expectPoses(host, hostId, /^carry_1$/, 300, 1);
    await expectPoses(guest, hostId, /^carry_1$/, 300, 1);
    await expect(host.locator("#carry-btn")).toHaveText("⬇ Thả xuống");
    await expect(guest.locator("#carry-btn")).toHaveText("⬇ Xuống");

    // 5. The host walks: the carrier's frames stay in the walking cycle (carry_0..2), and the rider follows.
    const riderBefore = (await positionOf(guest, guestId))?.x ?? 0;
    await host.keyboard.down("d");
    await expectPoses(host, hostId, /^carry_[012]$/, 500);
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

    // 8. Both pages clear the pair, and the carrier goes back to the walking art.
    await expect.poll(() => carryOf(host, hostId)).toEqual({ carrying: "", carriedBy: "" });
    await expect.poll(() => carryOf(guest, guestId)).toEqual({ carrying: "", carriedBy: "" });
    await expect.poll(() => drawnOf(host, hostId)).toBe("linh walk");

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

test("carry T2: Khoa carries Linh, a far player is refused, and the carrier puts down with the same button", async ({ browser }) => {
  const hostName = uniqueUser("kh");
  const guestName = uniqueUser("kg");

  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    // Host: Linh, creates the room.
    await joinAsHost(host, hostName, "Linh");
    const roomId = await host.evaluate(() => (window as { __GAME__?: { room: { roomId: string } } }).__GAME__!.room.roomId);
    const hostId = await sessionIdOf(host);

    // Guest: Khoa, joins the same room.
    await joinAsGuest(guest, roomId, guestName, "Khoa");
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

    // 4. The guest carries the host (Khoa carries Linh).
    await guest.locator("#carry-btn").click();
    await expect.poll(async () => (await carryOf(guest, guestId))?.carrying).toBe(hostId);
    await expect.poll(async () => (await carryOf(host, hostId))?.carriedBy).toBe(guestId);
    await expect.poll(() => drawnOf(guest, guestId)).toBe("khoa carry");
    await expect(guest.locator("#carry-btn")).toHaveText("⬇ Thả xuống");
    await expect(host.locator("#carry-btn")).toHaveText("⬇ Xuống");

    // 5. The carrier clicks again: the pair is cleared on both pages.
    await guest.locator("#carry-btn").click();
    await expect.poll(() => carryOf(guest, guestId)).toEqual({ carrying: "", carriedBy: "" });
    await expect.poll(() => carryOf(host, hostId)).toEqual({ carrying: "", carriedBy: "" });
    await expect.poll(() => drawnOf(guest, guestId)).toBe("khoa walk");
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("carry T3: two players with the same character can carry each other", async ({ browser }) => {
  const hostName = uniqueUser("nh");
  const guestName = uniqueUser("ng");

  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    // Host: Linh, creates the room.
    await joinAsHost(host, hostName, "Linh");
    const roomId = await host.evaluate(() => (window as { __GAME__?: { room: { roomId: string } } }).__GAME__!.room.roomId);
    const hostId = await sessionIdOf(host);

    // Guest: Linh too (Cô bé dơi).
    await joinAsGuest(guest, roomId, guestName, "Linh");
    const guestId = await sessionIdOf(guest);

    // 1. The host clicks carry: both pages agree and draw it.
    await host.locator("#carry-btn").click();
    await expect.poll(() => carryOf(host, hostId)).toEqual({ carrying: guestId, carriedBy: "" });
    await expect.poll(() => carryOf(guest, guestId)).toEqual({ carrying: "", carriedBy: hostId });
    await expect.poll(() => drawnOf(guest, hostId)).toBe("linh carry");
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

test("cradle T1: Khoa holds Linh, both see the same sprite, the held player follows, and the same button puts her down", async ({ browser }) => {
  const hostName = uniqueUser("bh");
  const guestName = uniqueUser("bg");

  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    // Host: Linh, creates the room.
    await joinAsHost(host, hostName, "Linh");
    const roomId = await host.evaluate(() => (window as { __GAME__?: { room: { roomId: string } } }).__GAME__!.room.roomId);
    const hostId = await sessionIdOf(host);

    // Guest: Khoa, joins the same room.
    await joinAsGuest(guest, roomId, guestName, "Khoa");
    const guestId = await sessionIdOf(guest);
    await expect.poll(() => carryOf(guest, hostId)).toEqual({ carrying: "", carriedBy: "" });

    // 1. Both buttons show with the cradle label.
    await expect(host.locator("#cradle-btn")).toBeVisible();
    await expect(host.locator("#cradle-btn")).toHaveText("🤲 Bế");
    await expect(guest.locator("#cradle-btn")).toBeVisible();
    await expect(guest.locator("#cradle-btn")).toHaveText("🤲 Bế");

    // 2. The guest clicks to hold the host: whoever presses holds the other one.
    await guest.locator("#cradle-btn").click();

    // 3. Both pages agree on the pair, and the carrier holds with arms.
    await expect.poll(async () => (await carryOf(host, hostId))?.carriedBy).toBe(guestId);
    await expect.poll(async () => (await carryOf(guest, guestId))?.carrying).toBe(hostId);
    await expect.poll(async () => (await carryOf(guest, guestId))?.carriedBy).toBe("");
    await expect.poll(() => carryArmsOf(guest, guestId)).toBe(true);
    await expect.poll(() => carryArmsOf(host, guestId)).toBe(true);

    // 4. Both pages draw the cradle sheet on the carrier, standing still.
    await expect.poll(() => drawnOf(host, guestId)).toBe("khoa cradle");
    await expect.poll(() => drawnOf(guest, guestId)).toBe("khoa cradle");
    await expectPoses(host, guestId, /^cradle_1$/, 300, 1);
    await expectPoses(guest, guestId, /^cradle_1$/, 300, 1);
    await expect(host.locator("#carry-btn")).toBeHidden();
    await expect(guest.locator("#carry-btn")).toBeHidden();
    await expect(guest.locator("#cradle-btn")).toHaveText("⬇ Thả xuống");
    await expect(host.locator("#cradle-btn")).toHaveText("⬇ Xuống");

    // 5. The carrier walks: the carrier's frames stay in the walking cycle (cradle_0..2), and the held player follows.
    const heldBefore = (await positionOf(guest, hostId))?.x ?? 0;
    await guest.keyboard.down("d");
    await expectPoses(guest, guestId, /^cradle_[012]$/, 500);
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

    // 8. Both pages clear the pair, and the carrier goes back to the walking art.
    await expect.poll(() => carryOf(host, hostId)).toEqual({ carrying: "", carriedBy: "" });
    await expect.poll(() => carryOf(guest, guestId)).toEqual({ carrying: "", carriedBy: "" });
    await expect.poll(() => carryArmsOf(guest, guestId)).toBe(false);
    await expect.poll(() => drawnOf(guest, guestId)).toBe("khoa walk");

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

test("cradle T2: a far player is refused, and the carrier puts her down with the same button", async ({ browser }) => {
  const hostName = uniqueUser("ah");
  const guestName = uniqueUser("ag");

  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    // Host: Linh, creates the room.
    await joinAsHost(host, hostName, "Linh");
    const roomId = await host.evaluate(() => (window as { __GAME__?: { room: { roomId: string } } }).__GAME__!.room.roomId);
    const hostId = await sessionIdOf(host);

    // Guest: Khoa, joins the same room.
    await joinAsGuest(guest, roomId, guestName, "Khoa");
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

    // 4. The guest holds the host (whoever presses holds).
    await guest.locator("#cradle-btn").click();
    await expect.poll(async () => (await carryOf(guest, guestId))?.carrying).toBe(hostId);
    await expect.poll(async () => (await carryOf(host, hostId))?.carriedBy).toBe(guestId);
    await expect.poll(() => carryArmsOf(guest, guestId)).toBe(true);
    await expect.poll(() => drawnOf(guest, guestId)).toBe("khoa cradle");
    await expect(guest.locator("#cradle-btn")).toHaveText("⬇ Thả xuống");
    await expect(host.locator("#cradle-btn")).toHaveText("⬇ Xuống");

    // 5. The carrier clicks again: the pair is cleared on both pages.
    await guest.locator("#cradle-btn").click();
    await expect.poll(() => carryOf(guest, guestId)).toEqual({ carrying: "", carriedBy: "" });
    await expect.poll(() => carryOf(host, hostId)).toEqual({ carrying: "", carriedBy: "" });
    await expect.poll(() => carryArmsOf(guest, guestId)).toBe(false);
    await expect.poll(() => drawnOf(guest, guestId)).toBe("khoa walk");
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("cradle T3: a carrier cannot switch to piggyback, and two players with the same character can hold each other", async ({ browser }) => {
  // Case A: Khoa holds Linh, then sends the piggyback toggle.
  {
    const hostName = uniqueUser("oh");
    const guestName = uniqueUser("og");

    const hostCtx = await browser.newContext();
    const guestCtx = await browser.newContext();
    const host = await hostCtx.newPage();
    const guest = await guestCtx.newPage();
    try {
      await joinAsHost(host, hostName, "Linh");
      const roomId = await host.evaluate(() => (window as { __GAME__?: { room: { roomId: string } } }).__GAME__!.room.roomId);
      const hostId = await sessionIdOf(host);

      await joinAsGuest(guest, roomId, guestName, "Khoa");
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
      expect(await drawnOf(guest, guestId)).not.toBe("khoa carry");
      expect(await drawnOf(host, guestId)).not.toBe("khoa carry");
    } finally {
      await hostCtx.close();
      await guestCtx.close();
    }
  }

  // Case B: two Linhs in a new room.
  {
    const hostName = uniqueUser("nh");
    const guestName = uniqueUser("ng");

    const hostCtx = await browser.newContext();
    const guestCtx = await browser.newContext();
    const host = await hostCtx.newPage();
    const guest = await guestCtx.newPage();
    try {
      // Host: Linh, creates the room.
      await joinAsHost(host, hostName, "Linh");
      const roomId = await host.evaluate(() => (window as { __GAME__?: { room: { roomId: string } } }).__GAME__!.room.roomId);
      const hostId = await sessionIdOf(host);

      // Guest: Linh too (Cô bé dơi).
      await joinAsGuest(guest, roomId, guestName, "Linh");
      const guestId = await sessionIdOf(guest);

      // 3. The host clicks the cradle button and holds the guest.
      await host.locator("#cradle-btn").click();
      await expect.poll(() => carryOf(host, hostId)).toEqual({ carrying: guestId, carriedBy: "" });
      await expect.poll(() => carryOf(guest, guestId)).toEqual({ carrying: "", carriedBy: hostId });
      await expect.poll(() => carryArmsOf(guest, hostId)).toBe(true);
      await expect.poll(() => drawnOf(guest, hostId)).toBe("linh cradle");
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

test("hug T1: Linh hugs Khoa, both see the same sprite, and walking ends the hug", async ({ browser }) => {
  const hostName = uniqueUser("oh");
  const guestName = uniqueUser("og");

  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    // Host: Linh, creates the room.
    await joinAsHost(host, hostName, "Linh");
    const roomId = await host.evaluate(() => (window as { __GAME__?: { room: { roomId: string } } }).__GAME__!.room.roomId);
    const hostId = await sessionIdOf(host);

    // Guest: Khoa, joins the same room.
    await joinAsGuest(guest, roomId, guestName, "Khoa");
    const guestId = await sessionIdOf(guest);
    // The player with the smaller sessionId draws the hug sprite for both.
    const anchorId = [hostId, guestId].sort()[0];
    const anchor = anchorId === hostId ? "linh" : "khoa";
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

    // 4. Both pages draw the hug sheet on the anchor.
    await expect.poll(() => drawnOf(host, anchorId)).toBe(`${anchor} hug`);
    await expect.poll(() => drawnOf(guest, anchorId)).toBe(`${anchor} hug`);
    await expectPoses(host, anchorId, /^hug_0$/, 1000, 1);
    await expectPoses(guest, anchorId, /^hug_0$/, 600, 1);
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

    // 7. Both pages clear the pair, the sprite goes back to the walking art and the button shows the hug label again.
    await expect.poll(() => hugOf(host, hostId)).toBe("");
    await guest.keyboard.up("d");
    await expect.poll(() => hugOf(guest, guestId)).toBe("");
    await expect.poll(() => drawnOf(host, anchorId)).toBe(`${anchor} walk`);
    await expect.poll(() => drawnOf(guest, anchorId)).toBe(`${anchor} walk`);
    await expect(host.locator("#hug-btn")).toHaveText("🤗 Ôm");
    await expect(guest.locator("#hug-btn")).toHaveText("🤗 Ôm");
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("hug T2: Khoa hugs Linh, a far player is refused, and either player ends the hug with the same button", async ({ browser }) => {
  const hostName = uniqueUser("ph");
  const guestName = uniqueUser("pg");

  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    // Host: Linh, creates the room.
    await joinAsHost(host, hostName, "Linh");
    const roomId = await host.evaluate(() => (window as { __GAME__?: { room: { roomId: string } } }).__GAME__!.room.roomId);
    const hostId = await sessionIdOf(host);

    // Guest: Khoa, joins the same room.
    await joinAsGuest(guest, roomId, guestName, "Khoa");
    const guestId = await sessionIdOf(guest);
    const anchorId = [hostId, guestId].sort()[0];
    const anchor = anchorId === hostId ? "linh" : "khoa";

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

    // 4. The guest hugs the host (Khoa with Linh): both pages agree and draw the hug sheet.
    await guest.locator("#hug-btn").click();
    await expect.poll(() => hugOf(guest, guestId)).toBe(hostId);
    await expect.poll(() => hugOf(host, hostId)).toBe(guestId);
    await expect.poll(() => drawnOf(guest, anchorId)).toBe(`${anchor} hug`);
    await expect.poll(() => drawnOf(host, anchorId)).toBe(`${anchor} hug`);
    await expect(guest.locator("#hug-btn")).toHaveText("✋ Buông ra");
    await expect(host.locator("#hug-btn")).toHaveText("✋ Buông ra");

    // 5. The host clicks the same button to let go: the hug is cleared on both pages.
    await host.locator("#hug-btn").click();
    await expect.poll(() => hugOf(host, hostId)).toBe("");
    await expect.poll(() => hugOf(guest, guestId)).toBe("");
    await expect.poll(() => drawnOf(guest, anchorId)).toBe(`${anchor} walk`);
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

test("kiss T1: Linh kisses Khoa, both see the same sprite, and walking ends the kiss", async ({ browser }) => {
  const hostName = uniqueUser("kih");
  const guestName = uniqueUser("kig");

  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    // Host: Linh, creates the room.
    await joinAsHost(host, hostName, "Linh");
    const roomId = await host.evaluate(() => (window as { __GAME__?: { room: { roomId: string } } }).__GAME__!.room.roomId);
    const hostId = await sessionIdOf(host);

    // Guest: Khoa, joins the same room.
    await joinAsGuest(guest, roomId, guestName, "Khoa");
    const guestId = await sessionIdOf(guest);
    // The player with the smaller sessionId draws the kiss sprite for both.
    const anchorId = [hostId, guestId].sort()[0];
    const anchor = anchorId === hostId ? "linh" : "khoa";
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

    // 4. Both pages draw the kiss sheet on the anchor.
    await expect.poll(() => drawnOf(host, anchorId)).toBe(`${anchor} kiss`);
    await expect.poll(() => drawnOf(guest, anchorId)).toBe(`${anchor} kiss`);
    await expectPoses(host, anchorId, /^kiss_0$/, 1000, 1);
    await expectPoses(guest, anchorId, /^kiss_0$/, 600, 1);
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

    // 7. Both pages clear the pair, the sprite goes back to the walking art and the button shows the kiss label again.
    await expect.poll(() => kissOf(host, hostId)).toBe("");
    await expect.poll(() => kissOf(guest, guestId)).toBe("");
    await expect.poll(() => drawnOf(host, anchorId)).toBe(`${anchor} walk`);
    await expect.poll(() => drawnOf(guest, anchorId)).toBe(`${anchor} walk`);
    await expect(host.locator("#kiss-btn")).toHaveText("😘 Hôn");
    await expect(guest.locator("#kiss-btn")).toHaveText("😘 Hôn");
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("kiss T2: Khoa kisses Linh, a far player is refused, a hug is refused during a kiss, and either player ends the kiss with the same button", async ({ browser }) => {
  const hostName = uniqueUser("kph");
  const guestName = uniqueUser("kpg");

  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    // Host: Linh, creates the room.
    await joinAsHost(host, hostName, "Linh");
    const roomId = await host.evaluate(() => (window as { __GAME__?: { room: { roomId: string } } }).__GAME__!.room.roomId);
    const hostId = await sessionIdOf(host);

    // Guest: Khoa, joins the same room.
    await joinAsGuest(guest, roomId, guestName, "Khoa");
    const guestId = await sessionIdOf(guest);
    const anchorId = [hostId, guestId].sort()[0];
    const anchor = anchorId === hostId ? "linh" : "khoa";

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

    // 4. The guest kisses the host (Khoa with Linh): both pages agree and draw the kiss sheet.
    await guest.locator("#kiss-btn").click();
    await expect.poll(() => kissOf(guest, guestId)).toBe(hostId);
    await expect.poll(() => kissOf(host, hostId)).toBe(guestId);
    await expect.poll(() => drawnOf(guest, anchorId)).toBe(`${anchor} kiss`);
    await expect.poll(() => drawnOf(host, anchorId)).toBe(`${anchor} kiss`);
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
    await expect.poll(() => drawnOf(guest, anchorId)).toBe(`${anchor} walk`);
    await expect(guest.locator("#kiss-btn")).toHaveText("😘 Hôn");
    await expect(host.locator("#kiss-btn")).toHaveText("😘 Hôn");
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});
