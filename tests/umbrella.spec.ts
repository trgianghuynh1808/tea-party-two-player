import { expect, test, type Page } from "@playwright/test";
import { joinAsHost } from "./helpers";

/**
 * Umbrella while it rains (task .agents/tasks/2026-12-06-task-142-toi-muon-khi-thoi-tiet-mua-nhan-vat-se-c.md):
 * - T1: the umbrella shows only when it rains (spring night) and the player stands outdoors.
 * - T2: a carried or cradled player holds the umbrella; the carrier's view draws it over the rider's head.
 */

/** Usernames are at most 16 characters (USERNAME_MAX). */
const uniqueUser = (tag: string) => `${tag}${Date.now()}`;

/** Pick a character in the first-time picker and confirm it (same flow as tests/dance.spec.ts). */
async function selectAndConfirm(page: Page, gender: "female" | "male", name: string): Promise<void> {
  await page.locator(`.gender-tab[data-gender="${gender}"]`).click();
  const option = page.locator("#char-picker .char-option", { hasText: name });
  await expect(option).toHaveCount(1);
  await option.click();
  await expect(option).toHaveAttribute("aria-checked", "true");
  await page.locator("#confirm-character-btn").click();
  await expect(page.locator("#character-step")).toBeHidden();
}

/** Join an existing room as a guest who picks a character (same flow as tests/dance.spec.ts). */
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

const carryOf = (page: Page, sessionId: string) =>
  page
    .evaluate(
      (id) =>
        (window as { __GAME__?: { state: { players: Map<string, { carrying: string; carriedBy: string }> } } }).__GAME__?.state.players.get(id) ?? null,
      sessionId,
    )
    .then((p) => (p ? { carrying: p.carrying, carriedBy: p.carriedBy } : null));

const carryArmsOf = (page: Page, sessionId: string) =>
  page.evaluate(
    (id) => (window as { __GAME__?: { state: { players: Map<string, { carryArms: boolean }> } } }).__GAME__?.state.players.get(id)?.carryArms ?? null,
    sessionId,
  );

type UmbrellaInfo = { visible: boolean; onRider: boolean; textureKey: string } | null;

const umbrellaOf = (page: Page, sessionId: string) =>
  page.evaluate(
    (id) => (window as { __GAME__?: { umbrella(s: string): UmbrellaInfo } }).__GAME__?.umbrella(id) ?? null,
    sessionId,
  );

const outdoorOf = (page: Page) =>
  page.evaluate(() => (window as { __GAME__?: { weatherRender(): { outdoor: boolean } | null } }).__GAME__?.weatherRender()?.outdoor ?? null);

/** Ask the server to show a slot, then wait until the synced state shows it on this page. */
async function setSlot(page: Page, slot: number): Promise<void> {
  await send(page, "debug_weather", { slot });
  await page.waitForFunction(
    (s) => (window as { __GAME__?: { state: { weatherSlot: number } } }).__GAME__?.state.weatherSlot === s,
    slot,
  );
}

test("T1: umbrella shows only while it rains and the player stands outdoors", async ({ page }) => {
  await joinAsHost(page, uniqueUser("um"));
  await page.waitForFunction(() => (window as { __GAME__?: { weatherRender(): unknown } }).__GAME__?.weatherRender() != null);
  const id = await sessionIdOf(page);

  // Step 1: the yard, spring day (no rain).
  await send(page, "debug_warp", { x: 480, y: 1400 });
  await page.waitForFunction(() => (window as { __GAME__?: { weatherRender(): { outdoor: boolean } | null } }).__GAME__?.weatherRender()?.outdoor === true);
  await setSlot(page, 0);
  expect((await umbrellaOf(page, id))?.visible).toBe(false);

  // Step 2: spring night (rain), still in the yard.
  await setSlot(page, 1);
  await expect.poll(async () => (await umbrellaOf(page, id))?.visible).toBe(true);
  expect((await umbrellaOf(page, id))?.onRider).toBe(false);

  // Step 3: indoors in the shop, still raining: no umbrella.
  await send(page, "debug_warp", { x: 480, y: 300 });
  await page.waitForFunction(() => (window as { __GAME__?: { weatherRender(): { outdoor: boolean } | null } }).__GAME__?.weatherRender()?.outdoor === false);
  await expect.poll(async () => (await umbrellaOf(page, id))?.visible).toBe(false);

  // Step 4: back in the yard, summer day (rain over): no umbrella.
  await send(page, "debug_warp", { x: 480, y: 1400 });
  await page.waitForFunction(() => (window as { __GAME__?: { weatherRender(): { outdoor: boolean } | null } }).__GAME__?.weatherRender()?.outdoor === true);
  await setSlot(page, 2);
  await expect.poll(async () => (await umbrellaOf(page, id))?.visible).toBe(false);
});

