// Fashion rules: what a character looks like (Look), what a player owns (Wardrobe), wearing, buying, outfits,
// character creation and random customers. Pure functions: nothing here mutates its arguments, and a call that
// changes nothing returns the same object. The server applies these, the client previews them.
import { BASES, EYE_COLORS, FASHION_ITEMS, HAIR_COLORS, getFashionItem } from "./fashionCatalog";
import type { BaseDef, BaseId, ColorDef, FashionItem, Slot } from "./fashionCatalog";
import { scaled } from "./pricing";

export * from "./fashionCatalog";

export interface Look {
  base: BaseId;
  hairColor: string;
  eyeColor: string;
  /** `toc` (the hairstyle) is always set; an empty `ao` / `quan` shows the default clothes. */
  items: Partial<Record<Slot, string>>;
}

export interface Wardrobe {
  created: boolean;
  giftClaimed: boolean;
  look: Look;
  /** Bought or gifted item ids (free items are never listed). */
  owned: string[];
  hairColors: string[];
  eyeColors: string[];
  /** Always OUTFIT_COUNT long. */
  outfits: (Look | null)[];
}

export type BuyKind = "item" | "hairColor" | "eyeColor";
export type BuyError = "unknown" | "owned" | "money" | "not_for_sale";

export const OUTFIT_COUNT = 3;

/** Whole outfits (slot `bo`) a returning player may pick one of, once. */
export const GIFT_OUTFITS: readonly string[] = ["ao_dai_trang", "ao_dai_cach_tan", "hau_gai", "vest_trang", "gau", "kimono"];

/** Drawing order of the layers (after the body). */
const LAYER_ORDER: readonly Slot[] = ["toc", "ao", "quan", "bo", "giay", "mu", "kinh", "co", "lung", "duoi"];

/** Slots emptied when something is put on in the key slot. */
const CONFLICTS: Partial<Record<Slot, readonly Slot[]>> = { bo: ["ao", "quan"], ao: ["bo"], quan: ["bo"] };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const findBase = (id: unknown): BaseDef | undefined => BASES.find((b) => b.id === id);
const hasColor = (list: readonly ColorDef[], id: unknown): id is string => list.some((c) => c.id === id);
const isOutfitIndex = (i: number): boolean => Number.isInteger(i) && i >= 0 && i < OUTFIT_COUNT;

// ---------------------------------------------------------------- Looks

export function defaultLook(base: BaseId): Look {
  const def = findBase(base) ?? BASES[0];
  return { base: def.id, hairColor: def.hairColor, eyeColor: def.eyeColor, items: { toc: def.hair } };
}

/** Puts an item on, taking off what it conflicts with. Does not check ownership (also used to try things on). */
export function equip(look: Look, itemId: string): Look {
  const item = getFashionItem(itemId);
  if (!item || item.npcOnly || look.items[item.slot] === item.id) return look;
  const items = { ...look.items, [item.slot]: item.id };
  for (const slot of CONFLICTS[item.slot] ?? []) delete items[slot];
  return { ...look, items };
}

/** Empties a slot. Hair cannot be taken off: it goes back to the character's own hairstyle. */
export function unequip(look: Look, slot: Slot): Look {
  if (slot === "toc") return equip(look, defaultLook(look.base).items.toc!);
  if (look.items[slot] === undefined) return look;
  const items = { ...look.items };
  delete items[slot];
  return { ...look, items };
}

/** Item ids to draw in layer order, without the body. A character always has a top and a bottom, or a whole outfit. */
export function layersOf(look: Look): string[] {
  const def = findBase(look.base) ?? BASES[0];
  const items: Partial<Record<Slot, string>> = { ...look.items };
  items.toc ??= def.hair;
  if (items.bo) {
    delete items.ao;
    delete items.quan;
  } else {
    items.ao ??= def.female ? "ba_lo_trang" : "ao_thun_tron";
    items.quan ??= "quan_dui";
  }
  return LAYER_ORDER.flatMap((slot) => items[slot] ?? []);
}

