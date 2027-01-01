import { rm } from "node:fs/promises";
import { expect, test, type Browser, type BrowserContext, type BrowserContextOptions, type Page } from "@playwright/test";
import { CHAT_CLOSED, CHAT_CONVERSATION, CHAT_MESSAGE, CHAT_READY, CHAT_RESULT, CHAT_STATE, MINIGAME_ENTER_ZONE, MINIGAME_GATE_DOOR_X, POND, POND_ENTRY_SPAWN, type ChatMessage, type ChatMessageEvent } from "@boba/shared";
import { ChatLink } from "../client/src/ui/chatLink";
import { joinAsGuest, joinAsHost, shopFile, submitPlayerName, userFile } from "./helpers";
import { TEST_CLIENT_URL } from "./ports";

/**
 * Chat:
 * - T1: two people in one room: general and private messages arrive at once, with bubbles and unread numbers; text is never HTML.
 * - T2: written to someone offline: they see it, with its number, when they come (in the lobby), and after a refresh.
 * - T3: typing "wasd e" (Space, R, Delete too) doesn't move the character; Enter opens and sends, Esc closes, keys go back to the game.
 * - T4: phones (844x390, 360x800 turned) and a narrow window: button and window fit, the keyboard doesn't cover the input.
 * - T5: too long, too fast: said so, and what was typed stays.
 * - T6: the friendship ends: the conversation closes. In the climb the button moves into ☰.
 * - T7: ChatLink alone: nothing is sent before CHAT_READY of that connection; reconnecting; what counts as unread.
 * - T8: both speak at the pond and in the climb: bubbles cover nobody, no HUD and not each other; on a phone the window closes
 *   when the climb starts and keeps what was typed, on a computer it stays clear of the climbers.
 * - T9: with a server that doesn't know the chat there are no chat buttons.
 * Other spec files may run on the same server: numbers of the general channel are never compared exactly.
 */

let userSeq = 0;
const uniqueUser = () => `ch-${Date.now().toString(36)}-${userSeq++}`;
const SHOTS = ".claude/screenshots";

type Hook = { room: { roomId: string; sessionId: string }; playerRender(id: string): { x: number; y: number; nameY: number }; playerScreenPoint(id: string): { x: number; y: number }; worldToScreen(x: number, y: number): { x: number; y: number }; state: { players: Map<string, unknown> }; send(type: string, payload?: unknown): void };
type Win = Window & { __GAME__?: Hook };
type Open = (options?: BrowserContextOptions) => Promise<Page>;

async function withPlayers(browser: Browser, count: number, body: (names: string[], open: Open) => Promise<void>) {
  const names = Array.from({ length: count }, uniqueUser);
  const contexts: BrowserContext[] = [];
  try {
    await body(names, async (options) => {
      const context = await browser.newContext({ baseURL: TEST_CLIENT_URL, viewport: { width: 1280, height: 720 }, ...options });
      contexts.push(context);
      const page = await context.newPage();
      // The first tap would go fullscreen and resize the page.
      await page.addInitScript(() => {
        Element.prototype.requestFullscreen = () => Promise.reject(new Error("off in tests"));
      });
      return page;
    });
  } finally {
    for (const context of contexts) await context.close();
    for (const name of names) for (const file of [shopFile(name), userFile(name)]) await rm(file, { force: true });
  }
}

async function inLobby(page: Page, name: string) {
  await page.goto("/?test=1");
  await submitPlayerName(page, name);
  await expect(page.locator("#lobby-main")).toBeVisible();
}

async function playing(page: Page) {
  await expect(page.locator("#game-loading")).toBeHidden({ timeout: 30_000 });
  const hide = page.locator("#shift-overlay .link-btn");
  if (await hide.isVisible()) await hide.click();
}

const roomOf = (page: Page) => page.evaluate(() => (window as Win).__GAME__!.room.roomId);
const position = (page: Page) =>
  page.evaluate(() => {
    const g = (window as Win).__GAME__!;
    const { x, y } = g.playerRender(g.room.sessionId);
    return [Math.round(x), Math.round(y)];
  });

