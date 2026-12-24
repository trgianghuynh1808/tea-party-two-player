import type { Room } from "@colyseus/sdk";
import { Messages, canTantrum } from "@boba/shared";
import type { BobaShopState, Player } from "@boba/shared/schema";
import { ActionButton, paired } from "./ActionButton";

/** "😭 Ăn vạ" (#tantrum-btn), only for characters with a tantrum sheet (canTantrum). */
export class TantrumButton extends ActionButton {
  constructor(button: HTMLButtonElement, room: Room<BobaShopState>) {
    super(button, room, Messages.Tantrum, "😭 Ăn vạ");
  }

  protected available(me: Player) {
    return canTantrum(me.character) && !paired(me);
  }

  protected stopLabel(me: Player) {
    return me.tantrum ? "⏹ Dừng ăn vạ" : undefined;
  }
}
