# Task: T136 · Hành động ôm nhau (potion_boy + bat_girl), nút "🤗 Ôm"

APPROVED_BY_MANAGER

Verify mode: full

## Mục tiêu
- Một trong hai người (potion_boy hoặc bat_girl, ai bấm "🤗 Ôm" cũng được) ôm người kia khi đứng gần: hai bên thấy cùng một hình hai người ôm nhau.
- Khi một trong hai di chuyển (hoặc bấm "✋ Buông ra", vào giường/ghế, câu cá, dùng cửa...) thì cái ôm mất, cả hai đi lại bình thường.

## Ý tưởng
- Một sheet đôi `hug.png` (16 khung: 8 khung vào ôm chạy một lần, 8 khung ôm vòng lặp) vẽ cả hai người trong MỘT sprite, đặt giữa hai người trên `PlayerView` của một người (neo = sessionId nhỏ hơn); `PlayerView` người kia ẩn thân. Lật ngang để potion_boy đúng phía mình đang đứng.
- Server giữ `Player.hugWith` (sessionId người kia, đặt ở CẢ HAI) qua `Messages.Hug` toggle; khi bắt đầu, người kia được kéo sát cạnh người bấm (`HUG_GAP`); bất kỳ ai nhúc nhích (>0,5 px) trong `handlePosition` thì thả cả hai.
- Bám mẫu T135 cõng (`shared/src/carry.ts`, `handleCarry`, `CarryButton.ts`, `build_carry_sheets.py`) nhưng đối xứng: không có "người cõng" hay "người được cõng".

## Quyết định đã chốt
- Người yêu cầu là ai cũng được; không xin phép: bấm là ôm nếu người kia trong tầm `HUG_REACH` (110 px, cùng khu vực) và rảnh (không nằm giường, ngồi ghế, câu cá, đang cõng/được cõng/đang ôm, đang offline). Bấm lại nút ("✋ Buông ra", cả hai thấy nút này) cũng thả.
- Chỉ ghép được cặp potion_boy với bat_girl (ảnh nguồn chỉ có cặp này); cặp khác bị từ chối kèm toast qua `ServerEvents.InteractFailed`.
- Đang ôm thì múa/ăn vạ/ngủ/cõng/tương tác (Space) bị từ chối; ôm bắt đầu thì tắt múa/ăn vạ/ngủ của cả hai. Di chuyển (cả người bấm lẫn người kia) = mất ôm, KHÔNG có "không cho đi".
- Task này chỉ làm ôm (T137 hôn sẽ dùng lại cơ chế tương tự sau).

