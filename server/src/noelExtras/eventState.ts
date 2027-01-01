// The only place the Noel and Tet menus, furniture and presents in the yard read the event state from.
import {
  NOEL_ACTIVE,
  NOEL_GIFT_BOXES,
  NOEL_SPECIAL_MENU,
  TET_ACTIVE,
  TET_FURNITURE,
  TET_GIFT_BOXES,
  TET_SPECIAL_MENU,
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

/** The same for the live "tet" config (TET_* in shared/src/tetExtras.ts). */
export function tetParts(now: number, config: EventConfig = eventConfig("tet")): number {
  if (!isEventActive(config, now)) return 0;
  return (
    TET_ACTIVE |
    (config.specialMenu ? TET_SPECIAL_MENU : 0) |
    (config.giftBoxes ? TET_GIFT_BOXES : 0) |
    (config.furniture ? TET_FURNITURE : 0)
  );
}
