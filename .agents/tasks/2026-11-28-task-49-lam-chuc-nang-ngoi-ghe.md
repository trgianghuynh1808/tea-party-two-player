# Task: làm chức năng ngồi ghế (người chơi ngồi lên ghế)

APPROVED_BY_MANAGER

Verify mode: full
<!-- none: refactor/đổi chữ/không ảnh hưởng UI · light: mặc định · full: luồng người dùng mới, nhiều người dùng, logic đồng bộ -->

## Mục tiêu
- Đứng cạnh ghế (đồ nội thất `role: "seat"`) với tay không, bấm Space → ngồi lên ghế; Space hoặc bấm đi thì đứng dậy ra phía trước ghế (giống giường).
- Mỗi ghế chỉ 1 người; khách NPC không được chọn ghế đang có người ngồi; bán/xóa/dời ghế thì người ngồi đứng dậy/đi theo.

## Ý tưởng
- Bắt chước hệt cơ chế giường: `Player.seatId` (schema) + `seatSpots/findSeatSpot` trong shared, `planSit`, server `sitDown/standUp/updateSitters`, client vẽ người ngồi (ẩn phần chân) trên mặt ghế.
- Ghế dùng chung cờ với giường để không ngồi + nằm cùng lúc: chỉ một trong `bedId`/`seatId` khác rỗng.

## Quyết định đã chốt
-

## Ngữ cảnh
- Giường là mẫu để copy: `shared/src/index.ts` (`BedSpot`, `isBed`, `shopBedSpot`, `bedSpots`, `findBedSpot`, `bedExitPoint`, `findInteractTarget` ~dòng 420-540, `InteractTarget` có `{type:"bed"}`); `shared/src/interaction.ts` (`planLieDown`, `GET_UP_LABEL` ~dòng 245); `shared/src/schema.ts` (`Player.bedId`).
- Server `server/src/rooms/BobaShopRoom.ts`: handler `leave_bed` (~279), chặn `position` khi `player.bedId` (~1341), `lieDown/getUp/findBed/updateSleepers` (~1371-1410), `handleUseDoor` reset `bedId` (~1419), `handleInteract` nhánh bed (~1486-1498), reset `bedId` ~773 và ~1245 (ca mới / rời phòng), `freeSeating()` (~925) chọn ghế cho khách: `taken` set cần thêm ghế có `player.seatId`.
- Ghế: `getDecorationDef(kind)?.role === "seat"` (`shared/src/decor.ts`), chỉ ghế trong shop/restaurant (decor); KHÔNG làm ghế ở sân (yard) trong task này. Ghế có `rotation: "views"` quay 4 hướng: người ngồi quay mặt `down` là đủ.
- Client `client/src/scenes/ShopScene.ts`: `PlayerView.bedId`, `applyBed` (~951, crop sprite + zzz), `placeSleeper` (~976, dùng `bedPillowPoint` trong `DecorController.ts:53`), vòng update ~523 và ~553 (gửi `Messages.LeaveBed` khi bấm di chuyển, resend 500ms), preview hành động ~1147-1190 (`findInteractTarget`, `tableHighlight`, nhãn Space). Đặt người ngồi: container ở tâm mặt ghế (x = ghế.x, y = đáy footprint − ~10), depth = ghế.y + 1, crop phần dưới (ví dụ giữ ~70% thân trên), ẩn `ring`/cup, không có 💤.
- Thêm message `Messages.LeaveSeat: "leave_seat"` (shared/src/index.ts ~71, cạnh `LeaveBed`); có thể gộp `leave_bed` đã có nếu gọn hơn, nhưng cần test đứng dậy khi đi.
- Test: `window.__GAME__` có `room.sessionId`, `room.roomId`, `state.players.get(sid).seatId`, `.x/.y`, `.heldItem`, `state.decorations` (id/kind/x/y/rotation), `send(type, payload)`. Giường chưa có spec riêng; mẫu setup tại `tests/guest-decorate.spec.ts` (`joinAsHost` ở `tests/helpers.ts`, tiền qua admin API `PATCH /admin/users/<name>/money {set}` với `Authorization: Bearer test-admin-token`, `SERVER = TEST_SERVER_URL` từ `tests/ports.ts`; `debug_warp {x,y}` đưa người chơi tới vị trí; `buy_decoration {kind,x,y,rotation}` mua đồ trong shop sau khi `debug_warp` tới `SHOP_ENTRY_SPAWN`; helper chọn chỗ trống `decorSpot` trong guest-decorate spec). Phiên 2 vào bằng `/?test=1&room=<roomId>`. Playwright không import được module TS của server (chỉ import `@boba/shared`).
- Kind ghế dùng test: `chair_pink` (role seat, `shared/src/decor.ts:232`). Mua xong dùng `state.decorations` tìm id.
- Docs: README.md đoạn "Beds" (~dòng 67) thêm đoạn "Seats" tương tự; AGENTS.md Architecture (`Messages` list, Player schema) cập nhật.

