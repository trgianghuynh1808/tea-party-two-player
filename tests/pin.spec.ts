import { rm } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { PIN_PATH } from "@boba/shared";
import { createCharacter, registerCharacter, shopFile, shopIdOf, userFile } from "./helpers";
import { TEST_CLIENT_URL, TEST_SERVER_URL } from "./ports";

/**
 * Player PINs in the lobby (`?pin=1` makes the test client ask for a first PIN, as players see it):
 * - T1: first PIN typed twice, then the character; a reload and a room need no PIN.
 * - T2: a new device has to enter it, also without `?pin=1`; a wrong one is refused, and the name can be changed.
 * - T3: too many wrong tries lock with a countdown; the portal resets, the next visit sets a new PIN and the old token is void.
 * - T4: a server from before PINs (404) lets the player in as before; when a PIN can't be set they can go on without.
 * - T5: setting a PIN puts out the other sessions of the name: another device is asked, an own second tab stays signed in.
 * - T6: phones, landscape and upright (page turned): everything on screen and big enough, all by our own keypad.
 */
const LOBBY = "/?test=1&pin=1";
let userSeq = 0;
const names: string[] = [];
const uniqueUser = () => {
  const name = `pin-${Date.now().toString(36)}-${userSeq++}`;
  names.push(name);
  return name;
};

test.afterAll(async () => {
  for (const name of names) {
    const own = [shopFile(name), userFile(name)];
    for (const dir of ["pins", "pinTries"]) own.push(path.join("server/data", dir, `${shopIdOf(name)}.json`));
    for (const file of own) await rm(file, { force: true });
  }
});

const panel = (page: Page) => page.locator(".pin-form");
const title = (page: Page) => page.locator(".pin-title");
const lobby = (page: Page) => page.locator("#lobby-main");

async function open(page: Page, name: string, url = LOBBY) {
  await page.goto(url);
  await page.locator("#username-input").fill(name);
  await page.locator("#lookup-name-btn").click();
}

async function enterPin(page: Page, pin: string) {
  await page.locator(".pin-input").fill(pin);
  await page.locator(".pin-next").click();
}

async function setPin(page: Page, pin: string) {
  await expect(title(page)).toContainText("Đặt mã PIN cho");
  await enterPin(page, pin);
  await expect(title(page)).toHaveText("Nhập lại mã PIN");
  await enterPin(page, pin);
}

/** A PIN set without a page, as on a device we don't look at. */
async function protectedName(pin: string): Promise<string> {
  const name = uniqueUser();
  const res = await fetch(TEST_SERVER_URL + PIN_PATH.set, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: name, pin }),
  });
  expect(res.status).toBe(200);
  return name;
}

const device = (browser: Browser): Promise<BrowserContext> => browser.newContext({ baseURL: TEST_CLIENT_URL });

test("T1: the first PIN is set once; the same device is not asked again", async ({ page }) => {
  const name = uniqueUser();
  await open(page, name);
  await expect(title(page)).toHaveText(`Đặt mã PIN cho ${name}`);
  await expect(page.locator("#name-form")).toBeHidden();
  // Letters are dropped, and four digits are needed.
  await page.locator(".pin-input").pressSequentially("1a2");
  await expect(page.locator(".pin-input")).toHaveValue("12");
  await expect(page.locator(".pin-next")).toBeDisabled();
  await enterPin(page, "0042");
  await enterPin(page, "0043");
  await expect(page.locator(".pin-message")).toContainText("chưa giống nhau");
  await setPin(page, "0042");
  await createCharacter(page);
  await expect(lobby(page)).toBeVisible();
  await expect(panel(page)).toHaveCount(0);

  await page.goto(LOBBY);
  await expect(lobby(page)).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  await page.locator("#create-btn").click();
  await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
  await page.reload();
  await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
});

test("T2: a new device has to enter the PIN", async ({ page, request }) => {
  const name = await protectedName("1234");
  await open(page, name, "/?test=1");
  await expect(title(page)).toHaveText(`Nhập mã PIN của ${name}`);
  await enterPin(page, "9999");
  await expect(page.locator(".pin-message")).toHaveText("Mã PIN chưa đúng. Còn 4 lần thử.");
  await expect(page.locator(".pin-input")).toHaveValue("");

  // A mistyped name: back to the name form, and in with another one.
  await page.locator(".pin-back").click();
  await expect(page.locator("#username-input")).toHaveValue(name);
  const other = uniqueUser();
  await registerCharacter(request, other);
  await page.locator("#username-input").fill(other);
  await page.locator("#lookup-name-btn").click();
  await expect(page.locator("#hello-name")).toHaveText(other);

  await page.locator("#change-name-btn").click();
  await page.locator("#username-input").fill(name);
  await page.locator("#lookup-name-btn").click();
  await enterPin(page, "1234");
  await createCharacter(page);
  await expect(page.locator("#hello-name")).toHaveText(name);
  await page.reload();
  await expect(lobby(page)).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
});

