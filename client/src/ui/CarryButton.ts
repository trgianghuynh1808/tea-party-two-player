import type { Room } from "@colyseus/sdk";
import { CARRY_REACH, Messages, canCarry, canCarryPair } from "@boba/shared";
import type { BobaShopState, Player } from "@boba/shared/schema";
import { ActionButton, within } from "./ActionButton";

/** Whether the local player is in a cradle (holds the other player in the arms, or is held), not a piggyback carry. */
export function cradling(players: BobaShopState["players"], me: Player): boolean {
  if (me.carrying) return me.carryArms;
  return !!me.carriedBy && !!players.get(me.carriedBy)?.carryArms;
}

/** Label that ends a carry or a cradle: the one holding puts down, the one held gets off. */
export const putDownLabel = (me: Player) => (me.carrying ? "⬇ Thả xuống" : me.carriedBy ? "⬇ Xuống" : undefined);

/**
 * "🫂 Cõng" (#carry-btn), only for characters with a carry sheet (canCarry). Whoever presses it is the carrier; either
 * player ends it. Hidden during a cradle (the "🤲 Bế" button owns that), a hug or a kiss.
 */
export class CarryButton extends ActionButton {
  constructor(button: HTMLButtonElement, room: Room<BobaShopState>) {
    super(button, room, Messages.Carry, "🫂 Cõng");
  }

  protected available(me: Player) {
    return canCarry(me.character) && !me.hugWith && !me.kissWith && !cradling(this.room.state.players, me);
  }

  protected stopLabel(me: Player) {
    return putDownLabel(me);
  }

  protected override partnerNear(me: Player, other: Player) {
    return canCarryPair(me.character, other.character) && within(me, other, CARRY_REACH);
  }
}
