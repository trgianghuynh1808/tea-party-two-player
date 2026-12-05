# Task: T104 — Gọn lại panel vườn: bỏ khu thao tác dưới ô đất, mua ô/chậu tự lần lượt

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Tab 🌱 Vườn không còn khu thao tác dưới các ô đất (sới / gieo + chọn hạt / tưới / bắt sâu / thu hoạch / nâng chậu) và không còn chọn ô: chỉ còn danh sách ô (chỉ xem), nhân viên, chim.
- Tab 🛒 Cửa hàng: "Mua ô đất" và "Mua chậu" chỉ là một nút bấm, tự mua ô/chậu kế tiếp theo thứ tự, không cần chọn ô; bỏ dòng "Ô đang chọn".
- Vẫn nâng chậu được (một nút trong Cửa hàng, tự chọn ô), các luật server giữ nguyên.

## Ý tưởng
- Chỉ sửa `FarmPanel.ts` (+ CSS): xoá `.farm-actions`, `seedSelect`, `selectedPlot`/`targetEl`; thẻ ô đất thành `div` chỉ hiển thị.
- Nút mua ô gửi `buy_plot` cho ô chưa mua đầu tiên, nút mua chậu gửi `buy_pot` cho ô đã mua mà chưa có chậu đầu tiên; nút "⬆️ Nâng chậu" chuyển sang mục "Đất & chậu" của Cửa hàng và nhắm ô có chậu chưa tối đa đầu tiên.
- Server/shared không đổi (`farm_action` vẫn nhận mọi action); nhân viên và chim lo phần chăm sóc. Test cũ bấm nút panel đổi sang `send(page, "farm_action", ...)`.

## Quyết định đã chốt
-

## Ngữ cảnh
- Chỉ sửa client; không đụng `shared/` hay `server/`. File chính: `client/src/ui/FarmPanel.ts` (888 dòng), CSS ở `client/src/style.css` (`.farm-target`, `.farm-plot`, `.farm-plot.selected`, `.farm-actions`, `.farm-actions select`, ~dòng 852-960). `client/index.html` chỉ có `<div id="farm-panel">`, không đổi.
- Trong `FarmPanel`: bỏ field/hàm `selectedPlot`, `targetEl`, `tillBtn`, `sowBtn`, `waterBtn`, `catchBtn`, `harvestBtn`, `seedSelect`, `seedPick`, `updateActions`, `updateSeedSelect`, và block `actions` trong constructor. GIỮ: `upgradeBtn` (id `farm-upgrade`), hộp `#farm-upgrade-popup`, `upgradePlan(plot, host)`, `openUpgradeDialog`, `confirmUpgrade` (đang dùng `this.selectedPlot`: đổi thành tính ô mục tiêu), `buyPlotBtn` (`#farm-buy-plot`), `buyPotBtn` (`#farm-buy-pot`), seeds / workers / birds, tab Nhà kho.
- Ô mục tiêu (viết thành các hàm nhỏ trong panel, tính từ `this.room.state.farm.plots`): mua ô = `plots.findIndex(p => !p.owned)`; mua chậu = `plots.findIndex(p => p.owned && (p.potLevel ?? 0) === 0)`; nâng chậu = `plots.findIndex(p => (p.potLevel ?? 0) > 0 && p.potLevel < FARM_POT_MAX_LEVEL)`. Wire dùng `{ action: "buy_plot", plot: nextPlot() }`; tính lúc bấm, không lưu lại.
- Nút mua ô: chữ `Mua Ô ${i+1} · $${FARM_PLOT_PRICES[i]}`; hết ô: disabled `✓ Đã mua đủ ${FARM_PLOT_COUNT} ô`. Nút mua chậu: `Mua chậu cho Ô ${i+1} · $${FARM_POT_PRICE}`; không còn ô cần chậu: disabled, title "Mua ô đất trước" (chưa có ô nào) hoặc "Mọi ô đã có chậu". Guest vẫn disabled (host-only), giữ title cũ. Nút upgrade nằm trong section "Đất & chậu", chữ `⬆️ Nâng chậu Ô n`, `upgradePlan` cho disabled + title như cũ; dialog `Ô n · Chậu X` dùng chỉ số ô mục tiêu lúc mở (snap đã lưu `plot`).
- Thẻ ô đất (`.farm-plot[data-plot]`): đổi `button` thành `div`, bỏ click, bỏ `selected`, bỏ `cursor: pointer`; `updatePlotCard` giữ nguyên chữ/thanh tiến độ. Cập nhật `noteEl` trong `render()`: khách không còn nút chăm cây (nhân viên + chim lo), chỉ cần câu ngắn đúng sự thật. Cập nhật comment đầu class cho khớp.
- Phần chữ trong tab Vườn: `h2 "Ô đất & cây"`, plots, `workerStatusEl`, `birdStatusEl` (giữ).
- `window.__GAME__` (test): `send(type, payload)`, `room.roomId`, `room.sessionId`; trong `tests/farm.spec.ts` đã có helper `snap(page)`, `send(page, "farm_action", {...})`, `enterFarm(page)`, `joinAsHost`, `joinAsGuest`, `roomIdOf`, `uniqueUser()`, `writeShopSave(user, { version: 1, money, decorations: [], farm })`, `emptyFarmSave(Date.now())` (plot: `farm.plots[0].owned = true; farm.plots[0].pot = { level: 1 }`; kho: `farm.storage.seeds/pests = { [aloe.id]: n }`). Phiên khách vào qua `/?test=1&room=<roomId>`. Playwright không import được module TS của server; test chỉ ghi file save.
- Test cũ trong `tests/farm.spec.ts` bấm nút panel đã bị xoá, cần chuyển sang `send(page, "farm_action", ...)` (server không đổi): "T1: one pot, two species" (~dòng 375-562: `#farm-till`, `#farm-seed-select`+`#farm-sow`, `#farm-water`, `#farm-catch`, `#farm-harvest`; `#farm-buy-plot`/`#farm-buy-pot` vẫn bấm được; `#farm-upgrade` đổi vì giờ ở tab Cửa hàng), "T2: guest sows" (~564, khách bấm `#farm-till/#farm-sow`), "T95 T1" (~651, chọn ô 2 rồi mua, `.farm-target`, đổi thành mua theo thứ tự), "T76 T1" (~786, dùng `#farm-seed-select option`: đổi sang kiểm tra `snap(page).farm.seeds` không còn lettuce), "T65 T1" (~1518, khách bấm till/sow/water: đổi sang `send`). Các test khác chỉ dùng `send` nên không đổi.
- Selectors mong đợi (ví dụ; test ĐỌC dòng "Selectors:" trong Trạng thái hiện tại sau bước 1): còn `#farm-buy-plot`, `#farm-buy-pot`, `#farm-upgrade`, `.farm-plot[data-plot]`, `#farm-worker-status`, `#farm-bird-status`, `.farm-tab[data-tab]`; mất `#farm-till/#farm-sow/#farm-water/#farm-catch/#farm-harvest/#farm-seed-select/.farm-target/.farm-actions`.

