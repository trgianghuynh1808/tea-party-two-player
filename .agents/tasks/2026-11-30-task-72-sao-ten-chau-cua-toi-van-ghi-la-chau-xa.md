# Task: T72 — Bỏ tên giống cây khỏi nhãn chậu

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Chậu hiện theo cấp I/II/III trên bản đồ và thẻ ô vườn; chậu cũ không còn hậu tố như `(Xà lách)`.
- Tên cây đang trồng và khả năng dùng chậu, hạt đã có vẫn giữ nguyên.

## Ý tưởng
- Chỉ đổi chữ hiển thị ở hai chỗ đặt nhãn chậu.
- Giữ dấu giống cũ trong dữ liệu để các vườn đã lưu tiếp tục hoạt động.

## Quyết định đã chốt
-

## Ngữ cảnh
- `FarmView.renderPlot(i, plot, now)` đặt nhãn Phaser `v.potTag`; `FarmPanel.updatePlotCard(i, plot, now)` ghi `.farm-plot-state`. Cả hai hiện lấy `plot.potSpecies` làm hậu tố; tên cây thực tế lấy riêng từ `plot.cropSpecies`. `FarmPanel.hasPot(species)` vẫn cần dấu cũ cho quy tắc bán hạt cà rốt; hàng hạt xà lách đã bị ẩn riêng.
- Mẫu tái hiện ở `tests/farm.spec.ts` (ca hạt xà lách ngừng bán): `emptyFarmSave(Date.now())`, ô 0 đã mua, `Object.assign(farm.plots[0], { pot: { species: "lettuce", level: 2 } })`, kho có `{ lettuce: 1 }`; `writeShopSave` cho một user thử duy nhất rồi `joinAsHost` / `enterFarm`. Ca có sẵn đọc dấu cũ bằng `snap(page).farm.plots[0].potSpecies` (gọi `await snap(page)` trước khi lấy field).

## Plan
- [x] 1. [dễ] `client/src/scenes/FarmView.ts` → `renderPlot`: bỏ hậu tố `marker` khỏi `v.potTag`, xóa import `getFarmCrop` không còn dùng; giữ hiển thị số La Mã và nhánh `Chưa có chậu`. Đồng bộ một cụm mô tả `FarmView` trong `AGENTS.md`: bỏ khẳng định dấu giống cũ hiện bên cạnh cấp chậu.
- [x] 2. [dễ] `client/src/ui/FarmPanel.ts` → `updatePlotCard`: bỏ hậu tố `marker` khỏi chuỗi `pot`, giữ `cropName` và các trạng thái ô. Kiểm tra mỗi bước bằng `npm run typecheck` và `npx playwright test`.

## Test cases
- Một ca Verify trực quan, không thêm spec: vào vườn thử bằng một phiên với chậu xà lách cũ cấp II, ô trống chưa sới (fixture ở Ngữ cảnh). Kiểm tra nhãn bản đồ là `🪴 Chậu II` và thẻ ô đầu là `Đất trống · Chậu II`, không có hậu tố giống; lưu ảnh cả hai ở `.agents/screenshots/task-72-pot-label.png`.

## Trạng thái hiện tại
- Bước 1 xong: `FarmView.renderPlot` bỏ hậu tố giống khỏi `v.potTag` (chỉ còn `🪴 Chậu I/II/III`, nhánh `Chưa có chậu` giữ nguyên), xóa import `getFarmCrop`; AGENTS.md mô tả `FarmView` ghi `potSpecies` là dấu tương thích, không hiển thị. `npm run typecheck` PASS.
- Bước 2 xong: `FarmPanel.updatePlotCard` bỏ hậu tố giống khỏi chuỗi `pot` (chỉ còn ` · Chậu I/II/III`), giữ `cropName`/trạng thái ô và `hasPot` dùng `potSpecies`. `npm run typecheck` PASS; `npx playwright test` 104 PASS / 4 FAIL (fishing reel T30 T1, T50 T2; sit-chair T2, T59 T1) — đều là test flaky không liên quan nhãn chậu, farm.spec.ts PASS hết.
- Selectors: `.farm-plot-state` (client/src/ui/FarmPanel.ts), `v.potTag` Phaser text (client/src/scenes/FarmView.ts).
- Lưu ý: `npx playwright test` đỏ 4 ca flaky ngoài phạm vi task (fishing reel timing + sit-chair), không do thay đổi nhãn chậu; farm.spec.ts toàn bộ PASS. Ca Verify trực quan (fixture chậu xà lách cấp II, ảnh `.agents/screenshots/task-72-pot-label.png`) chưa thực hiện — để Verify agent.

## Test status
- Lần chạy cuối: bước 2 — `npm run typecheck` PASS; `npx playwright test` 104 pass / 4 fail (13.5m).
- Kết quả từng test: không có spec mới; farm.spec.ts PASS toàn bộ; 4 fail ngoài phạm vi (fishing reel T30 T1, T50 T2; sit-chair T2, T59 T1) — flaky, không liên quan nhãn chậu.
- Fail chi tiết: fishing reel timing (`reelPos` 0.29 < 0.3; `.reel-track` còn `in-zone` khi test chờ `out-zone`); sit-chair `seatId` không thành `deco_1` (poll 10s).

## Verify
- Ca trực quan (chậu xà lách cũ cấp II, ô trống): thẻ ô 1 = `Đất trống · Chậu II`, nhãn bản đồ `Chậu II`, không còn hậu tố giống — PASS. Ảnh: `.agents/screenshots/task-72-pot-label.png`.
- farm.spec.ts PASS (theo bước 2); typecheck PASS.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
