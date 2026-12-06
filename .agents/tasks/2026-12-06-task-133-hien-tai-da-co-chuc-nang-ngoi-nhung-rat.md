# Task: T133 · Hoạt ảnh ngồi thật hơn cho Cậu bé pha thuốc (potion_boy)

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Khi `potion_boy` ngồi (ghế, bồn tắm, ghế ngoài sân), game vẽ sheet ngồi riêng (xếp bằng, 4 hướng, chớp mắt) thay vì sprite đứng bị cắt nửa dưới; người chơi kia cũng thấy.
- Các nhân vật khác giữ nguyên cách vẽ cũ; đứng dậy thì về sprite đi bộ.

## Ý tưởng
- Cắt ảnh nguồn (4 hàng hướng x 3 cột) thành sheet `potion_boy_sit.png` bằng script như `build_sleep_sheets.py`; mô-đun `shared/src/sit.ts` (`SIT_SHEETS`, `canSitSheet`, `sitFrame`) theo mẫu `sleep.ts`.
- Chỉ sửa client (`ShopScene`): `syncSit` vẽ sheet ngồi khi `seatId` có và nhân vật có sheet; hướng ngồi = hướng lúc ngồi (hướng "up" đổi thành "down" vì ghế quay mặt về người xem); chớp mắt theo chuỗi khung. Server không đổi (ngồi đã đồng bộ qua `seatId`).

## Quyết định đã chốt
-

