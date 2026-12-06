# Task: T139 Thời tiết (sáng/tối + 4 mùa) cho game

APPROVED_BY_MANAGER

Verify mode: light
<!-- none: refactor/đổi chữ/không ảnh hưởng UI · light: mặc định · full: luồng người dùng mới, nhiều người dùng, logic đồng bộ -->

## Mục tiêu
- Game có đồng hồ thời tiết toàn cục: cứ 10 phút đổi một lần, xen kẽ Sáng / Tối, mỗi mùa gồm 1 Sáng + 1 Tối (20 phút); thứ tự Xuân sáng, Xuân tối, Hạ sáng, Hạ tối, Thu sáng, Thu tối, Đông sáng, Đông tối rồi lặp (chu kỳ 80 phút).
- Mỗi mùa và mỗi buổi nhìn khác rõ rệt (màu phủ, hiệu ứng hạt: cánh hoa/mưa xuân, nắng/đom đóm hạ, lá rơi thu, tuyết đông; tối thì tối hơn).
- Một widget ở góc màn hình hiện mùa, buổi, biểu tượng thời tiết và đếm ngược tới lần đổi kế tiếp.

## Ý tưởng
- Đồng hồ suy ra từ giờ tường của server: `slot = floor(now / 10 phút)`, mùa = `floor(slot / 2) % 4`, buổi = `slot % 2` (0 sáng, 1 tối). Không cần lưu, mọi phòng và mọi lần restart đều khớp. Server chỉ đẩy `weatherSlot` + `weatherSecondsLeft` vào schema (mỗi giây một lần).
- Client vẽ lớp phủ màu + hạt ở màn hình (scrollFactor 0) trong `WeatherView`, chỉ hạt ngoài trời (yard, pond, farm); trong nhà (shop, restaurant) chỉ phủ màu nhẹ. Chuyển cảnh mờ dần ~3 s.
- Widget DOM `WeatherHud` ở góc trên giữa. Chỉ hiển thị, không ảnh hưởng gameplay (không đổi giá, tốc độ, v.v.).

## Quyết định đã chốt
- "mua ở một góc" trong yêu cầu được hiểu là "mưa" (xem thời tiết ở một góc), nên là widget hiển thị, không phải mua bán.
- Chỉ hiệu ứng hình ảnh và widget; không có hiệu ứng gameplay.
- Thứ tự: mùa đổi sau mỗi 2 slot, slot chẵn là sáng, slot lẻ là tối (slot tính từ epoch, nên mùa hiện tại phụ thuộc giờ thật).

## Ngữ cảnh
- Mẫu cần theo: `shared/src/dance.ts` (module nhỏ, thêm `export * from "./weather";` vào `shared/src/index.ts` cạnh các dòng `export * from "./kiss"`), `shiftTimeLeft` trong `shared/src/schema.ts` (class `BobaShopState`, đặt hai field mới ngay sau `combo`/`bestCombo` hoặc sau `fishTimeLeft`), `BobaShopRoom.update(dt)` ở `server/src/rooms/BobaShopRoom.ts:953` (gọi `updateWeather()` cạnh `updateFishing(dt)`).
- `shared/src/weather.ts` (mới), ý chính:
  ```ts
  export const WEATHER_SLOT_SECONDS = 600;           // 10 phút
  export const SEASONS = ["spring","summer","autumn","winter"] as const;
  export type Season = (typeof SEASONS)[number];
  export type DayPhase = "day" | "night";
  export function weatherOfSlot(slot: number): { season: Season; phase: DayPhase }; // slot âm: dùng modulo dương
  export function weatherSlotAt(nowMs: number, slotSeconds = WEATHER_SLOT_SECONDS): number;
  export const WEATHER_LOOKS: Record<`${Season}_${DayPhase}`, WeatherLook>; // label tiếng Việt, icon emoji, tint {color, alpha}, particle kind
  ```
  `WeatherLook` = `{ label: string; icon: string; tint: number; tintAlpha: number; particle: "petal" | "rain" | "sun" | "firefly" | "leaf" | "snow" | "none"; density: number }`. Gợi ý: xuân sáng cánh hoa + tint hồng nhạt; xuân tối mưa phùn + xanh đậm; hạ sáng nắng vàng, tia sáng, không hạt; hạ tối đom đóm + xanh navy; thu sáng lá rơi + cam; thu tối lá rơi thưa + tím nâu; đông sáng tuyết nhẹ + xanh lạnh; đông tối tuyết dày + xanh đen. Nhãn tiếng Việt: "Xuân/Hạ/Thu/Đông", "Ban ngày/Ban đêm".
