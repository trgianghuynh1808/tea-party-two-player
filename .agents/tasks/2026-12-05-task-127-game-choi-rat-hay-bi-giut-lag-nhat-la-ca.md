# Task: T127 · Game hay giật lag, nhất là câu cá

APPROVED_BY_MANAGER

Verify mode: light
<!-- none: refactor/đổi chữ/không ảnh hưởng UI · light: mặc định · full: luồng người dùng mới, nhiều người dùng, logic đồng bộ -->

## Mục tiêu
- Câu cá mượt: thanh kéo cá (con trỏ, vùng xanh, thanh tiến độ, vòng nhịp của nàng tiên cá) cập nhật theo từng khung hình thay vì 10 lần/giây.
- Server không còn gửi bản cập nhật trạng thái 30 lần/giây chỉ vì đồng hồ ca/phiên câu đếm lùi từng tick; client không chạy quá 60 khung/giây trên màn hình tần số quét cao.

## Ý tưởng
- Nguyên nhân tìm thấy khi đọc code: `FishingPanel` dùng `setInterval(100ms)` và làm tròn % nên thanh kéo nhảy bậc ~10 fps; `fishTimeLeft`/`shiftTimeLeft` là số thực giảm mỗi tick 60 Hz nên server phát patch liên tục; Phaser chưa giới hạn FPS.
- Thanh kéo: tách phần hiển thị liên tục sang vòng `requestAnimationFrame` chỉ chạy khi ở hồ và đang kéo; phần chữ/HUD giữ nhịp 100 ms nhưng chỉ ghi DOM khi giá trị đổi.
- Server giữ đồng hồ nội bộ dạng số thực, chỉ ghi vào schema giá trị làm tròn lên theo giây. Thêm `fps.limit = 60` vào cấu hình Phaser.

## Quyết định đã chốt
- Không đổi cấu hình hosting (nâng gói máy chủ tốn phí): chỉ ghi vào mục Lưu ý để người dùng tự quyết.

