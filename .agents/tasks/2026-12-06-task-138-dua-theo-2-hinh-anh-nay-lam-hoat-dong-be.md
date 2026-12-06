# Task: T138 · Hành động bế nhau (potion_boy bế bat_girl trên tay), nút "🤲 Bế"

APPROVED_BY_MANAGER

Verify mode: full

## Mục tiêu
- Thêm hành động "bế" cạnh "Cõng": potion_boy bế bat_girl trên tay (một sprite đôi), cách tương tác như cõng: người được bế đi theo người bế, thả xuống bằng nút, hai người thấy cùng một hình.
- Cõng và bế loại trừ nhau; cùng quy tắc tầm, bận, thả xuống như cõng.

## Ý tưởng
- Dùng lại cơ chế cõng (`Player.carrying`/`carriedBy`, `syncCarried`, `releaseCarry`), thêm cờ `Player.carryArms` trên người bế để chọn sheet `char-cradle` (một sheet đôi, 15 khung) thay vì sheet cõng.
- Thêm `Messages.Cradle` + `handleCradle` + `CradleButton` (mẫu `CarryButton`). Ảnh chỉ có potion_boy bế bat_girl, nên ai bấm cũng được nhưng potion_boy luôn là người bế (như ôm/hôn: cặp cố định).

## Quyết định đã chốt
- Hai ảnh nguồn gần như giống nhau (cùng chiều potion_boy bế bat_girl, hàng trên 8 ảnh, hàng dưới 8 ảnh đi); dùng `req-2.jpg` (sạch, không vạch chuyển động/nốt nhạc) làm nguồn. `req-1.jpg` chỉ là bản thay thế, không dùng.
- Cặp chỉ potion_boy + bat_girl. Người bấm có thể là bat_girl (khi đó potion_boy là người bế, bat_girl được bế); hai nhân vật giống nhau bị từ chối kèm toast.
- Khi đang cõng/bế, nút của kiểu kia ẩn; nút của kiểu đang chạy hiện nhãn thả xuống ("⬇ Thả xuống" cho người bế, "⬇ Xuống" cho người được bế).

## Ngữ cảnh
- Ảnh nguồn (Dev COPY vào `client/assets-src/characters/`, thư mục đính kèm bị xoá khi ship): `.agents/attachments/T138/req-2.jpg` → `cradle-original.jpg` (cũng copy `req-1.jpg` nếu muốn lưu, không bắt buộc). Ảnh 1280x640, nền trắng, pixel art, không chữ, lưới 2 hàng x 8 ảnh. Hàng trên: ảnh 0 = potion_boy và bat_girl đứng cạnh nhau (BỎ, nhưng dùng để đo chiều cao potion_boy: cụm x 22-104, bat_girl là cụm x 113-201), ảnh 1 = hai người xích lại gần, ảnh 2 = potion_boy luồn tay bế (khom), ảnh 3-7 = đang bế, đứng yên (đầu hơi nghiêng, 5 ảnh giống nhau, loop nhẹ). Hàng dưới: 8 ảnh potion_boy bế đi (ảnh đầu đứng, 7 ảnh bước). Người bế quay hơi sang trái. Hàng trên y ~104-275, hàng dưới y ~385-558; mỗi ảnh nằm trong ô ~160 px (cụm x hàng trên: 192-329, 345-475, 493-630, 654-792, 817-952, 976-1111, 1135-1268; hàng dưới: 18-155, 176-311, 334-470, 492-629, 651-788, 810-947, 970-1106, 1129-1265).
- Sheet ra `client/public/assets/characters/cradle.png`, 1 hàng 15 khung: 0-2 = hàng trên ảnh 1-3 (chạy một lần, "bế lên"), 3-6 = hàng trên ảnh 4-7 (đứng yên, loop chậm), 7-14 = hàng dưới 8 ảnh (vòng đi). Bám `client/assets-src/characters/build_carry_sheets.py` (`foreground`, `widest_gaps`, `shrink`, `cut_row`; hàng trên dùng `TOP_MIN_X`~190 với 7 khung, hàng dưới 8 khung) và `build_hug_sheet.py` (một sheet chung cho cặp). MỘT hệ số scale: potion_boy ảnh 0 (x 22-104) cao 60 px (`bodyHeight 60`). Khung dự kiến 80x80, `feetRow 77` như carry; nếu cặp không vừa (carry đo ~72-78 px cao) thì tăng khung trong script và `shared/src/cradle.ts`. Mỗi hàng neo chân riêng như script carry; mở PNG bằng Read kiểm tra khung 6 (đứng) và 7 (đầu vòng đi) không nhảy chân quá ~2 px.
- `shared/src/carry.ts` là mẫu (đã có `CARRY_REACH = 110`, `carryFrame`). `shared/src/cradle.ts` mới:
  ```ts
  export const CRADLE_SHEET = { sheet: "/assets/characters/cradle.png", frameWidth, frameHeight, frames: 15, feetRow, bodyHeight: 60 };
  export const CRADLE_CARRIER_ID = "potion_boy"; export const CRADLE_RIDER_ID = "bat_girl";
  export const canCradlePair = (a: string, b: string) => ...; // {potion_boy, bat_girl} theo một trong hai thứ tự
  export function cradleFrame(clock: number, moving: boolean, walkClock: number): number; // intro 0-2 (5 fps) rồi moving ? 7 + floor(walkClock*8) % 8 : 3 + floor(clock*3) % 4
  ```
  Export ở `shared/src/index.ts` (cạnh `export * from "./carry"`), thêm `Messages.Cradle: "cradle"` cạnh `Carry`. `shared/src/schema.ts` cạnh `carrying`/`carriedBy` (~dòng 34): `@type("boolean") carryArms = false;` (đặt trên người bế).
