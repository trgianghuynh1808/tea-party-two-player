// Which way to install the game this browser has. Pure: unit-tests/install-device.test.ts feeds it user agents.

export type InstallWay =
  /** Opened inside another app (Zalo, Messenger...): it can't install anything, the page has to move to a browser. */
  | "in-app"
  /** iPhone / iPad: by hand, through Share. */
  | "ios"
  /** iPhone / iPad browsers whose own menus differ too much: move to Safari. */
  | "ios-other"
  /** Browsers with an install prompt, and those without one that still have a menu entry. */
  | "android"
  | "desktop"
  /** Safari on a Mac: File > Add to Dock. */
  | "mac-safari"
  /** Firefox on a computer can't install web apps. */
  | "desktop-other";

/** Where the button that starts the steps is, for the arrow. */
export type ArrowSpot = "bottom" | "bottom-right" | "top-right" | "top-right-third" | null;

export interface InstallDevice {
  way: InstallWay;
  os: "android" | "ios" | "desktop";
  browser: "safari" | "chrome" | "edge" | "samsung" | "firefox" | "other";
  tablet: boolean;
  /** iPhone Safari 26+: Share moved into the ••• button. */
  shareInMore: boolean;
  arrow: ArrowSpot;
}

const IN_APP = /\bZalo|FBAN|FBAV|FB_IAB|FBIOS|MessengerForiOS|MessengerLite|Instagram|Threads|\bLine\/|TikTok|musical_ly|BytedanceWebview|Viber|Snapchat|Twitter|Pinterest|Telegram|GSA\//i;

export function detectDevice(ua: string, maxTouchPoints = 0): InstallDevice {
  // iPads call themselves Macs; Macs have no touch screen.
  const ipad = /iPad/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1);
  const ios = ipad || /iPhone|iPod/.test(ua);
  const android = !ios && /Android/.test(ua);
  const os = ios ? "ios" : android ? "android" : "desktop";
  const device = (way: InstallWay, browser: InstallDevice["browser"], rest: Partial<InstallDevice> = {}): InstallDevice => ({
    way,
    os,
    browser,
    tablet: ipad || (android && !/Mobile/.test(ua)),
    shareInMore: false,
    arrow: null,
    ...rest,
  });

  // Apps without a name of their own: Android marks its web views "; wv", iOS ones lack "Safari/".
  const webView = (android && /;\s*wv\)/.test(ua)) || (ios && !/Safari\//.test(ua));
  if (os !== "desktop" && (IN_APP.test(ua) || webView)) return device("in-app", "other");

  if (ios) {
    if (/CriOS/.test(ua)) return device("ios", "chrome", { arrow: "top-right" });
    if (/FxiOS|EdgiOS|OPiOS|OPT\/|DuckDuckGo|YaBrowser|coc_coc/i.test(ua)) return device("ios-other", "other");
    if (ipad) return device("ios", "safari", { arrow: "top-right-third" });
    const shareInMore = Number(/Version\/(\d+)/.exec(ua)?.[1] ?? 0) >= 26;
    return device("ios", "safari", { shareInMore, arrow: shareInMore ? "bottom-right" : "bottom" });
  }

  const browser = /SamsungBrowser/.test(ua) ? "samsung" : /Firefox/.test(ua) ? "firefox" : /Edg(A|)\//.test(ua) ? "edge" : /Chrome\//.test(ua) ? "chrome" : "other";
  if (android) {
    const arrow = browser === "samsung" || browser === "edge" ? null : "top-right";
    return device("android", browser, { arrow });
  }
  if (browser === "other" && /Macintosh.*Version\/.*Safari\//.test(ua)) return device("mac-safari", "safari");
  return device(browser === "chrome" || browser === "edge" ? "desktop" : "desktop-other", browser);
}
