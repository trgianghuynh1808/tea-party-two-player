# Task: T132 · Hành động ngủ (bat_girl, potion_boy), nút "😴 Ngủ" cạnh nút Múa và Ăn vạ

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Cô bé dơi (`bat_girl`) và Cậu bé pha thuốc (`potion_boy`) có thêm nút "😴 Ngủ" trong thanh nút góc trái dưới; bấm thì nhân vật làm một chuỗi: chuẩn bị, ngồi xuống, nằm xuống, rồi nằm ngủ lặp lại (có chữ z); bấm lại, đi, ngồi, nằm giường, tương tác, múa hoặc ăn vạ thì dừng.
- Người chơi kia thấy cảnh ngủ (đồng bộ qua server); nhân vật khác không có nút và server từ chối.
- Ảnh nguồn đã cắt sạch chữ chú thích và ngoặc (không còn "Chuẩn bị", "Ngủ (loop, 4f)" ...).

## Ý tưởng
- Làm đúng theo mẫu T130/T131 (`dance`, `tantrum`): sheet ngang 10 khung cho mỗi nhân vật (`*_sleep.png`), `shared/src/sleep.ts` (`SLEEP_SHEETS`, `canSleep`, hàm thuần `sleepFrame(clock)`), `Player.sleeping`, `Messages.Sleep`.
- Chuỗi phát một lần từ lúc bắt đầu ngủ (client tự đếm giờ): khung 0-4 là phần vào giấc (chuẩn bị, ngồi, nằm), khung 5-9 là vòng ngủ lặp.
- Server: `handleSleep` đảo cờ; ngủ, múa, ăn vạ loại trừ nhau; `stopEmotes` tắt cả ba.

## Quyết định đã chốt
-

