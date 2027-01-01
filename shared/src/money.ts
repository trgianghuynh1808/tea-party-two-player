// How every amount of money is written, in the client and in the texts the server sends. Display only: saves, messages
// and rules keep the plain number. Always rounded DOWN (by absolute value), so nobody reads more than there is.

const UNITS = [
  { size: 1e9, decimals: 2, suffix: "B" },
  { size: 1e6, decimals: 2, suffix: "M" },
  { size: 1e3, decimals: 1, suffix: "K" },
] as const;
/** From here on amounts are shortened. */
const SHORT_FROM = 10_000;

const group = (n: number): string => String(n).replace(/\B(?=(\d{3})+$)/g, ",");
/** Whole dollars without the sign; anything that is not a number counts as 0. */
const dollars = (n: number): number => (Number.isFinite(n) ? Math.floor(Math.abs(n)) : 0);
const signed = (n: number, whole: number, text: string): string => `${n < 0 && whole ? "-" : ""}$${text}`;

/** "$950", "$1,500", "$12.5K", "$1.25M", "$2.4B", "-$12.5K". For balances and totals; prices use formatPrice, money just received formatMoneyFull. */
export function formatMoney(n: number): string {
  const whole = dollars(n);
  const unit = whole >= SHORT_FROM ? UNITS.find((u) => whole >= u.size) : undefined;
  if (!unit) return signed(n, whole, group(whole));
  // Whole numbers all the way: dividing first would round 999,999 up or lose a cent of 1.15.
  const step = unit.size / 10 ** unit.decimals;
  const rest = whole % unit.size;
  const decimals = String((rest - (rest % step)) / step).padStart(unit.decimals, "0").replace(/0+$/, "");
  return signed(n, whole, `${group((whole - rest) / unit.size)}${decimals && `.${decimals}`}${unit.suffix}`);
}

/** "$1,234,567", "-$12,500": every digit. For questions to confirm, money just received (a sale, a tip, a gift), what comes back, a difference, and what is still missing. */
export function formatMoneyFull(n: number): string {
  const whole = dollars(n);
  return signed(n, whole, group(whole));
}

/**
 * A listed price (catalog, shop, buy button): short like formatMoney, "$50K", but only when that is the exact price.
 * "$12,550" stays whole, because "$12.5K" would say less than what is paid.
 */
export function formatPrice(n: number): string {
  const whole = dollars(n);
  const unit = UNITS.find((u) => whole >= u.size);
  return unit && whole % (unit.size / 10 ** unit.decimals) ? formatMoneyFull(n) : formatMoney(n);
}