- Schema: `@type("number") weatherSlot: number = 0;` và `@type("number") weatherSecondsLeft: number = 0;`. Server chỉ gán khi giá trị đổi (Colyseus bỏ patch trùng, nhưng vẫn nên so sánh). Slot có thể lớn (~2,9 triệu), vẫn nằm trong kiểu number.
- Server: `private weatherSlotOffset = 0;` (chỉ debug). `updateWeather()`: `const slotMs = (Number(process.env.WEATHER_SLOT_SECONDS) || WEATHER_SLOT_SECONDS) * 1000; const raw = Math.floor(Date.now() / slotMs); const slot = raw + this.weatherSlotOffset; secondsLeft = Math.ceil((slotMs - (Date.now() % slotMs)) / 1000)`. Gọi một lần trong `onCreate` để state đúng ngay khi người đầu tiên vào. Tin test-only `Messages.DebugWeather = "debug_weather"` (thêm vào `shared/src/index.ts` cạnh `DebugOrder`, kèm `interface DebugWeatherMessage { slot: number }`), đăng ký trong khối `...(process.env.DEBUG_WARP === "1" ? {...}` ở dòng ~430, handler `handleDebugWeather` đặt `weatherSlotOffset = Math.floor(slot) - raw` rồi gọi `updateWeather()`.
- Client: `ShopScene.update` (`client/src/scenes/ShopScene.ts:729`) có `this.area` (`Area` = "shop" | "restaurant" | "yard" | "pond" | "farm", đặt trong `updateArea()`), HUD Phaser dùng depth 10000 và `readyLabel` depth 9000, nên lớp phủ thời tiết để depth 9500 (`setScrollFactor(0)`, kích thước `WORLD_WIDTH`x`WORLD_HEIGHT` = 960x600, camera là màn hình). `WeatherView` (mới, `client/src/scenes/WeatherView.ts`): một `Phaser.GameObjects.Rectangle` phủ màu + MỘT `Graphics` vẽ lại mỗi frame cho toàn bộ hạt (pool cố định, tối đa ~120 hạt; KHÔNG dùng Text hay thêm từng sprite, vì `tests/map-perf.spec.ts` đo `objects` và `textRedraws`). API: `setWeather(slot)`, `setOutdoor(boolean)`, `update(dtSeconds)`, `renderInfo()`. Đọc `room.state.weatherSlot` trong `ShopScene.update`, gọi `setWeather` khi đổi; gọi `setOutdoor(area !== "shop" && area !== "restaurant")` trong `updateArea()`. Trong nhà: tint alpha nhân 0.5 và không vẽ hạt. Nội suy màu/alpha ~3 s khi slot đổi.
- Test hook: `client/src/testHook.ts` có kiểu `StationLabelScene` (các hàm scene cung cấp) và `GameTestHook`. Thêm `weatherRenderInfo(): WeatherRenderInfo | null` vào scene và `weatherRender()` vào hook, với `WeatherRenderInfo = { season: Season; phase: DayPhase; tintAlpha: number; particle: string; particles: number; outdoor: boolean }` (`particles` = số hạt đang vẽ, 0 khi trong nhà).
- Widget: `client/src/ui/WeatherHud.ts` (mới, theo kiểu `ProfilePanel`: nhận `room`, tạo node, `setInterval` 300 ms, `destroy()`), gắn vào `#game-wrap` (xem `client/index.html:72`; `ProfilePanel.button` được gắn ở `client/src/main.ts` sau `new ProfilePanel(...)`, làm tương tự). Node `id="weather-hud"` gồm `#weather-icon`, `#weather-label` ("Xuân · Ban ngày"), `#weather-timer` ("mm:ss"), `#weather-next` ("Tiếp: Xuân · Ban đêm"). CSS trong `client/src/style.css` (mục mới "Weather HUD"): `position: absolute; top: 48px; left: 50%; transform: translateX(-50%); z-index: 40`, nền `#fdf6eccc`, viền `2px solid #3d2c29`, bo tròn. Tránh đè `.profile-button` (trái trên), `shiftText` (phải trên), `toastText` (giữa trên, y=20) và panel câu cá ở pond; kiểm tra bằng ảnh chụp, điều chỉnh vị trí nếu đè. Thu gọn (ẩn `#weather-next`) ở màn hình hẹp theo kiểu các media query hiện có.
- Test facts: `tests/` import được `@boba/shared` (xem `tests/helpers.ts`). `joinAsHost(page, username)` vào `/?test=1` và tạo phòng. Server e2e có `DEBUG_WARP=1`, nên `debug_weather` dùng được; gửi bằng `window.__GAME__.send("debug_weather", { slot })`. `state.weatherSlot` đọc qua `window.__GAME__.state`. Chọn slot theo mùa: `slot = 2 * seasonIndex + (phase === "night" ? 1 : 0)` (cộng bội của 8 cho khỏi âm). Dịch chuyển người chơi ra ngoài bằng `debug_warp` tới `{ x: 480, y: 1400 }` (yard) và về trong nhà bằng `{ x: 480, y: 300 }` (shop). Đừng đoán selector widget: đọc dòng `Selectors:` trong "Trạng thái hiện tại" (bước widget ghi lại).
- Docs cần cập nhật khi xong: README (Gameplay: mục "Thời tiết", Dev options: `WEATHER_SLOT_SECONDS`), AGENTS.md (Architecture: thời tiết; Codebase Map: `weather.ts`, `WeatherView`, `WeatherHud`; Messages: `debug_weather`).