test("T2: a carried or cradled player holds the umbrella, and the carrier draws it over the rider's head", async ({ browser }) => {
  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    // Host: bat_girl (Cô bé dơi), creates the room.
    await host.goto("/?test=1");
    await host.locator("#username-input").fill(uniqueUser("uh"));
    await host.locator("#name-form button[type=submit]").click();
    await selectAndConfirm(host, "female", "Cô bé dơi");
    await host.locator("#lobby-main").waitFor();
    await host.locator("#create-btn").click();
    await host.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
    const roomId = await host.evaluate(() => (window as { __GAME__?: { room: { roomId: string } } }).__GAME__!.room.roomId);
    const hostId = await sessionIdOf(host);

    // Guest: potion_boy (Cậu bé pha thuốc), joins the same room.
    await joinAsGuest(guest, roomId, uniqueUser("ug"), "male", "Cậu bé pha thuốc");
    const guestId = await sessionIdOf(guest);

    // Both players outdoors in the yard, close together; then it rains.
    await send(host, "debug_warp", { x: 480, y: 1400 });
    await send(guest, "debug_warp", { x: 520, y: 1400 });
    await expect.poll(() => outdoorOf(host)).toBe(true);
    await expect.poll(() => outdoorOf(guest)).toBe(true);
    await setSlot(host, 1);
    await guest.waitForFunction(
      () => (window as { __GAME__?: { state: { weatherSlot: number } } }).__GAME__?.state.weatherSlot === 1,
    );

    // Step 1: both players hold their own umbrella.
    await expect.poll(async () => (await umbrellaOf(host, hostId))?.visible).toBe(true);
    await expect.poll(async () => (await umbrellaOf(guest, guestId))?.visible).toBe(true);

    // Step 2: the guest (potion_boy) carries the host (bat_girl).
    await send(guest, "carry");
    await expect.poll(async () => (await carryOf(guest, hostId))?.carriedBy).toBe(guestId);

    // Step 3: the carrier's view draws the umbrella over the rider's head; the rider's view is hidden.
    await expect.poll(async () => (await umbrellaOf(guest, guestId))?.onRider).toBe(true);
    expect((await umbrellaOf(guest, guestId))?.visible).toBe(true);
    expect((await umbrellaOf(guest, hostId))?.visible).toBe(false);

    // Step 4: put the carry down: both hold their own umbrella again, then the guest picks the host up in the arms.
    await send(guest, "carry");
    await expect.poll(async () => (await carryOf(guest, hostId))?.carriedBy).toBe("");
    await expect.poll(async () => (await umbrellaOf(host, hostId))?.visible).toBe(true);
    await expect.poll(async () => (await umbrellaOf(guest, guestId))?.visible).toBe(true);
    expect((await umbrellaOf(guest, guestId))?.onRider).toBe(false);
    await send(guest, "cradle");
    await expect.poll(() => carryArmsOf(guest, guestId)).toBe(true);

    // Step 5: cradled: same as step 3.
    await expect.poll(async () => (await umbrellaOf(guest, guestId))?.onRider).toBe(true);
    expect((await umbrellaOf(guest, guestId))?.visible).toBe(true);
    expect((await umbrellaOf(guest, hostId))?.visible).toBe(false);
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});
