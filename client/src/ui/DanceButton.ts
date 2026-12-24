import type { Room } from "@colyseus/sdk";
import { Messages, canDance } from "@boba/shared";
import type { BobaShopState, Player } from "@boba/shared/schema";
import { ActionButton, paired } from "./ActionButton";

/** "💃 Múa" (#dance-btn), only for characters with a dance sheet (canDance). */
export class DanceButton extends ActionButton {
  constructor(button: HTMLButtonElement, room: Room<BobaShopState>) {
    super(button, room, Messages.Dance, "💃 Múa");
  }

  protected available(me: Player) {
    return canDance(me.character) && !paired(me);
  }

  protected stopLabel(me: Player) {
    return me.dancing ? "⏹ Dừng múa" : undefined;
  }
}
