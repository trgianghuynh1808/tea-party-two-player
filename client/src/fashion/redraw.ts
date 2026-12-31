// Still pictures of people (cards, the corner avatar) are drawn once, unlike the sheets of composer.ts, which keep
// trying by themselves: this draws them again while some of their art is missing. No DOM here.

/** Waits before each further try. Longer than FAIL_COOLDOWN_MS in assets.ts, or a try would not even ask the server. */
export const REDRAW_MS: readonly number[] = [5000, 10000, 20000, 40000, 60000];

/**
 * Draw now, and again later while `draw` says the picture is incomplete (false) or throws, until the waits are used
 * up or the picture is `stale`. Resolves after the first try: the others run in the background.
 */
export async function drawUntilComplete(draw: () => Promise<boolean>, stale: () => boolean, waits: readonly number[] = REDRAW_MS): Promise<void> {
  const complete = await draw().catch(() => false);
  if (complete || !waits.length || stale()) return;
  setTimeout(() => {
    if (!stale()) void drawUntilComplete(draw, stale, waits.slice(1));
  }, waits[0]);
}
