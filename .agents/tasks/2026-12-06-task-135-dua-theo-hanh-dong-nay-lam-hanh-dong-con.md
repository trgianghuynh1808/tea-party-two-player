# Task: T135 · Hành động cõng (potion_boy cõng bat_girl và ngược lại), nút "🫂 Cõng"

APPROVED_BY_MANAGER

Verify mode: full

## Mục tiêu
- Người bấm "🫂 Cõng" là người cõng: potion_boy cõng bat_girl (hình nam cõng nữ) hoặc bat_girl cõng potion_boy (hình nữ cõng nam), cần người kia đứng gần; người cõng đi đâu thì người được cõng đi theo, hai người thấy cùng một hình.
- Người cõng bấm lại ("⬇ Thả xuống") hoặc người được cõng bấm "⬇ Xuống" thì dừng; người kia thấy đồng bộ.

## Ý tưởng
- Mỗi người cõng có một sheet đôi (`potion_boy_carry.png`, `bat_girl_carry.png`: 5 khung lên lưng, 1 khung đứng yên, 7 khung đi) vẽ cả hai người trong MỘT sprite trên PlayerView của người cõng; PlayerView người được cõng bị ẩn và bám theo.
- Server giữ quan hệ bằng `Player.carrying` (sessionId người được cõng, trên người cõng) và `Player.carriedBy` (sessionId người cõng, trên người được cõng); sau mỗi lần người cõng di chuyển, server đặt toạ độ người được cõng bằng toạ độ người cõng.
- Toggle bằng `Messages.Carry` + `CarryButton.ts`, theo mẫu `SleepButton` (T132) và `shared/src/sleep.ts`.

## Quyết định đã chốt
- Người yêu cầu = người cõng. Không có bước xin phép: bấm là cõng nếu người kia trong tầm `CARRY_REACH` (110 px, cùng khu vực) và không bận (không nằm giường, ngồi ghế, câu cá, đang cõng/được cõng, đang offline). Người được cõng không tự đi được; thả xuống bằng nút.
- Chỉ ghép được đúng cặp potion_boy với bat_girl (hai nhân vật có sheet). Cặp khác (kể cả hai nhân vật giống nhau) bị từ chối kèm toast.
- Đang cõng hoặc được cõng thì múa/ăn vạ/ngủ/tương tác (Space) bị từ chối; cõng thì tắt múa/ăn vạ/ngủ của cả hai. Cửa (`use_door`) vẫn đi qua được, người được cõng đi theo.

