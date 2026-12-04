import { expect, test } from "@playwright/test";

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

test("T1: chọn và chơi bằng hai nhân vật mới", async ({ browser }) => {
  for (const character of characters) {
    const context = await browser.newContext();
    const page = await context.newPage();

    try {
      await page.goto("/?test=1");
      await page.locator("#username-input").fill(`${character.usernamePrefix}-${Date.now().toString(36)}`);
      await page.locator("#name-form button[type=submit]").click();

      const option = page.locator("#char-picker .char-option", { hasText: character.name });
      await page.locator(`.gender-tab[data-gender="${character.otherGender}"]`).click();
      await expect(option).toHaveCount(0);

      await page.locator(`.gender-tab[data-gender="${character.gender}"]`).click();
      await expect(option).toHaveCount(1);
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

      await page.locator("#create-btn").click();
      await page.waitForFunction(() => {
        const game = (
          window as unknown as {
            __GAME__?: {
              room: { sessionId: string };
              state?: { players?: { get(id: string): { character: string } | undefined } };
            };
          }
        ).__GAME__;
        return game?.state?.players?.get(game.room.sessionId)?.character;
      });
      const characterId = await page.evaluate(() => {
        const game = (
          window as unknown as {
            __GAME__: {
              room: { sessionId: string };
              state: { players: { get(id: string): { character: string } } };
            };
          }
        ).__GAME__;
        return game.state.players.get(game.room.sessionId).character;
      });
      expect(characterId).toBe(character.id);
    } finally {
      await context.close();
    }
  }
});
