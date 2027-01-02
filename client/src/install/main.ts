// The install page (/cai-dat/): finds out which way this device installs web apps and shows only that one.

import { detectDevice, type ArrowSpot, type InstallDevice } from "./device";
import "./install.css";

/** Chrome / Edge / Samsung Internet; not in TypeScript's DOM types. */
interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/** The browser offers the prompt once it has read the manifest and the icons; after this long, show the manual way. */
const PROMPT_WAIT_MS = 5000;

const GAME_URL = import.meta.env.BASE_URL;
const PAGE_URL = `${location.origin}${GAME_URL}cai-dat/`;

const body = document.getElementById("install-body")!;
const arrow = document.getElementById("install-arrow")!;
const device = detectDevice(navigator.userAgent, navigator.maxTouchPoints);
/** The page says so: a late install prompt or the wait for one must not replace that. */
let alreadyInstalled = false;

const SHARE = `<svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3M8 6.5 12 2.5l4 4M8 10H5.5v11h13V10H16" /></svg>`;
const ADD = `<svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4" /><path d="M12 8v8M8 12h8" /></svg>`;
const DOTS = `<svg class="glyph dots" viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>`;
const DOTS_UP = DOTS.replace("glyph dots", "glyph dots up");
const BARS = `<svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>`;

const steps = (...items: string[]) => `<ol class="steps">${items.map((item) => `<li><span>${item}</span></li>`).join("")}</ol>`;
const copyBlock = `<button id="copy-link" class="btn" type="button">📋 Chép đường dẫn</button><input id="page-link" class="page-link" readonly aria-label="Đường dẫn trang cài đặt" />`;

/** Every text here is ours: nothing from the address or the user agent goes into the HTML. */
function show(html: string, spot: ArrowSpot = null): void {
  body.innerHTML = html;
  arrow.hidden = !spot;
  arrow.dataset.spot = spot ?? "";
  const link = body.querySelector<HTMLInputElement>("#page-link");
  if (link) link.value = PAGE_URL;
  body.querySelector("#copy-link")?.addEventListener("click", (e) => void copyLink(e.currentTarget as HTMLButtonElement, link!));
}

async function copyLink(button: HTMLButtonElement, link: HTMLInputElement): Promise<void> {
  let copied = false;
  try {
    await navigator.clipboard.writeText(PAGE_URL);
    copied = true;
  } catch {
    // Web views often refuse the clipboard API: the old way, and the link stays selected for a long press.
    link.focus();
    link.setSelectionRange(0, link.value.length);
    copied = document.execCommand("copy");
  }
  button.textContent = copied ? "✅ Đã chép" : "Giữ vào đường dẫn bên dưới để chép";
}

// ---------------------------------------------------------------- Browsers with an install prompt

function manualSteps({ os, browser }: InstallDevice): string {
  if (os === "desktop") {
    return browser === "edge"
      ? steps(`Bấm ${DOTS} ở góc trên bên phải`, `Chọn <b>Ứng dụng</b> (hoặc <b>Công cụ khác → Ứng dụng</b>)`, `Chọn <b>Cài đặt trang này dưới dạng ứng dụng</b>`)
      : steps(`Bấm ${DOTS_UP} ở góc trên bên phải`, `Chọn <b>Truyền, lưu và chia sẻ</b>`, `Chọn <b>Cài đặt trang dưới dạng ứng dụng</b>`);
  }
  const add = `Chọn ${ADD} <b>Thêm vào màn hình chính</b> hoặc <b>Cài đặt ứng dụng</b>`;
  if (browser === "samsung") return steps(`Bấm ${BARS} ở góc dưới bên phải`, `Chọn ${ADD} <b>Thêm trang vào</b>`, `Chọn <b>Màn hình chính</b>`);
  if (browser === "edge") return steps(`Bấm nút menu ở thanh dưới cùng`, add, `Bấm <b>Cài đặt</b>`);
  return steps(`Bấm ${DOTS_UP} ở góc trên bên phải`, add, `Bấm <b>Cài đặt</b>`);
}

function runPromptInstall(): void {
  let waiting = window.setTimeout(showManual, PROMPT_WAIT_MS);
  let done = false;

  function showManual(): void {
    if (alreadyInstalled) return;
    show(`<p class="lead">Làm theo ${device.os === "android" ? "3 bước" : "các bước"} này nhé:</p>${manualSteps(device)}`, device.arrow);
  }

  function showInstalled(): void {
    done = true;
    clearTimeout(waiting);
    const where = device.os === "android" ? "màn hình chính" : "máy tính";
    show(`<p class="lead big">🎉 Xong rồi!</p><p class="lead">Mở biểu tượng ly trà sữa trên ${where} để chơi.</p>`);
  }

  show(`<button id="install-btn" class="btn primary huge" type="button" disabled>Đang chuẩn bị…</button>`);

  // May come late (slow network) or again after a refusal: the button always wins over the steps.
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    if (done || alreadyInstalled) return;
    clearTimeout(waiting);
    const event = e as InstallPromptEvent;
    show(`<button id="install-btn" class="btn primary huge" type="button">Cài đặt</button><p class="lead">Bấm <b>Cài đặt</b> thêm một lần nữa khi máy hỏi.</p>`);
    const button = document.getElementById("install-btn") as HTMLButtonElement;
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        await event.prompt();
        const { outcome } = await event.userChoice;
        if (done) return;
        if (outcome === "accepted") {
          button.textContent = "Đang cài…";
          // `appinstalled` normally follows within seconds; some browsers never send it.
          waiting = window.setTimeout(showInstalled, 15_000);
          return;
        }
      } catch {
        /* the prompt can't be used any more */
      }
      if (!done && button.isConnected) showManual();
    });
  });
  window.addEventListener("appinstalled", showInstalled);
}

