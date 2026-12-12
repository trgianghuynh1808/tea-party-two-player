// Price scale for everything players BUY (furniture, build tiles, rods, garden land/pots, workers, birds).
// Earnings (drinks, tips, fish, crop sell prices) are not scaled. Override with PRICE_SCALE (server) or
// VITE_PRICE_SCALE (client); tests set both to 1. Only positive integers are accepted, anything else gives 10.
const DEFAULT_PRICE_SCALE = 10;

const parseScale = (raw: string | undefined): number | undefined => {
  if (raw === undefined || !/^\d+$/.test(raw.trim())) return undefined;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : undefined;
};

const serverRaw = typeof process !== "undefined" ? process.env?.PRICE_SCALE : undefined;
// Injected by the client's Vite config (`define`) from VITE_PRICE_SCALE; absent on the server.
declare const __PRICE_SCALE__: string | undefined;
const clientRaw = typeof __PRICE_SCALE__ !== "undefined" ? __PRICE_SCALE__ : undefined;

export const PRICE_SCALE: number = parseScale(serverRaw) ?? parseScale(clientRaw) ?? DEFAULT_PRICE_SCALE;

/** Spending price of a base (unscaled) amount. */
export const scaled = (price: number): number => price * PRICE_SCALE;
