import type { Room } from "@colyseus/sdk";
import { CARRY_REACH, CRADLE_CARRIER_ID, CRADLE_RIDER_ID, Messages, canCarryPair } from "@boba/shared";
import type { BobaShopState, Player } from "@boba/shared/schema";
import { ActionButton, within } from "./ActionButton";
import { cradling, putDownLabel } from "./CarryButton";

/**
 * "🤲 Bế" (#cradle-btn), only for potion_boy and bat_girl. Either may press it; potion_boy always holds bat_girl.
 * Hidden during a piggyback carry (the "🫂 Cõng" button owns that), a hug or a kiss.
 */
export class CradleButton extends ActionButton {
  constructor(button: HTMLButtonElement, room: Room<BobaShopState>) {
    super(button, room, Messages.Cradle, "🤲 Bế");
  }

  protected available(me: Player) {
    const cast = me.character === CRADLE_CARRIER_ID || me.character === CRADLE_RIDER_ID;
    return cast && !me.hugWith && !me.kissWith && (!(me.carrying || me.carriedBy) || cradling(this.room.state.players, me));
  }

  protected stopLabel(me: Player) {
    return putDownLabel(me);
  }

  protected override partnerNear(me: Player, other: Player) {
    return canCarryPair(me.character, other.character) && within(me, other, CARRY_REACH);
  }
}
