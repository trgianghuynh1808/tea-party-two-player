// What the game's own people wear: customers (from a seed the server hands out, so both players see the same person)
// and the uniformed staff. Pure rules, no Phaser and no loading.
import { defaultLook, equip, getFashionItem, randomLook, unequip, type Look } from "../../../shared/src/fashion";

/** Uniforms are not for players, so `equip` refuses them: put on directly. */
const uniform = (look: Look, bo: string): Look => ({ ...look, items: { ...look.items, bo } });

/** The tea shop's staff member. */
export const STAFF_LOOK: Look = uniform(
  equip(equip({ ...defaultLook("mai"), hairColor: "hat_de" }, "toc_duoi_ngua"), "sneaker"),
  "dp_phuc_vu",
);
/** The restaurant's chef. */
export const CHEF_LOOK: Look = uniform(equip(equip(defaultLook("khoa"), "mu_bep"), "giay_tay"), "dp_dau_bep");

/**
 * A customer's own clothes. The room id and the order id both come from the server and are the same for everyone in
 * the room; the room id keeps the first customer of every room from being the same person.
 */
export function guestLook(roomId: string, orderId: string, index: number): Look {
  const look = randomLook(`${roomId}/${orderId}/${index}`);
  return TOO_MUCH.test(look.items.lung ?? "") ? unequip(look, "lung") : look;
}
/** Wings and capes are for players; customers keep to bags and the like. */
const TOO_MUCH = /^(canh|ao_choang)_/;

let eventHat: () => string | undefined = () => undefined;

/**
 * Where a running event says which hat customers and staff wear (an item id of the slot `mu`, undefined = their own).
 * Asked every frame, so the event may start or stop at any time. For Noel:
 * `setNpcHatSource(() => (isNoelThemeOn() ? "non_noel" : undefined))`.
 */
export function setNpcHatSource(source: () => string | undefined): void {
  eventHat = source;
}

/** The event hat to wear now; "" = none (also for an id that is not a hat). */
export function npcHat(): string {
  const id = eventHat();
  return id && getFashionItem(id)?.slot === "mu" ? id : "";
}

/** The look with the event hat on; "" leaves it as it is. */
export const withNpcHat = (look: Look, hat: string): Look => (hat ? equip(look, hat) : look);
