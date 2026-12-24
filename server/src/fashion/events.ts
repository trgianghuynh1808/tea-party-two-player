import { FASHION_ITEMS, type FashionEvent } from "@boba/shared";

/** Which seasonal events are on, as far as the wardrobe shop is concerned; index.ts connects it to the events module. */
let isRunning: (event: FashionEvent) => boolean = () => true;

export function setFashionEventSource(source: (event: FashionEvent) => boolean): void {
  isRunning = source;
}

const EVENTS = [...new Set(Object.values(FASHION_ITEMS).flatMap((item) => item.event ?? []))];

/** Asked again on every request, so switching an event applies at once. */
export const activeFashionEvents = (): FashionEvent[] => EVENTS.filter((event) => isRunning(event));