## Plan
- [x] 1. [khó] `shared/src/schema.ts` → thêm `@type("string") seatId = ""` vào `Player`; `shared/src/index.ts` → thêm `Messages.LeaveSeat`, `SeatSpot` + `seatSpots(decorations)` + `findSeatSpot(id, decorations)` + `seatExitPoint(seat, tiles?)` (kiểu `bedExitPoint`), thêm `{type:"seat"; seat: SeatSpot}` vào `InteractTarget` và tham số `seats` cho `findInteractTarget` (sau `beds`, mặc định `[]`); `shared/src/interaction.ts` → `planSit({held, occupied})` (nhãn "Ngồi", lỗi "Ghế có người ngồi rồi" / "Đặt ly xuống trước rồi hẵng ngồi") và `STAND_UP_LABEL = "Đứng dậy"`.
- [x] 2. [khó] `server/src/rooms/BobaShopRoom.ts` → handler `leave_seat`; chặn `position` khi `player.seatId`; `sitDown/standUp/findSeat/updateSitters` (gọi cùng chỗ với `updateSleepers`); `handleInteract` xử lý `target.type === "seat"` và đứng dậy khi đang `seatId`; reset `seatId` ở các chỗ reset `bedId` (door, ca mới, rời phòng); `freeSeating()` thêm ghế có người ngồi vào `taken`; không cho ngồi nếu khách NPC đang dùng ghế đó (ghế nằm trong `order.seats` hoặc `seatCooldowns`) → lỗi "Ghế đang có khách".
- [x] 3. [khó] `client/src/scenes/ShopScene.ts` → `PlayerView.seatId`, `applySeat` (crop thân dưới, ẩn ring, mặt `down`), `placeSitter` (đặt tại mặt ghế, depth ghế+1), gửi `Messages.LeaveSeat` khi đang ngồi và bấm di chuyển (resend 500ms như giường), preview Space dùng `seatSpots` + `planSit`/`STAND_UP_LABEL`, highlight ghế bằng `tableHighlight`; nhớ vòng update không cho di chuyển cục bộ khi `seatId` (như `bedId`); ghi dòng `Selectors:`/hook dùng được vào "Trạng thái hiện tại".
- [x] 4. [vừa] `tests/sit-chair.spec.ts` → viết các test T1-T2 bên dưới; chạy `npx playwright test tests/sit-chair.spec.ts`.
- [x] 5. [dễ] `README.md` → thêm mục Ngồi ghế cạnh mục Beds (Space cạnh ghế để ngồi, Space/đi để đứng dậy, 1 người/ghế, khách không dùng ghế có người); `AGENTS.md` → cập nhật Messages (`leave_seat`) và Player state (`seatId`). Chạy `npm run typecheck`.

## Test cases
- [x] T1. Ngồi và đứng dậy — ngồi lên ghế bằng interact, bị khóa di chuyển, đứng dậy bằng `leave_seat` — tests/sit-chair.spec.ts
  - Setup: user duy nhất `p1-${Date.now()}`, `joinAsHost`, 1 phiên; cấp tiền admin API (set 5000); `debug_warp` tới `SHOP_ENTRY_SPAWN`; `buy_decoration` `chair_pink` tại chỗ trống trong shop (dùng `decorSpot`, copy từ guest-decorate.spec); lấy id ghế từ `state.decorations`.
  - Steps: 1. `debug_warp` tới ngay cạnh ghế (x = ghế.x, y = ghế.y + 24) · 2. `send("interact")` · 3. `send("position", {x: ghế.x+60, y: ghế.y+60, direction:"down", teleportSeq})` (lấy `teleportSeq` hiện tại từ player) · 4. `send("leave_seat")`.
  - Assert: sau 2: `player.seatId === id ghế`; sau 3: x/y player không đổi so với trước; sau 4: `seatId === ""` và player không còn đè lên ghế (khoảng cách tới ghế.y ≥ 10).
