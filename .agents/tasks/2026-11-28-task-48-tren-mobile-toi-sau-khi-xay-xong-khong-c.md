# Task: Khách chọn/dời/bán được đồ đã xây và đã đặt (build + decorate)

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Khách (không phải chủ phòng) chọn, dời, xoay, bán được mọi món đã xây trong sân (build mode), giống chủ phòng; chạy được trên mobile (chạm chọn, kéo dời, thả vào 🗑).
- Decorate mode đồng bộ: khách cũng dời/xoay/bán được đồ đã đặt (luật build = decorate).

## Ý tưởng
- Người dùng chốt phương án B: bỏ luật host-only cho move/sell/rotate ở cả build và decorate.
- Server: bỏ kiểm tra host trong `handleMoveTile`/`handleSellTile`/move+sell decoration (vẫn chặn khi đang ca với decorate). Client: bỏ chặn `isHost()` khi chọn/kéo.
- Tiền hoàn bán vẫn về ví chủ phòng (shop của chủ phòng); build của khách vẫn chỉ trên ô trống (`planCellChange` onlyEmpty giữ nguyên).

## Quyết định đã chốt
- Phương án B (người dùng chọn): khách dời/bán mọi món như chủ phòng, cả build lẫn decorate. Tiền hoàn bán 50% vẫn vào ví chủ phòng (không đổi). Khách vẫn không được thay thế/tẩy ô khi xây.

## Ngữ cảnh
- `server/src/rooms/BobaShopRoom.ts`: `handleMoveTile` (~1519) và `handleSellTile` (~1528) hiện trả `InteractFailed` nếu `sessionNames.get(client.sessionId) !== this.hostKey`; chỉ cần giữ `if (!this.hostShop) return;`. `decorateBlockedReason(client, hostOnly)` (~1719) dùng `hostOnly` cho `handleMoveDecoration` (~1737) và `handleSellDecoration` (~1742): bỏ tham số `hostOnly`, các handler gọi `decorateBlockedReason(client)`; vẫn giữ chặn "Đang trong ca". Cập nhật comment doc của các hàm này.
- `client/src/scenes/BuildController.ts`: `onDown` (~146) có `if (!this.isHost()) return;` khi không có tool → bỏ dòng này. `isHost()` (~371) vẫn dùng cho `planCellChange(..., !this.isHost())` (xây trên ô trống cho khách) → giữ hàm, sửa comment. Cập nhật comment đầu lớp (~51 "the host works like...").
- `client/src/scenes/DecorController.ts`: `setDraggable` (~365) dùng `draggable && this.isHost()`, `onDragStart` (~381) có `|| !this.isHost()`: bỏ điều kiện host; xoá `isHost()` (~361) nếu không còn dùng. Nếu có chỗ khác trong file/panel (`client/src/ui/DecorPanel.ts`, rotate/Delete) chặn theo host thì bỏ luôn (grep `host`).
- Không đổi `shared/`. Messages giữ nguyên.
- Sự thật để test: `tests/build-parity.spec.ts` T2 (~138) có "A guest's move_tile is refused" (dùng `sendTile(guest, "move_tile", ...)`, `tilesOf`, `tileKey`, `buildableCells`); `tests/guest-decorate.spec.ts` T2 (~142) có guest move/sell bị từ chối (helpers `send`, `decorationsOf`, `decorSpot`, `moneyOf`, `joinAsGuest`, `setMoney`). Hook: `window.__GAME__.room.roomId`, `.room.sessionId`, `.state.players`. Tiền: admin API `PATCH ${SERVER}/admin/users/<name>/money` header ADMIN_TOKEN=`test-admin-token` body `{set: 500}`. Khách vào: `/?test=1&room=<roomId>` (đã có `joinAsGuest`). Playwright không import được module TS server. Nút Build/Decorate bật ở sân (yard); decorate chỉ ngoài ca.

## Plan
- [x] 1. [vừa] `server/src/rooms/BobaShopRoom.ts` → `handleMoveTile`, `handleSellTile`, `decorateBlockedReason`, `handleMoveDecoration`, `handleSellDecoration`: bỏ kiểm tra chủ phòng cho move/turn/sell (giữ chặn khi không có hostShop và chặn decorate trong ca); cập nhật comment. Chạy `npm run typecheck`.
- [x] 2. [vừa] `client/src/scenes/BuildController.ts` → `onDown` (bỏ `if (!this.isHost()) return;`), comment lớp/`isHost`; và `client/src/scenes/DecorController.ts` → `setDraggable`, `onDragStart`, `isHost` (bỏ chặn host để khách kéo/chọn được). Chạy `npm run typecheck`.
- [x] 3. [vừa] `tests/build-parity.spec.ts` → T2: đổi đoạn "guest's move_tile is refused" thành khách dời được và bán được (xem T1); `tests/guest-decorate.spec.ts` → T2: khách dời và bán được (xem T2). Chạy `npx playwright test tests/build-parity.spec.ts tests/guest-decorate.spec.ts`.
- [x] 4. [dễ] `README.md` → mục Rooms & usernames (~dòng 31) và Decorating & saving (~177-182): sửa câu "moving / turning / selling is host-only"/"the host also moves..." thành cả hai người đều dời/xoay/bán được (khách vẫn chỉ xây trên ô trống; tiền hoàn bán 50% vào ví chủ phòng). Kiểm tra `AGENTS.md` (Architecture dòng BobaShopRoom "moving/turning/selling is host-only", Code Conventions "Decorating the host's shop splits like building…") và sửa cho đúng; ghi "Docs checked" vào Trạng thái hiện tại.