## Ngữ cảnh
- Ảnh nguồn (Dev COPY vào `client/assets-src/characters/`, thư mục đính kèm bị xoá khi ship): `.agents/attachments/T135/req-1.jpg` → `carry-potion_boy-original.jpg` (potion_boy cõng bat_girl); `.agents/attachments/T135/req-2.jpg` → `carry-bat_girl-original.jpg` (bat_girl cõng potion_boy). Mỗi ảnh 1280x640, nền trắng, pixel art, KHÔNG có chữ chú thích, 2 hàng x 7 ảnh, người cõng quay hơi sang trái.
- Bố cục mỗi ảnh. Hàng trên: ảnh 0 = hai người đứng cạnh nhau (BỎ), ảnh 1 = người cõng khuỵu một mình, ảnh 2-5 = người kia leo lên lưng (có vạch chuyển động và dấu "!" nhỏ), ảnh 6 = đang cõng, đứng yên. Hàng dưới: 7 ảnh đang cõng đi (chu kỳ bước, có vạch gió và nốt nhạc nhỏ). Khung ra: 0-4 = hàng trên ảnh 1-5 (chạy một lần), 5 = hàng trên ảnh 6 (đứng yên), 6-12 = hàng dưới 7 ảnh (vòng đi).
- Số đo pixel (đã đo, nền = `min(r,g,b) < 225` là vật): req-1 hàng trên y 82-279, hàng dưới y 369-566; req-2 hàng trên y 87-279, hàng dưới y 365-562. Cụm x hàng trên req-1: (20-102 potion_boy)(112-200 bat_girl)(230-315)(326-500)(510-685)(694-855)(912-1070)(1102-1245); req-2: (22-104 potion_boy)(113-201 bat_girl)(236-317)(345-482, dấu "!" 488-506)(528-666)(721-869)(922-1074)(1120-1242). Hàng dưới req-1: (27-170)(213-357)(398-538)(573-715)(748-888)(905-1062)(1093-1240); req-2: (44-179)(222-360)(399-537)(579-716)(755-877, nốt nhạc 901-918 thuộc khung kế)(930-1050)(1109-1227). Cắt khung bằng `widest_gaps` như `build_sleep_sheets.py`: hàng trên chỉ xét x >= 215 (bỏ ảnh 0) với 6 khung (5 khoảng rộng nhất); hàng dưới 7 khung (6 khoảng). Vạch và dấu nhỏ có thể bị `MIN_BLOB` bỏ, được.
- Mẫu cần bám: `client/assets-src/characters/build_sleep_sheets.py` (xoá nền, `widest_gaps`, `shrink`, assert vừa khung, header mô tả). MỘT hệ số scale cho cả sheet: người cõng ở ảnh 0 (potion_boy = cụm x 20-102 của req-1; bat_girl = cụm x 113-201 của req-2, lấy chiều cao cụm đó) cao 60 px (= `CHARACTER_BODY_PX`/`bodyHeight`). Ước tính cặp ~65x75 px sau scale: khung dự kiến `CARRY_FRAME_W/H = 80x80`, `feetRow` tự tính; nếu không vừa, tăng hằng số trong script và `shared/src/carry.ts`. Mỗi hàng neo `FEET_ROW` vào điểm thấp nhất của hàng như script ngủ; mở PNG bằng Read xem khung 5 (đứng) và 6 (bước đầu) không nhảy chân quá ~2 px, nếu nhảy thì neo chung. Ghi `client/public/assets/characters/potion_boy_carry.png` và `bat_girl_carry.png` (1 hàng 13 khung); mở bằng Read kiểm tra mắt.
- `shared/src/carry.ts` (mới), mẫu theo `shared/src/sleep.ts` (export thêm ở `shared/src/index.ts` ~dòng 31, `Messages.Carry: "carry"` cạnh `Sleep` ~90):
  ```ts
  export interface CarrySheet { sheet: string; frameWidth: number; frameHeight: number; frames: number; feetRow: number; bodyHeight: number; riderId: string }
  export const CARRY_SHEETS: Record<string, CarrySheet>; // key = id người cõng; riderId = id người được cõng
  export const CARRY_REACH = 110;
  export const canCarry = (id: string) => ...;                  // có sheet
  export const canCarryPair = (carrierId: string, riderId: string) => CARRY_SHEETS[carrierId]?.riderId === riderId;
  export function carryFrame(clock: number, moving: boolean, walkClock: number): number; // clock < intro: khung 0-4 (CARRY_INTRO_FPS=5); sau đó moving ? 6 + floor(walkClock*CARRY_WALK_FPS=8) % 7 : 5
  ```
- Schema `shared/src/schema.ts` (cạnh `Player.sleeping`): `@type("string") carrying = ""` và `@type("string") carriedBy = ""`.
- Server `server/src/rooms/BobaShopRoom.ts` (xem `handleDance/handleTantrum/handleSleep` ~2002-2045, `handlePosition` ~1869, `handleUseDoor` ~2047, `handleDebugWarp` ~1810, `takeOver` ~706, `onLeave` ~555, `releaseName`, `handleStartFishing` ~1696; `resetMoveBudget(sessionId)`; từ chối bằng `client.send(ServerEvents.InteractFailed, { reason })`):
  - `messages.carry` → `handleCarry(client)`: nếu `player.carrying` hoặc `player.carriedBy` thì `releaseCarry`; ngược lại tìm người kia (cặp `canCarryPair`, online, cùng `areaOf`, `Math.hypot <= CARRY_REACH`, không `bedId/seatId/hookState`, không đang cõng/được cõng, không câu cá ở pond) rồi đặt `carrying`/`carriedBy`, gọi `stopEmotes` cho cả hai, đặt toạ độ người được cõng = người cõng.
  - `releaseCarry(sessionId)` (thả cho cả hai; người được cõng đặt cạnh người cõng `x + 28` qua `resolveCollisions`, `teleportSeq++`, `resetMoveBudget`) gọi khi: thả bằng nút, `onLeave`, `releaseName`, `takeOver`, `handleStartFishing`, chỗ teleport đầu ca (`teleportSeq++` ~1059). `syncCarried(player)` (đặt `x/y/direction` người được cõng = người cõng) gọi cuối `handlePosition`, `handleUseDoor` (người được cõng `teleportSeq++` để client snap), `handleDebugWarp`.
  - `handlePosition` bỏ qua khi `player.carriedBy`; `handleDance/Tantrum/Sleep/Interact` từ chối khi đang cõng/được cõng (Interact: toast "Đang cõng nhau, hãy thả xuống trước").
