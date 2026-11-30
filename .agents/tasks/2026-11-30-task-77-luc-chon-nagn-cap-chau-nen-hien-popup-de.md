# Task: T77 — Xem trước khi nâng cấp chậu

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Khi bấm **Nâng chậu**, mở popup hiển thị nguyên liệu cần, số tiền, tỉ lệ thành công và hai ảnh chậu trước → sau có nhãn cấp.
- Chỉ thử nâng cấp sau khi xác nhận; hủy không tiêu tài nguyên. Giữ nguyên luật nâng cấp và thông báo kết quả.

## Ý tưởng
- Tận dụng ảnh chậu dùng chung và công thức hiện có để xem trước đúng lượt nâng của ô đang chọn.
- Dùng hộp thoại có nút Hủy và Xác nhận; bấm Hủy có thể quay lại vườn ngay mà không mất gì.

## Quyết định đã chốt
-

## Ngữ cảnh
- `client/src/ui/FarmPanel.ts`: `constructor` gắn `#farm-upgrade` vào `wire` gửi ngay; `render()` chạy mỗi 300 ms, đọc `state.players.get(room.sessionId)`, `farm.plots[selectedPlot]` và gọi `updateActions(plot, host)`. `updateActions` đã dựng bảng tồn sâu từ `farm.pests`; `setArea()` và `destroy()` quản lý vòng đời panel. Kết quả server về `ServerEvents.InteractFailed` → `showMsg()` → `#farm-msg`.
- `shared/src/farm.ts`: `getFarmCrop(farmUpgradePestSpecies(plot.cropSpecies, pests))` cho `pestName` (ưu tiên sâu của cây đang trồng, sau đó loại đầu có trong kho); `farmPotUpgradeChance(toLevel)` trả 0,65 cho cấp II, 0,35 cho III. `server/src/shop/Farm.ts`, nhánh `upgrade_pot`, dùng đúng 1 sâu dù thành hay bại, ví không đổi: tiền nâng là **$0**, `FARM_POT_PRICE` chỉ dùng khi mua chậu.
- `client/src/scenes/farmArt.ts`: `farmPotArtUrl(level)` trả ảnh `assets/farm/aloe-pot-{terracotta|pink|cream}.png` cho I/II/III, dùng lại `ROMAN` trong `FarmPanel.ts`.
- `tests/farm.spec.ts` đã có T1 `one pot, two species` chạy qua nâng chậu ngay sau khi bắt sâu. `uniqueUser()` + `writeShopSave(user, { version: 1, money: 200, decorations: [] })` cấp tiền qua file save trước `joinAsHost(page, user)`; `enterFarm(page)` vào vườn. `snap(page)` đọc `window.__GAME__.state.farm` và player qua `state.players.get(room.sessionId)`; dùng `snap`, `countOf` sẵn có, không cần phiên hai hay API quản trị.

## Plan
- [x] 1. [vừa] `client/src/ui/FarmPanel.ts` → `constructor`, `updateActions`, `setArea`, `destroy`: thay click gửi ngay bằng dialog DOM có tiêu đề, ô đang chọn, ảnh cấp hiện tại → cấp kế, tên và số lượng sâu, “Tiền cần: $0”, % thành công và Hủy/Xác nhận. Dùng chung phép tính điều kiện/chi phí giữa nút và dialog; giữ nguyên nút bị vô hiệu với khách, ô không có chậu, cấp tối đa hoặc thiếu sâu. Giữ cố định ô và thông tin đã hiển thị; khi xác nhận, đọc lại trạng thái và không gửi nếu quyền, ô, cấp hoặc loại sâu đã báo thay đổi hay lượt nâng không còn hợp lệ. Đóng dialog trước khi gửi một `Messages.FarmAction` `{ action: "upgrade_pot", plot }`; Hủy/Esc, rời vườn và `destroy()` chỉ đóng. Dùng `client/src/style.css` cho bố cục dễ đọc ở kích thước nhỏ; giữ focus trong dialog và trả về nút mở khi còn khả dụng. Khi xong, ghi dòng `Selectors:` trong Trạng thái hiện tại cho dialog, nút Hủy, Xác nhận và hai ảnh.
- [x] 2. [vừa] `tests/farm.spec.ts` → T1 `one pot, two species`: đọc dòng `Selectors:` trong Trạng thái hiện tại rồi mở rộng đoạn nâng chậu theo T1 bên dưới; giữ các kiểm tra thu hoạch/bán/sau bán. Chạy `npm run typecheck` và `npx playwright test tests/farm.spec.ts -g "^T1: one pot, two species"`.
- [x] 3. [dễ] `README.md` → mục Vegetable garden, đoạn bắt sâu/nâng chậu: ghi thao tác xem trước rồi xác nhận, và nâng chậu không trừ tiền.

## Test cases
- [x] T1. Xem trước, hủy và xác nhận nâng chậu — kiểm tra thông tin và thời điểm tiêu sâu — tests/farm.spec.ts
  - Setup: Dùng fixture 1 host của T1 hiện có; tiếp tục tới lúc ô 1 có chậu I và kho vừa nhận đúng 1 sâu Echeveria. Chụp `snap(page)` trước lúc bấm.
  - Steps: Bấm `#farm-upgrade` → kiểm tra popup → bấm Hủy → mở lại → bấm Xác nhận → chờ kết quả trong `#farm-msg` và poll state.
  - Assert: Popup hiện 1 “Sâu sen đá Echeveria”, $0, 65%, ảnh `aloe-pot-terracotta.png` và `aloe-pot-pink.png` tải được, nhãn I → II. Mở và hủy không đổi cấp I, 1 sâu hay số dư; hủy đóng popup. Xác nhận đóng popup, báo “lên cấp” hoặc “thất bại”; kho về 0 sâu, số dư không đổi, cấp tương ứng II hoặc I theo thông báo.

