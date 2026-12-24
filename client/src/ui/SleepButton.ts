import type { Room } from "@colyseus/sdk";
import { Messages } from "@boba/shared";
import type { BobaShopState, Player } from "@boba/shared/schema";
import { ActionButton, paired } from "./ActionButton";

/** "😴 Ngủ" (#sleep-btn). */
export class SleepButton extends ActionButton {
  constructor(button: HTMLButtonElement, room: Room<BobaShopState>) {
    super(button, room, Messages.Sleep, "😴 Ngủ");
  }

  protected available(me: Player) {
    return !paired(me);
  }

  protected stopLabel(me: Player) {
    return me.sleeping ? "⏹ Thức dậy" : undefined;
  }
}
