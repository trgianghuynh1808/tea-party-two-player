import type { Room } from "@colyseus/sdk";
import { HUG_REACH, Messages, canHug, canHugPair } from "@boba/shared";
import type { BobaShopState, Player } from "@boba/shared/schema";
import { ActionButton, within } from "./ActionButton";

/**
 * "🤗 Ôm" (#hug-btn), only for the characters on the hug sheet (canHug). Either of the pair can press it, to start and
 * to stop. Hidden while carrying or being carried, and during a kiss.
 */
export class HugButton extends ActionButton {
  constructor(button: HTMLButtonElement, room: Room<BobaShopState>) {
    super(button, room, Messages.Hug, "🤗 Ôm");
  }

  protected available(me: Player) {
    return canHug(me.character) && !me.carrying && !me.carriedBy && !me.kissWith;
  }

  protected stopLabel(me: Player) {
    return me.hugWith ? "✋ Buông ra" : undefined;
  }

  protected override partnerNear(me: Player, other: Player) {
    return canHugPair(me.character, other.character) && within(me, other, HUG_REACH);
  }
}
