import { pinStorage } from "../persistence/ShopStore.js";
import { PinService, type PinAccess } from "./PinService.js";

export const pins = new PinService(pinStorage);

/**
 * May whoever sent `pinToken` act as this player? Ask before every way in and every write for a name. "ok" for a name
 * without a PIN. `key` is usernameKey(normalizeUsername(name)); `pinToken` is taken as it came from the client.
 * Never rejects.
 */
export const pinAccess = (key: string, pinToken: unknown): Promise<PinAccess> => pins.access(key, pinToken);
