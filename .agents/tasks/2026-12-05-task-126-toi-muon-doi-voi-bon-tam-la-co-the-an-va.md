# Task: T126 · Bồn tắm có thể ấn vào để ngâm, tối đa 2 người

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Bồn tắm (`bath_tub_empty`, `bath_tub_water`) có thể bấm Space/nút hành động gần bồn để vào ngâm; ra bằng Space hoặc đi bộ như ngồi ghế.
- Một bồn chứa được 2 người cùng lúc (mỗi người một chỗ khác nhau trong bồn); người thứ 3 hoặc người vào khi bồn đầy bị từ chối.

## Ý tưởng
- Dùng lại cơ chế chỗ ngồi (`role: "seat"`, `seatId`, `leave_seat`, khoá trong ca) và mở rộng: `DecorationDef.seatSlots` (các điểm ngồi lệch so với tâm) + field schema `Player.seatSlot`. Ghế thường không có `seatSlots` nên hành vi cũ giữ nguyên.
- Server chọn chỗ trống đầu tiên khi `interact`, bồn đầy thì báo "Bồn tắm đủ người rồi"; client vẽ người chỉ lộ vai và đầu trên mặt nước ở đúng chỗ của mình.

## Quyết định đã chốt
- Cả hai bồn (rỗng và đầy nước) đều ngâm được; bồn là `playerOnly` (khách không bao giờ chọn). Khoá trong ca như mọi ghế trong nhà (`isPlayerSeatEnabled`).
- Hai chỗ: `dx = -22` và `+22` so với tâm bồn (rộng 94). Dev chỉnh `dx`/`dy`/cắt thân sau khi xem hình trong game cho đẹp.

