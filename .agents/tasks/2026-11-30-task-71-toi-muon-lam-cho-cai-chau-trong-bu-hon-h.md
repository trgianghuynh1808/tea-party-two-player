# Task: T71 · Tăng kích cỡ chậu và cây trong vườn

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Chậu trong ô vườn trông to hơn rõ rệt; cây lớn theo chậu và giữ tỷ lệ ở các giai đoạn.
- Đáy chậu vẫn đứng đúng chỗ, không che thông tin ô hoặc lấn sang ô bên cạnh.

## Ý tưởng
- Phóng đồng đều hình chậu và hình chậu có cây ngay trên bản đồ vườn.
- Giữ đáy chậu cố định; so chậu trống với chậu có cây cao để kiểm tra bố cục.

## Quyết định đã chốt
-

## Ngữ cảnh
- `client/src/scenes/FarmView.ts`: `createPlotView(i)` tạo một `plantImage` cho mỗi ô, origin `(0.5, 1)` và đáy ở `plotSpot(i).y + PLANT_BASE_Y` (`20`). Ô `160×110`, bước lưới `220×170`, thanh tiến độ ở `y + 30`.
- `renderPlot(i, plot, now)` tái dùng ảnh, đổi texture giữa chậu chung (`farmPotArtKey`) và ảnh ghép cây + chậu (`farmArtKey`). `sown` dùng chậu trống; cây cũ không có sprite dùng `plant` emoji tại `y - 2`. Ảnh PNG có vùng trong suốt và đã giữ tỷ lệ theo từng loài; thumbnail cửa hàng là DOM riêng.
- Verify: mẫu fixture ở `tests/farm.spec.ts` (`T65 T1`) dùng `emptyFarmSave(base)`, `writeShopSave`/`joinAsHost` từ `tests/helpers.ts`, rồi `enterFarm`: `window.__GAME__.send("debug_warp", tọa độ tâm FARM_ENTER_ZONE)` và `send("use_door")` với `DEBUG_WARP=1`. Cây `ripe` cần `phaseEndsAt` dương trong quá khứ để save nạp được.

## Plan
- [x] 1. [dễ] `client/src/scenes/FarmView.ts` → `createPlotView(i)`: áp một hệ số đồng đều khoảng `1.25` cho `plantImage` và emoji dự phòng, giữ gốc neo đáy và căn emoji theo cùng tỷ lệ tính từ đáy chậu. Dùng chung cho mọi cấp chậu và phase; không chỉnh PNG, thumbnail hay gameplay. Chạy `npm run typecheck` và `npx playwright test`; đối chiếu `README.md` và `AGENTS.md`, ghi kết quả kiểm tra tài liệu vào Trạng thái hiện tại.

- [x] 2. [dễ] `client/src/scenes/FarmView.ts` → Fix: cây cao (saguaro chín, phóng 1.25x) che nhãn trạng thái "Chín, sẵn sàng thu hoạch được" ở góc trên phải ô. Thêm `const PLANT_DEPTH = TAG_DEPTH - 0.5;` cạnh `TAG_DEPTH` (dòng ~23; soil dùng `SOIL_DEPTH` thấp hơn, kiểm tra `PLANT_DEPTH` vẫn cao hơn `SOIL_DEPTH`), rồi trong `createPlotView(i)` đổi `.setDepth(TAG_DEPTH)` của `plantImage` và `plant` (emoji) thành `.setDepth(PLANT_DEPTH)` để nhãn `tag/state/potTag/left` và thanh tiến độ vẽ trên cây. Chỉ chạy `npm run typecheck` (không chạy cả bộ e2e), tick bước, commit.

## Test cases
- T1 (Verify trực quan; không thêm spec): một phiên, user riêng, save theo mẫu trên với ô 0 chỉ có chậu I, ô 1 có chậu I và `saguaro-cactus` chín (`phaseEndsAt: base - 1000`). Vào vườn, so cùng góc nhìn với staging: cả hai sprite lớn hơn, không kéo méo, đáy chậu không dịch; cây cao không che nhãn, thanh tiến độ hoặc lấn ô kề. Lưu `.agents/screenshots/task-71-farm-pots.png` và ghi kết quả T1.

