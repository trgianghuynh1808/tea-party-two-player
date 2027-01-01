# Hợp đồng dữ liệu thời trang (vòng 4, đợt A)

Ba phần làm song song: hình (T15), luật (T16), client (T17). File này là nguồn chung.
Cần đổi điều gì ở đây thì sửa đúng dòng đó và ghi rõ trong báo cáo.

## 1. Id

- Ô (`Slot`): `toc` `ao` `quan` (quần hoặc váy) `bo` (nguyên bộ, thay `ao`+`quan`) `giay` `mu` (mũ, tai, đồ cài tóc, tai nghe)
  `kinh` `co` (khăn, vòng cổ, phụ kiện cổ) `lung` (cánh, ba lô, áo choàng, đồ đeo lưng) `duoi`.
- Nhân vật gốc (`BaseId`): `mai` (nữ, da `sang`, tóc `toc_dai_thang` `nau`, mắt `nau`), `linh` (nữ, `ngam`, `toc_bob` `den`, mắt `xanh_la`),
  `khoa` (nam, `hong`, `toc_ngan_roi` `hat_de`, mắt `xanh_duong`), `tuan` (nam, `nau`, `toc_re_ngoi` `den`, mắt `vang`).
- Dáng (`build`): `f` (nữ), `m` (nam). Mọi món có cả hai.
- Màu tóc: `den nau hat_de vang hong do tim xanh bac_ha bach_kim`. Màu mắt: `nau xanh_la xanh_duong tim do vang hong xam`.
  Da: `sang hong ngam nau` (gắn với nhân vật gốc, không bán).
- Mặc định miễn phí: nữ `ba_lo_trang` + `quan_dui`; nam `ao_thun_tron` + `quan_dui`; chân trần. 4 kiểu tóc của nhân vật gốc cũng miễn phí.
- Không bao giờ vẽ nhân vật thiếu áo/quần: không có `bo` thì ô `ao` và `quan` trống được lấp bằng đồ mặc định.
  Client phải giữ đồ mặc định khi món đang tải hoặc lỗi.

## 2. Danh mục

`(mới)` = T15 phải vẽ thêm. Id và ô cố định; tên tiếng Việt dùng cho cả python và TS.

- macdinh (ô `ao`/`quan`, không bán): `ba_lo_trang` Áo ba lỗ; `ao_thun_tron` Áo thun trơn; `quan_dui` Quần đùi.
- ao: `ao_tim` Áo thun trái tim; `ao_sao` Áo thun ngôi sao; `ao_soc` Áo sọc thuỷ thủ; `ao_cham` Áo chấm bi; `ao_len_cam` Áo len ấm;
  `ao_len_soc` Áo len sọc; `hoodie_xanh` Áo hoodie xanh; `hoodie_hong` Áo hoodie hồng; `so_mi` Sơ mi nơ đỏ; `so_mi_caro` Sơ mi ca-rô;
  `gi_le` Sơ mi gi-lê; `thuy_thu` Áo thuỷ thủ; `khoac_nau` Áo khoác nâu; `khoac_jean` Áo khoác jean; `cardigan` Áo cardigan;
  `bong_so` Áo tay bồng; `tre_vai` Áo bèo vai; (mới) `ao_polo` Áo polo; `ao_bomber` Áo bomber; `ao_co_lo` Áo cổ lọ;
  `ao_co_do` Áo cờ đỏ sao vàng; `ao_blazer` Áo blazer.
- quan: `jean` Quần jean; `kaki` Quần kaki; `tay_den` Quần tây đen; `ong_rong` Quần ống rộng; `jogger` Quần jogger; `short_jean` Quần short jean;
  `short_caro` Quần short ca-rô; `xep_ly` Chân váy xếp ly; `caro_do` Chân váy ca-rô; `tang` Váy tầng bèo; `jean_vay` Chân váy jean;
  `hoa_dai` Váy dài hoa; `tutu` Váy tutu; (mới) `quan_tui_hop` Quần túi hộp; `quan_lua` Quần lụa; `vay_chu_a` Chân váy chữ A.
