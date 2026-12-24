import { GRAPHICS_MENU, SlowFrameWatch, graphicsLevel, setGraphicsLevel } from "../graphics";

/** "Đồ hoạ" menu: one button per level, the one in use is marked. A press applies at once and keeps the menu open. */
export function buildGraphicsPanel(): HTMLElement {
  const root = document.createElement("div");
  root.className = "graphics-panel";
  root.setAttribute("role", "radiogroup");
  root.setAttribute("aria-label", "Đồ hoạ");
  const mark = () => {
    for (const el of root.querySelectorAll<HTMLElement>(".graphics-level")) el.setAttribute("aria-checked", String(el.dataset.level === graphicsLevel()));
  };
  for (const { id, label, about } of GRAPHICS_MENU) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "graphics-level";
    btn.dataset.level = id;
    btn.setAttribute("role", "radio");
    const name = document.createElement("strong");
    name.textContent = label;
    const text = document.createElement("span");
    text.textContent = about;
    btn.append(name, text);
    btn.addEventListener("click", () => {
      setGraphicsLevel(id);
      mark();
    });
    root.append(btn);
  }
  mark();
  return root;
}

const HINT_MS = 20_000;
/** Once per visit (a reload keeps it), see `watchFrameRate`. */
const HINT_KEY = "boba-graphics-hint";
/** Remembers it too when the browser blocks sessionStorage (then a reload forgets). */
let hintUsed = false;

function wasHintUsed(): boolean {
  try {
    return hintUsed || sessionStorage.getItem(HINT_KEY) !== null;
  } catch {
    return hintUsed;
  }
}

function markHintUsed(): void {
  hintUsed = true;
  try {
    sessionStorage.setItem(HINT_KEY, "1");
  } catch {
    // Kept in memory only.
  }
}

/** One small line under the top row, clear of the joystick, the action button and the pond's controls; a press opens the menu. */
export function showSlowHint(parent: HTMLElement, open: () => void): void {
  parent.querySelector(".graphics-hint")?.remove();
  const hint = document.createElement("button");
  hint.type = "button";
  hint.className = "graphics-hint";
  hint.textContent = "Máy hơi chậm? Vào Đồ hoạ để giảm";
  const timer = setTimeout(() => hint.remove(), HINT_MS);
  hint.addEventListener("click", () => {
    clearTimeout(timer);
    hint.remove();
    open();
  });
  parent.append(hint);
}

/**
 * Measure real frames from now on and call `onSlow` when they stay slow, at most once per visit. `busy` = loading.
 * Never changes the level. Returns the stop function.
 */
export function watchFrameRate(busy: () => boolean, onSlow: () => void): () => void {
  if (wasHintUsed()) return () => {};
  const watch = new SlowFrameWatch();
  let last = 0;
  let frame = requestAnimationFrame(function step(now) {
    const slow = last > 0 && watch.frame(now - last, busy() || document.hidden);
    last = now;
    if (slow) {
      markHintUsed();
      // Nothing left to turn off on the lightest level.
      if (graphicsLevel() !== "ultra") onSlow();
      return;
    }
    frame = requestAnimationFrame(step);
  });
  return () => cancelAnimationFrame(frame);
}
