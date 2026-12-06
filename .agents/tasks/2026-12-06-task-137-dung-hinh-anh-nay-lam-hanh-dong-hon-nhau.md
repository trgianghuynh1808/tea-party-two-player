# Task: T137 · Hành động hôn nhau (potion_boy + bat_girl), nút "😘 Hôn"

APPROVED_BY_MANAGER

Verify mode: full

## Mục tiêu
- Một trong hai người (potion_boy hoặc bat_girl, ai bấm "😘 Hôn" cũng được) hôn người kia khi đứng gần: hai bên thấy cùng một hình hai người hôn nhau.
- Khi một trong hai di chuyển (hoặc bấm "✋ Dừng hôn", vào giường/ghế, câu cá, dùng cửa...) thì nụ hôn mất, cả hai đi lại bình thường. Cách tương tác y hệt Ôm (T136).

## Ý tưởng
- Nhân đôi cơ chế Ôm: sheet đôi `kiss.png` (16 khung: 8 khung vào hôn chạy một lần, rồi vòng lặp) vẽ cả hai người trong MỘT sprite trên `PlayerView` của người neo (sessionId nhỏ hơn), người kia ẩn thân.
- Server: `Messages.Kiss` toggle, `Player.kissWith` đặt ở cả hai, `handleKiss`/`releaseKiss` giống `handleHug`/`releaseHug`; chỗ nào đang thả ôm thì thả hôn luôn (gộp bằng một helper nhỏ). Ôm và hôn loại trừ nhau.
- Client: `syncKiss` mẫu `syncHug`, `KissButton` mẫu `HugButton`; sheet dựng bằng `build_kiss_sheet.py` sao từ `build_hug_sheet.py`.

## Quyết định đã chốt
- Ai bấm cũng được, không xin phép; điều kiện y hệt Ôm: cặp potion_boy + bat_girl, trong tầm `KISS_REACH` (110 px, cùng khu vực), người kia rảnh (không giường/ghế/câu cá/cõng/được cõng/ôm/hôn, online). Người kia được kéo sát `KISS_GAP` cạnh người bấm.
- Đang hôn thì múa/ăn vạ/ngủ/cõng/ôm/tương tác bị từ chối; đang ôm thì hôn bị từ chối (toast qua `ServerEvents.InteractFailed`). Bắt đầu hôn tắt múa/ăn vạ/ngủ của cả hai. Di chuyển = mất hôn, không có "không cho đi".
- Vòng lặp hôn dùng khung 8-13 (6 khung); khung 14-15 (hai người đứng xa nhau lại) vẫn nằm trong sheet nhưng không phát (không có hoạt ảnh kết thúc, vì server thả hôn ngay khi ai đó đi).
- Nút: "😘 Hôn" / "✋ Dừng hôn" (nút Ôm giữ nhãn "✋ Buông ra").