## Ngữ cảnh
- Ảnh nguồn (Dev COPY vào `client/assets-src/characters/hug-original.jpg`, thư mục đính kèm bị xoá khi ship): `.agents/attachments/T136/req-1.jpg` (1280x640, nền trắng, pixel art, không chữ, 2 hàng x 8 ảnh). Dev mở bằng Read để xem. Ảnh 0 hàng trên = hai người đứng cạnh nhau (potion_boy trái, quay phải; bat_girl phải, quay trái); ảnh 1-7 hàng trên = bat_girl tiến lại ôm, có vạch chuyển động; 8 ảnh hàng dưới = đang ôm, có tim hồng và vạch nhỏ, lặp. Tất cả 16 ảnh dùng làm 16 khung theo thứ tự đọc (hàng trên rồi hàng dưới); không bỏ ảnh nào.
- Số đo (nền = `min(r,g,b) < 225` là vật): hàng trên y 86-252, hàng dưới y 354-524. Cụm x hàng trên: (23-172)(191-341)(359-502)(514-641)(660-789)(822-955)(981-1103)(1135-1254); hàng dưới: (25-155)(188-306)(346-463)(501-621)(656-782)(815-941)(974-1101)(1135-1254). Cả hai hàng đúng 8 cụm tách được bằng khoảng trắng (có thể dùng `widest_gaps` như `build_sleep_sheets.py` hoặc cắt theo số đo trên). Ảnh 0: potion_boy x 23-102 cao 166 px (y 86-251), bat_girl x 104-172 cao 151 px. MỘT hệ số scale cho cả sheet: 166 px nguồn -> 60 px (= `CHARACTER_BODY_PX`), tức ~0,361; khung rộng nhất sau scale ~54 px, nên khung dự kiến `HUG_FRAME_W/H = 64x64`, `feetRow` tự tính (đáy hàng neo ở `feetRow`, mỗi hàng neo riêng như script ngủ; khung 7 và 8 không được nhảy chân quá ~2 px, nếu nhảy thì neo chung); nếu không vừa thì tăng hằng số trong script và `shared/src/hug.ts`. Mẫu script: `client/assets-src/characters/build_carry_sheets.py` và `build_sleep_sheets.py` (xoá nền, `shrink`, assert vừa khung, header mô tả). Ghi `client/public/assets/characters/hug.png` (1 hàng 16 khung); mở bằng Read kiểm tra (nền trong suốt, không dính khung bên, không cắt cụt tim). Hai người ở khung 0 cách nhau không xa nên `HUG_GAP` ~ 28 px là hợp (khoảng cách tâm hai người trong ảnh 0 ~ 70 px nguồn ~ 25 px sau scale).
- `shared/src/hug.ts` (mới), mẫu theo `shared/src/carry.ts` (export ở `shared/src/index.ts` cạnh carry, `Messages.Hug: "hug"` cạnh `Carry`):
  ```ts
  export interface HugSheet { sheet: string; frameWidth: number; frameHeight: number; frames: number; feetRow: number; bodyHeight: number }
  export const HUG_SHEET: HugSheet; // potion_boy trái, bat_girl phải (khi không lật)
  export const HUG_REACH = 110; export const HUG_GAP = 28;
  export const HUG_INTRO_FRAMES = 8; export const HUG_LOOP_FRAMES = 8; export const HUG_INTRO_FPS = 6; export const HUG_LOOP_FPS = 3;
  export const canHug = (id: string) => id === "potion_boy" || id === "bat_girl";
  export const canHugPair = (a: string, b: string) => canHug(a) && canHug(b) && a !== b;
  export function hugFrame(clock: number): number; // khung 0-7 một lần rồi 8-15 lặp (mẫu sleepFrame trong shared/src/sleep.ts)
  ```
- Schema `shared/src/schema.ts` (cạnh `Player.carrying`/`carriedBy`): `@type("string") hugWith = ""`.
- Server `server/src/rooms/BobaShopRoom.ts` (xem `handleCarry` ~2058, `releaseCarry` ~2091, `syncCarried`, `stopEmotes` ~2127, `handlePosition` ~1880, `handleDance/Tantrum/Sleep` ~2019-2047, `handleInteract` ~2210 toast "Đang cõng nhau...", `handleUseDoor` ~2133, `onLeave` ~571/597, `takeOver` ~721, đầu `startShift` ~1062, `handleStartFishing` ~1705, `handleDebugWarp`; từ chối bằng `client.send(ServerEvents.InteractFailed, { reason })`; `resetMoveBudget(sessionId)`; `resolveCollisions(point, this.state.tiles)`; `areaOf`):
  - `messages.hug` -> `handleHug(client)`: nếu `player.hugWith` thì `releaseHug`; ngược lại tìm người kia (`canHugPair`, online, cùng `areaOf`, `Math.hypot <= HUG_REACH`, không `bedId/seatId/hookState/carrying/carriedBy/hugWith`, không câu cá ở pond), gọi `stopEmotes` cả hai, đặt `hugWith` ở cả hai, kéo người kia sát cạnh: `x = player.x + (other.x >= player.x ? HUG_GAP : -HUG_GAP)`, cùng `y`, qua `resolveCollisions` (nếu đổi khu vực hoặc va tường thì thử phía kia, rồi từ chối "Không có chỗ để ôm"), `direction` hai người quay mặt vào nhau (`"right"`/`"left"`), `teleportSeq++` và `resetMoveBudget` cho người kia.
  - `releaseHug(sessionId)`: xoá `hugWith` ở cả hai (không dịch ai); gọi khi: bấm lại, `handlePosition` dịch > 0,5 px (kiểm tra TRƯỚC khi gán `player.x/y`, thả luôn cả hai rồi vẫn áp vị trí mới), `handleUseDoor`, `onLeave`, `releaseName`, `takeOver` (trước `clone()`), đầu `startShift` (trước teleport), `handleStartFishing`, `lieDown`/chỗ ngồi ghế (`handleInteract` vào giường/ghế), `handleCarry`. Dance/Tantrum/Sleep/Interact từ chối khi `hugWith`; `handleCarry` từ chối khi `player.hugWith`.
