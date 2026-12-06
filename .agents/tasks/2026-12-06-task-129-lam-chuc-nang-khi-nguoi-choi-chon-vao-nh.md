# Task 129: bấm vào nhân vật khác để xem hồ sơ

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Bấm (chuột/chạm) vào nhân vật của người chơi khác trong phòng thì mở popup hồ sơ của họ: tên, avatar, cấp + thanh EXP, lượt chơi, tiền; giao diện giống popup "Hồ sơ nhân vật" của mình.
- Popup tự cập nhật khi chỉ số người đó đổi và đóng được như popup hiện có (nút ✕, Esc, bấm nền).
- Không phá thao tác sẵn có: ở chế độ trang trí/xây dựng, bấm vào người không mở popup; bấm vào nhân vật của mình không đổi gì.

## Ý tưởng
- Server không cần sửa: `Player` schema đã mirror `xp`, `shopShifts`, `restaurantShifts`, `fishingSessions`, `harvests`, `earnedMoney`, `money`, `name`, `character` của cả hai người.
- Tách phần DOM + render của popup trong `ProfilePanel` thành một lớp dùng lại được (`ProfileCard`: nhận một `Player` rồi cập nhật), `ProfilePanel` dùng nó cho mình, một `OtherProfilePopup` dùng nó cho người khác với 300 ms refresh.
- `ShopScene` làm container người chơi từ xa bấm được (hit area chữ nhật quanh thân) và phát `PLAYER_PROFILE_EVENT` (sessionId) qua `game.events`; `main.ts` nghe và mở popup bằng `openModal`.

## Quyết định đã chốt
- Hiện đầy đủ như hồ sơ của mình (gồm số dư ví và tiền đã kiếm), vì là co-op 2 người và dữ liệu đã nằm sẵn trong state đồng bộ.
- Chỉ người chơi khác mới bấm được; không làm gì với nhân vật của mình, NPC nhân viên/đầu bếp, khách.

