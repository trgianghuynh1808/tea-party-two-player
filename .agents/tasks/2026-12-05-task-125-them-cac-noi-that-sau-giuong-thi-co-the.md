# Task: T125 · Thêm 15 món nội thất (bộ kem + xanh nhạt), giường có thể ngồi

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Thêm 15 món trong ảnh người dùng gửi vào catalog trang trí: giường, tủ quần áo, kệ sách, tủ ngăn kéo, tủ đầu giường, sofa, ghế bành, bàn trà, thảm sọc, bàn ăn, ghế, cây treo mũ, chậu lưỡi hổ, tranh thuyền buồm, khung ảnh nhỏ; mua/đặt/bán/xây (build mode) như các món hiện có.
- Giường mới người chơi có thể ngồi lên (Space/nút hành động gần giường để ngồi, đứng dậy như ghế).

## Ý tưởng
- Cắt 15 sprite từ ảnh nguồn (nền trắng) bằng tool Python mới (mẫu `cut_seating.py`), ghi vào `client/public/assets/decor/furniture/`.
- Thêm 15 dòng `decor(...)` vào `shared/src/decor.ts`; giường dùng `role: "seat"` kèm cờ mới `playerOnly` để khách NPC không chọn giường làm chỗ ngồi (sửa `seatTableMap`).
- Thêm 3 test: catalog + ảnh, ngồi lên giường trong game, khách không ngồi giường.

## Quyết định đã chốt
- "Giường có thể ngồi" = giường mới có `role: "seat"` (người chơi ngồi như ghế, không nằm). Giường cũ giữ `role: "bed"` (nằm), không đổi.
- Giường chỉ dành cho người chơi: cờ `playerOnly` làm `seatTableMap` bỏ qua nó, nên khách trong ca không ngồi giường.
- Một ảnh, không xoay (`rotation` "none") cho cả 15 món. Bàn ăn `role: "table"` (phục vụ được), bàn trà là đồ trang trí thường. Ghế, sofa, ghế bành `role: "seat"`.

## Ngữ cảnh
- Ảnh người dùng: `.agents/attachments/T125/req-1.jpg` (896x1200, JPEG, nền trắng, pixel-art phóng to, bộ đồ nội thất màu kem/gỗ nhạt + xanh nhạt). Dev phải COPY vào `client/assets-src/sheets/cream-set-t125.jpg` (thư mục đính kèm bị xoá khi ship) rồi cắt từ bản copy.
- Bố cục (hộp left, top, right, bottom đo bằng tách vùng khác nền trắng; mỗi món đứng riêng trên nền trắng):
  - Hàng 1: `bed` giường đơn chăn xanh (61,41,225,379) · `wardrobe` tủ một cánh (251,60,389,326) · `bookshelf` kệ sách (412,130,572,325) · `dresser` tủ ngăn kéo có chậu cây trên mặt (591,127,739,326) · `nightstand` tủ đầu giường có khung ảnh (757,173,862,317).
  - Hàng 2: `sofa` sofa kem hai gối (51,397,414,600) · `armchair` ghế bành kem (450,397,638,600).
  - Hàng 3: `coffee_table` bàn trà có bình xanh (141,625,320,767) · `rug` thảm sọc xám/trắng có tua (471,625,786,782).
  - Hàng 4: `dining_table` bàn gỗ (52,850,299,1082) · `chair` ghế gỗ lưng thang (334,851,447,1074) · `coat_rack` cây treo mũ + áo (474,829,582,1118) · `plant` chậu lưỡi hổ chậu xám (607,915,685,1113) · `painting` tranh thuyền buồm khung gỗ (690,842,858,968) · `photo_frame` khung ảnh nhỏ (729,1021,806,1109).
  - Chú ý: `plant` và `painting` chạm nhau khi gộp vùng, nên dùng hộp tay như trên (cộng lề 3-4 px). Kiểm từng PNG: góc trong suốt, không dính mảnh món bên cạnh.