## Ngữ cảnh
- Ảnh nguồn (Dev COPY vào `client/assets-src/characters/kiss-original.jpg`, thư mục đính kèm bị xoá khi ship): `.agents/attachments/T137/req-1.jpg` (1280x640, nền trắng, pixel art, không chữ, 2 hàng x 8 ảnh, cùng bố cục với ảnh Ôm). Dev mở bằng Read. Hàng trên: 0 = hai người đứng cạnh nhau (potion_boy trái quay phải, bat_girl phải quay trái); 1-3 = bat_girl nhìn lên, có vạch nhỏ, tiến lại; 4-7 = ôm eo và môi chạm nhau, tim hồng ở ảnh 5-6. Hàng dưới: 8-12 = đang hôn (tim ở 9), 13 = tách môi, vẫn ôm, có tim, 14-15 = đứng cạnh nhau, má hồng.
- Số đo (nền = `min(r,g,b) < 225` là vật): hàng trên y 84-257, hàng dưới y 351-526. Cụm x hàng trên: (22-166)(189-327)(359-491)(509-639)(662-786)(819-943)(979-1105)(1135-1257); hàng dưới: (25-147)(188-304)(343-463)(499-620)(657-784)(812-947)(971-1105)(1131-1270). Cả hai hàng đúng 8 cụm tách bằng khoảng trắng (`widest_gaps` như `build_hug_sheet.py`). Ảnh 0: potion_boy x 22-103, y 95-257 (cao 162 px). MỘT hệ số scale cho cả sheet: 162 px nguồn -> 60 px (~0,37); khung rộng nhất ~53 px sau scale nên `KISS_FRAME_W/H = 64x64`. Mỗi hàng neo chân riêng ở `feetRow` (như script ôm; in độ lệch chân, nếu khung 7 và 8 nhảy quá ~2 px thì neo chung). Ghi ra `client/public/assets/characters/kiss.png` (1 hàng 16 khung); mở bằng Read kiểm tra (nền trong suốt, tim không bị cắt, không dính khung bên). Hằng số trong script (`ROW_BANDS`, `BOY_X`, `MIN_BLOB`) phải chỉnh theo số đo trên, không để nguyên của ôm.
- Mẫu sao chép: `shared/src/hug.ts` (`HUG_SHEET`, `HUG_REACH`, `HUG_GAP`, `HUG_INTRO_FRAMES` 8, `HUG_LOOP_FRAMES`, `HUG_INTRO_FPS` 6, `HUG_LOOP_FPS` 3, `canHug`, `canHugPair`, `hugFrame(clock)`). `shared/src/kiss.ts` mới cùng dạng, `KISS_LOOP_FIRST = 8`, `KISS_LOOP_FRAMES = 6`, `kissFrame(clock)` = khung 0-7 một lần rồi 8-13 lặp; export ở `shared/src/index.ts` cạnh hug, `Messages.Kiss: "kiss"` cạnh `Hug`. Schema `shared/src/schema.ts` cạnh `hugWith`: `@type("string") kissWith = ""`.
- Server `server/src/rooms/BobaShopRoom.ts` (tìm bằng `grep -n -i hug`): `messages.hug` ~368, `handleHug` ~2152, `releaseHug` ~2204, các chỗ gọi `releaseHug` (~578 `onLeave`, ~605 `releaseName`, ~730 `takeOver`, ~1073 `startShift`, ~1718 `handleStartFishing`, ~1838 `handleDebugWarp`, ~1930 `handlePosition` dịch > 0,5 px, ~1944 `lieDown`, ~1990 `sitDown`, ~2227 `handleCarry`), các chỗ từ chối khi `hugWith` (~2038/2052/2066 dance/tantrum/sleep trả im lặng, ~2082 `handleCarry` và ~2298 `handleInteract` dùng `fail("...")`, ~2101/2176 kiểm tra người kia rảnh). Làm: thêm `kissWith` vào MỌI điều kiện có `hugWith`; thêm `handleKiss`/`releaseKiss` như hôn-ôm; thêm `private releaseEmbrace(sessionId)` gọi cả `releaseHug` lẫn `releaseKiss` rồi thay các lời gọi `releaseHug` ngoài `handleHug` bằng nó. `handleHug` từ chối "Đang hôn nhau, hãy dừng trước" khi `kissWith`; `handleKiss` từ chối "Đang ôm nhau, hãy buông ra trước" khi `hugWith`. Toast khác: "Đang hôn nhau, hãy dừng trước". Không có chỗ ngồi chưa thả: `releaseEmbrace` phải được gọi ở đúng các chỗ trên.
- Client `client/src/scenes/ShopScene.ts` (`grep -n -i hug`): nạp texture ~446 và NEAREST ~504, `PlayerView` field ~232-241 và khởi tạo ~1266, `onPlayerChanged` ~1478 (`view.hugWith = player.hugWith`), `setCharacterFrame` ~1456 (chặn `hugActive`), `animateWalk` ~1524 (`if (this.syncHug(view, dt)) return;`), vòng update ~716, `syncHug`/`stopHug` ~1622-1665. Thêm `kissWith/kissActive/kissHidden/kissClock`, `syncKiss`/`stopKiss` y hệt; `syncKiss` gọi ngay sau `syncHug`. Một view chỉ có thể ôm HOẶC hôn nên hai hàm không tranh nhau; người không phải neo ẩn thân khi neo đang vẽ hôn (kể cả vòng màu dưới chân `ring`). `characterArt.ts` thêm `kissKey = () => "char-kiss"`. `client/src/ui/KissButton.ts` mới (mẫu `client/src/ui/HugButton.ts`, dùng `canKiss`, `me.kissWith`, nhãn "😘 Hôn" / "✋ Dừng hôn"; ẩn nút Hôn khi `me.hugWith`, và ẩn nút Ôm khi `me.kissWith`). `client/index.html` ~81: thêm `<button id="kiss-btn" class="action-btn kiss-btn" type="button" hidden>😘 Hôn</button>` sau `#hug-btn`; `client/src/main.ts` ~57/102/129/661/810 làm như `hugButton`; `client/src/ui/HugButton.ts` ẩn khi `me.kissWith`; `client/src/testHook.ts` ~20 thêm `char-kiss` vào chú thích.
- Test facts: `window.__GAME__.playerRender(sessionId)` -> `{ x, y, frame, moving, textureKey }`; `window.__GAME__.state.players.get(id)` (`kissWith`, `hugWith`, `x`, `y`), `.room.sessionId`, `.send(type, payload)`; `debug_warp` (`send("debug_warp", { x, y })`, e2e chạy `DEBUG_WARP=1`). Hai người spawn cách nhau 80 px nên đã trong tầm 110. Neo = `[hostId, guestId].sort()[0]` (so sánh chuỗi); thân người kia ẩn nhưng `textureKey` của họ vẫn là `char-<id>`. `tests/dance.spec.ts` có sẵn helper cục bộ (không export): `uniqueUser`, `selectAndConfirm`, `joinAsGuest(page, roomId, username, gender, name)`, `send`, `sessionIdOf`, `dancingOf`, `renderOf`, `framesSeen`, `hugOf`, `positionOf`; xem `hug T1/T2` (cuối file) làm mẫu: host `Cô bé dơi` `female`, khách `Cậu bé pha thuốc` `male`, khách vào `/?test=1&room=<roomId>`. Khung intro tính theo game time, trang khách có thể chậm: chờ khung >= 8 trước khi lấy mẫu như `hug T1`. Playwright không import được module TS của shared/server: viết số liệu (`char-kiss`, khung 0..13) thẳng trong test. Thêm `kissOf` đọc `kissWith`.
- Selectors dự kiến: `#kiss-btn`, `#hug-btn`. Bước giao diện ghi lại dòng `Selectors:` ở "Trạng thái hiện tại"; bước test ĐỌC dòng đó trước.