## Plan
- [x] 1. [vừa] `client/src/ui/FarmPanel.ts` (+ `client/src/style.css`) → bỏ khu thao tác và chọn ô khỏi tab Vườn; tab Cửa hàng: nút mua ô / mua chậu / nâng chậu tự nhắm ô kế tiếp (xem Ngữ cảnh); cập nhật note và comment class; dọn CSS không còn dùng (`.farm-target`, `.farm-actions`, `.farm-plot.selected`, cursor pointer). Chạy `npm run typecheck`. Ghi dòng `Selectors:` thật vào "Trạng thái hiện tại".
- [x] 2. [vừa] `tests/farm.spec.ts` → sửa các test cũ bị ảnh hưởng (T1 one pot two species, T2 guest sows, T95 T1, T76 T1, T65 T1) theo Ngữ cảnh; cập nhật comment đầu file nếu cần. Chạy từng test: `npx playwright test tests/farm.spec.ts -g "T1: one pot"`, `-g "T2: guest sows"`, `-g "T95 T1"`, `-g "T76 T1"`, `-g "T65 T1"`.
- [x] 3. [vừa] `tests/farm.spec.ts` → viết 2 test mới "T104 T1", "T104 T2" ở cuối file (Test cases bên dưới). Chạy `npx playwright test tests/farm.spec.ts -g "T104"`.
- [x] 4. [dễ] `README.md` + `AGENTS.md` → sửa mục Vegetable garden của README (bỏ "pick a plot, then the actions", seed picker "beside gieo hạt", "Both players may till, sow, water..." → nhân viên làm việc chăm cây, mua ô/chậu tự lần lượt, nâng chậu ở tab Cửa hàng); sửa mô tả `FarmPanel` trong AGENTS.md (Codebase Map: bỏ "plot picking, the seed picker `#farm-seed-select`", thêm nút mua ô/chậu/nâng chậu tự nhắm ô kế tiếp). Xoá câu không còn đúng thay vì thêm ghi chú.

## Test cases
- [x] T1. Mua ô và chậu tự lần lượt — host chỉ bấm nút, ô/chậu kế tiếp được mua; khách không mua được — tests/farm.spec.ts
  - Setup: host `writeShopSave` money 200 (farm trống), một khách vào phòng, cả hai `enterFarm`.
  - Steps: 1. host mở tab shop; 2. bấm `#farm-buy-plot` hai lần; 3. bấm `#farm-buy-pot`; 4. bấm `#farm-buy-pot` lần nữa; 5. khách mở tab shop.
  - Assert: sau (2) plots[0] và plots[1] owned, plots[2] chưa, tiền = 200 − 40 − 60 = 100; nút hiện `Mua Ô 3 · $90`; sau (3) plots[0].potLevel = 1, plots[1].potLevel = 0, tiền 80; sau (4) plots[1].potLevel = 1, tiền 60; không có `#farm-target` trong DOM; khách thấy `#farm-buy-plot` và `#farm-buy-pot` đều disabled.
