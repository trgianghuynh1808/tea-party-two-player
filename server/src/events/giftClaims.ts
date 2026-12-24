import type { EventGiftClaims, EventId } from "@boba/shared";
import { loadAllGiftClaims } from "../persistence/ShopStore.js";

/**
 * Who took which gift, only to count them for the admin portal (the truth is in each shop's save). Saved
 * shops are read once, at the first count; after that, shops report their own claims as they open and change.
 */
const claims = new Map<string, EventGiftClaims>();
let scan: Promise<void> | undefined;

/** A shop was opened, claimed a gift or was deleted (no claims). */
export function noteGiftClaims(shopId: string, taken: EventGiftClaims): void {
  claims.set(shopId, taken);
}

/** How many players claimed the gift of `round`. Rejects when storage can't be read; the next call retries. */
export async function countGiftClaims(id: EventId, round: number): Promise<number> {
  scan ??= loadAllGiftClaims().then(
    (saved) => {
      // What a live shop reported is newer than its save.
      for (const [shopId, taken] of saved) if (!claims.has(shopId)) claims.set(shopId, taken);
    },
    (err) => {
      scan = undefined;
      throw err;
    },
  );
  await scan;
  let count = 0;
  for (const taken of claims.values()) if (taken[id]?.round === round) count++;
  return count;
}
