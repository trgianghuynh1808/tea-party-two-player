# Task T75: Bỏ 5 nhãn trạng thái ở mép trên vườn

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Bỏ dãy 5 nhãn trạng thái ở mép trên bản đồ vườn: 4 nhãn nhân viên và 1 nhãn chim.
- Giữ nguyên các mục thuê người, mua chim trong Cửa hàng và cách vườn tự vận hành; chưa thêm nhân vật.

## Ý tưởng
- Bỏ hẳn các đối tượng chữ tạm trên bản đồ để chừa chỗ cho nhân vật sau này.
- Giữ thông tin và thao tác thuê/mua trong Cửa hàng như hiện tại.

## Quyết định đã chốt
-

## Ngữ cảnh
- `client/src/scenes/FarmView.ts`: `workerTags` (4 mục theo `FARM_WORKER_TASKS`) và `birdTag` đều là Phaser Text ở `y = 36`, đăng ký trong `disposables`; `storeTag` là nhãn tồn kho riêng ở `y = 545`. Cửa hàng dùng các nút DOM `.farm-hire[data-task]` và `#farm-buy-bird` trong `client/src/ui/FarmPanel.ts`.
- Cách vào vườn để xem nhanh có sẵn ở `tests/farm.spec.ts` → `enterFarm(page)`: với `?test=1` và server bật `DEBUG_WARP=1`, gọi `window.__GAME__.send("debug_warp", { x, y })` tại tâm `FARM_ENTER_ZONE`, rồi `window.__GAME__.send("use_door")`; `#farm-panel` xuất hiện khi đã vào. Một phiên chủ phòng mới là đủ, không cần cấp tiền.

## Plan
- [x] 1. [dễ] `client/src/scenes/FarmView.ts` → `FarmView.constructor`, `render(dt = 0)`: bỏ tạo và cập nhật `workerTags`/`birdTag`, bỏ trường, import thừa và sửa chú thích lớp; giữ nguyên `renderPlot`, `storeTag`, lối ra và cơ chế `disposables` cho các đối tượng còn lại. Chạy `npm run typecheck` và `npx playwright test`.
- [x] 2. [dễ] `README.md` → đoạn thuê nhân viên: bỏ cụm `on the map too`; `AGENTS.md` → Codebase Map, mục `FarmView`: bỏ `workers/bird` khỏi danh sách thành phần được vẽ.

## Test cases
- Không thêm spec cho thay đổi chữ trên canvas; dùng bộ e2e hiện có và kiểm tra trực quan ở Verify.

## Trạng thái hiện tại
- Bước 1 xong: bỏ `workerTags`/`birdTag` (tạo + cập nhật + trường + import thừa `FARM_WORKER_TASKS`, `FARM_WORKER_TASK_LABELS`, `getFarmBird`), sửa chú thích lớp; giữ `renderPlot`, `storeTag`, lối ra và `disposables`.
- Bước 2 xong: `README.md` bỏ cụm "on the map too"; `AGENTS.md` bỏ `workers/bird` khỏi mô tả `FarmView`.
- Lưu ý: `npx playwright test` có 3-4 test fail (fishing reel hint, sit-chair) tập thay đổi giữa các lần chạy, không liên quan FarmView; vốn là nhưng không liên quan đến FarmView (fishing reel hint + sit-chair direction); FarmView chỉ vẽ trong vườn nên không ảnh hưởng các test này, coi là flaky/tiền tồn.
- Selectors: không đổi giao diện DOM (thay đổi chỉ trên canvas Phaser, `client/src/scenes/FarmView.ts`).

## Test status
- Lần chạy cuối: `npx playwright test` (bước 1) — 104 passed, 4 failed; bước 2 chỉ chạy `npm run typecheck` (pass).
- Kết quả từng test: không có test mới; bộ e2e hiện có chạy đủ.
- Fail chi tiết:
  - `tests/fishing.spec.ts:971` T50 T2: `#reel-hint` vẫn "✅ Đang kéo cá!" thay vì "tuột".
  - `tests/sit-chair.spec.ts:173` T1: direction kẹt "down", poll chờ "up" timeout.
  - `tests/sit-chair.spec.ts:209` T2: guest `seatId` rỗng thay vì `deco_1`.
  - `tests/sit-chair.spec.ts:253` T59 T1: direction kẹt "down", poll chờ "up" timeout.

## Verify
- PASS: mép trên vườn không còn 5 nhãn; ô đất và nhãn kho vẫn hiện (`.agents/screenshots/task-75-vuon.png`).
- PASS: tab Cửa hàng vẫn có 4 nút `.farm-hire[data-task]` và `#farm-buy-bird`.
- `npm run typecheck` pass; e2e đầy đủ 105 pass, 3 fail không liên quan (fishing T50 T2, sit-chair T2, sit-chair T60 T1; tập fail thay đổi giữa các lần chạy, coi là flaky).

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