- Client `client/src/scenes/ShopScene.ts` (mẫu `syncSleep` ~1529, `stopSleep`, `restoreWalkSprite`, `setCharacterFrame` ~1396 có chặn `sleepActive`, `onPlayerChanged` ~1412, `handleInput` ~700, vòng `update` ~675, tạo `PlayerView` ~1190-1215): thêm `PlayerView.carrying/carriedBy/carryActive/carryClock/carryWalk`; `syncCarry` gọi TRƯỚC `syncDance` trong `animateWalk`: `want = !!sheet && view.carrying !== ""` (không cần đứng yên), texture `carryKey(id)` = `char-carry-<id>`, origin `(0.5, feetRow/frameHeight)`, scale `CHARACTER_BODY_PX / bodyHeight`, `setFlipX(view.direction === "right")` (ảnh gốc quay trái; lên/xuống dùng nguyên), `setFrame(carryFrame(...))`; `walkClock` tăng khi `moving`. Người được cõng: `container.setVisible(false)` mỗi frame khi `carriedBy`, bám toạ độ container của người cõng (client cục bộ cũng vậy), `handleInput` không đi/không `sendPosition` khi local `carriedBy`; trả `setVisible(true)` khi thả. Có thể nâng `nameLabel` người cõng lên ~14 px khi cõng. `carryKey` thêm vào `client/src/scenes/characterArt.ts` cạnh `sleepKey`; nạp sheet + `setFilter(NEAREST)` cạnh sheet ngủ (~414, ~468).
- UI: `client/src/ui/CarryButton.ts` (mẫu `SleepButton.ts`; hiện khi `canCarry(me.character)` và không `bedId/seatId`, không câu cá ở pond; nhãn "🫂 Cõng" / "⬇ Thả xuống" (đang cõng) / "⬇ Xuống" (được cõng)); `client/index.html` ~76: thêm `<button id="carry-btn" class="action-btn carry-btn" type="button" hidden>🫂 Cõng</button>` vào `#action-bar`; `client/src/main.ts`: `sleepBtn` ~98, `sleepButton` ~123, khởi tạo ~651, huỷ ~796: thêm tương tự. `client/src/testHook.ts` ~100: chỉ cập nhật chú thích `playerRender` (`textureKey` = `char-carry-<id>` khi cõng).
- Test facts: tên field thật: `window.__GAME__.playerRender(sessionId)` → `{ x, y, frame, moving, textureKey }` (KHÔNG phải `playerRenderInfo`), `window.__GAME__.state.players.get(id)` (`carrying`, `carriedBy`, `x`, `y`), `.room.sessionId`, `.send(type, payload)`; `debug_warp` có sẵn (server e2e chạy `DEBUG_WARP=1`) dạng `send("debug_warp", { x, y })`. Hai người spawn cách nhau 80 px (`ARRIVAL_SPAWN_POINTS`) nên tự nhiên đã trong tầm cõng. `tests/dance.spec.ts` có helper cục bộ (không export): `uniqueUser`, `selectAndConfirm`, `joinAsGuest(page, roomId, username, gender, name)`, `send`, `sessionIdOf`, `dancingOf`, `renderOf`, `framesSeen`; host cõng/ngủ test: host chọn `Cô bé dơi` (`female`), khách `Cậu bé pha thuốc` (`male`), khách vào bằng `/?test=1&room=<roomId>`; xem `sleep T1` làm mẫu cách host tạo phòng và chọn nhân vật. Playwright không import được module TS của shared/server: viết số liệu (`char-carry-bat_girl`, khung 0..12) thẳng trong test. Thêm `carryOf` đọc `{ carrying, carriedBy }`.
- Selectors dự kiến: `#carry-btn`, `#dance-btn`, `#sleep-btn`. Bước giao diện ghi lại dòng `Selectors:` ở "Trạng thái hiện tại"; bước test ĐỌC dòng đó trước.

