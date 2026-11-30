# Task: T60 · Ngồi trên ghế trong khu vực Xây

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Ghế nội thất đã xây ngoài sân có thể ngồi và đứng dậy bằng thao tác hiện có, kể cả khi ca bán đang chạy.
- Giữ luật T59: trong ca, ghế trong cả quán trà sữa lẫn nhà hàng không ngồi được, không hiện viền tương tác hay gợi ý ngồi; ngoài ca vẫn dùng bình thường.

## Ý tưởng
- Dùng vị trí ghế đã xây để vẽ nhân vật ngồi đúng trên ghế, tương tự giường ngoài sân.
- Dùng chung cách chọn ghế giữa game và máy chủ để viền, gợi ý và thao tác luôn khớp nhau.
- Kiểm tra lại ca bán ở cả hai quán và tình huống bán ghế khi đang ngồi.

## Quyết định đã chốt
- Theo T59 (`6547161`), khóa ghế trong nhà ở cả hai quán khi có ca; ghế sân vẫn dùng được. Viền nói ở đây là viền tương tác, không phải viền công cụ Xây/Trang trí.

## Ngữ cảnh
- `shared/src/index.ts`: `seatSpots(decorations)` / `findSeatSpot(id, decorations)` hiện chỉ đọc nội thất trong nhà. Xem `yardBedSpot`, `bedSpots`, `findBedSpot` để đọc `state.tiles` (chỉ lớp `structure`). Với ghế, lấy catalog qua `getBuildTile(kind)?.decor` và `getDecorationDef`; `chair_pink` và `bench_white` đã có `role: "seat"`. `isPlayerSeatEnabled(seat, phase)` chặn vùng `shop`/`restaurant` lúc `GamePhase.Playing`. NPC dùng `seatTableMap(state.decorations)` riêng.
- `client/src/scenes/YardView.ts` vẽ prop tại `propAnchor(cx, cy)` + `PROP_ART_DROP` theo trục y, depth bằng `anchor.y`; hướng lấy từ `state.tileRotations`. Footprint ghế dùng `footprintOf(def, rotation)`; `seatExitPoint` đẩy điểm đứng qua collision của sân. `buildRotationCount` giới hạn hướng hợp lệ.
- `server/src/rooms/BobaShopRoom.ts`: `onShopEvent` đồng bộ tile/hướng; tick đã gọi `updateSitters`, vốn cho đứng dậy khi không còn ghế. `startShift` đưa mọi người vào quán và xóa `seatId`; phải quay lại sân để thử ghế trong ca. `ShopScene.updateStationHighlight` dùng `tableHighlight` cho cả ghế, bàn và giường; đây là Phaser canvas chứ không phải DOM.
- `tests/sit-chair.spec.ts` có `joinAsHost`, `uniqueUser`, `setMoney` (admin API của bộ e2e), `send`, `me`, `roomPhase`, `placeChair` và `warpNextToSeat`; T59 đã thử ghế trong cả hai quán. Hook đọc `__GAME__.tiles()[tileKey(cx, cy, "structure")]`, `__GAME__.state.players.get(__GAME__.room.sessionId).seatId`; `debug_warp` đã bật trong e2e. Xem `buildableCells` ở `tests/build-parity.spec.ts`. Chỉ cần một phiên, không import code server.

## Plan
- [x] 1. [khó] `shared/src/index.ts` → `SeatSpot`, `seatSpots`, `findSeatSpot`, `isPlayerSeatEnabled`: thêm bộ chuyển đổi prop sân có `role: "seat"` theo mẫu giường, dùng ID riêng ổn định theo ô, đọc hướng đã đồng bộ, canh footprint/mặt ngồi theo điểm đặt art và giữ depth prop. Dùng cùng bộ chuyển đổi khi liệt kê và tra ID. Giữ nguyên luồng ghế trong nhà và không đưa ghế sân vào phân chỗ NPC.
- [x] 2. [khó] `server/src/rooms/BobaShopRoom.ts` → `findSeat`, `handleInteract`, `updateSitters`; `client/src/scenes/ShopScene.ts` → `placeSitter`, `updateStationHighlight`: truyền tile và hướng vào các hàm chung; lọc theo ca trước khi chọn đích ở cả hai phía. Dùng viền/gợi ý hiện có, canh viền ghế sân theo footprint và chiều cao art thay vì số cố định trong nhà. Giữ luật tay trống và một người mỗi ghế; khi bán, xóa, thay bằng vật không phải ghế hoặc dời ghế sang ô khác, sitter ở ô cũ phải được giải phóng qua tick hiện có. Không đổi dịch chuyển lúc mở ca hay thông điệp mạng.
- [x] 3. [vừa] `tests/sit-chair.spec.ts` → thêm test `T60 T1` bên dưới bằng helper sẵn có, giữ test T59; chạy `npm run typecheck` và `npx playwright test tests/sit-chair.spec.ts`.
- [x] 4. [dễ] `README.md` → Gameplay, mục Seats: cập nhật chỗ ngồi ngoài sân và phân biệt với khóa ghế trong quán khi đang bán.

