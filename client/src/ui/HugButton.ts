import type { Room } from "@colyseus/sdk";
import { Messages, areaOf, canHug } from "@boba/shared";
import type { BobaShopState } from "@boba/shared/schema";

/** How often the button re-reads the local player (label, visibility). */
const UPDATE_MS = 100;

/**
 * "🤗 Ôm" button in the action bar (#hug-btn), only for the characters on the hug sheet (canHug). Either of the pair
 * can press it (Messages.Hug); while hugging the label becomes "✋ Buông ra" for both. Hidden while lying, sitting,
 * carrying or being carried, while kissing, and at the pond during a fishing session.
 */
export class HugButton {
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly onClick = () => this.room.send(Messages.Hug);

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
      canHug(me.character) &&
      !me.bedId &&
      !me.seatId &&
      !me.carrying &&
      !me.carriedBy &&
      !me.kissWith &&
      !(this.room.state.fishPhase === "fishing" && areaOf(me) === "pond");
    this.button.hidden = !visible;
    if (!me) return;
    const text = me.hugWith ? "✋ Buông ra" : "🤗 Ôm";
    if (this.button.textContent !== text) this.button.textContent = text;
  }

  destroy() {
    clearInterval(this.timer);
    this.button.removeEventListener("click", this.onClick);
    this.button.hidden = true;
  }
}