## Plan
- [x] 1. [vừa] `client/assets-src/characters/build_kiss_sheet.py` -> copy ảnh nguồn như ở Ngữ cảnh, viết script dựa trên `build_hug_sheet.py` (header mô tả, số đo kiss), chạy ra `client/public/assets/characters/kiss.png` (16 khung, 1 hàng); mở PNG bằng Read kiểm tra. Ghi vào "Trạng thái hiện tại" kích thước khung và `feetRow` thật đã dùng.
- [x] 2. [khó] `shared/src/kiss.ts` (mới) + `shared/src/index.ts` (export, `Messages.Kiss`) + `shared/src/schema.ts` (`Player.kissWith`) + `server/src/rooms/BobaShopRoom.ts` (`messages.kiss`, `handleKiss`, `releaseKiss`, `releaseEmbrace` thay mọi chỗ thả ôm, từ chối khi `kissWith` ở dance/tantrum/sleep/interact/carry/hug, kiểm tra rảnh có `kissWith`). Dùng `KISS_SHEET` với kích thước và `feetRow` đúng như bước 1. Chạy `npm run typecheck`.
- [x] 3. [khó] `client/src/scenes/ShopScene.ts` (nạp texture + NEAREST, `PlayerView` thêm field, `syncKiss`, `stopKiss`, ẩn thân người không phải neo, `setCharacterFrame` bỏ qua khi `kissActive`) + `client/src/scenes/characterArt.ts` (`kissKey`) + `client/src/ui/KissButton.ts` (mới) + `client/src/ui/HugButton.ts` (ẩn khi đang hôn) + `client/index.html` (`#kiss-btn`) + `client/src/main.ts` + `client/src/testHook.ts` (chú thích) + `client/src/style.css` (chỉ nếu sáu nút không vừa chiều ngang, nút >= 44 px). Chạy `npm run typecheck`. Ghi dòng `Selectors:` vào "Trạng thái hiện tại".
- [x] 4. [vừa] `tests/dance.spec.ts` -> thêm T1-T2 của task này (tên test bắt đầu bằng `kiss`), đọc dòng `Selectors:` trước, tái dùng helper trong file. Chạy `npx playwright test tests/dance.spec.ts -g "kiss"` rồi `npx playwright test tests/dance.spec.ts -g "hug"` (ôm không được hỏng).
- [x] 5. [dễ] `README.md` + `AGENTS.md`: README mục Gameplay và Controls (nút Hôn cạnh Ôm, ai bấm cũng được, di chuyển là mất hôn, chỉ cặp potion_boy + bat_girl, ôm và hôn loại trừ nhau); AGENTS.md: `kiss` trong `Messages`, `Player.kissWith` và luật hôn trong Architecture (cạnh Hug), `kiss.ts` trong Codebase Map, `build_kiss_sheet.py` trong `client/assets-src`; sửa câu của Hug nếu `releaseHug` nay đi qua `releaseEmbrace`. Ghi "Docs checked" vào "Trạng thái hiện tại".

