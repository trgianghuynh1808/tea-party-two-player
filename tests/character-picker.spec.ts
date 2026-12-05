import { expect, test, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { shopIdOf, userFile, writeShopSave } from "./helpers";
import { TEST_SERVER_URL } from "./ports";

const characters = [
  {
    id: "bat_girl",
    gender: "female",
    otherGender: "male",
    name: "Cô bé dơi",
    sheet: "/assets/characters/bat_girl.png",
    usernamePrefix: "bat",
  },
  {
    id: "potion_boy",
    gender: "male",
    otherGender: "female",
    name: "Cậu bé pha thuốc",
    sheet: "/assets/characters/potion_boy.png",
    usernamePrefix: "pot",
  },
] as const;

type PlayerSnapshot = { character: string; gender: string; money: number };

const playerCharacterUrl = (username: string) =>
  `${TEST_SERVER_URL}/player-character?username=${encodeURIComponent(username)}`;

async function waitForGame(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const game = window.__GAME__;
    return !!game?.state?.players?.get(game.room.sessionId);
  });
}

async function roomIdOf(page: Page): Promise<string> {
  return page.evaluate(() => window.__GAME__!.room.roomId);
}

async function localPlayer(page: Page): Promise<PlayerSnapshot> {
  return page.evaluate(() => {
    const game = window.__GAME__!;
    const player = game.state.players.get(game.room.sessionId)!;
    return { character: player.character, gender: player.gender, money: player.money };
  });
}

async function selectAndConfirm(page: Page, character: (typeof characters)[number]): Promise<void> {
  await page.locator(`.gender-tab[data-gender="${character.otherGender}"]`).click();
  await expect(page.locator("#char-picker .char-option", { hasText: character.name })).toHaveCount(0);

  await page.locator(`.gender-tab[data-gender="${character.gender}"]`).click();
  const option = page.locator("#char-picker .char-option", { hasText: character.name });
  await expect(option).toHaveCount(1);
  await option.click();
  await expect(option).toHaveAttribute("aria-checked", "true");
  await expect(page.locator("#char-name")).toHaveText(character.name);
  await page.locator("#confirm-character-btn").click();
  await expect(page.locator("#character-step")).toBeHidden();
  await expect(page.locator("#lobby-main")).toBeVisible();
}

