# Task: T58 — Hủy món đang cầm khi hết ca

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Khi ca ở nhà hàng hoặc tiệm trà tự hết giờ, mọi người chơi trong phòng lập tức hết món đang cầm, kể cả nguyên liệu và ly/đĩa rỗng.
- Chỉ hủy đồ trên tay; giữ nguyên đồ đã đặt trên quầy, số liệu và chia tiền cuối ca.

## Ý tưởng
- Dọn đồ trên tay trong luồng kết thúc ca chung của hai địa điểm.
- Dùng đồng bộ sẵn có để món biến mất trên màn hình của cả chủ phòng và khách.

## Quyết định đã chốt
-

## Ngữ cảnh
- `BobaShopRoom.update(dt)` gọi `endShift()` khi `shiftTimeLeft` về 0. `endShift()` hiện đặt `GamePhase.Ended`, dọn order và gọi `splitEarnings()`. `startShift(venue: Venue)` đã dùng `player.heldItem = EMPTY_HAND` (`""`) trên `state.players`. `ShopScene` đã nghe thay đổi `heldItem` và gọi `applyHeldItem`.
- `tests/helpers.ts`: `joinAsHost(page, username)`; dùng `uniqueUser`, `joinRoomAsGuest` có sẵn trong `tests/restaurant-layout.spec.ts`. Khách vào `/?test=1&room=<roomId>` trong context riêng; lấy ID qua `__GAME__.room.roomId`, lấy từng người bằng `__GAME__.state.players.get(sessionId)` với `sessionId` đọc từ `__GAME__.room.sessionId` của từng phiên. Không cần cấp tiền hay seed save.
- `__GAME__.send("start_shift", { venue })`: `"shop"` / `"restaurant"`. `__GAME__.send("debug_warp", { x, y })` có sẵn trên server Playwright; chờ state phản ánh tọa độ trước khi `send("interact")`. Dùng tọa độ thế giới từ `STATIONS` (`cup_shelf`, `cup_shelf_2`, `counter_1`) và `RESTAURANT_STATIONS` (`r_crate_potato`, `r_crate_egg`); đứng cách cạnh trạm ~22 px, kiểm tra `findNearestStationDef(điểm, direction)?.id` nếu cần chọn cạnh không bị trạm khác ưu tiên. Đọc đồ trên quầy qua `state.stations.get("counter_1").item`.
- `playwright.config.ts` chuyển env của lệnh chạy xuống server test riêng; `SHIFT_SECONDS` ghi đè thời lượng mặc định 240 giây. Không đổi cấu hình chạy toàn suite.

## Plan
- [x] 1. [dễ] `server/src/rooms/BobaShopRoom.ts` → `endShift()`: đặt `heldItem = EMPTY_HAND` cho mọi entry trong `state.players` trong cùng lượt kết ca; giữ nguyên dọn order, chia tiền và trạng thái quầy. Chạy `npm run typecheck` và `npx playwright test`.
- [x] 2. [vừa] `tests/restaurant-layout.spec.ts` → thêm test `T58 T1` theo kịch bản dưới; chạy hai ca song song trong hai phòng để khi chạy toàn suite chỉ phải chờ một lượt đồng hồ. Đặt timeout riêng cho test ≥ 270 giây và timeout poll hết ca ≥ 250 giây để lệnh mặc định cũng chạy được. Chạy `npm run typecheck`, `SHIFT_SECONDS=25 npx playwright test tests/restaurant-layout.spec.ts -g "T58 T1"` và `npx playwright test`.
- [x] 3. [dễ] `README.md` → Gameplay, đoạn mô tả cuối ca: ghi một câu về việc mất món đang cầm ở cả hai địa điểm. Đối chiếu `AGENTS.md` và ghi kết quả kiểm tra tài liệu vào trạng thái task.

