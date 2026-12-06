# Task: T131 · Hành động nằm ăn vạ (bat_girl, potion_boy), nút cạnh nút Múa

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Cô bé dơi (`bat_girl`) và Cậu bé pha thuốc (`potion_boy`) có thêm nút "😭 Ăn vạ" ở góc trái dưới, cạnh nút "💃 Múa"; bấm thì nhân vật nằm lăn trên sàn đạp chân (4 khung riêng), bấm lại hoặc đi, ngồi, nằm giường, tương tác, múa thì dừng.
- Người chơi kia thấy cảnh ăn vạ (đồng bộ qua server); nhân vật khác không có nút và server từ chối.

## Ý tưởng
- Làm đúng theo mẫu T130 (múa): sheet ngang 4 khung cho mỗi nhân vật (`bat_girl_tantrum.png`, `potion_boy_tantrum.png`), `shared/src/tantrum.ts` (`TANTRUM_SHEETS`, `canTantrum`), `Player.tantrum`, `Messages.Tantrum`.
- Server: `handleTantrum` đảo cờ, múa và ăn vạ loại trừ nhau; mọi chỗ đang tắt `dancing` cũng tắt `tantrum`. Client: vẽ khung ăn vạ khi `tantrum && !moving && !bedId && !seatId`, nút DOM `#tantrum-btn`.
- Hai nút xếp trong một thanh `#action-bar` ở góc trái dưới (flex) để không đè nhau.

## Quyết định đã chốt
-

## Ngữ cảnh
- Ảnh nguồn: `.agents/attachments/T131/req-1.jpg` (1280x714, nền trắng, pixel art, KHÔNG có chữ). Hàng trên = bat_girl, hàng dưới = potion_boy; mỗi hàng 4 khung nằm lăn trên sàn, từ trái sang phải: nằm ngửa tay ôm đầu, nằm ngửa đạp chân + vung nắm đấm, nửa nằm chống tay gào khóc đạp chân, nằm sấp đập tay chân. Khung rộng khoảng 280-300 px, cao khoảng 230 px (nằm ngang, đầu bên trái, chân bên phải), có vạch chuyển động nhỏ cạnh tay/chân. Hàng trên chiếm y≈40-295, hàng dưới y≈440-690, cắt hàng ở y≈360. Có hình lấp lánh xám (watermark) góc dưới phải của khung cuối hàng dưới (khoảng x 1150-1185, y 595-630): tô lại như `WATERMARK_BOX` trong `build_dance_sheets.py`. Dev phải COPY ảnh vào `client/assets-src/characters/tantrum-original.jpg` (thư mục đính kèm bị xoá khi ship).
- Mẫu cần bám: `client/assets-src/characters/build_dance_sheets.py` (xoá nền trắng, cắt khung theo khoảng trống rộng nhất trên trục x, `shrink`, assert vừa khung). Khác với múa: 4 khung (cắt 3 khoảng trống), khung nằm ngang nên khung đầu ra `TANTRUM_FRAME_W=80` x `TANTRUM_FRAME_H=64`, sheet 320x64; MỘT hệ số scale chung cho cả hàng sao cho khung rộng nhất rộng 66 px; chân/phần thấp nhất của hàng nằm ở hàng pixel `feetRow=61`, mỗi khung căn giữa ngang và giữ độ cao tương đối với đáy thấp nhất của hàng. Giữ vạch chuyển động nếu cắt sạch được. Ghi ra `client/public/assets/characters/bat_girl_tantrum.png`, `potion_boy_tantrum.png`; mở bằng Read để kiểm tra mắt.
- Mẫu T130 (toàn bộ đã có trên staging, đọc để làm tương tự):
  - `shared/src/dance.ts` (`DanceSheet`, `DANCE_SHEETS`, `canDance`), export ở `shared/src/index.ts` ~dòng 28, `Messages.Dance` ~dòng 81; `Player.dancing` ở `shared/src/schema.ts` ~dòng 28.
  - `server/src/rooms/BobaShopRoom.ts`: `messages.dance` ~349, `handleDance` ~1994; `player.dancing = false` ở `handleStartFishing` (~1688), `handlePosition` (~1893, chỉ khi dịch chuyển > 0.5 px), `lieDown` (~1904), `sitDown` (~1949), `handleUseDoor` (~2008), `handleInteract` (~2077). Thêm helper `stopEmotes(player)` (đặt `dancing=false; tantrum=false`) và dùng ở mọi chỗ đó (riêng `handlePosition` giữ điều kiện dịch chuyển). `handleDance` khi bật phải đặt `tantrum=false`; `handleTantrum` khi bật đặt `dancing=false`; từ chối giống `handleDance` (không `canTantrum`, `bedId`/`seatId`/`hookState`, hoặc `fishPhase === "fishing"` ở `areaOf(player) === "pond"`).
  - `client/src/scenes/ShopScene.ts`: nạp sheet ~386 và `setFilter(NEAREST)` ~431 (thêm texture ăn vạ ở cả hai), `PlayerView` có `dancing/danceActive/danceClock` ~185, tạo view ~1154, `onPlayerChanged` ~1309 (`view.dancing = player.dancing`), `setCharacterFrame` ~1292 (bỏ qua khi đang vẽ khung đặc biệt), `animateWalk` gọi `syncDance` ~1354, `syncDance`/`stopDance` ~1369-1396, `update` ~639 (`stopDance` khi nằm/ngồi). Thêm `tantrum/tantrumActive/tantrumClock`, `syncTantrum` (gọi ngay sau `syncDance`; origin `(0.5, feetRow/frameHeight)`, scale `CHARACTER_BODY_PX / bodyHeight`, vòng khung theo `TANTRUM_FPS`); `stopDance` hiện trả sprite về sheet đi bộ: cho dùng lại cho cả hai (ví dụ tách hàm `restoreWalkSprite`). Chú ý `animateWalk` return sớm khi một trong hai đang vẽ.
  - `client/src/scenes/characterArt.ts` ~16: thêm `tantrumKey(id)` trả `char-tantrum-<id>` (cùng dạng `danceKey`).
  - `client/src/testHook.ts` ~20: `PlayerRenderInfo.textureKey` đã có; chỉ cập nhật chú thích (`char-tantrum-<id>`).
  - `client/src/ui/DanceButton.ts` (poll 100 ms, đọc `room.state?.players?.get(...)` an toàn khi state chưa có `players`): tạo `TantrumButton.ts` tương tự, nhãn "😭 Ăn vạ" / "⏹ Dừng ăn vạ", gửi `Messages.Tantrum`, điều kiện hiện giống nút Múa nhưng dùng `canTantrum`. Nối trong `client/src/main.ts` (~94 lấy nút `$("tantrum-btn")`, ~117 biến, ~641 khởi tạo, ~782 huỷ).
  - `client/index.html` ~76: nút `#dance-btn` đang nằm trong `.game-wrap`; bọc cả hai nút vào `<div id="action-bar" class="action-bar">` (nếu `#action-bar` đã có thì dùng lại, không tạo trùng). `client/src/style.css` ~1581: `.dance-btn` đang `position:absolute; left:12px; bottom:12px`; chuyển vị trí cho `.action-bar` (`position:absolute; left:12px; bottom:12px; z-index:30; display:flex; gap:8px; flex-wrap:wrap`) và để nút chỉ giữ kiểu (đặt tên chung `.action-btn` cho cả hai, giữ `.dance-btn` nếu test dùng). Thanh `[hidden]` con vẫn ẩn bằng `display:none`. Nút >= 44 px cao.
