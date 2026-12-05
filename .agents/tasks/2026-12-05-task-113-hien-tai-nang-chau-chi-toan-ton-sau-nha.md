# Task: Nâng chậu cần nhiều loại sâu khác nhau, hiện ảnh sâu và số lượng

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Mỗi level nâng chậu (I→II, II→III) cần một công thức sâu riêng: loại sâu khác nhau và số lượng khác nhau (không còn chỉ tốn sâu nha đam).
- Hộp xem trước "Nâng chậu" hiện ảnh từng loại sâu cần, tên, số cần và số đang có trong kho; chỉ nâng được khi đủ tất cả. Server kiểm tra và trừ đúng công thức.

## Ý tưởng
- Thêm bảng `FARM_POT_UPGRADE_COST` trong `shared/src/farm.ts` (level đích → danh sách `{ species, count }`), thay `farmUpgradePestSpecies`; server và panel dùng chung.
- `upgrade_pot` trừ cả công thức (thất bại vẫn mất sâu, chậu không tụt cấp); panel vẽ ảnh sâu bằng `farmPestArtUrl` mới trong `farmArt.ts`.
- Cập nhật các test T77/T104 đang giả định "1 sâu cùng loại cây".

## Quyết định đã chốt
- Công thức cố định theo level đích, không phụ thuộc cây đang trồng trên ô:
  - Lên cấp II: 3 Sâu nha đam (`aloe`) + 2 Sâu sen đá nhỏ (`small-succulent`).
  - Lên cấp III: 3 Sâu sen đá Echeveria (`echeveria`) + 2 Sâu xương rồng tròn (`barrel-cactus`) + 1 Sâu kim tiền (`jade-plant`).
- Tỉ lệ thành công giữ nguyên (65% / 35%), vẫn $0. Thất bại: mất toàn bộ sâu của công thức đó.
- Ảnh sâu dùng sprite có sẵn `client/public/assets/farm/pest-*.png`, không vẽ ảnh mới.

## Ngữ cảnh
- `shared/src/farm.ts` ~dòng 104-123: `FARM_POT_UPGRADE_CHANCE`, `farmPotUpgradeChance(toLevel)`, `farmUpgradePestSpecies(cropSpecies, pests)` (chọn sâu của cây đang trồng, hoặc loại đầu tiên trong kho: lý do chỉ tốn sâu nha đam). `getFarmCrop(id)` trả `FarmCropDef` có `pestName`. Kho sâu: `FarmSave.storage.pests: Record<speciesId, number>`, schema client `state.farm.pests` (Map).
- `server/src/shop/Farm.ts` ~dòng 167-188: case `"upgrade_pot"` (kiểm tra ô/chậu/max level, `farmPotUpgradeChance`, trừ 1 sâu, `rng() < chance`). Thông báo lỗi tiếng Việt qua `fail(...)`; thành công `ok(ctx.money, msg)`. Phải validate đủ mọi loại sâu TRƯỚC khi trừ bất cứ gì.
- `client/src/ui/FarmPanel.ts`: `upgradePlan(plot, host)` (~dòng 509) trả `{ level, toLevel, chance, pest, can, title }`, dùng bởi nút `#farm-upgrade` (~dòng 620, `title`/disabled), `openUpgradeDialog` (~533, hiện `this.upgradePestEl.textContent = "Nguyên liệu: 1 ..."`), `confirmUpgrade` (~570, so `snap.pestId`). `upgradeSnap` = `{ plot, level, pestId }` → đổi sang đóng băng theo `level` (công thức suy ra từ level). Dialog dựng ở constructor ~dòng 349-405 (`upgradePestEl` là `<p class="farm-upgrade-cost">`); thay bằng một khối danh sách (ví dụ `<div id="farm-upgrade-costs">` gồm các `.farm-upgrade-ingredient[data-species]` với `<img>`, tên, `có/cần`). CSS cạnh `.farm-upgrade-*` trong `client/src/style.css` ~dòng 1166-1275 (có media nhỏ cho điện thoại).
- `client/src/scenes/farmArt.ts`: `farmPestArtKey(species)` (aloe → `pest-yellow-bee`, small-succulent → `pest-pink-butterfly`, echeveria → `pest-striped-wasp`, barrel-cactus → `pest-red-ladybug`, jade-plant → `pest-green-beetle`; 5 ảnh khác nhau), `FARM_ART_DIR`, mẫu URL `farmPotArtUrl`. Thêm `farmPestArtUrl(species) => \`${FARM_ART_DIR}/${farmPestArtKey(species)}.png\``.
- Test hiện có phải sửa trong `tests/farm.spec.ts`: T77 (~dòng 440-525: có 1 sâu echeveria, kỳ vọng "1 Sâu sen đá Echeveria", sau Xác nhận sâu về 0) và T104 T2 (~dòng 2960-3015: kho 1 sâu aloe, mở dialog "Ô 2 · Chậu I", Hủy). Helper: `emptyFarmSave(base)`, `writeShopSave(user, { version: 1, money, decorations: [], farm })`, `joinAsHost`, `snap(page)` (`farm.pests`, `farm.plots[i].potLevel`, `me.money`), `countOf(map, id)`, `send(page, "farm_action", {...})`, `FARM_POT_MAX_LEVEL`. Cấp kho sâu bằng `farm.storage.pests = { ... }` trước khi vào phòng. Sau Xác nhận kết quả ngẫu nhiên (lên cấp hoặc thất bại): chỉ assert kho sâu đã trừ đúng công thức, không assert level.
- Docs phải sửa: `README.md` dòng ~200-208 (đoạn "nâng chậu ... 1 sâu cùng loại cây"), kiểm tra `AGENTS.md` (nhắc `FARM_POT_UPGRADE_COST` trong Codebase Map/farm.ts nếu hợp).

