# Task: T130 · Hành động múa cho bat_girl và potion_boy (nút ở góc trái dưới)

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Chỉ nhân vật `bat_girl` và `potion_boy` có nút "💃 Múa" ở góc trái dưới khung game; bấm thì nhân vật nhảy bằng 6 khung hình riêng, bấm lại (hoặc đi, ngồi, nằm, tương tác) thì dừng.
- Người chơi kia trong phòng nhìn thấy điệu múa (đồng bộ qua server).
- Nhân vật khác không có nút, server từ chối nếu bị gửi lệnh múa.

## Ý tưởng
- Cắt ảnh nguồn thành 2 sheet múa ngang 6 khung (`bat_girl_dance.png`, `potion_boy_dance.png`), khung cố định 72x96 để hằng số biết trước.
- `shared/src/dance.ts` có catalog `DANCE_SHEETS` + `canDance(id)`; schema `Player.dancing` (boolean) + message `Messages.Dance` (toggle). Server tự tắt múa khi người chơi di chuyển, ngồi, nằm, qua cửa, tương tác, câu cá.
- Client: `ShopScene` đổi sprite sang texture múa khi `dancing` và đang đứng yên; nút DOM `#dance-btn` trong `.game-wrap` (góc trái dưới), hiện theo `canDance` của người chơi local.

## Quyết định đã chốt
-

## Ngữ cảnh
- Ảnh nguồn: `.agents/attachments/T130/req-1.jpg` (1280x714, nền trắng, pixel art). Hàng trên = bat_girl (mũ tai dơi, cánh, áo tím), hàng dưới = potion_boy (áo choàng tím); mỗi hàng 6 khung điệu múa từ trái sang phải (đứng, vẫy tay, nhún, nhảy tay giơ cao, nháy mắt, giơ 2 tay). Khung 4 (hàng nào cũng vậy) là cú nhảy, chân rời đất. Dev phải COPY ảnh vào `client/assets-src/characters/dance-original.jpg` (thư mục đính kèm bị xoá khi ship).
- Tách khung: không chia đều 6 cột (cánh/tay khung 4 vượt ranh giới); chiếu foreground lên trục x và cắt ở 5 khoảng trống rộng nhất, hoặc dùng connected components như `build_staff_sheet.py`. Hàng cắt quanh y≈320. Mẫu xoá nền trắng + gán nhãn: `client/assets-src/characters/build_staff_sheet.py` (`WHITE_MIN`, `ndi.label`) và `client/assets-src/tools/cutout_white.py`.
- Sheet đầu ra: 1 hàng, 6 cột, mỗi khung `DANCE_FRAME_W=72` x `DANCE_FRAME_H=96`, căn giữa ngang, đường chân (đáy thấp nhất của hàng) ở hàng pixel 91 (`feetRow`). Một hệ số scale chung cho cả hàng sao cho khung 0 (đứng) cao 60 px (bằng `bodyHeight` 60 của sheet đi bộ); giữ độ cao tương đối của từng khung so với đáy thấp nhất để cú nhảy vẫn lơ lửng. Script phải assert mọi khung vừa 72x96. Ghi ra `client/public/assets/characters/bat_girl_dance.png` (432x96) và `potion_boy_dance.png`. Pillow, NumPy, SciPy đã dùng được (xem header các tool khác).
- Đi bộ hiện tại: `characterKey(id)` = `char-<id>` trong `client/src/scenes/characterArt.ts`; sheet đi bộ nạp ở `ShopScene.preload` (~dòng 375) và `setFilter(NEAREST)` ở ~dòng 417 (thêm texture múa vào cả hai chỗ). Sprite người chơi tạo ở `ShopScene.createPlayerView` (~1081): `.setOrigin(0.5, character.feetRow / character.frameHeight)`, scale `CHARACTER_BODY_PX / character.bodyHeight`; khung chọn bởi `setCharacterFrame(view, column)` và `animateWalk(view, dt)` (~1318, tính `view.moving`). `PlayerView` là interface ở ~150, trạng thái gốc từ `Player` schema qua `onPlayerChanged` (~1283) — nhớ gọi cập nhật `dancing` ở cả `createPlayerView` lẫn `onPlayerChanged`. Khi `dancing && !view.moving && !bedId && !seatId`: đổi `sprite.setTexture(danceKey(id))` (thêm `danceKey = (id) => \`char-dance-${id}\`` vào `characterArt.ts`), origin `(0.5, feetRow/frameHeight)` theo khung múa, vòng khung 0..5 theo `DANCE_FPS`; ngược lại trả lại texture/origin/khung đi bộ (`setTexture(characterKey(character.id))`, origin cũ). Với người chơi local, `moving` đúng ngay khi bấm phím nên múa tắt ngay, không chờ server.
- Server: `messages` map ở `server/src/rooms/BobaShopRoom.ts` ~dòng 329 (thêm `dance: (client) => this.handleDance(client)`); `handlePosition` ~1856 (tắt múa khi `resolved` lệch vị trí cũ > 0.5 px, KHÔNG tắt khi chỉ đổi hướng); `lieDown` / `sitDown` / `handleStartFishing` (~1679) / `handleInteract` (~2053) / `use_door` handler: đặt `player.dancing = false`. `handleDance` refuse nếu `!canDance(player.character)`, `player.bedId || player.seatId || player.hookState`, hoặc `fishPhase === "fishing"` ở khu `areaOf(player) === "pond"`; còn lại đảo `player.dancing`. Cũng tắt múa khi người chơi rời phòng thì không cần (Player bị xoá).
- Shared: `Messages` ở `shared/src/index.ts` ~62 (thêm `Dance: "dance"`), schema `shared/src/schema.ts` class `Player` (thêm `@type("boolean") dancing: boolean = false;`), export `dance.ts` từ `shared/src/index.ts` cùng chỗ các export khác. `shared/src/dance.ts`:
  ```ts
  export interface DanceSheet { sheet: string; frameWidth: number; frameHeight: number; frames: number; feetRow: number; bodyHeight: number }
  export const DANCE_FPS = 6;
  export const DANCE_SHEETS: Record<string, DanceSheet> = { bat_girl: {...}, potion_boy: {...} }; // 72x96, 6, feetRow 91, bodyHeight 60
  export const canDance = (id: string) => id in DANCE_SHEETS;
  ```