## Ngữ cảnh
- Ảnh nguồn: `.agents/attachments/T132/req-1.jpg` (1280x427, nền trắng, pixel art). Dev phải COPY vào `client/assets-src/characters/sleep-original.jpg` (thư mục đính kèm bị xoá khi ship). Mở ảnh bằng Read khi cần xem.
- CHÚ Ý thứ tự hàng KHÁC T130: hàng TRÊN = `potion_boy` (tóc đen, áo choàng tím, không tai), hàng DƯỚI = `bat_girl` (mũ tai dơi + cánh). Mỗi hàng có đúng 10 khung từ trái sang phải: 0-1 đứng chuẩn bị (đứng thẳng, rồi hơi khuỵu), 2 ngồi (có vạch chuyển động hai bên), 3-4 bò/nằm xuống (3 chống tay, 4 nằm sấp), 5-9 ngủ nằm sấp (năm khung, 3 khung cuối có chữ "z" lơ lửng trên đầu: GIỮ chữ z vì là một phần hoạt hình). Nhãn nhỏ "(2f)", "(3f)" và ngoặc nằm dưới hàng và phải bỏ (nhãn viết sai số khung, bỏ qua: số khung thật là 10).
- Cắt chữ: dòng chú thích nằm dưới từng hàng, nên chỉ lấy vùng pixel của hàng: hàng trên `y` từ 30 đến 156, hàng dưới `y` từ 222 đến 362 (ngoặc bắt đầu ở y≈161 và y≈365). Ranh giới giữa các khung (cột trống, đã kiểm tra, nền là `min(r,g,b) < 225` là nền trước): hàng trên x∈{104-137, 217-236, 330-354, 449-464, 579-594, 714-726, 849-860, 982-994, 1116-1128}; hàng dưới x∈{110-136, 223-238, 332-352, 452-471, 582-600, 716-730, 849-864, 983-997, 1116-1131} (hàng dưới còn một khe nhỏ 315-318 bỏ qua). Nên dùng `widest_gaps(empty, 9)` như `build_tantrum_sheets.py` hoặc cắt theo các khoảng này. Có thể xuất hiện hình lấp lánh xám (watermark) như T130/T131: nếu thấy thì xử lý như `WATERMARK_BOX` trong `build_dance_sheets.py`.
- Mẫu cần bám: `client/assets-src/characters/build_tantrum_sheets.py` (xoá nền trắng, cắt khung theo khoảng trống rộng nhất trên trục x, scale chung, assert vừa khung, header mô tả) và `build_dance_sheets.py`. Sheet đầu ra: 1 hàng 10 cột, khung `SLEEP_FRAME_W=84` x `SLEEP_FRAME_H=76` (sheet 840x76), `feetRow=73` (hàng pixel thấp nhất của hàng nằm ở 73), mỗi khung căn giữa ngang, giữ độ cao tương đối với đáy thấp nhất của hàng. MỘT hệ số scale cho cả hàng sao cho khung 0 (đứng thẳng) cao 60 px (= `bodyHeight` 60 của sheet đi bộ). Nếu khung nào (kể cả chữ z, cánh) không vừa 84x76, tăng hằng số trong script và `shared/src/sleep.ts` cho khớp, rồi ghi lý do vào "Trạng thái hiện tại". Ghi ra `client/public/assets/characters/bat_girl_sleep.png` và `potion_boy_sleep.png`; mở bằng Read kiểm tra mắt (nền trong suốt, không cắt cụt, không dính khung bên, không còn chữ chú thích).
- Mẫu đã có trên staging (đọc để làm tương tự):
  - `shared/src/tantrum.ts` (`TantrumSheet`, `TANTRUM_SHEETS`, `canTantrum`); export ở `shared/src/index.ts` ~dòng 30, `Messages.Tantrum` ~85; `Player.tantrum` ở `shared/src/schema.ts` ~30.
  - `server/src/rooms/BobaShopRoom.ts`: `messages.tantrum` ~353, `handleDance` / `handleTantrum` / `stopEmotes` ~1996-2021 (`stopEmotes` đặt `dancing=false; tantrum=false`, được gọi ở `handleStartFishing`, `handlePosition` khi dịch chuyển > 0.5 px, `lieDown`, `sitDown`, `handleUseDoor`, `handleInteract`). Thêm `sleeping` vào `stopEmotes`; `handleSleep` từ chối giống `handleTantrum` (không `canSleep`, `bedId`/`seatId`/`hookState`, hoặc `fishPhase === "fishing"` ở `areaOf(player) === "pond"`); khi bật ngủ đặt `dancing=false; tantrum=false`; `handleDance` và `handleTantrum` khi bật cũng đặt `sleeping=false`.
  - `client/src/scenes/ShopScene.ts`: import `danceKey, tantrumKey` ~86; `PlayerView.tantrum/tantrumActive/tantrumClock` ~193; nạp sheet ~395 và `setFilter(NEAREST)` ~443; tạo view ~1172; `update` ~654 (`stopTantrum` khi nằm/ngồi); `setCharacterFrame` ~1310 (bỏ qua khi đang vẽ khung đặc biệt, thêm `|| view.sleepActive`); `onPlayerChanged` ~1328 (`view.tantrum = player.tantrum`); `animateWalk` ~1374 gọi `syncDance` rồi `syncTantrum`: thêm `syncSleep` ngay sau, giống `syncTantrum` (~1415-1445: `want = !!sheet && view.sleeping && !moving && !view.bedId && !view.seatId`, origin `(0.5, feetRow/frameHeight)`, scale `CHARACTER_BODY_PX / bodyHeight`, `setFrame(sleepFrame(view.sleepClock))`), và `stopSleep` dùng `restoreWalkSprite` đã có. Nhớ thêm `sleepKey(id)` = `char-sleep-<id>` vào `client/src/scenes/characterArt.ts` (cạnh `tantrumKey`).
  - `client/src/ui/TantrumButton.ts` là mẫu cho `SleepButton.ts` (poll 100 ms, đọc `room.state?.players?.get(...)`). `client/index.html` ~76: `#action-bar` đã bọc `#dance-btn` và `#tantrum-btn`: thêm `<button id="sleep-btn" class="action-btn sleep-btn" type="button" hidden>😴 Ngủ</button>` (`.action-bar` là flex, có `flex-wrap`). `client/src/main.ts`: `tantrumBtn` ~96, biến `tantrumButton` ~120, khởi tạo ~646, huỷ ~789: thêm tương tự cho nút ngủ.