- Tool mới `client/assets-src/tools/cut_cream_set.py`: copy hàm `cut` (loại nền trắng nối với viền hộp, giữ blob lớn nhất) và `resize` (phóng nguyên số lần NEAREST rồi LANCZOS về chiều cao đích) từ `cut_seating.py`; CUTS = {tên: (hộp, chiều cao đích)} với chiều cao đích = 2 × imageHeight bên dưới; sau resize đặt alpha < 32 thành 0 như `cut_seating.py`. Cần Pillow, NumPy, SciPy (python3 hệ thống hoặc `.venv-art`). Ghi `client/public/assets/decor/furniture/cream_<tên>.png` (thảm: `rug_grey_stripe.png`, cao 120 px, rộng theo tỉ lệ ~ 240x120).
- `shared/src/decor.ts`: chữ ký `decor(kind, label, price, image, width, height, imageHeight, color?)` với `image` dưới `assets/decor/` (vd `"furniture/cream_bed"`); `rug(kind, label, price, image, color, width, height)` (thảm lấp đầy footprint); `wallArt(kind, label, price, image, width, height, color)` (`image` có dấu `/` thì dùng nguyên dưới `assets/decor/`); `table(def)` thêm `role: "table"`. Bộ giá trị gợi ý (≈ 0.24 px/px ảnh nguồn, tranh/khung ×0.4; chỉnh nếu nhìn lệch trong game), tên kind KHÔNG dùng lại các kind trong danh sách đã xoá của `tests/decor-catalog.spec.ts` (`REMOVED_ITEMS`, vd `coat_stand`):
  - bedroom: `cream_bed` "Giường đơn chăn xanh" 140 fp 40x52 ih 81 (`role: "seat"`, `playerOnly: true`) · `cream_wardrobe` "Tủ quần áo kem" 130 fp 34x22 ih 64 · `cream_bookshelf` "Kệ sách kem" 110 fp 36x20 ih 47 · `cream_dresser` "Tủ ngăn kéo kem" 110 fp 36x22 ih 48 · `cream_nightstand` "Tủ đầu giường kem" 70 fp 26x20 ih 35.
  - living: `cream_sofa` "Sofa kem gối xanh" 170 fp 86x28 ih 49 (seat) · `cream_armchair` "Ghế bành kem" 90 fp 44x26 ih 49 (seat) · `cream_coffee_table` "Bàn trà gỗ" 80 fp 42x24 ih 34 · `cream_coat_rack` "Cây treo mũ" 60 fp 22x14 ih 69.
  - seating: `cream_dining_table` "Bàn ăn gỗ sáng" 100 fp 58x30 ih 56 (`table(...)`) · `cream_chair` "Ghế gỗ lưng thang" 40 fp 26x20 ih 54 (seat).
  - rugs: `rug_grey_stripe` "Thảm sọc xám" 90 màu 0xc9ccd0 footprint 120x60.
  - plants: `plant_snake_grey` "Lưỡi hổ chậu xám" 70 fp 20x16 ih 48.
  - art: `art_sailboat` "Tranh thuyền buồm" 70 wallArt 65x50 · `photo_frame_sky` "Khung ảnh nhỏ" 25 wallArt 31x35.
- `DecorationDef` (`shared/src/decor.ts` ~dòng 48, cạnh `role`): thêm `/** Seat only players use: customers never pick it (seatTableMap skips it). */ playerOnly?: boolean;`.
- `shared/src/seating.ts` `seatTableMap` (dòng 47): trong vòng lặp, bỏ qua món có `getDecorationDef(d.kind)?.playerOnly`. Chỗ ngồi của người chơi dùng `seatSpots`/`shopSeatSpot` trong `shared/src/index.ts` (chỉ xét `role === "seat"`), nên giường mới tự ngồi được; ngồi ở mép dưới footprint (`sit.y = bottom - 10`) và bị khoá trong ca (`isPlayerSeatEnabled`). Không cần sửa server/client; khi làm xong hãy mở game kiểm người ngồi trên giường vẽ ổn (ShopScene vẽ người ngồi ở ~dòng 1426).
- Build mode tự lấy mọi món `layer === "object"` (không sửa `BuildController`); thảm và tranh treo là decorate-only. `customDecor.ts` không cần đổi (không đọc `playerOnly`).
- Test facts: `tests/decor-catalog.spec.ts` có test thuần Node (không cần trình duyệt/server), đã có `decodePng(file)` trả `{ width, height, alphaAt(x,y) }`, `getDecorationDef`, `DECORATION_CATALOG`, `DECORATION_CATEGORIES`; mẫu: "T32 T1/T2". Test "T32 T1" kiểm tên kind không trùng toàn catalog. `tests/sit-chair.spec.ts` có sẵn `joinAsHost`, `setMoney` (admin API, `ADMIN_TOKEN=test-admin-token`), `decorSpot(kind, others, rotation, ignoreId, avoid, venue)`, `placeChair(page)` (cố định `chair_pink`), `warpNextToSeat(page, at)`, `me(page)` (`seatId`), `send(page, type, payload)`; mẫu "T1: sitting on a chair..." (dòng ~193). Playwright không import được module TS của server; nhưng import `@boba/shared` thì được (đã dùng ở đầu cả hai spec). Server e2e có `DEBUG_WARP=1`.
- Docs: `AGENTS.md` dòng `client/assets-src/` liệt kê tool cắt ảnh → thêm `cut_cream_set.py`; mục `shared/src/` nhắc `seating.ts`/`decor.ts` → thêm cờ `playerOnly` (một câu) ở Architecture/Codebase Map nếu có chỗ nói về `role`. README không có danh sách món (không cần sửa trừ khi có).

