# Task: T87 — Dời nhà nhân viên lên góc trên bên trái nông trại

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Dời nguyên căn nhà lên và sang trái một chút, chừa khoảng cỏ rõ hơn với dãy ô đất mà không chạm hàng rào.
- Nhân viên vẫn xuất phát và trở về đúng chân cửa ở vị trí mới.

## Ý tưởng
- Dịch căn nhà về góc trên trái, giữ nguyên kích cỡ, kiểu mái và cửa.
- Dùng cùng một điểm chân cửa cho hình nhà và đường đi của nhân viên.

## Quyết định đã chốt
-

## Ngữ cảnh
- `shared/src/world.ts`: `FARM_WORKER_HOME` hiện là `(FARM.x + 88, FARM.y + 210)`. `FarmView.drawWorkerHome()` neo cửa và chiều dọc theo điểm này, nhưng thân nhà và ba tầng mái đang lấy X từ `FARM.x`. `FarmView.renderWorker()` đã dùng cùng điểm này cho cả hai chiều di chuyển.
- Trong `client/src/scenes/FarmView.ts`, mép trái và mép trên ô đất đầu tiên lần lượt là `FARM.x + 170` và `FARM.y + 155`. Hàng rào vẽ ở offset 8 px; đỉnh mái cao hơn chân cửa 94 px, phần mái rộng nhất vươn 56 px mỗi bên cửa (chưa tính viền).
- Kiểm tra trên trình duyệt: một host tên mới ở `/?test=1`, không cần tiền hay mua ô đất. Làm theo `enterFarm(page)` trong `tests/farm.spec.ts`: với server test có `DEBUG_WARP=1`, gọi `window.__GAME__.send("debug_warp", { x, y })` tại tâm `FARM_ENTER_ZONE` rồi `window.__GAME__.send("use_door")`; `#farm-panel` hiện khi đã vào vườn.

## Plan
- [x] 1. [khó] `shared/src/world.ts` → đổi `FARM_WORKER_HOME` thành `(FARM.x + 76, FARM.y + 138)`; `client/src/scenes/FarmView.ts` → trong `drawWorkerHome()` lấy X hai mép thân là `doorX ± 48`, X đầu ba tầng mái là `doorX - 56`, `doorX - 50`, `doorX - 44`; giữ nguyên kích cỡ và cách lấy Y từ chân cửa. `renderWorker()` dùng neo mới tự động; không đổi ô đất, va chạm hay lịch chuyến. Mô tả vị trí trong `README.md` và neo trong `AGENTS.md` vẫn đúng. Chạy `npm run typecheck` và `npx playwright test`.

## Test cases
- Không thêm spec; dùng bộ kiểm thử hiện có. Kiểm tra bố cục bằng mắt ở Verify light.

## Trạng thái hiện tại
- Đã triển khai bước 1. Docs checked: no change needed.
- Lưu ý: `tests/sit-chair.spec.ts` T2 fail cả trước thay đổi này (đã kiểm tra bằng git stash), không liên quan nhà nhân viên.

## Test status
- Lần chạy cuối: 117 passed, 1 failed (sit-chair T2, lỗi có sẵn). Typecheck OK.
- Kết quả từng test: không có spec mới.
- Fail chi tiết:

## Verify
- Vào vườn: nhà ở góc trên trái, có cỏ cách hàng rào và ô đất 1, không che nhãn/lối ra: PASS (.agents/screenshots/task-87-nha-goc-trai.png)

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