## Ngữ cảnh
- `shared/src/decor.ts`: `DecorationDef` (~dòng 40-55, cạnh `role`, `playerOnly`); bồn ở ~dòng 379: `decor("bath_tub_empty", "Bồn tắm", 120, "bathroom/tub_empty", 94, 30, 48, 0xf2f2f2)` và `bath_tub_water` (width 94, footprint height 30, imageHeight 48; ảnh 260x128, vẽ chính diện: mặt nước nằm nửa trên ảnh, thành bồn phía trước ở nửa dưới).
- `shared/src/index.ts` ~dòng 566-660: `SeatSpot { sit: Vec2; depth }`, `shopSeatSpot`, `yardSeatSpot` (build mode cũng đặt được bồn ngoài sân, id `yard:cx,cy`), `seatSpots`, `findSeatSpot`, `seatExitPoint`, `isPlayerSeatEnabled`. Cần thêm `slots: Vec2[]` vào `SeatSpot` (slot 0 = `sit`, mỗi slot = `sit` + `seatSlots[i]` offset), tính ở cả `shopSeatSpot` và `yardSeatSpot` (cùng một helper). Ghế không có `seatSlots` → `slots = [sit]`.
- `shared/src/interaction.ts` ~dòng 254: `planSit(ctx: { held; occupied })` → "Ghế có người ngồi rồi" / "Ngồi"; thêm tuỳ chọn `soak?: boolean` đổi chữ thành "Bồn tắm đủ người rồi" / "Ngâm bồn". `STAND_UP_LABEL = "Đứng dậy"` (có thể giữ).
- `shared/src/schema.ts` dòng 23: `@type("string") seatId`; thêm `@type("number") seatSlot: number = 0;` ngay sau.
- `server/src/rooms/BobaShopRoom.ts`: `sitDown(sessionId, player, seat)` (~1920) đặt `x,y = seat.sit`; `standUp` (~1932); `updateSitters` (~1953: so `seat.sit` với vị trí, ghế dời thì người dời theo); `handleInteract` nhánh `target.type === "seat"` (~2063): hiện tính `occupied` = có ai khác `seatId === seatId`. Đổi: `slots = target.seat.slots.length`; slot trống đầu tiên = số nhỏ nhất chưa có người trùng `(seatId, seatSlot)`; không còn → `planSit({ occupied: true, soak })`. `sitDown` nhận thêm `slot`, đặt `player.seatSlot = slot` và vị trí `seat.slots[slot]`; `standUp` đặt `seatSlot = 0`. `updateSitters` phải so với `seat.slots[player.seatSlot] ?? seat.sit`.
- `client/src/scenes/ShopScene.ts`: `applySeat` (~1143, cắt sprite theo `SITTER_VISIBLE_SHARE = 0.7`), `placeSitter` (~1160, dùng `seat.sit`), gợi ý nút hành động (~1425, `occupied` tính từ `p.seatId === target.seat.id`), `PlayerView` có `seatId` (~155). Cần: `PlayerView.seatSlot`, `placeSitter` dùng `seat.slots[view.seatSlot] ?? seat.sit`, hint tính đủ chỗ giống server (đếm người cùng `seatId` so với `slots.length`), truyền `soak`. Cắt thân: thêm `DecorationDef.sitVisibleShare?: number` (bồn ~0.45 để chỉ lộ đầu và vai trên mặt nước), `applySeat` dùng nó thay cho hằng số khi có (cần biết kind của ghế: `findSeatSpot(...)?.kind`). Vì `onPlayerChanged` gọi `applySeat` khi đổi `seatId`, cũng phải chạy lại khi `seatSlot` đổi.
- Test facts: `tests/sit-chair.spec.ts` có `joinAsHost`, `joinAsGuest(page, roomId, name)` (guest vào bằng `/?test=1&room=<roomId>`; roomId = `__GAME__.room.roomId`), `setMoney(request, name, 5000)` (admin API, `ADMIN_TOKEN=test-admin-token`), `placeChair(page, venue, kind)` (mua đồ tại ô trống đầu tiên, nhận `kind`), `warpNextToSeat(page, at)`, `faceUp(page)`, `me(page)` (trả `seatId`... KHÔNG có `seatSlot`: thêm `seatSlot: p.seatSlot` vào hàm `me`), `send(page, type, payload)`, `uniqueUser()`; mẫu 2 người: "T2: only one player can sit on a chair..." (dòng ~229); dọn `shopFile`/`userFile` trong `finally`. `debug_warp` có sẵn vì server e2e chạy `DEBUG_WARP=1`. Playwright không import được module TS của server nhưng import `@boba/shared` được. Nút bấm trong game là `interact`; không có selector DOM cho việc ngồi (kiểm bằng `me(page)`).
- Test hook `__GAME__.state.players.get(sessionId)` chứa `seatId`, `seatSlot` (sau bước 1).

## Plan
- [x] 1. [khó] `shared/src/decor.ts` + `shared/src/index.ts` + `shared/src/interaction.ts` + `shared/src/schema.ts` → thêm `seatSlots?: { dx: number; dy: number }[]` và `sitVisibleShare?: number` vào `DecorationDef`; `bath_tub_empty` và `bath_tub_water` thành `{ ...decor(...), role: "seat", playerOnly: true, seatSlots: [{ dx: -22, dy: 0 }, { dx: 22, dy: 0 }], sitVisibleShare: 0.45 }`; `SeatSpot.slots` (helper chung cho `shopSeatSpot` và `yardSeatSpot`); `planSit` nhận `soak?`; `Player.seatSlot`. Chạy `npm run typecheck`.
- [x] 2. [vừa] `server/src/rooms/BobaShopRoom.ts` → `sitDown(…, slot)`, `standUp` reset `seatSlot`, `updateSitters` so với slot, `handleInteract` chọn slot trống đầu tiên và từ chối khi đầy (`soak` = ghế có từ 2 slot trở lên). Chạy `npm run typecheck`.
- [x] 3. [vừa] `client/src/scenes/ShopScene.ts` → `PlayerView.seatSlot`, `applySeat` (cắt thân theo `sitVisibleShare`, chạy lại khi đổi slot), `placeSitter` theo slot, hint "Ngâm bồn" / "Bồn tắm đủ người rồi" đếm đúng số người. Chạy `npm run typecheck`. Mở game (`/?test=1`), mua bồn, ngâm một mình rồi hai người, nhìn bằng mắt người không che thành bồn quá nhiều; chỉnh `dx`/`dy`/`sitVisibleShare` trong `decor.ts` nếu lệch.
- [x] 4. [vừa] `tests/sit-chair.spec.ts` → thêm `seatSlot` vào `me`, viết T1 và T2 theo "Test cases" (đặt cuối file). Chạy `npx playwright test tests/sit-chair.spec.ts -g "T126"`, rồi `npm run typecheck`. Cập nhật `AGENTS.md` (Codebase Map: `seatSlots`/`sitVisibleShare`, `Player.seatSlot`; Messages không đổi) và ghi "Docs checked" vào Trạng thái hiện tại.