## Test cases
- [x] T1. Hết giờ dọn tay ở cả hai địa điểm — kiểm tra tay chủ/khách và không dọn ly trên quầy — tests/restaurant-layout.spec.ts
  - Setup: Ba context với tên riêng: chủ và khách cùng phòng nhà hàng, một chủ trong phòng tiệm trà độc lập; đóng các context sau test.
  - Steps: Chuẩn bị xong hai phòng rồi bắt đầu hai ca bằng hook và chờ `phase === "playing"`. Ở nhà hàng, warp chủ đến `r_crate_potato`, khách đến `r_crate_egg`, cho từng người tương tác lấy nguyên liệu. Ở tiệm trà, lấy ly từ `cup_shelf`, đặt lên `counter_1`, rồi lấy ly khác từ `cup_shelf_2`. Chờ đồng hồ của từng phòng tự về 0, không bấm mở ca mới.
  - Assert: Trước hết giờ, chủ/khách nhà hàng lần lượt cầm `"food:potato"` / `"food:egg"`, chủ tiệm trà cầm `"cup"` và `counter_1.item === "cup"`. Sau hết giờ, hai phòng báo `phase === "ended"` và `shiftTimeLeft === 0`; cả hai phiên nhà hàng thấy tay của cả hai người là `""`, tay chủ tiệm trà là `""` và ly trên `counter_1` vẫn là `"cup"`.

## Trạng thái hiện tại
- Bước 1 xong: `endShift()` (`server/src/rooms/BobaShopRoom.ts`) đặt `player.heldItem = EMPTY_HAND` cho mọi người trong `state.players` ngay sau khi dọn order; việc chia tiền và dọn quầy giữ nguyên. `npm run typecheck` PASS.
- Bước 2 xong: thêm `T58 T1` ở cuối `tests/restaurant-layout.spec.ts`, chạy ba context (chủ + khách nhà hàng cùng phòng, chủ tiệm trà phòng riêng), hai ca chạy song song. Test warp + xoay mặt đúng trạm, lấy `food:potato` / `food:egg`; tiệm trà lấy ly ở `cup_shelf`, đặt lên `counter_1`, lấy ly thứ hai ở `cup_shelf_2`, rồi chờ cả hai đồng hồ tự về 0. Timeout test 285 giây, timeout chờ hết ca 260 giây; `npm run typecheck` PASS, test đích PASS (33.8 giây với `SHIFT_SECONDS=25`), toàn suite PASS.
- Lưu ý: lần chạy toàn suite đầu tiên có 1 FAIL ngoài phạm vi — `sit-chair.spec.ts: T2` kẹt ở `warpNextToSeat` (hướng bị client ghi đè `up` → `down`, timeout 10 giây); chạy lại toàn suite thì PASS. Đây là flaky sẵn có của helper đó, không sửa vì ngoài plan.
- Bước 3 xong: `README.md` (Gameplay, ngay sau đoạn cuối ca) thêm câu "When the shift ends, everyone's hands are emptied in both the tea shop and the restaurant; items already on counters, machines or shelves stay where they are." Đã đối chiếu `AGENTS.md`: phần Architecture/Codebase Map chỉ mô tả chung trạng thái người chơi và luồng ca, không nêu chi tiết dọn tay cuối ca nên không cần sửa (`Docs checked: AGENTS.md no change needed`). `npm run typecheck` PASS.
- Selectors: không có (bước này chỉ thêm spec, không đổi giao diện).

## Test status
- Lần chạy cuối: `npx playwright test` toàn suite — 103 PASS, 0 FAIL (lần chạy lại; lần đầu 102 PASS, 1 FAIL flaky `sit-chair T2`, đã chạy lại và PASS).
- Lần chạy đích: `SHIFT_SECONDS=25 npx playwright test tests/restaurant-layout.spec.ts -g "T58 T1"` — 1 PASS (33.8 giây).
- Kết quả từng test:
  - T1: PASS (`tests/restaurant-layout.spec.ts`, `T58 T1`)
- Fail chi tiết:
  - Không còn fail ở lần chạy cuối.
  - Lần chạy đầu: `sit-chair T2: only one player can sit on a chair...` — `warpNextToSeat` thấy hướng `"down"` thay vì `"up"` (client ghi đè báo hướng sau teleport); chạy lại toàn suite thì PASS, ngoài phạm vi task.

## Verify
- typecheck PASS; toàn suite 102 PASS, 1 FAIL flaky `sit-chair T2` (ngoài phạm vi; chạy lại riêng 2 lần đều PASS).
- T1 (tay trống khi hết ca ở nhà hàng và tiệm trà, ly trên quầy giữ nguyên): PASS.
- Không chụp ảnh: spec đã đọc state tay người chơi; thay đổi chỉ ở logic server.
Lưu ý: `sit-chair T2` flaky sẵn có (hướng bị client ghi đè sau teleport).

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
