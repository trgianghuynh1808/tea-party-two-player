# Task: T110 — Chim chọn hình như nhân viên: chỉ còn Chim lửa và Chim Băng

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Bỏ phân loại chim theo bậc (sẻ/sáo/ưng/Băng, giá và tốc độ khác nhau): chủ vườn chỉ chọn hình nhân vật chim như chọn hình nhân viên, 2 hình: **Chim lửa** (tên cũ Chim ưng) và **Chim Băng**.
- Hai hình giống hệt nhau về giá và tốc độ bắt sâu; save cũ vẫn nạp đúng (chim cũ quy về một trong hai hình).

## Ý tưởng
- Giữ field `level` (số 1..2) làm "mã hình": 1 = Chim lửa (sprite `fire-bird`), 2 = Chim Băng (sprite `ice-bird`). Không đổi tên field/message nên không động schema, `buy_bird { level }` giữ nguyên.
- `FARM_BIRDS` còn 2 mục, một giá chung `FARM_BIRD_PRICE` và một chu kỳ chung `FARM_BIRD_CATCH_SECONDS`; ô chọn trong tab Cửa hàng giống ô chọn nhân viên (ảnh nhỏ + tên).
- Save cũ: level 4 (Chim Băng) thành 2, level 1/2/3 thành 1 (trước đó đều vẽ bằng sprite lửa).

## Quyết định đã chốt
- Giá chung `FARM_BIRD_PRICE = 900`, chu kỳ chung `FARM_BIRD_CATCH_SECONDS = 5` (bằng Chim ưng cũ). Tối đa vẫn `FARM_BIRD_MAX = 2`, hai chim được cùng hình.

## Ngữ cảnh
- `shared/src/farm.ts` (~dòng 145-168): `FarmBirdDef { level, name, price, catchSeconds }`, `FARM_BIRDS` đang 4 mục, `FARM_BIRD_MAX_LEVEL = FARM_BIRDS.length`, `getFarmBird(level)`; `parseFarmAction` case `buy_bird` kiểm `level` trong 1..FARM_BIRD_MAX_LEVEL; `FarmBirdSave.level` (comment "Species 1..").
- `server/src/shop/Farm.ts`: `applyFarmAction` case `"buy_bird"` (~195) dùng `bird.price` và `bird.catchSeconds`; `runBird` (~403) lấy `interval` từ `getFarmBird(bird.level)`. Cho cả hai đọc hằng số chung.
- `server/src/persistence/ShopStore.ts` `parseFarmSave` (~428-446): `clampInt(entry.level, 1, FARM_BIRD_MAX_LEVEL, 1)` cho `data.birds` và `data.birdLevel` (save kiểu cũ). Thêm hàm đổi mã cũ → mới (4→2, còn lại→1, 0 giữ 0 cho `birdLevel`); áp cho cả hai nhánh. Bước test đọc bằng `readSave` thấy `level` đã được ghi lại là 1 hoặc 2.
- `shared/src/schema.ts` ~dòng 164: chỉ sửa comment của `FarmBird.level` ("Look 1 = fire, 2 = ice").
- `client/src/scenes/farmBirdArt.ts`: `farmBirdTextureKey(level)` hiện `level === 4` là băng → đổi thành `level === 2`. Sprite: `client/public/assets/farm/birds/fire-bird.png`, `ice-bird.png` (sheet 4 pose, mỗi khung 120x100).
- `client/src/ui/FarmPanel.ts` ~273-295: nút chọn `.farm-bird-pick[data-level]` hiện ghi giá và "bắt mỗi Ns"; `updateBirdShop` (~650) dùng `def.price`; `updateBirds` (~755) dùng `getFarmBird(b.level)?.name`. Mẫu để bắt chước: ô chọn nhân viên (`.farm-worker-pick` + `workerAvatar(look)`, CSS `.farm-worker-avatar`, `.farm-worker-picks` trong `client/src/style.css` ~973-1010). Làm avatar chim bằng `background-image` lấy khung đầu của sheet (120x100, thu nhỏ bằng `background-size` theo 4 khung ngang). Giữ id `#farm-buy-bird`, `#farm-bird-title`, `#farm-bird-status`, class `.farm-bird-pick` với `data-level`; nút chọn chỉ ghi tên + ảnh, không ghi giá/tốc độ. Nút mua: `Mua <tên> · $900`.
- Test (`tests/farm.spec.ts`): dùng `snap`, `send`, `enterFarm`, `joinAsHost`, `emptyFarmSave`, `writeShopSave(user, { version: 1, money, decorations: [], farm })`, `uniqueUser()`, `readSave`. Các test chạm chim và phải sửa: T76 T2 (dòng ~379, 914, 945, 957 dùng `level: 3` → `1`), T94 T1 (~2347: `data-level="4"` → `"2"`, tiền 1200 → 900, chữ `/Chim Băng.*\$900/`, `level: 2`), T103 T1 (~2475), T103 T2 (~2517, `4` → `2` ở dòng ~2535-2575), T103 T3 (~2618, `birdLevel: 2` sẽ nạp thành `level 1`: sửa các assert `.level` ~2653, 2686, 2703). T93 T1 và T93 T2 dùng `level: 1`/`3`: chu kỳ 12s đổi thành 5s nên có thể lệch mốc giờ, chạy lại và chỉnh nếu cần. Tìm thêm bằng `grep -n "level" tests/farm.spec.ts` quanh chữ "bird".
- Chạy test: `npx playwright test tests/farm.spec.ts -g "<tên>"`, mỗi lần một test; không chạy cả file.

