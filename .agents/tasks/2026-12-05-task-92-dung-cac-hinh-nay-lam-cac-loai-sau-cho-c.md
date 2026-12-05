# Task: T92 · Dùng ảnh đính kèm làm các loài sâu cho cây

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Dùng đủ sáu mẫu côn trùng người dùng gửi để thay hình 🐛 đang đứng trên cây bị sâu trong nông trại.
- Giữ nguyên cách sâu xuất hiện, thao tác bắt sâu và vật phẩm nhận được.

## Ý tưởng
- Tách ảnh thành sáu sprite nền trong suốt để giữ nét pixel art khi thu nhỏ.
- Chọn hình cố định theo giống cây; các giống dư dùng chung hình, còn tên sâu và kho vẫn tách theo giống như hiện tại.

## Quyết định đã chốt
-

## Ngữ cảnh
- Ảnh nguồn `/home/administrator/Documents/projects/me/tea-party-two-player/.agents/attachments/T92/req-1.jpg` (390×240): bố cục 2 hàng × 3 cột, nét viền sẫm trên nền hồng rất nhạt. Từ trái sang phải: hàng trên là ong vàng có cánh sáng, ong sọc vàng nâu sẫm, côn trùng thân xanh lam cánh hồng; hàng dưới là bọ xanh lá, bướm hồng kem, bọ rùa đỏ đốm đen. Copy JPG vào `client/assets-src/farm-pests-sheet.jpg` trước khi cắt: bản đính kèm bị xoá khi ship.
- `shared/src/farm.ts`: `FARM_CROPS` có 10 giống hiện hành và `lettuce`/`carrot` legacy; kho sâu dùng `crop.id`, không dùng `pestId`. Client chọn art theo `plot.cropSpecies` và dùng `plot.pest` làm cờ hiển thị; không cần đổi shared/server. `FarmPanel.ts` dùng 🐛 cho nút/nhãn, không phải hình con sâu đứng trên cây.
- `client/src/scenes/ShopScene.ts#preload` đã gọi `preloadFarmTextures(this)`; trong `FarmView.ts`, `PlotView.pest` là Text tạo tại `createPlotView`, cập nhật tại `renderPlot(i, plot, now)` và được dọn bởi `destroy()`. `renderPlot` có nhánh đặt trên sprite lá hoặc trên emoji cây legacy.
- Test dùng `tests/helpers.ts` (`writeShopSave`, `joinAsHost`), không import TS server. `tests/farm.spec.ts` có `enterFarm(page)` gửi `debug_warp` đến tâm `FARM_ENTER_ZONE` rồi `use_door` qua `window.__GAME__.send`; kiểm tra state qua `snap(page).farm.plots` và `.farm.pests`.

## Plan
- [x] 1. [vừa] `client/assets-src/farm-pests-sheet.jpg` → lưu ảnh nguồn và tách sáu PNG RGBA sát viền vào `client/public/assets/farm/`: `pest-yellow-bee.png`, `pest-striped-wasp.png`, `pest-blue-fly.png`, `pest-green-beetle.png`, `pest-pink-butterfly.png`, `pest-red-ladybug.png` theo thứ tự mô tả trên. Xoá nền từ mép và trong các khe, giữ vùng cánh sáng và chân/râu mảnh; không để viền JPEG hồng. Kiểm tra cả sáu PNG trên nền tối và sáng; chạy `npm run typecheck`.
- [x] 2. [vừa] `client/src/scenes/farmArt.ts` → thêm `farmPestArtKey(species)` và nạp sáu key qua `preloadFarmTextures`. Gán theo thứ tự sáu hình: `aloe/saguaro-cactus`, `echeveria/bunny-ear-cactus`, `haworthia/christmas-cactus`, `jade-plant/lettuce`, `small-succulent/string-of-pearls`, `barrel-cactus/carrot`; giống lạ dùng bọ xanh. `client/src/scenes/FarmView.ts` → cập nhật `PlotView`, `createPlotView`, `renderPlot`, `destroy`: tái sử dụng một Image/ô, đổi texture theo giống, scale theo tỷ lệ gốc (cạnh dài khoảng 20–24 px), giữ độ sâu, vị trí trên lá, độ lắc và điều kiện ẩn hiện hiện tại; tránh hiện texture placeholder. Cập nhật đoạn gameplay nông trại trong `README.md` và mô tả `FarmView` trong `AGENTS.md` cho đúng. Chạy `npm run typecheck` và `npx playwright test tests/farm.spec.ts -g "^T1:"`.