- [x] T2. Một ghế một người — người thứ 2 bị từ chối khi ghế có người ngồi — tests/sit-chair.spec.ts
  - Setup: như T1 nhưng 2 phiên: host + guest vào bằng `/?test=1&room=<roomId>` (guest username duy nhất), cả hai `debug_warp` cạnh ghế.
  - Steps: 1. host `interact` · 2. guest `interact` · 3. host `leave_seat` · 4. guest `interact`.
  - Assert: sau 1: host `seatId` = id ghế; sau 2: guest `seatId === ""`; sau 3: host `seatId === ""`; sau 4: guest `seatId` = id ghế.

## Trạng thái hiện tại

- Bước 1 xong (commit a102a8f): `Player.seatId` (schema, cạnh `bedId`, comment ghi rõ chỉ một trong bedId/seatId khác rỗng); `Messages.LeaveSeat = "leave_seat"` cạnh `LeaveBed`; mục "Seats (chairs)" trong `shared/src/index.ts` với `SeatSpot` (extends PlacedDecoration: `sit` = {x: ghế.x, y: đáy footprint − 10}, `depth` = ghế.y), `seatSpots(decorations)`, `findSeatSpot(id, decorations)`, `seatExitPoint(seat, tiles?)` = kiểu `bedExitPoint`; `InteractTarget` thêm `{type:"seat"; seat: SeatSpot}`; `findInteractTarget` nhận thêm `seats` (mặc định `[]`, xét sau beds); `planSit({held, occupied})` + `STAND_UP_LABEL = "Đứng dậy"` trong `shared/src/interaction.ts`.
- Lưu ý: tham số `seats` của `findInteractTarget` đặt ở CUỐI chữ ký (sau `facing`, không phải ngay sau `beds`) để server/client chưa truyền seats vẫn biên dịch được ở bước 1; bước 2/3 sẽ truyền vào.
- Lưu ý: thêm nhánh `seat` vào `InteractTarget` làm `server/src/rooms/BobaShopRoom.ts` `handleInteract` (`const def = target.def`) không còn an toàn kiểu, nên bước 1 kèm 1 dòng guard `if (target.type !== "station") return fail(...)` ngay trước dòng đó (chỉ để typecheck xanh, runtime không đổi vì chưa caller nào truyền seats; bước 2 thay bằng nhánh seat thật). Đây là file ngoài plan của bước 1 — ghi lại lý do như quy tắc yêu cầu.
- `npm run typecheck` PASS (server + client) sau bước 1.
- Bước 2 xong (commit 6888dc9): handler `leave_seat` cạnh `leave_bed`; `handlePosition` chặn khi `bedId || seatId`; mục "Seats (chairs)" với `sitDown/standUp/findSeat/updateSitters` (updateSitters gọi ngay sau `updateSleepers` trong `update()`); `handleInteract`: `seatId` → `standUp` (giữ bất biến chỉ một trong bedId/seatId nhờ early-return), truyền `seatSpots(this.state.decorations)` vào `findInteractTarget`, nhánh `seat` chặn "Ghế đang có khách" (ghế trong `order.seats` hoặc `seatCooldowns`) rồi `planSit` (occupied quét `players.seatId`) rồi `sitDown`; guard tạm `target.type !== "station"` của bước 1 đã được thay bằng nhánh seat thật; reset `seatId` cạnh mọi chỗ reset `bedId`: `startShift`, `handleStartFishing` (warp pond), `handleUseDoor`; `freeSeating()` thêm mọi `player.seatId` vào `taken` để khách NPC không chọn ghế có người ngồi.
- Bước 3 xong (commit 9d40d1e): `PlayerView.seatId` (+ init `applySeat` lúc tạo view và trong `onPlayerChanged`); `applySeat` crop giữ 70% thân trên (`SITTER_VISIBLE_SHARE`), ẩn ring, mặt `down`, không 💤 (cup không cần ẩn vì `planSit` yêu cầu tay không); `placeSitter` đặt container tại `seat.sit` (x = ghế.x, y = đáy footprint − 10), depth = ghế.y + 1; vòng update nhánh `view.seatId && placeSitter` như giường (bỏ qua animateWalk/interpolate); `handleInput` gửi `Messages.LeaveSeat` khi bấm đi lúc đang ngồi (resend 500ms, field `lastLeaveSeatAt` riêng); preview: truyền `seatSpots` vào `findInteractTarget`, `tableHighlight` viền ghế (dùng chung nhánh piece), nhãn `STAND_UP_LABEL` khi đang ngồi, `planSit` preview "Ngồi"/lỗi khi cạnh ghế. Di chuyển cục bộ đã bị chặn sẵn vì nhánh `local.bedId || local.seatId` không chạy `stepMovement`.
- Bước 4 xong: `tests/sit-chair.spec.ts` có T1 (ngồi bằng `interact`, gửi `position` lúc đang ngồi bị bỏ qua, `leave_seat` đứng dậy) và T2 (2 phiên: host ngồi, guest `interact` bị từ chối, host đứng dậy rồi guest ngồi được). Dùng lại helper `decorSpot`/`joinAsGuest` kiểu `guest-decorate.spec.ts`, mua `chair_pink` sau `debug_warp` tới `SHOP_ENTRY_SPAWN`, đọc ghế từ `state.decorations`.
- Lưu ý: trong test, sau `debug_warp` tới (ghế.x, ghế.y + 24) phải xoay mặt `up` (gửi `position` cùng toạ độ + `teleportSeq`) trước khi `interact`; nếu để hướng mặc định `down` thì `FACING_BIAS = 30` khiến kệ ly gần đó thắng ghế và người chơi nhặt ly thay vì ngồi. Đây là thao tác setup của test, không đổi code game.
- Selectors: không thêm DOM/id mới (UI vẽ trên canvas Phaser). Hook cho test: `window.__GAME__.state.players.get(<sid>).seatId` (trường schema mới, shared/src/schema.ts), `window.__GAME__.send("interact")`, `window.__GAME__.send("leave_seat")` (Messages.LeaveSeat, shared/src/index.ts), `window.__GAME__.state.decorations` (id/kind/x/y/rotation) để tìm ghế `chair_pink` như task đã ghi.
- Lưu ý: "rời phòng" không cần reset `seatId` riêng vì `onLeave`/`releaseName` xóa hẳn Player khỏi state (giường cũng vậy).
- `npm run typecheck` PASS (server + client) sau bước 1, bước 2, bước 3 và bước 4.
- Bước 5 xong: `README.md` thêm bullet "Seats" ngay sau "Beds" (Space cạnh ghế để ngồi, Space/đi để đứng dậy, 1 người/ghế, khách NPC không chọn ghế đang có người, bán/dời/bắt đầu ca thì đứng dậy hoặc đi theo, kèm `SeatSpot`/`seatSpots`/`findSeatSpot`); `AGENTS.md` Player state ghi `bedId`/`seatId` và danh sách `Messages` thêm `leave_seat`. Docs checked: không còn chỗ nào khác cần sửa.
- `npm run typecheck` PASS (server + client) sau bước 5.