- Server `server/src/rooms/BobaShopRoom.ts`: `messages.carry` ~368, `handleCarry` ~2083 (mẫu), `releaseCarry` ~2120 (thêm xoá `carryArms` cho carrier và player), `syncCarried` ~2141 (giữ nguyên). `handleCradle(client)`: nếu `player.carrying || player.carriedBy` thì `releaseCarry`; ngược lại cùng thứ tự kiểm tra như `handleCarry` (hug/kiss, bed/seat/hook, câu cá ở pond, người kia cùng `areaOf`, `Math.hypot <= CARRY_REACH`, online, không bận; từ chối bằng `client.send(ServerEvents.InteractFailed, { reason })`) nhưng dùng `canCradlePair` (sai cặp: "Chỉ bế được cặp Cậu bé pha thuốc và Cô bé dơi"); `carrier` = bên có `character === CRADLE_CARRIER_ID`; `stopEmotes` cả hai, `carrier.carrying = riderId; rider.carriedBy = carrierId; carrier.carryArms = true; syncCarried(carrier, true)`. Các chặn dance/tantrum/sleep/interact/hug/kiss đã dựa vào `carrying || carriedBy` nên tự áp dụng cho bế (toast "Đang cõng nhau..." giữ nguyên, không cần đổi). `handleCarry` đang bế (carryArms) thì vẫn gọi `releaseCarry` (nút Cõng ẩn nên không xảy ra).
- Client `client/src/scenes/ShopScene.ts`: `syncCarry` ~1756 (mẫu), `PlayerView.carrying` ~225 và nơi gán ~1274 / ~1494, nạp texture ~454 và NEAREST ~513, `CARRY_NAME_LIFT`. Thêm `PlayerView.carryArms` (đồng bộ từ `player.carryArms`). Trong `syncCarry`: nếu `view.carryArms` thì dùng `CRADLE_SHEET` + `cradleKey` + `cradleFrame` (cùng origin `feetRow/frameHeight`, scale `CHARACTER_BODY_PX / bodyHeight`, flipX khi hướng "right"); `want` cho cả hai kiểu (cõng cần `CARRY_SHEETS[id]`, bế cần `view.character.id === CRADLE_CARRIER_ID`). Nếu `carryArms` đổi trong lúc `carryActive` thì gọi `stopCarry` rồi vào lại. `client/src/scenes/characterArt.ts` (~22): `cradleKey = () => "char-cradle"`. `client/src/testHook.ts` ~20: thêm chú thích `char-cradle` vào `playerRender.textureKey`.
- UI: `client/src/ui/CarryButton.ts` (mẫu): `client/src/ui/CradleButton.ts` mới, nút `#cradle-btn` ("🤲 Bế") gửi `Messages.Cradle`, hiện khi `canCradlePair`-nhân-vật của mình (potion_boy hoặc bat_girl), không `bedId/seatId`, không câu cá ở pond; nhãn thả xuống như trên; ẩn khi đang cõng kiểu lưng (xem `carryArms` của người bế: của mình khi `me.carrying`, hoặc `players.get(me.carriedBy)?.carryArms`). Sửa `CarryButton.ts`: ẩn khi đang bế (cùng cách đọc `carryArms`). `client/index.html` ~80: thêm `<button id="cradle-btn" class="action-btn cradle-btn" type="button" hidden>🤲 Bế</button>` sau `#carry-btn`; `client/src/main.ts` ~56/102/130/662/813 (import, `$("cradle-btn")`, biến, khởi tạo, huỷ) theo `carryButton`.
- Test facts (đã dùng ở `carry T1-T3`, `tests/dance.spec.ts` ~438-620): `window.__GAME__.playerRender(sessionId)` → `{ x, y, frame, moving, textureKey }` (KHÔNG phải `playerRenderInfo`); `window.__GAME__.state.players.get(id)` (`carrying`, `carriedBy`, `carryArms`, `x`); `.room.sessionId`; `.send(type, payload)`; `debug_warp` có sẵn (`send("debug_warp", { x, y })`). Helper cục bộ trong file (không export): `uniqueUser`, `selectAndConfirm`, `joinAsGuest(page, roomId, username, gender, name)`, `send`, `sessionIdOf`, `dancingOf`, `renderOf`, `framesSeen`, `carryOf`, `positionOf`. Host chọn `Cô bé dơi` (`female`), khách `Cậu bé pha thuốc` (`male`), khách vào bằng `/?test=1&room=<roomId>`; xem `carry T1` làm mẫu. Playwright không import được module TS của shared/server: viết thẳng `char-cradle`, số khung. Hai người spawn cách nhau 80 px nên đã trong tầm.
- Selectors dự kiến: `#cradle-btn`, `#carry-btn`. Bước giao diện ghi dòng `Selectors:` ở "Trạng thái hiện tại"; bước test ĐỌC dòng đó trước.

