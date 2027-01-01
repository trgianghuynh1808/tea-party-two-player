import { expect, test } from "@playwright/test";
import { joinAsHost, startRestaurantShift } from "./helpers";

/**
 * Leaving while the server still sends:
 * - T1: "Rời" in the middle of a shift on a slow connection: the clock ticks on for a moment without drawing on the
 *   scene that is gone, and the lobby works.
 */
test("T1: leaving in the middle of a shift on a slow connection breaks nothing", async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => void (msg.type() === "error" && errors.push(msg.text())));
  await page.addInitScript(() => {
    const w = window as unknown as { sendDelay?: number };
    const { send } = WebSocket.prototype;
    WebSocket.prototype.send = function (data) {
      if (!w.sendDelay) return send.call(this, data as string);
      // The SDK reuses its buffer.
      const copy = typeof data === "string" ? data : new Uint8Array(data as Uint8Array<ArrayBuffer>);
      setTimeout(() => this.readyState === WebSocket.OPEN && send.call(this, copy), w.sendDelay);
    };
  });
  await joinAsHost(page, `leave-${Date.now().toString(36)}`);
  await startRestaurantShift(page);
  errors.length = 0;
  await page.evaluate(() => {
    (window as unknown as { sendDelay: number }).sendDelay = 2500; // the shift's clock ticks twice meanwhile
    document.querySelector<HTMLButtonElement>("#leave-btn")!.click();
  });
  await expect(page.locator("#create-btn")).toBeVisible();
  await page.waitForTimeout(4000);
  expect(errors).toEqual([]);
  await page.evaluate(() => ((window as unknown as { sendDelay: number }).sendDelay = 0));
  await page.locator("#create-btn").click();
  await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
});