## Test cases
- [x] T1. Hai người cùng ngâm một bồn — kiểm tra mỗi người một chỗ khác nhau, ra khỏi bồn độc lập — tests/sit-chair.spec.ts
  - Setup: 2 phiên (host + guest cùng phòng như "T2: only one player can sit on a chair"), user duy nhất, `setMoney(host, 5000)`, host `debug_warp` tới `SHOP_ENTRY_SPAWN`, `placeChair(host, "shop", "bath_tub_water")`.
  - Steps: 1. `warpNextToSeat` cho host và guest, `faceUp` rồi `send("interact")` từ host · 2. cùng thao tác cho guest · 3. host `send("leave_seat")` · 4. guest `send("leave_seat")`.
  - Assert: sau 1 host `seatId === tub.id`, `seatSlot === 0`; sau 2 guest `seatId === tub.id`, `seatSlot === 1`, vị trí `x` của hai người khác nhau ≥ 30; sau 3 host `seatId === ""`, guest vẫn trong bồn; sau 4 guest `seatId === ""`.
- [x] T2. Luật sức chứa chỗ ngồi — bồn có 2 chỗ, ghế thường 1 chỗ, chữ báo khi đầy — tests/sit-chair.spec.ts
  - Setup: test thuần Node (không server), tên bắt đầu "T126 T2"; import `getDecorationDef`, `seatSpots`, `planSit` từ `@boba/shared`.
  - Steps: 1. `seatSpots([{ id: "tub1", kind: "bath_tub_water", x: 300, y: 300, rotation: 0 }, { id: "c1", kind: "chair_pink", x: 100, y: 300, rotation: 0 }])` · 2. `planSit({ held: "", occupied: true, soak: true })` và không có `soak`.
  - Assert: `tub1` có `slots.length === 2`, hai điểm khác `x` (cách nhau 44) và `y` bằng nhau; `c1` có `slots.length === 1` và `slots[0]` bằng `sit`; `getDecorationDef("bath_tub_empty")` cũng `role === "seat"` và `playerOnly === true`; `planSit(soak:true)` trả `{ ok: false, reason: "Bồn tắm đủ người rồi" }`; không `soak` trả "Ghế có người ngồi rồi".