## Plan
- [x] 1. [vừa] `shared/src/weather.ts` → tạo module (hằng số, `weatherOfSlot`, `weatherSlotAt`, `WEATHER_LOOKS`), export từ `shared/src/index.ts`, thêm `Messages.DebugWeather` + `DebugWeatherMessage` ở `shared/src/index.ts`, thêm `weatherSlot` và `weatherSecondsLeft` vào `shared/src/schema.ts` (`BobaShopState`). Chạy `npm run typecheck`.
- [x] 2. [vừa] `server/src/rooms/BobaShopRoom.ts` → `updateWeather()` (gọi trong `onCreate` và `update(dt)`), `weatherSlotOffset`, handler `debug_weather` trong khối `DEBUG_WARP`, env `WEATHER_SLOT_SECONDS`. Chạy `npm run typecheck`.
- [x] 3. [khó] `client/src/scenes/WeatherView.ts` → lớp phủ màu + hạt theo `WEATHER_LOOKS` (pool cố định, một Graphics, chuyển mờ 3 s, trong nhà chỉ tint nhẹ); nối vào `client/src/scenes/ShopScene.ts` (`create`, `update`, `updateArea`), thêm `weatherRenderInfo()` và `weatherRender()` vào `client/src/testHook.ts`. Chạy `npm run typecheck`.
- [x] 4. [vừa] `client/src/ui/WeatherHud.ts` → widget góc trên giữa (mùa, buổi, icon, đếm ngược, tiếp theo) đọc `room.state.weatherSlot`/`weatherSecondsLeft`; gắn trong `client/src/main.ts` (tạo sau khi vào phòng, `destroy()` khi rời phòng như `profilePanel`), CSS trong `client/src/style.css`. Ghi dòng `Selectors:` vào "Trạng thái hiện tại". Chạy `npm run typecheck`.
- [x] 5. [vừa] `tests/weather.spec.ts` → viết T1, T2 và T3 (xem Test cases). Chạy `npx playwright test tests/weather.spec.ts` rồi `npx playwright test tests/map-perf.spec.ts` (bắt buộc: lớp phủ mới không được làm hỏng bài đo hiệu năng; nếu nó fail sẵn trên staging thì ghi vào Lưu ý).
- [x] 6. [dễ] `README.md` → thêm mục thời tiết (Gameplay) và `WEATHER_SLOT_SECONDS` (Dev options); `AGENTS.md` → cập nhật Architecture, Codebase Map, Messages theo mục "Docs cần cập nhật" ở Ngữ cảnh. Ghi "Docs checked" vào Trạng thái hiện tại.

## Test cases
- [x] T1. Chu kỳ 8 slot và đồng bộ schema — server tính đúng mùa, buổi, đếm ngược — tests/weather.spec.ts
  - Setup: 1 phiên, `joinAsHost(page, `weather-${Date.now()}`)`, import `weatherOfSlot`, `WEATHER_SLOT_SECONDS`, `SEASONS` từ `@boba/shared`.
  - Steps: 1. đọc `state.weatherSlot` và `state.weatherSecondsLeft` ngay sau khi vào · 2. với slot 0..7 gửi `debug_weather { slot }` rồi `waitForFunction` tới khi `state.weatherSlot === slot` · 3. với mỗi slot đọc `weatherRender()` từ hook.
  - Assert: bước 1 `weatherSecondsLeft` nằm trong `1..600` và `weatherSlot === Math.floor(Date.now()/600000)` (cho sai số ±1 slot); bước 3 `weatherRender().season`/`phase` khớp `weatherOfSlot(slot)` theo thứ tự xuân sáng, xuân tối, hạ sáng, hạ tối, thu sáng, thu tối, đông sáng, đông tối; slot 8 lặp lại xuân sáng.
