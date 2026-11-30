# Task: Bỏ chữ hướng dẫn màu trắng ở góc trái dưới

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Bỏ dòng hướng dẫn điều khiển ở góc trái dưới màn hình chơi, cả khi chơi bình thường lẫn khi xây.
- Giữ nguyên cách điều khiển và các dòng trạng thái, gợi ý tương tác khác.

## Ý tưởng
- Bỏ riêng nhãn hướng dẫn khỏi HUD để không còn cả chữ lẫn nền nhãn.
- Dọn phần cập nhật nhãn không còn dùng; giữ nguyên nút và thao tác chơi.

## Quyết định đã chốt
-

## Ngữ cảnh
- `client/src/scenes/ShopScene.ts`: `createHud()` đặt `controlsText` tại `(16, WORLD_HEIGHT - 28)` trên nền sáng; `updateControlsText()` đổi nội dung theo bàn phím, cảm ứng và chế độ xây. `statusText` nằm ngay phía trên (`WORLD_HEIGHT - 52`); `actionHint` nằm góc phải, là nhãn riêng.
- `create()` gọi `updateControlsText()` khi khởi tạo cảm ứng; `applyBuildInput()` gọi lại khi đổi chế độ. Trong `handleInput(dt)`, phần dùng `controlsDismissed` chỉ ẩn nhãn sau khi chạm di chuyển, không tham gia tính `dx`/`dy`.

## Plan
- [x] 1. [dễ] `client/src/scenes/ShopScene.ts` → `ShopScene`: bỏ `controlsText` trong `createHud()`, `updateControlsText()` và các lời gọi trong `createHud()`, `create()`, `applyBuildInput()`; bỏ `controlsDismissed` và khối ẩn nhãn trong `handleInput(dt)`, giữ nguyên gán `dx`/`dy` từ joystick, `buildToggle`, `statusText` và `actionHint`. Chạy `npm run typecheck` và `npx playwright test` theo quy tắc repo.

## Test cases
- Không thêm spec cho thay đổi hiển thị nhỏ. Kiểm tra trực quan một phiên desktop trong Verify: mở URL phòng với `/?test=1`, tạo phòng bằng tên mới và kiểm tra góc trái dưới sau khi vào game: không còn dòng “WASD/mũi tên: đi · Space: tương tác · thảm đỏ: ra sân” hay nền nhãn của nó, dòng trạng thái vẫn hiện và phím di chuyển vẫn dùng được.

## Trạng thái hiện tại
- Đã bỏ `controlsText`, `updateControlsText()`, `controlsDismissed` cùng các lời gọi khỏi `client/src/scenes/ShopScene.ts`; giữ nguyên di chuyển (joystick vẫn gán `dx`/`dy`), `buildToggle`, `statusText`, `actionHint`. Không thêm/đổi selector DOM nào (chỉ bỏ một đối tượng Text của Phaser).
- Docs checked: no change needed (README/AGENTS không nhắc tới dòng hướng dẫn này).
- Lưu ý: lần chạy `npx playwright test` đầu tiên bị timeout công cụ và có 1 test flaky (fishing T50 T2), 1 test `test.fail` cố ý của task-04 (mobile-build-ui T1); lần chạy lại đầy đủ: 105 passed.

## Test status
- Lần chạy cuối: `npm run typecheck` PASS; `npx playwright test` → 105 passed (10.9m).
- Kết quả từng test: không thêm spec mới cho thay đổi hiển thị nhỏ (theo Test cases); toàn bộ suite hiện có PASS.
- Fail chi tiết: không có ở lần chạy cuối.

## Verify
- Kiểm tra trực quan góc trái dưới (desktop, phòng mới): PASS — không còn dòng hướng dẫn điều khiển/nền nhãn; dòng trạng thái "Chờ người chơi thứ 2..." vẫn hiện. Ảnh: `.agents/screenshots/task-62-goc-trai-duoi.png`.
- `npm run typecheck` PASS; suite e2e 105 passed (OpenCode).

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