test("T3: wrong tries lock the name; an admin reset lets the next visit set a new PIN", async ({ page, browser }) => {
  const name = uniqueUser();
  const mine = await device(browser);
  const first = await mine.newPage();
  await open(first, name);
  await setPin(first, "1111");
  await createCharacter(first);
  await expect(lobby(first)).toBeVisible();

  await open(page, name);
  for (let i = 0; i < 5; i++) {
    await expect(page.locator(".pin-input")).toHaveJSProperty("readOnly", false);
    await enterPin(page, "2222");
    await expect(page.locator(".pin-message")).not.toHaveText("");
  }
  await expect(page.locator(".pin-message")).toContainText(/Nhập sai nhiều lần quá\. Thử lại sau 0:\d\d\./);
  await expect(page.locator(".pin-next")).toBeDisabled();

  const portal = await mine.newPage();
  portal.on("dialog", (dialog) => void dialog.accept());
  await portal.goto(`${TEST_SERVER_URL}/portal`);
  await portal.locator("#tokenInput").fill("test-admin-token");
  await portal.locator("#loginBtn").click();
  await portal.locator("#searchInput").fill(name);
  await portal.locator("#usersBody tr", { hasText: name }).click();
  await expect(portal.locator("#pinState")).toContainText("Đã đặt lúc");
  await expect(portal.locator("#pinState")).toContainText("Đang khoá");
  await portal.locator("#resetPinBtn").click();
  await expect(portal.locator("#pinState")).toHaveText("Chưa đặt.");
  await expect(portal.locator("#resetPinBtn")).toBeDisabled();

  await open(page, name);
  await setPin(page, "3333");
  await expect(page.locator("#hello-name")).toHaveText(name);
  // The first device's token is void now.
  await first.goto(LOBBY);
  await expect(title(first)).toHaveText(`Nhập mã PIN của ${name}`);
  await enterPin(first, "1111");
  await expect(first.locator(".pin-message")).toContainText("Mã PIN chưa đúng");
  await enterPin(first, "3333");
  await expect(lobby(first)).toBeVisible();
  await mine.close();
});

test("T4: no PIN asked on an older server, and a way in when it can't be set", async ({ page, request }) => {
  const name = uniqueUser();
  await registerCharacter(request, name);
  // What the browser makes of an older server's 404, which has no CORS header.
  await page.route("**/player-pin/*", (route) => route.abort());
  await open(page, name);
  await expect(page.locator("#hello-name")).toHaveText(name);
  await page.unroute("**/player-pin/*");

  await page.route("**/player-pin/set", (route) =>
    route.fulfill({ status: 503, headers: { "Access-Control-Allow-Origin": "*" }, json: { error: "pin_unavailable" } }),
  );
  await page.reload();
  await expect(page.locator(".pin-skip")).toBeHidden();
  await setPin(page, "4444");
  await expect(page.locator(".pin-message")).toContainText("Server đang bận");
  await page.locator(".pin-skip").click();
  await expect(page.locator("#hello-name")).toHaveText(name);
});

test("T5: a PIN set elsewhere asks the other devices and leaves the own tabs signed in", async ({ page, browser, request }) => {
  const name = uniqueUser();
  await registerCharacter(request, name);
  // Another device, in the lobby without a PIN yet.
  const other = await device(browser);
  const stranger = await other.newPage();
  await open(stranger, name, "/?test=1");
  await expect(lobby(stranger)).toBeVisible();
  // An own second tab, in a room.
  const mine = await device(browser);
  const tab = await mine.newPage();
  await open(tab, name, "/?test=1");
  await tab.locator("#create-btn").click();
  await tab.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);

  const setter = await mine.newPage();
  await setter.goto(LOBBY);
  await setPin(setter, "5555");
  await expect(lobby(setter)).toBeVisible();

  await expect(title(stranger)).toHaveText(`Nhập mã PIN của ${name}`, { timeout: 15_000 });
  await expect(lobby(tab)).toBeVisible();
  // Past the next tries to connect: nobody puts anybody out.
  await page.waitForTimeout(7000);
  for (const own of [tab, setter]) {
    await expect(lobby(own)).toBeVisible();
    await expect(panel(own)).toHaveCount(0);
  }
  await enterPin(stranger, "5555");
  await expect(lobby(stranger)).toBeVisible();
  await other.close();
  await mine.close();
});

for (const [shape, viewport] of [
  ["landscape", { width: 844, height: 390 }],
  ["upright", { width: 390, height: 844 }],
  ["small upright", { width: 360, height: 640 }],
] as const) {
  test(`T6: a phone held ${shape} has everything on screen`, async ({ browser, request }) => {
    const name = uniqueUser();
    await registerCharacter(request, name);
    const phone = await browser.newContext({ baseURL: TEST_CLIENT_URL, viewport, hasTouch: true, isMobile: true });
    const page = await phone.newPage();
    await open(page, name);
    await expect(title(page)).toContainText("Đặt mã PIN cho");
    expect(await page.evaluate(() => document.body.classList.contains("force-landscape"))).toBe(shape !== "landscape");
    for (const target of await page.locator(".pin-title, .pin-box, .pin-message, .pin-key, .pin-next, .pin-back").all()) {
      const box = (await target.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    }
    for (const key of await page.locator(".pin-key, .pin-box").all()) {
      const box = (await key.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    }
    // The system keyboard stays away, and the keypad does it all.
    await expect(page.locator(".pin-input")).toHaveAttribute("inputmode", "none");
    const key = (text: string) => page.locator(".pin-key", { hasText: text }).tap();
    for (let round = 0; round < 2; round++) {
      for (const digit of ["6", "0", "9", "⌫", "7", "8"]) await key(digit);
      await expect(page.locator(".pin-input")).toHaveValue("6078");
      await page.locator(".pin-next").tap();
    }
    await expect(page.locator("#hello-name")).toHaveText(name);
    await phone.close();
  });
}