- bo: `cong_chua` Đầm công chúa; `cong_chua_xanh` Đầm tuyết xanh; `hau_gai` Đồ hầu gái; `dam_xoe` Đầm xoè; `dam_dau` Đầm dâu tây;
  `dam_huong_duong` Đầm hướng dương; `ao_dai_trang` Áo dài trắng hoa; `ao_dai_do` Áo dài đỏ; `ba_ba` Áo bà ba; `yem_jean` Quần yếm jean;
  `yem_hong` Yếm hồng áo sọc; `vest` Vest thắt nơ; `vest_trang` Vest trắng; `gau` Đồ liền gấu nâu; `tho_hong` Đồ liền thỏ hồng; `kimono` Kimono hoa;
  `barista` Tạp dề trà sữa; `phu_thuy` Áo choàng phù thuỷ; `the_thao` Đồ thể thao; `ao_mua` Áo mưa vàng; (mới) `ao_tu_than` Áo tứ thân;
  `ao_dai_cach_tan` Áo dài cách tân; `ao_ngu` Đồ ngủ; `dam_da_hoi` Đầm dạ hội; `phi_hanh_gia` Đồ phi hành gia.
- giay: `sneaker` Giày thể thao trắng; `sneaker_do` Giày thể thao đỏ; `bup_be` Giày búp bê; `tat_cao` Giày đen tất cao; `boot` Bốt nâu;
  `ung` Ủng đi mưa; `giay_tay` Giày da nâu; `dep_tho` Dép bông tai thỏ; `dep` Dép lê; (mới) `guoc_moc` Guốc mộc; `sandal` Xăng đan; `cao_got` Giày cao gót.
- mu: `non_la` Nón lá; `beret` Mũ nồi đỏ; `luoi_trai` Mũ lưỡi trai; `mu_len` Mũ len quả bông; `mu_rom` Mũ rơm nơ; `mu_phu_thuy` Mũ phù thuỷ;
  `vuong_mien` Vương miện; `mu_bep` Mũ đầu bếp; `tai_meo` Tai mèo; `tai_tho` Tai thỏ; `tai_gau` Tai gấu; `no_toc` Nơ cài tóc;
  `hoa_toc` Hoa cài tóc; `tai_nghe` Tai nghe; (mới) `khan_van` Khăn vấn; `mu_tai_beo` Mũ tai bèo; `mu_bao_hiem` Mũ bảo hiểm;
  `mu_tot_nghiep` Mũ tốt nghiệp; `hao_quang` Vòng hào quang.
- kinh: `kinh_tron` Kính tròn; `kinh_vuong` Kính vuông; `kinh_ram` Kính râm; `kinh_tim` Kính trái tim; (mới) `kinh_sao` Kính ngôi sao;
  `kinh_gong_vang` Kính gọng vàng.
- co: `khan` Khăn quàng đỏ; `vong_co` Vòng cổ; (mới) `khan_ran` Khăn rằn; `ca_vat` Cà vạt; `chuoi_ngoc` Chuỗi ngọc trai.
- lung: `canh_thien` Cánh thiên thần; `canh_doi` Cánh dơi; `canh_buom` Cánh bướm; `ba_lo` Ba lô; `ba_lo_meo` Ba lô mèo; (mới) `canh_rong` Cánh rồng;
  `canh_tien` Cánh tiên; `ao_choang_do` Áo choàng đỏ; `dan_guitar` Đàn guitar.
- duoi: `duoi_meo` Đuôi mèo; (mới) `duoi_tho` Đuôi thỏ; `duoi_cao` Đuôi cáo; `duoi_rong` Đuôi rồng.
- toc: `toc_dai_thang` Tóc dài thẳng; `toc_bob` Tóc bob; `toc_hai_chum` Hai chùm; `toc_bui_cao` Búi cao; `toc_duoi_ngua`; `toc_xoan_dai`;
  `toc_tet_doi`; `toc_ngan_roi`; `toc_re_ngoi`; `toc_dung_nhon`; `toc_nam_tron`; `toc_xoan_ngan` (tên như trong `hair.py`);
  (mới) `toc_pixie` Tóc pixie; `toc_hime` Tóc công chúa Nhật; `toc_tet_mot` Tết một bên; `toc_hai_bui` Hai búi; `toc_mullet` Tóc mullet.
- npc (không bán, không nằm trong tủ): `dp_phuc_vu` Tạp dề nhân viên (ô `bo`); `dp_dau_bep` Đồ đầu bếp (ô `bo`). Đầu bếp dùng thêm `mu_bep`.

## 3. Tấm lớp (T15 ghi, T17 đọc)

Thư mục `client/public/assets/fashion/`, đường dẫn tương đối, không có `/` đầu:

- `manifest.json`
- `items/<id>-<f|m>.png` và `.json`. Thân (đầu trọc, mặt, tay chân) là món id `than`. Tim của hôn là `fx_tim`.
- Tóc có thêm hai bản đội mũ: `items/<id>-<f|m>-flat` (ép dưới mũ ôm đầu) và `-deep` (chỉ còn phần dưới vành, cho nón lá, mũ rơm, mũ phù thuỷ, mũ tai bèo).
- Hai dáng giống hệt nhau thì manifest trỏ chung một file.

`manifest.json`:

```jsonc
{
  "version": "<hash nội dung, để phá cache: thêm ?v=version khi tải>",
  "items": { "ao_tim": { "slot": "ao", "files": { "f": "items/ao_tim-f", "m": "items/ao_tim-m" } },
             "toc_bob": { "slot": "toc", "files": {...}, "flat": {...}, "deep": {...} },
             "mu_len": { "slot": "mu", "files": {...}, "flatHair": "flat" } },   // flatHair: dùng bản tóc `flat` hoặc `deep`
  "colors": {                       // đổi màu: thay đúng RGB placeholders[k][i] bằng tables[k][chọn][i]
    "placeholders": { "skin": ["#..."], "hair": ["#..."], "eye": ["#..."] },
    "tables": { "skin": { "sang": ["#..."] }, "hair": { "den": ["#..."] }, "eye": { "nau": ["#..."] } }
  },
  "poses": { "walk_down_0": { "w": 72, "h": 88, "ox": 36, "oy": 84 }, ... },  // khung vẽ một người
  // poses.<tên> có thể có "hand": chỗ tay cầm (cần câu) so với gốc người
  "pairs": { "carry": { "w": 88, "h": 116, "frames": 3, "passes": [ ... ] }, "cradle": ..., "hug": ..., "kiss": ... }
}
```

`items/*.json`: `{ "frames": { "<pose>": [[z, sx, sy, w, h, dx, dy], ...] } }`. `sx,sy,w,h` là ô trong PNG; `dx,dy` là góc trên trái so với
gốc người (giữa hai bàn chân, y lên trên là âm). `z` là số thực. Thiếu pose hoặc mảng rỗng = món không vẽ ở pose đó (hợp lệ).
Ảnh có alpha chỉ 0 hoặc 255 (PNG bảng màu, giải mã ra đúng RGBA). Ảnh trùng trong một file được dùng chung ô.

Ghép một người ở một pose: lấy mảnh của `than` và mọi món, đổi màu, sắp theo `z` tăng dần; cùng `z` thì theo thứ tự
`than, toc, ao, quan, bo, giay, mu, kinh, co, lung, duoi`, cùng món thì giữ thứ tự trong mảng. Vẽ tại `(ox+dx, oy+dy)`.

`right` không có tấm riêng: lật ngang ảnh đã ghép của `left` quanh `x = ox` (đường giữa cột `ox-1` và `ox`: mảnh `dx, w` thành `-dx-w`; `mirror` cũng vậy).
Món `npc` có `"npc": true` trong manifest; `fx_tim` có slot `fx`, `than` có slot `than`. Pose `hold_*`, `fish_*` có thêm `"hand": [x, y]` = giữa hai bàn tay
so với gốc người, để đặt đồ đang cầm / cán cần câu.
Pose đôi (`carry_*`, `cradle_*`): gốc là gốc của cả cặp (chân người `a`), không phải chân từng người. `lung` và `duoi` không có mảnh ở `sleep_0`, `cry_*`,
`carry_top_*`, `cradle_held_*`; `kinh` không có mảnh khi nhìn từ sau (`*_up*`, `dance_5`).

Pose:

| Key | Ghi chú |
|---|---|
| `walk_{down,left,up}_{0,1,2}` | 1 = đứng; chu kỳ đi 0,1,2,1 |
| `hold_{down,left,up}_{0,1,2}` | cầm đồ (hai tay đưa ra trước) |
| `sit_{down,left,up}` | |
| `dance_0` .. `dance_5` | giơ hai tay, nghiêng phải, đá chân, nhảy, nghiêng trái, quay lưng |
| `sleep_0`, `cry_0`, `cry_1` | nằm ngang; `cry` = ăn vạ |
| `fish_{down,left,up}_{0,1}` | câu cá (0 = cầm cần, 1 = giật) |
| `carry_top_{0,1,2}`, `carry_back_{0,1,2}` | người cõng, người được cõng |
| `cradle_top_{0,1,2}`, `cradle_held_{0,1,2}` | người bế, người được bế |
| `hug`, `kiss` | một người quay trái; người kia là chính pose đó lật lại |