/** Any value to a valid look: unknown parts are dropped or replaced by the base character's. Never throws. */
export function sanitizeLook(raw: unknown): Look {
  const src = isRecord(raw) ? raw : {};
  const look = defaultLook(findBase(src.base)?.id ?? BASES[0].id);
  if (hasColor(HAIR_COLORS, src.hairColor)) look.hairColor = src.hairColor;
  if (hasColor(EYE_COLORS, src.eyeColor)) look.eyeColor = src.eyeColor;
  const items = isRecord(src.items) ? src.items : {};
  for (const slot of LAYER_ORDER) {
    const item = Object.hasOwn(items, slot) ? getFashionItem(items[slot]) : undefined;
    if (item && item.slot === slot && !item.npcOnly) look.items[slot] = item.id;
  }
  if (look.items.bo) {
    delete look.items.ao;
    delete look.items.quan;
  }
  return look;
}

/** The look when it is valid exactly as sent, undefined when anything in it would have to be corrected. */
function parseLook(raw: unknown): Look | undefined {
  if (!isRecord(raw) || !isRecord(raw.items)) return undefined;
  const look = sanitizeLook(raw);
  if (look.base !== raw.base || look.hairColor !== raw.hairColor || look.eyeColor !== raw.eyeColor) return undefined;
  const worn: Record<string, string | undefined> = look.items;
  for (const [slot, id] of Object.entries(raw.items)) {
    if (id !== undefined && (!Object.hasOwn(worn, slot) || worn[slot] !== id)) return undefined;
  }
  return look;
}

// ---------------------------------------------------------------- Wardrobe

/** A player without a character yet. */
export function emptyWardrobe(): Wardrobe {
  return {
    created: false,
    giftClaimed: false,
    look: defaultLook(BASES[0].id),
    owned: [],
    hairColors: [],
    eyeColors: [],
    outfits: Array.from({ length: OUTFIT_COUNT }, () => null),
  };
}

export function owns(w: Wardrobe, itemId: string): boolean {
  const item = getFashionItem(itemId);
  return !!item && !item.npcOnly && (!!item.free || w.owned.includes(item.id));
}

/**
 * True when the player has a character and owns everything in the look (items and both colors). The base character
 * is chosen once, so a look of another base is refused.
 */
export function canWearLook(w: Wardrobe, look: Look): boolean {
  const parsed = parseLook(look);
  return (
    !!parsed &&
    w.created &&
    parsed.base === w.look.base &&
    w.hairColors.includes(parsed.hairColor) &&
    w.eyeColors.includes(parsed.eyeColor) &&
    Object.values(parsed.items).every((id) => owns(w, id))
  );
}

/** `activeEvents`: ids of the events that are on now; an event item cannot be bought outside its event. */
export function checkPurchase(
  w: Wardrobe,
  money: number,
  kind: BuyKind,
  id: string,
  activeEvents: readonly string[] = [],
): { ok: true; cost: number } | { ok: false; error: BuyError } {
  let price: number;
  if (kind === "item") {
    const item = getFashionItem(id);
    if (!item) return { ok: false, error: "unknown" };
    if (item.npcOnly) return { ok: false, error: "not_for_sale" };
    if (owns(w, id)) return { ok: false, error: "owned" };
    if (item.event && !activeEvents.includes(item.event)) return { ok: false, error: "not_for_sale" };
    price = item.price;
  } else if (kind === "hairColor" || kind === "eyeColor") {
    const color = (kind === "hairColor" ? HAIR_COLORS : EYE_COLORS).find((c) => c.id === id);
    if (!color) return { ok: false, error: "unknown" };
    if ((kind === "hairColor" ? w.hairColors : w.eyeColors).includes(id)) return { ok: false, error: "owned" };
    price = color.price;
  } else {
    return { ok: false, error: "unknown" };
  }
  const cost = scaled(price);
  // Written so that a NaN wallet is refused too.
  return money >= cost ? { ok: true, cost } : { ok: false, error: "money" };
}