- Client `client/src/scenes/ShopScene.ts` (mẫu `syncCarry` ~1599, `stopCarry`, vòng `update` ~692-725, `setCharacterFrame` ~1435 có chặn `carryActive`, `onPlayerChanged` ~1455, tạo `PlayerView` ~1244, nạp texture ~431 và NEAREST ~488; `characterArt.ts` có `carryKey`): thêm `PlayerView.hugWith/hugActive/hugClock`; `syncHug` gọi TRƯỚC `syncCarry` trong `animateWalk`: chỉ vẽ trên NEO (sessionId nhỏ hơn trong cặp, khi `view.hugWith` còn tồn tại trong `this.players`); texture `hugKey()` = `"char-hug"`, origin `(0.5, feetRow/frameHeight)`, scale `CHARACTER_BODY_PX / bodyHeight`, `sprite.x` = nửa hiệu x giữa người kia và neo (sprite nằm giữa hai người), `setFlipX(potion_boy.x > bat_girl.x)` (ảnh gốc potion_boy bên trái), `setFrame(hugFrame(clock))`. Người không phải neo: ẩn thân (`view.sprite.setVisible(false)` và bóng nếu có; giữ nhãn tên), trả lại khi thả (`restoreWalkSprite`). Chỉ vẽ sau khi hai view đã gần nhau (vị trí server đã snap): không cần chặn input vì server tự thả khi di chuyển.
- UI: `client/src/ui/HugButton.ts` (mới, mẫu `CarryButton.ts`; hiện khi `canHug(me.character)` và không `bedId/seatId/carrying/carriedBy`, không câu cá ở pond; nhãn "🤗 Ôm" / "✋ Buông ra" khi `me.hugWith`); `client/index.html` ~80: thêm `<button id="hug-btn" class="action-btn hug-btn" type="button" hidden>🤗 Ôm</button>` vào `#action-bar`; `client/src/main.ts` ~100/126/656/803: khởi tạo và huỷ như `carryButton`; `client/src/testHook.ts` ~20: cập nhật chú thích (`char-hug` khi ôm).
- Test facts: `window.__GAME__.playerRender(sessionId)` -> `{ x, y, frame, moving, textureKey }`; `window.__GAME__.state.players.get(id)` (`hugWith`, `x`, `y`), `.room.sessionId`, `.send(type, payload)`; `debug_warp` (`send("debug_warp", { x, y })`, server e2e chạy `DEBUG_WARP=1`). Hai người spawn cách nhau 80 px nên tự nhiên đã trong tầm ôm (<= 110). Neo = `[hostId, guestId].sort()[0]` (so sánh chuỗi), thân người kia ẩn nhưng `textureKey` của họ vẫn là `char-<id>`. `tests/dance.spec.ts` có helper cục bộ (không export): `uniqueUser`, `selectAndConfirm`, `joinAsGuest(page, roomId, username, gender, name)`, `send`, `sessionIdOf`, `dancingOf`, `renderOf`, `framesSeen`, `carryOf`, `positionOf`; xem `carry T1/T2` làm mẫu cách host tạo phòng (host `Cô bé dơi` `female`, khách `Cậu bé pha thuốc` `male`, khách vào `/?test=1&room=<roomId>`). Playwright không import được module TS của shared/server: viết số liệu (`char-hug`, khung 0..15) thẳng trong test. Thêm `hugOf` đọc `hugWith`.
- Selectors dự kiến: `#hug-btn`, `#carry-btn`, `#dance-btn`. Bước giao diện ghi lại dòng `Selectors:` ở "Trạng thái hiện tại"; bước test ĐỌC dòng đó trước.

