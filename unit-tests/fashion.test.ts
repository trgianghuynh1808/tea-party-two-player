// Fashion rules: catalog, wearing, buying, dirty data, outfits, character creation with the gift, random customers.
// Runs with the default price scale. The ids are spelled out here on purpose: they are the contract with the artwork.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BASES,
  EYE_COLORS,
  FASHION_ITEMS,
  GIFT_OUTFITS,
  HAIR_COLORS,
  SLOTS,
  applyPurchase,
  canWearLook,
  checkPurchase,
  createCharacter,
  defaultLook,
  emptyWardrobe,
  equip,
  layersOf,
  needsCreation,
  owns,
  randomLook,
  sanitizeLook,
  sanitizeWardrobe,
  saveOutfit,
  unequip,
  wearOutfit,
  type Look,
  type Slot,
  type Wardrobe,
} from "../shared/src/fashion.ts";
import { scaled } from "../shared/src/pricing.ts";

const EXPECTED: Record<Slot, string> = {
  toc:
    "toc_dai_thang toc_bob toc_hai_chum toc_bui_cao toc_duoi_ngua toc_xoan_dai toc_tet_doi toc_ngan_roi toc_re_ngoi " +
    "toc_dung_nhon toc_nam_tron toc_xoan_ngan toc_pixie toc_hime toc_tet_mot toc_hai_bui toc_mullet",
  ao:
    "ba_lo_trang ao_thun_tron ao_tim ao_sao ao_soc ao_cham ao_len_cam ao_len_soc hoodie_xanh hoodie_hong so_mi so_mi_caro " +
    "gi_le thuy_thu khoac_nau khoac_jean cardigan bong_so tre_vai ao_polo ao_bomber ao_co_lo ao_co_do ao_blazer ao_len_noel",
  quan:
    "quan_dui jean kaki tay_den ong_rong jogger short_jean short_caro xep_ly caro_do tang jean_vay hoa_dai tutu " +
    "quan_tui_hop quan_lua vay_chu_a",
  bo:
    "cong_chua cong_chua_xanh hau_gai dam_xoe dam_dau dam_huong_duong ao_dai_trang ao_dai_do ba_ba yem_jean yem_hong vest " +
    "vest_trang gau tho_hong kimono barista phu_thuy the_thao ao_mua ao_tu_than ao_dai_cach_tan ao_ngu dam_da_hoi " +
    "phi_hanh_gia bo_ong_gia_noel vay_ba_noel bo_tuan_loc" +
    " ao_dai_gam_vang ao_dai_gam_do ao_dai_gam_tim ao_dai_hoa_mai ao_dai_hoa_dao ao_tac_do ao_tac_lam ao_nhat_binh ba_ba_hoa ba_ba_mai bo_lan ao_than_tai dp_phuc_vu dp_dau_bep",
  giay: "sneaker sneaker_do bup_be tat_cao boot ung giay_tay dep_tho dep guoc_moc sandal cao_got bot_long" +
    " hai_gam hai_ngoc guoc_son",
  mu:
    "non_la beret luoi_trai mu_len mu_rom mu_phu_thuy vuong_mien mu_bep tai_meo tai_tho tai_gau no_toc hoa_toc tai_nghe " +
    "khan_van mu_tai_beo mu_bao_hiem mu_tot_nghiep hao_quang non_noel sung_tuan_loc tai_che" +
    " khan_dong_do khan_dong_lam man_hoa_mai non_quai_thao non_la_mai dau_lan mu_canh_chuon cai_hoa_mai cai_hoa_dao",
  kinh: "kinh_tron kinh_vuong kinh_ram kinh_tim kinh_sao kinh_gong_vang",
  co: "khan vong_co khan_ran ca_vat chuoi_ngoc khan_noel" +
    " li_xi_deo kieng_vang khan_lua_dao",
  lung: "canh_thien canh_doi canh_buom ba_lo ba_lo_meo canh_rong canh_tien ao_choang_do dan_guitar" +
    " canh_hoa_dao canh_hoa_mai ba_lo_banh_chung long_den",
  duoi: "duoi_meo duoi_tho duoi_cao duoi_rong",
};
const FREE = ["ba_lo_trang", "ao_thun_tron", "quan_dui", "toc_dai_thang", "toc_bob", "toc_ngan_roi", "toc_re_ngoi"];
const NPC = ["dp_phuc_vu", "dp_dau_bep"];
const NOEL =
  "non_noel sung_tuan_loc tai_che ao_len_noel bo_ong_gia_noel vay_ba_noel bo_tuan_loc khan_noel bot_long".split(" ");