/** Adds the bought thing (it is not put on). The caller takes the money, after checkPurchase said ok (which is where events are checked). */
export function applyPurchase(w: Wardrobe, kind: BuyKind, id: string): Wardrobe {
  const event = kind === "item" ? getFashionItem(id)?.event : undefined;
  if (!checkPurchase(w, Infinity, kind, id, event ? [event] : []).ok) return w;
  if (kind === "item") return { ...w, owned: [...w.owned, id] };
  if (kind === "hairColor") return { ...w, hairColors: [...w.hairColors, id] };
  return { ...w, eyeColors: [...w.eyeColors, id] };
}

/** Stores a copy of the current look in outfit 0..2. */
export function saveOutfit(w: Wardrobe, index: number): Wardrobe {
  if (!w.created || !isOutfitIndex(index)) return w;
  const outfits = [...w.outfits];
  outfits[index] = { ...w.look, items: { ...w.look.items } };
  return { ...w, outfits };
}

/** Puts a stored outfit on; an empty slot, or one with something the player does not own, changes nothing. */
export function wearOutfit(w: Wardrobe, index: number): Wardrobe {
  const outfit = isOutfitIndex(index) ? w.outfits[index] : null;
  if (!outfit || !canWearLook(w, outfit)) return w;
  return { ...w, look: { ...outfit, items: { ...outfit.items } } };
}

/** Any saved value to a valid wardrobe. Never throws; whatever is worn or stored in an outfit is owned afterwards. */
export function sanitizeWardrobe(raw: unknown): Wardrobe {
  const src = isRecord(raw) ? raw : {};
  const pick = (value: unknown, keep: (id: unknown) => boolean): string[] =>
    Array.isArray(value) ? [...new Set(value.filter(keep) as string[])] : [];
  const w: Wardrobe = {
    ...emptyWardrobe(),
    created: src.created === true,
    giftClaimed: src.giftClaimed === true,
    look: sanitizeLook(src.look),
    owned: pick(src.owned, (id) => {
      const item = getFashionItem(id);
      return !!item && !item.free && !item.npcOnly;
    }),
    hairColors: pick(src.hairColors, (id) => hasColor(HAIR_COLORS, id)),
    eyeColors: pick(src.eyeColors, (id) => hasColor(EYE_COLORS, id)),
  };
  // A character always has at least the colors picked at creation.
  if (w.created && w.hairColors.length === 0) w.hairColors.push(w.look.hairColor);
  if (w.created && w.eyeColors.length === 0) w.eyeColors.push(w.look.eyeColor);

  const onlyOwned = (look: Look): Look => {
    let out: Look = {
      ...look,
      hairColor: w.hairColors.includes(look.hairColor) ? look.hairColor : (w.hairColors[0] ?? look.hairColor),
      eyeColor: w.eyeColors.includes(look.eyeColor) ? look.eyeColor : (w.eyeColors[0] ?? look.eyeColor),
    };
    for (const slot of LAYER_ORDER) {
      const id = out.items[slot];
      if (id !== undefined && !owns(w, id)) out = unequip(out, slot);
    }
    return out;
  };
  w.look = onlyOwned(w.look);
  const outfits = Array.isArray(src.outfits) ? src.outfits : [];
  w.outfits = w.outfits.map((_, i) => {
    if (!w.created || !isRecord(outfits[i])) return null;
    return onlyOwned(sanitizeLook({ ...outfits[i], base: w.look.base }));
  });
  return w;
}

// ---------------------------------------------------------------- Character creation

/**
 * True until the player has finished creating a character. Pass the raw saved WARDROBE value, not the whole shop
 * save: it is missing (undefined) for players from before fashion existed, who are asked again on every visit.
 */
export function needsCreation(save: unknown): boolean {
  return !isRecord(save) || save.created !== true;
}

/**
 * Creates the character: a base, one of the free hairstyles and any two colors (owned from then on). Null when that
 * is not what the look holds, or when there already is a character.
 * A `returning` player who has not had the gift must pick one of GIFT_OUTFITS (null otherwise, so that it is never
 * lost by accident); it is owned and worn right away, and the look may already show it. In every other case `gift`
 * is ignored. The server decides `returning`, never the client.
 */