## Plan
- [x] 1. [vừa] `shared/src/farm.ts` → thêm `FARM_POT_UPGRADE_COST: Readonly<Record<number, readonly { species: string; count: number }[]>>` (theo công thức ở Quyết định) và `farmPotUpgradeCost(toLevel)` (undefined nếu không có bước); xoá `farmUpgradePestSpecies`; sửa chú thích `FARM_POT_UPGRADE_CHANCE`. Cập nhật import ở nơi dùng (bước 2, 3). Chạy `npm run typecheck` sau bước 3.
- [x] 2. [vừa] `server/src/shop/Farm.ts` → case `"upgrade_pot"`: lấy `farmPotUpgradeCost(plot.pot.level + 1)`; thiếu loại nào thì `fail("Chưa đủ sâu để nâng chậu: cần ...")` (liệt kê đủ/thiếu bằng tiếng Việt); đủ thì trừ toàn bộ rồi roll như cũ; thông báo thất bại ghi "mất các sâu đã dùng".
- [x] 3. [vừa] `client/src/scenes/farmArt.ts` → thêm `farmPestArtUrl`; `client/src/ui/FarmPanel.ts` + `client/src/style.css` → `upgradePlan` trả danh sách `{ crop, need, have }` + `can` chỉ khi đủ hết; dialog hiện từng loại với ảnh, tên, số cần và `có/cần` (đánh dấu thiếu); `upgradeSnap`/`confirmUpgrade` so level thay vì `pestId`; `title` của `#farm-upgrade` liệt kê công thức. Khi xong, ghi dòng `Selectors:` vào "Trạng thái hiện tại" (selector thật của khối nguyên liệu).
- [x] 4. [vừa] `tests/farm.spec.ts` → sửa T77 và T104 T2 cho công thức mới và viết các test case bên dưới (đọc dòng `Selectors:` trong "Trạng thái hiện tại"). Chạy: `npm run typecheck` rồi `npx playwright test tests/farm.spec.ts -g "T77|T104 T2|T113"`.
- [x] 5. [dễ] `README.md` (đoạn nâng chậu) và `AGENTS.md` nếu cần → mô tả công thức sâu theo level; ghi "Docs checked" vào Trạng thái hiện tại.

## Test cases
- [x] T1. Công thức hiện đúng trong hộp nâng chậu — tests/farm.spec.ts (tên chứa "T113 T1")
  - Setup: 1 phiên host, `emptyFarmSave`, ô 0 sở hữu, `pot.level = 1`; kho sâu: aloe 3, small-succulent 2; tiền 200.
  - Steps: vào vườn, tab Cửa hàng, bấm `#farm-upgrade`.
  - Assert: popup hiện 2 dòng nguyên liệu (3 Sâu nha đam, 2 Sâu sen đá nhỏ), mỗi dòng có `<img>` tải được (src `pest-yellow-bee.png` / `pest-pink-butterfly.png`, `naturalWidth > 0`) và số `3/3`, `2/2`; "Tiền cần: $0" và "65%" còn hiện.
- [x] T2. Thiếu sâu thì không nâng; đủ thì trừ đúng công thức — tests/farm.spec.ts ("T113 T2")
  - Setup: ô 0 chậu cấp 1; kho: aloe 3, small-succulent 1 (thiếu 1).
  - Steps: 1. mở tab Cửa hàng, kiểm tra `#farm-upgrade` disabled; 2. `send(page, "farm_action", { action: "upgrade_pot", plot: 0 })` trực tiếp. Rồi dùng `writeShopSave` mới với đủ sâu (aloe 4, small-succulent 2) cho phiên khác/lần vào lại, bấm `#farm-upgrade` → `#farm-upgrade-confirm`.
  - Assert: bước 1-2 kho và cấp chậu không đổi, `#farm-msg` báo thiếu sâu; sau Xác nhận: aloe còn 1, small-succulent còn 0 (dù lên cấp hay thất bại), `me.money` không đổi.
- [x] T3. Cấp II→III cần công thức khác — tests/farm.spec.ts ("T113 T3")
  - Setup: ô 0 chậu cấp 2; kho: echeveria 3, barrel-cactus 2, jade-plant 1, aloe 5.
  - Steps: mở `#farm-upgrade`.
  - Assert: popup liệt kê đúng 3 loại (echeveria 3, barrel-cactus 2, jade-plant 1), không có aloe; "35%"; sau Xác nhận 3 loại đó về 0, aloe vẫn 5.