const all = Object.values(FASHION_ITEMS);
const TET = all.filter((i) => i.event === "tet").map((i) => i.id);
const forSale = all.filter((i) => !i.free && !i.npcOnly);

const newPlayer = (base: Look["base"] = "mai"): Wardrobe => {
  const w = createCharacter(emptyWardrobe(), defaultLook(base), { returning: false });
  assert.ok(w);
  return w;
};

/** Calls `run` and checks that it left `input` untouched. */
const pure = <T, R>(input: T, run: (v: T) => R): R => {
  const before = structuredClone(input);
  const result = run(input);
  assert.deepEqual(input, before, "the argument was mutated");
  return result;
};

test("the catalog has exactly the agreed ids in the agreed slots", () => {
  assert.deepEqual(SLOTS.map((s) => s.id), Object.keys(EXPECTED));
  for (const { id: slot } of SLOTS) {
    assert.deepEqual(all.filter((i) => i.slot === slot).map((i) => i.id).sort(), EXPECTED[slot].split(" ").sort(), slot);
  }
  assert.equal(Object.values(EXPECTED).join(" ").split(" ").length, all.length);
  assert.deepEqual(all.filter((i) => i.free).map((i) => i.id).sort(), [...FREE].sort());
  assert.deepEqual(all.filter((i) => i.npcOnly).map((i) => i.id).sort(), [...NPC].sort());
});

test("every item has its own Vietnamese name and a price that fits its rarity", () => {
  assert.equal(new Set(all.map((i) => i.name)).size, all.length);
  for (const [key, item] of Object.entries(FASHION_ITEMS)) {
    assert.equal(item.id, key);
    assert.ok(item.name.trim() === item.name && item.name.length >= 3 && !item.name.includes("_"), key);
    assert.ok(Number.isInteger(item.price), key);
  }
  for (const id of [...FREE, ...NPC]) assert.equal(FASHION_ITEMS[id].price, 0, id);
  const range = { thuong: [500, 5000], dep: [10000, 50000], hiem: [100000, Infinity] };
  for (const item of forSale) {
    const [min, max] = range[item.rarity];
    assert.ok(scaled(item.price) >= min && scaled(item.price) <= max, `${item.id} ${item.rarity} $${scaled(item.price)}`);
  }
  assert.equal(FASHION_ITEMS.ao_tim.name, "Áo thun trái tim");
  assert.equal(FASHION_ITEMS.toc_duoi_ngua.name, "Đuôi ngựa");
});

test("most items are common, some pretty, few rare, and a beginner can dress head to toe", () => {
  const count = (r: string) => forSale.filter((i) => i.rarity === r).length;
  assert.ok(forSale.length >= 110);
  assert.ok(count("thuong") > forSale.length / 2);
  assert.ok(count("dep") > count("hiem") * 2 && count("hiem") >= 5);
  for (const slot of ["ao", "quan", "giay"]) {
    assert.ok(forSale.some((i) => i.slot === slot && scaled(i.price) <= 1000), slot);
  }
});