const row = (page: Page, name: string) => page.locator(`.friend-row[data-name="${name}"]`);
const panel = (page: Page) => page.locator("#chat-panel");
const tab = (page: Page, name: string) => page.locator(`.chat-tab[data-place="${name}"]`);
const messages = (page: Page) => page.locator(".chat-message p");
const input = (page: Page) => page.locator(".chat-input");

/** `a` asks, `b` (online too) agrees. Both may be in the lobby or in a room; ends with every window closed. */
async function befriend(a: Page, b: Page, nameA: string, nameB: string) {
  const openFriends = async (page: Page) => {
    if (await page.locator("#menu-btn").isVisible()) await page.locator("#menu-btn").click();
    await page.locator("#friends-btn:visible, #lobby-friends-btn:visible").click();
  };
  await openFriends(a);
  await a.locator('.social-tab[data-tab="players"]').click();
  await a.locator(".friend-search").fill(nameB);
  await row(a, nameB).locator('[data-action="send"]').click();
  await expect(b.locator("#social-toast")).toContainText(nameA);
  await b.locator("#social-toast").click();
  await row(b, nameA).locator('[data-action="accept"]').click();
  await expect(row(a, nameB).locator('[data-action="remove"]')).toBeVisible();
  for (const page of [a, b]) {
    await page.locator("#modal-close").click();
    if (await page.locator("#social-toast").isVisible()) await page.evaluate(() => document.getElementById("social-toast")?.remove());
  }
}

async function say(page: Page, text: string) {
  await input(page).fill(text);
  await input(page).press("Enter");
  await expect(input(page)).toHaveValue("");
}

test("T1: general and private messages arrive at once, with bubbles and numbers", async ({ browser }) => {
  await withPlayers(browser, 2, async ([a, b], open) => {
    const [pageA, pageB] = [await open(), await open()];
    await joinAsHost(pageA, a);
    await joinAsGuest(pageB, await roomOf(pageA), b, "Khoa");
    await playing(pageA);
    await playing(pageB);
    await befriend(pageA, pageB, a, b);

    await pageA.locator("#chat-btn").click();
    await expect(input(pageA)).toBeFocused();
    const hello = `<b>chào</b> cả nhà ${a}`;
    await say(pageA, hello);
    await expect(messages(pageA).filter({ hasText: hello })).toHaveCount(1); // once, though we wrote it ourselves
    await expect(pageA.locator(".chat-messages b")).toHaveCount(0);
    for (const page of [pageA, pageB]) {
      const bubble = page.locator(".chat-bubble", { hasText: hello });
      await expect(bubble).toBeVisible();
      expect(await bubble.locator("b").count()).toBe(0);
    }
    await expect(pageB.locator("#chat-btn")).toHaveAttribute("data-badge", /\d/);
    await pageB.screenshot({ path: `${SHOTS}/chat-1280x720-bubble.png` });

    await tab(pageA, b).click();
    await expect(messages(pageA)).toHaveCount(0);
    await expect(pageA.locator(".chat-privacy")).toContainText("đừng gửi mật khẩu");
    await say(pageA, "đi câu cá không?");
    await expect(pageB.locator(".chat-bubble", { hasText: "🔒 đi câu cá không?" })).toBeVisible();
    await pageB.locator("#chat-btn").click(); // opens on who is waiting for an answer
    await expect(tab(pageB, a)).toHaveAttribute("aria-selected", "true");
    await expect(messages(pageB)).toHaveText(["đi câu cá không?"]);
    await say(pageB, "đi liền!");
    await expect(messages(pageA)).toHaveText(["đi câu cá không?", "đi liền!"]);
    await expect(tab(pageA, b).locator(".chat-count")).toHaveCount(0);

    // Someone looking elsewhere gets a number on the friend's name.
    await tab(pageB, "").click();
    await expect(messages(pageB).filter({ hasText: hello })).toHaveCount(1);
    await say(pageA, "ra ao nhé");
    await say(pageA, "mang cần theo");
    await expect(tab(pageB, a).locator(".chat-count")).toHaveText("2");
    await pageB.screenshot({ path: `${SHOTS}/chat-1280x720-panel.png` });
    await tab(pageB, a).click();
    await expect(tab(pageB, a).locator(".chat-count")).toHaveCount(0);
    await expect(messages(pageB)).toHaveCount(4);
    await expect(pageA.locator(".chat-bubble")).toHaveCount(0, { timeout: 12_000 }); // they go by themselves
  });
});