- `shared/src/sleep.ts` (mới):
  ```ts
  export const SLEEP_FRAME_W = 84, SLEEP_FRAME_H = 76;
  export const SLEEP_INTRO_FRAMES = 5, SLEEP_LOOP_FRAMES = 5; // khung 0-4 vào giấc (phát một lần), 5-9 ngủ (lặp)
  export const SLEEP_INTRO_FPS = 4, SLEEP_LOOP_FPS = 3;
  export const SLEEP_SHEETS: Record<string, SleepSheet> = { bat_girl: {...}, potion_boy: {...} }; // frames 10, feetRow 73, bodyHeight 60
  export const canSleep = (id: string) => Object.prototype.hasOwnProperty.call(SLEEP_SHEETS, id);
  /** Khung hiện tại sau `clock` giây kể từ lúc bắt đầu ngủ. */
  export function sleepFrame(clock: number): number { /* clock*INTRO_FPS < 5 ? floor : 5 + floor((clock - 5/INTRO_FPS)*LOOP_FPS) % 5 */ }
  ```
  Khung vào giấc kéo dài 5/4 = 1,25 s, sau đó chỉ còn khung 5..9.
- Test hook: `window.__GAME__.playerRender(sessionId)` → `{ x, y, frame, moving, textureKey }` (KHÔNG phải `playerRenderInfo`); `textureKey` đã có, `char-sleep-<id>` khi ngủ. Tại `client/src/testHook.ts` ~20 chỉ cập nhật chú thích. `window.__GAME__.state.players.get(id)`, `.room.sessionId`, `.room.roomId`, `.send(type, payload)`. Playwright không import được module TS của shared/server: viết số liệu (5..9, `char-sleep-bat_girl`) thẳng trong test.
- Test facts: `tests/dance.spec.ts` đã có helper cục bộ (không export): `uniqueUser`, `selectAndConfirm`, `joinAsGuest`, `send`, `sessionIdOf`, `dancingOf`, `tantrumOf`, `renderOf`, `framesSeen`; host chọn `Cô bé dơi` (`female`), khách `Cậu bé pha thuốc` (`male`), khách vào bằng `/?test=1&room=<roomId>`. `joinAsHost` (`tests/helpers.ts`) dùng nhân vật mặc định, không ngủ được. Thêm `sleepingOf` tương tự `tantrumOf`.
- Selectors dự kiến: `#sleep-btn` (nhãn "😴 Ngủ" / "⏹ Thức dậy"), `#dance-btn`, `#tantrum-btn`. Bước giao diện ghi lại dòng `Selectors:` ở "Trạng thái hiện tại"; bước test ĐỌC dòng đó trước.

