// Fashion catalog: slots, base characters, colors and every wearable item. Ids are shared with the artwork
// (client/assets-src/fashion/CONTRACT.md); the rules that use them are in fashion.ts.
// Prices here are BASE prices: what a player pays is scaled(price), see checkPurchase.

export type Slot = "toc" | "ao" | "quan" | "bo" | "giay" | "mu" | "kinh" | "co" | "lung" | "duoi";

/** In wardrobe tab order. */
export const SLOTS: readonly { id: Slot; name: string }[] = [
  { id: "toc", name: "Tóc" },
  { id: "ao", name: "Áo" },
  { id: "quan", name: "Quần, váy" },
  { id: "bo", name: "Nguyên bộ" },
  { id: "giay", name: "Giày dép" },
  { id: "mu", name: "Mũ, cài tóc" },
  { id: "kinh", name: "Kính" },
  { id: "co", name: "Khăn, vòng cổ" },
  { id: "lung", name: "Đeo lưng" },
  { id: "duoi", name: "Đuôi" },
];

export type BaseId = "mai" | "linh" | "khoa" | "tuan";

export interface BaseDef {
  id: BaseId;
  name: string;
  female: boolean;
  skin: string;
  hair: string;
  hairColor: string;
  eyeColor: string;
}

export const BASES: readonly BaseDef[] = [
  { id: "mai", name: "Mai", female: true, skin: "sang", hair: "toc_dai_thang", hairColor: "nau", eyeColor: "nau" },
  { id: "linh", name: "Linh", female: true, skin: "ngam", hair: "toc_bob", hairColor: "den", eyeColor: "xanh_la" },
  { id: "khoa", name: "Khoa", female: false, skin: "hong", hair: "toc_ngan_roi", hairColor: "hat_de", eyeColor: "xanh_duong" },
  { id: "tuan", name: "Tuấn", female: false, skin: "nau", hair: "toc_re_ngoi", hairColor: "den", eyeColor: "vang" },
];

export type Rarity = "thuong" | "dep" | "hiem";

/** Seasonal events that open extra items. */
export type FashionEvent = "noel" | "tet";

export interface FashionItem {
  id: string;
  name: string;
  slot: Slot;
  /** Base price, not scaled yet. 0 for free and staff-only items. */
  price: number;
  rarity: Rarity;
  /** Everyone has it, never sold. */
  free?: boolean;
  /** Staff uniform: never sold, never wearable by players. */
  npcOnly?: boolean;
  /** Sold only while this event is on; once bought it is kept and worn like any other item. */
  event?: FashionEvent;
}

export interface ColorDef {
  id: string;
  name: string;
  /** Base price, not scaled yet. */
  price: number;
  /** CSS color of the picker dot. */
  swatch: string;
}

/** Base prices from which an item counts as "dep" and "hiem". */
export const PRETTY_PRICE = 1000;
export const RARE_PRICE = 10000;

type Row = readonly [id: string, name: string, price: number];

const FREE: Partial<Record<Slot, Row[]>> = {
  ao: [["ba_lo_trang", "Áo ba lỗ", 0], ["ao_thun_tron", "Áo thun trơn", 0]],
  quan: [["quan_dui", "Quần đùi", 0]],
  toc: [
    ["toc_dai_thang", "Tóc dài thẳng", 0],
    ["toc_bob", "Tóc bob", 0],
    ["toc_ngan_roi", "Ngắn rối", 0],
    ["toc_re_ngoi", "Rẽ ngôi", 0],
  ],
};

const NPC: Partial<Record<Slot, Row[]>> = {
  bo: [["dp_phuc_vu", "Tạp dề nhân viên", 0], ["dp_dau_bep", "Đồ đầu bếp", 0]],
};

