# Task: Sửa hình ngồi bị cắt mất thân (chỉ còn chút đầu)

APPROVED_BY_MANAGER

Verify mode: light
<!-- none: refactor/đổi chữ/không ảnh hưởng UI · light: mặc định · full: luồng người dùng mới, nhiều người dùng, logic đồng bộ -->

## Mục tiêu
- potion_boy và bat_girl ngồi ghế hiện nguyên hình ngồi mới (đầu, thân, chân khoanh), không bị cắt còn chút đầu.
- Bồn tắm vẫn che phần thân dưới như cũ.
- Có test chặn lỗi cắt quá tay quay lại.

## Quyết định đã chốt
- Người dùng báo (13:55): "hiện hình ngồi ở cả 2 nhân vật, nhưng chỉ có chút xíu cái đầu". Đã chụp màn hình xác nhận: ngồi ghế chỉ thấy đầu và vai.
- Nguyên nhân nghi ngờ: `cropSitter` cắt sheet ngồi theo `SITTER_VISIBLE_SHARE = 0.7` (và 0.45 ở bồn tắm), nhưng sheet ngồi đã là tư thế ngồi sẵn, vẽ đúng tỉ lệ màn hình, nên không cần cắt cho ghế thường.
- Cách sửa: với sheet ngồi, ghế dùng share mặc định thì KHÔNG cắt (hiện đủ thân). Ghế có `sitVisibleShare` riêng (bồn tắm 0.45) vẫn cắt theo công thức cũ, nhưng chiều cao crop tính trên phần thân thật của sheet.
- Hình walk-sprite của nhân vật không có sheet ngồi giữ nguyên.

## Ngữ cảnh
- `client/src/scenes/ShopScene.ts`: `const SITTER_VISIBLE_SHARE = 0.7` (dòng ~154); `cropSitter(view, share)` (~1422); `placeSitter` (~1436) so `share !== view.sitShare` để cắt lại; `syncSit` (~1455) đặt texture `sitKey(id)`, origin `(0.5, feetRow/frameHeight)`, scale 1.
- Nhánh sheet ngồi hiện tại: `sprite.setCrop(0, 0, sit.frameWidth, sit.feetRow + 1 - (1 - share) * sit.bodyHeight)`.
- `shared/src/sit.ts`: `SIT_SHEETS` (potion_boy, bat_girl): frame 52x52, `feetRow: 50`, `bodyHeight: 46`. Thân thật trong frame nằm khoảng hàng 3..51 (đo từ PNG).
- Bồn tắm: `shared/src/decor.ts` `sitVisibleShare: 0.45` (bath_tub_empty, bath_tub_water).
- `playerRenderInfo(sessionId)` ở `ShopScene.ts` (~1082) trả `{x, y, frame, moving, textureKey}`; type `PlayerRenderInfo` ở `client/src/testHook.ts:22`; hook gọi `window.__GAME__.playerRender(sessionId)`.
- Test: `tests/sit-chair.spec.ts` có sẵn helper `textureOf`, `frameOf`, `me`, `send`, `placeChair`, `warpNextToSeat`, `selectAndConfirm`, `joinAsGuest`, `setMoney`; test T133 T1 (dòng ~483) là mẫu: host chọn "Cậu bé pha thuốc", tiền 5000 qua `setMoney`, `debug_warp` tới `SHOP_ENTRY_SPAWN`, `placeChair`, `warpNextToSeat`, `send(host, "interact")` để ngồi.
- Test hook dùng `?test=1`. Dọn user/shop file trong `finally` như T133 T1.

## Plan
- [x] 1. [dễ] `client/src/testHook.ts` → `PlayerRenderInfo`: thêm field `cropHeight: number | null` (chiều cao vùng crop đang áp lên sprite, `null` khi không crop). `client/src/scenes/ShopScene.ts` → `playerRenderInfo`: điền `cropHeight: view.cropHeight`; thêm field `cropHeight: number | null` vào `PlayerView`, đặt nó mỗi lần `cropSitter` gọi `setCrop(...)` (chiều cao truyền vào) và `null` ở mọi chỗ gọi `setCrop()` rỗng của đường ngồi/đứng dậy. Cập nhật comment của type.
- [x] 2. [vừa] `client/src/scenes/ShopScene.ts` → `cropSitter`: nhánh `sit` (sheet ngồi): nếu `share === SITTER_VISIBLE_SHARE` (ghế thường) thì `sprite.setCrop()` (không cắt, hiện đủ khung) và ghi `cropHeight = null`; ngược lại giữ công thức cũ cho ghế có `sitVisibleShare` riêng. Vẫn gán `view.sitShare = share` để `placeSitter` không cắt lại mỗi frame. Chạy `npm run typecheck`.
- [x] 3. [vừa] `tests/sit-chair.spec.ts` → thêm test T1 (T141) theo phần Test cases; chạy `npx playwright test tests/sit-chair.spec.ts -g "T141 T1"` và `npx playwright test tests/sit-chair.spec.ts -g "T133"` (chỉ các lệnh này).

