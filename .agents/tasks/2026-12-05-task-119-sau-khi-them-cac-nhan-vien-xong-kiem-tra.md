# Task: T119 · Kiểm tra giật lag sau khi thêm nhân viên (tiệm trà, nhà hàng, sân, hồ, vườn)

APPROVED_BY_MANAGER

Verify mode: full

## Mục tiêu
- Đo từng map (tiệm trà, nhà hàng, sân, hồ, vườn), kể cả lúc nhân viên tiệm trà / đầu bếp đang làm trong ca, để tìm công việc thừa mỗi khung hình.
- Sửa các điểm thừa tìm được; nếu cần thì tăng cấu hình vẽ của Phaser. Giữ nguyên hành vi hiển thị và gameplay.

## Ý tưởng
- Thêm bộ đếm test-only "số lần Text vẽ lại canvas" (đo cố định, không phụ thuộc tốc độ máy như FPS), viết spec đo từng map để lấy baseline.
- Nghi phạm đã thấy: `FarmView.renderPlot` gọi `setColor`/`setFontSize` mỗi frame cho 6 ô (Phaser vẽ lại canvas chữ và upload texture mỗi lần dù giá trị không đổi); spec sẽ chỉ ra thêm chỗ khác. Sửa bằng cách chỉ ghi khi giá trị đổi.
- Thêm `powerPreference: "high-performance"` cho Phaser (cấu hình duy nhất cần nâng, rủi ro thấp).

## Quyết định đã chốt
-

## Ngữ cảnh
- Môi trường: `eval "$(fnm env)" && fnm use 24.23.0` trong cùng lệnh shell trước `npx playwright test` / `npm` nếu server test không khởi động (Colyseus cần JSON import attributes). Playwright tự mở server 2568 / client 5174.
- T86 và T88 đã làm: bỏ cập nhật HUD/viền/thẻ đơn thừa; `pond.update` chỉ chạy ở hồ, `farmView.render` chỉ ở vườn (`ShopScene.update`, `ShopScene.ts:583`). Đừng lặp lại. Đo rAF trên Chromium headless luôn ra p95 ≈ 33 ms (không phân biệt được), nên task này đo số lần vẽ lại chữ thay vì FPS.
- Phaser Text: `setText(s)` thoát sớm nếu chuỗi không đổi, nhưng `setColor`, `setFontSize`, `setStyle`, `setFontFamily` luôn gọi `updateText()` (vẽ lại canvas + upload texture). Chỗ đã thấy: `client/src/scenes/FarmView.ts` hàm `renderPlot` (~dòng 650-737): `v.plant.setFontSize(...)`, `v.state.setText(...).setColor(...)` (4 nhánh), `v.potTag.setText`, `v.left.setText`. Dùng cache `lastText`/`lastColor`/`lastSize` trên mỗi `PlotView`, hoặc helper nhỏ `setTextIfChanged(text, str, color?)`.
- Chỗ nên đọc xem có cùng lỗi: `PondView.drawLines` (`g.clear()` mỗi frame, bỏ qua nếu không ai thả câu và frame trước cũng rỗng), `FarmView.renderWorkers/renderBirds`, `CustomerController` (bong bóng/nhãn khách), `StaffView.updateBubble` (đã có cache `shownWant`), `YardView`, `ShopScene.update` (`updateFarmTool`, `updateStationHighlight`), `DecorController`.
- Test hook: `client/src/testHook.ts` có `mapFrameStats()` ở 2 chỗ khai báo kiểu (dòng ~24 và ~75) và dòng `mapFrameStats: () => getShopScene()?.mapFrameStats() ?? null` (~105); implement ở `ShopScene.mapFrameStats()` (~dòng 901) trả `{ area, pondUpdates, farmRenders }`. Thêm trường `textRedraws` (số lần `Phaser.GameObjects.Text.prototype.updateText` chạy, cộng dồn) và `objects` (`this.children.length`). Chỉ cài bộ đếm khi `isTestMode` (export từ `testHook.ts`), bọc prototype đúng một lần (đừng bọc chồng khi scene khởi động lại) và gọi hàm gốc.
- Test: `tests/farm.spec.ts` (T88 T1, ~dòng 2781-2900) là mẫu: `warp(page, x, y)` = `send("debug_warp", {x, y})`, `SHOP_ENTRY_SPAWN` / `RESTAURANT_ENTRY_SPAWN` / `POND_ENTRY_SPAWN` từ `@boba/shared`, `enterFarm`/`exitFarm` (dùng `FARM_ENTER_ZONE`/`FARM_EXIT_ZONE`, `use_door`, chờ `#farm-panel` hiện/ẩn). Playwright không import module server; `joinAsHost(page, name)` từ `tests/helpers.ts`; `window.__GAME__.mapFrameStats()`, `.staffRender()`, `.chefRender()` (có `bubbleVisible`), `.send("start_shift", { venue: "shop" | "restaurant" })`. `startRestaurantShift(page)` trong helpers. Spec mới copy gọn các helper này vào file mới (không export từ farm.spec.ts).
- Phaser config ở `client/src/main.ts:607` (`new Phaser.Game({ type: Phaser.AUTO, ... scale })`); thêm `render: { powerPreference: "high-performance" }`. Không đổi kích thước canvas hay `scale`.

