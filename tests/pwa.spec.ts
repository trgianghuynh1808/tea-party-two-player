import { expect, test, type Browser, type BrowserContextOptions, type Page } from "@playwright/test";
import jsQR from "jsqr";
import { TEST_CLIENT_URL } from "./ports";

// The installable app: manifest, icons, service worker, and the install page (/cai-dat/) for each kind of device.
// The browser's own install window can't be driven here: the tests send a stand-in `beforeinstallprompt`.

const INSTALL_URL = "https://tea-party-game.eridev.asia/cai-dat/";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const ANDROID = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko)";
const ANDROID_CHROME = `${ANDROID} Chrome/140.0.0.0 Mobile Safari/537.36`;

const phone = (userAgent: string): BrowserContextOptions => ({
  userAgent,
  viewport: { width: 390, height: 664 },
  isMobile: true,
  hasTouch: true,
});

async function open(browser: Browser, options: BrowserContextOptions, run: (page: Page) => Promise<void>, init?: () => void): Promise<void> {
  const context = await browser.newContext({ baseURL: TEST_CLIENT_URL, ...options });
  try {
    const page = await context.newPage();
    if (init) await page.addInitScript(init);
    await page.goto("/cai-dat/");
    await run(page);
  } finally {
    await context.close();
  }
}

/** What Chrome sends when the game can be installed; `outcome` is the player's answer. */
const offerInstall = (page: Page, outcome: "accepted" | "dismissed") =>
  page.evaluate((answer) => {
    const event = new Event("beforeinstallprompt", { cancelable: true });
    const w = window as { __prompts?: number };
    Object.assign(event, {
      prompt: async () => void (w.__prompts = (w.__prompts ?? 0) + 1),
      userChoice: Promise.resolve({ outcome: answer }),
    });
    window.dispatchEvent(event);
  }, outcome);

test("T1: the manifest names the app, its icons load in their sizes, and Chrome finds nothing missing", async ({ page, request }) => {
  await page.goto("/cai-dat/");
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  const url = new URL(href!, page.url());
  const manifest = await (await request.get(url.href)).json();
  expect(manifest).toMatchObject({ name: "Quán Trà Sữa", display: "standalone", orientation: "landscape", start_url: "./", scope: "./" });

  const touchIcon = await page.locator('link[rel="apple-touch-icon"]').getAttribute("href");
  const icons = [...manifest.icons, { src: touchIcon, sizes: "180x180" }] as { src: string; sizes: string }[];
  expect(icons).toHaveLength(5);
  for (const icon of icons) {
    const size = await page.evaluate(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      return `${img.naturalWidth}x${img.naturalHeight}`;
    }, new URL(icon.src, url).href);
    expect(size, icon.src).toBe(icon.sizes);
  }

  const cdp = await page.context().newCDPSession(page);
  const { errors } = await cdp.send("Page.getAppManifest");
  expect(errors).toEqual([]);
  // Tests run in a private window, where nothing can be installed: the only complaint allowed.
  const { installabilityErrors } = await cdp.send("Page.getInstallabilityErrors");
  expect(installabilityErrors.map((e) => e.errorId).filter((id) => id !== "in-incognito")).toEqual([]);
});

test("T2: the game is offered as an app too, keeps its own title and doesn't wait for anything", async ({ page }) => {
  await page.goto("/?test=1");
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(1);
  await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute("content", "Quán Trà Sữa");
  await expect(page).toHaveTitle("Nhà Ngọc và Giang");
  await expect(page.locator("#lookup-name-btn")).toBeEnabled();
  expect(await page.evaluate(() => navigator.serviceWorker.getRegistrations().then((r) => r.length))).toBe(0);
});