## Ngữ cảnh
- Các task giảm giật trước đó đã làm: T86 (HUD/đơn khi di chuyển), T88 (tạm dừng hồ/vườn khi ở ngoài map), T119 (bỏ vẽ lại Text thừa, bỏ `clear()` thừa của `drawLines`). Không lặp lại. `PondView.update` đã nội suy cá/móc câu từng khung; phần còn giật là DOM `FishingPanel`.
- `client/src/ui/FishingPanel.ts`: `UPDATE_MS = 100`, `this.timer = setInterval(() => this.update(), UPDATE_MS)` (dòng ~192); `update()` ghi `textContent` vô điều kiện (clock, fish, money, rod, upgradeBtn, holdBtn, hintEl) rồi, khi `!reelEl.hidden`, ghi `reelFill.style.width`, `zoneEl.style.left/width`, `markerEl.style.left` đã `Math.round(x*100)%`; `updateDuet(me)` ghi `duetPulse.style.transform/opacity` và `duetScore.textContent`. `destroy()` và `setArea(area)` cũng cần huỷ/khởi động vòng rAF.
- `client/src/style.css`: `.reel-fill { transition: width 0.1s linear; }` (dòng ~1828) bỏ đi khi ghi từng khung. `#reel-marker`/`#reel-zone` dùng `left`/`width` theo % (giữ cách này: test T54 đọc `parseFloat(marker.style.left)/100`, đừng đổi sang transform).
- `server/src/rooms/BobaShopRoom.ts`: `update(dt)` dòng ~914 `this.state.shiftTimeLeft = Math.max(0, this.state.shiftTimeLeft - dt)`; `startShift` (~1054) gán `shiftDuration(venue)`, `endShift` (~1061) gán 0; `shiftProgress()` (~1165) đọc `this.state.shiftTimeLeft`; `updateFishing` (~1300) làm tương tự với `fishTimeLeft`, `endFishing` (~1339) gán 0, `handleStartFishing` (~1701) gán `fishDuration()`. Cần hai trường riêng, ví dụ `private shiftClock = 0; private fishClock = 0;`, là số thực nguồn thật cho mọi phép tính; schema chỉ nhận `Math.ceil(clock)` (Colyseus bỏ qua ghi cùng giá trị nên không phát patch). Client chỉ dùng `Math.ceil` (`ShopScene` ~1319, `formatClock`), không cần số lẻ. `patchRate = 1000 / 30`, `FISH_SYNC_SECONDS = 0.1` (cá bơi vẫn gây ~10 patch/giây, không đổi).
- `client/src/main.ts` `startGame()` ~607: `new Phaser.Game({ type: Phaser.AUTO, ..., render: { powerPreference: "high-performance" } })`. Thêm `fps: { target: 60, limit: 60 }` (kiểm tra `FPSConfig` trong types của Phaser 3.90 có `limit`; nếu không, chỉ dùng `target`).
- Môi trường test: Node mặc định v20.9.0 làm server chết. Chạy mọi lệnh `npm`/`npx playwright` sau `eval "$(fnm env)" && fnm use 24.23.0` trong cùng một lệnh shell.
- Sự thật để test (`tests/fishing.spec.ts`): server test chạy `FISH_SECONDS=20 FISH_TEST=1 DEBUG_WARP=1`; helper có sẵn `uniqueUser()`, `joinAsHost(page, user)`, `enterPond(page)`, `send(page, type, payload)`, `snap(page)`, `castUntilBite(page)`. Mẫu T54 (`"T54 T1: holding the reel bar..."`) đã có cách vào hồ, `debug_reel_mode { real: true }` (vùng cố định 0..0.3, con trỏ bắt đầu 0.5, tăng/giảm 0.6/giây), bấm giữ `.reel-track` bằng `page.mouse`, và nhớ `finally` nhả chuột. `window.__GAME__.room` là Room thật của `@colyseus/sdk` (có `onStateChange`, mỗi lần nhận patch gọi một lần; kiểm tra chữ ký/giá trị trả về trong types, có thể cần ép kiểu). Selector hiện có: `#reel-marker`, `.reel-track`, `#fishing-reel`.
- Docs: `AGENTS.md` dòng "Fishing is simulated server-side in `updateFishing` (60 Hz)" cần thêm câu: schema `fishTimeLeft`/`shiftTimeLeft` là số giây làm tròn lên, số thực nằm ở `fishClock`/`shiftClock`. `README.md` nếu nêu đồng hồ/FPS thì sửa cho khớp; không thì ghi "Docs checked".

## Plan
- [x] 1. [vừa] `client/src/ui/FishingPanel.ts` → thêm `private raf = 0` và `frame()`: chạy bằng `requestAnimationFrame` chỉ khi `area === "pond"` và `me.hookState === "reel"` (bắt đầu trong `update()` khi thấy reel, tự dừng khi hết reel; huỷ trong `setArea` ra khỏi hồ và `destroy`); `frame()` ghi `reelFill.style.width`, `zoneEl.style.left/width`, `markerEl.style.left` bằng % không làm tròn (`(v * 100).toFixed(2)`), và `updateDuet`'s `duetPulse` transform/opacity; chỉ ghi khi chuỗi khác lần trước. Trong `update()` (100 ms) bỏ các ghi liên tục đó, giữ toggle ẩn/hiện, class `in-zone`/`out-zone`, hint, jerk, toast, catch/escape seq; thêm helper `setText(el, text)` so với bản cache trước khi gán `textContent` cho clock, fish, money, rod, upgradeBtn, holdBtn, hintEl, duetScore. Cũng sửa `client/src/style.css`: bỏ `transition: width 0.1s linear` ở `.reel-fill`.
  - Sau khi xong ghi dòng `Selectors:` vào "Trạng thái hiện tại" (nếu có selector mới).