## Trạng thái hiện tại

- Bước 1 xong: `#farm-upgrade` giờ mở popup xem trước thay vì gửi ngay. Nút và dialog dùng chung `upgradePlan()` (đúng 1 sâu theo `farmUpgradePestSpecies`, `farmPotUpgradeChance`, max cấp, host-only); dialog đóng băng ô + thông tin lúc mở; Xác nhận đóng popup, đọc lại state (quyền/ô/cấp/loại sâu/lượt nâng) rồi mới gửi `upgrade_pot`, lệch thì không gửi và báo qua `#farm-msg`; Hủy/Esc/rời vườn/`destroy()` chỉ đóng, trả focus về nút mở khi còn khả năng; Tab giữ focus vòng trong 2 nút. `npm run typecheck` PASS. Không chạy Playwright ở bước này (bước 1 không có lệnh test trong plan).
- Bước 2 xong: T1 trong `tests/farm.spec.ts` đã viết lại đoạn nâng chậu theo popup: chụp `snap` trước khi bấm, kiểm tra popup (Ô 1 · Chậu I, 1 Sâu sen đá Echeveria, Tiền cần: $0, Tỉ lệ thành công: 65%, nhãn I → II, ảnh `aloe-pot-terracotta.png`/`aloe-pot-pink.png` tải được), Hủy không đổi cấp/sâu/số dư và đóng popup, mở lại + Xác nhận đóng popup, chờ `#farm-msg` báo "lên cấp"/"thất bại", kho về 0 sâu, số dư không đổi, cấp II hoặc I khớp thông báo. Các kiểm tra thu hoạch/bán/sau bán giữ nguyên. `npm run typecheck` PASS; `npx playwright test tests/farm.spec.ts -g "T1: one pot, two species"` PASS (1 test, 28.0s).
- Selectors: #farm-upgrade-popup (dialog), #farm-upgrade-cancel (Hủy), #farm-upgrade-confirm (Xác nhận), #farm-upgrade-img-from / #farm-upgrade-img-to (hai ảnh chậu I→II, src `assets/farm/aloe-pot-*.png`), #farm-upgrade (nút mở), .farm-upgrade-cost (3 dòng nguyên liệu/tiền/tỉ lệ), .farm-upgrade-level (nhãn cấp I/II) — client/src/ui/FarmPanel.ts; CSS `.farm-upgrade-*` — client/src/style.css.
- Lưu ý: lệnh test ghi trong plan dùng `-g "^T1: one pot, two species"` nhưng Playwright so khớp trên cả chuỗi tiêu đề đầy đủ (có tiền tố project/file) nên `^` không khớp và báo "No tests found"; đã chạy `-g "T1: one pot, two species"` (cùng phạm vi, đúng 1 test) và PASS.
- Lưu ý: khi Xác nhận mà state đã đổi giữa lúc mở popup và bấm (quyền/ô/cấp/loài sâu hết hợp lệ), client không gửi lệnh và hiện "Tình trạng ô đã thay đổi, hãy mở lại để xem thông tin mới." trong `#farm-msg`.
- Bước 3 xong: mục Vegetable garden trong `README.md` (đoạn bắt sâu/nâng chậu) đã ghi thao tác xem trước rồi xác nhận (⬆️ nâng chậu mở popup ô đang chọn, ảnh chậu hiện tại → kế với nhãn cấp, nguyên liệu sâu, "Tiền cần: $0", tỉ lệ thành công; Hủy/Esc/rời vườn chỉ đóng) và nâng chậu không trừ tiền, chỉ tốn 1 sâu. `npm run typecheck` PASS; bước này không có lệnh test trong plan nên không chạy Playwright.
- Docs: AGENTS.md đã đối chiếu — mô tả FarmPanel trong Codebase Map vẫn đúng, không cần sửa; README đã cập nhật ở bước 3.

## Test status
- Lần chạy cuối: bước 3 `npm run typecheck` PASS (server + client); bước này không có lệnh test trong plan nên không chạy Playwright. Lần chạy Playwright gần nhất (bước 2): `npx playwright test tests/farm.spec.ts -g "T1: one pot, two species"` PASS (1 test, 28.0s).
- Kết quả từng test:
  - T1: PASS — popup đúng thông tin/ảnh/nhãn, Hủy không đổi state, Xác nhận báo kết quả, kho 0 sâu, số dư không đổi, cấp khớp thông báo.
- Lưu ý: `sit-chair.spec.ts` T2 và T60 T1 fail sẵn trên staging (không do T77).
- Fail chi tiết: không có; lệnh `-g` có `^` trong plan không khớp test nào nên đã chạy lại không có `^` (xem Lưu ý ở Trạng thái hiện tại).

## Verify
<!-- Light: xem popup nâng chậu thật trên trình duyệt (ảnh, nhãn cấp và các dòng chi phí/tỉ lệ), lưu .agents/screenshots/task-77-pot-upgrade-popup.png. Ghi kết quả cuối sau khi Verify. -->

- PASS: `npm run typecheck`.
- PASS: cả bộ e2e 106 pass; 2 fail (`sit-chair.spec.ts` T2 và T60 T1) cũng fail y hệt trên staging, không liên quan task.
- PASS: T1 (farm) — popup đúng ảnh chậu I → II, nhãn cấp, 1 Sâu sen đá Echeveria, $0, 65%, Hủy/Xác nhận. Ảnh: `.agents/screenshots/task-77-pot-upgrade-popup.png`.
- Review diff: không có lỗi chặn; docs (README) đã cập nhật.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa: 0
- Model dùng: opencode-go/glm-5.3
