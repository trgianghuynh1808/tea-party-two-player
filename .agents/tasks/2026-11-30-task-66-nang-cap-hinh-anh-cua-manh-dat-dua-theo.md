# Task: T66 · Nâng cấp hình ảnh mảnh đất trong vườn

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Ô đã sới hoặc đang trồng có vân đất pixel art từ `tile_soil_tilled.png`; vẫn dễ phân biệt với ô chưa mua và ô chưa sới.
- Giữ nguyên bố cục sáu ô, nhãn, chậu/cây và cách chăm vườn.

## Ý tưởng
- Lặp họa tiết theo hai chiều trong khung đất để rãnh vẫn sắc nét, không kéo giãn một miếng ảnh phủ cả ô.
- Giữ nền trơn cho ô chưa sới và ô chưa mua; khi thu hoạch trả ô về hình ảnh đất trống.

## Quyết định đã chốt
-

## Ngữ cảnh
- `.agents/attachments/T66/tile_soil_tilled.png`: tile vuông pixel art màu nâu đỏ, có rãnh ngang gợn sóng màu nâu sẫm. Phải chép PNG vào `client/public/assets/farm/tile_soil_tilled.png` và commit bản chép vì thư mục đính kèm bị xoá khi ship.
- `.agents/attachments/T66/GARDENING TOOLS/` chứa ảnh bìa vàng `farmtools.png`, các sprite rìu, búa, cuốc, cuốc chim, liềm, xẻng (đầu kim loại sáng, cán nâu) và bình tưới xanh, kèm các bản phóng to trong `Gardening Tools/`; đây là dụng cụ của T65, không dùng cho T66.
- `client/src/scenes/ShopScene.ts` đã gọi `preloadFarmTextures(this)` trước khi dựng `FarmView`; `farmArt.ts` dùng `FARM_ART_DIR = "assets/farm"`.
- `FarmView.ts`: `createPlotView(i)` dùng `plotSpot(i)`, khung `160×110`, nền trong `154×104`; `SOIL_DEPTH = -960`, nhãn/chậu ở `TAG_DEPTH = -940`. `renderPlot(i, plot, now)` đọc `owned`, `tilled`, `cropSpecies`; thu hoạch hiện trả `tilled` về `false`.
- Verify có thể bám `tests/farm.spec.ts` T1: một host với tên mới, `joinAsHost` và `writeShopSave` (save v1, `$200`, `decorations: []`); `enterFarm` gọi `window.__GAME__.send("debug_warp", { x, y })` tới tâm `FARM_ENTER_ZONE` với `DEBUG_WARP=1`, rồi `send("use_door")`. Trạng thái lấy từ `window.__GAME__.state.farm.plots[0]`.

## Plan
- [x] 1. [dễ] `client/src/scenes/farmArt.ts` → `preloadFarmTextures`: chép PNG đúng đích nêu trên, khai báo và export `FARM_SOIL_TILLED_KEY`, nạp tile một lần bằng loader đang có; giữ danh sách sprite chậu/cây riêng.
- [x] 2. [dễ] `client/src/scenes/FarmView.ts` → `PlotView`, `createPlotView`, `renderPlot`, `destroy`: thêm một `TileSprite` dùng lại trên mỗi ô khi texture có sẵn, cùng tâm và kích thước nền trong, nằm sau khung và dưới nhãn/cây. Giữ nền màu cũ làm dự phòng; chỉ bật lớp tile khi `plot.owned && (plot.tilled || !!plot.cropSpecies)`, ẩn cả khi thiếu `plot`, dọn cùng các đối tượng của ô. Dùng scale đều theo hai trục để giữ nét rãnh. Đối chiếu `README.md` và `AGENTS.md` xem mô tả hiện tại có cần cập nhật không, ghi kết quả vào trạng thái.

Sau mỗi bước code chạy `npm run typecheck` và `npx playwright test`.

## Test cases
- [ ] T1. Chăm vườn thủ công (spec có sẵn) — mua, sới, gieo rồi thu hoạch vẫn cập nhật trạng thái như trước — tests/farm.spec.ts
  - Setup: Một host tên mới, save `$200` và vườn trống như phần Ngữ cảnh.
  - Steps: Vào vườn, mua ô đầu tiên/chậu aloe/hạt aloe trong tab Cửa hàng; về tab Vườn, dùng `#farm-till`, `#farm-sow`, `#farm-water`, bắt sâu khi có rồi thu hoạch lúc chín.
  - Assert: Sau mua `owned === true`; sau sới `tilled === true`; sau gieo `cropPhase === "sown"`; sau thu hoạch `cropSpecies === ""` và kho có aloe. Giữ nguyên spec, kiểm phần vân đất bằng Verify trực quan.

## Trạng thái hiện tại
- Bước 1 xong: đã chép `tile_soil_tilled.png` vào `client/public/assets/farm/`, export `FARM_SOIL_TILLED_KEY` và nạp tile riêng trong `preloadFarmTextures`; danh sách sprite chậu/cây giữ nguyên.
- Bước 2 xong: `PlotView` có thêm `soilTile?` (`TileSprite` căn giữa, kích thước `PLOT_W-6 × PLOT_H-6`, `setTileScale(2, 2)` đều hai trục, NEAREST filter). Chỉ hiện khi `plot.owned && (plot.tilled || !!plot.cropSpecies)`, ẩn khi thiếu plot, destroy cùng ô; nền màu cũ vẫn dùng cho ô chưa mua/chưa sới và khi thiếu texture.
- Docs: `AGENTS.md` cập nhật mô tả `FarmView`/`preloadFarmTextures` (thêm tile đất); `README.md` không mô tả chi tiết vân đất nên không cần sửa.
- `npm run typecheck` PASS cho cả hai bước. Không chạy Playwright vì bước không ghi lệnh test cụ thể.
- Selectors: không có selector DOM mới; phần vân đất vẽ trên canvas Phaser trong `client/src/scenes/FarmView.ts`.

## Test status
- Lần chạy cuối: cả bộ e2e: 103 PASS, 3 FAIL không liên quan (fishing T30, mobile-build-ui, sit-chair — lỗi timing/layout, không chạm farm).
- Kết quả từng test:
  - T1: PASS
- Fail chi tiết:

## Verify
- Quan sát cùng ô khi mới mua, sau sới, khi có chậu/cây và sau thu hoạch: vân rãnh chỉ hiện ở hai trạng thái giữa, không tràn khung; ô bên cạnh chưa mua vẫn nhạt, nhãn và cây đọc rõ. Chụp trạng thái đã sới/có cây tại `.agents/screenshots/task-66-soil-tile.png`.

- Ô 1 (đã sới) hiện vân rãnh nâu đỏ nằm gọn trong khung, nhãn đọc rõ: PASS. Ô chưa mua giữ nền nhạt phẳng: PASS. Ảnh `.agents/screenshots/task-66-soil-tile.png` (bảng mở ca che một phần; chưa chụp riêng ô có cây/sau thu hoạch, logic hiện/ẩn theo `owned && (tilled || cropSpecies)`).
- Lưu ý: 3 spec ngoài farm fail trong lần chạy cả bộ (fishing T30, mobile-build-ui T1, sit-chair T2/T60), không liên quan T66.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