test("T2: written to someone offline, read when they come", async ({ browser }) => {
  await withPlayers(browser, 2, async ([a, b], open) => {
    const [pageA, pageB] = [await open(), await open()];
    await inLobby(pageA, a);
    await inLobby(pageB, b);
    await befriend(pageA, pageB, a, b);
    await pageB.goto("about:blank");
    await pageA.locator("#lobby-chat-btn").click();
    await expect(tab(pageA, b).locator(".chat-dot")).not.toHaveClass(/online/);
    await tab(pageA, b).click();
    await say(pageA, "mai chơi nhé");
    await expect(messages(pageA)).toHaveText(["mai chơi nhé"]);

    // Same browser: the name is remembered.
    await pageB.goto("/?test=1");
    await expect(pageB.locator("#lobby-main")).toBeVisible();
    await expect(pageB.locator("#lobby-chat-btn")).toHaveAttribute("data-badge", /\d/);
    await pageB.screenshot({ path: `${SHOTS}/chat-1280x720-lobby.png` });
    // The number is also in the list of friends, whose button opens the conversation.
    await pageB.locator("#lobby-friends-btn").click();
    await expect(row(pageB, a).locator(".friend-chat")).toHaveAttribute("data-badge", "1");
    await row(pageB, a).locator(".friend-chat").click();
    await expect(pageB.locator("#modal")).toBeHidden();
    await expect(messages(pageB)).toHaveText(["mai chơi nhé"]);
    await expect(tab(pageB, a).locator(".chat-count")).toHaveCount(0);
    await pageB.screenshot({ path: `${SHOTS}/chat-1280x720-lobby-panel.png` });

    await pageB.reload();
    await expect(pageB.locator("#lobby-main")).toBeVisible();
    await pageB.locator("#lobby-chat-btn").click();
    await expect(tab(pageB, a)).toBeVisible();
    await expect(tab(pageB, a).locator(".chat-count")).toHaveCount(0); // read stays read
    await pageB.keyboard.press("Escape");
    // In the lobby a private message shows as a notice.
    await say(pageA, "dậy chưa");
    await expect(pageB.locator("#social-toast")).toContainText("dậy chưa");
    await pageB.locator("#social-toast").click();
    await expect(messages(pageB)).toHaveText(["mai chơi nhé", "dậy chưa"]);

    // Another name in the same browser sees nothing of it.
    await pageB.keyboard.press("Escape");
    await pageB.locator("#change-name-btn").click();
    await expect(panel(pageB)).toHaveCount(0);
    await expect(pageB.locator("#lobby-chat-btn")).not.toHaveAttribute("data-badge");
  });
});