- UI: `client/index.html` có `<div class="game-wrap" id="game-wrap">` chứa `#game`, `#shift-overlay`, `#fishing-panel`: thêm `<button id="dance-btn" type="button" hidden>` ở đây. Panel mẫu: `client/src/ui/FishingPanel.ts` (poll state mỗi 100 ms, `room.state.players.get(room.sessionId)`), nối trong `client/src/main.ts` ~dòng 634 cạnh `new ShiftOverlay(...)`/`new FishingPanel(...)` (cũng để ý biến `let ...Panel` ở ~113). CSS vào `client/src/style.css` gần `.shift-overlay` (~1583): `position:absolute; left:12px; bottom:12px; z-index` trên canvas, dưới modal; cỡ chạm đủ lớn cho điện thoại (>= 44 px). Nhãn: "💃 Múa" khi chưa múa, "⏹ Dừng múa" khi đang múa. Nút ẩn khi người chơi local không `canDance`, đang nằm/ngồi, hoặc đang ở ao với `fishPhase === "fishing"`. Click gửi `room.send(Messages.Dance)`. DOM overlay chặn cảm ứng nên không kích joystick (joystick lắng nghe trên canvas Phaser).
- Test hook (`client/src/testHook.ts`): `playerRenderInfo(sessionId)` trả `PlayerRenderInfo { x, y, frame, moving }`; thêm `textureKey: string` (key texture sprite đang dùng) để test phân biệt khung múa với khung đi bộ. Hàm tương ứng ở `ShopScene.playerRenderInfo` (~936). `window.__GAME__.send(type, payload)`, `.state.players` (Map theo sessionId), `.room.sessionId`, `.room.roomId`.
- Test facts: chọn nhân vật khi vào lần đầu: `.gender-tab[data-gender="female"]` rồi `#char-picker .char-option` có text `Cô bé dơi` (nam: `Cậu bé pha thuốc`), rồi `#confirm-character-btn`, rồi `#lobby-main` hiện (xem `selectAndConfirm` trong `tests/character-picker.spec.ts`; hàm đó không export nên copy). Host: `/?test=1`, nhập `#username-input`, Enter (`#name-form`), chọn nhân vật, `#create-btn`, đợi `window.__GAME__.state.players.get(room.sessionId)`. Khách: `/?test=1&room=<roomId>` (mẫu `joinAsGuest` trong `tests/player-profile.spec.ts`, nhưng khách mới vẫn phải chọn nhân vật ở `#character-step`). Tên người dùng dùng tên duy nhất ≤ 16 ký tự (`uniqueUser` trong `tests/player-profile.spec.ts`). `joinAsHost` trong `tests/helpers.ts` xác nhận nhân vật mặc định (không phải bat_girl/potion_boy). Phím đi: `page.keyboard.down("d")`.
- Selectors dự kiến: `#dance-btn` (nút). Bước giao diện ghi lại dòng `Selectors:` ở "Trạng thái hiện tại" khi xong; bước test ĐỌC dòng đó trước.