## Plan
- [x] 1. [vừa] `client/src/scenes/ShopScene.ts` → `mapFrameStats`, cài bộ đếm trong `create` khi `isTestMode`, và `client/src/testHook.ts` → hai khai báo kiểu `mapFrameStats` + dòng hook: thêm `textRedraws` và `objects` vào kết quả (xem Ngữ cảnh). Không đổi lịch update. Chạy `npm run typecheck`.
- [x] 2. [vừa] `tests/map-perf.spec.ts` (file mới) → viết T1 và T2 (xem Test cases). Chạy trước khi sửa game: `npx playwright test tests/map-perf.spec.ts` (T1 phần vườn dự kiến FAIL), ghi baseline `textRedraws` mỗi map/giây vào "Trạng thái hiện tại". Chọn ngưỡng assert dựa trên baseline: sau sửa phải ≤ 15 lần/giây ở trạng thái đứng yên, còn lỗi mỗi-frame cho ra khoảng 30-60+/giây.
- [x] 3. [vừa] `client/src/scenes/FarmView.ts` → `renderPlot`: chỉ gọi `setText`/`setColor`/`setFontSize` khi giá trị đổi (cache trên `PlotView`); soát luôn `renderWorkers`/`renderBirds`/`render` cho cùng lỗi. Giữ nguyên chữ, màu, cỡ chữ hiển thị. Chạy `npm run typecheck` và `npx playwright test tests/map-perf.spec.ts -g "T1"`.
- [x] 4. [vừa] `client/src/scenes/PondView.ts` → `drawLines` và các file scene khác mà T1/T2 cho thấy vẫn vẽ lại chữ hoặc `Graphics` mỗi frame (`CustomerController.ts`, `StaffView.ts`, `YardView.ts`, `ShopScene.ts`, `DecorController.ts`): thêm cache / bỏ qua khi không đổi. Chỉ sửa file có số liệu chứng minh; ghi file nào đã sửa và vì sao vào "Trạng thái hiện tại". Chạy `npm run typecheck` và `npx playwright test tests/map-perf.spec.ts`.
- [x] 5. [dễ] `client/src/main.ts` → `startGame`: thêm `render: { powerPreference: "high-performance" }` vào cấu hình `new Phaser.Game`. Chạy `npm run typecheck`.
- [x] 6. [vừa] `tests/map-perf.spec.ts` → chạy hồi quy và ghi kết quả vào task: `npx playwright test tests/map-perf.spec.ts tests/staff.spec.ts tests/chef.spec.ts`, `npx playwright test tests/farm.spec.ts -g "T88 T1"`, `npx playwright test tests/restaurant-layout.spec.ts -g "T86"`. Ghi số `textRedraws` trước/sau mỗi map. Đối chiếu `README.md` / `AGENTS.md` (thay đổi nội bộ, dự kiến không cần sửa; ghi "Docs checked").

## Test cases
- [x] T1. Các map đứng yên không vẽ lại chữ thừa — đếm `textRedraws` trong 2 giây ở tiệm trà, nhà hàng, sân, hồ, vườn — tests/map-perf.spec.ts
  - Setup: một phiên `joinAsHost` với tên duy nhất (`perf-${Date.now()}`), save mặc định, không ca, không tiền; thu `pageerror`.
  - Steps: 1. warp `SHOP_ENTRY_SPAWN`, chờ `mapFrameStats().area === "shop"`, chờ 500 ms cho HUD ổn định, đọc `textRedraws`, đợi 2000 ms, đọc lại. 2. Lặp lại cho `restaurant` (`RESTAURANT_ENTRY_SPAWN`), `pond` (`POND_ENTRY_SPAWN`), `farm` (`enterFarm`) và `yard` (`exitFarm`).
  - Assert: ở mỗi map delta `textRedraws` ≤ 30 trong 2 giây (≤ 15/giây); `objects` > 0; không có `pageerror`. Đính kèm JSON số đo từng map. Trước khi sửa, vườn phải vượt ngưỡng (chứng minh lỗi).