- [x] 2. [vừa] `server/src/rooms/BobaShopRoom.ts` → `update`, `startShift`, `endShift`, `shiftProgress`, `updateFishing`, `endFishing`, `handleStartFishing`: thêm `shiftClock`/`fishClock` (số thực) làm nguồn thật; mỗi tick trừ `dt`, rồi gán `this.state.shiftTimeLeft = Math.ceil(this.shiftClock)` (và `fishTimeLeft` tương tự); điều kiện hết giờ và `shiftProgress()` đọc đồng hồ nội bộ; `start*`/`end*` đặt cả hai (đồng hồ nội bộ và schema) nhất quán. Chạy `npm run typecheck`.
- [x] 3. [dễ] `client/src/main.ts` → `startGame`: thêm `fps: { target: 60, limit: 60 }` vào cấu hình `new Phaser.Game`, kèm comment ngắn tiếng Anh (màn 120/144 Hz không chạy gấp đôi việc). Chạy `npm run typecheck`.
- [x] 4. [vừa] `tests/fishing.spec.ts` → thêm test T127 T1 và T127 T2 (mô tả ở Test cases) rồi chạy `npx playwright test tests/fishing.spec.ts -g "T127"`, sau đó `npx playwright test tests/fishing.spec.ts -g "T54 T1|T50|T3: the 20s session|T112 T1"` và `npx playwright test tests/restaurant-layout.spec.ts -g "T86"` để bắt hồi quy. Nếu T50 T2 vẫn fail như đã ghi ở T88 (lỗi có sẵn), ghi vào "Lưu ý:" chứ không sửa ngoài phạm vi.
- [x] 5. [dễ] `AGENTS.md` → dòng Fishing: sửa mô tả đồng hồ theo mục Docs ở Ngữ cảnh; đối chiếu `README.md` (mục Controls/Dev options) và ghi "Docs checked" vào "Trạng thái hiện tại". Thêm một dòng "Lưu ý:" cho người duyệt: nếu máy chủ chạy gói miễn phí (CPU rất yếu) vẫn giật thì cân nhắc nâng gói hosting; task này không đổi cấu hình hosting.

## Test cases
- [x] T1. Thanh kéo cá cập nhật theo từng khung hình — con trỏ `#reel-marker` đổi vị trí nhiều lần trong 0,7 giây — tests/fishing.spec.ts ("T127 T1: ...")
  - Setup: `joinAsHost(page, uniqueUser())`, `enterPond`, `send(page, "start_fishing")`, chờ `fishPhase === "fishing"`, `debug_reel_mode { real: true }`, `castUntilBite` rồi chờ `me.hookState === "reel"` và `#fishing-reel` hiện. Một phiên.
  - Steps: 1. trong `page.evaluate` tạo `MutationObserver` trên `#reel-marker` (`attributes: true, attributeFilter: ["style"]`) đếm số lần đổi, lưu đếm vào `window`. 2. `page.mouse.move` tới giữa `.reel-track`, `page.mouse.down()` (nhớ `finally` nhả chuột). 3. chờ 700 ms, đọc bộ đếm, ngay sau đó `mouse.up()`.
  - Assert: số lần đổi style của marker trong 700 ms >= 12 (code cũ cập nhật 10 lần/giây và làm tròn % nên chỉ ~7). Không có `pageerror`.
- [x] T2. Đồng hồ phiên câu không gây patch mỗi tick — số lần server gửi patch khi hồ yên ắng giảm — tests/fishing.spec.ts ("T127 T2: ...")
  - Setup: một host, vào hồ, `start_fishing`, không thả câu, không đi lại.
  - Steps: 1. đọc `g.fishTimeLeft` hai lần cách nhau ~1,5 s qua `snap(page)`. 2. đăng ký `room.onStateChange` đếm patch trong 3 s (huỷ đăng ký sau đó).
  - Assert: `fishTimeLeft` là số nguyên (`Number.isInteger`) và giảm theo thời gian (lần sau < lần trước); số patch trong 3 s <= 50 (code cũ ~90 vì đồng hồ đổi mỗi tick 30 Hz; sau sửa còn chủ yếu ~10 Hz do cá bơi đồng bộ mỗi 0,1 s, ~30).
- (Không viết test riêng cho giới hạn FPS: kiểm tra bằng typecheck; không đo FPS tuyệt đối vì phụ thuộc máy.)

