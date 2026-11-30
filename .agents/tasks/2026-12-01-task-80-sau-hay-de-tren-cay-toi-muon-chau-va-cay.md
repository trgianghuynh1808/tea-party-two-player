# Task: T80 — Đặt sâu trên cây, phóng to và hạ chậu/cây

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Chậu và cây trong vườn lớn hơn một chút và nằm thấp hơn trong ô để chừa khoảng phía trên cho tán cây.
- Dấu 🐛 nằm trên phần thân/lá của cây bị sâu, không còn ở hàng tên chậu.

## Ý tưởng
- Tăng nhẹ cùng một tỉ lệ cho chậu trống và cây, rồi hạ điểm neo đáy chậu; giữ nguyên dải nhãn dưới ô.
- Neo dấu sâu theo phần cây đang vẽ, giữ chuyển động nhẹ để dễ nhận ra.

## Quyết định đã chốt
-

## Ngữ cảnh
- `client/src/scenes/FarmView.ts`: `createPlotView(i)` tạo `plantImage` dùng chung cho chậu/cây, origin `(0.5, 1)`, `PLANT_SCALE = 1.5`, `PLANT_BASE_Y = 20`. `PLANT_EMOJI_Y` là tâm hình thay thế của cây cũ. Viền dưới ô ở `at.y + 55`; dải nhãn bắt đầu ở `at.y + 64`.
- `renderPlot(i, plot, now)` biết `hasCropArt`, đặt texture trước khi cập nhật sâu. `v.pest` hiện neo phải cạnh tên chậu; Y bị đặt lại mỗi frame theo `LABEL_ROW2_Y`. PNG cây có phần trong suốt nên mép trên texture không phải ngọn cây; nhìn phần có hình khi chọn offset.
- Dùng luồng T1 `one pot, two species` trong `tests/farm.spec.ts` để tái hiện: một host riêng, save `$200` qua `writeShopSave`, mua ô 1/chậu I/hạt Echeveria, sới → gieo → tưới. `enterFarm` dùng `window.__GAME__.send("debug_warp", { x, y })` tới tâm `FARM_ENTER_ZONE`, rồi `send("use_door")`; `#farm-panel` xuất hiện. `snap(page).farm.plots[0]` lần lượt có `cropPhase === "mature"`, `pest === true`; bấm `#farm-catch` thì `pest === false`.

## Plan
- [x] 1. [dễ] `client/src/scenes/FarmView.ts` → `PLANT_SCALE`, `PLANT_BASE_Y`, `PLANT_EMOJI_Y`, `createPlotView`, `renderPlot`: thử scale `1.65` và đáy `+32` tính từ tâm ô, tinh chỉnh nếu cần để đáy thấp hơn nhưng không chạm viền và tán không đè ô/nhãn khác. Dùng cùng neo và scale cho chậu trống, sprite các giai đoạn và emoji thay thế. Đổi 🐛 sang origin giữa; đặt vị trí theo phần thân/lá của sprite sau khi chọn texture hoặc theo tâm `v.plant` khi dùng emoji, với biên độ lắc nhỏ để vẫn nằm trên cây. Vẽ sâu trên cây nhưng dưới người chơi, chỉ hiện khi có cây đang vẽ và `plot.pest`; giữ nguyên nhãn, thao tác và trạng thái game. Chạy `npm run typecheck` và `npx playwright test`.

## Test cases
- Không thêm spec cho bố cục canvas; dùng suite hiện có để kiểm tra hồi quy và kiểm tra bố cục bằng mắt ở Verify.

## Trạng thái hiện tại
- Bước 1 xong: `PLANT_SCALE` 1.5 → 1.65, đáy chậu `PLANT_BASE_Y` 20 → 32 (tính từ tâm ô), dùng chung cho chậu trống, mọi pha sprite và emoji thay thế; `PLANT_EMOJI_Y` tự tính lại theo công thức cũ.
- 🐛 đổi sang origin giữa (`0.5, 0.5`), chỉ hiện khi `plot.pest` và đang vẽ cây (`growing`); đặt theo thân/lá sprite (giữa chiều cao hiển thị, lệch phải 12% chiều rộng) hoặc theo tâm emoji, lắc ngang ±2px, depth `TAG_DEPTH` (trên cây, dưới người chơi). Nhãn/thanh tiến trình/thao tác giữ nguyên.
- Docs checked: no change needed (chỉ đổi hằng số bố cục canvas, không đổi protocol/control/gameplay).
- Selectors: không thêm selector DOM; chỉ đổi vị trí/scale sprite canvas trong `client/src/scenes/FarmView.ts`.
- Lưu ý: `npx playwright test` chạy 108 test, 106 pass, 2 fail ở `tests/sit-chair.spec.ts` (T2 và T60) do test hẹn giờ/teleport, không liên quan `FarmView`; lần chạy trước fail ở các test fishing/mobile khác nên là flaky. Chưa kiểm tra bố cục bằng mắt (để Verify theo Test cases).

## Test status
- Lần chạy cuối: `npm run typecheck` PASS; `npx playwright test` 106/108 PASS (11.9m)
- Kết quả từng test: không có test mới cho bố cục canvas (theo Test cases)
- Fail chi tiết: `tests/sit-chair.spec.ts:209` T2 — guest không ngồi được ghế (`seatId` vẫn rỗng, timeout 10s); `tests/sit-chair.spec.ts:292` T60 T1 — `warpNextToSeat` không đổi được `direction` sang "up" (timeout 10s). Cả hai fail ngoài phạm vi thay đổi FarmView và flaky giữa hai lần chạy.

## Verify
- Theo luồng T1 ở Ngữ cảnh: nhìn chậu trống trước khi gieo, rồi cây trưởng thành lúc có sâu; xác nhận chậu/cây to và thấp hơn, đáy không nhảy theo pha, không đè viền/nhãn, 🐛 nằm trên thân/lá và biến mất sau khi bắt. Lưu `.agents/screenshots/task-80-farm-pest-on-plant.png` trước khi bắt sâu.

- PASS: chậu/cây to hơn và thấp hơn, 🐛 nằm trên thân cây trưởng thành (`.agents/screenshots/task-80-farm-pest-on-plant.png`; popup "Sẵn sàng mở quán?" che một phần canvas nhưng ô 1 vẫn thấy rõ). `tests/farm.spec.ts` 6/6 PASS; typecheck PASS.
- `tests/sit-chair.spec.ts` fail lẻ T2/T60 là flaky, cũng fail trên staging (T60), không liên quan FarmView.
Lưu ý: ảnh Verify bị popup ca làm việc che bớt; sit-chair T60 flaky sẵn trên staging.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
