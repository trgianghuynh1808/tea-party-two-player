# Task: Xin vào phòng (ngược với mời)

APPROVED_BY_MANAGER

Verify mode: full

## Mục tiêu
- Người chơi ở sảnh bấm "Xin vào" trên phòng người khác; chủ phòng thấy popup Đồng ý / Từ chối.
- Chủ đồng ý → người xin tự vào phòng (dùng token mời một lần sẵn có); từ chối → người xin thấy thông báo ở sảnh.

## Ý tưởng
- Người xin gửi `request_join {roomId}` qua PresenceRoom; server chuyển `join_request` tới host của phòng đó (qua kết nối game room của host).
- Host trả lời bằng message `respond_join {target, accept}` tới game room; accept dùng lại logic `handleInvitePlayer` (tạo token, `sendInvite`) với cờ `auto: true` để client người xin vào luôn, không hiện popup mời.
- Từ chối / không hợp lệ → server gửi `join_request_result {ok:false, reason}` cho người xin qua presence.

## Quyết định đã chốt
-

## Ngữ cảnh
- Hiện luồng mời: `shared/src/index.ts` (`Messages.InvitePlayer`, `ServerEvents.Invite/InviteResult`, `InvitePlayerMessage`, `InviteResultEvent`), `shared/src/lobby.ts` (`InvitePayload { from, roomId, roomName, token }`).
- `server/src/rooms/PresenceRoom.ts`: map `online` (key → Client), `sendInvite(targetKey, payload): boolean`, `messages = { list_online }`; dùng callback đăng ký (`registerSeatLookup`) để tránh import vòng — làm tương tự: thêm `registerJoinRequestHandler((roomId, fromName, fromKey) => string | undefined /* lỗi */)` và `sendToPlayer(key, event, payload): boolean` để PresenceRoom không import BobaShopRoom.
- `server/src/rooms/BobaShopRoom.ts`: `handleInvitePlayer(client, payload)` (~dòng 465) kiểm tra host qua `this.sessionNames.get(client.sessionId) !== this.hostKey`, phòng đầy, đã trong phòng, rồi `invites.set` + `sendInvite`. Tách phần "cấp token + push" thành hàm dùng chung, thêm tham số `auto`. Cần một registry module-level `roomId → BobaShopRoom` (hoặc dùng `matchMaker.getLocalRoomById`) để PresenceRoom tìm được phòng; room tìm host client để gửi `ServerEvents.JoinRequest {from}`. Lưu pending request (key người xin, hết hạn ~60s) trong room; `respond_join` chỉ hợp lệ nếu có pending và gửi từ host; kiểm tra phòng chưa đầy.
- Server phải chặn: phòng không tồn tại, phòng đầy, đã ở trong phòng đó, tự xin phòng của mình, spam (một pending cho mỗi người xin mỗi phòng).
- Client `client/src/main.ts`: `renderRooms()` (~dòng 206) đang đặt nút "Riêng tư" disabled cho phòng không phải của mình → đổi thành nút "Xin vào" (enabled khi `!busy`, phòng chưa đầy, `presenceRoom` đã kết nối); bấm → `presenceRoom.send(Messages.RequestJoin, {roomId})`, hiện `lobbyStatus.textContent = "Đã gửi lời xin vào…"`. Đưa trạng thái pending vào `key` render cache. Presence handlers ở `syncPresence()` (~dòng 712): thêm `room.onMessage(ServerEvents.JoinRequestResult, ...)` hiện lý do từ chối vào `lobbyStatus`. `acceptInvite(payload)` (~dòng 682): nếu `payload.auto` thì gọi thẳng, không qua popup (trong `room.onMessage(ServerEvents.Invite, ...)`). Game room: `currentRoom.onMessage(ServerEvents.JoinRequest, ...)` → popup mới.
- UI mới: `client/src/ui/JoinRequestPopup.ts` mô phỏng `client/src/ui/InvitePopup.ts` (overlay cố định, constructor(root, onRespond(target, accept))). Thêm `<div id="join-request-popup" class="invite-popup" hidden></div>` cạnh `#invite-popup` trong `client/index.html` (~dòng 95); id nút `#join-request-accept`, `#join-request-decline`; nội dung có tên người xin. Nhiều request: hàng đợi, hiện lần lượt (hoặc request mới thay cũ — chọn đơn giản). Popup ẩn khi rời phòng/stopGame.
- Sự thật để test: `window.__GAME__.room.roomId`, `window.__GAME__.state.roomName`, `window.__GAME__.state.players.size`. Server e2e chạy `DEBUG_WARP=1` nên onAuth cho vào mọi phòng — test kiểm UI/luồng, không kiểm từ chối token. Playwright không import được module server TS. Phiên thứ 2 ở sảnh: dùng `stayInLobby(page, name)` như `tests/invite.spec.ts` (copy helper hoặc xuất ra `tests/helpers.ts`); host: `joinAsHost(page, name)` từ `tests/helpers.ts`. Dòng phòng trong sảnh: `.room-item` lọc theo tên phòng, nút `button` trong đó. Không cần tiền/Build/Decorate.
- Selectors (chốt sẵn, bước client phải đúng): nút `.room-item button` có chữ "Xin vào"; popup `#join-request-popup`, `#join-request-accept`, `#join-request-decline`; thông báo từ chối ở `#lobby-status` chứa "từ chối".
- `invite.spec.ts` T2 hiện kỳ vọng nút "Riêng tư" disabled → phải cập nhật sang "Xin vào" (enabled).