## Ngữ cảnh
- `client/src/ui/ProfilePanel.ts`: `ProfilePanel(room, sprite: ApplySprite)`, `render()` đọc `room.state.players.get(room.sessionId)` rồi đổ vào `popName/popLevel/popExp/popBar/popShops/popRestaurants/popFishing/popHarvests/popMoney/popEarned` và `sprite(avatar, getCharacter(me.character))`; popup là `div.profile-popup` (CSS `client/src/style.css` ~2220-2300). Dùng `levelFromExp(xp)` → `{ level, into, needed }` từ `@boba/shared`.
- `client/src/main.ts`: ~639-645 tạo `ProfilePanel` và `openModal("👤 Hồ sơ nhân vật", profilePanel.popup)`; `openModal(title, content)` / `closeModal()` ~792-805 (hãy dừng timer của popup người khác trong `closeModal`); `applySprite` đã có trong main.ts; game events nghe như `game.events.on(AREA_EVENT, ...)` ~711; `stopGame()` ~765 dọn `profilePanel`.
- `client/src/scenes/ShopScene.ts`: `interface PlayerView` (~145), `players = new Map<string, PlayerView>()` (~313), `createPlayerView(state, isLocal)` (~1061) tạo `container` gồm bóng, sprite, tên...; hằng `FEET_Y`, `HEAD_Y`, `CHARACTER_BODY_PX`. Các sự kiện scene→DOM khai báo cạnh `AREA_EVENT` (~115). Cờ `this.building` (chế độ xây) ~342; chế độ trang trí do `this.decor` (`DecorController`) giữ: tìm cờ bật/tắt tương ứng (`onDecorateMode` ~440-460). `BuildController`/`DecorController` đã nghe `scene.input` POINTER_DOWN trên toàn scene, nên khi một trong hai chế độ bật phải bỏ qua bấm vào người. Dùng `setInteractive(new Phaser.Geom.Rectangle(...), Phaser.Geom.Rectangle.Contains)` trên container và `useHandCursor`; chỉ gắn khi `!isLocal`.
- `client/src/testHook.ts`: `window.__GAME__` (chỉ với `?test=1`) có `state`, `room`, `send`, `playerRender(sessionId)` (x,y thế giới của chân). Thiếu: toạ độ màn hình của một người để Playwright bấm thật, nên thêm `playerScreenPoint(sessionId): { x: number; y: number } | null` (toạ độ client px của giữa thân nhân vật: dùng `this.cameras.main` + `this.game.canvas.getBoundingClientRect()` và tỉ lệ `rect.width / this.scale.width`; thân cách chân khoảng `-CHARACTER_BODY_PX/2`). Canvas dùng `Phaser.Scale.FIT`.
- Test: helper `joinAsHost(page, username)` (`tests/helpers.ts`); khách vào bằng `page.goto(`/?test=1&room=${roomId}`)` rồi `submitPlayerName(page, name)` (sao chép hàm `joinAsGuest` của `tests/sit-chair.spec.ts:143`); roomId = `__GAME__.room.roomId` của host. Tiền/xp cấp bằng `writeShopSave(name, { version: 1, money: 40, decorations: [], progress: { xp: 45 } })` TRƯỚC khi vào phòng (mẫu `tests/farm.spec.ts` ~1630-1730, test T81; dùng `uniqueUser()` ở đầu file đó). Spec này không import được code client; `levelFromExp`/`getCharacter` import được từ `@boba/shared`. Hai người vào phòng cùng vị trí spawn nên có thể đè lên nhau: trước khi bấm, `send("position", { x, y, ... })` hoặc `debug_warp` bị hạn chế, nên hãy cho một bên đi bằng bàn phím (`keyboard.down("d")`) vài trăm ms rồi đọc `playerScreenPoint` mới; nếu chồng thì chọn người trên cùng khác phía với bên bấm. Popup người khác có `.profile-popup.other`, tiêu đề modal `👤 Hồ sơ của <tên>`.

## Plan
- [x] 1. [vừa] `client/src/ui/ProfilePanel.ts` → tách `ProfileCard` (export): dựng DOM popup (`.profile-popup`, thêm tham số `extraClass`), phương thức `update(player: Player | undefined)` làm đúng phần popup của `render()` hiện tại (tên, avatar chỉ re-apply khi đổi nhân vật, cấp, EXP, 4 lượt chơi, tiền). `ProfilePanel` dùng `ProfileCard` cho popup của mình (giữ nguyên `.profile-popup`, `#profile-button`, mọi text hiện có); thêm class `OtherProfilePopup(room, sessionId, sprite)` có `popup`, `destroy()`, timer 300 ms gọi `card.update(room.state.players.get(sessionId))`, và `name()` trả tên hiện tại. Không đổi hành vi hồ sơ của mình.
- [x] 2. [vừa] `client/src/scenes/ShopScene.ts` → khai báo `export const PLAYER_PROFILE_EVENT = "player-profile"`; trong `createPlayerView` với `!isLocal`: `container.setSize`/`setInteractive` hit rectangle quanh thân (khoảng 50 x 80 px từ đầu tới chân) với `useHandCursor`, `on(GAMEOBJECT_POINTER_DOWN)` → bỏ qua nếu `this.building` hoặc chế độ trang trí đang bật, ngược lại `this.game.events.emit(PLAYER_PROFILE_EVENT, sessionId)`; dọn khi người đó rời (nơi `container.destroy()` hiện có). Thêm method `playerScreenPoint(sessionId)` cho test hook.
- [x] 3. [vừa] `client/src/main.ts` + `client/src/testHook.ts` + `client/src/style.css` → nghe `PLAYER_PROFILE_EVENT`: tạo `OtherProfilePopup`, `openModal("👤 Hồ sơ của <tên>", popup.popup)`, giữ tham chiếu để `closeModal()` và `stopGame()` gọi `destroy()`; nếu người đó rời phòng thì đóng popup. Thêm `playerScreenPoint` vào kiểu `GameTestHook` và `installTestHook`. CSS: chỉ thêm nếu cần cho `.profile-popup.other` (mặc định dùng lại style sẵn). Ghi dòng `Selectors:` vào "Trạng thái hiện tại".
- [x] 4. [vừa] `tests/player-profile.spec.ts` → viết spec cho T1 và T2 (đọc dòng `Selectors:` ở "Trạng thái hiện tại"), rồi chạy `npm run typecheck` và `npx playwright test tests/player-profile.spec.ts`; sửa tới khi qua.
- [x] 5. [dễ] `README.md` + `AGENTS.md` → thêm một câu mô tả tính năng (Gameplay/Controls trong README; mục `ProfilePanel`/`ShopScene` trong Codebase Map của AGENTS.md: `ProfileCard`, `OtherProfilePopup`, `PLAYER_PROFILE_EVENT`, `playerScreenPoint`); xoá chữ nào không còn đúng. Không có gì khác phải đổi thì ghi "Docs checked" vào Trạng thái hiện tại.