- Test facts (`tests/dance.spec.ts` đã có sẵn helper cục bộ: `uniqueUser`, `selectAndConfirm`, `joinAsGuest`, `send`, `sessionIdOf`, `dancingOf`, `renderOf`, `framesSeen`; không export): host chọn `Cô bé dơi` (`female`), khách `Cậu bé pha thuốc` (`male`), khách vào bằng `/?test=1&room=<roomId>`. Hook: `window.__GAME__.playerRender(sessionId)` → `{ x, y, frame, moving, textureKey }` (KHÔNG phải `playerRenderInfo`), `window.__GAME__.state.players.get(id)`, `.room.sessionId`, `.room.roomId`, `.send(type, payload)`. Playwright không import được module TS của server/shared. `joinAsHost` (`tests/helpers.ts`) dùng nhân vật mặc định, không thuộc nhóm có sheet ăn vạ.
- Selectors dự kiến: `#tantrum-btn` (nhãn "😭 Ăn vạ" / "⏹ Dừng ăn vạ"), `#dance-btn`. Bước giao diện ghi lại dòng `Selectors:` ở "Trạng thái hiện tại" khi xong; bước test ĐỌC dòng đó trước.

## Plan
- [x] 1. [vừa] `client/assets-src/characters/build_tantrum_sheets.py` → copy `.agents/attachments/T131/req-1.jpg` vào `client/assets-src/characters/tantrum-original.jpg`, viết script (header mô tả như `build_dance_sheets.py`, bám các thông số ở Ngữ cảnh), chạy ra `client/public/assets/characters/bat_girl_tantrum.png` và `potion_boy_tantrum.png` (320x64, 4 khung 80x64); mở 2 PNG bằng Read kiểm tra mắt (nền trong suốt, không cắt cụt tay/chân, không dính khung bên cạnh, không còn lấp lánh xám).
- [x] 2. [khó] `shared/src/tantrum.ts` (mới: `TantrumSheet`, `TANTRUM_SHEETS` cho `bat_girl` và `potion_boy`, `canTantrum`, `TANTRUM_FPS = 5`, `TANTRUM_FRAME_W/H`) + `shared/src/index.ts` (export, `Messages.Tantrum: "tantrum"`) + `shared/src/schema.ts` (`Player.tantrum`) + `server/src/rooms/BobaShopRoom.ts` (`messages.tantrum`, `handleTantrum`, helper `stopEmotes`, múa và ăn vạ loại trừ nhau). Chạy `npm run typecheck`.
- [x] 3. [khó] `client/src/scenes/ShopScene.ts` (nạp texture + NEAREST, `PlayerView.tantrum*`, `syncTantrum`, dùng chung hàm trả sprite về sheet đi bộ), `client/src/scenes/characterArt.ts` (`tantrumKey`), `client/src/testHook.ts` (chú thích), `client/src/ui/TantrumButton.ts` (mới), `client/index.html` (`#action-bar` bọc `#dance-btn` + `#tantrum-btn`), `client/src/style.css`, `client/src/main.ts` (khởi tạo/huỷ nút). Chạy `npm run typecheck`. Ghi dòng `Selectors:` vào "Trạng thái hiện tại".
- [x] 4. [vừa] `tests/dance.spec.ts` → thêm T1, T2 của task này (tên test bắt đầu bằng `tantrum`), đọc dòng `Selectors:` trước, tái dùng helper trong file. Chạy `npx playwright test tests/dance.spec.ts -g "tantrum"`, rồi `npx playwright test tests/dance.spec.ts -g "dance"` để chắc nút Múa vẫn chạy sau khi đổi bố cục.
- [x] 5. [dễ] `README.md` + `AGENTS.md`: README mục Gameplay và Controls (nút Ăn vạ cạnh nút Múa, hai nhân vật, cách dừng); AGENTS.md: `tantrum` trong `Messages`, `Player.tantrum`, `tantrum.ts` trong Codebase Map, `build_tantrum_sheets.py` trong `client/assets-src`. Ghi "Docs checked" vào "Trạng thái hiện tại".