## Test cases
- [x] T1. Ghế đã xây dùng được trước và trong ca — ngồi, đứng và hết kẹt khi bán ghế — tests/sit-chair.spec.ts
  - Setup: Một host tên duy nhất, `setMoney(..., 5000)`. Chọn ô trống `canBuildCell` đủ xa cửa và vị trí spawn; bảo đảm điểm dưới `propAnchor` 24 px vẫn ở sân. Đóng phiên, dọn file fixture bằng `shopFile`/`userFile` như các test cũ.
  - Steps: Gửi `build_tiles` với `tool: "decor_chair_pink"`, `x0=x1=cx`, `y0=y1=cy`, `rotation: 0`. `debug_warp` tới dưới ghế, gửi `interact`, rồi `leave_seat`. Gửi `start_shift` với `{ venue: "shop" }`, chờ `playing`, warp lại đúng điểm cạnh ghế và gửi `interact`. Sau đó gửi `sell_tile` với `{ cx, cy }` khi đang ngồi.
  - Assert: Tile lớp structure ban đầu là `decor_chair_pink`; trước ca `seatId` trỏ tới ghế sân đúng ô và trở về `""` sau `leave_seat`. Trong ca, `seatId` lại đúng bằng ID trước đó. Sau bán, tile biến mất và `seatId` về `""` trong khi phase vẫn là `playing`.

## Trạng thái hiện tại
- Bước 1 xong (commit `1ecd6a7`): `shared/src/index.ts` có `yardSeatSpot` theo mẫu `yardBedSpot` — id per-cell `YARD_SEAT_PREFIX` ("yard:cx,cy"), hướng đọc qua `RotationGetter` mới, footprint xoay theo `footprintOf(def, rotation)`, mặt ngồi canh theo `propAnchor + PROP_ART_DROP`, depth = anchor y. `seatSpots(decorations, tiles?, rotations?)` và `findSeatSpot(id, decorations, tiles?, rotations?)` dùng cùng bộ chuyển đổi; ghế trong nhà, `isPlayerSeatEnabled` và `seatTableMap` (NPC) giữ nguyên. `npm run typecheck` PASS. Bước 1 không có lệnh test riêng trong plan nên chưa chạy playwright.
- Bước 2 xong (commit `6309c97`): `BobaShopRoom.findSeat`/`handleInteract` truyền `state.tiles` + `state.tileRotations` (vẫn lọc `isPlayerSeatEnabled` trước khi chọn đích); `updateSitters` giải phóng sitter khi ghế sân bị bán/xóa/thay/dời (id per-cell hết tra được). `ShopScene` thêm getter `tileRotations`, `placeSitter` tra ghế sân, `updateStationHighlight` liệt kê ghế sân và canh viền bed/seat theo `imageHeight` + footprint thay vì số cố định. Không đụng dịch chuyển lúc mở ca (`startShift`) hay thông điệp mạng. `npm run typecheck` PASS.
- Bước 2 không có lệnh test riêng trong plan nên chưa chạy playwright (bước 3 sẽ có `npx playwright test tests/sit-chair.spec.ts`).
- Bước 3 xong (commit sau bước này): `tests/sit-chair.spec.ts` có thêm test `T60 T1` (giữ nguyên T1/T2/T59): chọn ô sân bằng `yardSeatCell` (canBuildCell, cách cửa/spawn ≥ 200 px, điểm dưới `propAnchor` 24 px vẫn trong sân), xây `decor_chair_pink`, ngồi/đứng trước ca, mở ca `start_shift {venue:"shop"}`, quay lại ghế ngồi trong ca, rồi `sell_tile {cx,cy}` khi đang ngồi và kiểm tra tile mất + `seatId` về `""` khi phase vẫn `playing`. `GameHook` thêm `tiles()`/`tilesOf`; `warpNextToSeat` nhận điểm `{x,y}` để dùng chung cho ghế trong nhà và ghế sân. `npm run typecheck` PASS; `npx playwright test tests/sit-chair.spec.ts` PASS 4/4 (24.1s).
- Bước 4 xong (commit sau bước này): `README.md` mục Seats nói rõ ngồi được cả ghế xây ngoài sân, và trong ca chỉ ghế trong nhà (quán trà sữa + nhà hàng) bị khóa (không viền/gợi ý/ngồi), ghế sân vẫn dùng được; bán/xóa/dời ghế giải phóng người ngồi. `npm run typecheck` PASS. Bước 4 không có lệnh test riêng trong plan nên không chạy playwright. Docs đã rà: AGENTS.md không cần đổi (không mô tả chi tiết hành vi ghế/giường).
- Còn lại: Verify chưa chạy.
- Lưu ý: bước 3 chỉ chạy đúng spec `tests/sit-chair.spec.ts` theo plan, không chạy toàn bộ bộ test; các spec khác chưa được chạy lại trong lượt này. Verify (kiểm tra trực quan viền/gợi ý ngồi trong ca ở cả hai quán) chưa được thực hiện.

## Test status
- Lần chạy cuối: `npx playwright test tests/sit-chair.spec.ts` (sau bước 3) — 4 passed (24.1s).
- Kết quả từng test:
  - T1: PASS (`T60 T1` trong tests/sit-chair.spec.ts; T1/T2/T59 cũ vẫn PASS)
- Fail chi tiết: không có.
- Bước 4 (README) không có lệnh test riêng; chỉ chạy `npm run typecheck` (PASS).

## Verify
- Cả bộ e2e: 102 passed, 3 failed (`fishing.spec.ts` T27 / T30 T1 / T50 T2). Ba test này không ổn định: chạy lại trên `staging` cũng fail ngẫu nhiên, không liên quan ghế. `sit-chair.spec.ts` 4/4 PASS. `npm run typecheck` PASS.
- T1: PASS (spec). Ảnh nhân vật ngồi trên ghế sân trong ca (HUD hiện `[Space] Đứng dậy`): `.agents/screenshots/task-60-yard-seat.png`.
- Chưa kiểm bằng mắt viền/gợi ý ghế trong quán trà sữa và nhà hàng lúc có ca; luật này đã được spec T59 cover.
- Lưu ý: 3 test câu cá (T27, T30 T1, T50 T2) fail ngẫu nhiên cả trên staging, nên xử lý riêng.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