## Plan
- [x] 1. [vừa] `client/assets-src/characters/build_hug_sheet.py` -> copy ảnh nguồn như ở Ngữ cảnh, viết script (header mô tả như `build_carry_sheets.py`), chạy ra `client/public/assets/characters/hug.png` (16 khung, 1 hàng); mở PNG bằng Read kiểm tra. Ghi vào "Trạng thái hiện tại" kích thước khung và `feetRow` thật đã dùng.
- [x] 2. [khó] `shared/src/hug.ts` (mới) + `shared/src/index.ts` (export, `Messages.Hug`) + `shared/src/schema.ts` (`Player.hugWith`) + `server/src/rooms/BobaShopRoom.ts` (`messages.hug`, `handleHug`, `releaseHug`, thả ở `handlePosition`/`handleUseDoor`/`onLeave`/`releaseName`/`takeOver`/`startShift`/`handleStartFishing`/bắt đầu nằm giường hoặc ngồi ghế/`handleCarry`; từ chối ở `handleDance/Tantrum/Sleep/Interact`). Dùng `HUG_SHEET` với kích thước và `feetRow` đúng như bước 1. Chạy `npm run typecheck`.
- [x] 3. [khó] `client/src/scenes/ShopScene.ts` (nạp texture + NEAREST, `PlayerView` thêm field, `syncHug`, ẩn thân người không phải neo, `setCharacterFrame` bỏ qua khi `hugActive`) + `client/src/scenes/characterArt.ts` (`hugKey`) + `client/src/ui/HugButton.ts` (mới) + `client/index.html` (`#hug-btn`) + `client/src/main.ts` + `client/src/testHook.ts` (chú thích) + `client/src/style.css` (chỉ nếu năm nút không vừa chiều ngang, nút >= 44 px). Chạy `npm run typecheck`. Ghi dòng `Selectors:` vào "Trạng thái hiện tại".
- [x] 4. [vừa] `tests/dance.spec.ts` -> thêm T1-T2 của task này (tên test bắt đầu bằng `hug`), đọc dòng `Selectors:` trước, tái dùng helper trong file. Chạy `npx playwright test tests/dance.spec.ts -g "hug"`.
- [x] 5. [dễ] `README.md` + `AGENTS.md`: README mục Gameplay và Controls (nút Ôm cạnh Múa/Ăn vạ/Ngủ/Cõng, ai bấm cũng được, di chuyển là mất ôm, chỉ cặp potion_boy + bat_girl); AGENTS.md: `hug` trong `Messages`, `Player.hugWith` và luật ôm trong Architecture, `hug.ts` trong Codebase Map, `build_hug_sheet.py` trong `client/assets-src`. Ghi "Docs checked" vào "Trạng thái hiện tại".

## Test cases
- [x] T1. Ôm và mất ôm khi đi — bat_girl (host) ôm potion_boy (khách), hai bên thấy cùng một hình ở người neo, khách đi thì mất ôm — tests/dance.spec.ts
  - Setup: 2 browser context như `carry T1`: host `Cô bé dơi` tạo phòng, khách `Cậu bé pha thuốc` vào bằng `?room=`; tên duy nhất. `hostId`, `guestId` bằng `sessionIdOf`; `anchorId = [hostId, guestId].sort()[0]`.
  - Steps: 1. Cả hai: `#hug-btn` hiện, nhãn "🤗 Ôm". 2. Host click `#hug-btn`. 3. Chờ trên cả hai trang: `hugWith` của host = `guestId` và của khách = `hostId`. 4. Cả hai trang: `renderOf(anchorId).textureKey === "char-hug"`; sau ~2 s `frame` trong 8..15. Cả hai nút có nhãn "✋ Buông ra"; `|x_host - x_guest|` ≈ 28 (<= 32). 5. Khách `send("dance")`: `dancingOf(guestId) === false`. 6. Khách giữ phím `d` ~300 ms. 7. Chờ `hugWith === ""` ở cả hai người, ở cả hai trang; `renderOf(anchorId).textureKey` trở lại `char-<id>` của neo.
  - Assert: như trên; sau bước 7 nút trở lại "🤗 Ôm".