## Test cases
- [x] T1. Ghế hiện nguyên hình ngồi — sheet ngồi không bị cắt trên ghế thường — tests/sit-chair.spec.ts
  - Setup: 1 phiên, host chọn "Cậu bé pha thuốc", user duy nhất, `setMoney` 5000, warp `SHOP_ENTRY_SPAWN`, `placeChair`.
  - Steps: 1. `warpNextToSeat` · 2. `send(host, "interact")` · 3. chờ `seatId === chair.id` · 4. đọc `playerRender(hostId)`.
  - Assert: `textureKey === "char-sit-potion_boy"` và `cropHeight === null` (không cắt). Chờ ít nhất 1 giây rồi đọc lại, vẫn `null`.

## Trạng thái hiện tại
- Bước 1 xong: thêm `cropHeight` vào `PlayerRenderInfo` (testHook.ts), `PlayerView` và `playerRenderInfo`; gán trong `cropSitter` và `null` ở các chỗ `setCrop()` rỗng (applySeat, stopSit, đứng dậy khỏi giường). `npm run typecheck` PASS. Bước 1 không có lệnh Playwright nên không chạy spec.
- Bước 1 không tạo/đổi selector UI.
- Bước 2 xong: `cropSitter` (ShopScene.ts) với sheet ngồi: `share === SITTER_VISIBLE_SHARE` thì `setCrop()` rỗng và `cropHeight = null`; ghế có `sitVisibleShare` riêng (bồn tắm) giữ công thức cũ. `view.sitShare` vẫn được gán nên `placeSitter` không cắt lại mỗi frame. `npm run typecheck` PASS; bước 2 không có lệnh Playwright nên không chạy spec.
- Bước 3 xong: thêm `T141 T1` vào `tests/sit-chair.spec.ts` (sau T133 T2). `npm run typecheck` PASS; `npx playwright test tests/sit-chair.spec.ts -g "T141 T1"` PASS; `npx playwright test tests/sit-chair.spec.ts -g "T133"` PASS (T133 T1, T133 T2).
- Selectors: không có selector UI mới (test dùng `#username-input`, `#name-form button[type=submit]`, `#lobby-main`, `#create-btn`, `#char-picker` có sẵn).
- Lưu ý: T141 T1 chỉ kiểm tra `cropHeight === null` (không cắt) và texture `char-sit-potion_boy`; không kiểm tra điểm ảnh. Việc hình ngồi hiện đủ thân trên màn hình chưa được xác nhận bằng trình duyệt, cần Verify hoặc người duyệt xem ảnh.
- Lưu ý: T141 chưa có test cho bat_girl và cho bồn tắm (ghế có `sitVisibleShare` vẫn cắt); chỉ có T1 theo plan.

## Test status
- Lần chạy cuối: bước 3 chạy `npx playwright test tests/sit-chair.spec.ts -g "T141 T1"` (PASS) và `-g "T133"` (2/2 PASS).
- Kết quả từng test:
  - T1: PASS (T141 T1 trong tests/sit-chair.spec.ts)
- Fail chi tiết:

## Verify
- `npm run typecheck`: PASS.
- T1 (`T141 T1`, `T133`): PASS (OpenCode đã chạy; Tech Lead đọc lại diff, không thấy lỗi).
- Xem trên trình duyệt (Playwright, chụp quanh nhân vật đang ngồi ghế hồng): PASS
  - potion_boy: hiện đủ đầu, thân, chân: `.agents/screenshots/task-141-sit-potion_boy.png`
  - bat_girl: hiện đủ đầu, thân, chân: `.agents/screenshots/task-141-sit-bat_girl.png`
- Bồn tắm: không kiểm tra bằng ảnh, nhánh crop cũ giữ nguyên theo diff.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