## Trạng thái hiện tại
Bước 5 xong: `AGENTS.md` dòng Fishing đã mô tả đồng hồ float (`fishClock`/`shiftClock`) và schema làm tròn lên. README không nêu FPS hay đồng hồ chi tiết, không cần sửa. Docs checked: AGENTS.md đã cập nhật, README không đổi. Typecheck PASS. Bước này không có spec, không tạo selector mới.
Lưu ý: Task không đổi cấu hình hosting. Nếu máy chủ gói miễn phí (CPU rất yếu) vẫn giật thì cần cân nhắc nâng gói hosting; quyết định này thuộc về người dùng.
Bước 4 xong: thêm `T127 T1` và `T127 T2` vào `tests/fishing.spec.ts` (cuối file). `npx playwright test tests/fishing.spec.ts -g "T127"` PASS 2/2; hồi quy `-g "T54 T1|T50|T3: the 20s session|T112 T1"` PASS 5/5; `tests/restaurant-layout.spec.ts -g "T86"` PASS 2/2. Typecheck PASS. Selectors: không đổi (dùng `#reel-marker`, `.reel-track`, `#fishing-reel` có sẵn trong client/src/ui/FishingPanel.ts).
Lưu ý: T50 T2 (lỗi có sẵn ghi ở T88) lần này PASS, không cần xử lý thêm.
Bước 3 xong: `client/src/main.ts` `startGame` thêm `fps: { target: 60, limit: 60 }` (Phaser 3.90 `FPSConfig.limit` có trong types). Typecheck PASS; bước 3 không nêu spec nên chưa chạy Playwright. Không có selector mới.
Bước 2 xong: `BobaShopRoom` có `shiftClock`/`fishClock` (số thực, nguồn thật cho hết giờ và `shiftProgress()`); schema `shiftTimeLeft`/`fishTimeLeft` chỉ nhận `Math.ceil(clock)`; `startShift`/`endShift`/`handleStartFishing`/`endFishing` đặt cả hai nhất quán. Typecheck PASS; bước 2 không nêu spec nào nên chưa chạy Playwright (test T1/T2 viết ở bước 4).
Bước 1 xong: `FishingPanel` có vòng `requestAnimationFrame` (`frame()`, `paintBars`, `paintDuet`) ghi thanh kéo/vùng xanh/con trỏ/vòng nhịp theo từng khung, `setText` cache cho phần chữ; bỏ `transition` ở `.reel-fill`. Typecheck PASS. Không có selector mới (giữ `#reel-marker`, `#reel-zone`, `.reel-fill`, `.reel-track`, `#fishing-reel` trong client/src/ui/FishingPanel.ts).
Lưu ý: Chưa tái hiện được lag trên thiết bị của người dùng; plan sửa các nguyên nhân tìm thấy qua đọc code (thanh kéo cá 10 fps, patch 30 Hz từ đồng hồ, FPS không giới hạn). Nếu máy chủ chạy gói miễn phí (CPU rất yếu) vẫn giật thì cần nâng gói hosting; task này không đổi cấu hình hosting vì tốn phí.

## Test status
- Lần chạy cuối: sau bước 4: `npx playwright test tests/fishing.spec.ts -g "T127"` PASS 2/2; `-g "T54 T1|T50|T3: the 20s session|T112 T1"` PASS 5/5; `tests/restaurant-layout.spec.ts -g "T86"` PASS 2/2
- Kết quả từng test:
  - T1: PASS (tests/fishing.spec.ts "T127 T1: the reel marker moves every frame, not 10 times a second")
  - T2: PASS (tests/fishing.spec.ts "T127 T2: the quiet pond sends few state patches and the session clock is whole seconds")
- Fail chi tiết:

## Verify
- Typecheck PASS; `npx playwright test tests/fishing.spec.ts -g "T127"` PASS 2/2 (T1 marker >= 12 cập nhật/0,7 s, T2 đồng hồ nguyên giây và <= 50 patch/3 s). Hồi quy do OpenCode chạy PASS (T54/T50/T112/T86).
- Đọc diff: logic khớp mục tiêu; không còn chỗ server đọc `shiftTimeLeft`/`fishTimeLeft` làm nguồn thật. Sửa nhỏ: đưa lại doc comment của `sessionNames` về đúng chỗ.
- Không chụp ảnh: thay đổi là hiệu năng/mượt, spec đã đo cập nhật từng khung; không có thay đổi giao diện tĩnh.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
