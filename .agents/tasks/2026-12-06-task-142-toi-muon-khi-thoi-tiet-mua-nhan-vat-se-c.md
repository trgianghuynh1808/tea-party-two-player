# Task: Cầm dù khi trời mưa (T142)

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Khi thời tiết mưa (xuân · ban đêm, hạt mưa `particle === "rain"`), nhân vật đứng ngoài trời cầm chiếc dù trong ảnh mẫu (dù vàng pixel-art, tay cầm cong).
- Khi 2 người đang cõng hoặc bế nhau, người được cõng / được bế là người cầm dù (người cõng / bế không cầm).
- Trong nhà (tiệm, nhà hàng) hoặc hết mưa thì không có dù.

## Ý tưởng
- Thêm hàm `isRaining(slot)` vào `shared/src/weather.ts`; client vẽ dù là một Image con của container `PlayerView` (như `farmTool`), bật khi: đang mưa + `areaOf` của người đó không phải shop/restaurant + đang đứng hoặc đi bộ bình thường.
- Cõng / bế: view của người cõng đã vẽ cả hai người trong một sprite (`char-carry-<id>` / `char-cradle`), nên dù được vẽ trên view người cõng, đặt trên đầu người được cõng (offset riêng cho cõng và bế), người cõng không có dù riêng.
- Ảnh dù cắt từ ảnh mẫu bằng `cutout_white.py` (bỏ nền trắng, giọt mưa, chữ watermark), lưu `client/public/assets/items/umbrella.png`.

## Quyết định đã chốt
-

## Ngữ cảnh
- Ảnh mẫu: `.agents/attachments/T142/req-1.jpg` (260x280): dù vàng cam pixel-art, canopy phía trên, cán đen nâu cong móc ở dưới, vài giọt mưa xanh nhỏ ở trên và chữ watermark ở góc dưới. Dev phải copy ảnh vào `client/assets-src/sheets/umbrella-t142.jpg` (thư mục đính kèm bị xoá khi task ship). `client/assets-src/tools/cutout_white.py <in> <out>` chỉ giữ blob lớn nhất nên bỏ được giọt mưa và watermark; kiểm tra bằng mắt kết quả (canopy không bị mất viền).
- `shared/src/weather.ts`: `WEATHER_LOOKS[weatherKey(slot)].particle`; chỉ `spring_night` là `"rain"`. Thêm `export function isRaining(slot: number): boolean` ở đó (shared đã export qua `index.ts`, kiểm tra weather.ts đã được re-export).
- `client/src/scenes/ShopScene.ts`:
  - `interface PlayerView` (~dòng 172) có `farmTool: Image` (con của container, tạo trong `createPlayerView` ~1236, mảng con `[shadow, sprite, farmTool, name, heldCup, heldLabel, zzz]`): thêm `umbrella` theo cách này; preload texture như `preloadFarmToolTextures(scene)` (xem `farmToolArt.ts`).
  - Thời tiết hiện tại: `this.room.state.weatherSlot` (gần dòng 773 `weatherView.setWeather(...)`). Ngoài trời: `areaOf(view.container)` khác `"shop"` và `"restaurant"` (cùng điều kiện dòng 878); phải tính cho TỪNG view, không dùng `this.area` của người chơi local.
  - `animateWalk(view, dt)` (~1400) gọi lần lượt `syncHug`, `syncKiss`, `syncCarry`, ... Thêm `syncUmbrella(view)` chạy mỗi frame cho mọi view (kể cả khi các hàm sync trả về sớm; nên gọi ở nơi cập nhật từng view ngay sau `animateWalk`).
  - Trạng thái view: `view.carrying` (sessionId người được cõng, "" = không), `view.carryArms` (true = bế), `view.carryActive`, `view.carriedBy`, `view.hugActive/hugHidden`, `view.kissActive/kissHidden`, `view.danceActive`, `view.tantrumActive`, `view.sleepActive`, `view.bedId`, `view.seatId`. View của người được cõng/bế bị ẩn và đi theo người cõng.
  - Quy tắc hiện dù (`wantUmbrella`): đang mưa && ngoài trời && không dance/tantrum/sleep/hug/kiss/bed/seat && không `carriedBy` (view bị ẩn thì luôn tắt) && (không cõng hoặc `carryActive`). Người cõng (`carryActive`) vẫn là view vẽ dù nhưng dù nằm trên đầu người được cõng: offset khác nhau cho cõng (`carryArms` false) và bế (`carryArms` true); thử bằng ảnh chụp rồi chốt hằng số trong `client/src/scenes/umbrellaArt.ts` (mới: texture key, URL `assets/items/umbrella.png` dùng `import.meta.env.BASE_URL`, chiều rộng ~46 px, offset đứng/cõng/bế). Dù đứng thường: tán nằm trên đầu (quanh `HEAD_Y`), cán đi xuống tay; đặt phía sau hay trước sprite tuỳ cái nhìn đẹp hơn; không che nameLabel.
  - Test hook: `playerRenderInfo`/`farmToolInfo` ~1044-1095 là mẫu. Thêm `umbrellaInfo(sessionId): { visible: boolean; onRider: boolean; textureKey: string } | null` (`onRider` = dù vẽ ở vị trí người được cõng/bế), khai báo trong `client/src/testHook.ts` (type `GameTestHook`, thêm `umbrella: (sessionId) => ...` cạnh `farmTool`).