## Plan
- [x] 1. [vừa] `client/assets-src/characters/build_cradle_sheet.py` → copy `req-2.jpg` thành `client/assets-src/characters/cradle-original.jpg`, viết script (header mô tả như `build_carry_sheets.py`) và chạy ra `client/public/assets/characters/cradle.png` (15 khung); mở PNG bằng Read kiểm tra (nền trong suốt, cặp không bị cắt, chân không nhảy). Ghi kích thước khung và `feetRow` thật vào "Trạng thái hiện tại".
- [x] 2. [khó] `shared/src/cradle.ts` (mới) + `shared/src/index.ts` (export, `Messages.Cradle`) + `shared/src/schema.ts` (`Player.carryArms`) + `server/src/rooms/BobaShopRoom.ts` (`messages.cradle`, `handleCradle`, `releaseCarry` xoá `carryArms`). Dùng khung/`feetRow` đúng như bước 1. Chạy `npm run typecheck`.
- [x] 3. [khó] `client/src/scenes/ShopScene.ts` (nạp `char-cradle` + NEAREST, `PlayerView.carryArms`, `syncCarry` chọn sheet bế) + `client/src/scenes/characterArt.ts` (`cradleKey`) + `client/src/ui/CradleButton.ts` (mới) + `client/src/ui/CarryButton.ts` (ẩn khi bế) + `client/index.html` (`#cradle-btn`) + `client/src/main.ts` + `client/src/testHook.ts` (chú thích). Chạy `npm run typecheck`. Ghi dòng `Selectors:` vào "Trạng thái hiện tại".
- [x] 4. [vừa] `tests/dance.spec.ts` → thêm T1-T3 của task này (tên test bắt đầu bằng `cradle`), đọc dòng `Selectors:` trước, tái dùng helper. Chạy `npx playwright test tests/dance.spec.ts -g "cradle"`.
- [x] 5. [dễ] `README.md` + `AGENTS.md`: README mục Gameplay và Controls (nút Bế cạnh Cõng, chỉ cặp potion_boy + bat_girl, potion_boy luôn là người bế, loại trừ với cõng); AGENTS.md: `cradle` trong `Messages`, `Player.carryArms` và luật bế trong Architecture (Carry), `cradle.ts` trong Codebase Map, `build_cradle_sheet.py` trong `client/assets-src`. Ghi "Docs checked" vào "Trạng thái hiện tại".

