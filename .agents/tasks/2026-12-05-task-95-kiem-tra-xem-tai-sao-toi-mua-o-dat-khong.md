# Task: T95 — Kiểm tra vì sao không mua được ô đất

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Kiểm tra luồng mua đất từ giao diện và xác định giao dịch bị chặn ở đâu, hoặc ghi rõ chưa tái hiện được lỗi đã báo.
- Ghi lại điều kiện mua đất và cách xử lý theo kết quả quan sát, không đổi luật mua đất trong lượt điều tra này.

## Ý tưởng
- Thử bằng tài khoản kiểm thử ở cả hai vai trò chủ vườn và khách; đối chiếu nút mua, thông báo, số dư và trạng thái ô đất.
- Truy ngược từ ô đang chọn qua yêu cầu gửi lên server đến trạng thái cập nhật để phân biệt thao tác bị từ chối đúng luật với lỗi game.

## Quyết định đã chốt
-

## Ngữ cảnh
- `client/src/ui/FarmPanel.ts`: constructor chọn ô qua `.farm-plot[data-plot="N"]` trong tab `garden` (N bắt đầu từ 0); tab `shop` giữ `selectedPlot`. `updateShop(plot, host, money)` cập nhật `.farm-target` và `#farm-buy-plot`: khóa cho khách/ô đã mua, nhưng vẫn cho chủ vườn bấm khi thiếu tiền. `wire()` gửi `farm_action` với `{ action: "buy_plot", plot: selectedPlot }`; `InteractFailed` hiện ở `#farm-msg` khi đang trong vườn.
- `server/src/rooms/BobaShopRoom.ts` → `handleFarmAction`: bỏ qua nếu người gửi chưa ở `farm`; parse payload rồi so `sessionNames` với `hostKey`. `server/src/shop/Farm.ts` → `applyFarmAction` kiểm tra quyền chủ, ô hợp lệ, sở hữu, tiền; `FARM_PLOT_PRICES` trong `shared/src/farm.ts` là `[40, 60, 90, 130, 180, 250]`. Khi thành công, `server/src/shop/SharedShop.ts` → `runFarmAction` phát cập nhật ví, vườn và lên lịch lưu.
- `tests/farm.spec.ts`: dùng `uniqueUser`, `joinAsHost`, `joinAsGuest(page, await roomIdOf(host), user)`, `enterFarm`, `send` và `snap`. Guest vào `/?test=1&room=<roomId>`; hook dùng `window.__GAME__.room.roomId`, `room.sessionId`, `state.players.get(sessionId)`, `state.farm.plots`, `send(type, payload)`. `enterFarm` dùng `DEBUG_WARP=1` và `use_door`. Cấp tiền trước khi join bằng `writeShopSave` từ `tests/helpers.ts` (JSON cục bộ, không import server TS hay dùng dữ liệu thật).

## Plan
- [x] 1. [vừa] `tests/farm.spec.ts` → thêm test độc lập `T95 T1` ngay sau T2 theo kịch bản bên dưới. Chạy `npm run typecheck` và `npx playwright test tests/farm.spec.ts -g "T95 T1"`; nếu fail đọc `test-results/results.json` trước, giữ nguyên kỳ vọng nghiệp vụ.
- [x] 2. [vừa] `.agents/tasks/2026-12-05-task-95-kiem-tra-xem-tai-sao-toi-mua-o-dat-khong.md` → đối chiếu kết quả với `FarmPanel.updateShop`, `BobaShopRoom.handleFarmAction`, `SharedShop.runFarmAction` và `Farm.applyFarmAction`. Ghi vào Trạng thái hiện tại: vai trò, ô, giá, số dư, thông báo thực tế, trạng thái ô/tiền sau thao tác và điều kiện gây chặn nếu có. Nếu tái hiện lỗi, chỉ rõ hàm/nhánh gây lỗi và đề xuất sửa; nếu không tái hiện, không quy nguyên nhân cho phiên của bạn. Verify chạy `npx playwright test tests/farm.spec.ts -g "T95 T1"`; mở Cửa hàng bằng tài khoản thử, chụp trạng thái minh họa tại `.agents/screenshots/task-95-mua-dat.png` và ghi kết quả thực tế vào Verify.