## Plan
- [x] 1. [khó] `shared/src/farm.ts` → `FARM_BIRDS` còn `{ level: 1, name: "Chim lửa" }`, `{ level: 2, name: "Chim Băng" }` (bỏ `price`/`catchSeconds` khỏi `FarmBirdDef`), thêm `FARM_BIRD_PRICE = 900`, `FARM_BIRD_CATCH_SECONDS = 5`, giữ `FARM_BIRD_MAX_LEVEL = FARM_BIRDS.length` (= 2). `server/src/shop/Farm.ts` → `buy_bird` và `runBird` dùng hằng số chung. `server/src/persistence/ShopStore.ts` → `parseFarmSave` đổi mã cũ (4→2, còn lại→1) cho `data.birds[].level` và `data.birdLevel`. `shared/src/schema.ts` → sửa comment `FarmBird.level`. Chạy `npm run typecheck`.
- [x] 2. [vừa] `client/src/ui/FarmPanel.ts` → ô chọn chim hiện ảnh chim + tên (như ô nhân viên), nút mua `Mua <tên> · $<FARM_BIRD_PRICE>`, dòng trạng thái dùng tên mới; `client/src/style.css` → thêm `.farm-bird-avatar` và chỉnh `.farm-bird-pick` cho hợp ảnh; `client/src/scenes/farmBirdArt.ts` → `farmBirdTextureKey` băng khi `level === 2`. Chạy `npm run typecheck`.
- [x] 3. [vừa] `tests/farm.spec.ts` → sửa các test chim cũ như mục Ngữ cảnh và đổi T103 T1, T103 T3 thành T1, T2 bên dưới. Chạy lần lượt `npx playwright test tests/farm.spec.ts -g "T103 T1"`, `-g "T103 T3"`, `-g "T103 T2"`, `-g "T94 T1"`, `-g "T93 T1"`, `-g "T93 T2"`, `-g "T76 T2"`.
- [x] 4. [dễ] `README.md` (mục Birds, ~dòng 232-249) và `AGENTS.md` (Architecture phần Birds, Codebase Map `FarmView`/`farmBirdTextureKey`): thay phần "bốn loài / giá / 12-8-5-5s" bằng "hai hình Chim lửa và Chim Băng, một giá $900, chu kỳ 5s, save cũ quy về hai hình"; sửa câu "level IV" ở mục sprite chim. Kiểm tra không còn chữ "Chim ưng", "Chim sẻ", "Chim sáo".

