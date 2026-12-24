import { expect, test, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { GIFT_OUTFITS, defaultLook, type BaseId } from "@boba/shared";
import { createCharacter, shopIdOf, userFile, writeShopSave, type BaseName } from "./helpers";
import { TEST_SERVER_URL } from "./ports";

/**
 * Whose character it is, from the first visit on: nothing is saved before the player confirms (T1), the same name keeps
 * its character over reloads and other rooms (T2), an old save keeps its data and only the first creation counts (T3),
 * and the lobby shows the character (T4). The creator's own choices are covered in fashion.spec.ts.
 */

const characters = [
  { id: "linh", name: "Linh", usernamePrefix: "lin" },
  { id: "khoa", name: "Khoa", usernamePrefix: "kho" },
] as const satisfies readonly { id: BaseId; name: BaseName; usernamePrefix: string }[];

const fashionUrl = (username: string) => `${TEST_SERVER_URL}/player-fashion?username=${encodeURIComponent(username)}`;

async function waitForGame(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const game = window.__GAME__;
    return !!game?.state?.players?.get(game.room.sessionId);
  });
}

const roomIdOf = (page: Page) => page.evaluate(() => window.__GAME__!.room.roomId);

const localPlayer = (page: Page): Promise<{ base: string; money: number }> =>
  page.evaluate(() => {
    const game = window.__GAME__!;
    const player = game.state.players.get(game.room.sessionId)!;
    return { base: JSON.parse(player.look).base, money: player.money };
  });

async function enterName(page: Page, username: string, url = "/?test=1"): Promise<void> {
  await page.goto(url);
  await page.locator("#username-input").fill(username);
  await page.locator("#name-form").press("Enter");
}

test("T1: chọn lần đầu chỉ lưu nhân vật khi xác nhận", async ({ browser, request }) => {
  for (const character of characters) {
    const context = await browser.newContext();
    const page = await context.newPage();
    const username = `${character.usernamePrefix}-${Date.now().toString(36)}`;
    const saved = async () => (await (await request.get(fashionUrl(username))).json()) as { created: boolean };
    try {
      await enterName(page, username);
      const creator = page.locator(".fw-creator");
      await expect(creator).toBeVisible();
      await expect(page.locator("#create-btn")).toBeHidden();
      expect(await saved()).toMatchObject({ created: false });

      const option = creator.locator(".fw-item", { hasText: character.name });
      await option.click();
      await expect(option).toHaveAttribute("aria-checked", "true");
      await expect(creator.locator(".look-preview:not(.loading) canvas")).toBeVisible();
      expect(await saved()).toMatchObject({ created: false });

      await createCharacter(page, character.name);
      await expect(page.locator("#lobby-main")).toBeVisible();
      expect(await saved()).toMatchObject({ created: true, look: { base: character.id } });
      await page.locator("#create-btn").click();
      await waitForGame(page);
      expect((await localPlayer(page)).base).toBe(character.id);
    } finally {
      await context.close();
    }
  }
});