- Test facts: `debug_weather { slot }` cần `DEBUG_WARP=1` (config Playwright đã bật); slot 1 = xuân đêm (mưa), slot 0 = xuân ngày (không mưa). Ngoài trời: `debug_warp { x: 480, y: 1400 }` (sân); trong tiệm: `{ x: 480, y: 300 }`. Mẫu setSlot và `joinAsHost`: `tests/weather.spec.ts`, `tests/helpers.ts`. Mẫu 2 người với nhân vật chọn sẵn (host bat_girl "female"/"Cô bé dơi", khách potion_boy "male"/"Cậu bé pha thuốc"): `tests/dance.spec.ts` (`selectAndConfirm`, `joinAsGuest`, `sessionIdOf`; spec không import được code server). Người cõng phải là potion_boy: khách gửi `send("carry")` khi host (bat_girl) trong 110 px (cả hai spawn gần nhau; nếu xa thì `debug_warp` cả hai về cùng điểm trước); `state.players.get(id).carrying` / `.carriedBy` xác nhận đã cõng. Bế: `send("cradle")`, `carryArms` true. Sau `debug_weather` đợi `state.weatherSlot` đổi (helper `setSlot` trong weather.spec.ts) rồi `expect.poll` hook `umbrella(sessionId)`.
- Tên dễ nhầm: khung/phía người được cõng không có view riêng hiển thị (view ẩn), nên kiểm tra dù của cặp qua view người cõng (`umbrella(carrierId).onRider === true`) và `umbrella(riderId).visible === false`.

