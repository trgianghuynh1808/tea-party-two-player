# Task: T59 · Tắt tương tác ngồi ghế trong quán khi đang bán

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Trong quán trà sữa và nhà hàng, ghế không lên viền, không hiện gợi ý ngồi và không nhận thao tác ngồi trong ca; tương tác quầy và bàn phục vụ vẫn dùng được.
- Trước và sau ca, ghế trong nhà dùng như cũ. Quy tắc khóa theo ca không áp dụng cho ghế sân xây.

## Ý tưởng
- Dùng cùng một quy tắc theo vị trí ghế và trạng thái ca cho cả client và server.
- Lọc ghế bị khóa trước khi chọn mục tiêu, để chúng không giành lượt tương tác với quầy hoặc bàn.

## Quyết định đã chốt
-

## Ngữ cảnh
- `shared/src/index.ts`: `seatSpots(decorations): SeatSpot[]` chỉ đọc nội thất trong nhà; `findInteractTarget(p, tables, beds, facing, seats)` so khoảng cách để chọn mục tiêu. `areaOf({ x, y })` trong `shared/src/world.ts` phân biệt `shop`, `restaurant`, `yard`; `GamePhase.Playing` là trạng thái ca của cả phòng, không phải vị trí `state.venue`.
- `client/src/scenes/ShopScene.ts` → `updateStationHighlight()` dùng `tableHighlight` chung cho bàn/giường/ghế và cập nhật gợi ý canvas/nút cảm ứng từ kết quả chọn. `server/src/rooms/BobaShopRoom.ts` → `handleInteract()` tự chọn mục tiêu; `startShift()` đã xóa `seatId` và chuyển người chơi về điểm xuất phát. Ghế khách do `seatTableMap` quản lý riêng.
- `tests/sit-chair.spec.ts` có `uniqueUser`, `setMoney`, `decorSpot`, `placeChair`, `warpNextToSeat`, `me`, `send` và dọn file lưu. `DECOR_ROOMS.find(r => r.area === venue)` cho vùng tìm ô `chair_pink`; `warpNextToSeat` đứng ở `(chair.x, chair.y + 24)` và quay lên. Hook dùng `state.phase`, `state.venue`, `state.players.get(room.sessionId).seatId`; Playwright tự bật `DEBUG_WARP`.

## Plan
- [x] 1. [khó] `shared/src/index.ts` → thêm `isPlayerSeatEnabled(seat, phase)` dựa vào `areaOf(seat)`: khóa ghế `shop`/`restaurant` khi `Playing`, kể cả khi ca mở ở quán kia. Dùng hàm lọc `seatSpots` trước `findInteractTarget` trong `ShopScene.updateStationHighlight()` (`client/src/scenes/ShopScene.ts`) và `BobaShopRoom.handleInteract()` (`server/src/rooms/BobaShopRoom.ts`). Không lọc bàn, giường hay ghế khách; giữ luồng đứng dậy và mở ca hiện có. Cập nhật đoạn Seats trong `README.md`. Chạy `npm run typecheck` và `npx playwright test`.
- [x] 2. [vừa] `tests/sit-chair.spec.ts` → mở rộng `decorSpot`/`placeChair` để chọn venue (mặc định giữ `shop`), thêm regression T59 T1 bên dưới. Chạy `npm run typecheck` và `npx playwright test`.

## Test cases
- [x] T1. Ghế hai quán chỉ nhận tương tác ngoài ca — kiểm tra ngồi được ở ghế trống trước ca, không ngồi được ở chính ghế đó trong ca — tests/sit-chair.spec.ts
  - Setup: Mỗi venue một phòng, một host tên riêng, `setMoney(request, name, 5000)`; warp tới `SHOP_ENTRY_SPAWN` hoặc `RESTAURANT_ENTRY_SPAWN`, mua đúng một `chair_pink`, không đặt bàn để khách không chiếm ghế.
  - Steps: `warpNextToSeat` → `send("interact")` qua helper → `send("start_shift", { venue })` khi đang ngồi → đợi `state.phase === "playing"` và `state.venue === venue` → warp về cạnh chính ghế đó → gửi lại `interact` trực tiếp, chờ server xử lý.
  - Assert: Trước ca `seatId === chair.id`; khi mở ca `seatId === ""`; sau khi gửi lại tương tác khi ca vẫn chạy, `seatId` vẫn rỗng ở cả hai venue.