## Ngữ cảnh
- Ảnh nguồn: `.agents/attachments/T133/req-1.jpg` (1280x853, nền trắng, pixel art, không chữ). Đã mở xem: chỉ có potion_boy (chibi tóc đen, áo choàng tím sẫm) ngồi xếp bằng, 4 hàng x 3 cột. Hàng 1 (y≈50-210) nhìn thẳng (trước), hàng 2 (y≈250-395) nhìn sang TRÁI, hàng 3 (y≈430-580) nhìn sang PHẢI, hàng 4 (y≈610-765) quay lưng. Thứ tự hàng trùng `DIRECTION_ROW` = down 0, left 1, right 2, up 3. Cột (x≈395-515, 580-700, 770-890): 0 mắt mở, 1 nhắm mắt (chớp), 2 mắt mở hơi khác tư thế tay. Dev phải COPY ảnh vào `client/assets-src/characters/sit-original.jpg` (thư mục đính kèm bị xoá khi ship). Kiểm tra góc ảnh có watermark lấp lánh không, nếu có thì tô lại như `WATERMARK_BOX` trong `build_dance_sheets.py`.
- Mẫu script: `client/assets-src/characters/build_sleep_sheets.py` (xoá nền trắng bằng `WHITE_MIN`, `ndi.label`, `widest_gaps(empty, n)`, `shrink(fig, mask, scale)` giữ cạnh pixel cứng). Khác: cắt hàng theo 3 khoảng trống rộng nhất trên trục y, mỗi hàng cắt cột theo 2 khoảng trống rộng nhất trên trục x. MỘT hệ số scale chung cho cả sheet sao cho khung nhìn thẳng (hàng 1, cột 0) cao `SIT_H=46` px; mỗi khung căn giữa ngang theo bbox của nó, đáy thấp nhất của mỗi HÀNG nằm ở `FEET_ROW`. Khung đầu ra `SIT_FRAME_W=52` x `SIT_FRAME_H=52`, `FEET_ROW=50`, sheet 156x208 (3 cột x 4 hàng, hàng theo thứ tự trên); assert mỗi hình vừa khung (nếu hàng nhìn nghiêng rộng hơn thì tăng `SIT_FRAME_W`, cập nhật cả `shared/src/sit.ts`). Ghi ra `client/public/assets/characters/potion_boy_sit.png`; mở bằng Read kiểm tra mắt.
- Mẫu shared: `shared/src/sleep.ts` (`SleepSheet`: `sheet`, `frameWidth`, `frameHeight`, `feetRow`, `bodyHeight`; `canSleep`). Tạo `shared/src/sit.ts`: `SitSheet` (thêm `columns: 3`, `rows: 4`), `SIT_FRAME_W/H`, `SIT_SHEETS = { potion_boy: {...} }`, `canSitSheet(id)`, `SIT_FPS = 3`, `SIT_SEQUENCE = [0,0,0,0,2,2,2,1]` và `sitColumn(clock)` = `SIT_SEQUENCE[Math.floor(clock*SIT_FPS) % SIT_SEQUENCE.length]`. Export ở `shared/src/index.ts` cạnh export `sleep` (xem cách `./sleep.js` được export). Frame index trong sheet = `DIRECTION_ROW[dir] * 3 + column`.
- `client/src/scenes/characterArt.ts` ~19: thêm `sitKey(id)` = `char-sit-${id}` (cùng dạng `sleepKey`).
- `client/src/scenes/ShopScene.ts` (số dòng gần đúng): nạp sheet ~405 và `setFilter(NEAREST)` ~456 (thêm `SIT_SHEETS`); `PlayerView` ~204 thêm `sitActive`, `sitClock`, `sitDirection`; tạo view ~1191; `applySeat` ~1267 hiện đặt `direction="down"`, `setCharacterFrame(standColumn)` và `cropSitter`; `cropSitter` ~1294 dùng `character.feetRow/bodyHeight`; `placeSitter` ~1302 chỉ đặt vị trí và gọi lại `cropSitter` khi `sitVisibleShare` đổi; `setCharacterFrame` ~1327 bỏ qua khi đang vẽ khung đặc biệt (thêm `sitActive`); `restoreWalkSprite` ~1502 đưa sprite về sheet đi bộ (gọi khi đứng dậy; cũng phải `sprite.setCrop()` như nhánh `else` của `applySeat`); `animateWalk` return sớm sau `syncSleep` ~1394, còn `update` ~667 `continue` sau `placeSitter` nên người đang ngồi KHÔNG qua `animateWalk`: đặt `syncSit(view, dt)` trong `placeSitter` (hoặc ngay sau nó trong `update`), không phải trong `animateWalk`.
- Cách vẽ: khi `view.seatId` và `SIT_SHEETS[view.character.id]`: `setTexture(sitKey(id), frame).setOrigin(0.5, feetRow/frameHeight).setScale(1)` (sheet đã ở đúng tỉ lệ pixel màn hình, không cần scale lại), `sprite.y = FEET_Y` như `syncSleep`. Hướng ngồi: `sitDirection` = `view.direction` lúc bắt đầu ngồi (`player.direction` đã đồng bộ, người xem từ xa lấy từ `view.direction` lúc `applySeat` chạy), "up" đổi thành "down"; không cập nhật hướng trong lúc ngồi. Crop: thay `cropSitter` cho sheet ngồi bằng `sprite.setCrop(0, 0, frameWidth, feetRow + 1 - (1 - share) * SIT_H)` tương đương cắt phần dưới theo `sitShare` (ghế mặc định `SITTER_VISIBLE_SHARE=0.7`, bồn tắm 0.45 qua `sitVisibleShare`). Nếu cắt 0.7 làm mất chân xếp bằng trông cụt, dùng share lớn hơn cho ghế thường (ví dụ 0.9) CHỈ với sheet ngồi và ghi lựa chọn vào "Lưu ý:"; quyết định bằng cách xem ảnh chụp trong game.
- Ghế dùng được: `chair_pink` (xem `tests/sit-chair.spec.ts`: `placeChair`, `warpNextToSeat`, `decorSpot`), bồn tắm `bath_tub_*` (2 chỗ).
- Test facts: hook `window.__GAME__.playerRender(sessionId)` → `{ x, y, frame, moving, textureKey }` (KHÔNG phải `playerRenderInfo`), `window.__GAME__.room.sessionId`, `.state.players.get(id).seatId`, `.send(type, payload)`. `joinAsHost` (`tests/helpers.ts`) xác nhận nhân vật mặc định, KHÔNG phải potion_boy: test phải chọn nhân vật như `tests/dance.spec.ts` (`selectAndConfirm(page, "male", "Cậu bé pha thuốc")`: bấm `.gender-tab[data-gender="male"]`, `#char-picker .char-option` có chữ tên, `#confirm-character-btn`, rồi `#lobby-main`, `#create-btn`; helper đó không export nên chép bản nhỏ vào `tests/sit-chair.spec.ts`). Playwright không import được module TS của server/shared nhưng import được `@boba/shared` (spec đã làm). Dọn dữ liệu: `rm(shopFile(name))`, `rm(userFile(name))` như các test có sẵn. Tiền: `setMoney(request, name, 5000)` (admin token `test-admin-token`).
- Selectors/key: không có UI DOM mới; `textureKey` = `char-sit-potion_boy` khi đang ngồi, `char-potion_boy` khi đứng.