// ---------------------------------------------------------------- Everyone else

function showInApp(): void {
  const ios = device.os === "ios";
  const target = ios ? "Safari" : "Chrome";
  // One tap on Android, where the app lets it through; the steps below cover the others.
  const open = ios ? "" : `<a id="open-chrome" class="btn primary huge">Mở bằng Chrome</a>`;
  show(`<p class="lead">${ios ? `Cần mở trang này bằng <b>${target}</b> để cài game:` : "Cần mở trang này bằng <b>Chrome</b> để cài game."}</p>${open}
    ${ios ? "" : `<p class="lead small">Bấm mà không mở được thì:</p>`}
    ${steps(`Bấm ${DOTS} ở góc màn hình`, `Chọn <b>Mở bằng trình duyệt</b> hoặc <b>Mở trong ${target}</b>`)}
    <p class="lead small">Không thấy? Chép đường dẫn, mở ${target} rồi dán vào:</p>${copyBlock}`);
  const link = body.querySelector<HTMLAnchorElement>("#open-chrome");
  if (link) link.href = `intent://${location.host}${GAME_URL}cai-dat/#Intent;scheme=${location.protocol.slice(0, -1)};package=com.android.chrome;end`;
}

function showIos(): void {
  const first = device.shareInMore
    ? `Bấm ${DOTS} rồi chọn ${SHARE} <b>Chia sẻ</b>`
    : `Bấm ${SHARE} <b>Chia sẻ</b> trên thanh trình duyệt`;
  show(
    `<p class="lead">Chỉ 3 bước là xong:</p>
    ${steps(first, `Kéo xuống, chọn ${ADD} <b>Thêm vào MH chính</b>`, `Bấm <b>Thêm</b> ở góc trên`)}
    ${device.shareInMore ? `<p class="lead small">Không thấy ở bước 2? Bấm <b>Xem thêm</b>.</p>` : ""}`,
    device.arrow,
  );
}

function render(): void {
  switch (device.way) {
    case "in-app":
      return showInApp();
    case "ios":
      return showIos();
    case "ios-other":
      return show(`<p class="lead">Chép đường dẫn, mở <b>Safari</b> rồi dán vào để cài game:</p>${copyBlock}`);
    case "mac-safari":
      return show(`<p class="lead">Chỉ 2 bước là xong:</p>${steps(`Trên thanh menu, bấm <b>Tệp</b>`, `Chọn <b>Thêm vào Dock</b>, rồi bấm <b>Thêm</b>`)}`);
    case "desktop-other":
      return show(`<p class="lead">Chép đường dẫn, mở <b>Chrome</b> hoặc <b>Edge</b> rồi dán vào để cài game:</p>${copyBlock}`);
    default:
      return runPromptInstall();
  }
}

/** Opened from the installed app's icon, or its window. F11 on a computer also counts as "fullscreen": not that one. */
function runsAsApp(): boolean {
  const modes = ["standalone", "minimal-ui", ...(device.os === "desktop" ? [] : ["fullscreen"])];
  return (navigator as { standalone?: boolean }).standalone === true || modes.some((mode) => matchMedia(`(display-mode: ${mode})`).matches);
}

/** The browser knows the game is installed (Chrome and Edge; matches related_applications of the manifest). */
async function isInstalled(): Promise<boolean> {
  const nav = navigator as { getInstalledRelatedApps?: () => Promise<unknown[]> };
  try {
    return ((await nav.getInstalledRelatedApps?.()) ?? []).length > 0;
  } catch {
    return false;
  }
}

/** Nothing left to install. Phones go to the game; a computer keeps the page for its QR code, which friends scan. */
function leaveOrShowQr(): void {
  if (device.os !== "desktop") return location.replace(GAME_URL);
  alreadyInstalled = true;
  show(`<p class="lead">Máy này đã cài game rồi.</p><a id="play-btn" class="btn primary huge">Vào chơi</a>`);
  body.querySelector<HTMLAnchorElement>("#play-btn")!.href = GAME_URL;
  document.getElementById("play-link")!.hidden = true;
  showQr();
}

function showQr(): void {
  document.getElementById("install-qr")!.hidden = device.os !== "desktop";
}

if (runsAsApp()) {
  leaveOrShowQr();
} else {
  render();
  showQr();
  void isInstalled().then((installed) => {
    if (installed) leaveOrShowQr();
  });
  // Registered here only: the game itself doesn't need it. See public/sw.js.
  navigator.serviceWorker?.register(`${GAME_URL}sw.js`, { scope: GAME_URL, updateViaCache: "none" }).catch(() => {});
}