## Test cases
- [x] T1. Bế và đi — bat_girl (host) bấm Bế, potion_boy bế cô, hai bên thấy cùng hình, đi theo, thả xuống — tests/dance.spec.ts
  - Setup: 2 browser context như `carry T1`: host `Cô bé dơi` tạo phòng, khách `Cậu bé pha thuốc` vào bằng `?room=`; tên duy nhất. `hostId`, `guestId` bằng `sessionIdOf`.
  - Steps: 1. Cả hai: `#cradle-btn` hiện nhãn "🤲 Bế". 2. Host click `#cradle-btn`. 3. Chờ trên cả hai trang: `players.get(guestId).carrying === hostId`, `players.get(hostId).carriedBy === guestId`, `players.get(guestId).carryArms === true`. 4. Cả hai trang: `renderOf(guestId).textureKey === "char-cradle"`; sau ~1,5 s `frame` trong 3..6 (đứng yên). `#carry-btn` ẩn ở cả hai; nhãn `#cradle-btn` khách "⬇ Thả xuống", host "⬇ Xuống". 5. Khách giữ `d` ~500 ms: `framesSeen` của khách có ít nhất 2 giá trị, tất cả trong 7..14; trên trang host `x` của host tăng và `|x - guestX| < 2`. 6. Host `send("dance")`: `dancingOf(hostId) === false`. 7. Host click `#cradle-btn` (thả). 8. Chờ `carrying === ""`, `carriedBy === ""`, `carryArms === false` ở cả hai; `renderOf(guestId).textureKey === "char-potion_boy"`.
  - Assert: như trên; sau bước 8 host giữ `d` ~300 ms thì `x` host đổi (đi lại được).
- [x] T2. Người kia bấm và ngoài tầm — potion_boy (khách) bấm Bế; xa thì từ chối; người bế thả bằng cùng nút — tests/dance.spec.ts
  - Setup: như T1.
  - Steps: 1. Host `send("debug_warp", { x: hostX + 400, y: hostY })`. 2. Khách click `#cradle-btn`, chờ 500 ms. 3. Host warp về cạnh khách (`x = guest.x + 40`). 4. Khách click `#cradle-btn`. 5. Khách click `#cradle-btn` lần nữa.
  - Assert: sau bước 2 `carrying === ""` và `carriedBy === ""` ở cả hai; sau bước 4 `players.get(guestId).carrying === hostId`, `renderOf(guestId).textureKey === "char-cradle"`; sau bước 5 cả hai trường rỗng, `carryArms === false`, `textureKey === "char-potion_boy"`.
- [x] T3. Loại trừ và cặp không hợp lệ — đang bế thì Cõng bị chặn; hai bat_girl không bế được — tests/dance.spec.ts
  - Setup: ca A: như T1 (host `Cô bé dơi`, khách `Cậu bé pha thuốc`); ca B (cùng test, phòng thứ hai): host và khách đều `Cô bé dơi` (`joinAsGuest(..., "female", "Cô bé dơi")`).
  - Steps: A: 1. Khách click `#cradle-btn`, chờ bế xong. 2. Khách `send("carry")`, chờ 500 ms. B: 1. Host click `#cradle-btn`, chờ 500 ms.
  - Assert: A: sau bước 2 vẫn không thả sai: nếu `send("carry")` làm thả thì chấp nhận được, KHÔNG được thành cõng kiểu lưng: `carryArms` chỉ là `true` (đang bế) hoặc `carrying === ""` (đã thả), không bao giờ `textureKey === "char-carry-potion_boy"`. B: `carrying === ""`, `carriedBy === ""`, `renderOf(hostId).textureKey === "char-bat_girl"`.