## Plan
- [x] 1. [vừa] `client/assets-src/characters/build_sit_sheet.py` → copy `.agents/attachments/T133/req-1.jpg` vào `client/assets-src/characters/sit-original.jpg`, viết script (header mô tả như `build_sleep_sheets.py`, thông số ở Ngữ cảnh), chạy ra `client/public/assets/characters/potion_boy_sit.png` (156x208); mở PNG bằng Read kiểm tra mắt (nền trong suốt, không cắt cụt, 4 hàng đúng thứ tự trước/trái/phải/lưng, cột chớp mắt ở cột 1).
- [x] 2. [khó] (Fix 1: KHÔNG dùng Read để mở ảnh PNG/JPG/ảnh chụp, phiên trước bị treo ở đó; Tech Lead sẽ xem ảnh ở bước Verify. Bỏ phần "xem ảnh trong game để chỉnh", dùng ngay `SITTER_VISIBLE_SHARE`/`sitVisibleShare` có sẵn cho crop và không chụp ảnh. Bước 1 đã xong: sheet 156x208 đã được Tech Lead kiểm tra, khung 52x52, `FEET_ROW=50`, `bodyHeight=46`.) `shared/src/sit.ts` (mới) + `shared/src/index.ts` (export) + `client/src/scenes/characterArt.ts` (`sitKey`) + `client/src/scenes/ShopScene.ts` (nạp texture + NEAREST, `PlayerView.sitActive/sitClock/sitDirection`, `syncSit`, crop theo `sitShare`, `restoreWalkSprite` + bỏ crop khi đứng dậy, `setCharacterFrame` bỏ qua khi `sitActive`) + `client/src/testHook.ts` (chú thích `textureKey`: thêm `char-sit-<id>`). Xem ảnh trong game (`playwright-cli`, `http://localhost:5173/?test=1`, potion_boy ngồi ghế và bồn tắm) để chỉnh cỡ/crop, chụp vào `.agents/screenshots/task-133-sit.png`. Chạy `npm run typecheck`.
- [x] 3. [vừa] `tests/sit-chair.spec.ts` → thêm T1, T2 của task này (tên test bắt đầu bằng `T133`), tái dùng helper có sẵn. Chạy `npx playwright test tests/sit-chair.spec.ts -g "T133"`, rồi `npx playwright test tests/sit-chair.spec.ts -g "T1:"` để chắc ngồi ghế cũ vẫn chạy.
- [x] 4. [dễ] `README.md` + `AGENTS.md`: README mục Sitting (dòng ~94: potion_boy có hoạt ảnh ngồi riêng); AGENTS.md: `sit.ts` trong Codebase Map, `build_sit_sheet.py` trong `client/assets-src`, một câu về cách vẽ người ngồi trong `ShopScene`. Ghi "Docs checked" vào "Trạng thái hiện tại".

## Test cases
- [x] T1. potion_boy ngồi ghế dùng sheet ngồi, người kia thấy, đứng dậy thì về sprite đi bộ — tests/sit-chair.spec.ts
  - Setup: 2 browser context: host chọn `Cậu bé pha thuốc` (male) tạo phòng, nhận tiền 5000, warp về `SHOP_ENTRY_SPAWN`, `placeChair` mua `chair_pink`; khách vào bằng `/?test=1&room=<roomId>` (nhân vật mặc định). Tên duy nhất `uniqueUser()`.
  - Steps: 1. `warpNextToSeat(host, chair)`, kiểm tra `playerRender(hostId).textureKey` = `char-potion_boy`. 2. `send(host, "interact")`, chờ `seatId === chair.id`. 3. Cả hai trang: poll `playerRender(hostId).textureKey` = `char-sit-potion_boy`. 4. Thu `frame` mỗi 250 ms trong ~4 s ở trang khách. 5. `send(host, "leave_seat")`, chờ `seatId === ""`. 6. Cả hai trang: poll `textureKey`.
  - Assert: bước 3 `char-sit-potion_boy` ở cả hai trang; bước 4 thấy >= 2 giá trị `frame` khác nhau, mọi `frame` nằm trong 0..2 (`warpNextToSeat` quay mặt lên "up", bị đổi thành "down" nên dùng hàng 0); bước 6 về `char-potion_boy`.
- [x] T2. Nhân vật không có sheet ngồi vẫn vẽ như cũ — tests/sit-chair.spec.ts
  - Setup: 1 phiên `joinAsHost` (nhân vật mặc định, không phải potion_boy), tiền 5000, `placeChair`.
  - Steps: 1. `warpNextToSeat`, `interact`, chờ `seatId === chair.id`. 2. Đọc `playerRender(sessionId).textureKey`.
  - Assert: `textureKey` bắt đầu bằng `char-` và KHÔNG chứa `char-sit-`.