## Test cases
- [x] T1. Khách dời/bán đồ đã xây — khách `move_tile` và `sell_tile` thành công trong build — tests/build-parity.spec.ts
  - Setup: 2 phiên (host `joinAsHost`, guest vào bằng roomId), host có $500 qua admin API, host xây 1 `decor_sofa_lilac` tại ô `a` (rotation 0).
  - Steps: 1. guest `sendTile(guest, "move_tile", {cx:a.cx, cy:a.cy, toCx:c.cx, toCy:c.cy})` 2. guest `sendTile(guest, "sell_tile", {cx:c.cx, cy:c.cy})`.
  - Assert: sau 1: `tilesOf(host)[keyC]` = `decor_sofa_lilac`, `[keyA]` undefined (poll). Sau 2: `tilesOf(host)[keyC]` undefined; ví host tăng thêm 50% giá món.
- [x] T2. Khách dời/bán đồ đã đặt trong decorate — `move_decoration` và `sell_decoration` của khách có hiệu lực — tests/guest-decorate.spec.ts
  - Setup: giống T2 hiện có (host mua 1 món rẻ nhất, guest vào, đều có tiền).
  - Steps: 1. guest `send("move_decoration", {id, x: moved.x, y: moved.y})` 2. guest `send("sell_decoration", {id})`.
  - Assert: sau 1: `decorationsOf(host/guest)` món ở `moved` (poll). Sau 2: `decorationsOf(host)` rỗng.

## Trạng thái hiện tại
- Bước 1 xong: bỏ kiểm tra chủ phòng trong `handleMoveTile`/`handleSellTile`; `decorateBlockedReason` bỏ tham số `hostOnly`, các handler move/buy/sell decoration gọi `decorateBlockedReason(client)` (vẫn chặn khi thiếu hostShop và khi đang ca). `npm run typecheck` PASS.
- Bước 2 xong: `BuildController.onDown` bỏ chặn `isHost()` (giữ `isHost` cho `planCellChange` onlyEmpty); `DecorController.setDraggable`/`onDragStart` bỏ chặn host, xoá `isHost()` không còn dùng. Sửa thêm comment/text cho đúng: `BuildController`, `BuildPanel`, `DecorController`, và ghi chú khách trong `DecorPanel` (mua trừ ví mình, bán hoàn ví chủ phòng) — ngoài 2 file plan nhưng plan cho phép sửa panel liên quan. `npm run typecheck` PASS.
- Bước 3 xong: `build-parity.spec.ts` T2 đổi sang khách dời (C→A, giữ rotation) + bán (hoàn $80 vào ví host = 260), vẫn giữ test chặn ô đã có đồ; `guest-decorate.spec.ts` T2 đổi sang khách dời + bán (đồ rỗng ở cả 2 client). `npx playwright test tests/build-parity.spec.ts tests/guest-decorate.spec.ts` PASS 5/5.
- Bước 4 xong: `README.md` (Rooms & usernames, Restaurant dining room, Decorating & saving) và `AGENTS.md` (Architecture BobaShopRoom, Code Conventions) sửa thành cả hai người dời/xoay/bán được, tiền hoàn bán về ví chủ phòng, khách vẫn chỉ xây trên ô trống. Docs checked: đã cập nhật, không còn câu "host-only" cho move/sell.
- Lưu ý: Nút **Tẩy** (eraser) trong build vẫn chỉ hiện cho chủ phòng; khách không xây đè/tẩy ô (giữ đúng quyết định "khách vẫn không thay thế/tẩy ô khi xây"). Test T1/T2 dùng message phòng; thao tác chạm/kéo trên mobile chưa được kiểm riêng (Verify mode: light).

## Test status
- Lần chạy cuối: bước 3 — `npx playwright test tests/build-parity.spec.ts tests/guest-decorate.spec.ts` → 5 passed (20.0s)
- Kết quả từng test:
  - T1: PASS (`build-parity.spec.ts` T2)
  - T2: PASS (`guest-decorate.spec.ts` T2)
- Fail chi tiết: không có

## Verify
- Cả bộ e2e: 93 passed; typecheck PASS.
- T1: PASS, T2: PASS. Không chụp ảnh: thay đổi là luật quyền (không đổi giao diện); chạm/kéo mobile chưa kiểm riêng.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