## Plan
- [x] 1. [vừa] `client/assets-src/characters/build_carry_sheets.py` → copy 2 ảnh nguồn như ở Ngữ cảnh, viết script (header mô tả như `build_sleep_sheets.py`), chạy ra `client/public/assets/characters/potion_boy_carry.png` và `bat_girl_carry.png` (13 khung mỗi sheet); mở 2 PNG bằng Read kiểm tra (nền trong suốt, không dính khung bên, cặp không bị cắt cụt). Ghi vào "Trạng thái hiện tại" kích thước khung và `feetRow` thật đã dùng.
- [x] 2. [khó] `shared/src/carry.ts` (mới) + `shared/src/index.ts` (export, `Messages.Carry`) + `shared/src/schema.ts` (`Player.carrying`, `Player.carriedBy`) + `server/src/rooms/BobaShopRoom.ts` (`messages.carry`, `handleCarry`, `releaseCarry`, `syncCarried`, chặn ở `handlePosition`/`handleDance`/`handleTantrum`/`handleSleep`/`handleInteract`, thả ở `onLeave`/`releaseName`/`takeOver`/`handleStartFishing`/teleport đầu ca). Dùng `CARRY_SHEETS` với `frameWidth/frameHeight/feetRow` đúng như bước 1. Chạy `npm run typecheck`.
- [x] 3. [khó] `client/src/scenes/ShopScene.ts` (nạp texture + NEAREST, `PlayerView` thêm field, `syncCarry`, ẩn/bám người được cõng, chặn `handleInput`, `setCharacterFrame` bỏ qua khi `carryActive`) + `client/src/scenes/characterArt.ts` (`carryKey`) + `client/src/ui/CarryButton.ts` (mới) + `client/index.html` (`#carry-btn`) + `client/src/main.ts` (khởi tạo/huỷ) + `client/src/testHook.ts` (chú thích) + `client/src/style.css` (chỉ nếu bốn nút không vừa chiều ngang, nút >= 44 px). Chạy `npm run typecheck`. Ghi dòng `Selectors:` vào "Trạng thái hiện tại".
- [x] 4. [vừa] `tests/dance.spec.ts` → thêm T1-T3 của task này (tên test bắt đầu bằng `carry`), đọc dòng `Selectors:` trước, tái dùng helper trong file. Chạy `npx playwright test tests/dance.spec.ts -g "carry"`.
- [x] 5. [dễ] `README.md` + `AGENTS.md`: README mục Gameplay và Controls (nút Cõng cạnh Múa/Ăn vạ/Ngủ, ai bấm là người cõng, thả xuống, chỉ cặp potion_boy + bat_girl); AGENTS.md: `carry` trong `Messages`, `Player.carrying`/`carriedBy` và luật cõng trong Architecture, `carry.ts` trong Codebase Map, `build_carry_sheets.py` trong `client/assets-src`. Ghi "Docs checked" vào "Trạng thái hiện tại".

## Test cases
- [x] T1. Cõng và đi — bat_girl cõng potion_boy, hai bên thấy cùng hình, người được cõng đi theo, thả xuống — tests/dance.spec.ts
  - Setup: 2 browser context như `sleep T1`: host `Cô bé dơi` tạo phòng, khách `Cậu bé pha thuốc` vào bằng `?room=`; tên duy nhất. Lấy `hostId`, `guestId` bằng `sessionIdOf`.
  - Steps: 1. Cả hai: `#carry-btn` hiện, nhãn "🫂 Cõng". 2. Host click `#carry-btn`. 3. Chờ trên cả hai trang: `players.get(hostId).carrying === guestId` và `players.get(guestId).carriedBy === hostId`. 4. Cả hai trang: `renderOf(hostId).textureKey === "char-carry-bat_girl"`; sau ~1,5 s `frame === 5` (đứng yên). Nhãn host "⬇ Thả xuống", nhãn khách "⬇ Xuống". 5. Host giữ `d` ~500 ms: `framesSeen` của host có ít nhất 2 giá trị, tất cả trong 6..12; trên trang khách `state.players.get(guestId)` có `x` tăng và `|x - hostX| < 2`. 6. Khách `send("dance")`: `dancingOf(guestId) === false`. 7. Khách click `#carry-btn` (thả). 8. Chờ `carrying === ""` và `carriedBy === ""` ở cả hai; `renderOf(hostId).textureKey === "char-bat_girl"`.
  - Assert: như trên; sau bước 8 khách giữ phím `d` ~300 ms thì `x` của khách đổi (đi lại được).