## Test cases
- [x] T1. Ăn vạ hai người — nút hiện đúng nhân vật, bấm thì ăn vạ, người kia thấy, múa và đi thì dừng — tests/dance.spec.ts
  - Setup: 2 browser context như test múa T130: host `Cô bé dơi` tạo phòng, khách `Cậu bé pha thuốc` vào bằng `?room=`; tên duy nhất.
  - Steps: 1. Host: `#tantrum-btn` hiện, nhãn "😭 Ăn vạ", `playerRender(hostId).textureKey` = `char-bat_girl`. 2. Click `#tantrum-btn`. 3. Khách chờ `players.get(hostId).tantrum === true`. 4. Cả hai trang: `textureKey` thành `char-tantrum-bat_girl`, `framesSeen` >= 2 giá trị khung trong ~1 s. 5. Nhãn đổi "⏹ Dừng ăn vạ"; click `#dance-btn` ở host: `tantrum === false`, `dancing === true` ở cả hai trang, `textureKey` = `char-dance-bat_girl`. 6. Click `#tantrum-btn` lại (đang múa): `dancing === false`, `tantrum === true`. 7. Click `#tantrum-btn` lần nữa: `tantrum === false`, `textureKey` về `char-bat_girl`. 8. Click ăn vạ rồi host giữ phím `d` ~400 ms: `tantrum` về `false`.
  - Assert: như trên; `#tantrum-btn` của khách (potion_boy) cũng hiện; `#dance-btn` và `#tantrum-btn` cùng hiện, không chồng nhau (`boundingBox` của hai nút không giao nhau).
- [x] T2. Nhân vật không ăn vạ được — không có nút, server từ chối — tests/dance.spec.ts
  - Setup: 1 phiên, `joinAsHost` (nhân vật mặc định).
  - Steps: 1. Kiểm tra `#tantrum-btn` ẩn. 2. `window.__GAME__.send("tantrum")`, chờ 500 ms.
  - Assert: `#tantrum-btn` không hiển thị; `state.players.get(sessionId).tantrum === false`.