test("T3: typing doesn't reach the game", async ({ browser }) => {
  await withPlayers(browser, 1, async ([name], open) => {
    const page = await open();
    await joinAsHost(page, name);
    await playing(page);
    const before = await position(page);
    await page.keyboard.press("Enter");
    await expect(input(page)).toBeFocused();
    await input(page).pressSequentially("wasd e WASD r", { delay: 120 });
    await page.keyboard.press("Delete");
    await expect(input(page)).toHaveValue("wasd e WASD r");
    expect(await position(page)).toEqual(before);
    await page.keyboard.press("Enter");
    await expect(messages(page).filter({ hasText: "wasd e WASD r" }).last()).toBeVisible();
    await expect(input(page)).toHaveValue("");
    await expect(input(page)).toBeFocused();

    // A press on the game gives the keys back, the window stays.
    await page.mouse.click(700, 500);
    await expect(input(page)).not.toBeFocused();
    await page.keyboard.down("KeyD");
    await expect.poll(async () => (await position(page))[0]).toBeGreaterThan(before[0] + 20);
    // Held while the chat takes the keys: no walking on.
    await page.keyboard.press("Enter");
    await expect(input(page)).toBeFocused();
    await page.waitForTimeout(100);
    const stopped = await position(page);
    await page.waitForTimeout(400);
    expect(await position(page)).toEqual(stopped);
    await page.keyboard.up("KeyD");
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
    await page.keyboard.down("KeyA");
    await expect.poll(async () => (await position(page))[0]).toBeLessThan(stopped[0] - 10);
    await page.keyboard.up("KeyA");
  });
});

/** Parts of the window that leave the free part of the screen, are too small to press, or scroll sideways. */
const misfits = (page: Page) =>
  page.evaluate(() => {
    const bad: string[] = [];
    const v = window.visualViewport!;
    const root = document.getElementById("chat-panel")!;
    for (const part of [root, ...root.querySelectorAll<HTMLElement>(".chat-close, .chat-messages, .chat-input, .chat-send, .chat-rail")]) {
      if (!part.offsetWidth) continue;
      const r = part.getBoundingClientRect();
      if (r.left < v.offsetLeft - 0.5 || r.top < v.offsetTop - 0.5 || r.right > v.offsetLeft + v.width + 0.5 || r.bottom > v.offsetTop + v.height + 0.5) bad.push(`off screen: ${part.className}`);
    }
    for (const box of root.querySelectorAll<HTMLElement>(".chat-messages, .chat-body")) if (box.scrollWidth > box.clientWidth + 1) bad.push(`too wide: ${box.className}`);
    for (const target of root.querySelectorAll<HTMLElement>(".chat-tab, .chat-send, .chat-input")) if (target.offsetWidth && target.offsetHeight < 40) bad.push(`small: ${target.className}`);
    return bad;
  });

for (const { tag, viewport, touch } of [
  { tag: "844x390", viewport: { width: 844, height: 390 }, touch: true },
  { tag: "360x800", viewport: { width: 360, height: 800 }, touch: true },
  { tag: "360x800-window", viewport: { width: 360, height: 800 }, touch: false },
]) {
  test(`T4: button and window fit (${tag})`, async ({ browser }) => {
    test.setTimeout(120_000);
    await withPlayers(browser, 2, async ([me, friend], open) => {
      const page = await open({ viewport, hasTouch: touch, isMobile: touch });
      const other = await open();
      await joinAsHost(page, me);
      await joinAsGuest(other, await roomOf(page), friend, "Khoa");
      await playing(page);
      await playing(other);
      await befriend(other, page, friend, me);

      await other.locator("#chat-btn").click();
      await tab(other, me).click();
      await say(other, "tới giờ mở quán rồi, ra phụ một tay nha");
      await expect(page.locator(".chat-bubble")).toBeVisible();
      const button = touch ? page.locator("#chat-hud-btn") : page.locator("#chat-btn");
      if (touch) {
        await expect(button).toBeVisible();
        await expect(button).toHaveAttribute("data-badge", /\d/);
        // Clear of the other chips, and on the screen.
        const overlaps = await page.evaluate(() => {
          const box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
          const b = box("#chat-hud-btn");
          return [".profile-button", ".weather-hud"].filter((s) => {
            const o = box(s);
            return b.left < o.right && o.left < b.right && b.top < o.bottom && o.top < b.bottom;
          });
        });
        expect(overlaps).toEqual([]);
      } else {
        await expect(page.locator("#menu-btn")).toHaveAttribute("data-badge", "1");
        await page.locator("#menu-btn").click();
      }
      await page.screenshot({ path: `${SHOTS}/chat-${tag}-bubble.png` });
      await button.click();
      await expect(tab(page, friend)).toHaveAttribute("aria-selected", "true");
      if (touch) await expect(input(page)).not.toBeFocused(); // no keyboard until asked for
      await say(page, "ra liền đây, chờ mình cất mớ cà rốt vào kho đã nhé 🥕");
      await say(page, "w".repeat(80));
      await expect(messages(page)).toHaveCount(3);
      expect(await misfits(page)).toEqual([]);
      await page.screenshot({ path: `${SHOTS}/chat-${tag}-panel.png` });

      if (touch) {
        // The keyboard only shrinks the visual viewport: stand in for it.
        await page.evaluate(() => {
          const v = window.visualViewport!;
          const height = Math.round(innerHeight * (innerHeight > innerWidth ? 0.6 : 0.45));
          Object.defineProperty(v, "height", { configurable: true, get: () => height });
          v.dispatchEvent(new Event("resize"));
        });
        expect(await misfits(page), "with the keyboard").toEqual([]);
        await expect(messages(page).last()).toBeInViewport();
        await page.waitForTimeout(500); // let the picture settle
        await page.screenshot({ path: `${SHOTS}/chat-${tag}-keyboard.png` });
      }
      await page.locator(".chat-close").click();
      await expect(panel(page)).toHaveCount(0);

      if (!touch) return;
      // At the pond the players' names are where the button would be.
      await page.evaluate((at) => (window as Win).__GAME__!.send("debug_warp", at), { x: POND.x + POND.width / 2, y: POND.y + 95 });
      await expect(button).toBeHidden();
      await page.locator("#menu-btn").click();
      await expect(page.locator("#chat-btn")).toBeVisible();
      await page.screenshot({ path: `${SHOTS}/chat-${tag}-pond.png` });
    });
  });
}