## Trạng thái hiện tại
- Đã triển khai bước 1: `FarmView.ts` thêm `PLANT_SCALE = 1.25`, `plantImage.setScale(PLANT_SCALE)` (origin `(0.5, 1)` giữ đáy chậu cố định); emoji dự phòng đặt lại theo `PLANT_EMOJI_Y` (cùng tỷ lệ tính từ đáy chậu) và `fontSize` nhân `PLANT_SCALE`. Không đổi PNG, thumbnail hay gameplay.
- `npm run typecheck`: PASS.
- Docs checked: no change needed (scale là chi tiết render trong `FarmView.ts`; README/AGENTS không mô tả kích thước hiển thị).
- Bước 2: thêm `const PLANT_DEPTH = TAG_DEPTH - 0.5;` (−940.5, vẫn cao hơn `SOIL_DEPTH` −960) và đổi `plantImage` + emoji `plant` trong `createPlotView(i)` sang `PLANT_DEPTH`, nên nhãn tag/state/potTag/left, thanh tiến độ (và pest) vẽ đè lên cây cao. Chỉ chạy `npm run typecheck` theo plan (không chạy e2e).
- Docs checked (bước 2): no change needed (chỉ đổi thứ tự vẽ nội bộ `FarmView.ts`).
- Lưu ý: `npx playwright test` có 3 test fail không liên quan `FarmView` (fishing T30 T1, fishing T50 T2, sit-chair T2); 2 test fishing PASS khi chạy lại, sit-chair T2 fail lại (flaky hai-context, không liên quan thay đổi chậu). Chi tiết ở "Test status".

## Test status
- Bước 2: `npm run typecheck` PASS (plan chỉ yêu cầu typecheck, không chạy e2e).
- Lần chạy e2e cuối (bước 1): `npx playwright test` (108 tests) → 105 passed, 3 failed; chạy lại riêng 3 test fail → 2 passed, 1 failed.
- Kết quả từng test:
  - T1: PASS (Verify trực quan)
- Fail chi tiết:
  - `tests/fishing.spec.ts:630` T30 T1: `reelPos` 0.246 không > 0.3 (timing reel); PASS khi chạy lại.
  - `tests/fishing.spec.ts:971` T50 T2: `#reel-hint` còn "Đang kéo cá!" thay vì "tuột" (timing reel); PASS khi chạy lại.
  - `tests/sit-chair.spec.ts:209` T2: guest không ngồi được sau khi host đứng lên (timing hai context); fail lại khi chạy riêng. Không liên quan `FarmView`.

## Verify
Vòng 1: ảnh `.agents/screenshots/task-71-farm-pots.png` — sprite lớn hơn, đáy chậu đúng chỗ, nhưng saguaro chín che nhãn trạng thái ô 2 → FAIL, thêm bước 2. Full e2e: 107 pass, 1 fail (`sit-chair.spec.ts:209` T2, không liên quan vườn). 
Vòng 2 (sau Fix): chụp lại `.agents/screenshots/task-71-farm-pots.png` (ô 1 chậu trống, ô 2 saguaro chín).
- T1: PASS — chậu và cây lớn hơn, đáy chậu đúng chỗ, nhãn "Chín, thu hoạch được", "Thu!" và thanh tiến độ giờ hiện rõ trên cây; không lấn ô kề.
- `npm run typecheck`: PASS. Đọc diff: chỉ đổi `FarmView.ts`, không có phát hiện chặn. Sit-chair T2 flaky không liên quan vườn.
VERIFY: PASS

## Đã thử mà không được
- Chạy lại riêng 3 test fail để kiểm tra flaky: 2 test fishing PASS; `sit-chair.spec.ts:209` T2 vẫn fail. Không sửa code/test vì ngoài phạm vi plan (chỉ đổi `FarmView.ts`) và lỗi không liên quan thay đổi chậu.

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