## Plan
- [x] 1. [khó] `shared/src/index.ts` + `shared/src/lobby.ts` + `server/src/rooms/PresenceRoom.ts` + `server/src/rooms/BobaShopRoom.ts`: thêm `Messages.RequestJoin = "request_join"` (presence, payload `RequestJoinMessage {roomId}`), `Messages.RespondJoin = "respond_join"` (game room, `RespondJoinMessage {target, accept}`), `ServerEvents.JoinRequest` (`JoinRequestEvent {from}`, gửi host) và `ServerEvents.JoinRequestResult` (`{roomName?, ok, reason?}`, gửi người xin), `InvitePayload.auto?: boolean`. Server: handler `request_join` ở PresenceRoom → BobaShopRoom (pending + push cho host), handler `respond_join` ở BobaShopRoom (accept → token + `sendInvite` với `auto: true`; từ chối → `JoinRequestResult` ok:false), tách logic cấp token dùng chung với `handleInvitePlayer`. Chạy `npm run typecheck`.
- [x] 2. [vừa] `client/src/ui/JoinRequestPopup.ts` (mới) + `client/index.html` + `client/src/main.ts` (+ CSS dùng lại class `invite-popup-*`): nút "Xin vào" trong `renderRooms`, gửi `RequestJoin`, popup host, trả lời `RespondJoin`, hiển thị từ chối ở `lobbyStatus`, `auto` invite tự vào phòng. Ghi lại dòng `Selectors:` thật vào "Trạng thái hiện tại". Chạy `npm run typecheck`.
- [x] 3. [vừa] `tests/join-request.spec.ts` (mới) + `tests/invite.spec.ts`: viết T1, T2; sửa T2 cũ của invite.spec.ts (nút giờ là "Xin vào", enabled). Chạy `npx playwright test tests/join-request.spec.ts tests/invite.spec.ts`. Đọc dòng `Selectors:` trong Trạng thái hiện tại nếu khác ngữ cảnh.
- [x] 4. [dễ] `README.md` (+ `AGENTS.md` mục Architecture/Codebase Map): cập nhật mô tả sảnh (nay có "Xin vào", host duyệt), message mới, file `JoinRequestPopup.ts`; xoá câu "only an invite gets you in" cho đúng.

## Test cases
- [x] T1. Xin vào được chấp nhận — guest xin, host đồng ý, guest vào cùng phòng — tests/join-request.spec.ts
  - Setup: 2 browser context; `host-<ts>` dùng `joinAsHost`; `guest-<ts>` ở sảnh (`/?test=1`, nhập tên, `#lobby-main` hiện). Tên duy nhất, ≤16 ký tự.
  - Steps: 1. lấy `roomName` từ host `__GAME__.state.roomName` · 2. guest click nút "Xin vào" trong `.room-item` có roomName · 3. host: chờ `#join-request-popup` · 4. host click `#join-request-accept`.
  - Assert: popup host chứa tên guest; sau accept, guest có `__GAME__`, `room.roomId` guest = host, host `state.players.size` = 2, popup host ẩn; guest không thấy `#invite-popup`.
- [x] T2. Xin vào bị từ chối — host từ chối, guest ở lại sảnh với thông báo — tests/join-request.spec.ts
  - Setup: như T1.
  - Steps: 1. guest click "Xin vào" · 2. host click `#join-request-decline`.
  - Assert: `#lobby-status` của guest chứa "từ chối"; guest không có `__GAME__`; host `players.size` = 1; nút "Xin vào" dùng lại được (enabled).