## Plan
- [x] 1. [vừa] `client/assets-src/characters/build_dance_sheets.py` → copy `.agents/attachments/T130/req-1.jpg` vào `client/assets-src/characters/dance-original.jpg`, viết script (header mô tả như `build_staff_sheet.py`) xoá nền trắng, tách 6 khung mỗi hàng theo khoảng trống trục x, scale chung, ghi `client/public/assets/characters/bat_girl_dance.png` và `potion_boy_dance.png` (432x96, 6 khung 72x96, chân ở hàng 91); chạy script rồi mở 2 PNG bằng Read kiểm tra mắt (nền trong suốt, không cắt cụt tay/cánh, không dính khung bên cạnh).
- [x] 2. [khó] `shared/src/dance.ts` (mới) + `shared/src/index.ts` (export, `Messages.Dance`) + `shared/src/schema.ts` (`Player.dancing`) + `server/src/rooms/BobaShopRoom.ts` (`messages.dance`, `handleDance`, tắt múa trong `handlePosition` khi dịch chuyển, `lieDown`, `sitDown`, `handleStartFishing`, `handleInteract`, `use_door`). Chạy `npm run typecheck`.
- [x] 3. [khó] `client/src/scenes/ShopScene.ts` (preload + NEAREST texture múa, `PlayerView` vẽ khung múa khi `dancing && !moving` và về lại texture đi bộ khi hết, `playerRenderInfo` thêm `textureKey`), `client/src/testHook.ts` (kiểu `PlayerRenderInfo.textureKey`), `client/src/ui/DanceButton.ts` (mới), `client/index.html` (`#dance-btn`), `client/src/style.css`, `client/src/main.ts` (khởi tạo/huỷ nút). Chạy `npm run typecheck`. Ghi dòng `Selectors:` vào "Trạng thái hiện tại".
- [x] 4. [vừa] `tests/dance.spec.ts` (mới): viết T1, T2 như mục Test cases (đọc dòng `Selectors:` trước). Chạy `npx playwright test tests/dance.spec.ts`.
- [x] 5. [dễ] `README.md` + `AGENTS.md`: thêm vào Gameplay/Controls của README (nút Múa của Cô bé dơi và Cậu bé pha thuốc, góc trái dưới); vào AGENTS.md: `Messages` (`dance`), `shared/src/dance.ts`, `Player.dancing`, `build_dance_sheets.py` trong Codebase Map. Ghi "Docs checked" vào "Trạng thái hiện tại".

## Test cases
- [x] T1. Múa hai người — nút hiện đúng nhân vật, bấm thì múa, người kia thấy, đi thì dừng — tests/dance.spec.ts
  - Setup: 2 browser context. Host chọn `Cô bé dơi` (bat_girl), tạo phòng; khách chọn `Cậu bé pha thuốc` (potion_boy), vào cùng phòng bằng `?room=`. Tên duy nhất.
  - Steps: 1. Trên trang host, `#dance-btn` hiện; đọc `playerRenderInfo(hostSession)` → `textureKey` là `char-bat_girl`. 2. Click `#dance-btn`. 3. Trên trang khách, chờ `state.players.get(hostSession).dancing === true`. 4. Trên cả hai trang, `playerRenderInfo(hostSession).textureKey` thành `char-dance-bat_girl` và `frame` đổi giá trị sau ~600 ms. 5. Click `#dance-btn` lần nữa (nhãn đổi thành "Dừng múa"): `dancing === false` ở cả hai trang, `textureKey` về `char-bat_girl`. 6. Click múa lại, rồi host giữ phím `d` ~400 ms: `dancing` về `false`.
  - Assert: như trên; khách cũng thấy `#dance-btn` của riêng mình (potion_boy) hiện.
- [x] T2. Nhân vật không múa được — không có nút và server từ chối — tests/dance.spec.ts
  - Setup: 1 phiên, `joinAsHost` (nhân vật mặc định, không thuộc DANCE_SHEETS).
  - Steps: 1. Kiểm tra `#dance-btn` ẩn. 2. `window.__GAME__.send("dance")`, chờ 500 ms.
  - Assert: `#dance-btn` không hiển thị; `state.players.get(sessionId).dancing === false`.

