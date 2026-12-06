# Task: Nhân vật có hình ngồi phải ngồi trên mặt ghế, không ngồi dưới đất

APPROVED_BY_MANAGER

Verify mode: light
<!-- none: refactor/đổi chữ/không ảnh hưởng UI · light: mặc định · full: luồng người dùng mới, nhiều người dùng, logic đồng bộ -->

## Mục tiêu
- potion_boy và bat_girl (có sheet ngồi) ngồi lên mặt ghế/ghế dài/sofa, mông ngang mặt ghế, không còn đặt chân xuống sàn trước ghế.
- Bồn tắm giữ nguyên (vẫn cắt phần thân dưới, không nâng). Nhân vật không có sheet ngồi giữ nguyên.

## Ý tưởng
- Hiện `placeSitter` đặt người ở `seat.sit` (= đáy footprint - 10) và sheet ngồi vẽ chân ở đó, tức là ngang sàn trước ghế, còn mặt ghế nằm cao hơn trong ảnh ghế.
- Thêm `sitLift` (px nâng người lên) theo từng loại ghế trong `shared/`: mặc định = 30% chiều cao ảnh ghế, bồn tắm = 0. Client chỉ nâng khi đang vẽ sheet ngồi; vị trí server không đổi.

## Quyết định đã chốt
-

## Ngữ cảnh
- Người dùng báo (không có ảnh): "hiệu ứng ngồi đã đúng nhưng người bị ngồi dưới đất, chỉnh người ngồi trên mặt ghế".
- `shared/src/index.ts` ~634: `shopSeatSpot` đặt `sit = { x: d.x, y: bottom - 10 }` (bottom = đáy footprint); `yardSeatSpot` ~650 tương tự; `SeatSpot.slots` = các điểm ngồi (bồn tắm 2 chỗ). Ảnh ghế vẽ origin (0.5, 1) tại đáy footprint, cao `def.imageHeight ?? def.height` (`DecorationDef` ở `shared/src/decor.ts`, hàm `decor(kind,label,price,image,width,height,imageHeight,...)`; ví dụ `chair_pink`: footprint cao 20, ảnh cao 46 → nâng mặc định `round(46 * 0.3)` = 14 px).
- `shared/src/decor.ts` ~53: `DecorationDef.sitVisibleShare` (bồn tắm 0.45) và `seatSlots`: thêm cạnh đó `sitLift?: number` (px). Bồn tắm `bath_tub_empty` / `bath_tub_water` (~389) đặt `sitLift: 0`. Thêm và export hàm `seatSitLift(kind: string): number` = `def.sitLift ?? Math.round((def.imageHeight ?? def.height) * SIT_LIFT_RATIO)` (hằng `SIT_LIFT_RATIO = 0.3`, 0 nếu không có def); `shared/src/index.ts` đã `export * from "./decor"` (kiểm tra), nên test import được từ `@boba/shared`.
- `client/src/scenes/ShopScene.ts` `placeSitter` (~1479): hiện `view.container.setPosition(at.x, at.y).setDepth(seat.depth + 1); this.syncSit(view, dt);`. `view.sitActive` chỉ true sau `syncSit` (sheet ngồi đang vẽ). Đổi thứ tự: gọi `syncSit` trước, rồi `lift = view.sitActive ? seatSitLift(seat.kind) : 0` và `setPosition(at.x, at.y - lift)`. Nhân vật không sheet (walk sprite bị crop) KHÔNG nâng. Tên, ô click hồ sơ, bóng... là con của container nên đi theo.
- `playerRenderInfo` (`ShopScene.ts` ~1104) trả `y: view.container.y` nên test đọc được độ nâng: `window.__GAME__.playerRender(sessionId)` → `{ x, y, frame, moving, textureKey, cropHeight }`.
- Sự thật để test (`tests/sit-chair.spec.ts`): helper có sẵn `uniqueUser`, `selectAndConfirm(page, "male"|"female", tên)`, `sessionIdOf`, `setMoney(request, name, 5000)`, `send`, `me`, `placeChair(page)` (mua `chair_pink` trong shop, trả về decoration có `id`, `x`, `y`), `warpNextToSeat`, `shopFile`/`userFile` để dọn trong `finally`. Mẫu: test "T141 T1" (~580) cho potion_boy ngồi ghế. Test import được `seatSpots`, `getDecorationDef` từ `@boba/shared` (đã import ở đầu file; thêm `seatSitLift`). Playwright không import được module TS của server. `seatSpots(decorations)` trả `SeatSpot[]` có `sit`.
- Điểm ngồi của `chair_pink` (footprint cao 20) là `sit.y = chair.y`; nên `playerRender.y` khi ngồi = `seat.sit.y - seatSitLift("chair_pink")` = `chair.y - 14`.