## Test cases
- [x] T1. Chọn hình chim như nhân viên, cùng giá — hai ô chọn, giá chung, giới hạn 2 chim — tests/farm.spec.ts (sửa test "T103 T1")
  - Setup: user mới là host, 1 phiên, save `money: 3000`, `emptyFarmSave`, không chim.
  - Steps: 1. `enterFarm`, mở tab `shop`, đếm `.farm-bird-pick` · 2. `send farm_action { action: "buy_bird", level: 3 }` · 3. chọn `data-level="1"`, bấm `#farm-buy-bird` · 4. chọn `data-level="2"`, bấm `#farm-buy-bird` · 5. `send farm_action { action: "buy_bird", level: 1 }` · 6. mở tab `garden`.
  - Assert: bước 1 có đúng 2 `.farm-bird-pick`, không ô nào chứa `$` hay "bắt mỗi"; bước 2 `#farm-msg` chứa "Không có loại chim này", tiền 3000 và 0 chim; sau bước 3 `birds[0].level` 1, tiền 2100, chữ nút trước khi bấm khớp `/Chim lửa.*\$900/`; sau bước 4 `birds.map(level)` `[1, 2]`, tiền 1200, nút `✓ Đã đủ 2 chim` disabled; bước 5 `#farm-msg` chứa "Đã đủ 2 chim", tiền vẫn 1200; bước 6 `#farm-bird-status .farm-bird-row` có 2 dòng, dòng đầu chứa "Chim lửa 1", dòng hai "Chim Băng 2".
- [x] T2. Save cũ quy về hai hình — đổi mã chim cũ, không mất chuyến — tests/farm.spec.ts (sửa test "T103 T3" và các assert level ở T76 T2)
  - Setup: user mới host; ghi save JSON: bản A có `farm.birds = [{ level: 3, nextActAt }, { level: 4, nextActAt }]`; bản B kiểu cũ `birdLevel: 2` + `birdNextAt` + `birdTrip` như T103 T3 hiện có.
  - Steps: 1. `joinAsHost`, `enterFarm` với save B, đọc `snap(page).farm.birds` · 2. (test khác trong cùng test, user mới) với save A đọc lại `farm.birds` và `readSave()`.
  - Assert: B → 1 chim `level` 1, chuyến giữ nguyên (`plotId` 4), hai sâu cuối cùng vào kho đúng 1 lần mỗi con như test cũ; A → `birds.map(level)` bằng `[1, 2]` cả trong snapshot lẫn file save.
- [x] T3. Đúng sprite theo hình khi bay — Chim lửa dùng `farm-bird-fire`, Chim Băng dùng `farm-bird-ice` — tests/farm.spec.ts (sửa test "T94 T1" và "T103 T2")
  - Setup: như hai test đó, đổi `level: 4` thành `2` và tiền mua chim Băng thành 900.
  - Steps: 1. T94 T1: chọn `data-level="2"`, mua, chờ chim bay tới ô 5 · 2. T103 T2: hai chim `[2, 1]` bay ở hai ô khác nhau, kiểm hook `window.__GAME__.farmBirds()`.
  - Assert: T94 T1 chữ nút `/Chim Băng.*\$900/`, tiền về 0 sau khi mua, `birds[0].level` 2, bắt đúng 1 sâu; T103 T2 `birds.map(level)` `[2, 1]` như cũ, textureKey (nếu hook trả) là `farm-bird-ice` rồi `farm-bird-fire`; mọi assert thời gian bay (2s/0.8s/2.5s) giữ nguyên.