export function createCharacter(w: Wardrobe, look: Look, opts: { returning: boolean; gift?: string }): Wardrobe | null {
  if (w.created) return null;
  const parsed = parseLook(look);
  if (!parsed) return null;
  const giftDue = opts.returning && !w.giftClaimed;
  const gift = giftDue ? GIFT_OUTFITS.find((id) => id === opts.gift) : undefined;
  if (giftDue && !gift) return null;
  if (!Object.values(parsed.items).every((id) => id === gift || getFashionItem(id)?.free)) return null;
  return {
    ...w,
    created: true,
    giftClaimed: w.giftClaimed || !!gift,
    look: gift ? equip(parsed, gift) : parsed,
    owned: gift && !w.owned.includes(gift) ? [...w.owned, gift] : w.owned,
    hairColors: [...new Set([...w.hairColors, parsed.hairColor])],
    eyeColors: [...new Set([...w.eyeColors, parsed.eyeColor])],
  };
}

// ---------------------------------------------------------------- Random customers

/** Not worn by customers: bare shoulders, very short, or odd in a tea shop. */
const GUEST_NEVER: ReadonlySet<string> = new Set([
  "tre_vai", "tutu", "ao_ngu", "barista", "mu_bep", "mu_bao_hiem", "phu_thuy", "mu_phu_thuy", "gau", "tho_hong",
]);
/** Male customers do not get these (players may wear anything). */
const GUEST_FEMALE_ONLY: ReadonlySet<string> = new Set([
  "toc_dai_thang", "toc_bob", "toc_hai_chum", "toc_bui_cao", "toc_duoi_ngua", "toc_xoan_dai", "toc_tet_doi", "toc_hime",
  "toc_tet_mot", "toc_hai_bui", "bong_so", "xep_ly", "caro_do", "tang", "jean_vay", "hoa_dai", "vay_chu_a",
  "cong_chua", "hau_gai", "dam_xoe", "dam_dau", "dam_huong_duong", "ao_dai_trang", "ao_dai_do", "yem_hong", "ao_tu_than",
  "bup_be", "tat_cao", "cao_got", "beret", "mu_rom", "tai_meo", "tai_tho", "tai_gau", "no_toc", "hoa_toc", "khan_van",
  "kinh_tim", "vong_co", "chuoi_ngoc", "canh_buom",
]);

/** Seeded generator of numbers in [0, 1): FNV-1a hash of the seed, then mulberry32. Same on every machine. */
function seededRandom(seed: number | string): () => number {
  let h = 0x811c9dc5;
  for (const ch of String(seed)) h = Math.imul(h ^ ch.codePointAt(0)!, 0x01000193);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A customer's look; the same seed always gives the same one. Always properly dressed: a real top and bottom or a
 * whole outfit (never the default underlayer) and shoes. No staff uniforms, event items or rare items, so those stay special.
 */
export function randomLook(seed: number | string): Look {
  const random = seededRandom(seed);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)];
  const base = pick(BASES);
  const wearable = (item: FashionItem): boolean =>
    !item.npcOnly &&
    !item.event &&
    item.rarity !== "hiem" &&
    (!item.free || item.slot === "toc") &&
    !GUEST_NEVER.has(item.id) &&
    (base.female || !GUEST_FEMALE_ONLY.has(item.id));
  let look: Look = { ...defaultLook(base.id), hairColor: pick(HAIR_COLORS).id, eyeColor: pick(EYE_COLORS).id };
  const wear = (slot: Slot): void => {
    look = equip(look, pick(Object.values(FASHION_ITEMS).filter((i) => i.slot === slot && wearable(i))).id);
  };
  wear("toc");
  if (random() < 0.3) {
    wear("bo");
  } else {
    wear("ao");
    wear("quan");
  }
  wear("giay");
  if (random() < 0.3) wear("mu");
  if (random() < 0.2) wear("kinh");
  if (random() < 0.15) wear("co");
  if (random() < 0.1) wear("lung");
  return look;
}