## Plan
- [x] 1. [dễ] `client/assets-src/tools/cut_umbrella.py` (mới): copy `.agents/attachments/T142/req-1.jpg` vào `client/assets-src/sheets/umbrella-t142.jpg`, viết script ngắn gọi cùng logic với `cutout_white.py` (hoặc chạy trực tiếp `python3 cutout_white.py ../sheets/umbrella-t142.jpg ../../public/assets/items/umbrella.png`; tạo thư mục `items` nếu thiếu), xem ảnh kết quả bằng Read để chắc không còn giọt mưa/chữ và tán dù còn nguyên viền; commit cả `client/public/assets/items/umbrella.png`. Thêm 1 dòng mô tả script vào Codebase Map của `AGENTS.md` (làm ở bước 4).
- [x] 2. [khó] `shared/src/weather.ts` → `isRaining(slot)`; `client/src/scenes/umbrellaArt.ts` (mới: key, preload, kích thước, offset); `client/src/scenes/ShopScene.ts` → `PlayerView.umbrella`, `createPlayerView`, `syncUmbrella(view)` theo quy tắc ở Ngữ cảnh, `umbrellaInfo(sessionId)`; `client/src/testHook.ts` → hook `umbrella`. Chạy `npm run typecheck`. Mở game `?test=1` (`DEBUG_WARP=1`), warp ra sân, `debug_weather {slot:1}`, chụp thử ảnh một người đứng, một cặp cõng, một cặp bế, chỉnh offset cho dù nằm đẹp trên đầu người được cõng/bế; lưu ảnh `.agents/screenshots/task-142-umbrella-*.png`. Ghi dòng `Selectors:` (hook `window.__GAME__.umbrella(sessionId)`) vào "Trạng thái hiện tại".
- [x] 3. [vừa] `tests/umbrella.spec.ts` (mới): viết T1 và T2 theo mục Test cases, đọc dòng `Selectors:` trong "Trạng thái hiện tại". Chạy `npx playwright test tests/umbrella.spec.ts -g "T1"` rồi `-g "T2"`.
- [x] 4. [dễ] `README.md` + `AGENTS.md`: README mục Thời tiết (dòng ~56): nói khi mưa nhân vật ngoài trời cầm dù, người được cõng/bế cầm thay; AGENTS.md: Architecture mục Weather (dù = Image con của `PlayerView`, `isRaining`, hook `umbrella`) và Codebase Map (`umbrellaArt.ts`, `cut_umbrella.py`/dùng `cutout_white.py`, `isRaining` trong `weather.ts`). Ghi "Docs checked" vào Trạng thái hiện tại.

## Test cases
- [x] T1. Cầm dù khi mưa ngoài trời — dù chỉ hiện khi mưa và đứng ngoài trời — tests/umbrella.spec.ts
  - Setup: 1 phiên, `joinAsHost(page, "um" + Date.now())`, đợi `__GAME__.weatherRender()` khác null; lấy `sessionId = __GAME__.room.sessionId`.
  - Steps: 1. `debug_warp {480,1400}` (sân), `setSlot(0)` (xuân ngày) · 2. `setSlot(1)` (mưa) · 3. `debug_warp {480,300}` (trong tiệm) · 4. `debug_warp {480,1400}` lại, `setSlot(2)` (hạ ngày).
  - Assert: 1. `umbrella(id).visible === false` · 2. `expect.poll` → `visible === true`, `onRider === false` · 3. `visible === false` · 4. mưa đã hết nên `visible === false`.
- [x] T2. Cõng và bế: người được cõng/bế cầm dù — dù chuyển sang người được cõng/bế — tests/umbrella.spec.ts
  - Setup: 2 phiên (hai browser context) theo mẫu `tests/dance.spec.ts`: host bat_girl tạo phòng, khách potion_boy vào cùng phòng; cả hai `debug_warp` tới cùng điểm ngoài trời (vd host `{480,1400}`, khách `{520,1400}`); `setSlot(1)` từ một phiên.
  - Steps: 1. đợi cả hai `umbrella(own id).visible === true` · 2. khách (potion_boy) `send("carry")`, đợi `players.get(hostId).carriedBy === guestId` · 3. đọc `umbrella` trên phiên của khách, cho hostId và guestId · 4. khách `send("carry")` lần nữa để thả, rồi `send("cradle")`, đợi `carryArms` true · 5. đọc lại như bước 3.
  - Assert: 1. cả hai thấy dù · 3. `umbrella(guestId).onRider === true`, `umbrella(hostId).visible === false` (host bị ẩn) · 5. như bước 3 với bế · sau khi thả cõng cả hai lại thấy dù riêng (kiểm tra ngay sau bước 4 trước khi bế nếu tiện).