## Test cases
- [x] T1. T95 T1 — Mua đúng ô khi đủ tiền; khách và chủ thiếu tiền không mua được — tests/farm.spec.ts
  - Setup: hai username mới trong hai browser context, ví chủ $60, ví khách $200 (`writeShopSave` với `{ version: 1, money, decorations: [] }`, chưa có vườn); cùng vào một phòng và gọi `enterFarm` trên cả hai trang.
  - Steps: Khách mở `.farm-tab[data-tab="shop"]`, kiểm tra nút bị khóa rồi gửi `send(guest, "farm_action", { action: "buy_plot", plot: 0 })`. Chủ chọn `.farm-plot[data-plot="1"]` trong tab Vườn, mở tab Cửa hàng, kiểm tra `.farm-target` là Ô 2 và bấm `#farm-buy-plot`. Chủ quay lại Vườn chọn `.farm-plot[data-plot="0"]`, mở Cửa hàng rồi bấm mua Ô 1.
  - Assert: Sau lần khách thử, `#farm-msg` của khách chứa `chủ vườn`, hai ví vẫn $60/$200, Ô 1 chưa mua. Sau khi chủ mua Ô 2, poll `snap` ở cả hai phiên: chỉ Ô 2 `owned`, ví chủ $0 và ví khách vẫn $200; nút mua Ô 2 chuyển sang trạng thái đã mua. Lần mua Ô 1 bị từ chối với `Không đủ tiền` trong `#farm-msg`; ví chủ vẫn $0 và Ô 1 vẫn chưa mua.

## Trạng thái hiện tại
Lưu ý: Chưa có ảnh hay thông tin về vai trò, ô đất và số dư trong phiên được báo; kết quả tài khoản thử chỉ xác nhận các tình huống đã kiểm tra.
Lưu ý: Ảnh chỉ minh họa lần chủ vườn thiếu tiền. `playwright-cli` không tìm thấy Chrome hệ thống nên ảnh được chụp bằng Chromium của Playwright trên phiên thử riêng.
- Bước 1 hoàn tất: đã thêm test độc lập `T95 T1` ngay sau T2; docs checked, no change needed.
- Bước 2 hoàn tất: chưa tái hiện được lỗi đã báo. `T95 T1` xác nhận ba tình huống:
  - Khách thử mua Ô 1 ($40) khi ví có $200: nút bị khóa; yêu cầu gửi trực tiếp bị từ chối với thông báo chứa `chủ vườn` (`Chỉ chủ vườn mới được làm việc này` theo mã nguồn). Ô 1 chưa mua; ví chủ/khách vẫn $60/$200.
  - Chủ chọn Ô 2 ($60) khi ví có đúng $60: mua thành công, nút bị khóa và đổi thành `Ô 2 đã thuộc về vườn`. Cả hai phiên thấy Ô 2 đã mua, Ô 1 chưa mua; ví chủ còn $0, ví khách vẫn $200.
  - Chủ thử mua Ô 1 ($40) khi ví còn $0: nút vẫn bấm được, hiện `Không đủ tiền`. Ô 1 vẫn chưa mua, Ô 2 vẫn thuộc vườn và ví chủ vẫn $0.
- Đối chiếu: `FarmPanel.updateShop` hiển thị ô đã chọn khi chuyển sang Cửa hàng, khóa nút cho khách hoặc ô đã mua và chỉ gợi ý thiếu tiền qua tooltip. `BobaShopRoom.handleFarmAction` bỏ qua yêu cầu ngoài vườn, phân tích payload, xác định chủ từ phiên và chuyển lý do từ chối về giao diện. `Farm.applyFarmAction` kiểm tra quyền chủ, ô/giá hợp lệ, ô chưa mua và số dư đủ trước khi đánh dấu sở hữu. `SharedShop.runFarmAction` chỉ cập nhật ví, phát trạng thái giao dịch và lên lịch lưu khi giao dịch thành công.
- Nếu còn gặp lỗi, ghi lại vai trò trong phòng, ô đang chọn, giá, số dư và thông báo ngay sau khi bấm để đối chiếu với các điều kiện trên.

## Test status
- Lần chạy cuối: 2026-12-05 (bước 2) — `npm run typecheck` PASS; `npx playwright test tests/farm.spec.ts -g "T95 T1"` PASS (1 passed).
- Kết quả từng test:
  - T1: PASS
- Fail chi tiết: Lần đầu sai kỳ vọng text của `.farm-target` (`Ô 2` thay vì chuỗi hiển thị có nhãn `Ô đang chọn: Ô 2`); đã đọc `test-results/results.json`, đổi assertion sang chứa `Ô 2`, lần chạy sau PASS.

## Verify
- `T95 T1` PASS trên Chromium với hai tài khoản thử; các kết quả khớp với ba trường hợp ở trên.
- [Ảnh Cửa hàng](../screenshots/task-95-mua-dat.png): chủ vườn đã mua Ô 2, ví còn $0; Cửa hàng đang chọn Ô 1, nút hiện `Mua Ô 1 · $40` và thông báo sau khi bấm là `Không đủ tiền`.
VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa: 1
- Model dùng: gpt-5.6-sol