## Test cases
- [x] T1. Bấm vào người chơi khác mở hồ sơ của họ — bấm thật vào sprite trong canvas, popup hiện đúng dữ liệu của người đó — tests/player-profile.spec.ts
  - Setup: 2 phiên (2 browser context), user duy nhất mỗi bên. Trước khi vào phòng: `writeShopSave(host, { version: 1, money: 200, decorations: [] })`, `writeShopSave(guest, { version: 1, money: 40, decorations: [], progress: { xp: 45, shopShifts: 3 } })`. Host tạo phòng bằng `joinAsHost`, khách vào bằng roomId.
  - Steps: 1. chờ cả hai thấy `players.size === 2`. 2. Trên trang host: gọi `__GAME__.playerScreenPoint(guestSessionId)` (lấy guestSessionId từ trang khách: `__GAME__.room.sessionId`), rồi `page.mouse.click(x, y)`. 3. Đọc popup. 4. Bấm `#modal-close`.
  - Assert: `#modal` hiện, tiêu đề modal chứa tên khách, `.profile-popup.other .profile-level` = "Cấp 1" (45 EXP < 50), `.profile-exp` = "45 / 50 EXP · tổng 45 EXP", `.profile-stats b` đầu tiên = "3", `.profile-money-list b` = ["$40", "$0"], tên trong popup = tên khách (không phải host). Sau `#modal-close` thì `#modal` ẩn.
- [x] T2. Không mở hồ sơ ở chế độ trang trí và không với chính mình — hai chỗ chặn của bước 2 — tests/player-profile.spec.ts
  - Setup: như T1 (có thể dùng phiên chung trong cùng test nếu tiện, nhưng test phải tự đứng được).
  - Steps: 1. Host bấm nút bật trang trí (nút 🪑, ví dụ `#decorate-btn`, kiểm tra id thật trong `client/index.html`) rồi bấm vào chỗ của khách. 2. Tắt trang trí. 3. Host bấm `playerScreenPoint` của chính mình (`room.sessionId`).
  - Assert: ở cả hai lần `#modal` vẫn `hidden`.