## Trạng thái hiện tại
- Bước 1 xong: copy ảnh vào `client/assets-src/sheets/umbrella-t142.jpg`, chạy trực tiếp `python3 client/assets-src/tools/cutout_white.py` (plan cho phép cách này) ra `client/public/assets/items/umbrella.png` (228x209). Kiểm tra mắt: không còn giọt mưa/watermark, tán và cán còn nguyên. `npm run typecheck` pass. Không có spec cho bước này.
- Bước 2 xong: `isRaining(slot)` trong `shared/src/weather.ts`; `client/src/scenes/umbrellaArt.ts` (key `item-umbrella`, rộng 46 px, `UMBRELLA_PLACEMENT` đứng/cõng/bế, `nameLift` 28); `ShopScene.ts`: `PlayerView.umbrella`/`umbrellaMode` (Image con của container, vẽ SAU bóng và TRƯỚC sprite nên cán dù nằm sau nhân vật), `syncUmbrella(view)` chạy mỗi frame cho mọi view (sau vòng cập nhật view và vòng người được cõng), `umbrellaInfo(sessionId)`; `testHook.ts`: `umbrella`. Tên nhân vật được nâng lên khi có dù. Offset chỉnh bằng ảnh chụp (người đứng, cõng, bế): `.agents/screenshots/task-142-umbrella-{stand,stand-host,carry,cradle}.png`. `npm run typecheck` pass; bước này không có spec để chạy (ảnh chụp bằng spec tạm đã xoá, không commit).
- Selectors: `window.__GAME__.umbrella(sessionId)` → `{ visible, onRider, textureKey } | null` (client/src/testHook.ts, ShopScene.ts `umbrellaInfo`); người cõng/bế: đọc `umbrella(carrierId).onRider === true`, `umbrella(riderId).visible === false`.
- Bước 3 xong: `tests/umbrella.spec.ts` có T1 (`-g "T1"`) và T2 (`-g "T2"`), cả hai PASS. `npm run typecheck` pass. T2 có thêm kiểm tra dù riêng của cặp sau khi thả cõng (bước 4 trong plan, ghi là "nếu tiện") trước khi bế.
- Bước 4 xong: README mục Thời tiết (khi mưa, ngoài trời cầm dù; người được cõng/bế cầm thay). AGENTS.md: Architecture (Umbrella), Codebase Map (`isRaining` trong `weather.ts`, `umbrellaArt.ts`, dùng `cutout_white.py` cho ảnh dù). Docs checked: đã cập nhật. Không có spec cho bước này; `npm run typecheck` pass.
- Lưu ý: không tạo `cut_umbrella.py` (dùng thẳng `cutout_white.py`), nên bước 4 không cần mô tả script mới trong Codebase Map.
- Lưu ý: README không có mục Controls/Dev options riêng cho dù vì dù không có phím hay env mới.

## Test status
- Lần chạy cuối: `npx playwright test tests/umbrella.spec.ts -g "T1"` và `-g "T2"` (mỗi lệnh chạy riêng)
- Kết quả từng test:
  - T1: PASS
  - T2: PASS
- Fail chi tiết:

## Verify
- Chạy lại `npm run typecheck` (pass) và `npx playwright test tests/umbrella.spec.ts tests/weather.spec.ts` (5 test PASS).
- Mục tiêu 1 (dù khi mưa ngoài trời): T1 PASS; ảnh `.agents/screenshots/task-142-umbrella-stand.png`.
- Mục tiêu 2 (người được cõng/bế cầm dù): T2 PASS; ảnh `.agents/screenshots/task-142-umbrella-carry.png`, `task-142-umbrella-cradle.png` (dù nằm trên đầu người được cõng, đã xem bằng mắt).
- Mục tiêu 3 (trong nhà/hết mưa không có dù): T1 bước 3 và 4 PASS.

VERIFY: PASS
## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