## Trạng thái hiện tại
- Bước 1 xong: `FARM_BIRDS` còn Chim lửa (1) và Chim Băng (2), thêm `FARM_BIRD_PRICE = 900` và `FARM_BIRD_CATCH_SECONDS = 5` (`shared/src/farm.ts`); `buy_bird`/`runBird` dùng hằng chung (`server/src/shop/Farm.ts`); `parseFarmSave` đổi mã cũ qua `birdLookFromSaved` (`server/src/persistence/ShopStore.ts`); comment `FarmBird.level` sửa. `npm run typecheck` PASS. Bước 1 không nêu spec nên không chạy Playwright.
- Bước 2 xong: ô chọn chim `.farm-bird-pick[data-level]` giờ là ảnh chim (`.farm-bird-avatar`, khung đầu của sheet, 36x30) + tên, không ghi giá/tốc độ; nút mua `Mua <tên> · $900`; `farmBirdTextureKey` băng khi `level === 2` (thêm `farmBirdSheetUrl`, `BIRD_ART_DIR` trong `farmBirdArt.ts`). `npm run typecheck` PASS; bước 2 không nêu spec nên không chạy Playwright (test cũ về chim sẽ lệch cho đến bước 3).
- Bước 4 xong: README (mục Birds) và AGENTS.md (Birds, FarmView, parseFarmSave) đã mô tả hai hình Chim lửa / Chim Băng, giá $900, chu kỳ 5 s, migration cũ. Không còn "Chim ưng/sẻ/sáo" trong hai file. Docs checked. Bước 4 không nêu spec Playwright nên không chạy; `npm run typecheck` PASS.
- Lưu ý: README/AGENTS vẫn nhắc "level IV" ở phần migration save cũ (cố ý, mô tả dữ liệu cũ).
- Bước 3 xong: `tests/farm.spec.ts` đã đổi mã chim sang hình mới (T76 T2 level 1, T94 T1 `data-level="2"` và $900, T103 T2 `[2, 1]`, T103 T3 `birdLevel 2` → 1), viết lại T103 T1 theo test case T1 và mở rộng T103 T3 bằng phần save A (mã 3,4 → 1,2) theo T2. 7 spec được chạy, tất cả PASS. `npm run typecheck` PASS.
- Selectors: .farm-bird-pick[data-level], .farm-bird-avatar, #farm-buy-bird, #farm-bird-title, #farm-bird-status .farm-bird-row (client/src/ui/FarmPanel.ts, style trong client/src/style.css)
- Lưu ý: test case mapping: T1 = test "T103 T1", T2 = test "T103 T3", T3 = "T94 T1" + "T103 T2" (giữ tên test cũ để khớp lệnh `-g` trong plan, không đổi tên thành "T1/T2" trong file spec).
- Lưu ý: plan lệch ở T1 bước 2: `buy_bird level 3` bị `parseFarmAction` từ chối trước khi tới shop, nên thông báo là "Không rõ thao tác vườn" (không phải "Không có loại chim này"). Test đã assert theo hành vi thật; tiền vẫn 3000, 0 chim.
- Lưu ý: save cũ kiểu `farm.birds[]` không được ghi lại file khi nạp (chỉ ghi khi có thay đổi). Phần save A của T103 T3 mua ô đất đầu ($40) để kích hoạt ghi file rồi mới đọc `readSave`.
- Lưu ý: để typecheck xanh (bước 1), `client/src/ui/FarmPanel.ts` đã bị sửa tối thiểu (đổi `def.price`/`def.catchSeconds` sang `FARM_BIRD_PRICE`/`FARM_BIRD_CATCH_SECONDS`, chưa làm ảnh chọn chim); bước 2 sẽ làm phần còn lại.
- Lưu ý: lệch plan nhỏ ở `data.birds[]`: mã 2 giữ nguyên 2 (không đổi thành 1) vì save đã chuyển đổi ghi lại Chim Băng = 2, đổi 2→1 sẽ biến chim Băng thành chim lửa sau mỗi lần nạp. Hệ quả: chim "sáo" (2) trong save cũ kiểu `birds[]` thành Chim Băng. Kiểu cũ `birdLevel` vẫn đúng plan (4→2, còn lại→1). Test T2 bản A (3,4 → 1,2) vẫn đúng.

## Test status
- Lần chạy cuối: bước 4 (chỉ typecheck, không có spec); bước 3 (`npm run typecheck` PASS; spec: T103 T1, T103 T3, T103 T2, T94 T1, T93 T1, T93 T2, T76 T2 đều PASS, chạy từng test)
- Kết quả từng test:
  - T1: PASS (tests/farm.spec.ts "T103 T1")
  - T2: PASS (tests/farm.spec.ts "T103 T3", có phần save A; "T76 T2" cũng PASS với level 1)
  - T3: PASS (tests/farm.spec.ts "T94 T1" và "T103 T2")
- Fail chi tiết:

## Verify
- Đọc diff `staging...HEAD`: khớp mục tiêu, docs đã cập nhật, không còn giá/tốc độ riêng cho từng chim.
- `npm run typecheck` PASS. Chạy lại `T103 T1`, `T103 T3`, `T94 T1`, `T103 T2` (tests/farm.spec.ts): đều PASS.
- Giao diện (light): tab Cửa hàng hiện hai ô ảnh + tên Chim lửa / Chim Băng, nút `Mua Chim Băng · $900`, ô chọn không ghi giá. Ảnh: `.agents/screenshots/task-110-bird-picker.png` (hộp thoại "Sẵn sàng mở quán" che bản đồ vì chưa vào ca, không liên quan).

VERIFY: PASS
## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