test("T5: too long and too fast are refused, what was typed stays", async ({ browser }) => {
  await withPlayers(browser, 1, async ([name], open) => {
    const page = await open();
    await inLobby(page, name);
    await page.locator("#lobby-chat-btn").click();
    await expect(page.locator(".chat-send")).toBeEnabled();
    await input(page).fill("ă".repeat(201));
    await expect(page.locator(".chat-length")).toHaveText("201/200");
    await input(page).press("Enter");
    await expect(page.locator(".chat-error")).toContainText("dài quá");
    await expect(input(page)).toHaveValue("ă".repeat(201));

    for (let i = 0; i < 5; i++) await say(page, `${name} ${i}`);
    await input(page).fill(`${name} 5`);
    await input(page).press("Enter");
    await expect(page.locator(".chat-error")).toContainText("nhanh quá");
    await expect(input(page)).toHaveValue(`${name} 5`);
    await expect(messages(page).filter({ hasText: name })).toHaveCount(5);
    // Closing the window keeps it too.
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
    await page.waitForTimeout(2500);
    await page.locator("#lobby-chat-btn").click();
    await expect(input(page)).toHaveValue(`${name} 5`);
    await input(page).press("Enter");
    await expect(messages(page).filter({ hasText: name })).toHaveCount(6);
    await expect(page.locator(".chat-error")).toHaveText("");
  });
});

