# Task: T83 · Thêm nhà nhân viên vào bản đồ nông trại

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Nhà nhân viên nhỏ kiểu pixel art luôn hiện trong nông trại, không che ô trồng, nhãn hay lối ra; phía trước cửa có chỗ đi lại.
- Có tọa độ chân cửa dùng chung cho chuyến đi/về và giữ nguyên ảnh nguồn hai nhân vật để T85 dùng tiếp.

## Ý tưởng
- Dựng nhà mái gỗ, cửa nhìn ra bãi cỏ trống bên trái các luống, bằng đồ họa tĩnh trong Phaser.
- Neo hình nhà theo chân cửa trong tọa độ thế giới để sau này nhân viên xuất phát và trở về đúng chỗ.
- Lưu ảnh gốc cùng tài sản nguồn, chưa tách sprite hay thêm diễn hoạt ở bước này.

## Quyết định đã chốt
-

## Ngữ cảnh
- `shared/src/world.ts`: `FARM = { x: 4200, y: 0, width: 960, height: 600 }`; `FARM_EXIT_ZONE` nằm tại x tương đối 24–96, y 560–590; nhãn ra về nằm ngay bên phải thảm. `FARM_ENTRY_SPAWN` ở `(FARM.x + 480, 120)`. `shared/src/index.ts` đã re-export `./world`.
- `client/src/scenes/FarmView.ts`: tâm ô `plotSpot(i)` ở x tương đối 250/470/690 và y 210/380; ô 160×110, mép trái cột đầu ở x tương đối 170, hàng nhãn thấp nhất ở tâm ô +92px theo trục y. `drawGround()` và `drawExit()` chạy trong constructor và đăng ký đồ họa vào `disposables` cho `destroy()`; nền ở `GROUND_DEPTH = -1000`.
- `.agents/attachments/T83/req-1.jpg`: ảnh pixel art nền trắng, 4 hàng × 3 cột; hai hàng trên là Hoa hướng dương cánh vàng, váy nâu, hai hàng dưới là Nấm mũ đỏ chấm kem, cổ lá xanh. Có góc chính diện, góc bên và góc lưng cùng các biến thể tư thế; không có hình nhà. Dev phải copy nguyên file vào `client/assets-src/farm-workers-t83.jpg` và đưa vào git vì bản đính kèm bị xóa khi T83 ship.
- T84 đã có trên `staging`: `state.farm.workers` đồng bộ theo `task`, với `appearance`, `plotId`, `departAt`, `workAt`, `returnAt`; T83 không đọc các chuyến để vẽ nhà, T85 mới dùng tọa độ cửa để diễn hoạt.
- Verify: `tests/farm.spec.ts` có mẫu `enterFarm`/`exitFarm`: `window.__GAME__.send("debug_warp", { x, y })` đến tâm `FARM_ENTER_ZONE`/`FARM_EXIT_ZONE` trên server chạy `DEBUG_WARP=1`, rồi `window.__GAME__.send("use_door")`; `#farm-panel` hiện khi vào, ẩn khi ra. Đọc `window.__GAME__.state.farm.workers.length` để kiểm tra chưa có nhân viên.

## Plan
- [x] 1. [khó] `shared/src/world.ts` → export `FARM_WORKER_HOME` dạng `{ x, y } as const` ở giữa ngưỡng cửa dưới (đề xuất `{ x: FARM.x + 88, y: FARM.y + 210 }`); `client/src/scenes/FarmView.ts` → gọi `drawWorkerHome()` mới từ constructor, vẽ một lần bằng `scene.add.graphics()` trên lớp cao hơn nền, với mái bậc, viền và cửa rõ. Giữ cả hình trong x tương đối khoảng 40–136, neo chân cửa đúng tọa độ dùng chung và để trống bãi cỏ phía trước. Đưa graphics vào `disposables`; không thêm va chạm, tương tác hay phụ thuộc trạng thái thuê. Cập nhật mục Vegetable garden trong `README.md` và mô tả `FarmView`/`world.ts` trong Codebase Map của `AGENTS.md`. Chạy `npm run typecheck` và `npx playwright test`.
- [x] 2. [dễ] `client/assets-src/farm-workers-t83.jpg` → copy nguyên bản `.agents/attachments/T83/req-1.jpg`, không nén/chỉnh ảnh; đối chiếu `cmp .agents/attachments/T83/req-1.jpg client/assets-src/farm-workers-t83.jpg` rồi commit ảnh nguồn.