## Plan
- [x] 1. [vừa] `client/assets-src/tools/cut_cream_set.py` → copy `.agents/attachments/T125/req-1.jpg` vào `client/assets-src/sheets/cream-set-t125.jpg`, tạo tool theo Ngữ cảnh, chạy để ra 15 PNG trong `client/public/assets/decor/furniture/` (`cream_*`, `rug_grey_stripe`, `plant_snake_grey`, `art_sailboat`, `photo_frame_sky`). Mở từng PNG kiểm tra: góc trong suốt, không dính mảnh món bên cạnh, cây treo mũ còn nguyên mũ/áo.
- [x] 2. [khó] `shared/src/decor.ts` + `shared/src/seating.ts` → thêm `playerOnly?: boolean` vào `DecorationDef`, thêm 15 dòng `decor/rug/wallArt(...)` vào đúng nhóm như Ngữ cảnh (comment nhắc `cut_cream_set.py`), `seatTableMap` bỏ qua món `playerOnly`. Cập nhật `AGENTS.md` (Codebase Map: tool + cờ `playerOnly`) và ghi "Docs checked" trong Trạng thái hiện tại. Chạy `npm run typecheck`.
- [x] 3. [vừa] `tests/decor-catalog.spec.ts` + `tests/sit-chair.spec.ts` → viết 3 test theo "Test cases" (T1 và T3 thêm vào `decor-catalog.spec.ts` cuối file, T2 vào `sit-chair.spec.ts`). Chạy `npx playwright test tests/decor-catalog.spec.ts -g "T125"` rồi `npx playwright test tests/sit-chair.spec.ts -g "T125"`; sau đó `npm run typecheck`.

## Test cases
- [x] T1. 15 món mới có trong catalog với ảnh hợp lệ — kiểm tra kind, nhóm, layer, role, file ảnh, nền trong suốt — tests/decor-catalog.spec.ts
  - Setup: test thuần Node (không server/trình duyệt), tên test bắt đầu bằng "T125 T1".
  - Steps: 1. với mỗi `{kind, category, role?}` trong danh sách 15 món (bảng ở Ngữ cảnh) gọi `getDecorationDef(kind)` · 2. đọc `client/public/${def.image}` bằng `decodePng` · 3. kiểm tên kind không trùng trong `DECORATION_CATALOG`.
  - Assert: def tồn tại; `category` đúng nhóm; `layer` là "object" (thảm "floor", tranh/khung ảnh "wall"); `role` đúng ("seat" cho `cream_bed`, `cream_sofa`, `cream_armchair`, `cream_chair`; "table" cho `cream_dining_table`; còn lại undefined); `cream_bed.playerOnly === true` và các món khác không có; file ảnh tồn tại, width/height > 0, ít nhất một góc alpha < 32 và có pixel alpha 255; mọi kind không trùng.
- [x] T2. Người chơi ngồi lên giường mới — kiểm tra nút hành động ngồi và đứng dậy trên `cream_bed` — tests/sit-chair.spec.ts
  - Setup: 1 phiên, user duy nhất (`uniqueUser()`), `joinAsHost`, `setMoney(request, name, 5000)`, `debug_warp` tới `SHOP_ENTRY_SPAWN`; dọn `shopFile`/`userFile` trong `finally` như T1.
  - Steps: 1. `decorSpot("cream_bed", [])` rồi `send("buy_decoration", { kind: "cream_bed", x, y })`, chờ decoration xuất hiện · 2. `warpNextToSeat(page, bed)` · 3. `send("interact")` · 4. `send("leave_seat")`.
  - Assert: sau bước 3 `me(page).seatId === bed.id`; sau bước 4 `seatId === ""`. (Cần `decorSpot` / `placeChair` dùng được cho kind khác: thêm tham số `kind` mặc định `"chair_pink"` vào `placeChair`, không đổi hành vi các test cũ.)
- [x] T3. Khách không ngồi giường — kiểm tra `seatTableMap` bỏ qua giường `playerOnly` nhưng vẫn nhận ghế thường — tests/decor-catalog.spec.ts
  - Setup: test thuần Node, tên bắt đầu "T125 T3"; import `seatTableMap` từ `@boba/shared`.
  - Steps: 1. tạo danh sách `PlacedDecoration` (`{ id, kind, x, y, rotation: 0 }`): `table1` = `cream_dining_table` ở (200, 300), `bed1` = `cream_bed` kề phải bàn (cách mép ≤ 24 px, vd x = 200 + 29 + 20 + 10), `chair1` = `cream_chair` kề trái bàn (x = 200 − 29 − 13 − 10) · 2. `seatTableMap(list)`.
  - Assert: map có `chair1` → `table1`; không có khoá `bed1` (map.size === 1).

