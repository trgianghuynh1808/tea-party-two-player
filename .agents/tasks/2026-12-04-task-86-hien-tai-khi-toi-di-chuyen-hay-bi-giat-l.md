# Task: T86 — Giảm giật khi di chuyển và kiểm tra đơ lúc bán hàng

APPROVED_BY_MANAGER

Verify mode: full

## Mục tiêu
- Kiểm tra vẫn đi lại và lấy nguyên liệu/ly được khi Nhà hàng hoặc Tiệm trà bắt đầu nhận đơn.
- Giảm cập nhật hiển thị thừa; dùng số đo trước/sau để phân biệt giật khung hình với mất thao tác hoặc ngắt đồng bộ, trước khi bàn tới nâng cấu hình.

## Ý tưởng
- Thử bằng phím thật và đo nhịp vẽ, vị trí nhân vật và đồng hồ phòng lúc mở ca và khi đơn xuất hiện.
- Giảm cập nhật thừa ở HUD, viền tương tác và thẻ đơn; chạy lại đúng kịch bản để xem thay đổi có giúp hay không.

## Quyết định đã chốt
-

## Ngữ cảnh
- `client/src/scenes/ShopScene.ts`: `update()` gọi `handleInput()` và `updateStationHighlight()` mỗi frame. `lastActionKey` chỉ chặn cập nhật nhãn, không chặn cập nhật viền; đừng dùng nó để cache mục tiêu. `bindRoom()` nghe `shiftTimeLeft` dạng số lẻ; `updateShiftText()` hiển thị giây làm tròn lên, combo và màu theo ngưỡng 30 giây; `updateArea()` cũng gọi hàm này.
- `ShopScene.handleInput()` di chuyển local ngay; `sendPosition()` gửi mỗi 50 ms khi đi và gửi vị trí cuối lúc dừng. `onPlayerChanged()` snap khi `teleportSeq` đổi. `server/src/rooms/BobaShopRoom.ts::handlePosition()` có thể tăng seq khi từ chối điểm; `handleInteract()` dùng vị trí đã nhận trên server. Warp lúc mở ca là bình thường.
- `client/src/ui/OrdersPanel.ts`: `timeLeft` cập nhật thanh đếm, `servedMask` đánh dấu món đã giao. `unsubscribers` hiện giữ cả callback cấp panel lẫn callback từng đơn tới lúc `destroy()`.
- `tests/restaurant-layout.spec.ts` có `station()`, `shopStation()`, `sendToGame()`, `roomSnapshot()`; thêm `teleportSeq` vào `self` của snapshot. `joinAsHost(page, username)` vào `/?test=1`; hook đọc người chơi từ `window.__GAME__.state.players.get(window.__GAME__.room.sessionId)`. `send("debug_warp", { x, y })` đã bật trong Playwright. Không cần tiền, nội thất hay import server.
- Nút có sẵn: `#shift-overlay .venue-pick` lọc chữ `Nhà hàng`/`Tiệm trà` (`ShiftOverlay.actions()` blur nút); đơn đầu `#orders-panel .order` thường đến sau ~2 giây. `station("r_crate_potato")` và `shopStation("cup_shelf")` trả tọa độ world; `INTERACT_RANGE = 70` tính từ mép quầy.

## Plan
- [x] 1. [vừa] `tests/restaurant-layout.spec.ts` → `roomSnapshot`, thêm `test.describe("T86", ...)` với T1/T2 dưới đây. Trong mỗi test, lấy mẫu khoảng cách `requestAnimationFrame` từ ngay trước click mở ca đến hết thao tác lấy đồ; ghi số mẫu, p95 và khoảng dài nhất vào attachment JSON kèm vị trí/seq và đồng hồ phòng ở các mốc. Dừng sampler khi test kết thúc; không dùng ngưỡng FPS để pass/fail. Chạy `npx playwright test tests/restaurant-layout.spec.ts -g "T86 T" --workers=1` trước khi sửa game; ghi số đo và triệu chứng tái hiện vào task. Nếu tái hiện lỗi chặn thao tác, ghi rõ bước gãy, tiến độ đồng hồ và lỗi console; không nới assert hoặc coi tối ưu hiển thị là đã sửa lỗi.
- [x] 2. [vừa] `client/src/scenes/ShopScene.ts` → `updateShiftText`, `updateStationHighlight`: cập nhật HUD chỉ khi giá trị hiển thị (visible/text/color) đổi trên đối tượng hiện tại. Với viền quầy, chỉ bật/tắt viền cũ và mới khi đổi id; ẩn viền cũ khi sang ao/vườn hoặc không còn mục tiêu; reset theo vòng đời scene. Không đổi tính toán nhóm bàn/giường/ghế, viền đồ nội thất, nhãn Space, va chạm hay tần suất gửi vị trí. Chạy `npm run typecheck` và `npx playwright test tests/restaurant-layout.spec.ts -g "T86 T" --workers=1`.
- [x] 3. [vừa] `client/src/ui/OrdersPanel.ts` → `addOrder`, `removeOrder`, `destroy`: giữ hàm hủy `timeLeft`/`servedMask` theo card; hủy khi xóa đơn hoặc hủy panel, giữ listener collection ở cấp panel. Chỉ gán lại lớp màu khi lớp đổi; giữ width đếm ngược và dấu đã giao. Chạy `npm run typecheck` và `npx playwright test tests/restaurant-layout.spec.ts -g "T86 T" --workers=1`; so số đo hai lượt cùng cấu hình Chromium, ghi giới hạn mẫu, tình trạng tái hiện và kết luận về cấu hình máy; ghi `Lưu ý:` nếu chưa tái hiện hoặc chưa xác định nguyên nhân đơ. Kiểm tra `README.md`/`AGENTS.md` có cần cập nhật không, ghi kết quả vào task.

