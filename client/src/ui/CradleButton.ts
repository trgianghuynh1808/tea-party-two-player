import type { Room } from "@colyseus/sdk";
import { CRADLE_CARRIER_ID, CRADLE_RIDER_ID, Messages, areaOf } from "@boba/shared";
import type { BobaShopState } from "@boba/shared/schema";
import { cradling } from "./CarryButton";

/** How often the button re-reads the local player (label, visibility). */
const UPDATE_MS = 100;

/**
 * "🤲 Bế" button in the action bar (#cradle-btn), only for potion_boy and bat_girl. Either may press it
 * (Messages.Cradle); potion_boy always holds bat_girl. While holding or held the label becomes "⬇ Thả xuống" for the
 * carrier and "⬇ Xuống" for the held player. Hidden while a piggyback carry runs (the "🫂 Cõng" button owns that),
 * while lying or sitting, and at the pond during a fishing session.
 */
export class CradleButton {
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly onClick = () => this.room.send(Messages.Cradle);

  constructor(
    private readonly button: HTMLButtonElement,
    private readonly room: Room<BobaShopState>,
  ) {
    button.addEventListener("click", this.onClick);
    this.update();
    this.timer = setInterval(() => this.update(), UPDATE_MS);
  }

  private update() {
    // The schema's `players` map is empty until the first patch arrives, so it can be missing on the first call.
    const players = this.room.state?.players;
    const me = players?.get(this.room.sessionId);
    const carrying = !!me && (!!me.carrying || !!me.carriedBy);
    const visible =
      !!me &&
      (me.character === CRADLE_CARRIER_ID || me.character === CRADLE_RIDER_ID) &&
      !me.bedId &&
      !me.seatId &&
      !(carrying && !cradling(players, me)) &&
      !(this.room.state.fishPhase === "fishing" && areaOf(me) === "pond");
    this.button.hidden = !visible;
    if (!me) return;
    const text = me.carrying ? "⬇ Thả xuống" : me.carriedBy ? "⬇ Xuống" : "🤲 Bế";
    if (this.button.textContent !== text) this.button.textContent = text;
  }

  destroy() {
    clearInterval(this.timer);
    this.button.removeEventListener("click", this.onClick);
    this.button.hidden = true;
  }
}
