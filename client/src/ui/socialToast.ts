/** How long a friend notice stays. */
const SHOW_MS = 6000;

let current: { el: HTMLElement; timer: ReturnType<typeof setTimeout> } | undefined;

export function hideSocialToast() {
  if (!current) return;
  clearTimeout(current.timer);
  current.el.remove();
  current = undefined;
}

export const isSocialToastShown = () => !!current;

/** One short line over the lobby or the game; a tap opens what it is about. A newer one takes its place. */
export function showSocialToast(text: string, onOpen: () => void) {
  hideSocialToast();
  const el = document.createElement("button");
  el.type = "button";
  el.id = "social-toast";
  el.className = "social-toast";
  el.setAttribute("role", "status");
  el.textContent = text;
  el.addEventListener("click", () => {
    hideSocialToast();
    onOpen();
  });
  document.body.append(el);
  current = { el, timer: setTimeout(hideSocialToast, SHOW_MS) };
}