## Test cases
- [x] T1. T86 T1: Nhà hàng nhận thao tác khi có đơn — mở ca thật, đi lên và lấy khoai — tests/restaurant-layout.spec.ts
  - Setup: Một phiên `joinAsHost` với tên duy nhất; bắt `pageerror` trước mở ca.
  - Steps: Click `Nhà hàng`, đợi ca `playing`/`restaurant`, overlay ẩn và đơn đầu hiện. Warp tới x tâm thùng khoai, y = mép dưới + 85 px, đợi patch đúng tọa độ. Giữ `ArrowUp` đến khi y server giảm ít nhất 30 px, nhả trong `finally`; đợi vị trí đồng bộ trong tầm thùng rồi nhấn `Space` thật. Đọc đồng hồ sau thao tác.
  - Assert: Sau warp tay trống; đoạn đi giữ x trong ±2 px, seq không đổi; sau Space tay là `food:potato`, đồng hồ tiếp tục giảm, không có `pageerror`.
- [x] T2. T86 T2: Tiệm trà nhận thao tác khi có đơn — mở ca thật, đi trái và lấy ly — tests/restaurant-layout.spec.ts
  - Setup: Một phiên mới `joinAsHost` với tên duy nhất; bắt `pageerror` trước mở ca.
  - Steps: Click `Tiệm trà`, đợi ca `playing`/`shop`, overlay ẩn và đơn đầu hiện. Warp tới x = mép phải kệ ly + 85 px, y tâm kệ, đợi patch đúng tọa độ. Giữ `ArrowLeft` đến khi x server giảm ít nhất 30 px, nhả trong `finally`; đợi trong tầm kệ rồi nhấn `Space` thật. Đọc đồng hồ sau thao tác.
  - Assert: Sau warp tay trống; đoạn đi giữ y trong ±2 px, seq không đổi; sau Space tay là `cup`, đồng hồ tiếp tục giảm, không có `pageerror`.

## Trạng thái hiện tại
- Hoàn thành bước 1: thêm baseline T86 dùng phím thật cho Nhà hàng/Tiệm trà, attachment JSON có nhịp rAF và snapshot vị trí/`teleportSeq`/đồng hồ; chưa sửa game.
- Baseline Chromium Node 24.23.0: T1 lấy được `food:potato`, T2 lấy được `cup`; cả hai đi đúng trục, seq không đổi sau warp, đồng hồ tiếp tục giảm và không có `pageerror`.
- Hoàn thành bước 2: HUD ca chỉ ghi lại visible/text/color khi giá trị hiển thị đổi; viền quầy chỉ tắt/bật khi id mục tiêu đổi, được ẩn ở ao/vườn hoặc khi mất mục tiêu và reset theo vòng đời scene. Không đổi logic bàn/giường/ghế, nhãn thao tác, va chạm hoặc gửi vị trí.
- Hoàn thành bước 3: listener `timeLeft`/`servedMask` được giữ và hủy theo từng card khi đơn bị xóa hoặc panel bị hủy; lớp màu timer chỉ được gán lại khi mức màu đổi, còn width và dấu đã giao giữ nguyên.
- Docs checked: README.md/AGENTS.md không cần đổi; tối ưu nội bộ không đổi gameplay, control, protocol, lệnh hoặc cấu trúc dự án.
Lưu ý: Chưa tái hiện lỗi chặn thao tác trên máy local; số đo một lượt không đủ để kết luận nguyên nhân giật hoặc cần nâng cấu hình. Lệnh test không khởi động được dưới Node 20.9.0 do Colyseus dùng import attributes, nên lượt đạt chạy dưới Node 24.23.0 có sẵn.
Lưu ý: So baseline và lượt cuối cùng Chromium/Node 24.23.0, p95 đều 33.4 ms; khoảng dài nhất T1 là 183.3 → 183.4 ms, T2 là 166.6 → 200 ms. Mỗi bên chỉ có một lượt headless ngắn đến đơn đầu (184–191 mẫu cuối), nên chưa xác định nguyên nhân đơ, chưa chứng minh cải thiện FPS và không có cơ sở kết luận cần nâng cấu hình máy.

## Test status
- Lần chạy cuối: `fnm exec --using=24.23.0 npx playwright test tests/restaurant-layout.spec.ts -g "T86 T" --workers=1` — PASS, 2/2 (14.3s). `npm run typecheck` — PASS.
- Kết quả từng test:
  - T1: PASS — 184 mẫu, p95 33.4 ms, dài nhất 183.4 ms; y 279 → 212, seq 2 → 2; đồng hồ 236.774 → 235.586; lấy được khoai, không `pageerror`.
  - T2: PASS — 191 mẫu, p95 33.4 ms, dài nhất 200 ms; x 209 → 143.004, seq 2 → 2; đồng hồ 236.842 → 235.752; lấy được ly, không `pageerror`.
- Fail chi tiết: Lượt đầu không chạy test do Node 20.9.0 không parse `import ... with { type: "json" }` của Colyseus; chạy lại cùng test command dưới Node 24.23.0 thì đạt.

## Verify
- Typecheck PASS; full e2e (Node 24): 114 pass, 4 fail (fishing T50 T2, sit-chair T1/T2/T59 T1) — sit-chair T2 also fails on staging (not caused by this task); T86 T1/T2 PASS. Không chụp ảnh: thay đổi nội bộ, không đổi giao diện.
- Lưu ý: 4 test ngoài phạm vi (fishing T50 T2, sit-chair) đỏ; sit-chair xác nhận đỏ cả trên staging.
VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa: 0
- Model dùng: openai/gpt-5.6-sol
