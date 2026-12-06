# Task: Người ngâm bồn tắm hiện rõ hơn (nâng nhân vật lên, bớt bị khuất)

APPROVED_BY_MANAGER

Verify mode: light
<!-- none: refactor/đổi chữ/không ảnh hưởng UI · light: mặc định · full: luồng người dùng mới, nhiều người dùng, logic đồng bộ -->

## Mục tiêu
- Nhân vật có sheet ngồi (potion_boy, bat_girl) ngâm trong bồn tắm được vẽ cao hơn và lộ nhiều thân hơn, không còn bị bồn che gần hết.
- Đường cắt (mép bồn) giữ nguyên chỗ cũ để nhìn vẫn như đang ngồi trong bồn; ghế thường và nhân vật không có sheet ngồi không đổi.

## Ý tưởng
- Chỉ đổi số liệu hai bồn tắm trong `shared/src/decor.ts`: `sitLift` 0 → 14 (T143 đã nâng người theo `seatSitLift`) và `sitVisibleShare` 0.45 → 0.75.
- Cặp số giữ đường cắt đứng yên: `(1 - share) * bodyHeight + lift` = 11.5 + 14 ≈ 25.5 ≈ trước đây (0.55 * 46 = 25.3), nên người lộ thêm ~14 px phần thân trên mép bồn.

## Quyết định đã chốt
-

## Ngữ cảnh
- Người dùng báo (không có ảnh): "tấm bồn hiện tại bị khuất nhiều quá, muốn nhân vật xích lên chút để thấy rõ hơn". "Tấm bồn" = bồn tắm `bath_tub_empty` / `bath_tub_water`.
- `shared/src/decor.ts` ~394-395: hai dòng bồn có `sitVisibleShare: 0.45, sitLift: 0`. `seatSitLift(kind)` (~432) trả `def.sitLift ?? round(imageHeight * SIT_LIFT_RATIO)`.
- `client/src/scenes/ShopScene.ts` `placeSitter` (~1480): container đặt ở `at.y - lift` khi `view.sitActive`; `cropSitter` (~1455): với share khác `SITTER_VISIBLE_SHARE` (0.7) thì `cropHeight = sit.feetRow + 1 - (1 - share) * sit.bodyHeight` (sheet ngồi: `feetRow` 50, `bodyHeight` 46, `shared/src/sit.ts`). Với share 0.75: `cropHeight = 51 - 11.5 = 39.5`. Chú ý: share đúng 0.7 sẽ bị coi là ghế thường và không cắt, nên không dùng 0.7.
- Không cần sửa `ShopScene.ts`; nhân vật không có sheet ngồi vẫn dùng sprite đi bộ bị cắt theo `sitVisibleShare` và không nâng (`lift` chỉ khi `sitActive`). Với họ share 0.75 cũng lộ nhiều hơn một chút, chấp nhận.
- Test hook: `window.__GAME__.playerRender(sessionId)` → `{ x, y, frame, moving, textureKey, cropHeight }`. `tests/sit-chair.spec.ts` đã có helper `uniqueUser`, `selectAndConfirm(page, "male", "Cậu bé pha thuốc")`, `sessionIdOf`, `setMoney(request, name, 5000)`, `send`, `me`, `placeChair(page, "shop", "bath_tub_water")` (trả decoration có `id`,`x`,`y`), `warpNextToSeat`, `shopFile`/`userFile`; import sẵn `seatSpots`, `seatSitLift`, `getDecorationDef` từ `@boba/shared`. Mẫu: test "T143 T1" (~625) cho potion_boy ngồi ghế; khối `joinAsHost` ở test T126 T1 (~405) dùng bồn. Playwright không import được module TS của server.
- Sau khi mua bồn, `seatSpots([tub])[0].slots[0]` là điểm ngồi chỗ 0 (`slots` có `x`,`y`); người mới vào ở chỗ 0.

## Plan
- [x] 1. [dễ] `shared/src/decor.ts` → hai dòng `bath_tub_empty` và `bath_tub_water`: đổi `sitVisibleShare: 0.45` thành `0.75` và `sitLift: 0` thành `14`, thêm một dòng comment giải thích cặp số giữ nguyên đường cắt; sửa comment `sitLift` (~60) nếu còn ghi "the tub uses 0". Chạy `npm run typecheck`.
- [x] 2. [vừa] `tests/sit-chair.spec.ts` → thêm test "T144 T1" theo Test cases (bắt chước T143 T1), thêm dòng T144 T1 vào danh sách T-id ở đầu file. Chạy `npx playwright test tests/sit-chair.spec.ts -g "T144 T1"` và `npx playwright test tests/sit-chair.spec.ts -g "T126"` (chỉ hai lệnh này).
- [x] 3. [dễ] `README.md` (mục Bath tubs ~132: người ngâm bồn được nâng lên, lộ phần thân trên bồn) và `AGENTS.md` (Codebase Map `decor.ts`: sửa "show ~45%" và "bath tubs 0" cho đúng số mới: show ~75%, `sitLift` 14). Ghi "Docs checked" vào "Trạng thái hiện tại".

