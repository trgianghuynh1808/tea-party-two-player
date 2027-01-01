// What the game's own people wear: customers (from a seed the server hands out, so both players see the same person)
// and the uniformed staff. Pure rules, no Phaser and no loading.
import { defaultLook, equip, getFashionItem, randomLook, unequip, type Look } from "../../../shared/src/fashion";
import type { LivestockWorkerLook } from "../../../shared/src/livestock";

/** Uniforms are not for players, so `equip` refuses them: put on directly. */
const uniform = (look: Look, bo: string): Look => ({ ...look, items: { ...look.items, bo } });

/** The tea shop's staff member. */
export const STAFF_LOOK: Look = uniform(
  equip(equip({ ...defaultLook("mai"), hairColor: "hat_de" }, "toc_duoi_ngua"), "sneaker"),
  "dp_phuc_vu",
);
/** The restaurant's chef. */
export const CHEF_LOOK: Look = uniform(equip(equip(defaultLook("khoa"), "mu_bep"), "giay_tay"), "dp_dau_bep");

const dressed = (look: Look, ...items: string[]): Look => items.reduce(equip, look);
/** The livestock farm's workers: overalls, a straw hat and yellow boots (the three people of the design sheet). */
export const LIVESTOCK_LOOKS: Record<LivestockWorkerLook, Look> = {
  braids: dressed({ ...defaultLook("linh"), hairColor: "den", eyeColor: "xanh_la" }, "toc_tet_doi", "yem_jean", "mu_rom", "ung"),
  leaf_hat: dressed({ ...defaultLook("khoa"), hairColor: "hat_de", eyeColor: "xanh_duong" }, "toc_ngan_roi", "yem_jean", "non_la", "ung"),
  pigtails: dressed({ ...defaultLook("mai"), hairColor: "nau", eyeColor: "nau" }, "toc_hai_chum", "yem_hong", "khan_ran", "mu_rom", "ung"),
};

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

/** Tet's headwear: whoever is not in a uniform or overalls dresses in an áo dài with it. */
const TET_HAT = "khan_van";
const AO_DAI = ["ao_dai_do", "ao_dai_cach_tan", "ao_dai_trang"];
const WORK_CLOTHES = /^(dp_|yem_)/;

/** The look with the event hat on (and at Tet the clothes that go with it); "" leaves it as it is. */
export function withNpcHat(look: Look, hat: string): Look {
  if (!hat) return look;
  if (hat !== TET_HAT || WORK_CLOTHES.test(look.items.bo ?? "")) return equip(look, hat);
  // The same person always gets the same one.
  const pick = [...JSON.stringify(look)].reduce((sum, c) => sum + c.charCodeAt(0), 0) % AO_DAI.length;
  return equip(equip(look, AO_DAI[pick]), hat);
}
