import assert from "node:assert/strict";
import { test } from "node:test";
import { detectDevice } from "../client/src/install/device";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const ANDROID = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko)";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko)";

const cases: [name: string, ua: string, touch: number, way: string, browser: string, arrow: string | null][] = [
  ["iPhone Safari 18", `${IPHONE} Version/18.5 Mobile/15E148 Safari/604.1`, 5, "ios", "safari", "bottom"],
  ["iPhone Safari 26", `${IPHONE} Version/26.0 Mobile/15E148 Safari/604.1`, 5, "ios", "safari", "bottom-right"],
  ["iPad Safari (says Mac)", `${MAC} Version/18.5 Safari/605.1.15`, 5, "ios", "safari", "top-right-third"],
  ["iPhone Chrome", `${IPHONE} CriOS/140.0.0.0 Mobile/15E148 Safari/604.1`, 5, "ios", "chrome", "top-right"],
  ["iPhone Firefox", `${IPHONE} FxiOS/140.0 Mobile/15E148 Safari/605.1.15`, 5, "ios-other", "other", null],
  ["iPhone Zalo", `${IPHONE} Mobile/15E148 Zalo iOS/600 ZaloTheme/light ZaloLanguage/vn`, 5, "in-app", "other", null],
  ["iPhone Messenger", `${IPHONE} Mobile/15E148 [FBAN/MessengerForiOS;FBAV/500.0;FBDV/iPhone15,2]`, 5, "in-app", "other", null],
  ["iPhone, unknown app", `${IPHONE} Mobile/15E148`, 5, "in-app", "other", null],
  ["Android Chrome", `${ANDROID} Chrome/140.0.0.0 Mobile Safari/537.36`, 5, "android", "chrome", "top-right"],
  ["Android Edge", `${ANDROID} Chrome/140.0.0.0 Mobile Safari/537.36 EdgA/140.0.0.0`, 5, "android", "edge", null],
  ["Samsung Internet", `${ANDROID} SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36`, 5, "android", "samsung", null],
  ["Android Zalo", `${ANDROID} Version/4.0 Chrome/140.0.0.0 Mobile Safari/537.36 Zalo android/12100`, 5, "in-app", "other", null],
  ["Android Facebook", `${ANDROID} Version/4.0 Chrome/140.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/500.0;]`, 5, "in-app", "other", null],
  ["Android, unknown app", "Mozilla/5.0 (Linux; Android 14; SM-A546E; wv) AppleWebKit/537.36 Version/4.0 Chrome/140.0.0.0 Mobile Safari/537.36", 5, "in-app", "other", null],
  ["Windows Chrome", `${WINDOWS} Chrome/140.0.0.0 Safari/537.36`, 0, "desktop", "chrome", null],
  ["Windows Edge, touch screen", `${WINDOWS} Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0`, 10, "desktop", "edge", null],
  ["Mac Safari", `${MAC} Version/18.5 Safari/605.1.15`, 0, "mac-safari", "safari", null],
  ["Linux Firefox", "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0", 0, "desktop-other", "firefox", null],
];

for (const [name, ua, touch, way, browser, arrow] of cases) {
  test(`install page: ${name} -> ${way}`, () => {
    const found = detectDevice(ua, touch);
    assert.deepEqual([found.way, found.browser, found.arrow], [way, browser, arrow]);
  });
}