`pairs.<tên>.passes`: `{ "who": "a"|"b", "pose": "carry_top_{f}", "ox": 40, "oy": 112, "mirror": false, "zoff": 0, "zhead": 0, "group": 0,
"zmin": null, "zmax": null }`. Vẽ từng `group` theo thứ tự; trong một group gộp mảnh của các pass rồi sắp theo `z + zoff + (z >= 18 ? zhead : 0)`.
`zmin/zmax` lọc theo `z` gốc (`zmin <= z < zmax`). `mirror` lật mảnh quanh `ox`. `{f}` thay bằng số khung. Mỗi người đổi màu riêng trước khi gộp.
`a` là người chủ động (cõng, bế). Pass có `"fx": "fx_tim"` thay cho `who` thì vẽ món fx.

## 4. Luật (T16 ghi, T17 đọc)

`shared/src/fashionCatalog.ts` và `shared/src/fashion.ts`. Đợt A KHÔNG sửa `shared/src/index.ts`; client import bằng đường dẫn tương đối
`../../../shared/src/fashion` (từ `client/src/fashion/`). Hai file không import gì ngoài `./pricing` và lẫn nhau.

```ts
export type Slot = "toc"|"ao"|"quan"|"bo"|"giay"|"mu"|"kinh"|"co"|"lung"|"duoi";
export const SLOTS: readonly { id: Slot; name: string }[];          // theo thứ tự tab
export type BaseId = "mai"|"linh"|"khoa"|"tuan";
export const BASES: readonly { id: BaseId; name: string; female: boolean; skin: string; hair: string; hairColor: string; eyeColor: string }[];
export type Rarity = "thuong"|"dep"|"hiem";
export interface FashionItem { id: string; name: string; slot: Slot; price: number /* gốc, chưa scaled */; rarity: Rarity; free?: boolean; npcOnly?: boolean }
export const FASHION_ITEMS: Readonly<Record<string, FashionItem>>;    // gồm cả macdinh (free) và npc
export interface ColorDef { id: string; name: string; price: number; swatch: string }
export const HAIR_COLORS: readonly ColorDef[]; export const EYE_COLORS: readonly ColorDef[];

export interface Look { base: BaseId; hairColor: string; eyeColor: string; items: Partial<Record<Slot, string>> } // items.toc = kiểu tóc
export interface Wardrobe { created: boolean; giftClaimed: boolean; look: Look; owned: string[]; hairColors: string[]; eyeColors: string[]; outfits: (Look|null)[] /* dài 3 */ }

export function defaultLook(base: BaseId): Look;
export function emptyWardrobe(): Wardrobe;                              // created=false
export function owns(w: Wardrobe, itemId: string): boolean;            // món free luôn true
export function equip(look: Look, itemId: string): Look;               // không kiểm sở hữu (dùng để mặc thử); tự tháo món xung đột
export function unequip(look: Look, slot: Slot): Look;                 // tóc không tháo được (về tóc gốc)
export function layersOf(look: Look): string[];                        // id món để vẽ (không có "than"), đã lấp đồ mặc định, theo thứ tự ghép
export function canWearLook(w: Wardrobe, look: Look): boolean;
export type BuyKind = "item"|"hairColor"|"eyeColor";
export type BuyError = "unknown"|"owned"|"money"|"not_for_sale";
export function checkPurchase(w: Wardrobe, money: number, kind: BuyKind, id: string): { ok: true; cost: number } | { ok: false; error: BuyError }; // cost = scaled(price)
export function applyPurchase(w: Wardrobe, kind: BuyKind, id: string): Wardrobe;
export function saveOutfit(w: Wardrobe, index: number): Wardrobe;      // lưu look hiện tại
export function wearOutfit(w: Wardrobe, index: number): Wardrobe;
export function needsCreation(save: unknown): boolean;
export const GIFT_OUTFITS: readonly string[];                          // id món `bo` cho người chơi cũ
export function createCharacter(w: Wardrobe, look: Look, opts: { returning: boolean; gift?: string }): Wardrobe | null; // null nếu không hợp lệ; quà một lần
export function sanitizeLook(raw: unknown): Look;                      // không bao giờ ném lỗi
export function sanitizeWardrobe(raw: unknown): Wardrobe;
export function randomLook(seed: number | string): Look;               // khách; không dùng đồ npc
```