## Trạng thái hiện tại
- Bước 1 xong: `client/assets-src/characters/build_tantrum_sheets.py` + `tantrum-original.jpg`; đã sinh `bat_girl_tantrum.png`, `potion_boy_tantrum.png` (320x64, 4 khung 80x64, nền trong suốt, kiểm tra bằng mắt: không cắt cụt tay/chân, không dính khung bên cạnh, lấp lánh xám đã xoá). Hệ số scale mỗi hàng: bat_girl 0.214, potion_boy 0.217; đáy thấp nhất ở hàng pixel 61.
- Lưu ý: vì watermark nhô lên khỏi viền thân ở khung cuối potion_boy, script trả phần nhô ra đó về nền (không chỉ tô màu gần nhất).
- Bước 2 xong: `shared/src/tantrum.ts` (`TANTRUM_SHEETS`, `canTantrum`, `TANTRUM_FPS=5`, `TANTRUM_FRAME_W/H`), `Messages.Tantrum`, `Player.tantrum`, server `handleTantrum` + `stopEmotes` (thay mọi chỗ tắt `dancing`), múa và ăn vạ loại trừ nhau. `npm run typecheck` PASS; bước không có spec.
- Bước 3 xong: `ShopScene` (nạp texture ăn vạ + NEAREST, `PlayerView.tantrum/tantrumActive/tantrumClock`, `syncTantrum` sau `syncDance`, `restoreWalkSprite` dùng chung cho `stopDance`/`stopTantrum`), `characterArt.tantrumKey`, `TantrumButton.ts` mới, `#action-bar` bọc hai nút, `.action-bar`/`.action-btn` trong CSS (`.dance-btn` giữ làm class phụ trong HTML), `main.ts` khởi tạo/huỷ. `npm run typecheck` PASS; bước không có spec.
- Selectors: #action-bar, #dance-btn, #tantrum-btn (nhãn "😭 Ăn vạ" / "⏹ Dừng ăn vạ"), class .action-btn (client/index.html, client/src/style.css, client/src/ui/TantrumButton.ts). Texture: `char-tantrum-<id>` qua `window.__GAME__.playerRender(sessionId).textureKey`.
- Lưu ý: chưa mở trình duyệt xem hình ăn vạ trong game (chưa có spec, bước 4 mới viết test); canh chỉnh kích thước/vị trí sprite nằm (scale theo `bodyHeight`=60 / `feetRow`=61) chưa được xác nhận bằng mắt.
- Bước 4 xong: `tests/dance.spec.ts` có thêm `tantrum T1` và `tantrum T2` (helper `tantrumOf`, tái dùng helper có sẵn). Đã chạy `npx playwright test tests/dance.spec.ts -g "tantrum"` (2 PASS) và `-g "dance"` (4 PASS, gồm cả 2 test tantrum vì tên có chữ "dance" không; nút Múa vẫn chạy OK).
- Lưu ý: tên test T1 tantrum có chữ "dance" trong mô tả nên `-g "dance"` chạy luôn cả hai test tantrum; kết quả vẫn đúng.
- Lưu ý: T1 chỉ kiểm tra sprite ăn vạ của bat_girl (khung đổi, >= 2 khung); chưa kiểm tra potion_boy vẽ đúng sheet, và chưa xem bằng mắt hình ăn vạ trong game (scale/vị trí).
- Bước 5 xong: README (Gameplay: mục **Ăn vạ**; Controls: dòng Tantrum) và AGENTS.md (`tantrum` trong Messages, `Player.tantrum`, `tantrum.ts` trong Codebase Map, `build_tantrum_sheets.py` trong `client/assets-src`). `npm run typecheck` PASS; bước chỉ sửa tài liệu nên không chạy spec.
- Docs checked: đã cập nhật README và AGENTS.md theo T131.

## Test status
- Lần chạy cuối: bước 5 chỉ chạy `npm run typecheck` (PASS, bước sửa tài liệu, không có spec). Lần chạy spec trước: bước 4 `npx playwright test tests/dance.spec.ts -g "tantrum"` (2 PASS) và `-g "dance"` (4 PASS)
- Kết quả từng test:
  - T1: PASS (tests/dance.spec.ts, "tantrum T1")
  - T2: PASS (tests/dance.spec.ts, "tantrum T2")
- Fail chi tiết:

## Verify
- `npm run typecheck`: PASS. `npx playwright test tests/dance.spec.ts`: 4 PASS (dance T1/T2, tantrum T1/T2).
- T1 PASS, T2 PASS (spec). Hai nút Múa và Dừng ăn vạ nằm cạnh nhau, không chồng.
- Xem bằng mắt: bat_girl và potion_boy cùng ăn vạ, sprite nằm trên sàn đúng cỡ, texture `char-tantrum-bat_girl` / `char-tantrum-potion_boy`, khung đổi. Ảnh: `.agents/screenshots/task-131-tantrum-both.png`.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