## Trạng thái hiện tại
Bước 5 xong: README.md (đoạn nâng chậu) mô tả công thức theo level, nút disabled khi thiếu, 65% / 35%; AGENTS.md (Codebase Map, shared/src/farm.ts) nhắc `FARM_POT_UPGRADE_COST` và `farmPotUpgradeCost`. Docs checked: đã cập nhật README và AGENTS.md. `npm run typecheck` PASS. Bước này không nêu spec Playwright nên không chạy test.
Bước 4 xong: T77 (trong test "T1: one pot, two species...") và T104 T2 sửa sang công thức mới: kho khởi đầu của T1 seed aloe 3 + small-succulent 2 (save có farm từ `emptyFarmSave`), sau Xác nhận aloe và small-succulent về 0, echeveria còn 1; T104 T2 seed aloe 3 + small-succulent 2. Thêm 3 test `T113 T1`, `T113 T2` (phiên thứ hai dùng context và username riêng), `T113 T3` trong tests/farm.spec.ts. `npm run typecheck` PASS. `npx playwright test tests/farm.spec.ts -g "T77|T104 T2|T113"`: 4/4 PASS (T104 T2, T113 T1, T2, T3).
Đã xử lý: lệnh plan `-g "T77|..."` không khớp test T77 vì T77 là một đoạn trong test có tên "T1: one pot, two species..." (không có chữ "T77" trong tên), nên phần upgrade của T1 đã sửa KHÔNG được chạy. Cần chạy `npx playwright test tests/farm.spec.ts -g "T1: one pot"` để kiểm chứng.
Selectors: không đổi selector ở bước này (chỉ viết test trên selector của bước 3).
Bước 3 xong: `farmPestArtUrl` (farmArt.ts); FarmPanel `upgradePlan` trả `ingredients` `{ crop, species, need, have }`, `can` chỉ khi đủ hết; dialog dựng từng dòng nguyên liệu; `upgradeSnap` chỉ giữ `plot` + `level`; `title` của `#farm-upgrade` liệt kê công thức. `npm run typecheck` PASS (server + client). Bước 3 không nêu spec Playwright nên không chạy test (test ở bước 4).
Selectors: #farm-upgrade (nút), #farm-upgrade-popup, #farm-upgrade-costs, .farm-upgrade-ingredient[data-species] (có thêm class `missing` khi thiếu) chứa img.farm-upgrade-ingredient-img (src `assets/farm/pest-*.png`), .farm-upgrade-ingredient-name ("3 Sâu nha đam"), .farm-upgrade-ingredient-count ("có/cần", vd "3/3"), #farm-upgrade-confirm, #farm-upgrade-cancel, #farm-msg (client/src/ui/FarmPanel.ts, client/src/style.css)
Lưu ý: bước 1-2 không chạy được typecheck client đầy đủ (client còn import hàm đã xoá) nên typecheck toàn bộ chỉ PASS sau bước 3, đúng ghi chú của plan.
Bước 2 xong: case `upgrade_pot` trong server/src/shop/Farm.ts validate đủ công thức rồi mới trừ, thất bại vẫn mất sâu. Server typecheck PASS (client còn lỗi chờ bước 3).
Bước 1 xong: `FARM_POT_UPGRADE_COST`, `farmPotUpgradeCost` thêm vào shared/src/farm.ts, đã xoá `farmUpgradePestSpecies`. Server typecheck PASS; client typecheck còn lỗi import `farmUpgradePestSpecies` trong FarmPanel (đúng plan: sửa ở bước 3).

## Test status
- Lần chạy cuối: `npx playwright test tests/farm.spec.ts -g "T77|T104 T2|T113"` (4 passed)
- Kết quả từng test:
  - T1 (T113 T1): PASS
  - T2 (T113 T2): PASS
  - T3 (T113 T3): PASS
  - T104 T2 (đã sửa theo công thức mới): PASS
  - T77 (đoạn upgrade trong test "T1: one pot, two species"): PASS (Tech Lead chạy `-g "T1: one pot|T104 T2|T113"`: 5/5 PASS)
- Fail chi tiết: không có

## Verify
- Chạy `npx playwright test tests/farm.spec.ts -g "T1: one pot|T104 T2|T113"`: 5/5 PASS; `npm run typecheck` PASS.
- T1 (hộp nâng chậu hiện 3 Sâu nha đam 3/3 và 2 Sâu sen đá nhỏ 2/2, ảnh sâu tải được, $0, 65%): PASS. Ảnh: .agents/screenshots/task-113-upgrade-recipe.png
- T2 (thiếu sâu: nút disabled + server từ chối; đủ thì trừ đúng công thức): PASS
- T3 (II→III công thức riêng, không đụng sâu nha đam, 35%): PASS
- Đọc diff: server validate đủ mọi loại trước khi trừ; docs (README, AGENTS.md) đã cập nhật.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
