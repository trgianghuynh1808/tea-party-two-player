import type { Room } from "@colyseus/sdk";
import { Messages, areaOf, canTantrum } from "@boba/shared";
import type { BobaShopState } from "@boba/shared/schema";

/** How often the button re-reads the local player (label, visibility). */
const UPDATE_MS = 100;

/**
 * "😭 Ăn vạ" button in the bottom-left corner of the game box (#tantrum-btn), only for characters with a tantrum sheet
 * (canTantrum). Click toggles the tantrum (Messages.Tantrum); the label becomes "⏹ Dừng ăn vạ" while in a tantrum. Hidden while
 * lying or sitting, and at the pond during a fishing session.
 */
export class TantrumButton {
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly onClick = () => this.room.send(Messages.Tantrum);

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
      canTantrum(me.character) &&
      !me.bedId &&
      !me.seatId &&
      !(this.room.state.fishPhase === "fishing" && areaOf(me) === "pond");
    this.button.hidden = !visible;
    if (!me) return;
    const text = me.tantrum ? "⏹ Dừng ăn vạ" : "😭 Ăn vạ";
    if (this.button.textContent !== text) this.button.textContent = text;
  }

  destroy() {
    clearInterval(this.timer);
    this.button.removeEventListener("click", this.onClick);
    this.button.hidden = true;
  }
}