const FOR_SALE: Record<Slot, Row[]> = {
  toc: [
    ["toc_hai_chum", "Hai chùm", 150],
    ["toc_bui_cao", "Búi cao", 150],
    ["toc_duoi_ngua", "Đuôi ngựa", 100],
    ["toc_xoan_dai", "Xoăn dài", 300],
    ["toc_tet_doi", "Tết đôi", 250],
    ["toc_dung_nhon", "Dựng nhọn", 200],
    ["toc_nam_tron", "Nấm tròn", 100],
    ["toc_xoan_ngan", "Xoăn ngắn", 200],
    ["toc_pixie", "Tóc pixie", 200],
    ["toc_hime", "Tóc công chúa Nhật", 1200],
    ["toc_tet_mot", "Tết một bên", 300],
    ["toc_hai_bui", "Hai búi", 350],
    ["toc_mullet", "Tóc mullet", 400],
  ],
  ao: [
    ["ao_tim", "Áo thun trái tim", 50],
    ["ao_sao", "Áo thun ngôi sao", 60],
    ["ao_soc", "Áo sọc thuỷ thủ", 80],
    ["ao_cham", "Áo chấm bi", 80],
    ["ao_len_cam", "Áo len ấm", 200],
    ["ao_len_soc", "Áo len sọc", 220],
    ["hoodie_xanh", "Áo hoodie xanh", 250],
    ["hoodie_hong", "Áo hoodie hồng", 250],
    ["so_mi", "Sơ mi nơ đỏ", 180],
    ["so_mi_caro", "Sơ mi ca-rô", 150],
    ["gi_le", "Sơ mi gi-lê", 300],
    ["thuy_thu", "Áo thuỷ thủ", 350],
    ["khoac_nau", "Áo khoác nâu", 400],
    ["khoac_jean", "Áo khoác jean", 400],
    ["cardigan", "Áo cardigan", 300],
    ["bong_so", "Áo tay bồng", 250],
    ["tre_vai", "Áo bèo vai", 250],
    ["ao_polo", "Áo polo", 120],
    ["ao_bomber", "Áo bomber", 500],
    ["ao_co_lo", "Áo cổ lọ", 180],
    ["ao_co_do", "Áo cờ đỏ sao vàng", 100],
    ["ao_blazer", "Áo blazer", 1000],
  ],
  quan: [
    ["jean", "Quần jean", 100],
    ["kaki", "Quần kaki", 90],
    ["tay_den", "Quần tây đen", 150],
    ["ong_rong", "Quần ống rộng", 180],
    ["jogger", "Quần jogger", 120],
    ["short_jean", "Quần short jean", 50],
    ["short_caro", "Quần short ca-rô", 60],
    ["xep_ly", "Chân váy xếp ly", 200],
    ["caro_do", "Chân váy ca-rô", 200],
    ["tang", "Váy tầng bèo", 300],
    ["jean_vay", "Chân váy jean", 150],
    ["hoa_dai", "Váy dài hoa", 350],
    ["tutu", "Váy tutu", 450],
    ["quan_tui_hop", "Quần túi hộp", 250],
    ["quan_lua", "Quần lụa", 200],
    ["vay_chu_a", "Chân váy chữ A", 180],
  ],
  bo: [
    ["cong_chua", "Đầm công chúa", 4000],
    ["cong_chua_xanh", "Đầm tuyết xanh", 12000],
    ["hau_gai", "Đồ hầu gái", 1500],
    ["dam_xoe", "Đầm xoè", 500],
    ["dam_dau", "Đầm dâu tây", 1200],
    ["dam_huong_duong", "Đầm hướng dương", 1200],
    ["ao_dai_trang", "Áo dài trắng hoa", 2000],
    ["ao_dai_do", "Áo dài đỏ", 2500],
    ["ba_ba", "Áo bà ba", 400],
    ["yem_jean", "Quần yếm jean", 400],
    ["yem_hong", "Yếm hồng áo sọc", 450],
    ["vest", "Vest thắt nơ", 2000],
    ["vest_trang", "Vest trắng", 2500],
    ["gau", "Đồ liền gấu nâu", 1800],
    ["tho_hong", "Đồ liền thỏ hồng", 1800],
    ["kimono", "Kimono hoa", 3000],
    ["barista", "Tạp dề trà sữa", 300],
    ["phu_thuy", "Áo choàng phù thuỷ", 3000],
    ["the_thao", "Đồ thể thao", 350],
    ["ao_mua", "Áo mưa vàng", 300],
    ["ao_tu_than", "Áo tứ thân", 2500],
    ["ao_dai_cach_tan", "Áo dài cách tân", 2200],
    ["ao_ngu", "Đồ ngủ", 250],
    ["dam_da_hoi", "Đầm dạ hội", 15000],
    ["phi_hanh_gia", "Đồ phi hành gia", 20000],
  ],
  giay: [
    ["sneaker", "Giày thể thao trắng", 100],
    ["sneaker_do", "Giày thể thao đỏ", 150],
    ["bup_be", "Giày búp bê", 150],
    ["tat_cao", "Giày đen tất cao", 250],
    ["boot", "Bốt nâu", 300],
    ["ung", "Ủng đi mưa", 150],
    ["giay_tay", "Giày da nâu", 250],
    ["dep_tho", "Dép bông tai thỏ", 200],
    ["dep", "Dép lê", 50],
    ["guoc_moc", "Guốc mộc", 120],
    ["sandal", "Xăng đan", 80],
    ["cao_got", "Giày cao gót", 1000],
  ],
  mu: [
    ["non_la", "Nón lá", 80],
    ["beret", "Mũ nồi đỏ", 200],
    ["luoi_trai", "Mũ lưỡi trai", 100],
    ["mu_len", "Mũ len quả bông", 200],
    ["mu_rom", "Mũ rơm nơ", 200],
    ["mu_phu_thuy", "Mũ phù thuỷ", 1500],
    ["vuong_mien", "Vương miện", 15000],
    ["mu_bep", "Mũ đầu bếp", 250],
    ["tai_meo", "Tai mèo", 1000],
    ["tai_tho", "Tai thỏ", 1000],
    ["tai_gau", "Tai gấu", 1000],
    ["no_toc", "Nơ cài tóc", 100],
    ["hoa_toc", "Hoa cài tóc", 120],
    ["tai_nghe", "Tai nghe", 500],
    ["khan_van", "Khăn vấn", 400],
    ["mu_tai_beo", "Mũ tai bèo", 150],
    ["mu_bao_hiem", "Mũ bảo hiểm", 200],
    ["mu_tot_nghiep", "Mũ tốt nghiệp", 1200],
    ["hao_quang", "Vòng hào quang", 12000],
  ],
  kinh: [
    ["kinh_tron", "Kính tròn", 100],
    ["kinh_vuong", "Kính vuông", 100],
    ["kinh_ram", "Kính râm", 250],
    ["kinh_tim", "Kính trái tim", 400],
    ["kinh_sao", "Kính ngôi sao", 450],
    ["kinh_gong_vang", "Kính gọng vàng", 1500],
  ],
  co: [
    ["khan", "Khăn quàng đỏ", 150],
    ["vong_co", "Vòng cổ", 300],
    ["khan_ran", "Khăn rằn", 100],
    ["ca_vat", "Cà vạt", 150],
    ["chuoi_ngoc", "Chuỗi ngọc trai", 2500],
  ],
  lung: [
    ["canh_thien", "Cánh thiên thần", 20000],
    ["canh_doi", "Cánh dơi", 4000],
    ["canh_buom", "Cánh bướm", 5000],
    ["ba_lo", "Ba lô", 200],
    ["ba_lo_meo", "Ba lô mèo", 500],
    ["canh_rong", "Cánh rồng", 30000],
    ["canh_tien", "Cánh tiên", 15000],
    ["ao_choang_do", "Áo choàng đỏ", 2000],
    ["dan_guitar", "Đàn guitar", 1800],
  ],
  duoi: [
    ["duoi_meo", "Đuôi mèo", 1000],
    ["duoi_tho", "Đuôi thỏ", 1000],
    ["duoi_cao", "Đuôi cáo", 3000],
    ["duoi_rong", "Đuôi rồng", 12000],
  ],
};