## Test cases
- [x] T1. Hôn và mất hôn khi đi — bat_girl (host) hôn potion_boy (khách), hai bên thấy cùng một hình ở người neo, khách đi thì mất hôn — tests/dance.spec.ts
  - Setup: 2 browser context như `hug T1`: host `Cô bé dơi` tạo phòng, khách `Cậu bé pha thuốc` vào bằng `?room=`; tên duy nhất. `hostId`, `guestId` bằng `sessionIdOf`; `anchorId = [hostId, guestId].sort()[0]`.
  - Steps: 1. Cả hai: `#kiss-btn` hiện, nhãn "😘 Hôn". 2. Host click `#kiss-btn`. 3. Chờ trên cả hai trang: `kissWith` của host = `guestId` và của khách = `hostId`. 4. Cả hai trang: `renderOf(anchorId).textureKey === "char-kiss"`; chờ khung >= 8 rồi mẫu 1 s: mọi `frame` trong 8..13. Cả hai nút có nhãn "✋ Dừng hôn"; `|x_host - x_guest|` <= 32. 5. Khách `send("dance")`: `dancingOf(guestId) === false`. 6. Khách giữ phím `d` ~300 ms. 7. Chờ `kissWith === ""` ở cả hai người, ở cả hai trang; `renderOf(anchorId).textureKey` trở lại `char-<id>` của neo.
  - Assert: như trên; sau bước 7 nút trở lại "😘 Hôn".
- [x] T2. Vai ngược, ngoài tầm, buông bằng nút, loại trừ với ôm — potion_boy (khách) hôn bat_girl (host); xa thì từ chối; đang hôn thì ôm bị từ chối — tests/dance.spec.ts
  - Setup: như T1.
  - Steps: 1. Host `send("debug_warp", { x: <hostX + 400>, y: <hostY> })`; 2. Khách click `#kiss-btn`, chờ 500 ms. 3. Host warp về cạnh khách (`x = khách.x + 40`). 4. Khách click `#kiss-btn`. 5. Host `send("hug")`, chờ 500 ms. 6. Host click `#kiss-btn` (dừng bằng người kia).
  - Assert: sau bước 2 `kissWith === ""` ở cả hai; sau bước 4 `kissWith` của khách = hostId và của host = guestId, `renderOf(anchorId).textureKey === "char-kiss"`; sau bước 5 `hugWith === ""` ở cả hai và `kissWith` vẫn còn; sau bước 6 cả hai `kissWith` rỗng, `textureKey` neo trở lại `char-<id>`.