- [x] T2. Vai ngược, buông bằng nút, ngoài tầm — potion_boy (khách) ôm bat_girl (host); xa thì từ chối; bấm lại để buông — tests/dance.spec.ts
  - Setup: như T1.
  - Steps: 1. Host `send("debug_warp", { x: <hostX + 400>, y: <hostY> })`; 2. Khách click `#hug-btn`, chờ 500 ms. 3. Host warp về cạnh khách (`x = khách.x + 40`). 4. Khách click `#hug-btn`. 5. Host click `#hug-btn` (buông bằng người kia).
  - Assert: sau bước 2 `hugWith === ""` ở cả hai; sau bước 4 `hugWith` của khách = hostId và của host = guestId, `renderOf(anchorId).textureKey === "char-hug"`; sau bước 5 cả hai rỗng, `textureKey` neo trở lại `char-<id>`.

## Trạng thái hiện tại
- Bước 1 xong: `client/assets-src/characters/build_hug_sheet.py` + `hug-original.jpg` -> `client/public/assets/characters/hug.png` (1024x64, 16 khung, 1 hàng). Khung `HUG_FRAME_W/H = 64x64`, `feetRow = 61` (pixel thấp nhất ở hàng 61), `bodyHeight = 60`, scale 0,361. Chân không nhảy giữa các khung trong cùng hàng (drift 0 px ở cả hai hàng). Đã mở PNG kiểm tra: nền trong suốt, tim không bị cắt, không dính khung bên.
- Lưu ý: vạch chuyển động nhỏ bên phải khung 8 (hàng dưới) bị lọc bỏ vì quá nhỏ (< MIN_BLOB), không ảnh hưởng hình ôm.
- Bước 2 xong: `shared/src/hug.ts` (`HUG_SHEET` 64x64, `feetRow` 61, `bodyHeight` 60, `hugFrame`, `canHug`, `canHugPair`, `HUG_REACH` 110, `HUG_GAP` 28), `Messages.Hug = "hug"`, `Player.hugWith` (đặt ở cả hai). Server: `handleHug`/`releaseHug` trong `BobaShopRoom.ts`; thả ở `handlePosition` (dịch > 0,5 px, trước khi gán vị trí), `handleUseDoor`, `onLeave`, `releaseName`, `takeOver`, `startShift`, `handleStartFishing`, `lieDown`, `sitDown`, `handleDebugWarp`, và `handleCarry` từ chối khi đang ôm; `handleDance/Tantrum/Sleep` bỏ qua, `handleInteract` toast "Đang ôm nhau..." khi `hugWith`. Typecheck pass; bước 2 không có spec.
- Bước 3 xong: `ShopScene.ts` (nạp texture `char-hug` + NEAREST, `PlayerView` thêm `sessionId/hugWith/hugActive/hugHidden/hugClock`, `syncHug` gọi trước `syncCarry`, `stopHug`, `setCharacterFrame` bỏ qua khi `hugActive`), `characterArt.ts` (`hugKey()`), `ui/HugButton.ts`, `index.html`, `main.ts`, `testHook.ts` (chú thích). Không đổi `style.css` (thanh nút có `flex-wrap`, nút >= 44 px). Typecheck pass; bước 3 không có spec.
- Selectors: #hug-btn (client/index.html, nhãn "🤗 Ôm" / "✋ Buông ra", client/src/ui/HugButton.ts), #carry-btn, #dance-btn (client/index.html); texture key `char-hug` trên người neo (sessionId nhỏ hơn) qua `window.__GAME__.playerRender(id).textureKey`.
- Lưu ý: người không phải neo ẩn cả sprite lẫn vòng màu dưới chân (`ring`) khi neo đang vẽ hình ôm; hình ôm chỉ bắt đầu vẽ khi hai view cách nhau <= 2 x `HUG_GAP` (tránh vẽ trước khi vị trí kéo sát tới nơi). Chưa kiểm tra bằng mắt hay e2e: chờ bước 4.
- Lưu ý: ngoài danh sách plan, `releaseHug` còn được gọi trong `sitDown` và `handleDebugWarp` (an toàn nếu có đường khác đưa người đang ôm vào ghế hoặc warp test); không đổi file ngoài plan.
- Lưu ý: typecheck pass; bước 1 không có spec Playwright nên không chạy test.
- Bước 4 xong: `tests/dance.spec.ts` thêm `hugOf` và `hug T1` / `hug T2` (cuối file). Lần đầu `hug T1` fail ở bước khách lấy mẫu khung: khách còn khung 7 (intro) sau ~3 s, nên đồng hồ game phía khách chạy chậm hơn wall clock. Đã sửa test (chờ khung khách >= 8 trước khi lấy mẫu, assert 8..15 giữ nguyên). Không đổi code game. `npx playwright test tests/dance.spec.ts -g "hug"`: 2 passed.
- Lưu ý: khung intro của hình ôm tính theo game time; khi chạy nhiều trang Playwright, trang khách có thể chậm hơn wall clock, nên test chờ vào vòng lặp trước khi kiểm tra. Nếu thấy lệch trên máy thật thì xem lại `updateCount`/`slowFrameCount` trong ShopScene.
- Lưu ý: test chưa chạy bằng mắt (chưa có screenshot), phần kiểm tra hình là bước Verify.
- Bước 5 xong: README.md (Gameplay: mục **Ôm**; Controls: dòng Hug) và AGENTS.md (Architecture: luật Hug; Messages: `hug`; Codebase Map: `hug.ts`, `build_hug_sheet.py`). Đối chiếu với code: dance/ăn vạ/ngủ bị bỏ qua khi đang ôm, interact và cõng báo lỗi (`handleHug`/`releaseHug` trong `BobaShopRoom.ts`). Typecheck pass; bước 5 không có spec.
- Docs checked: README và AGENTS.md đã cập nhật cho T136 (không còn mục nào lệch).
- Lưu ý: README mục Ôm và Controls ghi rõ "ai bấm cũng được" và "di chuyển là mất ôm", đúng với plan.

## Test status
- Lần chạy cuối: bước 4, `npx playwright test tests/dance.spec.ts -g "hug"`: 2 passed (sau 1 lần sửa test, xem Trạng thái hiện tại). Bước 5 (docs) chỉ chạy `npm run typecheck` (pass), không có spec.
- Kết quả từng test:
  - T1: PASS
  - T2: PASS
- Fail chi tiết:

## Verify
- Chạy lại: `npm run typecheck` PASS; `npx playwright test tests/dance.spec.ts -g "hug"` 2 passed (T1 PASS, T2 PASS: ôm hai chiều, ngoài tầm bị từ chối, buông bằng nút hoặc bằng cách đi, nhãn nút đổi, `char-hug` chỉ trên người neo).
- Mục tiêu 1 (cả hai thấy cùng hình ôm): PASS, ảnh `.agents/screenshots/task-136-hug-host.png` và `task-136-hug-guest.png` (hai người trong một sprite, tim hồng, nút "✋ Buông ra").
- Mục tiêu 2 (đi/buông thì mất ôm): PASS qua T1/T2.
- Review diff: không thấy lỗi chặn; docs README/AGENTS đã cập nhật.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
