# Task: T78 — Dời nhãn ra rìa ô đất và phóng to chậu, cây

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Đưa số ô, trạng thái/giá, tên chậu và chữ đếm ngược ra ngoài viền từng ô đất; không còn chữ đè lên mặt đất.
- Làm chậu và cây lớn hơn hiện tại, giữ tỉ lệ đồng nhất khi chuyển giai đoạn.

## Ý tưởng
- Gom thông tin vào một dải gọn sát mép dưới mỗi ô, để nhìn rõ nhãn thuộc ô nào.
- Tăng chung độ phóng của chậu và cây, giữ đáy chậu làm điểm neo.

## Quyết định đã chốt
-

## Ngữ cảnh
- `client/src/scenes/FarmView.ts`: `plotSpot(i)` đặt 6 ô `160×110` theo lưới `3×2`, bước ngang 220 px, bước dọc 170 px (khe 60 px). `createPlotView(i)` tạo các đối tượng canvas `tag`, `state`, `potTag`, `pest`, `barBg`, `bar`, `left`. `renderPlot(i, plot, now)` cập nhật nội dung/ẩn hiện và đặt lại tọa độ Y của `pest` khi lắc; đừng chỉ đổi tọa độ khởi tạo của dấu sâu.
- `plantImage` dùng chung cho chậu trống và sprite cây (`farmPotArtKey`/`farmArtKey`); hiện `PLANT_SCALE = 1.25`, `PLANT_BASE_Y = 20`, origin `(0.5, 1)`. Emoji cây cũ là hình thay thế, có vị trí `PLANT_EMOJI_Y` và cỡ chữ tính theo cùng scale.
- `tests/farm.spec.ts` → test `one pot, two species` có sẵn cách dựng phiên host riêng với `$200` và trình tự mua ô/chậu/hạt, sới, gieo, tưới. Khi Verify, vào `/?test=1` và dùng `window.__GAME__.send("debug_warp", { x, y })` với tâm `FARM_ENTER_ZONE` (`shared/src/world.ts`, cần `DEBUG_WARP=1`), rồi `send("use_door")`; `#farm-panel` hiện khi đã vào. Mua chậu/hạt ở tab Cửa hàng, chọn hạt và chăm cây ở tab Vườn.

## Plan
- [x] 1. [dễ] `client/src/scenes/FarmView.ts` → `FarmView.createPlotView`, `FarmView.renderPlot`, `PLANT_SCALE`: đặt số ô và trạng thái/giá trên hàng đầu sát dưới viền, tên chậu và dấu sâu ở hàng kế, thanh tiến độ và `left` trên hàng cuối (chừa chỗ riêng cho chữ bên cạnh thanh). Giữ cả dải trong bề ngang ô và khe dọc 60 px; cập nhật vị trí lắc của sâu và lấy cùng chiều rộng thanh mới để vẽ nền lẫn mức đầy. Giữ nguyên nội dung và điều kiện ẩn/hiện. Tăng scale chung từ `1.25` lên khoảng `1.5`, giữ neo đáy, dùng cùng scale cho emoji thay thế; kiểm tra tán rộng không đè ô bên cạnh hay nhãn hàng trên. Chạy `npm run typecheck` và `npx playwright test`.

## Test cases
- Bố cục là canvas: kiểm tra trực quan ở Verify, dùng bộ e2e hiện có để phát hiện hồi quy thao tác vườn.

## Trạng thái hiện tại
- Bước 1 xong: `FarmView` đặt toàn bộ nhãn vào dải 3 hàng ngay dưới viền dưới mỗi ô (hàng 1: "Ô N" + trạng thái/giá; hàng 2: tên chậu + dấu sâu; hàng 3: thanh tiến độ + đếm ngược). Thêm hằng `LABEL_ROW1/2/3_Y`, `BAR_W` (96 px, chừa chỗ cho chữ `left` bên phải), `BAR_X`. Vị trí lắc của sâu cập nhật theo `LABEL_ROW2_Y`. `PLANT_SCALE` 1.25 → 1.5, giữ neo đáy; emoji thay thế dùng cùng scale. Chậu/cây vẽ dưới depth của nhãn nên nhãn luôn đọc được nếu tán cây vươn lên.
- Lưu ý: Bộ e2e có 3 test fail không liên quan FarmView (fishing T27 hook mượt 6.71 > 6; mobile-build-ui T1 tràn 4 px; sit-chair T2 `deco_1` → `""`), nhiều khả năng flaky môi trường; các spec farm (T1/T2/T70/T76) đều PASS.
- Selectors: không có selector DOM mới (bố cục nằm trong canvas `client/src/scenes/FarmView.ts`).

## Test status
- Lần chạy cuối: `npx playwright test` → 106 passed, 2 failed (theo summary; results.json ghi thêm 1 fail mobile-build-ui) — không có fail nào thuộc farm.
- Kết quả từng test: farm T1 one pot/two species PASS, farm T2 guest shared pot PASS, farm T70 T1 PASS, farm T76 T1 PASS. Không thêm spec. Kiểm tra bố cục trực quan để ở Verify.
- Fail chi tiết: fishing T27 (biggest hook move 6.713 > 6), sit-chair T2 (expected `deco_1`, got `""`), mobile-build-ui T1 (overflow 4 px) — đều ngoài phạm vi FarmView.

## Verify
- Kiểm tra một phiên host: nhìn ô chưa mua, mua ô đầu và chậu rồi sới, gieo và tưới hạt Echeveria như luồng trong `tests/farm.spec.ts`. Xác nhận giá, tên chậu, trạng thái và đếm ngược nằm ngoài viền nhưng rõ thuộc ô nào, thanh và chữ không chồng nhau; chậu trống lớn hơn trước, cây mọc lên cùng tỉ lệ và đáy chậu không nhảy. Kiểm tra khoảng cách giữa hai hàng khi cây lớn; lưu `.agents/screenshots/task-78-farm-plot-layout.png` lúc cây đang lớn và còn ô chưa mua để thấy cả hai trạng thái.

- PASS: typecheck sạch; `npx playwright test` → 107 passed, 1 fail (sit-chair T2, ngoài FarmView, không liên quan).
- PASS: ảnh `.agents/screenshots/task-78-farm-plot-layout.png` (ô 1 đang lớn + 5 ô chưa mua): số ô/trạng thái/giá nằm dưới viền, tên chậu và thanh + đếm ngược ở hai hàng riêng, không chồng nhau; chậu lớn hơn, neo đáy ổn.
- Lưu ý: sit-chair T2 fail trong lần chạy cuối, không thuộc phạm vi task này.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
