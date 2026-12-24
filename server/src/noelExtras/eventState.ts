// The only place the Noel menu, furniture and gift boxes read the event state from.
import {
  NOEL_ACTIVE,
  NOEL_GIFT_BOXES,
  NOEL_SPECIAL_MENU,
  isEventActive,
  type EventConfig,
} from "@boba/shared";
import { eventConfig } from "../events/EventStore.js";

/** The live "noel" config, as last set in the admin portal. */
const noelConfig = (): EventConfig => eventConfig("noel");

/** Bitmask of the running parts (NOEL_* in shared/src/noelExtras.ts); 0 while the event is off. */
export function noelParts(now: number, config: EventConfig = noelConfig()): number {
  if (!isEventActive(config, now)) return 0;
  return NOEL_ACTIVE | (config.specialMenu ? NOEL_SPECIAL_MENU : 0) | (config.giftBoxes ? NOEL_GIFT_BOXES : 0);
}