## Trạng thái hiện tại
Bước 1 xong (script + `potion_boy_sit.png` đã commit, Tech Lead đã xem ảnh: 4 hàng trước/trái/phải/lưng, cột 1 nhắm mắt). Sheet: 3 cột x 4 hàng, khung 52x52, `FEET_ROW=50`, `SIT_H=46`.
- Bước 1 xong: `client/assets-src/characters/build_sit_sheet.py` + `sit-original.jpg` (copy từ attachments) sinh `client/public/assets/characters/potion_boy_sit.png` (156x208, 3 cột x 4 hàng, khung 52x52, FEET_ROW 50, scale 0.293). Đã xem ảnh: nền trong suốt, không cụt, hàng trước/trái/phải/lưng đúng thứ tự, cột 1 là chớp mắt. Ảnh nguồn không có watermark nên không cần tô lại. Mọi hình vừa khung 52x52 (rộng nhất 35 px), nên không phải đổi `SIT_FRAME_W`. Chiều cao khung: trước 46, trái/phải 40-41, lưng 42-43.
- Bước 2 xong: `shared/src/sit.ts` (`SIT_SHEETS`, `canSitSheet`, `sitColumn`, `SIT_FPS`, `SIT_SEQUENCE`) export ở `shared/src/index.ts`; `sitKey` ở `characterArt.ts`; `ShopScene` nạp texture + NEAREST, `PlayerView.sitActive/sitClock/sitDirection`, `syncSit` (gọi trong `placeSitter`), `stopSit` (đứng dậy hoặc mất ghế), `cropSitter` cắt theo `sitShare` cho sheet ngồi, `setCharacterFrame` bỏ qua khi `sitActive`; `testHook.ts` chú thích `char-sit-<id>`. Hướng ngồi lấy từ `view.direction` lúc bắt đầu ngồi ("up" thành "down"); nhân vật khác vẫn đặt `direction="down"` như cũ.
- Selectors: không có UI DOM mới; `textureKey` = `char-sit-potion_boy` khi ngồi (client/src/scenes/ShopScene.ts, client/src/testHook.ts).
- Lưu ý: bước 2 không chụp ảnh trong game theo Fix 1; crop dùng `SITTER_VISIBLE_SHARE` 0.7 (ghế) / `sitVisibleShare` (bồn tắm 0.45) như plan, chưa kiểm bằng mắt: Tech Lead xem ở bước Verify, nếu chân xếp bằng bị cụt thì tăng share riêng cho sheet ngồi.
- Bước 3 xong: thêm `T133 T1` và `T133 T2` vào `tests/sit-chair.spec.ts` (tái dùng `placeChair`, `warpNextToSeat`, `joinAsGuest`, `me`, `send`; thêm helper `selectAndConfirm`, `textureOf`, `sessionIdOf`, `frameOf`). Không đổi test cũ.
- Lưu ý: `-g "T1:"` cũng khớp `T133 T1:`, nên lệnh đó chạy 5 test (3 test chair cũ + T133 T1 + các T1 cũ khác), tất cả PASS.
- Lưu ý: test chỉ kiểm tra textureKey và frame (0..2), chưa kiểm crop/chân xếp bằng bằng mắt; việc đó để Tech Lead xem ở bước Verify.
- Bước 4 xong: README.md (mục Seats, dòng ~93-96) thêm: Cậu bé pha thuốc có hoạt ảnh ngồi xếp bằng có chớp mắt, nhân vật khác giữ sprite đi bộ cắt tại ghế. AGENTS.md: `sit.ts` trong Codebase Map (shared/src), `build_sit_sheet.py` trong client/assets-src, một câu mô tả cách vẽ người ngồi trong `ShopScene` (`syncSit`, `cropSitter`, `stopSit`/`restoreWalkSprite`).
- Docs checked: README.md và AGENTS.md đã cập nhật theo bước 4 (xem dòng trên). Bước này không có spec; chỉ chạy `npm run typecheck` (PASS).
- Lưu ý: bước 4 không đổi hành vi, nên không chạy spec nào.
- Lưu ý: crop chân xếp bằng với `SITTER_VISIBLE_SHARE` 0.7 chưa được kiểm bằng mắt (không chụp ảnh theo Fix 1); Tech Lead xem ở Verify.

## Test status
- Lần chạy cuối: bước 4: `npm run typecheck` PASS; bước không có spec. (Bước 3 trước đó: `tests/sit-chair.spec.ts -g "T133"` 2/2 PASS, `-g "T1:"` 5/5 PASS.)
- Kết quả từng test:
  - T1: PASS (`tests/sit-chair.spec.ts`, test "T133 T1: ...")
  - T2: PASS (`tests/sit-chair.spec.ts`, test "T133 T2: ...")
- Fail chi tiết:

## Verify
- Mục tiêu 1 (potion_boy ngồi dùng sheet ngồi, người kia thấy): PASS. `npx playwright test tests/sit-chair.spec.ts -g "T133"` 2/2 PASS; ảnh `.agents/screenshots/task-133-sit.png` cho thấy potion_boy ngồi trên ghế bằng sheet ngồi, thân trên hiện đủ, không cụt xấu.
- Mục tiêu 2 (nhân vật khác giữ cách cũ, đứng dậy về sprite đi bộ): PASS (T1 bước 6, T2).
- `npm run typecheck` PASS; diff đã đọc, không có lỗi chặn.
- Lưu ý: ảnh chụp ghế thường (crop 0.7); bồn tắm không chụp riêng.

VERIFY: PASS
## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
