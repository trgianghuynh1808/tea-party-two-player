import type { Room } from "@colyseus/sdk";
import { Messages, areaOf, canSleep } from "@boba/shared";
import type { BobaShopState } from "@boba/shared/schema";

/** How often the button re-reads the local player (label, visibility). */
const UPDATE_MS = 100;

/**
 * "😴 Ngủ" button in the bottom-left corner of the game box (#sleep-btn), only for characters with a sleep sheet
 * (canSleep). Click toggles sleeping (Messages.Sleep); the label becomes "⏹ Thức dậy" while asleep. Hidden while
 * lying or sitting, and at the pond during a fishing session.
 */
export class SleepButton {
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly onClick = () => this.room.send(Messages.Sleep);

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
      canSleep(me.character) &&
      !me.bedId &&
      !me.seatId &&
      !(this.room.state.fishPhase === "fishing" && areaOf(me) === "pond");
    this.button.hidden = !visible;
    if (!me) return;
    const text = me.sleeping ? "⏹ Thức dậy" : "😴 Ngủ";
    if (this.button.textContent !== text) this.button.textContent = text;
  }

  destroy() {
    clearInterval(this.timer);
    this.button.removeEventListener("click", this.onClick);
    this.button.hidden = true;
  }
}
