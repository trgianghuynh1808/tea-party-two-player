// Catalog cards (Decorate and Build panels) of the pieces that are only sold while their event (Noel, Tet) sells them.
import { Callbacks, type Room } from "@colyseus/sdk";
import { eventSaleOpen, type EventId } from "@boba/shared";
import type { BobaShopState } from "@boba/shared/schema";

/** One catalog group: its heading / section, its tab and its cards. */
export interface EventGroup {
  target: HTMLElement;
  tab: HTMLElement;
  items: HTMLElement[];
  /** Element showing how many cards the group has, if any. */
  count?: HTMLElement;
}

/** Mark a card as sold only during `event` (nothing to do for pieces sold all year). */
export function markEventItem(el: HTMLElement, event: EventId | undefined) {
  if (event) el.dataset.event = event;
}

/**
 * Show the marked cards while their event runs and hide them otherwise, live. A group left without cards hides too,
 * with its tab. Returns the unsubscribe function.
 */
export function watchEventItems(room: Room<BobaShopState>, groups: EventGroup[]): () => void {
  const seasonal = groups.filter((g) => g.items.some((el) => el.dataset.event));
  const sync = () => {
    // A server from before an event has no such field: its cards stay hidden.
    const { noelParts = 0, tetParts = 0 } = room.state;
    for (const { target, tab, items, count } of seasonal) {
      for (const el of items) el.hidden = !eventSaleOpen({ event: el.dataset.event as EventId | undefined }, noelParts, tetParts);
      const shown = items.filter((el) => !el.hidden).length;
      target.hidden = tab.hidden = shown === 0;
      if (count) count.textContent = String(shown);
    }
  };
  sync();
  const $ = Callbacks.get(room);
  const offs = [$.listen("noelParts", sync), $.listen("tetParts", sync)];
  return () => offs.forEach((off) => off());
}
