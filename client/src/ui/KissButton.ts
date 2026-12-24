import type { Room } from "@colyseus/sdk";
import { KISS_REACH, Messages } from "@boba/shared";
import type { BobaShopState, Player } from "@boba/shared/schema";
import { ActionButton, within } from "./ActionButton";

/**
 * "😘 Hôn" (#kiss-btn). Either of the pair can press it, to start and
 * to stop. Hidden while carrying or being carried, and during a hug.
 */
export class KissButton extends ActionButton {
  constructor(button: HTMLButtonElement, room: Room<BobaShopState>) {
    super(button, room, Messages.Kiss, "😘 Hôn");
  }

  protected available(me: Player) {
    return !me.carrying && !me.carriedBy && !me.hugWith;
  }

  protected stopLabel(me: Player) {
    return me.kissWith ? "✋ Dừng hôn" : undefined;
  }

  protected override partnerNear(me: Player, other: Player) {
    return within(me, other, KISS_REACH);
  }
}