## Trạng thái hiện tại
- Bước 1 xong: `DecorationDef.seatSlots`/`sitVisibleShare` (hằng `TUB_SLOTS` dx -22/+22), hai bồn thành `role: "seat"`, `playerOnly`; `SeatSpot.slots` (helper `seatSlotPoints` cho `shopSeatSpot` và `yardSeatSpot`); `planSit({ soak })`; `Player.seatSlot`. `npm run typecheck` pass. Bước 1 không nêu spec Playwright nên không chạy test.
- Bước 2 xong: `sitDown(…, slot)` đặt `seatSlot` và vị trí `seat.slots[slot]`; `standUp` và các chỗ xoá `seatId` (đổi ca, câu cá, cửa) reset `seatSlot = 0`; `updateSitters` so với `seat.slots[seatSlot] ?? seat.sit`; `handleInteract` chọn slot trống thấp nhất (không tính chính người bấm), đầy thì `planSit({ occupied: true, soak: places >= 2 })`. `npm run typecheck` pass, bước không có spec.
- Bước 3 xong: `ShopScene.ts` có `PlayerView.seatSlot`/`sitShare`; `applySeat(view, seatId, slot)` chạy lại khi đổi slot; `cropSitter` cắt thân theo `sitVisibleShare` của ghế (mặc định 0.7); `placeSitter` đặt theo `seat.slots[seatSlot]` và tự cập nhật crop; hint dùng `soak` và đếm người cùng `seatId` (không tính mình) so với `slots.length`. `npm run typecheck` pass. Xem bằng mắt (spec tạm, đã xoá): bồn đầy nước, host + guest ở slot 0/1 cách nhau 44 px, mỗi người lộ đầu và vai trên mặt nước, thành bồn che phần thân dưới; không cần chỉnh `dx`/`dy`/`sitVisibleShare`.
- Selectors: không đổi DOM (không có selector mới); trạng thái ngâm đọc qua `__GAME__.state.players.get(sessionId).seatId/seatSlot`.
- Lưu ý: tên hai người trong bồn hơi chồng nhau vì hai đầu cách nhau 44 px (chỉ là nhãn tên, không chỉnh).
- Bước 4 xong: `tests/sit-chair.spec.ts` có `seatSlot` trong `me()`, T126 T1 (hai người ngâm một bồn, slot 0/1, rời độc lập) và T126 T2 (`seatSpots`/`planSit`, bồn 2 slot, ghế 1 slot, chữ "Bồn tắm đủ người rồi"). `npx playwright test tests/sit-chair.spec.ts -g "T126"`: 2 passed. `npm run typecheck` pass.
- Selectors: không đổi DOM (không có selector mới); spec đọc `__GAME__.state.players` như cũ.
- Docs checked: AGENTS.md cập nhật (Codebase Map: `shared/src/decor.ts` có `seatSlots`/`sitVisibleShare`, `index.ts` có `SeatSpot.slots`, `schema.ts` có `Player.seatSlot`). README chưa kiểm tra trong bước này (plan không yêu cầu).
- Lưu ý: README chưa được rà soát cho tính năng ngâm bồn; nên kiểm tra mục Gameplay/Controls trước khi merge.
- Lưu ý: `planSit` với `soak` cũng đổi chữ khi tay đang cầm ly ("Đặt ly xuống trước rồi hẵng ngâm bồn"), plan chỉ nêu hai chữ "đủ người"/"Ngâm bồn".

## Test status
- Lần chạy cuối: bước 4: `npx playwright test tests/sit-chair.spec.ts -g "T126"` (2 passed), `npm run typecheck` (pass)
- Kết quả từng test:
  - T1: PASS (tests/sit-chair.spec.ts, "T126 T1")
  - T2: PASS (tests/sit-chair.spec.ts, "T126 T2")
- Fail chi tiết:

## Verify
- Chạy lại: `npm run typecheck` pass; `npx playwright test tests/sit-chair.spec.ts -g "T126"`: T1 PASS, T2 PASS.
- Đọc diff `staging...HEAD`: server chọn slot trống thấp nhất, đầy thì từ chối bằng "Bồn tắm đủ người rồi"; ghế thường giữ nguyên hành vi (1 slot); không có vấn đề chặn.
- Ảnh: `.agents/screenshots/task-126-tub-two-soakers.png` (host và guest cùng ngâm một bồn, thấy hai đầu trên mặt nước; bảng "Sẵn sàng mở quán?" che một phần màn hình). PASS.
- README đã bổ sung mục Bath tubs (Tech Lead, theo Documentation Rules).

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