test("T6: the conversation ends with the friendship; in the climb the button is in the menu", async ({ browser }) => {
  test.setTimeout(120_000);
  await withPlayers(browser, 2, async ([a, b], open) => {
    const phone = { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true };
    const [pageA, pageB] = [await open(phone), await open()];
    await joinAsHost(pageA, a);
    await joinAsGuest(pageB, await roomOf(pageA), b, "Khoa");
    await playing(pageA);
    await playing(pageB);
    await befriend(pageA, pageB, a, b);

    const start = { x: MINIGAME_GATE_DOOR_X, y: MINIGAME_ENTER_ZONE.bottom + 60 };
    await pageB.evaluate((at) => (window as Win).__GAME__!.send("debug_warp", at), start);
    await expect.poll(() => position(pageB)).toEqual([start.x, start.y]);
    await pageB.keyboard.down("KeyW");
    await expect(pageB.locator("#minigame-panel")).toBeVisible();
    await pageB.keyboard.up("KeyW");
    await pageB.locator("#minigame-panel .minigame-play").click();
    await pageA.locator("#minigame-accept").click();
    for (const page of [pageA, pageB]) await expect(page.locator("body")).toHaveClass(/in-minigame/);
    await expect(pageA.locator("#chat-hud-btn")).toBeHidden();
    await pageB.keyboard.press("Enter");
    await tab(pageB, a).click();
    await say(pageB, "nhảy đi");
    await expect(pageA.locator(".chat-bubble")).toContainText("nhảy đi");
    await expect(pageA.locator("#social-toast")).toHaveCount(0);
    await expect(pageA.locator("#menu-btn")).toHaveAttribute("data-badge", "1");
    await pageA.screenshot({ path: `${SHOTS}/chat-844x390-climb.png` });
    // The climb goes on while the chat is open.
    await pageB.mouse.click(700, 300);
    const x = (await position(pageB))[0];
    await pageB.keyboard.down("KeyD");
    await expect.poll(async () => Math.abs((await position(pageB))[0] - x)).toBeGreaterThan(10);
    await pageB.keyboard.up("KeyD");

    await pageA.locator("#menu-btn").click();
    await pageA.locator("#friends-btn").click();
    await row(pageA, b).locator('[data-action="remove"]').click();
    await row(pageA, b).locator('[data-action="remove"]').click();
    await expect(tab(pageB, a)).toHaveCount(0);
    await expect(tab(pageB, "")).toHaveAttribute("aria-selected", "true");
    await expect(input(pageB)).not.toBeFocused(); // still climbing
    await expect(pageA.locator("#menu-btn")).not.toHaveAttribute("data-badge");
  });
});

/** What the bubbles (and the chat window, if open) cover: people, their names, the HUD, other bubbles. */
const coveredByChat = (page: Page) =>
  page.evaluate(() => {
    const g = (window as Win).__GAME__!;
    type Box = { what: string; left: number; right: number; top: number; bottom: number };
    const around = (what: string, p: { x: number; y: number }, r: number): Box => ({ what, left: p.x - r, right: p.x + r, top: p.y - r, bottom: p.y + r });
    const boxes = (selector: string) =>
      [...document.querySelectorAll<HTMLElement>(selector)].filter((e) => e.offsetWidth).map((e): Box => {
        const { left, right, top, bottom } = e.getBoundingClientRect();
        return { what: `${selector} ${e.textContent!.slice(0, 20)}`, left, right, top, bottom };
      });
    const people = [...g.state.players.keys()].flatMap((id) => {
      const { x, y, nameY } = g.playerRender(id);
      const [a, b] = [g.worldToScreen(x, y), g.worldToScreen(x, y + 60)];
      return [around(`body ${id}`, g.playerScreenPoint(id), Math.hypot(a.x - b.x, a.y - b.y) * 0.35), around(`name ${id}`, g.worldToScreen(x, y + nameY), 4)];
    });
    const bubbles = boxes(".chat-bubble");
    const hit = (a: Box, b: Box) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
    const bad: string[] = [];
    bubbles.forEach((bubble, i) => {
      for (const other of [...people, ...boxes(".weather-hud"), ...boxes(".profile-button"), ...boxes(".fishing-hud"), ...bubbles.slice(i + 1)])
        if (hit(bubble, other)) bad.push(`${bubble.what} / ${other.what}`);
    });
    for (const panel of boxes("#chat-panel")) for (const other of people) if (hit(panel, other)) bad.push(`chat window / ${other.what}`);
    return bad;
  });