## Trạng thái hiện tại
- Bước 1 xong (commit 9350438): shared thêm `Messages.RequestJoin`/`RespondJoin`, `ServerEvents.JoinRequest`/`JoinRequestResult` (+ types `RequestJoinMessage`, `RespondJoinMessage`, `JoinRequestEvent`, `JoinRequestResultEvent`), `InvitePayload.auto?`. PresenceRoom: `registerJoinRequestHandler` (callback pattern như `registerSeatLookup`, không import vòng), `sendToPlayer`, handler `request_join` (lỗi → gửi `JoinRequestResult ok:false` cho người xin). BobaShopRoom: registry module-level `rooms` (roomId → room, set trong onCreate / delete trong onDispose), pending `joinRequests` (60s, một pending mỗi người xin, hết hạn lazy), `handleJoinRequest` chặn: đã trong phòng / phòng của mình / phòng đầy / spam / host không online; `handleRespondJoin` (chỉ host, pending còn hạn): decline → `JoinRequestResult` chứa "Chủ phòng đã từ chối lời xin vào phòng", accept → `pushInvite(key, auto:true)` (token dùng chung với `handleInvitePlayer`, đã tách thành `pushInvite`).
- Lưu ý: bước 1 chỉ là protocol + server; luồng end-to-end chưa chạy được vì client (bước 2) chưa làm — presence vẫn chưa có nút "Xin vào" để thử.
- Lưu ý: thứ tự kiểm tra trong `handleJoinRequest` là "đã trong phòng" trước "phòng đầy" (plan liệt kê chặn đủ các trường hợp, không chốt thứ tự).
- Bước 2 xong (commit 0575fc2): `JoinRequestPopup.ts` mới (mô phỏng InvitePopup, dùng lại CSS `invite-popup-*`, request mới thay request đang hiển thị); `index.html` thêm `#join-request-popup` cạnh `#invite-popup` (CSS `[hidden] { display:none !important }` sẵn có nên `root.hidden` hoạt động, không cần CSS mới); `main.ts`: nút "Xin vào" trong `renderRooms` (enabled khi `!busy` + phòng chưa đầy + `presenceRoom` đã kết nối; disabled khi đang pending phòng đó), `requestJoin()` gửi `Messages.RequestJoin` + hiện "Đã gửi lời xin vào…", `lobbyNotice` giữ lý do từ chối qua các lần poll (clear khi bấm lại hoặc `showLobby`), pending/`!!presenceRoom` đưa vào render-cache key, presence handler `JoinRequestResult` (ok:false → hiện reason), `Invite` với `auto` → `acceptInvite` thẳng không qua popup, game-room handler `JoinRequest` → `joinRequestPopup.show`, `stopGame()` → `joinRequestPopup.hide()`.
- Bước 3 xong: `tests/join-request.spec.ts` mới viết T1 (guest bấm "Xin vào" → host thấy `#join-request-popup` chứa tên guest → accept → guest có `__GAME__` cùng `room.roomId`, host `players.size` = 2, popup ẩn, guest không thấy `#invite-popup`) và T2 (host decline → `#lobby-status` guest chứa "từ chối", guest không có `__GAME__`, host `players.size` = 1, nút "Xin vào" enabled lại). `tests/invite.spec.ts` T2 cũ đổi kỳ vọng từ nút "Riêng tư" disabled sang "Xin vào" enabled (kèm comment đầu file). Helper `stayInLobby` copy vào spec mới (helpers.ts không đổi).
- Lưu ý: lần chạy đầy đủ đầu tiên bị treo ở `page.goto` của trang guest (test T2 join-request timeout 60s, không rõ nguyên nhân); đã kill các server test 2568/5174 do chính lần chạy đó để lại rồi chạy lại — T2 một mình PASS và lần chạy lại đủ 4 test cũng PASS. Có thể là flake môi trường, chưa thấy tái diễn.
- Selectors: `.room-item button` chữ "Xin vào" (client/src/main.ts `renderRooms`), `#join-request-popup` (client/index.html, show/hide từ client/src/ui/JoinRequestPopup.ts), `#join-request-accept`, `#join-request-decline` (client/src/ui/JoinRequestPopup.ts), `#lobby-status` (client/index.html, ghi bởi client/src/main.ts).
- Bước 4 xong: `README.md` mô tả nút "Xin vào" + popup host duyệt ở sảnh (thay câu "only an invite gets you in"), nêu token mời cấp qua **Mời** hoặc duyệt **Xin vào**, presence room phục vụ cả ask-to-join. `AGENTS.md`: Architecture (PresenceRoom push invite + join request/answer, BobaShopRoom pending `joinRequests` 60s + `request_join`/`respond_join`, Messages mới), Codebase Map (`JoinRequestPopup.ts`, main.ts ask-to-join, PresenceRoom `registerJoinRequestHandler`/`sendToPlayer`, `shared/src/index.ts` events mới, `lobby.ts` `InvitePayload.auto`). Docs checked: đã xoá câu "only an invite gets you in"; câu về token chỉ chủ phòng cấp vẫn đúng (cấp qua **Mời** hoặc duyệt **Xin vào**), không còn chỗ nào ghi "Riêng tư".

## Test status
- Lần chạy cuối: sau bước 4 (docs), `npm run typecheck` (server + client) PASS; bước 4 không có lệnh test riêng theo plan. Lần chạy test gần nhất (sau bước 3): `npx playwright test tests/join-request.spec.ts tests/invite.spec.ts` PASS 4/4 (join-request T1, T2 + invite T1, T2).
- Lưu ý: lần chạy đầy đủ đầu tiên treo ở `page.goto` của guest (join-request T2 timeout), đã dọn server test do lần đó để lại và chạy lại PASS; xem "Trạng thái hiện tại".
- Kết quả từng test:
  - T1 (join-request): PASS
  - T2 (join-request): PASS
- Fail chi tiết: -

## Verify
- `npm run typecheck`: PASS. Cả bộ e2e `npx playwright test`: 91/91 PASS.
- T1 (xin vào được chấp nhận): PASS (spec).
- T2 (xin vào bị từ chối): PASS (spec).
- Giao diện popup host: PASS, ảnh `.agents/screenshots/task-47-join-request-popup.png`.
- Review diff: không có phát hiện chặn; docs (README/AGENTS) đã cập nhật.
VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