- [x] T2. Hiệu ứng khác nhau theo mùa/buổi và trong nhà/ngoài trời — lớp phủ đổi theo thời tiết — tests/weather.spec.ts
  - Setup: 1 phiên như T1; `debug_warp` ra yard `{ x: 480, y: 1400 }` và chờ `weatherRender().outdoor === true`.
  - Steps: 1. đặt slot 0 (xuân sáng), slot 3 (hạ tối), slot 7 (đông tối), đợi ~3.5 s sau mỗi lần để hết chuyển mờ, đọc `weatherRender()` · 2. `debug_warp` vào shop `{ x: 480, y: 300 }`, đọc lại.
  - Assert: bước 1: `particle` của ba slot lần lượt khác nhau (`petal`, `firefly`, `snow`), `particles > 0` ngoài trời, `tintAlpha` của đông tối > `tintAlpha` của xuân sáng; bước 2: `outdoor === false`, `particles === 0`, `tintAlpha` nhỏ hơn giá trị ngoài trời cùng slot.
- [x] T3. Widget góc màn hình hiển thị đúng — người chơi xem được mùa, buổi, đếm ngược — tests/weather.spec.ts
  - Setup: 1 phiên như T1.
  - Steps: 1. đặt `debug_weather { slot: 5 }` (thu tối) · 2. đọc nội dung các node widget (selector lấy từ dòng `Selectors:`; ví dụ `#weather-label`, `#weather-timer`) · 3. chụp màn hình tới `.agents/screenshots/task-139-weather-hud.png`.
  - Assert: label chứa "Thu" và "Ban đêm"; timer khớp `^\d{1,2}:\d{2}$`; `#weather-hud` visible và không chồng lên `#profile-button` (so `boundingBox`).

