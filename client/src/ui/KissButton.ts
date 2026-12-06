import type { Room } from "@colyseus/sdk";
import { Messages, areaOf, canKiss } from "@boba/shared";
import type { BobaShopState } from "@boba/shared/schema";

/** How often the button re-reads the local player (label, visibility). */
const UPDATE_MS = 100;

/**
 * "😘 Hôn" button in the action bar (#kiss-btn), only for the characters on the kiss sheet (canKiss). Either of the pair
 * can press it (Messages.Kiss); while kissing the label becomes "✋ Dừng hôn" for both. Hidden while lying, sitting,
 * carrying or being carried, while hugging, and at the pond during a fishing session.
 */
export class KissButton {
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly onClick = () => this.room.send(Messages.Kiss);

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
      canKiss(me.character) &&
      !me.bedId &&
      !me.seatId &&
      !me.carrying &&
      !me.carriedBy &&
      !me.hugWith &&
      !(this.room.state.fishPhase === "fishing" && areaOf(me) === "pond");
    this.button.hidden = !visible;
    if (!me) return;
    const text = me.kissWith ? "✋ Dừng hôn" : "😘 Hôn";
    if (this.button.textContent !== text) this.button.textContent = text;
  }

  destroy() {
    clearInterval(this.timer);
    this.button.removeEventListener("click", this.onClick);
    this.button.hidden = true;
  }
}