test("T2: cùng tên giữ nhân vật khi tải lại và đổi phòng", async ({ browser }) => {
  const suffix = Date.now().toString(36);
  const userA = `a-${suffix}`;
  const userB = `b-${suffix}`;
  const contextA = await browser.newContext();
  const contextB = await browser.newContext();
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  try {
    await enterName(pageA, userA);
    await createCharacter(pageA, "Linh");
    await pageA.locator("#create-btn").click();
    await waitForGame(pageA);
    const roomA = await roomIdOf(pageA);

    await enterName(pageB, userB);
    await createCharacter(pageB, "Khoa");
    await pageB.locator("#create-btn").click();
    await waitForGame(pageB);
    const roomB = await roomIdOf(pageB);

    await pageA.reload();
    await waitForGame(pageA);
    expect(await roomIdOf(pageA)).toBe(roomA);
    expect((await localPlayer(pageA)).base).toBe("linh");
    await pageA.locator("#leave-btn").click();
    await expect(pageA.locator("#lobby-main")).toBeVisible();
    await expect(pageA.locator(".fw-creator")).toHaveCount(0);
    await contextA.close();

    const returningContext = await browser.newContext();
    const returningPage = await returningContext.newPage();
    try {
      await enterName(returningPage, userA.toUpperCase(), `/?test=1&room=${encodeURIComponent(roomB)}`);
      await waitForGame(returningPage);
      await expect(returningPage.locator(".fw-creator")).toHaveCount(0);
      expect(await roomIdOf(returningPage)).toBe(roomB);
      expect((await localPlayer(returningPage)).base).toBe("linh");

      await expect
        .poll(() =>
          pageB.evaluate((name) => {
            const player = [...window.__GAME__!.state.players.values()].find((p) => p.name.toLocaleLowerCase("vi") === name);
            return player ? JSON.parse(player.look).base : null;
          }, userA),
        )
        .toBe("linh");
      expect((await localPlayer(pageB)).base).toBe("khoa");
    } finally {
      await returningContext.close();
    }
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test("T3: hồ sơ cũ giữ dữ liệu và lựa chọn đầu tiên thắng", async ({ browser, request }) => {
  const username = `old-${Date.now().toString(36)}`;
  const now = new Date().toISOString();
  await mkdir(path.dirname(userFile(username)), { recursive: true });
  await writeFile(
    userFile(username),
    JSON.stringify({ version: 1, name: username, key: username, shopId: shopIdOf(username), createdAt: now, lastSeenAt: now }, null, 2),
    "utf8",
  );
  await writeShopSave(username, { version: 1, money: 125, decorations: [] });

  const create = (base: string) =>
    request.post(`${TEST_SERVER_URL}/player-fashion`, { data: { username, look: { ...defaultLook("mai"), base }, gift: GIFT_OUTFITS[0] } });
  const profile = async () => (await request.get(fashionUrl(username))).json();

  expect(await profile()).toMatchObject({ created: false, returning: true });
  expect(await (await create("not_a_character")).json()).toMatchObject({ created: false, error: "invalid" });
  expect(await profile()).toMatchObject({ created: false });

  await Promise.all([create("linh"), create("khoa")]);
  const first = (await profile()).look.base as string;
  expect(["linh", "khoa"]).toContain(first);
  await create(first === "linh" ? "khoa" : "linh");
  expect(await profile()).toMatchObject({ created: true, look: { base: first } });

  // The new character also filled in an old one, so a tab from before the update gets that one and can't change it.
  const old = async (characterId: string) => {
    const res = await request.post(`${TEST_SERVER_URL}/player-character`, { data: { username, characterId } });
    return { status: res.status(), body: res.ok() ? await res.json() : null };
  };
  expect((await old("not_a_character")).status).toBe(400);
  const [a, b] = await Promise.all([old("bat_girl"), old("potion_boy")]);
  expect(a.body.characterId).toBeTruthy();
  expect(b.body).toEqual(a.body);

  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await enterName(page, username);
    await expect(page.locator("#lobby-main")).toBeVisible();
    await expect(page.locator(".fw-creator")).toHaveCount(0);
    await page.locator("#create-btn").click();
    await waitForGame(page);
    expect(await localPlayer(page)).toEqual({ base: first, money: 125 });
  } finally {
    await context.close();
  }
});

test("T4: lobby hiện đúng hình nhân vật đã chọn sau khi xác nhận và khi tải lại", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const shown = async () => {
    await expect(page.locator("#lobby-main #lobby-char-preview")).toHaveCount(1);
    await expect(page.locator("#lobby-char-name")).toHaveText("Khoa");
    const canvas = page.locator("#lobby-char-preview .look-preview:not(.loading) canvas");
    await expect(canvas).toBeVisible();
    // Somebody is really drawn there.
    const painted = await canvas.evaluate((c: HTMLCanvasElement) =>
      c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data.filter((v, i) => i % 4 === 3 && v > 0).length / (c.width * c.height),
    );
    expect(painted).toBeGreaterThan(0.1);
  };
  try {
    await enterName(page, `lob-${Date.now().toString(36)}`);
    await createCharacter(page, "Khoa");
    await expect(page.locator("#lobby-main #create-btn")).toBeVisible();
    await shown();
    await page.reload();
    await expect(page.locator("#lobby-main")).toBeVisible();
    await expect(page.locator(".fw-creator")).toHaveCount(0);
    await shown();
  } finally {
    await context.close();
  }
});