## Test cases
- [x] T1. Bắt sâu trên Echeveria — hồi quy thao tác bắt và kho bằng spec có sẵn — tests/farm.spec.ts
  - Setup: Một host username duy nhất, `writeShopSave` với 200 tiền và vườn trống; dùng test T1 hiện hữu.
  - Steps: Vào vườn, mua ô/chậu/hạt Echeveria, sới/gieo/tưới, đợi `snap(page).farm.plots[0].pest === true`, rồi bắt sâu theo spec.
  - Assert: Trước trưởng thành không có sâu; sau bắt, `farm.plots[0].pest === false` và `farm.pests.echeveria === 1`.

## Trạng thái hiện tại
- Bước 1: đã lưu JPG nguồn và kiểm tra sáu PNG RGBA trên nền sáng/tối ở kích thước gốc và 22 px. Đã đối chiếu README.md và AGENTS.md; phần tích hợp và mô tả gameplay thuộc bước 2.
- Bước 2: đã tích hợp sprite vào canvas và cập nhật tài liệu trong working tree; chưa tick bước vì lệnh Playwright trong plan không chọn được T1.
Selectors: #game canvas (client/index.html, client/src/main.ts; sprite không có selector DOM riêng, vẽ trong client/src/scenes/FarmView.ts), #farm-catch (client/src/ui/FarmPanel.ts).
Lưu ý: Ảnh có sáu mẫu cho mười giống cây hiện hành, nên một số giống sẽ dùng chung hình dù vật phẩm trong kho vẫn riêng.
Lưu ý: Docs đã kiểm tra (README.md, AGENTS.md cập nhật). Ảnh verify chụp lúc popup "Sẵn sàng mở quán?" đang hiện nhưng sáu sâu vẫn thấy trên cây.

## Test status
- Tech Lead chạy lại với bộ lọc đúng (`-g "one pot, two species"`; `^T1:` không khớp vì tên đầy đủ có tiền tố project/file) và `npm run typecheck`.
- T1: PASS

## Verify
- Kiểm tra canvas bằng một host thử riêng: dùng `emptyFarmSave(now)` và `writeShopSave` như spec farm, đặt sáu ô đầu `owned/tilled: true`, `pot: { level: 1 }`, `crop: { species, phase: "mature", phaseEndsAt: now + 180000 }`, `pest: true`, theo thứ tự aloe, echeveria, haworthia, jade-plant, small-succulent, barrel-cactus; vào vườn theo `enterFarm`. Đối chiếu sáu hình trên cây, không có nền hồng/placeholder; lưu `.agents/screenshots/task-92-farm-pests.png`. Gửi `farm_action` với `{ action: "catch_pest", plot: 1 }`, kiểm hình biến mất trên ô 2 và còn ở ô bên cạnh.

## Verify kết quả
- Sáu sprite hiển thị trên cây trong canvas, không nền hồng/placeholder: PASS (`.agents/screenshots/task-92-farm-pests.png`).
- Bắt sâu ô 2 làm hình biến mất, ô khác giữ nguyên: PASS.
- T1 hồi quy bắt sâu/kho: PASS.
VERIFY: PASS

## Đã thử mà không được
- Lần chạy lại bước 2: plan vẫn yêu cầu `^T1:`. Hai cổng test đều trống trước khi chạy; báo cáo mới vẫn ghi `No tests found`, 0 test. Dừng ở bước 2, giữ nguyên spec và cấu hình Playwright.
- Đã chạy đúng lệnh Playwright của bước 2 và đọc `test-results/results.json`: `suites` rỗng. Đã đối chiếu `tests/farm.spec.ts`: T1 hiện có và kiểm tra bắt sâu Echeveria; Playwright 1.65.1 so khớp bộ lọc với tên đầy đủ gồm project và file trước tên test, nên `^T1:` không khớp. Không thể khắc phục bằng sửa phần tích hợp; không đổi lệnh hoặc spec ngoài plan.

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