test("colors cost $500 to $2.000 and every base character is made of known, free parts", () => {
  assert.deepEqual(HAIR_COLORS.map((c) => c.id), "den nau hat_de vang hong do tim xanh bac_ha bach_kim".split(" "));
  assert.deepEqual(EYE_COLORS.map((c) => c.id), "nau xanh_la xanh_duong tim do vang hong xam".split(" "));
  for (const c of [...HAIR_COLORS, ...EYE_COLORS]) {
    assert.ok(scaled(c.price) >= 500 && scaled(c.price) <= 2000, c.id);
    assert.match(c.swatch, /^#[0-9a-f]{6}$/);
  }
  for (const b of BASES) {
    assert.ok(FASHION_ITEMS[b.hair].free);
    assert.ok(HAIR_COLORS.some((c) => c.id === b.hairColor) && EYE_COLORS.some((c) => c.id === b.eyeColor));
    assert.deepEqual(layersOf(defaultLook(b.id)), [b.hair, b.female ? "ba_lo_trang" : "ao_thun_tron", "quan_dui"]);
  }
});

test("every item can be put on by every base and taken off again, never leaving anyone undressed", () => {
  for (const { id: base } of BASES) {
    for (const item of all.filter((i) => !i.npcOnly)) {
      const worn = pure(defaultLook(base), (l) => equip(l, item.id));
      const layers = layersOf(worn);
      assert.ok(layers.includes(item.id), item.id);
      assert.equal(new Set(layers.map((id) => FASHION_ITEMS[id].slot)).size, layers.length);
      assert.deepEqual(sanitizeLook(worn), worn);
      assert.deepEqual(layersOf(pure(worn, (l) => unequip(l, item.slot))), layersOf(defaultLook(base)), item.id);
    }
  }
});

test("a whole outfit replaces top and bottom, and the other way round", () => {
  let look = equip(equip(defaultLook("mai"), "ao_tim"), "jean");
  look = equip(look, "kimono");
  assert.deepEqual(look.items, { toc: "toc_dai_thang", bo: "kimono" });
  look = equip(look, "jean");
  assert.deepEqual(look.items, { toc: "toc_dai_thang", quan: "jean" });
  assert.deepEqual(layersOf(look), ["toc_dai_thang", "ba_lo_trang", "jean"]);
  look = equip(equip(look, "mu_len"), "beret");
  assert.equal(look.items.mu, "beret");
});

test("layers come in drawing order; staff uniforms and unknown ids cannot be put on", () => {
  let look = defaultLook("tuan");
  for (const id of ["duoi_meo", "ba_lo", "khan", "kinh_ram", "beret", "boot", "jean", "ao_tim", "toc_mullet"]) look = equip(look, id);
  assert.deepEqual(layersOf(look), ["toc_mullet", "ao_tim", "jean", "boot", "beret", "kinh_ram", "khan", "ba_lo", "duoi_meo"]);
  for (const id of [...NPC, "nope", "constructor", "__proto__", ""]) assert.equal(equip(look, id), look, id);
  assert.equal(unequip(look, "toc").items.toc, "toc_re_ngoi");
  assert.equal(unequip(look, "bo"), look);
});

test("buying: price, not enough money, already owned, unknown, not for sale", () => {
  const w = newPlayer();
  for (const item of forSale) {
    const cost = scaled(item.price);
    assert.deepEqual(checkPurchase(w, cost, "item", item.id, ["noel", "tet"]), { ok: true, cost });
    assert.deepEqual(checkPurchase(w, cost - 1, "item", item.id, ["noel", "tet"]), { ok: false, error: "money" });
  }
  assert.deepEqual(checkPurchase(w, NaN, "item", "ao_tim"), { ok: false, error: "money" });
  assert.deepEqual(checkPurchase(w, 1e9, "item", "quan_dui"), { ok: false, error: "owned" });
  assert.deepEqual(checkPurchase(w, 1e9, "item", "dp_phuc_vu"), { ok: false, error: "not_for_sale" });
  for (const id of ["nope", "constructor", "__proto__", undefined, null, 5, {}]) {
    for (const kind of ["item", "hairColor", "eyeColor", "bad"]) {
      assert.deepEqual(checkPurchase(w, 1e9, kind as "item", id as string), { ok: false, error: "unknown" });
      assert.equal(applyPurchase(w, kind as "item", id as string), w);
    }
  }

  const bought = pure(w, (v) => applyPurchase(v, "item", "ao_tim"));
  assert.ok(owns(bought, "ao_tim") && !owns(w, "ao_tim"));
  assert.deepEqual(checkPurchase(bought, 1e9, "item", "ao_tim"), { ok: false, error: "owned" });
  assert.equal(applyPurchase(bought, "item", "ao_tim"), bought);
  assert.equal(applyPurchase(w, "item", "dp_dau_bep"), w);

  assert.deepEqual(checkPurchase(w, 1e9, "hairColor", "nau"), { ok: false, error: "owned" });
  assert.deepEqual(checkPurchase(w, 2000, "hairColor", "bac_ha"), { ok: true, cost: 2000 });
  assert.deepEqual(applyPurchase(w, "hairColor", "bac_ha").hairColors, ["nau", "bac_ha"]);
  assert.deepEqual(applyPurchase(w, "eyeColor", "tim").eyeColors, ["nau", "tim"]);
});

test("event items are sold only during their event, then kept and worn as usual", () => {
  assert.deepEqual(all.filter((i) => i.event).map((i) => i.id).sort(), [...NOEL, ...TET].sort());
  assert.ok(TET.length > 0);
  assert.ok(GIFT_OUTFITS.every((id) => !FASHION_ITEMS[id].event));
  const w = newPlayer();
  for (const id of [...NOEL, ...TET]) {
    const event = NOEL.includes(id) ? "noel" : "tet";
    assert.equal(FASHION_ITEMS[id].event, event);
    const cost = scaled(FASHION_ITEMS[id].price);
    for (const events of [undefined, [], [event === "tet" ? "noel" : "tet"]]) {
      assert.deepEqual(checkPurchase(w, 1e9, "item", id, events), { ok: false, error: "not_for_sale" }, id);
    }
    assert.deepEqual(checkPurchase(w, cost, "item", id, ["tet", "noel"]), { ok: true, cost });
    const bought = applyPurchase(w, "item", id);
    assert.deepEqual(bought.owned, [id]);
    assert.deepEqual(checkPurchase(bought, 1e9, "item", id), { ok: false, error: "owned" });
    const dressed = { ...bought, look: equip(bought.look, id) };
    assert.ok(canWearLook(bought, dressed.look));
    assert.deepEqual(sanitizeWardrobe(JSON.parse(JSON.stringify(dressed))), dressed, "kept after the event");
  }
  assert.deepEqual(checkPurchase(w, 1e9, "item", "ao_tim", ["noel"]), { ok: true, cost: 500 });
});

test("only owned items and colors can be worn", () => {
  const w = newPlayer();
  assert.ok(canWearLook(w, w.look));
  assert.ok(canWearLook(w, equip(w.look, "toc_bob")));
  for (const item of forSale) {
    const look = equip(w.look, item.id);
    assert.equal(canWearLook(w, look), false, item.id);
    assert.equal(canWearLook(applyPurchase(w, "item", item.id), look), true, item.id);
  }
  assert.equal(canWearLook(w, { ...w.look, hairColor: "hong" }), false);
  assert.equal(canWearLook(w, { ...w.look, eyeColor: "tim" }), false);
  assert.equal(canWearLook(applyPurchase(w, "eyeColor", "tim"), { ...w.look, eyeColor: "tim" }), true);
  assert.equal(canWearLook(w, defaultLook("linh")), false, "another base character");
  assert.equal(canWearLook(emptyWardrobe(), defaultLook("mai")), false, "no character yet");
  const bad = [undefined, null, 1, "x", [], {}, { ...w.look, items: null }, { ...w.look, items: { bo: "dp_phuc_vu" } },
    { ...w.look, items: { ao: "quan_dui" } }, { ...w.look, items: { hat: "beret" } }, { ...w.look, items: { ao: 3 } },
    { ...w.look, items: { constructor: "beret" } }];
  for (const look of bad) assert.equal(canWearLook(w, look as unknown as Look), false, JSON.stringify(look));
});

test("three outfits are saved and worn", () => {
  let w = applyPurchase(newPlayer(), "item", "kimono");
  w = { ...w, look: equip(w.look, "kimono") };
  w = pure(w, (v) => saveOutfit(v, 2));
  w = { ...w, look: unequip(w.look, "bo") };
  assert.equal(w.outfits.length, 3);
  assert.deepEqual(w.outfits.slice(0, 2), [null, null]);
  const worn = pure(w, (v) => wearOutfit(v, 2));
  assert.equal(worn.look.items.bo, "kimono");
  worn.look.items.bo = "gau";
  assert.equal(w.outfits[2]?.items.bo, "kimono", "wearing copies the outfit");
  assert.equal(wearOutfit(w, 0), w);
  assert.equal(wearOutfit({ ...w, owned: [] }, 2).look.items.bo, undefined);
  for (const i of [-1, 3, 0.5, NaN, Infinity]) {
    assert.equal(saveOutfit(w, i), w);
    assert.equal(wearOutfit(w, i), w);
  }
});

test("dirty data never throws and always gives a valid result", () => {
  const junk: unknown[] = [undefined, null, 0, NaN, "", "mai", true, [], [1], {}, () => 1, Symbol("x"), 10n, JSON.parse('{"__proto__":{"a":1}}'), Object.create(null)];
  const looks = [...junk, ...junk.map((j) => ({ base: j, hairColor: j, eyeColor: j, items: j })),
    ...junk.map((j) => ({ base: "khoa", items: { toc: j, ao: j, bo: j, mu: j } })),
    { base: "linh", items: { ao: "ao_tim", quan: "jean", bo: "vest", mu: "boot", giay: "constructor", co: "dp_phuc_vu" } }];
  for (const raw of looks) {
    const look = sanitizeLook(raw);
    assert.deepEqual(sanitizeLook(look), look);
    assert.ok(layersOf(look).every((id) => FASHION_ITEMS[id] && !FASHION_ITEMS[id].npcOnly));
  }
  assert.deepEqual(sanitizeLook(looks.at(-1)).items, { toc: "toc_bob", bo: "vest" });
  const wardrobes = [...junk, ...looks.map((l) => ({ created: true, look: l, owned: l, hairColors: l, eyeColors: l, outfits: l })),
    ...looks.map((l) => ({ created: true, look: l, owned: [l, "jean", "jean"], hairColors: [l], eyeColors: [l], outfits: [l, l, l, l, l] }))];
  for (const raw of wardrobes) {
    const w = sanitizeWardrobe(raw);
    assert.equal(w.outfits.length, 3);
    assert.deepEqual(sanitizeWardrobe(w), w);
    if (w.created) for (const look of [w.look, ...w.outfits]) assert.ok(!look || canWearLook(w, look));
  }
});

test("a saved wardrobe keeps what is valid and drops the rest", () => {
  const good = saveOutfit(applyPurchase(applyPurchase(newPlayer("khoa"), "item", "jean"), "hairColor", "tim"), 1);
  assert.deepEqual(sanitizeWardrobe(JSON.parse(JSON.stringify(good))), good);
  assert.deepEqual(sanitizeWardrobe(undefined), emptyWardrobe());
  const w = sanitizeWardrobe({
    created: true, giftClaimed: 1, owned: ["jean", "nope", "jean", "quan_dui", "dp_phuc_vu", 7],
    hairColors: ["hong", "zzz"], eyeColors: [],
    look: { base: "tuan", hairColor: "tim", eyeColor: "xam", items: { toc: "toc_hime", quan: "jean", mu: "vuong_mien" } },
  });
  assert.equal(w.giftClaimed, false);
  assert.deepEqual([w.owned, w.hairColors, w.eyeColors], [["jean"], ["hong"], ["xam"]]);
  assert.deepEqual(w.look, { base: "tuan", hairColor: "hong", eyeColor: "xam", items: { toc: "toc_re_ngoi", quan: "jean" } });
});

test("players without a finished character are asked to create one", () => {
  for (const save of [undefined, null, "x", {}, [], { created: 1 }, emptyWardrobe()]) assert.equal(needsCreation(save), true);
  assert.equal(needsCreation(newPlayer()), false);
  assert.equal(needsCreation(JSON.parse(JSON.stringify(newPlayer()))), false);
});

test("a new character: free hairstyle, any colors, nothing that costs money", () => {
  const look: Look = { base: "tuan", hairColor: "bach_kim", eyeColor: "tim", items: { toc: "toc_bob" } };
  const w = pure(emptyWardrobe(), (v) => createCharacter(v, look, { returning: false }));
  assert.ok(w);
  assert.deepEqual([w.created, w.look, w.owned, w.hairColors, w.eyeColors], [true, look, [], ["bach_kim"], ["tim"]]);
  const create = (l: unknown) => createCharacter(emptyWardrobe(), l as Look, { returning: false });
  for (const id of ["toc_hime", "ao_tim", "kimono", "beret"]) assert.equal(create(equip(look, id)), null, id);
  for (const l of [undefined, {}, { ...look, base: "maid" }, { ...look, hairColor: "x" }, { ...look, eyeColor: "x" }]) assert.equal(create(l), null);
  assert.equal(createCharacter(w, look, { returning: false }), null, "only once");
});

test("the gift: one pretty outfit, returning players only, once", () => {
  assert.ok(GIFT_OUTFITS.length >= 3);
  const look = defaultLook("linh");
  for (const gift of GIFT_OUTFITS) {
    assert.equal(FASHION_ITEMS[gift].slot, "bo");
    assert.equal(FASHION_ITEMS[gift].rarity, "dep");
    const w = createCharacter(emptyWardrobe(), look, { returning: true, gift });
    assert.ok(w);
    assert.deepEqual([w.owned, w.giftClaimed, w.look.items.bo], [[gift], true, gift]);
    assert.ok(canWearLook(w, w.look));
    assert.deepEqual(createCharacter(emptyWardrobe(), equip(look, gift), { returning: true, gift }), w, "tried on while creating");
    assert.equal(createCharacter(w, look, { returning: true, gift: GIFT_OUTFITS[0] }), null);
    const again = createCharacter({ ...w, created: false, owned: [] }, look, { returning: true, gift });
    assert.deepEqual(again?.owned, [], "already claimed");
    const fresh = createCharacter(emptyWardrobe(), look, { returning: false, gift });
    assert.deepEqual([fresh?.owned, fresh?.giftClaimed], [[], false], "new players get none");
  }
  for (const gift of [undefined, "dam_da_hoi", "dam_xoe", "beret", "nope", "dp_phuc_vu"]) {
    assert.equal(createCharacter(emptyWardrobe(), look, { returning: true, gift }), null, String(gift));
  }
});

test("random customers: same seed same look, always properly dressed", () => {
  const seen = new Set<string>();
  const bases = new Set<string>();
  for (let seed = 0; seed < 3000; seed++) {
    const look = randomLook(seed);
    assert.deepEqual(randomLook(seed), look);
    assert.deepEqual(sanitizeLook(look), look);
    assert.ok(look.items.bo || (look.items.ao && look.items.quan), `seed ${seed}`);
    assert.ok(look.items.giay);
    for (const id of layersOf(look)) {
      const item = FASHION_ITEMS[id];
      assert.ok(!item.npcOnly && !item.event && item.rarity !== "hiem", id);
      assert.ok(!item.free || item.slot === "toc", id);
      assert.ok(!["tre_vai", "tutu", "ao_ngu"].includes(id), id);
    }
    seen.add(JSON.stringify(look));
    bases.add(look.base);
  }
  assert.ok(seen.size > 2900, `${seen.size} different looks`);
  assert.equal(bases.size, 4);
  assert.deepEqual(randomLook("order-12"), randomLook("order-12"));
  assert.notDeepEqual(randomLook("order-12"), randomLook("order-13"));
  for (const odd of ["", NaN, -1, 1.5, Infinity, "khách 😀"]) assert.ok(layersOf(randomLook(odd)).length >= 3);
});