## Plan
- [x] 1. [vừa] `client/assets-src/characters/build_sleep_sheets.py` → copy `.agents/attachments/T132/req-1.jpg` vào `client/assets-src/characters/sleep-original.jpg`, viết script (header mô tả như `build_tantrum_sheets.py`; chú ý hàng TRÊN là potion_boy, hàng DƯỚI là bat_girl; chỉ lấy vùng pixel của hàng để bỏ chữ chú thích và ngoặc), chạy ra `client/public/assets/characters/bat_girl_sleep.png` và `potion_boy_sleep.png` (840x76, 10 khung 84x76); mở 2 PNG bằng Read kiểm tra mắt.
- [x] 2. [khó] `shared/src/sleep.ts` (mới: `SleepSheet`, `SLEEP_SHEETS`, `canSleep`, hằng số, `sleepFrame`) + `shared/src/index.ts` (export, `Messages.Sleep: "sleep"`) + `shared/src/schema.ts` (`Player.sleeping`) + `server/src/rooms/BobaShopRoom.ts` (`messages.sleep`, `handleSleep`, `stopEmotes` tắt `sleeping`, `handleDance`/`handleTantrum` tắt `sleeping` khi bật). Chạy `npm run typecheck`.
- [x] 3. [khó] `client/src/scenes/ShopScene.ts` (nạp texture + NEAREST, `PlayerView.sleeping/sleepActive/sleepClock`, `syncSleep`, `stopSleep`, `setCharacterFrame` bỏ qua khi `sleepActive`), `client/src/scenes/characterArt.ts` (`sleepKey`), `client/src/testHook.ts` (chú thích), `client/src/ui/SleepButton.ts` (mới), `client/index.html` (`#sleep-btn` trong `#action-bar`), `client/src/style.css` (chỉ nếu ba nút không vừa chiều ngang; nút >= 44 px), `client/src/main.ts` (khởi tạo/huỷ nút). Chạy `npm run typecheck`. Ghi dòng `Selectors:` vào "Trạng thái hiện tại".
- [x] 4. [vừa] `tests/dance.spec.ts` → thêm T1, T2 của task này (tên test bắt đầu bằng `sleep`), đọc dòng `Selectors:` trước, tái dùng helper trong file. Chạy `npx playwright test tests/dance.spec.ts -g "sleep"`.
- [x] 5. [dễ] `README.md` + `AGENTS.md`: README mục Gameplay và Controls (nút Ngủ cạnh nút Múa và Ăn vạ, hai nhân vật, cách dừng); AGENTS.md: `sleep` trong `Messages`, `Player.sleeping`, `sleep.ts` trong Codebase Map, `build_sleep_sheets.py` trong `client/assets-src`. Ghi "Docs checked" vào "Trạng thái hiện tại".

## Test cases
- [x] T1. Ngủ hai người — nút hiện, bấm thì ngủ có chuỗi vào giấc rồi lặp, người kia thấy, múa/ăn vạ/đi thì dừng — tests/dance.spec.ts
  - Setup: 2 browser context như test múa: host `Cô bé dơi` tạo phòng, khách `Cậu bé pha thuốc` vào bằng `?room=`; tên duy nhất.
  - Steps: 1. Host: `#sleep-btn` hiện, nhãn "😴 Ngủ", `playerRender(hostId).textureKey` = `char-bat_girl`. 2. Click `#sleep-btn`. 3. Khách chờ `players.get(hostId).sleeping === true`. 4. Cả hai trang: `textureKey` thành `char-sleep-bat_girl`; ngay sau khi bấm `frame` < 5 (đang vào giấc), sau ~2,5 s `frame` luôn nằm trong 5..9 và `framesSeen` có >= 2 giá trị khác nhau. 5. Nhãn "⏹ Thức dậy". Click `#dance-btn`: `sleeping === false`, `dancing === true`. 6. Click `#sleep-btn`: `dancing === false`, `sleeping === true`; click `#tantrum-btn`: `sleeping === false`, `tantrum === true`. 7. Click `#sleep-btn`, rồi click lần nữa: `sleeping === false`, `textureKey` về `char-bat_girl`. 8. Click `#sleep-btn` rồi host giữ phím `d` ~400 ms: `sleeping` về `false`.
  - Assert: như trên; `#sleep-btn` của khách (potion_boy) cũng hiện; ba nút trong `#action-bar` cùng hiện, `boundingBox` không giao nhau.
- [x] T2. Nhân vật không ngủ được — không có nút, server từ chối — tests/dance.spec.ts
  - Setup: 1 phiên, `joinAsHost` (nhân vật mặc định).
  - Steps: 1. Kiểm tra `#sleep-btn` ẩn. 2. `window.__GAME__.send("sleep")`, chờ 500 ms.
  - Assert: `#sleep-btn` không hiển thị; `state.players.get(sessionId).sleeping === false`.