## Test cases
- Không thêm spec cho hình tĩnh trên canvas; dùng bộ e2e hiện có và kiểm tra bố cục bằng Verify light.

## Trạng thái hiện tại
- Bước 1 xong (commit ab117d8): `shared/src/world.ts` export `FARM_WORKER_HOME = { x: FARM.x + 88, y: FARM.y + 210 } as const`; `client/src/scenes/FarmView.ts` thêm `drawWorkerHome()` (gọi từ constructor, `scene.add.graphics()` ở depth `-900` = `HOME_DEPTH`, đưa vào `disposables`) vẽ nhà gỗ mái bậc 3 tầng + viền + cửa nâu tay nắm vàng, thân nằm trong x tương đối 40–136, chân cửa neo đúng `FARM_WORKER_HOME`; không va chạm/tương tác/phụ thuộc thuê. `README.md` mục Vegetable garden + `AGENTS.md` Codebase Map (FarmView, world.ts) đã cập nhật.
- Bước 2 xong (commit 7eb3cc3): `client/assets-src/farm-workers-t83.jpg` copy nguyên bản `.agents/attachments/T83/req-1.jpg` (180573 byte, `cmp` khớp 100%), đã đưa vào git.
Lưu ý: Lần Verify T84 ghi nhận ba lỗi e2e ngoài phạm vi ở nhóm câu cá/ngồi ghế trên `staging`; đối chiếu tên lỗi nếu tái xuất hiện khi chạy T83.
Lưu ý: `npx playwright test` cần Node ≥ 20.10 (cú pháp `import ... with { type: "json" }` của @colyseus/core); Node mặc định của shell là v20.9.0 khiến webServer 2568 crash. Đã chạy với `PATH` trỏ về `~/.nvm/versions/node/v20.19.5/bin` (không đổi env người dùng).
Lưu ý: 2 test fail `tests/sit-chair.spec.ts` T2 + T59 T1 (timing/teleport `direction`, ngoài phạm vi FarmView, flaky đã biết); 112 passed. Không liên quan thay đổi nhà.
Selectors: không có selector DOM mới; nhà vẽ tĩnh trên canvas Phaser trong `client/src/scenes/FarmView.ts` (neo `FARM_WORKER_HOME`, `shared/src/world.ts`).

## Test status
- Bước 1: `npm run typecheck` PASS (server + client). `npx playwright test` → 112 passed, 2 failed (sit-chair T2/T59 T1, flaky ngoài phạm vi). Không thêm spec mới (Test cases: không thêm spec cho hình tĩnh).
- Bước 2: `npm run typecheck` PASS; chỉ copy ảnh nguồn, không có lệnh test riêng.

## Verify
- Kịch bản light: dùng URL phòng với `?test=1`, tạo một host tên mới, không mua/thuê gì. Vào qua cổng như phần Ngữ cảnh; xác nhận `workers.length === 0` mà nhà vẫn hiện, thấy đủ sáu ô và nhãn, thảm và nhãn ra về, khoảng trống ngay trước cửa. Lưu `.agents/screenshots/task-83-farm-worker-home.png` trước khi dùng lối ra; xác nhận trở về sân và `#farm-panel` ẩn. Ghi kết quả bộ e2e, từng kiểm tra và kết luận Verify khi thực hiện.

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:

## Verify (Tech Lead)
- PASS: vào vườn bằng host mới, `workers.length === 0` mà nhà vẫn hiện; thấy nhà bên trái các luống, không che ô/nhãn/thảm ra về, có bãi cỏ trước cửa. Ảnh: `.agents/screenshots/task-83-farm-worker-home.png` (bảng "Sẵn sàng mở quán" che một phần giữa màn hình, không ảnh hưởng nhà).
- PASS: dùng lối ra → về sân, `#farm-panel` ẩn.
- Bộ e2e: 112 passed, 2 failed (`fishing.spec.ts` T50 T2, `sit-chair.spec.ts` T2) — flaky ngoài phạm vi FarmView. `npm run typecheck` PASS.
Lưu ý: 2 test e2e flaky (fishing T50 T2, sit-chair T2) fail trên nhánh này, không liên quan nhà nhân viên.

VERIFY: PASS