- [x] T2. Nhân viên đang làm trong ca không gây vẽ chữ mỗi frame — tiệm trà (nhân viên) và nhà hàng (đầu bếp) — tests/map-perf.spec.ts
  - Setup: một phiên `joinAsHost` tên duy nhất; không cần tiền.
  - Steps: 1. `send("start_shift", { venue: "shop" })`, đợi `staffRender()?.bubbleVisible === true` (timeout 20 s), đợi 500 ms, đọc `textRedraws`, đợi 3000 ms, đọc lại. 2. Chờ ca hết hoặc mở phiên mới cho nhà hàng: `startRestaurantShift(page)`, đợi `chefRender()?.bubbleVisible === true`, đo 3000 ms tương tự.
  - Assert: bubble hiện thật (nhân viên/đầu bếp làm việc), delta `textRedraws` ≤ 45 trong 3 giây ở mỗi ca (≤ 15/giây), không có `pageerror`. Nếu ca tiệm trà làm kẹt phiên cho bước 2, dùng phiên thứ hai (trang mới, tên khác) cho nhà hàng.

## Trạng thái hiện tại
- Bước 1 xong: `ShopScene.mapFrameStats()` trả thêm `textRedraws` (đếm `Text.prototype.updateText`, cài một lần trong `create` khi `isTestMode`, biến module `textRedrawCounterInstalled`) và `objects` (`children.length`); kiểu `MapFrameStats` export từ `client/src/testHook.ts` dùng cho cả hai khai báo. Không đổi lịch update. `npm run typecheck` PASS. Bước 1 không nêu spec nào nên không chạy Playwright.
- Bước 2 xong: viết `tests/map-perf.spec.ts` (T1 đo 5 map, T2 đo nhân viên tiệm trà và đầu bếp; soft assert ≤30/2s và ≤45/3s, đo bằng `console.log` `T119 ...`). `npm run typecheck` PASS. Lệnh `npx playwright test tests/map-perf.spec.ts`: 2 test, T1 FAIL (đúng kỳ vọng), T2 PASS.
- Baseline `textRedraws` (2 s đứng yên, T1): tiệm trà 0 (0/s), nhà hàng 0 (0/s), hồ 0 (0/s), vườn 528 (264/s), sân 0 (0/s). `objects` = 467 ở mọi map.
- Baseline T2 (3 s, ca đang chạy): tiệm trà với nhân viên 4 lần (1,3/s), nhà hàng với đầu bếp 3 lần (1/s). Nhân viên/đầu bếp không phải nguồn vẽ lại chữ thừa.
- Selectors: không có thay đổi giao diện DOM; hook test-only `window.__GAME__.mapFrameStats()` → `{ area, pondUpdates, farmRenders, textRedraws, objects }` (client/src/testHook.ts). Spec dùng `#farm-panel` (client/src/ui/FarmPanel).
- Lưu ý: T2 warp tới cửa hàng trước khi `start_shift` để nhân viên hiển thị; phần nhà hàng chạy ở một context/phòng riêng (tên khác), không dùng phiên tiệm trà.
- Lưu ý: T1 vườn đang FAIL là baseline trước khi sửa (bước 3 sửa `FarmView.renderPlot`).
- Bước 3 xong: `FarmView.renderPlot` dùng helper `setTextColorIfChanged` (so `text.style.color`) cho dòng trạng thái; `setText` đã tự thoát sớm khi chuỗi không đổi và `TextStyle.setFontSize` của Phaser 3.90 đã có chốt `fontSize !== size`, nên chỉ `setColor` là thủ phạm (4 nhánh gọi mỗi frame). Giữ nguyên chữ, màu, cỡ chữ. Soát `render`/`renderWorkers`/`renderBirds`: không có lệnh Text nào khác. `npm run typecheck` PASS; `npx playwright test tests/map-perf.spec.ts -g "T1"` PASS: vườn 528 → 0 lần/2 s, các map khác vẫn 0.
- Bước 4 xong: chỉ sửa `client/src/scenes/PondView.ts` `drawLines`: thêm cờ `linesDrawn`, chỉ `g.clear()` khi frame trước có vẽ dây/lưỡi câu (hình hiển thị không đổi). Không sửa `CustomerController`, `StaffView`, `YardView`, `ShopScene`, `DecorController` vì số đo không chứng minh có vấn đề: sau bước 3 mọi map đứng yên 0 lần/s, ca tiệm trà 1/s, ca nhà hàng 1/s (sau sửa: T1 5 map đều 0/2 s; T2 tiệm trà 3/3 s, nhà hàng 3/3 s). `npm run typecheck` PASS; `npx playwright test tests/map-perf.spec.ts` 2/2 PASS.
- Lưu ý: bộ đếm `textRedraws` chỉ đo vẽ lại chữ, không đo `Graphics`; thay đổi `drawLines` là bỏ lệnh `clear()` thừa theo gợi ý plan, chưa có số đo riêng chứng minh hiệu quả. `objects` luôn 467 ở mọi map (số object toàn scene, không thay đổi theo map).
- Bước 5 xong: thêm `render: { powerPreference: "high-performance" }` vào `new Phaser.Game` trong `client/src/main.ts` `startGame` (không đổi kích thước canvas hay `scale`). Bước này không nêu spec nên chỉ chạy `npm run typecheck` (PASS).
- Lưu ý: `powerPreference` chỉ là gợi ý cho trình duyệt; máy một GPU không đổi gì, và Chromium headless không đo được khác biệt. Chưa có số đo; cần kiểm tra trên máy hai GPU nếu muốn xác nhận.
- Bước 6 xong: chạy hồi quy 3 lệnh của plan.
  - `npx playwright test tests/map-perf.spec.ts tests/staff.spec.ts tests/chef.spec.ts`: 8/8 PASS (sau khi sửa spec, xem dòng Lưu ý bên dưới).
  - `npx playwright test tests/farm.spec.ts -g "T88 T1"`: 1/1 PASS.
  - `npx playwright test tests/restaurant-layout.spec.ts -g "T86"`: 2/2 PASS.
  - `textRedraws` trước/sau (2 s đứng yên, T1): tiệm trà 0 → 0, nhà hàng 0 → 0, hồ 0 → 0, vườn 528 → 0, sân 0 → 0. Ca (3 s, T2): tiệm trà 3 → 4 (1,3/s), nhà hàng 3 → 4 (1,3/s). Tất cả đều dưới ngưỡng 15/s.
  - `npm run typecheck` PASS.