## Trạng thái hiện tại
- Bước 1 xong: `client/assets-src/characters/build_cradle_sheet.py` + `cradle-original.jpg` (copy từ `req-2.jpg`) sinh ra `client/public/assets/characters/cradle.png` (1200x80, 15 khung, nền trong suốt, cặp không bị cắt, chân không nhảy: khung 6 đáy 78, khung 7 đáy 78).
- Kích thước khung thật: `frameWidth` 80, `frameHeight` 80, `feetRow` 77, `bodyHeight` 60 (scale 0.392; cặp cao tối đa 67 px nên vừa khung 80x80, không cần tăng).
- Bước 2 xong: `shared/src/cradle.ts` (mới, khung 80x80, `feetRow` 77, `bodyHeight` 60, `cradleFrame`, `canCradlePair`), export + `Messages.Cradle` trong `shared/src/index.ts`, `Player.carryArms` trong `shared/src/schema.ts`, `messages.cradle` + `handleCradle` trong `BobaShopRoom.ts`; `releaseCarry` và `syncCarried` xoá `carryArms`.
- Bước 3 xong: `ShopScene.ts` (nạp `char-cradle` + NEAREST, `PlayerView.carryArms`/`carryActiveArms`, `syncCarry` chọn sheet bế, đổi kiểu thì `stopCarry` rồi vào lại), `characterArt.ts` (`cradleKey`), `ui/CradleButton.ts` (mới), `ui/CarryButton.ts` (ẩn khi bế, export hàm `cradling`), `index.html`, `main.ts`, `testHook.ts` (chú thích).
- Selectors: #cradle-btn (client/index.html, client/src/ui/CradleButton.ts; nhãn "🤲 Bế" / "⬇ Thả xuống" cho người bế / "⬇ Xuống" cho người được bế), #carry-btn (client/index.html, ẩn khi đang bế); texture `char-cradle` trong `playerRender(sessionId).textureKey`; `players.get(id).carryArms`.
- Lưu ý: `cradling()` đặt trong `CarryButton.ts` và `CradleButton.ts` import lại, không tạo file chung mới.
- Bước 4 xong: `tests/dance.spec.ts` thêm `cradle T1`-`T3` (dùng `#cradle-btn`, `#carry-btn`, `char-cradle`, `players.get(id).carryArms`). Chạy `npx playwright test tests/dance.spec.ts -g "cradle"`: 3 passed.
- Lưu ý: cradle T3 ca A chấp nhận một trong hai kết quả sau khi người bế gửi `carry` (vẫn bế hoặc đã thả), theo plan; test chỉ khẳng định không bao giờ thành cõng lưng (`char-carry-potion_boy`).
- Bước 5 xong: README.md (Gameplay mục Bế, Controls dòng Bế) và AGENTS.md (Messages `cradle`, `Player.carryArms`, Architecture Cradle, Codebase Map `cradle.ts`, `build_cradle_sheet.py`). Docs checked: đã cập nhật.

## Test status
- Lần chạy cuối: bước 5 chạy `npm run typecheck` (PASS), không có spec. Bước 4 trước đó: `npx playwright test tests/dance.spec.ts -g "cradle"` (3 passed).
- Kết quả từng test: T1 PASS, T2 PASS, T3 PASS
- Fail chi tiết: không

## Verify
- `npm run typecheck`: PASS. `npx playwright test tests/dance.spec.ts -g "cradle"`: T1 PASS, T2 PASS, T3 PASS (chạy lại ở Verify).
- Mở app 2 phiên (host Cô bé dơi, khách Cậu bé pha thuốc): host bấm Bế, sprite đôi `char-cradle` hiện đúng, nút "⬇ Thả xuống"/"⬇ Xuống", nút Cõng ẩn, khách đi được khi đang bế. PASS.
- Ảnh: `.agents/screenshots/task-138-cradle-host-held.png`, `.agents/screenshots/task-138-cradle-guest-walking.png`.
- Đọc diff: khớp plan, docs đã cập nhật.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
