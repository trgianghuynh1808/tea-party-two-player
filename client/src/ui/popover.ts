/**
 * Small panel opened by a button (class "open" on the panel; the CSS decides what that means in each layout).
 * Pressing the button again, picking a button inside or pressing anywhere else closes it. Returns the close function.
 */
export function bindPopover(toggle: HTMLButtonElement, panel: HTMLElement): () => void {
  const set = (open: boolean) => {
    panel.classList.toggle("open", open);
    toggle.classList.toggle("active", open);
    toggle.setAttribute("aria-expanded", String(open));
  };
  toggle.setAttribute("aria-controls", panel.id);
  set(false);
  toggle.addEventListener("click", () => {
    set(!panel.classList.contains("open"));
    toggle.blur(); // keep Space for the game
  });
  panel.addEventListener("click", (e) => {
    if ((e.target as Element).closest("button")) set(false);
  });
  window.addEventListener(
    "pointerdown",
    (e) => {
      const target = e.target as Node;
      if (!panel.contains(target) && !toggle.contains(target)) set(false);
    },
    true,
  );
  return () => set(false);
}