test("T3: under the service worker every load is from the network and a new version still shows the popup", async ({ page }) => {
  await page.goto("/cai-dat/");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.goto("/?test=1");
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.waitForFunction(() => !!(window as { __UPDATE__?: unknown }).__UPDATE__);
  expect(await page.evaluate(() => caches.keys())).toEqual([]);
  await expect(page.locator("#update-modal")).toHaveCount(0);

  let asked = 0;
  await page.context().route("**/version.json*", (route) => {
    asked += 1;
    return route.fulfill({ json: { id: "new-build" } });
  });
  await page.evaluate(() => (window as { __UPDATE__?: { check(): Promise<void> } }).__UPDATE__!.check());
  await expect(page.locator("#update-modal")).toBeVisible();
  expect(asked).toBeGreaterThan(0);

  // No network, no answer: nothing old can come out of the worker.
  await page.context().unroute("**/version.json*");
  await page.context().setOffline(true);
  expect(await page.evaluate(() => fetch("version.json").then(() => "answered", () => "failed"))).toBe("failed");
  await page.context().setOffline(false);
});

test("T4: Android: one button installs; a refusal shows the steps; a later offer brings the button back", async ({ browser }) => {
  await open(browser, phone(ANDROID_CHROME), async (page) => {
    await expect(page.locator("#install-btn")).toBeDisabled();
    await expect(page.locator("#install-qr")).toBeHidden();

    await offerInstall(page, "dismissed");
    await page.locator("#install-btn").tap();
    await expect(page.locator(".steps li")).toHaveCount(3);
    await expect(page.locator("#install-arrow")).toHaveAttribute("data-spot", "top-right");

    await offerInstall(page, "accepted");
    await expect(page.locator("#install-btn")).toHaveText("Cài đặt");
    await expect(page.locator("#install-arrow")).toBeHidden();
    await page.locator("#install-btn").tap();
    await expect(page.locator("#install-btn")).toHaveText("Đang cài…");
    expect(await page.evaluate(() => (window as { __prompts?: number }).__prompts)).toBe(2);
    await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
    await expect(page.locator("#install-body")).toContainText("Xong rồi");
  });
});

test("T5: when the browser offers nothing, the steps take the button's place", async ({ browser }) => {
  await open(browser, phone(ANDROID_CHROME), async (page) => {
    await expect(page.locator(".steps li")).toHaveCount(3, { timeout: 15_000 });
    await expect(page.locator("#install-btn")).toHaveCount(0);
  });
});

test("T6: iPhone: three steps with the arrow at Safari's button, on one screen", async ({ browser }) => {
  for (const [version, spot] of [["18.5", "bottom"], ["26.0", "bottom-right"]]) {
    await open(browser, phone(`${IPHONE} Version/${version} Mobile/15E148 Safari/604.1`), async (page) => {
      await expect(page.locator(".steps li")).toHaveCount(3);
      await expect(page.locator("#install-body")).toContainText("Thêm vào MH chính");
      await expect(page.locator("#install-arrow")).toHaveAttribute("data-spot", spot);
      const last = (await page.locator(".steps li").last().boundingBox())!;
      const arrow = (await page.locator("#install-arrow").boundingBox())!;
      expect(last.y + last.height).toBeLessThan(arrow.y);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    });
  }
});