- Docs checked: no change needed (thay đổi nội bộ: bộ đếm test-only, cache Text trong FarmView/PondView, `powerPreference` của Phaser; README và AGENTS không mô tả các chi tiết này).
- Lưu ý: T2 lần đầu FAIL vì đầu bếp không có việc: đơn ngẫu nhiên của nhà hàng là món đĩa, còn đầu bếp chỉ làm món ly (`container === "glass"`), nên bubble không bao giờ hiện. Đã thêm đúng một dòng `debug_order` (nước cam) sau `startRestaurantShift` trong `tests/map-perf.spec.ts`, giống chef.spec.ts T2. Đây là sửa thiết lập test, không đổi game; đã sửa đúng một lần.
- Lưu ý: lần chạy `restaurant-layout` đầu tiên báo cổng 2568 "already used" (lúc đó không còn tiến trình nào nghe trên 2568); chạy lại đúng lệnh thì PASS. Không có tiến trình nào bị dừng. Dev server của người dùng (2567 và 5173) không bị đụng tới.

## Test status
- Lần chạy cuối (bước 6): `npx playwright test tests/map-perf.spec.ts tests/staff.spec.ts tests/chef.spec.ts` 8/8 PASS; `tests/farm.spec.ts -g "T88 T1"` 1/1 PASS; `tests/restaurant-layout.spec.ts -g "T86"` 2/2 PASS
- Kết quả từng test (tests/map-perf.spec.ts):
  - T1: PASS (5 map đều 0 lần vẽ lại/2 s; trước sửa vườn 528)
  - T2: PASS (tiệm trà 4/3 s, nhà hàng 4/3 s; ngưỡng 45)
- Fail chi tiết: không (lần chạy đầu của bước 6 có T2 FAIL do thiết lập spec, đã sửa, xem Trạng thái hiện tại)

## Verify
- `npm run typecheck`: PASS.
- T1 (5 map đứng yên, 0 lần vẽ lại chữ/2 s; vườn trước sửa 528): PASS (chạy lại `npx playwright test tests/map-perf.spec.ts tests/staff.spec.ts tests/chef.spec.ts`: 8/8 PASS).
- T2 (nhân viên tiệm trà 3/3 s, đầu bếp nhà hàng 4/3 s, ngưỡng 45): PASS.
- Hồi quy staff/chef: PASS. Hiển thị vườn: nhãn ô ("Ô 1", "— $90") vẫn đúng chữ và màu, ảnh `.agents/screenshots/task-119-farm-labels.png` (bảng chọn ca che một phần sân vườn vì test dùng phòng mới).
- Review diff: chỉ cache `setColor` ở FarmView, bỏ `clear()` thừa ở PondView, bộ đếm test-only, `powerPreference`. Không có vấn đề chặn. Không chạy kịch bản edge thêm (thay đổi không đổi hành vi).

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