## Trạng thái hiện tại
- Bước 1 xong: `client/assets-src/tools/cut_cream_set.py` + `client/assets-src/sheets/cream-set-t125.jpg`; 15 PNG trong `client/public/assets/decor/furniture/` (cao: bed 162, wardrobe 128, bookshelf 94, dresser 96, nightstand 70, sofa 98, armchair 98, coffee_table 68, rug 120 (242x120), dining_table 112, chair 108, coat_rack 138, plant 96, art_sailboat 100 (135x100), photo_frame_sky 66 (60x66)). Đã xem từng PNG: 4 góc trong suốt, không dính mảnh món bên cạnh, cây treo mũ còn mũ/áo. `npm run typecheck` pass. Chưa có spec nào để chạy ở bước này.
- Lưu ý: tranh và khung ảnh là hình chữ nhật nên LANCZOS để lại cột nửa trong suốt ở mép (làm góc alpha 44-109, sẽ fail kiểm "góc alpha < 32" của T1). Tool xử lý riêng cho hai món này (`frame_edges`: alpha cứng 0/255, cắt mép lởm chởm, bo góc 1 px) nên 4 góc alpha = 0. Khung ảnh nhỏ cao 66 px (không phải 70) vì bị cắt mép; nguồn có hình lấp lánh mờ ở đáy khung và một cái chân đế nhỏ bên trái, giữ nguyên như ảnh gốc.

- Bước 2 xong: `shared/src/decor.ts` có `playerOnly?: boolean` trong `DecorationDef` và 15 món mới đúng nhóm/giá trị của Ngữ cảnh (bedroom 5, living 4, seating 2, rugs 1, plants 1, art 2; `cream_bed` là `role: "seat"` + `playerOnly: true`, `cream_dining_table` dùng `table(...)`); `shared/src/seating.ts` `seatTableMap` bỏ qua món `playerOnly`. `npm run typecheck` pass. Bước này không nêu spec nên không chạy Playwright.
- Docs checked: `AGENTS.md` Codebase Map đã thêm `cut_cream_set.py` và cờ `playerOnly` (ở mục `seating.ts`); README không có danh sách món nên không đổi.
- Lưu ý: ảnh `photo_frame_sky` cao 66 px (xem Lưu ý bước 1) nhưng `wallArt` 31x35 theo plan nên tỉ lệ hơi khác; chưa mở game kiểm tra hình người ngồi trên giường (việc này nên làm ở bước Verify).

- Bước 3 xong: `tests/decor-catalog.spec.ts` thêm T125 T1 và T125 T3 (cuối file, trước mục ⟳ badge); `tests/sit-chair.spec.ts` thêm T125 T2 (trước T59 T1), và `placeChair(page, venue, kind = "chair_pink")` nhận thêm tham số `kind` (hành vi cũ không đổi). `npx playwright test tests/decor-catalog.spec.ts -g "T125"`: 2 passed. `npx playwright test tests/sit-chair.spec.ts -g "T125"`: 1 passed. `npm run typecheck` pass.
- Selectors: không có (bước này chỉ viết test, không tạo giao diện mới).
- Lưu ý: T2 (ngồi giường) và T3 đều PASS, nhưng hình người ngồi trên giường chưa được kiểm bằng mắt trong game (vẫn để cho bước Verify).

## Test status
- Lần chạy cuối: `npx playwright test tests/decor-catalog.spec.ts -g "T125"` (2 passed) và `npx playwright test tests/sit-chair.spec.ts -g "T125"` (1 passed)
- Kết quả từng test:
  - T1: PASS (tests/decor-catalog.spec.ts)
  - T2: PASS (tests/sit-chair.spec.ts)
  - T3: PASS (tests/decor-catalog.spec.ts)
- Fail chi tiết:

## Verify
- Chạy lại `npm run typecheck` (pass), `tests/decor-catalog.spec.ts -g "T125"` (T1, T3 PASS), `tests/sit-chair.spec.ts -g "T125"` (T2 PASS).
- Nhìn bằng mắt: người chơi ngồi trên `cream_bed` trong cửa hàng, hiện gợi ý "[Space] Đứng dậy", sprite giường hiển thị đúng. PASS. Ảnh: `.agents/screenshots/task-125-cream-bed-sit.png`.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