## Trạng thái hiện tại
- Bước 1 xong: `client/assets-src/characters/build_kiss_sheet.py` + `kiss-original.jpg` -> `client/public/assets/characters/kiss.png` (1024x64, 16 khung 64x64 một hàng, scale 0,368). `feetRow` thật = 63 (không phải 61 như ôm): khung 6 và 9 cao 64 px do tim nên không vừa với 61. Cả hai hàng cùng neo ở 63, độ lệch chân 0 px. Đã mở PNG kiểm tra: nền trong suốt, tim không bị cắt, không dính khung bên. `BOY_X` = (15, 108), `ROW_BANDS` = [(70, 270), (336, 540)]. Bước 2 dùng `KISS_FRAME_W/H = 64`, `feetRow` 63 nếu cần.
- npm run typecheck: PASS (bước này không có spec Playwright).
- Bước 2 xong: `shared/src/kiss.ts` (`KISS_SHEET` feetRow 63, `kissFrame`, `canKissPair`, `KISS_REACH/GAP`; export ở `index.ts`, `Messages.Kiss`), `Player.kissWith`, server `messages.kiss`, `handleKiss`, `releaseKiss`, `releaseEmbrace` (thay mọi chỗ thả ôm ngoài `handleHug`), từ chối khi `kissWith` ở dance/tantrum/sleep/interact/carry/hug và kiểm tra người kia rảnh. npm run typecheck: PASS (bước này không có spec Playwright).
- Bước 3 xong: `ShopScene.ts` (nạp `char-kiss` + NEAREST, field `kissWith/kissActive/kissHidden/kissClock`, `syncKiss` gọi sau `syncHug`, `stopKiss`, `setCharacterFrame` bỏ qua khi `kissActive`), `characterArt.ts` (`kissKey`), `ui/KissButton.ts` (mới, ẩn khi đang ôm), `ui/HugButton.ts` (ẩn khi đang hôn), `index.html`, `main.ts`, `testHook.ts` (chú thích). `style.css` không đổi: `.action-bar` đã `flex-wrap`, nút giữ min-height 44 px. npm run typecheck: PASS (bước này không có spec Playwright).
- Selectors: #kiss-btn (client/index.html, nhãn "😘 Hôn" / "✋ Dừng hôn", logic client/src/ui/KissButton.ts), #hug-btn (client/index.html, ẩn khi đang hôn); texture `char-kiss` qua `window.__GAME__.playerRender(sessionId).textureKey` trên view neo (sessionId nhỏ hơn); `Player.kissWith` qua `window.__GAME__.state.players.get(id).kissWith`.
- Lưu ý: chưa kiểm tra trên trình duyệt (plan chỉ có typecheck ở bước 2-3); hoạt ảnh hôn và các nút sẽ được test ở bước 4 (T1, T2).
- Bước 5 xong (Docs checked): README.md (mục Gameplay: đoạn Hôn sau Ôm, luật loại trừ Ôm/Hôn; mục Controls: dòng Kiss), AGENTS.md (Hug sửa thành `releaseEmbrace`, đoạn Kiss, `kiss` trong Messages, `kiss.ts` và `build_kiss_sheet.py` trong Codebase Map). `npm run typecheck`: PASS. Không có spec Playwright ở bước này.
- Lưu ý: bước 5 chỉ sửa tài liệu; không đổi code.
- Lưu ý: còn lỗi chính tả nhỏ trong comment `ShopScene.ts` ("kissged"/"kissging", từ sao chép của hug); không ảnh hưởng chạy.
- Lưu ý (đã xử lý ở bước 2): bước 2 dùng feetRow 63 (khung 64 px, chân ở hàng cuối), không phải 61 như `hug.ts`.
- Bước 4 xong: `tests/dance.spec.ts` thêm `kiss T1` và `kiss T2` (helper `kissOf`). `npm run typecheck`: PASS. `npx playwright test tests/dance.spec.ts -g "kiss"`: 2 passed. `npx playwright test tests/dance.spec.ts -g "hug"`: 3 passed (gồm `hug T1`, `hug T2` và `kiss T2` vì tên có chữ "hug"). Chưa chạy spec nào khác.

## Test status
- Lần chạy cuối: `npx playwright test tests/dance.spec.ts -g "kiss"` và `-g "hug"` (2026-12-06, bước 4), tất cả PASS. Bước 5 chỉ đổi tài liệu, không chạy lại test.
- Kết quả từng test:
  - T1: PASS (`kiss T1`, tests/dance.spec.ts)
  - T2: PASS (`kiss T2`, tests/dance.spec.ts)
- Fail chi tiết:

## Verify
- `npm run typecheck`: PASS.
- `npx playwright test tests/dance.spec.ts -g "kiss|hug"`: 4 passed (hug T1, hug T2, kiss T1, kiss T2).
- T1 (hôn, hai bên thấy cùng hình ở người neo, đi thì mất): PASS (spec `kiss T1`).
- T2 (vai ngược, ngoài tầm, loại trừ với ôm, buông bằng nút): PASS (spec `kiss T2`).
- Nhìn bằng mắt (2 phiên, host bat_girl bấm Hôn): cả hai trang vẽ cùng một sprite hai người hôn nhau, nút đổi thành "✋ Dừng hôn", nút Ôm ẩn khi đang hôn, không lỗi cắt khung. Ảnh: `.agents/screenshots/task-137-kiss-host.png`, `.agents/screenshots/task-137-kiss-guest.png`.
- Review diff: không có vấn đề chặn. Docs (README, AGENTS) đã cập nhật.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