for (const viewport of [{ width: 844, height: 390 }, { width: 360, height: 800 }]) {
  const tag = `${viewport.width}x${viewport.height}`;
  test(`T8: bubbles and window cover nobody at the pond and in the climb (${tag} and computer)`, async ({ browser }) => {
    test.setTimeout(120_000);
    await withPlayers(browser, 2, async ([a, b], open) => {
      const [phone, pc] = [await open({ viewport, hasTouch: true, isMobile: true }), await open()];
      await joinAsHost(phone, a);
      await joinAsGuest(pc, await roomOf(phone), b, "Khoa");
      await playing(phone);
      await playing(pc);
      const openOnPhone = async () => {
        if (!(await phone.locator("#chat-hud-btn").isVisible())) await phone.locator("#menu-btn").click();
        await phone.locator("#chat-hud-btn:visible, #chat-btn:visible").click();
      };
      const bothSay = async (first: string, second: string, place: string) => {
        await openOnPhone();
        await say(phone, first);
        await phone.locator(".chat-close").click();
        if (!(await panel(pc).isVisible())) await pc.locator("#chat-btn").click();
        await say(pc, second);
        for (const page of [phone, pc]) {
          await expect(page.locator(".chat-bubble:visible")).toHaveCount(2);
          await page.waitForTimeout(400);
          expect(await coveredByChat(page), place).toEqual([]);
        }
        await phone.screenshot({ path: `${SHOTS}/chat-${tag}-${place}-both.png` });
        await pc.screenshot({ path: `${SHOTS}/chat-1280x720-${place}-both-${tag}.png` });
      };

      // Where people appear at the pond: right under the weather, close together.
      for (const [page, x] of [[phone, -30], [pc, 30]] as const) {
        await page.evaluate((at) => (window as Win).__GAME__!.send("debug_warp", at), { x: POND_ENTRY_SPAWN.x + x, y: POND_ENTRY_SPAWN.y });
        await expect.poll(async () => (await position(page))[0]).toBe(POND_ENTRY_SPAWN.x + x);
      }
      await bothSay("Đợi tớ chút, đang tưới rau 🥕", "Cắn câu rồi kìa, kéo đi cậu ơi", "pond");
      await pc.locator(".chat-close").click();

      const gate = { x: MINIGAME_GATE_DOOR_X, y: MINIGAME_ENTER_ZONE.bottom + 60 };
      await pc.evaluate((at) => (window as Win).__GAME__!.send("debug_warp", at), gate);
      await expect.poll(() => position(pc)).toEqual([gate.x, gate.y]);
      await pc.keyboard.down("KeyW");
      await expect(pc.locator("#minigame-panel")).toBeVisible();
      await pc.keyboard.up("KeyW");
      await openOnPhone();
      await input(phone).fill("đang gõ dở");
      await pc.locator("#minigame-panel .minigame-play").click();
      await phone.locator("#minigame-accept").click();
      for (const page of [phone, pc]) await expect(page.locator("body")).toHaveClass(/in-minigame/);
      await expect(panel(phone)).toHaveCount(0);
      await openOnPhone();
      await expect(input(phone)).toHaveValue("đang gõ dở");
      await phone.locator(".chat-close").click();
      await bothSay("Nhảy lên đi, tớ kéo cho!", "Chờ tớ buộc dây đã nhé", "climb");
      await openOnPhone();
      await expect(input(phone)).toHaveValue(""); // sent
    });
  });
}

test("T9: no chat buttons with a server that doesn't know the chat", async ({ browser }) => {
  await withPlayers(browser, 1, async ([name], open) => {
    const page = await open();
    // An older server ignores the option and never says it is ready.
    await page.route("**/matchmake/**", async (route) => {
      const body = route.request().postDataJSON() as Record<string, unknown> | null;
      if (body) delete body.chat;
      await route.continue(body ? { postData: JSON.stringify(body) } : {});
    });
    await inLobby(page, name);
    await expect(page.locator("#lobby-friends-btn")).toBeVisible();
    await page.waitForTimeout(1000);
    await expect(page.locator("#lobby-chat-btn")).toBeHidden();
    await page.locator("#lobby-main h2").first().click();
    await page.keyboard.press("Enter");
    await expect(panel(page)).toHaveCount(0);
  });
});