/** Sold only while the event is on. */
const EVENT_ITEMS: Record<FashionEvent, Partial<Record<Slot, Row[]>>> = {
  noel: {
    ao: [["ao_len_noel", "Áo len Noel", 350]],
    bo: [
      ["bo_ong_gia_noel", "Bộ ông già Noel", 2500],
      ["vay_ba_noel", "Váy bà Noel", 2500],
      ["bo_tuan_loc", "Bộ tuần lộc", 1800],
    ],
    giay: [["bot_long", "Bốt lông", 400]],
    mu: [
      ["non_noel", "Nón Noel", 100],
      ["sung_tuan_loc", "Sừng tuần lộc", 1000],
      ["tai_che", "Tai che lông", 200],
    ],
    co: [["khan_noel", "Khăn quàng Noel", 200]],
  },
  tet: {
    bo: [
      ["ao_dai_gam_vang", "Áo dài gấm vàng", 2500],
      ["ao_dai_gam_do", "Áo dài gấm đỏ", 2500],
      ["ao_dai_gam_tim", "Áo dài gấm tím", 2500],
      ["ao_dai_hoa_mai", "Áo dài hoa mai", 2800],
      ["ao_dai_hoa_dao", "Áo dài hoa đào", 2800],
      ["ao_tac_do", "Áo tấc đỏ", 3000],
      ["ao_tac_lam", "Áo tấc lam", 3000],
      ["ao_nhat_binh", "Áo Nhật Bình", 4500],
      ["ba_ba_hoa", "Áo bà ba hoa đào", 500],
      ["ba_ba_mai", "Áo bà ba hoa mai", 500],
      ["bo_lan", "Bộ múa lân", 2200],
      ["ao_than_tai", "Áo Thần Tài", 5000],
    ],
    giay: [
      ["hai_gam", "Hài gấm đỏ", 350],
      ["hai_ngoc", "Hài gấm xanh ngọc", 350],
      ["guoc_son", "Guốc sơn hoa đào", 250],
    ],
    mu: [
      ["khan_dong_do", "Khăn đóng gấm đỏ", 450],
      ["khan_dong_lam", "Khăn đóng gấm lam", 450],
      ["man_hoa_mai", "Mấn hoa mai", 1200],
      ["non_quai_thao", "Nón quai thao", 500],
      ["non_la_mai", "Nón lá hoa mai", 300],
      ["dau_lan", "Mũ đầu lân", 1500],
      ["mu_canh_chuon", "Mũ cánh chuồn", 1500],
      ["cai_hoa_mai", "Cài tóc hoa mai", 250],
      ["cai_hoa_dao", "Cài tóc hoa đào", 250],
    ],
    co: [
      ["li_xi_deo", "Lì xì đeo cổ", 200],
      ["kieng_vang", "Kiềng vàng", 1800],
      ["khan_lua_dao", "Khăn lụa hoa đào", 250],
    ],
    lung: [
      ["canh_hoa_dao", "Cành hoa đào", 2500],
      ["canh_hoa_mai", "Cành hoa mai", 2500],
      ["ba_lo_banh_chung", "Ba lô bánh chưng", 500],
      ["long_den", "Lồng đèn đỏ", 1200],
    ],
  },
};