- [x] T2. Tab Vườn gọn và nâng chậu tự nhắm ô — không còn nút thao tác, nâng chậu mở đúng ô — tests/farm.spec.ts
  - Setup: save host: `emptyFarmSave`, plots[0] owned pot level `FARM_POT_MAX_LEVEL`, plots[1] owned pot level 1, `storage.pests = { [aloe.id]: 1 }`; một phiên, `enterFarm`.
  - Steps: 1. ở tab Vườn đếm `#farm-till, #farm-sow, #farm-water, #farm-catch, #farm-harvest, #farm-seed-select, .farm-actions`; 2. bấm `.farm-plot[data-plot="1"]`; 3. mở tab shop, bấm `#farm-upgrade`.
  - Assert: (1) đếm = 0 và `.farm-plot` có 6 thẻ, `#farm-worker-status` và `#farm-bird-status` hiện; (2) không thẻ nào có class `selected`; (3) `#farm-upgrade-popup` hiện, chứa chữ `Ô 2 · Chậu I`; bấm `#farm-upgrade-cancel` thì popup ẩn và không có gì bị trừ (pest vẫn 1).

## Trạng thái hiện tại
- Bước 1 xong: `FarmPanel.ts` + `style.css`. Tab Vườn chỉ còn thẻ ô (div, chỉ xem), nhân viên, chim; mua ô / mua chậu / nâng chậu trong tab Cửa hàng tự nhắm ô kế tiếp (`nextPlotToBuy`, `nextPlotForPot`, `nextPlotToUpgrade`). `npm run typecheck` pass. Bước 1 không có lệnh test; test cũ trong `tests/farm.spec.ts` sẽ hỏng cho tới bước 2.
- Selectors: #farm-buy-plot, #farm-buy-pot, #farm-upgrade (nay nằm trong tab Cửa hàng), #farm-upgrade-popup, #farm-upgrade-cancel, #farm-upgrade-confirm, .farm-plot[data-plot] (div), #farm-worker-status, #farm-bird-status, .farm-tab[data-tab] (client/src/ui/FarmPanel.ts); đã mất #farm-till, #farm-sow, #farm-water, #farm-catch, #farm-harvest, #farm-seed-select, .farm-target, .farm-actions.
- Bước 4 xong: README (mục Vegetable garden, Mobile, Controls, Mục Play/Controls về vườn) và AGENTS (mô tả `FarmPanel` trong Codebase Map) đã bỏ plot picking, picker `#farm-seed-select`, nút thao tác; thêm nút mua ô/chậu/nâng chậu tự nhắm ô kế tiếp. Bước này không có lệnh test; chỉ `npm run typecheck` pass. Đã kiểm tra lại: không còn câu nào trong README/AGENTS nói chọn ô hay khách làm đất.
- Lưu ý: README dòng 225-227 (công cụ hiện trên người làm) giữ nguyên vì đúng với nhân viên/chim, không phải người chơi.
- Bước 3 xong: `tests/farm.spec.ts` có "T104 T1" (mua ô/chậu theo thứ tự bằng nút, khách bị disable) và "T104 T2" (tab Vườn không còn nút thao tác, nâng chậu mở Ô 2 và hủy không trừ gì). `npm run typecheck` pass, `-g "T104"` pass 2/2.
- Bước 2 xong: 5 test cũ đã chuyển sang `send(page, "farm_action", ...)` hoặc bấm nút shop (T1 nâng chậu mở tab Cửa hàng trước; T95 T1 đổi thành mua theo thứ tự, tiền $60 mua được ô 1 ($40) rồi ô 2 ($60) báo "Không đủ tiền"; T76 T1 đọc `snap.farm.seeds` thay cho picker). Tên T95 T1 đổi từ "selected plot" thành "next plot in order" vì không còn chọn ô. Cả 5 lệnh `-g` đều pass.
- Lưu ý: test T95 T1 đổi tên (bỏ chữ "selected plot") để khớp hành vi mới; `-g "T95 T1"` vẫn khớp.
- Lưu ý: nút "Mua Ô n" không bị disable khi thiếu tiền (giữ như cũ, server báo lỗi); nút mua chậu vẫn disable khi thiếu tiền. Docs (README/AGENTS) để bước 4.

## Test status
- Lần chạy cuối (bước 4, chỉ docs): `npm run typecheck` pass; không có lệnh Playwright cho bước này. Trước đó (bước 3): `-g "T104"` pass (2/2). Bước 2 (đã pass): `T1: one pot`, `T2: guest sows`, `T95 T1`, `T76 T1`, `T65 T1`.
- Kết quả từng test:
  - T1: PASS (tests/farm.spec.ts "T104 T1")
  - T2: PASS (tests/farm.spec.ts "T104 T2")
- Fail chi tiết:

## Verify
- T1 (nút mua ô/chậu theo thứ tự, khách bị disable): PASS (spec chạy lại, typecheck pass)
- T2 (tab Vườn chỉ xem, Nâng chậu ở Cửa hàng): PASS
- Ảnh: .agents/screenshots/task-104-garden-tab.png, .agents/screenshots/task-104-shop-tab.png (tab Vườn chỉ còn danh sách ô, nhân viên, chim)
VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
