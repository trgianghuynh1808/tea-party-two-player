import type { Room } from "@colyseus/sdk";
import { KISS_REACH, Messages, canKiss, canKissPair } from "@boba/shared";
import type { BobaShopState, Player } from "@boba/shared/schema";
import { ActionButton, within } from "./ActionButton";

/**
 * "😘 Hôn" (#kiss-btn), only for the characters on the kiss sheet (canKiss). Either of the pair can press it, to start and
 * to stop. Hidden while carrying or being carried, and during a hug.
 */
export class KissButton extends ActionButton {
  constructor(button: HTMLButtonElement, room: Room<BobaShopState>) {
    super(button, room, Messages.Kiss, "😘 Hôn");
  }

  protected available(me: Player) {
    return canKiss(me.character) && !me.carrying && !me.carriedBy && !me.hugWith;
  }

  protected stopLabel(me: Player) {
    return me.kissWith ? "✋ Dừng hôn" : undefined;
  }

  protected override partnerNear(me: Player, other: Player) {
    return canKissPair(me.character, other.character) && within(me, other, KISS_REACH);
  }
}