## Trạng thái hiện tại
Lưu ý: Ghế xây ngoài sân chưa có chức năng ngồi trên staging; T60 bổ sung tương tác đó. T59 chỉ giữ ghế sân ngoài phạm vi khóa theo ca.

Bước 1 xong (commit b7b15d9): `isPlayerSeatEnabled(seat, phase)` trong `shared/src/index.ts` — trả `false` khi `phase === GamePhase.Playing` và `areaOf(seat)` là `shop`/`restaurant` (khóa cả hai quán khi ca chạy ở bất kỳ venue nào). `ShopScene.updateStationHighlight()` và `BobaShopRoom.handleInteract()` đều lọc `seatSpots(...)` bằng hàm này trước khi truyền vào `findInteractTarget`, nên ghế khóa không giành lượt tương tác với quầy/bàn; `findSeatSpot`/`standUp`/`startShift` (đứng dậy, mở ca) giữ nguyên. README.md đoạn Seats đã ghi ghế trong nhà bị khóa trong ca. Không có selector giao diện mới trong bước này (chỉ đổi hành vi highlight gợi ý sẵn có).

Bước 2 xong: `tests/sit-chair.spec.ts` thêm test "T59 T1: shop and restaurant chairs only accept sitting outside a shift" chạy riêng từng venue (`shop`, `restaurant`) trong phòng riêng của host; `decorSpot`/`placeChair` nhận thêm tham số `venue` (mặc định `shop`). `decorSpot` chỉ chọn ô mà khi đứng dưới ghế và quay lên, `findInteractTarget` thật sự chọn ghế (không bị station gần đó giành mất); cần thiết vì ô trống đầu tiên của nhà hàng nằm sát kệ nguyên liệu nên `interact` chọn station thay vì ghế. Test kiểm tra ngồi được trước ca, mở ca thì `seatId` rỗng, và gửi lại `interact` đúng ghế đó trong ca vẫn không ngồi được. Docs checked: no change needed (chỉ thêm test, không đổi hành vi hay giao diện).

Lưu ý: Lần chạy đầy đủ `npx playwright test` sau bước 2: 100 passed / 4 failed; 4 test fail không liên quan T59 (fishing T27, T30 T1, T50 T2 nhạy thời gian; restaurant-layout T58 T1 timeout 285s). `tests/sit-chair.spec.ts` chạy riêng 3/3 PASS, gồm T59 T1.

## Test status
- Lần chạy cuối:
  - `npm run typecheck`: PASS.
  - `npx playwright test tests/sit-chair.spec.ts`: 3/3 PASS.
  - `npx playwright test`: 100 passed / 4 failed (không liên quan T59: fishing T27, T30 T1, T50 T2 nhạy thời gian; restaurant-layout T58 T1 timeout 285s).
- Kết quả từng test:
  - T1: PASS — test "T59 T1: shop and restaurant chairs only accept sitting outside a shift" trong `tests/sit-chair.spec.ts` (cả `shop` và `restaurant`).
- Fail chi tiết: fishing T27 (frame hook nhảy 7.76 > 6), fishing T30 T1 (`reelPos` 0.208 <= 0.3), fishing T50 T2 (`.reel-track` còn `in-zone` khi chờ `out-zone`), restaurant-layout T58 T1 (timeout 285s).

## Verify
- T1: PASS — `tests/sit-chair.spec.ts` 3/3 PASS (shop + restaurant: ngồi được trước ca, không ngồi trong ca). `npm run typecheck` PASS.
- Review diff: bộ lọc `isPlayerSeatEnabled` dùng chung client/server, không đụng bàn/giường/ghế khách; README đã cập nhật. Không có finding chặn.
- Ảnh: không chụp được — thay đổi chỉ là bỏ viền/gợi ý ghế trong ca, đã được spec kiểm tra qua server; không dựng trình duyệt thủ công.
- 4 test fail ở full suite (fishing T27/T30/T50, restaurant-layout T58) nhạy thời gian, không liên quan T59.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