test("T7: ChatLink sends nothing before CHAT_READY and keeps count", async () => {
  class FakeRoom {
    readonly sent: { action: string; requestId: number; id?: number }[] = [];
    private readonly handlers = new Map<string, (payload: unknown) => void>();
    onMessage = (type: string, handle: (payload: unknown) => void) => void this.handlers.set(type, handle);
    send = (_type: string, payload: FakeRoom["sent"][number]) => void this.sent.push(payload);
    push = (type: string, payload: unknown = {}) => this.handlers.get(type)!(payload);
  }
  const message = (id: number, from: string): ChatMessage => ({ id, from, at: id, text: `m${id}` });
  const heard: ChatMessageEvent[] = [];
  const kept = new Map<string, string>();
  const link = new ChatLink((e) => heard.push(e), { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v) });
  const connect = (name = "An") => {
    const room = new FakeRoom();
    link.attach(room as never, name);
    return room;
  };
  const first = connect();
  expect(await link.write("chào")).toEqual({ ok: false, error: "unavailable" });
  expect(first.sent).toEqual([]);
  first.push(CHAT_READY);
  first.push(CHAT_READY);
  expect(first.sent.map((m) => m.action)).toEqual(["get"]);
  first.push(CHAT_STATE, { general: [message(1, "Chi"), message(2, "Chi")], conversations: [{ with: "Bình", unread: 1, last: message(5, "Bình") }] });
  expect([link.generalUnread, link.privateUnread]).toEqual([0, 1]); // what was said before the first visit is not news
  first.push(CHAT_MESSAGE, { channel: "general", message: message(3, "Chi") });
  first.push(CHAT_MESSAGE, { channel: "general", message: message(4, "an") });
  expect(link.generalUnread).toBe(1); // not our own
  expect(heard).toHaveLength(2);

  link.markSeen("Bình"); // not on the screen before it is loaded
  void link.load("bình");
  first.push(CHAT_CONVERSATION, { with: "Bình", unread: 1, messages: [message(5, "Bình")] });
  link.markSeen("Bình");
  expect(first.sent.map((m) => m.action)).toEqual(["get", "open", "read"]);
  expect(first.sent[2].id).toBe(5);
  expect(link.privateUnread).toBe(0);
  // Refused: still unread, and not asked again at once.
  first.push(CHAT_RESULT, { requestId: first.sent[2].requestId, ok: false, error: "rate" });
  await expect.poll(() => link.privateUnread).toBe(1);
  link.markSeen("Bình");
  expect(first.sent).toHaveLength(3);
  link.markSeen();
  expect(link.generalUnread).toBe(0);

  // A new connection: the old messages stay readable, one written meanwhile makes the conversation load again.
  link.disconnect();
  const next = connect("an");
  expect(link.conversation("Bình")!.messages).toHaveLength(1);
  void link.write("x");
  expect(next.sent).toEqual([]);
  next.push(CHAT_READY);
  next.push(CHAT_STATE, { general: [message(4, "An"), message(9, "Chi")], conversations: [{ with: "Bình", unread: 1, last: message(8, "Bình") }] });
  expect(link.generalUnread).toBe(1);
  expect(link.conversation("Bình")!.loaded).toBe(false);
  first.push(CHAT_MESSAGE, { channel: "general", message: message(10, "Chi") }); // the old connection speaks no more
  expect(link.generalUnread).toBe(1);
  const answer = link.write("nhanh");
  next.push(CHAT_RESULT, { requestId: next.sent.at(-1)!.requestId, ok: false, error: "rate" });
  expect(await answer).toMatchObject({ ok: false, error: "rate" });
  next.push(CHAT_CLOSED, { with: "Bình" });
  expect(link.conversation("Bình")).toBeUndefined();
  next.push(CHAT_READY);
  link.drafts.set("", "gõ dở");
  expect(link.available).toBe(true);
  connect("Dũng"); // never ready: an older server
  expect(link.drafts.size).toBe(0);
  await expect.poll(() => link.available, { timeout: 8000 }).toBe(false);
  expect([link.general.length, link.talks.length]).toEqual([0, 0]);
});
