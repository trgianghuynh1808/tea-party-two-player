# Task: Sofa tím oải hương ngồi được

APPROVED_BY_MANAGER

Verify mode: light
<!-- none: refactor/đổi chữ/không ảnh hưởng UI · light: mặc định · full: luồng người dùng mới, nhiều người dùng, logic đồng bộ -->

## Mục tiêu
- Người chơi đứng cạnh "Sofa tím oải hương" (`sofa_lilac`) bấm Space là ngồi lên được, như các sofa khác (sofa kem, sofa xanh trời...).

## Ý tưởng
- `sofa_lilac` là món 4 hướng tạo bằng `viewsDecor(...)` nhưng chưa có `role: "seat"`, nên `seatSpots` bỏ qua nó. Chỉ cần gắn `role: "seat"` (một chỗ ngồi, giống các sofa khác).
- Server và client đã xử lý ghế theo `role`, ghế 4 hướng (ghế mây) đã chạy, nên không cần sửa logic.

## Quyết định đã chốt
-

## Ngữ cảnh
- Người dùng báo (không có ảnh): "ghế sofa tím oải hương chưa có chức năng ngồi".
- `shared/src/decor.ts` ~247, trong nhóm `inCategory("seating", [...])`: `viewsDecor("sofa_lilac", "Sofa tím oải hương", 160, 88, 36, 44, 0xb9a3d6),`. Mẫu ghế có role: `{ ...decor("sofa_cream", ...), role: "seat" }` (~273). Món 4 hướng có role ghế sẵn: ghế mây `chair` (`views: {...}, role: "seat"`, ~210).
- `seatSpots` (`shared/src/index.ts` ~664) lấy mọi decoration có `role === "seat"`; điểm ngồi = `{ x: d.x, y: footprintBottom - 10 }` (`shopSeatSpot`). Footprint đổi theo `rotation` (`footprintOf`), nên ngồi được ở mọi hướng.
- Khách NPC chỉ chọn ghế khi có bàn cạnh (`seatTableMap`, `shared/src/seating.ts`); gắn role seat cho sofa không đổi gì khác.
- `tests/decor-catalog.spec.ts` ~141 có `{ kind: "sofa_lilac", category: "seating" }` (chỉ kiểm danh mục, không kiểm role) nên không bị ảnh hưởng.
- Test: dùng `tests/sit-chair.spec.ts`. Helper có sẵn: `uniqueUser`, `selectAndConfirm(page, "male", "Cậu bé pha thuốc")`, `sessionIdOf`, `setMoney(request, name, 5000)`, `send`, `me` (có `seatId`), `placeChair(page, venue = "shop", kind = "chair_pink")` (trả decoration có `id`,`x`,`y`), `warpNextToSeat(page, chair)`; import sẵn `seatSpots`, `seatSitLift`, `getDecorationDef` từ `@boba/shared`. Mẫu: test "T143 T1" (~624). Playwright không import được module TS của server.
- Giá `sofa_lilac` 160, `setMoney` 5000 là đủ.

## Plan
- [x] 1. [khó] `shared/src/decor.ts` → dòng `viewsDecor("sofa_lilac", ...)` (~247): đổi thành `{ ...viewsDecor("sofa_lilac", "Sofa tím oải hương", 160, 88, 36, 44, 0xb9a3d6), role: "seat" }` (giữ nguyên các tham số). Chạy `npm run typecheck`.
- [x] 2. [vừa] `tests/sit-chair.spec.ts` → thêm test "T145 T1" theo Test cases (bắt chước T143 T1), thêm dòng T145 T1 vào danh sách T-id ở đầu file (~42). Chạy `npx playwright test tests/sit-chair.spec.ts -g "T145 T1"` và `npx playwright test tests/decor-catalog.spec.ts -g "T32"` (chỉ hai lệnh này).
- [x] 3. [dễ] `README.md` (mục Seats ~122: nhắc sofa tím oải hương cũng ngồi được nếu mục có liệt kê loại ghế; nếu không có chỗ nào liệt kê thì không sửa) và `AGENTS.md` (không cần sửa nếu không có chỗ liệt kê). Ghi "Docs checked" vào "Trạng thái hiện tại".

## Test cases
- [ ] T1. Ngồi được lên sofa tím oải hương — sofa có role seat, người chơi bấm interact thì ngồi, điểm ngồi đúng — tests/sit-chair.spec.ts
  - Setup: 1 phiên, host chọn "Cậu bé pha thuốc", user duy nhất, `setMoney` 5000, warp `SHOP_ENTRY_SPAWN`, `placeChair(page, "shop", "sofa_lilac")`.
  - Steps: 1. `warpNextToSeat(page, sofa)` · 2. `send(page, "interact")` · 3. chờ `seatId === sofa.id` · 4. `send(page, "leave_seat")`.
  - Assert: `getDecorationDef("sofa_lilac")?.role === "seat"`; sau interact `seatId === sofa.id`, `seatSlot === 0` và `(await me(page)).y === seatSpots([sofa])[0].sit.y`; sau `leave_seat` thì `seatId === ""`.

## Trạng thái hiện tại
- Bước 1 xong: `sofa_lilac` có `role: "seat"` trong `shared/src/decor.ts`.
- Bước 2 xong: thêm test "T145 T1" cuối `tests/sit-chair.spec.ts` (+ dòng T145 trong header). `npm run typecheck` pass; `sit-chair -g "T145 T1"` pass; `decor-catalog -g "T32"` pass (3/3).
- Bước 3 xong: Docs checked: no change needed. README mục Seats (~122) mô tả chung "furniture với role seat", không liệt kê loại ghế nào; AGENTS.md không liệt kê sofa_lilac hay loại ghế cụ thể. `npm run typecheck` pass. Bước 3 không có spec, không chạy Playwright.
- Lưu ý: không có thay đổi docs; README vẫn nói "chair" trong mục Seats nhưng đó là cách gọi chung cho mọi ghế role seat (sofa gồm cả).
- Lưu ý: lần chạy đầu `decor-catalog -g "T32"` báo EADDRINUSE cổng 2568/5174 (tiến trình không rõ, không kill gì); chạy lại đúng lệnh thì pass, lsof không còn thấy cổng bị chiếm.

## Test status
- Lần chạy cuối: bước 2: typecheck pass; `tests/sit-chair.spec.ts -g "T145 T1"` pass; `tests/decor-catalog.spec.ts -g "T32"` pass (3/3)
- Kết quả từng test:
  - T1: PASS (bước 2)
- Fail chi tiết:

## Verify
- T1 PASS: `npx playwright test tests/sit-chair.spec.ts -g "T145 T1"` chạy lại, pass; `npm run typecheck` pass. Diff chỉ gồm `role: "seat"` cho `sofa_lilac` + test + task file.
- Ảnh: `.agents/screenshots/task-145-sofa-lilac-seated.png` (người chơi ngồi trên sofa tím, gợi ý "[Space] Đứng dậy").

VERIFY: PASS
## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