test("T1: chọn lần đầu chỉ lưu nhân vật khi xác nhận", async ({ browser, request }) => {
  for (const character of characters) {
    const context = await browser.newContext();
    const page = await context.newPage();
    const username = `${character.usernamePrefix}-${Date.now().toString(36)}`;

    try {
      await page.goto("/?test=1");
      await page.locator("#username-input").fill(username);
      await page.locator("#name-form").press("Enter");

      await expect(page.locator("#character-step")).toBeVisible();
      await expect(page.locator("#create-btn")).toBeHidden();
      await expect((await request.get(playerCharacterUrl(username))).json()).resolves.toEqual({ characterId: null });

      await page.locator(`.gender-tab[data-gender="${character.otherGender}"]`).click();
      await expect(page.locator("#char-picker .char-option", { hasText: character.name })).toHaveCount(0);
      await page.locator(`.gender-tab[data-gender="${character.gender}"]`).click();
      const option = page.locator("#char-picker .char-option", { hasText: character.name });
      await option.click();
      await expect(option).toHaveAttribute("aria-checked", "true");
      await expect(page.locator("#char-name")).toHaveText(character.name);

      const preview = await page.locator("#char-preview-big").evaluate(async (element) => {
        const sheet = getComputedStyle(element).getPropertyValue("--sheet").trim();
        const source = sheet.match(/^url\(["']?(.*?)["']?\)$/)?.[1];
        if (!source) throw new Error(`Invalid --sheet value: ${sheet}`);
        const image = new Image();
        image.src = new URL(source, location.href).href;
        await image.decode();
        return { path: new URL(image.src).pathname, width: image.naturalWidth, height: image.naturalHeight };
      });
      expect(preview.path).toBe(character.sheet);
      expect(preview.width).toBeGreaterThan(0);
      expect(preview.height).toBeGreaterThan(0);
      await expect((await request.get(playerCharacterUrl(username))).json()).resolves.toEqual({ characterId: null });

      await page.locator("#confirm-character-btn").click();
      await expect(page.locator("#character-step")).toBeHidden();
      await expect(page.locator("#lobby-main")).toBeVisible();
      await page.locator("#create-btn").click();
      await waitForGame(page);
      expect(await localPlayer(page)).toMatchObject({ character: character.id, gender: character.gender });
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
    await pageA.goto("/?test=1");
    await pageA.locator("#username-input").fill(userA);
    await pageA.locator("#name-form").press("Enter");
    await selectAndConfirm(pageA, characters[0]);
    await pageA.locator("#create-btn").click();
    await waitForGame(pageA);
    const roomA = await roomIdOf(pageA);

    await pageB.goto("/?test=1");
    await pageB.locator("#username-input").fill(userB);
    await pageB.locator("#name-form").press("Enter");
    await selectAndConfirm(pageB, characters[1]);
    await pageB.locator("#create-btn").click();
    await waitForGame(pageB);
    const roomB = await roomIdOf(pageB);

    await pageA.reload();
    await waitForGame(pageA);
    expect(await roomIdOf(pageA)).toBe(roomA);
    expect(await localPlayer(pageA)).toMatchObject({ character: "bat_girl", gender: "female" });
    await pageA.locator("#leave-btn").click();
    await expect(pageA.locator("#lobby-main")).toBeVisible();
    await expect(pageA.locator("#character-step")).toBeHidden();
    await contextA.close();

    const returningContext = await browser.newContext();
    const returningPage = await returningContext.newPage();
    try {
      await returningPage.goto(`/?test=1&room=${encodeURIComponent(roomB)}`);
      await returningPage.locator("#username-input").fill(userA.toUpperCase());
      await returningPage.locator("#name-form").press("Enter");
      await waitForGame(returningPage);
      await expect(returningPage.locator("#character-step")).toBeHidden();
      expect(await roomIdOf(returningPage)).toBe(roomB);
      expect(await localPlayer(returningPage)).toMatchObject({ character: "bat_girl", gender: "female" });

      await expect.poll(() => pageB.evaluate((name) => {
        const players = [...window.__GAME__!.state.players.values()];
        const player = players.find((candidate) => candidate.name.toLocaleLowerCase("vi") === name.toLocaleLowerCase("vi"));
        return player ? { character: player.character, gender: player.gender } : null;
      }, userA)).toEqual({ character: "bat_girl", gender: "female" });
      expect(await localPlayer(pageB)).toMatchObject({ character: "potion_boy", gender: "male" });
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
  await writeFile(userFile(username), JSON.stringify({
    version: 1,
    name: username,
    key: username,
    shopId: shopIdOf(username),
    createdAt: now,
    lastSeenAt: now,
  }, null, 2), "utf8");
  await writeShopSave(username, { version: 1, money: 125, decorations: [] });

  const profileUrl = playerCharacterUrl(username);
  const postCharacter = (characterId: string) => request.post(`${TEST_SERVER_URL}/player-character`, {
    data: { username, characterId },
  });

  const initial = await request.get(profileUrl);
  expect(initial.status()).toBe(200);
  expect(await initial.json()).toEqual({ characterId: null });
  expect((await postCharacter("not_a_character")).status()).toBe(400);
  expect(await (await request.get(profileUrl)).json()).toEqual({ characterId: null });

  const [first, second] = await Promise.all([postCharacter("bat_girl"), postCharacter("potion_boy")]);
  const firstId = (await first.json()).characterId as string;
  const secondId = (await second.json()).characterId as string;
  expect(["bat_girl", "potion_boy"]).toContain(firstId);
  expect(secondId).toBe(firstId);
  const otherId = firstId === "bat_girl" ? "potion_boy" : "bat_girl";
  expect(await (await postCharacter(otherId)).json()).toEqual({ characterId: firstId });
  expect(await (await request.get(profileUrl)).json()).toEqual({ characterId: firstId });

  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await page.goto("/?test=1");
    await page.locator("#username-input").fill(username);
    await page.locator("#name-form").press("Enter");
    await expect(page.locator("#character-step")).toBeHidden();
    await expect(page.locator("#lobby-main")).toBeVisible();
    await page.locator("#create-btn").click();
    await waitForGame(page);
    expect(await localPlayer(page)).toEqual({
      character: firstId,
      gender: firstId === "bat_girl" ? "female" : "male",
      money: 125,
    });
  } finally {
    await context.close();
  }
});

test("T4: lobby hiện đúng hình nhân vật đã chọn sau khi xác nhận và khi tải lại", async ({ browser }) => {
  const character = characters[1];
  const username = `lob-${Date.now().toString(36)}`;
  const context = await browser.newContext();
  const page = await context.newPage();

  const lobbySheet = () => page.locator("#lobby-char-preview").evaluate(async (element) => {
    const sheet = getComputedStyle(element).getPropertyValue("--sheet").trim();
    const source = sheet.match(/^url\(["']?(.*?)["']?\)$/)?.[1];
    if (!source) throw new Error(`Invalid --sheet value: ${sheet}`);
    const image = new Image();
    image.src = new URL(source, location.href).href;
    await image.decode();
    return { path: new URL(image.src).pathname, width: image.naturalWidth, height: image.naturalHeight };
  });

  try {
    await page.goto("/?test=1");
    await page.locator("#username-input").fill(username);
    await page.locator("#name-form").press("Enter");
    await selectAndConfirm(page, character);

    await expect(page.locator("#lobby-char-preview")).toBeVisible();
    await expect(page.locator("#lobby-char-name")).toHaveText(character.name);
    await expect(page.locator("#lobby-main #lobby-char-preview")).toHaveCount(1);
    await expect(page.locator("#lobby-main #create-btn")).toBeVisible();

    const preview = await lobbySheet();
    expect(preview.path).toBe(character.sheet);
    expect(preview.width).toBeGreaterThan(0);
    expect(preview.height).toBeGreaterThan(0);

    await page.reload();
    await expect(page.locator("#lobby-main")).toBeVisible();
    await expect(page.locator("#character-step")).toBeHidden();
    await expect(page.locator("#lobby-char-preview")).toBeVisible();
    await expect(page.locator("#lobby-char-name")).toHaveText(character.name);
    const reloaded = await lobbySheet();
    expect(reloaded.path).toBe(character.sheet);
    expect(reloaded.width).toBeGreaterThan(0);
    expect(reloaded.height).toBeGreaterThan(0);
  } finally {
    await context.close();
  }
});