## Trạng thái hiện tại
- Bước 1 xong: `build_dance_sheets.py` + `dance-original.jpg` tạo `bat_girl_dance.png` và `potion_boy_dance.png` (432x96, 6 khung 72x96, chân ở hàng 91, khung nhảy lơ lửng). Đã xem bằng mắt: nền trong suốt, không cắt cụt tay/cánh. `npm run typecheck` pass; bước này không có spec.
- Bước 2 xong: `shared/src/dance.ts` (`DANCE_SHEETS`, `canDance`, `DANCE_FPS`, `DANCE_FRAME_W/H`), `Messages.Dance`, `Player.dancing`; server có `handleDance` (toggle, từ chối nếu không `canDance`, nằm/ngồi/hook, hoặc đang câu ở ao) và tắt múa khi dịch chuyển trong `handlePosition` (> 0.5 px), `lieDown`, `sitDown`, `handleStartFishing`, `handleInteract`, `handleUseDoor`. `npm run typecheck` pass; bước này không có spec.
- Bước 3 xong: `ShopScene` nạp `char-dance-<id>` (NEAREST), `syncDance`/`stopDance` đổi texture/origin/scale khi `dancing && !moving && !bedId && !seatId` (vòng khung theo `DANCE_FPS`), `setCharacterFrame` bỏ qua khi đang vẽ khung múa; `PlayerRenderInfo.textureKey` (đọc qua `window.__GAME__.playerRender(sessionId)`); `DanceButton` (poll 100 ms, ẩn khi không `canDance`, nằm/ngồi, hoặc đang câu ở ao), nối trong `main.ts` và huỷ khi rời phòng. `npm run typecheck` pass; bước này không có spec, chưa chạy thử trong trình duyệt.
- Selectors: #dance-btn (client/index.html; nhãn "💃 Múa" / "⏹ Dừng múa", thuộc tính `hidden` khi ẩn; logic client/src/ui/DanceButton.ts, CSS .dance-btn trong client/src/style.css); test hook `window.__GAME__.playerRender(sessionId)` → `{ x, y, frame, moving, textureKey }`.
- Lưu ý: hook test tên là `window.__GAME__.playerRender` (không phải `playerRenderInfo` như ghi trong Ngữ cảnh); bước 4 nên dùng tên này.
- Lưu ý: ảnh nguồn có hình lấp lánh xám (watermark) đè lên áo choàng potion_boy khung 6; script tô lại bằng màu lân cận nên áo ở góc dưới phải khung đó hơi phẳng màu.
- Bước 4 xong: `tests/dance.spec.ts` có T1 (hai người: nút hiện, múa đồng bộ sang người kia, bấm lại dừng, đi thì dừng) và T2 (nhân vật mặc định không có nút, server bỏ qua `dance`). `npm run typecheck` pass; `npx playwright test tests/dance.spec.ts` 2/2 PASS.
- Lưu ý: bước 4 phát hiện lỗi ở bước 3: `DanceButton` đọc `room.state.players` trong constructor khi state chưa có `players`, làm constructor ném lỗi và nút không bao giờ cập nhật. Đã sửa `client/src/ui/DanceButton.ts` (đọc `room.state?.players?.get`, một lần sửa, ngoài file đã nêu của bước 3) rồi chạy lại: PASS.
- Bước 5 xong: Docs checked. README: mục Gameplay (bullet Múa: nút 💃 Múa, hai nhân vật, cách dừng) và Controls (bullet Dance). AGENTS.md: `dance` trong Messages, `Player.dancing` trong mô tả schema, `dance.ts` trong Codebase Map, `build_dance_sheets.py` trong client/assets-src. Không có biến môi trường hay script mới. `npm run typecheck` pass; bước này không có spec.
- Lưu ý: T1 chưa kiểm tra bằng mắt hình múa (chỉ kiểm tra texture key và số khung khác nhau); việc xem hình thuộc Verify.
- Lưu ý: hai hàng dùng hệ số scale khác nhau (bat_girl 0.276, potion_boy 0.230) để khung đứng cao 60 px; khung nhảy của potion_boy bay cao 4 px (đáy ở hàng 87).

## Test status
- Lần chạy cuối: `npx playwright test tests/dance.spec.ts` (sau bước 4, 2 lần: lần đầu T1 fail do lỗi DanceButton, đã sửa, lần hai pass). Bước 5 (docs) không có lệnh test riêng nên không chạy thêm spec.
- Kết quả từng test:
  - T1: PASS
  - T2: PASS
- Fail chi tiết:

## Verify
- `npm run typecheck`: PASS.
- `npx playwright test tests/dance.spec.ts`: T1 PASS, T2 PASS (2/2).
- Nhìn bằng mắt (potion_boy, `?test=1`): nút "■ Dừng múa" ở góc trái dưới khung game, nhân vật vẽ khung múa tay giơ cao, không bị cắt cụt. Ảnh: `.agents/screenshots/task-130-dance-sprite.png`.
- Review diff: không có phát hiện chặn; docs (README, AGENTS.md) đã cập nhật.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