Làm rõ thêm (T16): `fashion.ts` xuất lại mọi thứ của `fashionCatalog.ts`, thêm `getFashionItem(id)` và `OUTFIT_COUNT` (3). Hàm không đổi gì thì trả lại
đúng object cũ. `canWearLook` = false khi chưa tạo nhân vật hoặc `look.base` khác nhân vật của mình (nhân vật gốc chọn một lần). `needsCreation` nhận
giá trị tủ đồ thô (`undefined` với save cũ), không phải cả ShopSave. `createCharacter`: người chơi cũ chưa nhận quà thì bắt buộc có `gift` hợp lệ
(thiếu thì null), quà được mặc luôn; người khác gửi `gift` thì bỏ qua. `look` lúc tạo chỉ chứa món miễn phí hoặc chính món quà.

Lúc tạo nhân vật: chọn 1 trong 4 nhân vật gốc, 1 trong 4 tóc miễn phí, màu tóc và màu mắt bất kỳ (màu đã chọn được tính là đã sở hữu).

## 5. Giá

Hiển thị = `scaled(gốc)` (production x10). Thường: gốc 50-500 (có vài món 50-100 cho người mới). Đẹp: 1000-5000. Hiếm: từ 10000.
Màu tóc/mắt: 50-200.

## 6. Đồ Noel (bổ sung)

Id (ô): `non_noel` Nón Noel (mu, ôm đầu: dùng tóc `flat`); `sung_tuan_loc` Sừng tuần lộc (mu); `tai_che` Tai che lông (mu);
`ao_len_noel` Áo len Noel (ao); `bo_ong_gia_noel` Bộ ông già Noel (bo); `vay_ba_noel` Váy bà Noel (bo); `bo_tuan_loc` Bộ tuần lộc (bo);
`khan_noel` Khăn quàng Noel (co); `bot_long` Bốt lông (giay).

- `FashionItem.event?: "noel" | "tet"`. Món có `event` chỉ bán khi event đó bật; đã mua thì giữ và mặc bình thường.
- `checkPurchase(w, money, kind, id, activeEvents: readonly string[] = [])`: món event mà event không bật thì `not_for_sale`.
- `randomLook(seed)` không dùng món event; `GIFT_OUTFITS` không có món event.
- UI: món event chỉ hiện khi event bật hoặc đã sở hữu.

- Cũng không có mảnh (cố ý): `vong_co` khi nhìn từ sau.

## 7. Đồ Tết (bổ sung)

Id (ô), vẽ trong `tools/clothes_tet.py`:
`ao_dai_gam_vang` Áo dài gấm vàng (bo);
`ao_dai_gam_do` Áo dài gấm đỏ (bo);
`ao_dai_gam_tim` Áo dài gấm tím (bo);
`ao_dai_hoa_mai` Áo dài hoa mai (bo);
`ao_dai_hoa_dao` Áo dài hoa đào (bo);
`ao_tac_do` Áo tấc đỏ (bo);
`ao_tac_lam` Áo tấc lam (bo);
`ao_nhat_binh` Áo Nhật Bình (bo);
`ba_ba_hoa` Áo bà ba hoa đào (bo);
`ba_ba_mai` Áo bà ba hoa mai (bo);
`bo_lan` Bộ múa lân (bo);
`ao_than_tai` Áo Thần Tài (bo);
`hai_gam` Hài gấm đỏ (giay);
`hai_ngoc` Hài gấm xanh ngọc (giay);
`guoc_son` Guốc sơn hoa đào (giay);
`khan_dong_do` Khăn đóng gấm đỏ (mu);
`khan_dong_lam` Khăn đóng gấm lam (mu);
`man_hoa_mai` Mấn hoa mai (mu);
`non_quai_thao` Nón quai thao (mu);
`non_la_mai` Nón lá hoa mai (mu);
`dau_lan` Mũ đầu lân (mu);
`mu_canh_chuon` Mũ cánh chuồn (mu);
`cai_hoa_mai` Cài tóc hoa mai (mu);
`cai_hoa_dao` Cài tóc hoa đào (mu);
`li_xi_deo` Lì xì đeo cổ (co);
`kieng_vang` Kiềng vàng (co);
`khan_lua_dao` Khăn lụa hoa đào (co);
`canh_hoa_dao` Cành hoa đào (lung);
`canh_hoa_mai` Cành hoa mai (lung);
`ba_lo_banh_chung` Ba lô bánh chưng (lung);
`long_den` Lồng đèn đỏ (lung).

- `event: "tet"`, luật như đồ Noel ở mục 6. `non_quai_thao`, `non_la_mai` dùng tóc `deep`; khăn đóng, mấn, mũ đầu lân, mũ cánh chuồn dùng tóc `flat`.