## Trạng thái hiện tại
- Bước 1 xong: `shared/src/weather.ts` (thêm `weatherKey`, `weatherLabel`, `SEASON_LABELS`, `PHASE_LABELS`, `WEATHER_MAX_PARTICLES`), export trong `index.ts`, `Messages.DebugWeather` + `DebugWeatherMessage`, schema `weatherSlot`/`weatherSecondsLeft`. `npm run typecheck` pass. Bước 1 không có spec nào.
- Bước 2 xong: `BobaShopRoom` có `weatherSlotOffset`, `weatherSlotMs()` (env `WEATHER_SLOT_SECONDS`), `updateWeather()` (gọi trong `onCreate` và `update(dt)`), handler `debug_weather` trong khối `DEBUG_WARP`. `npm run typecheck` pass. Bước 2 không có spec nào (T1-T3 ở bước 5).
- Bước 3 xong: `client/src/scenes/WeatherView.ts` (một Rectangle depth 9500 + một Graphics, pool 120 hạt, chuyển mờ 3 s, trong nhà tint x0.5 và không hạt; hạ sáng vẽ 8 tia sáng nghiêng và `particles` = 8), nối vào `ShopScene` (`create`, `update`, `updateArea`), thêm `weatherRenderInfo()` và `weatherRender()` ở `testHook.ts`. `npm run typecheck` pass. Bước 3 không có spec nào. Không có selector DOM mới (chỉ canvas).
- Bước 4 xong: `client/src/ui/WeatherHud.ts` (cập nhật mỗi 300 ms từ `state.weatherSlot`/`weatherSecondsLeft`), gắn vào `#game-wrap` trong `main.ts` và `destroy()` khi rời phòng, CSS mục "Weather HUD" cuối `style.css`. `npm run typecheck` pass. Bước 4 không có spec nào.
- Selectors: #weather-hud, #weather-icon, #weather-label ("Thu · Ban đêm"), #weather-timer ("m:ss"), #weather-next ("Tiếp: ...", ẩn ở màn hình hẹp) (client/src/ui/WeatherHud.ts; CSS client/src/style.css); so vị trí với #profile-button (client/src/ui/ProfilePanel.ts).
- Lưu ý: widget chưa được chụp/kiểm tra trên trình duyệt; vị trí top 48px giữa có thể đè HUD câu cá (`.fishing-hud`, trái trên) ở màn hình hẹp, cần xem ảnh ở bước 5. Widget có `pointer-events: none`.
- Lưu ý: bước 3 chưa chạy trên trình duyệt (plan chỉ yêu cầu typecheck); hình ảnh và hiệu năng (`map-perf`) sẽ được kiểm ở bước 5.
- Lưu ý: bước 1 và 2 chỉ chạy typecheck vì plan không nêu spec nào; chưa kiểm tra hành vi runtime.
- Bước 5 xong: `tests/weather.spec.ts` (T1, T2, T3) PASS 3/3; `tests/map-perf.spec.ts` PASS 2/2. `npm run typecheck` pass.
- Bước 6 xong: README (Gameplay: mục "Thời tiết"; Dev options: `WEATHER_SLOT_SECONDS`, `debug_weather`), AGENTS.md (Architecture: Weather; Messages: `debug_weather`; Codebase Map: `weather.ts`, `WeatherView`, `WeatherHud`). Đối chiếu với code: env `WEATHER_SLOT_SECONDS`, `updateWeather`, handler trong khối `DEBUG_WARP`. `npm run typecheck` pass. Bước 6 không có spec nào.
- Docs checked: README và AGENTS.md đã cập nhật theo mục thời tiết.
- Lưu ý: không có selector mới trong bước 6 (tài liệu).
- Lưu ý: bước 5 phát hiện 2 bug trong code bước 3-4 và đã sửa tối thiểu (file đã nằm trong plan của bước 3-4, không đổi hành vi khác):
  (a) `client/src/ui/WeatherHud.ts` `refresh()` chạy trong constructor khi `room.state.weatherSlot` chưa được đồng bộ (undefined) → `WEATHER_LOOKS[...]` undefined → `look.icon` ném lỗi, `startGame` dừng giữa chừng (widget không được gắn, các panel sau dòng 686 như `decorPanel` và listener state không chạy). Sửa: bỏ qua khi slot chưa là số hữu hạn.
  (b) `client/src/scenes/WeatherView.ts` `renderInfo()` đọc `tintRect.alpha` (luôn 1); độ mờ thật là `fillAlpha`. Sửa: đọc `fillAlpha`.
- Lưu ý: username của test là `wt${Date.now()}` (15 ký tự), không dùng `weather-${Date.now()}` như plan vì `USERNAME_MAX` = 16.
- Lưu ý: T1 chờ `weatherRender()` khác null sau khi vào phòng (scene boot sau khi join).
- Selectors (tests/weather.spec.ts dùng): #weather-hud, #weather-label, #weather-timer, #profile-button; ảnh chụp `.agents/screenshots/task-139-weather-hud.png`.
- Lưu ý: đã chụp ảnh widget trong T3 nhưng chưa xem bằng mắt; việc kiểm tra chồng lấn với HUD câu cá (`.fishing-hud`) và kiểu hiển thị vẫn để Verify.

## Test status
- Lần chạy cuối: `npx playwright test tests/weather.spec.ts` 3 passed; `npx playwright test tests/map-perf.spec.ts` 2 passed.
- Kết quả từng test:
  - T1: PASS
  - T2: PASS
  - T3: PASS
- Fail chi tiết:

## Verify
- Verify mode light. Chạy lại `npx playwright test tests/weather.spec.ts tests/map-perf.spec.ts` (cổng e2e riêng): 5 passed (T1, T2, T3 PASS; map-perf 2/2 PASS). `npm run typecheck` pass.
- Xem ảnh `.agents/screenshots/task-139-weather-hud.png`: widget "Thu · Ban đêm 5:56 / Tiếp: Đông · Ban ngày" ở giữa trên, không đè nút hồ sơ (trái trên) hay panel phải; đọc rõ.
- Review diff `staging...HEAD`: server tính slot từ giờ tường, chỉ gán khi đổi, `debug_weather` chỉ khi DEBUG_WARP; client chỉ 1 Rectangle + 1 Graphics (không tăng objects). Docs README và AGENTS.md đã cập nhật. Không có blocking.
- Lưu ý: ảnh Verify chụp khi popup "Sẵn sàng mở quán" đang mở nên chưa thấy hạt ngoài trời bằng mắt; hạt và tint được kiểm bằng `weatherRender()` trong T2.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
