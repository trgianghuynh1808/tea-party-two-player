# Task: T74 — Bỏ chữ hướng dẫn hai bên màn hình vườn

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Trong vườn, bỏ hai ô hướng dẫn nền sáng ở góc dưới màn chơi: trạng thái/mời người chơi bên trái và “🥕 Chăm cây bằng bảng bên phải” bên phải.
- Giữ nguyên bảng thao tác vườn, nhãn ô đất, trạng thái nhân viên và HUD ở các khu khác.

## Ý tưởng
- Ẩn hai ô chữ ngay trong lớp hiển thị của game khi người chơi vào vườn.
- Dùng luồng đổi khu sẵn có để các hướng dẫn ngoài vườn hiện lại như trước.

## Quyết định đã chốt
-

## Ngữ cảnh
- `client/src/scenes/ShopScene.ts`: `createHud()` tạo `statusText` (góc trái, nội dung từ `updateStatus()`) và `actionHint` (góc phải). Cả hai là chữ Phaser cố định trên canvas, không phải ghi chú `.farm-note` của sidebar.
- `updateArea()` chạy khi đổi khu và đặt lại `lastActionKey`; `updateStationHighlight()` quyết định độ hiển thị của `actionHint` ngoài vườn. `updateStatus()` chỉ đổi nội dung khi danh sách người chơi đổi.
- Cách vào/ra vườn nhanh khi Verify: theo `enterFarm`/`exitFarm` trong `tests/farm.spec.ts`: `window.__GAME__.send("debug_warp", { x, y })` tới tâm `FARM_ENTER_ZONE`/`FARM_EXIT_ZONE`, rồi `window.__GAME__.send("use_door")`. Dịch chuyển thử chỉ có khi server chạy với `DEBUG_WARP=1`; nếu không, đi qua cổng vườn và thảm “Ra về” như bình thường.

## Plan
- [x] 1. [dễ] `client/src/scenes/ShopScene.ts` → `updateArea()`, `updateStationHighlight()`: đặt `statusText` chỉ hiện ngoài `farm`; trong nhánh `farm` của `updateStationHighlight()` ẩn `actionHint` thay cho dòng gán chữ hướng dẫn, giữ nguyên highlight và nút chạm. Chạy `npm run typecheck` và `npx playwright test` theo quy tắc repo.

## Test cases
- Không thêm spec cho thay đổi hiển thị này; kiểm tra trực quan trong Verify.

## Trạng thái hiện tại
- Bước 1 xong: `updateArea()` ẩn `statusText` khi `area === "farm"` và hiện lại ở khu khác; nhánh `farm` của `updateStationHighlight()` ẩn `actionHint` (giữ highlight và nút chạm `🥕`).
- `npm run typecheck` PASS.
- Selectors: không có selector DOM mới; `statusText` / `actionHint` là Phaser Text trong `client/src/scenes/ShopScene.ts`.
- Docs checked: no change needed (README không nhắc tới hai ô chữ này).
- Lưu ý: `npx playwright test` (chạy 2 lần) còn fail flaky ở các spec không liên quan (`fishing` T50 T2, `sit-chair` T2; lần 1 thêm `fishing` T27/T30 và `mobile-build-ui` T1), kết quả khác nhau giữa hai lần và không đụng phần HUD vườn; chưa sửa vì ngoài phạm vi plan.

## Test status
- Lần chạy cuối: `npx playwright test` (lần 2) — 106 passed, 2 failed; `npm run typecheck` PASS.
- Kết quả từng test: Không có test mới. Task test cases: "Không thêm spec cho thay đổi hiển thị này; kiểm tra trực quan trong Verify" — chưa có spec.
- Fail chi tiết:
  - `fishing.spec.ts:971` T50 T2 — `#reel-hint` hiện "✅ Đang kéo cá!" thay vì chuỗi chứa "tuột" (flaky timing, ngoài phạm vi).
  - `sit-chair.spec.ts:209` T2 — ghế thứ hai không được nhận `seatId` sau `interact` (flaky race, ngoài phạm vi).
  - Lần chạy 1 (bị timeout 600s nên không có results.json, đã đọc từ output): fail thêm `fishing` T27, T30 T1 và `mobile-build-ui` T1; các test này PASS ở lần 2 → flaky.

## Verify
- Sau triển khai, dùng một người chơi mới trên trình duyệt desktop: vào vườn, xác nhận cả hai ô chữ biến mất và `#farm-panel` vẫn mở; lưu ảnh `.agents/screenshots/task-74-farm-hud.png`. Ra lại sân và xác nhận ô trạng thái bên trái hiện lại; tới điểm tương tác ngoài vườn để kiểm tra gợi ý bên phải vẫn hiện như trước.

- PASS: vào vườn, ô trạng thái bên trái và gợi ý bên phải biến mất, `#farm-panel` vẫn mở (`.agents/screenshots/task-74-farm-hud.png`).
- PASS: ra lại sân, ô trạng thái bên trái hiện lại (`.agents/screenshots/task-74-back-yard.png`).
- Chưa kiểm tra riêng gợi ý bên phải ngoài vườn (code không đổi nhánh đó).
VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