- [x] T2. Vai ngược và ngoài tầm — potion_boy (khách) cõng bat_girl (host); xa thì từ chối; người cõng bấm lại để thả — tests/dance.spec.ts
  - Setup: như T1 (host `Cô bé dơi`, khách `Cậu bé pha thuốc`).
  - Steps: 1. Host `send("debug_warp", { x: <hostX + 400>, y: <hostY> })` (xa hơn 110 px, cùng sân). 2. Khách click `#carry-btn`, chờ 500 ms. 3. Host warp về cạnh khách (`x = khách.x + 40`). 4. Khách click `#carry-btn`. 5. Khách click `#carry-btn` lần nữa.
  - Assert: sau bước 2 `players.get(guestId).carrying === ""` và `players.get(hostId).carriedBy === ""`; sau bước 4 `carrying === hostId`, `renderOf(guestId).textureKey === "char-carry-potion_boy"`, nhãn host "⬇ Xuống"; sau bước 5 cả hai trường rỗng, `textureKey === "char-potion_boy"`.
- [x] T3. Cặp không hợp lệ — hai nhân vật giống nhau không cõng được — tests/dance.spec.ts
  - Setup: 2 browser context, host và khách đều chọn `Cô bé dơi` (khách nhận qua `joinAsGuest(..., "female", "Cô bé dơi")`).
  - Steps: 1. Host click `#carry-btn` (nút vẫn hiện vì bat_girl có sheet), chờ 500 ms.
  - Assert: `players.get(hostId).carrying === ""`, `players.get(guestId).carriedBy === ""`, `renderOf(hostId).textureKey === "char-bat_girl"`.

