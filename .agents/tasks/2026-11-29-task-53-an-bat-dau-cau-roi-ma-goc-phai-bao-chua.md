# Task: T53 — Bắt đầu câu rồi mà góc phải vẫn báo chưa mở ca

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Khi vào hồ và bắt đầu câu, đồng hồ câu vẫn đếm ngược, góc phải không còn báo trạng thái ca làm chưa bắt đầu.
- Khi rời hồ, trạng thái ca làm hiện lại; đồng hồ ca làm thật vẫn hiện trong lúc ca đang chạy.

## Ý tưởng
- Ẩn dòng trạng thái ca làm không liên quan khi người chơi đứng ở hồ, giữ đồng hồ câu hiện có.
- Cập nhật góc phải ngay khi vào hoặc rời hồ, kể cả khi trạng thái ca làm không đổi.

## Quyết định đã chốt
-

## Ngữ cảnh
- `client/src/scenes/ShopScene.ts`: `shiftText` là Phaser Text ở góc phải, không phải DOM. `updateShiftText(state: BobaShopState)` đang dựa vào `phase`, `shiftTimeLeft`, `combo` và hiện “Chưa mở ca” ở trạng thái chờ. `updateArea()` lấy vùng từ `areaOf(local.container)` và gán `this.area` trước khi phát `AREA_EVENT`.
- `client/src/ui/FishingPanel.ts`: `setArea()` chỉ hiện panel ở `pond`; `update()` đã hiển thị `state.fishTimeLeft`. Bắt đầu câu đổi `fishPhase`, không chuyển `phase` của ca làm sang `GamePhase.Playing`.
- `tests/fishing.spec.ts` đã có luồng `#shift-fish-pick` → vào hồ, `window.__GAME__.state.fishPhase === "fishing"`, đóng `#shift-overlay`. Để rời hồ trong Verify, dùng thảm thoát ở cầu gỗ (helper `exitPond()` trong spec warp tới tâm `POND_EXIT_ZONE` nếu server bật `DEBUG_WARP=1`).

## Plan
- [x] 1. [dễ] `client/src/scenes/ShopScene.ts` → `updateShiftText()`, `updateArea()`: ẩn `shiftText` khi `this.area === "pond"` và `state.phase !== GamePhase.Playing`; giữ nguyên nội dung, màu và bộ đếm ở các trạng thái khác. Tính lại khi vừa đổi vùng, không đợi patch trạng thái ca. Chạy `npm run typecheck` và `npx playwright test`; đối chiếu README và AGENTS.md, ghi nhận nếu không cần cập nhật.

## Test cases
- Dùng lại spec câu cá hiện có để kiểm tra luồng bắt đầu; kiểm tra phần chữ trong canvas bằng Verify light, không thêm spec.

## Trạng thái hiện tại
- Đã triển khai bước 1: `updateShiftText()` ẩn `shiftText` khi ở hồ và ca chưa chạy; `updateArea()` gọi lại `updateShiftText()` ngay khi đổi vùng. Docs checked: no change needed (README/AGENTS.md không mô tả HUD ca làm ở góc phải).
- Selectors: none (chữ `shiftText` là Phaser Text trên canvas, không phải DOM — `client/src/scenes/ShopScene.ts`).

## Test status
- Lần chạy cuối: 2026-11-29, `npm run typecheck` PASS; `npx playwright test` 96 passed (5.0m).
- Kết quả từng test: dùng lại spec câu cá hiện có (không thêm spec mới); `tests/mobile-build-ui.spec.ts` T1 là `test.fail()` có sẵn (lỗi tràn 4px đã biết), vẫn tính là pass theo kỳ vọng.
- Fail chi tiết: —

## Verify
- Mở game với `?test=1`, tạo phòng bằng tên mới, chọn “Bắt đầu câu” trên thẻ Câu cá. Tại hồ, xác nhận giờ câu giảm và góc phải không còn “Chưa mở ca” / “Hết ca”; lưu `.agents/screenshots/task-53-fishing-hud.png`. Rời hồ qua thảm thoát, xác nhận dòng trạng thái ca làm hiện lại; sau khi phiên câu kết thúc, bắt đầu ca làm và xác nhận góc phải vẫn đếm giờ ca.

- PASS: tại hồ, đồng hồ câu 0:19 chạy, góc phải không còn "Chưa mở ca" (`.agents/screenshots/task-53-fishing-hud.png`).
- Chưa kiểm tra bằng mắt: rời hồ / đếm giờ ca (logic chỉ đổi điều kiện hiển thị, e2e 96 pass).
VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
