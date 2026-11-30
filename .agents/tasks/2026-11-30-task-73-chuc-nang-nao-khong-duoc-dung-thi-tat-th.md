# Task: T73 — Bỏ con trỏ loading trên thao tác chưa dùng được trong vườn

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Nút và ô chọn hạt bị vô hiệu hóa trong sidebar vườn vẫn mờ, không thao tác được và không hiện con trỏ chờ.
- Thao tác đang dùng được vẫn hoạt động và hiện con trỏ như trước.

## Ý tưởng
- Phân biệt trạng thái không dùng được với trạng thái đang tải bằng con trỏ `not-allowed` trong sidebar vườn.
- Giữ nguyên điều kiện bật/tắt, bố cục và thông báo; kiểm tra trực tiếp trên tab Vườn.

## Quyết định đã chốt
-

## Ngữ cảnh
- `client/src/style.css`: `.btn:disabled` dùng chung toàn app có `opacity: 0.55` và `cursor: wait`; `.farm-actions select:disabled` lặp lại hai giá trị này cho ô chọn hạt.
- `client/src/ui/FarmPanel.ts`: constructor gắn `.farm-panel` lên `#farm-panel`; `updateActions()` tắt `#farm-water` khi không có cây chờ tưới; `updateSeedSelect()` tắt `#farm-seed-select` khi kho không có hạt. Các tab `.farm-tab` vẫn dùng được.
- `tests/farm.spec.ts` có `enterFarm(page)`: test hook `window.__GAME__.send('debug_warp', {x, y})` đến tâm `FARM_ENTER_ZONE`, rồi `window.__GAME__.send('use_door')` (`DEBUG_WARP=1`); dùng một host tên mới, không cần cấp tiền để xem vườn trống.

## Plan
- [x] 1. [dễ] `client/src/style.css` → thêm `.farm-panel .btn:disabled { cursor: not-allowed; }` cạnh các rule vườn và đổi `cursor` của `.farm-actions select:disabled` sang `not-allowed`. Giữ nguyên opacity và rule `.btn:disabled` dùng chung. Chạy `npm run typecheck` và `npx playwright test`.

## Test cases
- Không thêm spec cho đổi CSS này; chạy bộ hồi quy hiện có và kiểm tra con trỏ trong Verify.

## Trạng thái hiện tại
- Bước 1 xong: thêm `.farm-panel .btn:disabled { cursor: not-allowed; }` và đổi `.farm-actions select:disabled` sang `cursor: not-allowed`; giữ nguyên opacity và rule `.btn:disabled` dùng chung.
- `npm run typecheck` PASS.
- Selectors: `.farm-panel .btn:disabled`, `.farm-actions select:disabled` (client/src/style.css); nút/ô chọn hiện có `#farm-water`, `#farm-seed-select`, `.farm-tab[data-tab]` (client/src/ui/FarmPanel.ts).
- Docs checked: no change needed.
- Lưu ý: `npx playwright test` lần chạy đầy đủ: 105 pass, 3 fail (fishing T50 T2, sit-chair T2, sit-chair T60 T1) — các test timing không liên quan đổi CSS cursor, và bộ fail khác giữa hai lần chạy (lần đầu còn fishing T27, mobile-build T1), nên coi là flaky có sẵn; chưa sửa vì ngoài phạm vi bước CSS.

## Test status
- Lần chạy cuối: `npm run typecheck` PASS; `npx playwright test` 105 passed / 3 failed (15.2m).
- Kết quả từng test: không có spec mới (không thêm spec cho đổi CSS).
- Fail chi tiết: fishing.spec.ts T50 T2 (`#reel-hint` chưa kịp đổi), sit-chair.spec.ts T2 (guest seatId rỗng), sit-chair.spec.ts T60 T1 (hướng nhân vật chưa kịp thành "up") — flaky timing, không liên quan thay đổi CSS.

## Verify
- Kịch bản kiểm tra: vào tab Vườn bằng host mới; rê chuột lên `#farm-water` và `#farm-seed-select` (cả hai vẫn mờ, không dùng được, `getComputedStyle(...).cursor` là `not-allowed`). Rê lên `.farm-tab[data-tab="shop"]` thấy `pointer`, bấm vẫn mở Cửa hàng. Lưu ảnh tab Vườn tại `.agents/screenshots/task-73-farm-disabled.png` trước khi chuyển tab.

- PASS: `#farm-water` và `#farm-seed-select` disabled, opacity 0.55, cursor `not-allowed`; tab Cửa hàng enabled, cursor `pointer`. Ảnh: `.agents/screenshots/task-73-farm-disabled.png`.
- Hồi quy: 105/108 pass, 3 fail là test timing flaky không liên quan CSS.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
