import { rm } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { submitPlayerName, userFile } from "./helpers";

/**
 * The name form before the game's script runs (slow phones):
 * - T1: a press on "Tiếp tục", or Enter, keeps the page and the name, and goes through by itself once the script is there.
 * - T2: the same with an unusable name: the usual message, and the name can be corrected.
 * - T3: pressed with an empty field by somebody this browser knows: in with the remembered name.
 * - T4: the script can't be loaded: a message and a button that reloads the page.
 */

/** Open the lobby with main.ts held back; the returned function lets it load. */
async function openSlowly(page: Page): Promise<() => void> {
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route(/\/src\/main\.ts/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/?test=1", { waitUntil: "commit" });
  await page.locator("#name-form button").waitFor();
  return release;
}

for (const press of ["click", "Enter"] as const) {
  test(`T1: ${press} before the script has loaded keeps the name and goes through without a second press`, async ({ page }) => {
    const name = `early-${press[0]}-${Date.now().toString(36)}`;
    let loads = 0;
    page.on("domcontentloaded", () => loads++);
    try {
      const release = await openSlowly(page);
      await page.locator("#username-input").fill(name);
      if (press === "click") await page.locator("#lookup-name-btn").click();
      else await page.locator("#username-input").press("Enter");
      await page.waitForTimeout(500);
      expect(new URL(page.url()).search).toBe("?test=1");
      await expect(page.locator("#username-input")).toHaveValue(name);
      await expect(page.locator("#lookup-name-btn")).toHaveText("Đang tải…");
      release();
      // A new name goes on to picking a character.
      await expect(page.locator("#character-step")).toBeVisible({ timeout: 30_000 });
      await expect(page.locator("#character-username")).toHaveText(name);
      expect(loads).toBe(1);
    } finally {
      await rm(userFile(name), { force: true });
    }
  });
}

test("T2: an unusable name pressed early gets the usual message and can be corrected", async ({ page }) => {
  const name = `early-x-${Date.now().toString(36)}`;
  try {
    const release = await openSlowly(page);
    await page.locator("#username-input").fill("!!");
    await page.locator("#lookup-name-btn").click();
    release();
    await expect(page.locator("#lobby-error")).toContainText("Tên dài", { timeout: 30_000 });
    await expect(page.locator("#lookup-name-btn")).toHaveText("Tiếp tục");
    await page.locator("#username-input").fill(name);
    await page.locator("#lookup-name-btn").click();
    await expect(page.locator("#character-username")).toHaveText(name);
  } finally {
    await rm(userFile(name), { force: true });
  }
});

test("T3: an early press with an empty field goes in with the remembered name", async ({ page }) => {
  const name = `early-r-${Date.now().toString(36)}`;
  try {
    await page.goto("/?test=1");
    await submitPlayerName(page, name);
    await expect(page.locator("#lobby-main")).toBeVisible();
    const release = await openSlowly(page);
    await expect(page.locator("#username-input")).toHaveValue("");
    await page.locator("#lookup-name-btn").click();
    release();
    await expect(page.locator("#lobby-main")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("#hello-name")).toContainText(name);
    await expect(page.locator("#lobby-error")).toHaveText("");
  } finally {
    await rm(userFile(name), { force: true });
  }
});

test("T4: when the script can't be loaded the page says so, and its button loads it again", async ({ page }) => {
  await page.route(/\/src\/main\.ts/, (route) => route.abort());
  await page.goto("/?test=1");
  await expect(page.locator("#lobby-error")).toContainText("Không tải được trò chơi");
  await expect(page.locator("#lookup-name-btn")).toBeDisabled();
  await page.unroute(/\/src\/main\.ts/);
  await page.locator("#reload-btn").click();
  await expect(page.locator("#lookup-name-btn")).toBeEnabled({ timeout: 30_000 });
  await expect(page.locator("#reload-btn")).toBeHidden();
  await page.locator("#username-input").fill("!!");
  await page.locator("#lookup-name-btn").click();
  await expect(page.locator("#lobby-error")).toContainText("Tên dài");
});