## Trạng thái hiện tại
Bước 1 xong: tách `ProfileCard` + thêm `OtherProfilePopup` trong `client/src/ui/ProfilePanel.ts`; typecheck pass. Bước 1 không nêu spec nên không chạy Playwright. Bước 2 xong: `PLAYER_PROFILE_EVENT`, hit area người chơi khác và `playerScreenPoint(sessionId)` trong `client/src/scenes/ShopScene.ts` (bỏ qua khi `building` hoặc `decor.isEnabled`); typecheck pass, bước 2 không nêu spec nên không chạy Playwright. Bước 3 xong: `main.ts` nghe `PLAYER_PROFILE_EVENT` → `OtherProfilePopup` trong modal (đóng bằng `closeModal()`/`stopGame()`, tự đóng khi người đó rời phòng); `playerScreenPoint` thêm vào `testHook.ts`; không cần CSS mới. typecheck pass; bước 3 không nêu spec nên không chạy Playwright (spec ở bước 4). Docs checked: để bước 5.
Bước 5 xong: README.md (Kinh nghiệm & hồ sơ nhân vật: mô tả bấm nhân vật người khác) và AGENTS.md (mục ProfilePanel/ProfileCard/OtherProfilePopup, ShopScene PLAYER_PROFILE_EVENT, playerScreenPoint) đã cập nhật; typecheck pass; bước 5 không nêu spec nên không chạy Playwright. Docs checked: README + AGENTS đã cập nhật ở trên.
Bước 4 xong: `tests/player-profile.spec.ts` (T1, T2) viết xong; `npm run typecheck` pass; `npx playwright test tests/player-profile.spec.ts` pass 2/2 (chạy 2 lần, ổn định).
Lưu ý: T2 đổi so với plan: chế độ trang trí chỉ bật trong tiệm (`#decorate-btn` disabled ở sân), nên T2 đưa cả hai vào tiệm bằng `debug_warp` (`SHOP_ENTRY_SPAWN`, guest lệch 90 px) trước khi bật trang trí.
Lưu ý: tên đăng nhập tối đa 16 ký tự (`USERNAME_MAX`); spec dùng tên ngẫu nhiên 10 ký tự, vì tên dài hơn bị cắt và lệch với file save.
Lưu ý: `joinAsGuest` trong `tests/sit-chair.spec.ts` (và `submitPlayerName` ở `tests/helpers.ts`) có thể treo khi vào bằng `?room=` vì `#lobby-main` đã ẩn trước khi chờ; spec này dùng bản riêng chờ `window.__GAME__`. Chưa sửa helper chung (ngoài phạm vi task).
Lưu ý: mục tiêu "popup tự cập nhật" chỉ được kiểm bằng code review/Verify bằng mắt, không có e2e (cần đổi xp của người kia giữa chừng).
Selectors: `.profile-popup.other`, `.profile-name`, `.profile-level`, `.profile-exp`, `.profile-stats b`, `.profile-money-list b` (client/src/ui/ProfilePanel.ts); `#modal`, `#modal-title`, `#modal-close` (client/index.html); `window.__GAME__.playerScreenPoint(sessionId)` (client/src/testHook.ts); nút trang trí: kiểm id thật trong client/index.html.
Lưu ý: popup người khác dùng chung class `.profile-name` với popup của mình; trong modal chỉ có một popup nên dùng `.profile-popup.other .profile-name`. Bấm thật vào canvas chưa được chạy thử e2e ở bước 1-3 (spec ở bước 4).

## Test status
- Lần chạy cuối: `npx playwright test tests/player-profile.spec.ts` — 2 passed
- Kết quả từng test:
  - T1: PASS (tests/player-profile.spec.ts, chạy 2 lần)
  - T2: PASS (tests/player-profile.spec.ts, chạy 2 lần)
- Fail chi tiết:

## Verify
- Chạy lại `npm run typecheck` (pass) và `npx playwright test tests/player-profile.spec.ts` (T1 PASS, T2 PASS).
- T1: PASS, bấm thật vào sprite khách mở popup `.profile-popup.other` đúng dữ liệu (Cấp 1, 45/50 EXP, 3 ca quán trà, $40/$0). Ảnh: `.agents/screenshots/task-129-other-profile.png`.
- T2: PASS (chặn ở chế độ trang trí và với chính mình).
- Review diff: không có lỗi chặn; docs README/AGENTS đã cập nhật. Chưa kiểm e2e việc popup tự cập nhật khi chỉ số đổi (code dùng timer 300 ms như hồ sơ của mình).

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