## Plan
- [x] 1. [khó] `shared/src/decor.ts` → thêm `DecorationDef.sitLift?`, hằng `SIT_LIFT_RATIO = 0.3`, hàm `seatSitLift(kind)`, `sitLift: 0` cho hai bồn tắm; `client/src/scenes/ShopScene.ts` → `placeSitter`: gọi `syncSit` trước, rồi đặt container ở `at.y - (view.sitActive ? seatSitLift(seat.kind) : 0)`; cập nhật comment của `SeatSpot.sit`/`placeSitter` nếu cần. Chạy `npm run typecheck`. Không có spec ở bước này.
- [x] 2. [vừa] `tests/sit-chair.spec.ts` → thêm test "T143 T1" theo Test cases, cập nhật danh sách T-id ở đầu file; chạy `npx playwright test tests/sit-chair.spec.ts -g "T143 T1"` và `npx playwright test tests/sit-chair.spec.ts -g "T141"` (chỉ hai lệnh này).
- [x] 3. [dễ] `README.md` (mục Seats ~122: người có sheet ngồi được vẽ ngồi trên mặt ghế) và `AGENTS.md` (Codebase Map `decor.ts`: `sitLift`/`seatSitLift`; Architecture/ShopScene: `placeSitter` nâng người có sheet ngồi). Ghi "Docs checked" vào "Trạng thái hiện tại".

## Test cases
- [x] T1. Người ngồi được nâng lên mặt ghế — sheet ngồi vẽ cao hơn điểm ngồi một đoạn `seatSitLift`, và trả về vị trí cũ khi đứng dậy — tests/sit-chair.spec.ts
  - Setup: 1 phiên, host chọn "Cậu bé pha thuốc", user duy nhất, `setMoney` 5000, warp `SHOP_ENTRY_SPAWN`, `placeChair` (chair_pink).
  - Steps: 1. `warpNextToSeat` · 2. `send(host, "interact")` · 3. chờ `seatId === chair.id` và `playerRender(hostId).textureKey === "char-sit-potion_boy"` · 4. đọc `playerRender(hostId).y` · 5. `send(host, "leave_seat")` · 6. chờ `seatId === ""` và đọc lại `playerRender(hostId).y`.
  - Assert: bước 4 `y === chair.y - seatSitLift("chair_pink")` (tính `seat = seatSpots(...)` hoặc trực tiếp `sit.y = chair.y`) và `seatSitLift("chair_pink") > 0`; bước 6 `y` lớn hơn bước 4 (người xuống đứng ở sàn, không còn nâng).

## Trạng thái hiện tại
Bước 1 xong: `DecorationDef.sitLift`, `SIT_LIFT_RATIO`, `seatSitLift` trong `shared/src/decor.ts` (bồn tắm `sitLift: 0`); `ShopScene.placeSitter` gọi `syncSit` trước rồi nâng container `seatSitLift(seat.kind)` khi `view.sitActive`.
Bước 2 xong: thêm test "T143 T1" vào `tests/sit-chair.spec.ts` (đọc `playerRender(...).y` khi ngồi = `seatSpots([chair])[0].sit.y - seatSitLift("chair_pink")`, sau `leave_seat` y lớn hơn). `npm run typecheck` pass; `-g "T143 T1"` pass; `-g "T141"` pass.
Bước 3 xong: `README.md` mục Seats ghi người ngồi được nâng lên mặt ghế (`seatSitLift`); `AGENTS.md` Codebase Map `decor.ts` có `sitLift`/`seatSitLift`, mục ShopScene ghi `placeSitter` nâng người có sheet ngồi. `npm run typecheck` pass. Docs checked: đã cập nhật README và AGENTS theo bước này.
Selectors: không có selector UI mới (test dùng `#username-input`, `#name-form button[type=submit]`, `#lobby-main`, `#create-btn`, `#confirm-character-btn` sẵn có).

## Test status
- Lần chạy cuối: `npx playwright test tests/sit-chair.spec.ts -g "T143 T1"` (1 passed) và `-g "T141"` (1 passed); `npm run typecheck` pass (bước 3 chỉ sửa docs, không chạy thêm spec)
- Kết quả từng test:
  - T1: PASS
- Fail chi tiết:

## Verify
- `npm run typecheck`: PASS.
- T1 (`npx playwright test tests/sit-chair.spec.ts -g "T143 T1"`): PASS. Khi ngồi `playerRender.y = sit.y - seatSitLift("chair_pink")`, sau `leave_seat` y lớn hơn.
- Ảnh: `.agents/screenshots/task-143-sit-on-chair.png` (potion_boy ngồi trên ghế hồng, cắt quanh nhân vật).
- Review diff: không có vấn đề chặn; docs (README, AGENTS) đã cập nhật.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
