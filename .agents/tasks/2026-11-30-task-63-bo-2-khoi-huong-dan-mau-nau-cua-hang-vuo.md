# Task: T63 — Bỏ hai khối hướng dẫn màu nâu trong vườn

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Bỏ hai khối nâu “Cửa hàng vườn” và “Nhà kho” cùng chữ hướng dẫn bên trong khỏi bản đồ vườn.
- Giữ nguyên các tab Cửa hàng và Nhà kho ở bảng bên phải.

## Ý tưởng
- Bỏ phần vẽ hai bảng trang trí trên nền vườn, giữ bộ đếm rau riêng bên dưới.
- Mở vườn trong trình duyệt để kiểm tra hai vị trí đã trống và các tab vẫn mở được.

## Quyết định đã chốt
-

## Ngữ cảnh
- `client/src/scenes/FarmView.ts`: constructor gọi `drawStalls()`, vẽ hai bảng tại `(FARM.x + 715, 73)` và `(FARM.x + 715, 455)`, kích thước `170×74`. `storeTag` ở y=545 là bộ đếm riêng, nằm ngoài khối; `render()` cập nhật nó từ `farm.vegetables`. Cùng màu nâu còn được dùng cho ô đất.
- Verify: dùng một host với tên riêng ở `/?test=1` theo URL của phòng. Có thể vào qua cổng vườn cạnh hồ; nếu server hỗ trợ warp, làm theo `enterFarm(page)` trong `tests/farm.spec.ts`: `window.__GAME__.send('debug_warp', { x, y })` tới tâm `FARM_ENTER_ZONE` rồi `window.__GAME__.send('use_door')`. `#farm-panel` hiện khi đã vào vườn.

## Plan
- [x] 1. [dễ] `client/src/scenes/FarmView.ts` → `drawStalls()` và constructor: bỏ vòng vẽ nền/viền nâu, tiêu đề, dòng hướng dẫn và phần đăng ký dọn các đối tượng đó; giữ tạo và dọn `storeTag`, đổi tên hàm thành `drawStockTag()` và cập nhật mô tả lớp. Chạy `npm run typecheck` và `npx playwright test`.
- [x] 2. [dễ] `AGENTS.md` → Codebase Map, mục `FarmView`: thay mô tả hai khối cửa hàng/nhà kho bằng bộ đếm rau. `README.md` đã mô tả thao tác qua bảng bên và không cần sửa.

## Test cases
- Không thêm spec cho thay đổi canvas này. Verify light: vào vườn, xác nhận cả hai vị trí không còn khối nâu, tiêu đề hay dòng hướng dẫn, nhưng bộ đếm rau vẫn hiện. Bấm lần lượt “🛒 Cửa hàng” và “🏚️ Nhà kho”, kiểm tra mỗi tab mở đúng bảng bên phải. Lưu ảnh `.agents/screenshots/task-63-farm.png` và ghi kết quả vào Verify.

## Trạng thái hiện tại
- Bước 1 xong: `drawStalls()` đổi thành `drawStockTag()`, chỉ còn bộ đếm rau (storeTag) tại y=545; đã bỏ hai khối nâu, tiêu đề và dòng hướng dẫn cùng đăng ký dọn của chúng. Cập nhật mô tả lớp FarmView.
- Bước 2 xong: AGENTS.md Codebase Map mục `FarmView` giờ mô tả bộ đếm rau thay cho hai khối cửa hàng/nhà kho. README.md không cần sửa.
- Lưu ý: `npx playwright test` lần đầu fail sit-chair T60 (timeout chờ hướng "up") nhưng pass khi chạy lại riêng spec; coi là flaky không liên quan thay đổi này.

## Test status
- Lần chạy cuối: `npm run typecheck` PASS (cả hai bước). `npx playwright test` (bước 1): 104 passed, 1 failed (sit-chair T60 flaky do timeout chờ direction "up", không liên quan FarmView). Chạy lại riêng `tests/sit-chair.spec.ts`: 4 passed. Bước 2 không có lệnh test riêng.
- Kết quả từng test: không có spec mới.
- Fail chi tiết: `tests/sit-chair.spec.ts:292` T60 T1 fail lần đầu do expect.poll direction timeout; pass khi chạy lại.

## Verify
- PASS: vào vườn, hai vị trí bên phải không còn khối nâu/tiêu đề/dòng hướng dẫn; bộ đếm rau vẫn hiện. Ảnh: `.agents/screenshots/task-63-farm.png`.
- PASS: bấm tab Cửa hàng (hiện nút mua ô) và tab Nhà kho (được chọn) đều mở đúng.
- `npm run typecheck` PASS; e2e đầy đủ đã chạy ở bước 1 (chỉ sit-chair T60 flaky, pass khi chạy lại).

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