## Test cases
- [x] T1. Người ngâm bồn được nâng lên và lộ nhiều hơn — sheet ngồi vẽ cao hơn điểm ngồi 14 px, cắt giữ đường cũ — tests/sit-chair.spec.ts
  - Setup: 1 phiên, host chọn "Cậu bé pha thuốc", user duy nhất, `setMoney` 5000, warp `SHOP_ENTRY_SPAWN`, `placeChair(page, "shop", "bath_tub_water")`.
  - Steps: 1. `warpNextToSeat` · 2. `send(page, "interact")` · 3. chờ `seatId === tub.id` và `playerRender(hostId).textureKey === "char-sit-potion_boy"` · 4. đọc `playerRender(hostId)` (`y`, `cropHeight`).
  - Assert: `seatSitLift("bath_tub_water") === 14`; `y === seatSpots([tub])[0].slots[0].y - 14`; `cropHeight` bằng 39.5 (±0.01) và lớn hơn mức cũ 51 - 0.55 * 46 = 25.7; `getDecorationDef("bath_tub_water").sitVisibleShare === 0.75`.

## Trạng thái hiện tại
- Bước 1 xong: `bath_tub_empty` và `bath_tub_water` có `sitVisibleShare: 0.75`, `sitLift: 14`; comment `sitLift` đổi thành "the bath tubs use 14". `npm run typecheck` PASS. Bước 1 không nêu spec nên không chạy Playwright.
- Lưu ý: comment `sitVisibleShare` trong `shared/src/decor.ts` (~56) vẫn ghi "the tub shows only head and shoulders"; chưa sửa vì ngoài phạm vi bước 1 (sẽ cập nhật ở bước 3 nếu cần).
- Bước 3 xong: `README.md` (mục Bath tubs) và `AGENTS.md` (Codebase Map `decor.ts`) đã đổi sang show ~75%, `sitLift` 14. Docs checked: đã cập nhật hai chỗ trên, không còn chỗ nào nói "~45%" hoặc "tub 0". Bước 3 không có spec, không chạy Playwright.
- Lưu ý: comment `sitVisibleShare` ở `shared/src/decor.ts:56` vẫn ghi "the tub shows only head and shoulders" (file này nằm ngoài phạm vi bước 3 nên chưa sửa; nên sửa thành "most of the body" ở lần sau).
- Bước 2 xong: thêm test "T144 T1" vào `tests/sit-chair.spec.ts` (sau T143 T1) và dòng mô tả T144 T1 ở đầu file. `npm run typecheck` PASS; `npx playwright test tests/sit-chair.spec.ts -g "T144 T1"` PASS; `npx playwright test tests/sit-chair.spec.ts -g "T126"` PASS (2/2).
- Selectors: không có (bước chỉ viết test cho giao diện đã có: `#username-input`, `#name-form button[type=submit]`, `#lobby-main`, `#create-btn`, `#char-picker`, `#confirm-character-btn` từ helper có sẵn).

## Test status
- Lần chạy cuối: `npx playwright test tests/sit-chair.spec.ts -g "T144 T1"` (1 passed), `-g "T126"` (2 passed).
- Kết quả từng test:
  - T1: PASS
- Fail chi tiết:

## Verify
- `npm run typecheck`: PASS. `npx playwright test tests/sit-chair.spec.ts -g "T144 T1"`: PASS (y = slot - 14, cropHeight 39.5, share 0.75).
- T1 (hình ảnh): PASS. Người ngâm bồn hiện đầu và thân trên phía trên mép bồn; ảnh `.agents/screenshots/task-144-tub-sitter.png` (chụp bằng spec tạm đã xóa; bảng "Sẵn sàng mở quán" che một phần màn hình nhưng bồn ở góc trái vẫn thấy rõ).
- Review: diff khớp plan; comment `sitVisibleShare` lỗi thời trong `shared/src/decor.ts` đã sửa khi review (chỉ comment). Docs đã cập nhật (README, AGENTS).

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