## Trạng thái hiện tại
- Bước 1 xong: `client/assets-src/characters/build_sleep_sheets.py` + `sleep-original.jpg`; sinh `client/public/assets/characters/bat_girl_sleep.png` và `potion_boy_sleep.png` (840x76, 10 khung 84x76, feetRow 73, khung 0 cao 60 px). Mọi khung vừa 84x76 (không cần đổi hằng số), đã xem bằng mắt: nền trong suốt, không còn chữ chú thích/ngoặc, chữ z được giữ, không thấy watermark. `npm run typecheck` PASS. Bước 1 không có lệnh Playwright.
- Bước 2 xong: `shared/src/sleep.ts` (`SLEEP_SHEETS`, `canSleep`, `sleepFrame`, hằng số), export + `Messages.Sleep` trong `shared/src/index.ts`, `Player.sleeping` trong `shared/src/schema.ts`, `BobaShopRoom` (`messages.sleep`, `handleSleep`, `stopEmotes` tắt `sleeping`, `handleDance`/`handleTantrum` tắt `sleeping` khi bật). `npm run typecheck` PASS. Bước 2 không có lệnh Playwright.
- Bước 3 xong: `ShopScene` (nạp `char-sleep-<id>` + NEAREST, `PlayerView.sleeping/sleepActive/sleepClock`, `syncSleep` sau `syncTantrum`, `stopSleep`, `setCharacterFrame` bỏ qua khi `sleepActive`), `characterArt.sleepKey`, chú thích `testHook.ts`, `SleepButton.ts`, `#sleep-btn` trong `index.html`, khởi tạo/huỷ trong `main.ts`; `style.css` chỉ đổi dòng chú thích (ba nút vừa chiều ngang nhờ `flex-wrap`, nút đã >= 44 px). `npm run typecheck` PASS. Bước 3 không có lệnh Playwright; chưa kiểm tra bằng trình duyệt (T1, T2 ở bước 4).
- Bước 4 xong: `tests/dance.spec.ts` thêm helper `sleepingOf` và hai test `sleep T1` (ngủ hai người, chuỗi vào giấc + lặp 5..9, dừng khi múa/ăn vạ/đi, ba nút không chồng nhau), `sleep T2` (không có nút, server từ chối). `npm run typecheck` PASS; `npx playwright test tests/dance.spec.ts -g "sleep"` 2/2 PASS.
- Bước 5 xong: README (mục Gameplay có "Ngủ", mục Controls có dòng Sleep) và AGENTS.md (`sleep` trong Messages, `Player.sleeping`, `sleep.ts` trong Codebase Map, `build_sleep_sheets.py` trong assets-src). Docs checked: đã cập nhật README và AGENTS. `npm run typecheck` PASS. Bước 5 không có lệnh Playwright.
- Selectors: #sleep-btn (nhãn "😴 Ngủ" / "⏹ Thức dậy"), #dance-btn, #tantrum-btn trong #action-bar (client/index.html); texture khi ngủ `char-sleep-<id>` qua `window.__GAME__.playerRender(sessionId).textureKey`; state `players.get(id).sleeping`.
- Lưu ý: các vạch chuyển động nhỏ cạnh khung 1-3 bị bỏ do dưới ngưỡng `MIN_BLOB` (30 px); chỉ là hiệu ứng phụ, không ảnh hưởng hoạt hình.

## Test status
- Lần chạy cuối: `npx playwright test tests/dance.spec.ts -g "sleep"` (bước 4): 2 passed (bước 5 là tài liệu, không chạy lại test)
- Kết quả từng test:
  - T1: PASS (tests/dance.spec.ts, "sleep T1 ...")
  - T2: PASS (tests/dance.spec.ts, "sleep T2 ...")
- Fail chi tiết:

## Verify
- Chạy lại `npx playwright test tests/dance.spec.ts -g "sleep"`: 2/2 PASS (T1, T2). `npm run typecheck` PASS.
- T1 PASS: nút "😴 Ngủ" hiện, bấm thì sprite `char-sleep-bat_girl`, chuỗi vào giấc rồi lặp 5..9, người kia thấy, múa/ăn vạ/đi/bấm lại thì dừng.
- T2 PASS: nhân vật mặc định không có nút, server từ chối `sleep`.
- Ảnh: `.agents/screenshots/task-132-sleep.png` (cô bé dơi nằm ngủ sấp, nút "Thức dậy" cạnh Múa và Ăn vạ).

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