test("T7: inside Zalo, Messenger and Facebook: how to get to a real browser, and the link to copy", async ({ browser }) => {
  const apps: [ua: string, target: string, oneTap: number][] = [
    [`${IPHONE} Mobile/15E148 Zalo iOS/600`, "Safari", 0],
    [`${IPHONE} Mobile/15E148 [FBAN/MessengerForiOS;FBAV/500.0]`, "Safari", 0],
    [`${ANDROID} Version/4.0 Chrome/140.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/500.0;]`, "Chrome", 1],
  ];
  for (const [ua, target, oneTap] of apps) {
    await open(browser, { ...phone(ua), permissions: ["clipboard-read", "clipboard-write"] }, async (page) => {
      await expect(page.locator("#install-body")).toContainText(target);
      await expect(page.locator("#install-btn")).toHaveCount(0);
      await expect(page.locator("#open-chrome")).toHaveCount(oneTap);
      if (oneTap) await expect(page.locator("#open-chrome")).toHaveAttribute("href", /^intent:\/\/localhost:\d+\/cai-dat\/#Intent;scheme=http;/);
      await page.locator("#copy-link").tap();
      await expect(page.locator("#copy-link")).toContainText("Đã chép");
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${TEST_CLIENT_URL}/cai-dat/`);
    });
  }
});

test("T8: desktop: the button, and a QR code that reads as the public install page", async ({ page }) => {
  await page.goto("/cai-dat");
  await expect(page).toHaveURL(/\/cai-dat\/$/);
  await offerInstall(page, "accepted");
  await expect(page.locator("#install-btn")).toBeEnabled();
  const code = page.locator("#install-qr img");
  await expect(code).toBeVisible();
  const pixels = await code.evaluate((img: HTMLImageElement) => {
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    return { data: [...ctx.getImageData(0, 0, canvas.width, canvas.height).data], width: canvas.width, height: canvas.height };
  });
  expect(jsQR(Uint8ClampedArray.from(pixels.data), pixels.width, pixels.height)?.data).toBe(INSTALL_URL);
});

test("T9: phones: the installed app, or a browser that knows it is installed, goes straight to the game", async ({ browser }) => {
  const asApp = () => Object.defineProperty(navigator, "standalone", { value: true });
  const known = () => Object.defineProperty(navigator, "getInstalledRelatedApps", { value: async () => [{ platform: "webapp" }] });
  for (const init of [asApp, known]) {
    await open(browser, phone(ANDROID_CHROME), async (page) => {
      await expect(page).toHaveURL(`${TEST_CLIENT_URL}/`);
      await expect(page.locator("#name-form")).toBeVisible();
    }, init);
  }
});

test("T10: on a phone held upright the turned game keeps clear of the notch and the home bar", async ({ browser }) => {
  const context = await browser.newContext({ baseURL: TEST_CLIENT_URL, ...phone(`${IPHONE} Version/18.5 Mobile/15E148 Safari/604.1`) });
  try {
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 59, bottom: 34, left: 0, right: 0 } });
    await page.goto("/?test=1");
    await expect(page.locator("body")).toHaveClass(/force-landscape/);
    const padding = () =>
      page.evaluate(() => {
        const screen = document.getElementById("game-screen")!;
        screen.hidden = false;
        const s = getComputedStyle(screen);
        return [s.paddingLeft, s.paddingRight, s.paddingTop, s.paddingBottom];
      });
    expect(await padding()).toEqual(["59px", "34px", "6px", "6px"]);

    await page.setViewportSize({ width: 844, height: 390 });
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 0, bottom: 21, left: 59, right: 59 } });
    await expect(page.locator("body")).not.toHaveClass(/force-landscape/);
    expect(await padding()).toEqual(["59px", "59px", "6px", "21px"]);
  } finally {
    await context.close();
  }
});

test("T11: an installed computer keeps the QR code and gets a button to play", async ({ browser }) => {
  const asApp = () => Object.defineProperty(navigator, "standalone", { value: true });
  const known = () => Object.defineProperty(navigator, "getInstalledRelatedApps", { value: async () => [{ platform: "webapp" }] });
  for (const init of [asApp, known]) {
    await open(browser, { viewport: { width: 1280, height: 800 } }, async (page) => {
      await expect(page.locator("#play-btn")).toHaveText("Vào chơi");
      await expect(page.locator("#install-qr img")).toBeVisible();
      await expect(page.locator("#play-link")).toBeHidden();
      // Neither a late offer nor the end of the wait for one (5 s) brings the install steps back.
      await offerInstall(page, "accepted");
      await page.waitForTimeout(5500);
      await expect(page.locator("#install-btn, .steps")).toHaveCount(0);
      await page.locator("#play-btn").click();
      await expect(page).toHaveURL(`${TEST_CLIENT_URL}/`);
      await expect(page.locator("#name-form")).toBeVisible();
    }, init);
  }
});

test("T12: the game holds back the browser's own install offer", async ({ page }) => {
  await page.goto("/?test=1");
  const shown = await page.evaluate(() => window.dispatchEvent(new Event("beforeinstallprompt", { cancelable: true })));
  expect(shown).toBe(false);
});