## Test status
- Lần chạy cuối: sau bước 5 chỉ chạy `npm run typecheck` (bước 5 là sửa docs, plan không có lệnh test riêng) — PASS (server + client). Lần chạy test gần nhất: sau bước 4, `npx playwright test tests/sit-chair.spec.ts` → 2 passed (T1 2.8s, T2 5.2s).
- Kết quả từng test:
  - T1: PASS (tests/sit-chair.spec.ts)
  - T2: PASS (tests/sit-chair.spec.ts)
- Fail chi tiết: Lần đầu T1/T2 fail vì `interact` nhặt ly ở kệ ly thay vì ngồi ghế (hướng mặc định `down` + `FACING_BIAS = 30`); sửa bằng cách xoay mặt `up` trong helper `warpNextToSeat` của test.

## Verify
<!-- Bước Verify -->
- Typecheck PASS; toàn bộ e2e 93/93 PASS (gồm T1, T2 của sit-chair).
- T1 PASS: ngồi bằng interact, position bị bỏ qua khi ngồi, leave_seat đứng dậy.
- T2 PASS: một ghế một người, người thứ 2 chỉ ngồi được sau khi người 1 đứng dậy.
- Ảnh: .agents/screenshots/task-49-sit-chair.png (nhãn "[Space] Đứng dậy" hiện khi đang ngồi; bảng chọn ca che mất ghế nên không thấy rõ sprite người ngồi).
- Lưu ý: chưa nhìn rõ sprite người ngồi trên ảnh vì bảng "Sẵn sàng mở quán" phủ lên; logic được kiểm bằng spec.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