const rarityOf = (price: number): Rarity => (price >= RARE_PRICE ? "hiem" : price >= PRETTY_PRICE ? "dep" : "thuong");

const buildItems = (): Record<string, FashionItem> => {
  const items: Record<string, FashionItem> = {};
  for (const { id: slot } of SLOTS) {
    for (const [id, name, price] of FREE[slot] ?? []) items[id] = { id, name, slot, price, rarity: "thuong", free: true };
    for (const [id, name, price] of FOR_SALE[slot]) items[id] = { id, name, slot, price, rarity: rarityOf(price) };
    for (const event of Object.keys(EVENT_ITEMS) as FashionEvent[]) {
      for (const [id, name, price] of EVENT_ITEMS[event][slot] ?? []) {
        items[id] = { id, name, slot, price, rarity: rarityOf(price), event };
      }
    }
    for (const [id, name, price] of NPC[slot] ?? []) items[id] = { id, name, slot, price, rarity: "thuong", npcOnly: true };
  }
  return items;
};

/** Every item by id, including the free defaults and the staff uniforms. Look ids up with getFashionItem. */
export const FASHION_ITEMS: Readonly<Record<string, FashionItem>> = buildItems();

/** Not Object.hasOwn: missing before Safari 15.4 / Chrome 93, and the lobby already needs this. */
export const hasOwn = (o: object, key: string): boolean => Object.prototype.hasOwnProperty.call(o, key);

/** Safe lookup for untrusted ids ("constructor" and non-strings give undefined). */
export const getFashionItem = (id: unknown): FashionItem | undefined =>
  typeof id === "string" && hasOwn(FASHION_ITEMS, id) ? FASHION_ITEMS[id] : undefined;

export const HAIR_COLORS: readonly ColorDef[] = [
  { id: "den", name: "Đen", price: 50, swatch: "#35303e" },
  { id: "nau", name: "Nâu", price: 50, swatch: "#6b4226" },
  { id: "hat_de", name: "Hạt dẻ", price: 50, swatch: "#a8643a" },
  { id: "vang", name: "Vàng", price: 100, swatch: "#e4b860" },
  { id: "hong", name: "Hồng", price: 150, swatch: "#f08aa8" },
  { id: "do", name: "Đỏ", price: 100, swatch: "#c8502e" },
  { id: "tim", name: "Tím", price: 150, swatch: "#8a5ab0" },
  { id: "xanh", name: "Xanh dương", price: 150, swatch: "#4a88c8" },
  { id: "bac_ha", name: "Bạc hà", price: 200, swatch: "#6ac0a0" },
  { id: "bach_kim", name: "Bạch kim", price: 200, swatch: "#e8e0ec" },
];

export const EYE_COLORS: readonly ColorDef[] = [
  { id: "nau", name: "Nâu", price: 50, swatch: "#8a5230" },
  { id: "xanh_la", name: "Xanh lá", price: 100, swatch: "#3f9a68" },
  { id: "xanh_duong", name: "Xanh dương", price: 100, swatch: "#4078c8" },
  { id: "tim", name: "Tím", price: 150, swatch: "#8a58c0" },
  { id: "do", name: "Đỏ", price: 200, swatch: "#c8404e" },
  { id: "vang", name: "Vàng", price: 150, swatch: "#c89028" },
  { id: "hong", name: "Hồng", price: 200, swatch: "#e0689a" },
  { id: "xam", name: "Xám", price: 100, swatch: "#7a8494" },
];
