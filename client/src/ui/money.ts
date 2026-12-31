import { formatMoney, formatMoneyFull } from "../../../shared/src/money";

/** How long a tapped amount stays written out in full. */
export const MONEY_FULL_MS = 3000;

type Shown = { amount: number; prefix: string; timer?: ReturnType<typeof setTimeout> };
const shown = new WeakMap<HTMLElement, Shown>();

function draw(el: HTMLElement, { amount, prefix, timer }: Shown) {
  const [short, full] = [formatMoney(amount), formatMoneyFull(amount)];
  const text = prefix + (timer ? full : short);
  if (el.textContent !== text) el.textContent = text;
  const title = short === full ? "" : full;
  if (el.title !== title) el.title = title;
  el.classList.toggle("money-short", !!title);
}

/** Write an amount in `el`: shortened when long, every digit on hover (title) or for a moment after a tap. */
export function setMoney(el: HTMLElement, amount: number, prefix = "") {
  const old = shown.get(el);
  if (old) {
    old.amount = amount;
    old.prefix = prefix;
    return draw(el, old);
  }
  const state: Shown = { amount, prefix };
  shown.set(el, state);
  el.addEventListener("click", () => {
    const { timer } = state;
    clearTimeout(timer);
    state.timer = timer
      ? undefined
      : setTimeout(() => {
          state.timer = undefined;
          draw(el, state);
        }, MONEY_FULL_MS);
    draw(el, state);
  });
  draw(el, state);
}
