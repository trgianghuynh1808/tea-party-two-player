import type { Room } from "@colyseus/sdk";
import { Messages, canSleep } from "@boba/shared";
import type { BobaShopState, Player } from "@boba/shared/schema";
import { ActionButton, paired } from "./ActionButton";

/** "😴 Ngủ" (#sleep-btn), only for characters with a sleep sheet (canSleep). */
export class SleepButton extends ActionButton {
  constructor(button: HTMLButtonElement, room: Room<BobaShopState>) {
    super(button, room, Messages.Sleep, "😴 Ngủ");
  }

  protected available(me: Player) {
    return canSleep(me.character) && !paired(me);
  }

  protected stopLabel(me: Player) {
    return me.sleeping ? "⏹ Thức dậy" : undefined;
  }
}