## Trạng thái hiện tại
- Bước 1 xong: `client/assets-src/characters/build_carry_sheets.py` (+ 2 ảnh nguồn `carry-potion_boy-original.jpg`, `carry-bat_girl-original.jpg`) ghi `client/public/assets/characters/potion_boy_carry.png` và `bat_girl_carry.png` (1040x80, RGBA, 13 khung). Khung `CARRY_FRAME_W/H = 80x80`, `feetRow = 77` (điểm thấp nhất mỗi hàng nằm ở hàng pixel 77, mỗi hàng neo riêng; khung 5 và 6 cùng đáy 78 nên không nhảy chân). Scale: potion_boy 0.364, bat_girl 0.395 (người cõng ảnh 0 cao 60 px) nên `bodyHeight = 60`. Cặp cao nhất ~72 px (potion_boy) và ~78 px (bat_girl, tai chạm hàng 0), rộng tối đa ~64 px.
- Lưu ý: ở `carry-bat_girl-original.jpg` ảnh 1 hàng trên (khung 0) là potion_boy (người được cõng) khuỵu một mình, không phải bat_girl như plan mô tả; khung 0 của `bat_girl_carry.png` vì vậy vẽ cậu bé (chỉ chạy ~0,2 s ở đầu đoạn lên lưng). Bước sau không cần xử lý, chỉ là lệch nhỏ về hình.
- Lưu ý: cặp bat_girl cõng cao ~78 px trong khung 80 (sát mép trên), `feetRow = 77`.
- Bước 2 xong: `shared/src/carry.ts` (`CARRY_SHEETS` 80x80, `feetRow 77`, `bodyHeight 60`, `CARRY_REACH 110`, `canCarry`, `canCarryPair`, `carryFrame`), `Messages.Carry`, `Player.carrying`/`carriedBy`, server `handleCarry`/`releaseCarry`/`syncCarried` trong `BobaShopRoom.ts`. Từ chối kèm toast qua `InteractFailed`: sai cặp ("Chỉ cõng được cặp Cậu bé pha thuốc và Cô bé dơi"), xa, bận, offline. Thả ở `onLeave`, `releaseName`, `takeOver` (trước `clone()` vì link là sessionId), đầu `startShift` (trước khi dịch chuyển), `handleStartFishing`. `handleUseDoor` bỏ qua khi `carriedBy`.
- Lưu ý: `handleCarry` thông báo lỗi bằng Vietnamese ("Không có ai để cõng", "Người kia ở xa quá, lại gần rồi cõng nhé", "Người kia đang bận", "Người kia đang offline", "Không cõng được lúc này"); không có test cho các toast này trong T1-T3.
- Bước 3 xong: `ShopScene.ts` (nạp `char-carry-<id>` + NEAREST, `PlayerView.carrying/carriedBy/carryActive/carryClock/carryWalk`, `syncCarry`/`stopCarry` gọi trước `syncDance`, người được cõng bị ẩn và bám container người cõng sau vòng lặp, `handleInput` không đi khi local `carriedBy`, `setCharacterFrame` bỏ qua khi `carryActive`, tên người cõng nâng 14 px), `characterArt.ts` (`carryKey`), `CarryButton.ts`, `#carry-btn`, `main.ts`, chú thích `testHook.ts`. `style.css` không đổi (`.action-bar` đã `flex-wrap`, nút >= 44 px).
- Selectors: #carry-btn (client/index.html, nhãn "🫂 Cõng" / "⬇ Thả xuống" / "⬇ Xuống" do client/src/ui/CarryButton.ts), #dance-btn, #sleep-btn (client/index.html); `window.__GAME__.playerRender(sessionId).textureKey` = `char-carry-<id>` khi cõng, `frame` 5 = đứng yên, 6..12 = đi (client/src/scenes/ShopScene.ts `syncCarry`).
- Lưu ý: bước 2-3 chưa chạy e2e (bước 4 mới viết T1-T3), hành vi cõng mới chỉ được typecheck.
- Bước 4 xong: `tests/dance.spec.ts` có `carry T1`, `carry T2`, `carry T3` (helper `carryOf`, `positionOf`; tái dùng `joinAsGuest`, `renderOf`, `framesSeen`, `dancingOf`). `npm run typecheck` PASS; `npx playwright test tests/dance.spec.ts -g "carry"` 3/3 PASS.
- Lưu ý: T3 chỉ kiểm tra host bấm cõng bị từ chối; không kiểm tra toast lỗi (xem bước 2 lưu ý ở trên).
- Bước 5 xong: README (mục Gameplay: mục **Cõng** và cập nhật câu loại trừ; mục Controls: dòng Carry) và AGENTS.md (Architecture: Carry; Messages; Player.carrying/carriedBy; Codebase Map: carry.ts, build_carry_sheets.py). `npm run typecheck` PASS. Không có spec cho bước này.
- Docs checked: README.md và AGENTS.md đã cập nhật cho cõng (bước 5).

## Test status
- Lần chạy cuối: bước 5 `npm run typecheck` PASS (chỉ đổi docs); bước 4 `npx playwright test tests/dance.spec.ts -g "carry"` PASS 3/3.
- Kết quả từng test:
  - T1: PASS (`tests/dance.spec.ts`, "carry T1")
  - T2: PASS (`tests/dance.spec.ts`, "carry T2")
  - T3: PASS (`tests/dance.spec.ts`, "carry T3")
- Fail chi tiết:

## Verify
- `npm run typecheck`: PASS.
- `npx playwright test tests/dance.spec.ts -g "carry"`: T1 PASS, T2 PASS, T3 PASS (3/3).
- Mục tiêu 1 (người bấm là người cõng, cặp potion_boy + bat_girl, người được cõng đi theo, cùng một hình ở hai bên): PASS. Ảnh `.agents/screenshots/task-135-carry-host-walking.png` (nhìn từ người cõng) và `.agents/screenshots/task-135-carry-rider-view.png` (nhìn từ người được cõng): một sprite đôi duy nhất, nút "⬇ Thả xuống" / "⬇ Xuống".
- Mục tiêu 2 (thả xuống từ cả hai phía, đồng bộ): PASS (T1 người được cõng thả, T2 người cõng thả).
- Review diff `staging...HEAD`: không thấy lỗi chặn; server validate cặp, tầm, bận, thả ở onLeave/releaseName/takeOver/startShift/startFishing.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
