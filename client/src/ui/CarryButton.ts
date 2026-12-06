import type { Room } from "@colyseus/sdk";
import { Messages, areaOf, canCarry } from "@boba/shared";
import type { BobaShopState, Player } from "@boba/shared/schema";

/** How often the button re-reads the local player (label, visibility). */
const UPDATE_MS = 100;

/** Whether the local player is in a cradle (holds the other player in the arms, or is held), not a piggyback carry. */
export function cradling(players: BobaShopState["players"], me: Player): boolean {
  if (me.carrying) return me.carryArms;
  return !!me.carriedBy && !!players.get(me.carriedBy)?.carryArms;
}

/**
 * "🫂 Cõng" button in the action bar (#carry-btn), only for characters with a carry sheet (canCarry). Whoever
 * presses it is the carrier (Messages.Carry); the label becomes "⬇ Thả xuống" for the carrier and "⬇ Xuống" for the
 * carried player. Hidden while lying or sitting, and at the pond during a fishing session.
 */
export class CarryButton {
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly onClick = () => this.room.send(Messages.Carry);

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
    const me = this.room.state?.players?.get(this.room.sessionId);
    const visible =
      !!me &&
      canCarry(me.character) &&
      !me.bedId &&
      !me.seatId &&
      !cradling(this.room.state.players, me) &&
      !(this.room.state.fishPhase === "fishing" && areaOf(me) === "pond");
    this.button.hidden = !visible;
    if (!me) return;
    const text = me.carrying ? "⬇ Thả xuống" : me.carriedBy ? "⬇ Xuống" : "🫂 Cõng";
    if (this.button.textContent !== text) this.button.textContent = text;
  }

  destroy() {
    clearInterval(this.timer);
    this.button.removeEventListener("click", this.onClick);
    this.button.hidden = true;
  }
}
