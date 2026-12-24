import type { Room } from "@colyseus/sdk";
import { CARRY_REACH, Messages } from "@boba/shared";
import type { BobaShopState, Player } from "@boba/shared/schema";
import { ActionButton, within } from "./ActionButton";
import { cradling, putDownLabel } from "./CarryButton";

/**
 * "🤲 Bế" (#cradle-btn). Whoever presses it holds the other one. Hidden during a piggyback carry (the "🫂 Cõng" button owns that), a hug or a kiss.
 */
export class CradleButton extends ActionButton {
  constructor(button: HTMLButtonElement, room: Room<BobaShopState>) {
    super(button, room, Messages.Cradle, "🤲 Bế");
  }

  protected available(me: Player) {
    return !me.hugWith && !me.kissWith && (!(me.carrying || me.carriedBy) || cradling(this.room.state.players, me));
  }

  protected stopLabel(me: Player) {
    return putDownLabel(me);
  }

  protected override partnerNear(me: Player, other: Player) {
    return within(me, other, CARRY_REACH);
  }
}
