# Task: T67 — Bỏ hạt giống xà lách khỏi cửa hàng vườn

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Cửa hàng vườn không còn bán hạt hoặc nhận thuê mới người gieo xà lách, kể cả vườn cũ có chậu xà lách.
- Vườn cũ giữ nguyên tài sản và có thể dùng nốt hạt đã mua, chăm cây đang trồng, bán rau đã thu hoạch. Không đổi cà rốt hay xà lách trong bếp.

## Ý tưởng
- Dùng chung quy tắc ngừng bán xà lách để danh mục cửa hàng và kiểm tra phía server khớp nhau.
- Giữ ID xà lách cho dữ liệu cũ; dùng lại ca vườn offline để kiểm tra tương thích.

## Quyết định đã chốt
- Phản hồi T67: bỏ **hạt giống xà lách** vì không có hình.

## Ngữ cảnh
- `shared/src/farm.ts`: `canUseFarmShopCrop(crop, hasLegacyPot)` dùng cho cả mua hạt và thuê người gieo. `lettuce` và `carrot` đều `legacy`; không dùng cờ này để loại riêng xà lách. `getFarmCrop()` vẫn phải nhận ID cũ để `parseFarmSave()` trong `server/src/persistence/ShopStore.ts` giữ chậu/cây/kho/người làm.
- `FarmPanel` tạo hàng hạt và nút thuê trong `constructor`; `updateShop()` hiện có thể hiện lại hàng hạt legacy khi có marker hoặc tồn kho. `updateActions()` lấy lựa chọn gieo theo hạt tồn kho. Trên chậu chung, `potSpecies` là marker cũ, không quyết định hạt gieo.
- `tests/farm.spec.ts`: dùng `uniqueUser()`, `emptyFarmSave(base)`, `writeShopSave()`, `joinAsHost()` và `enterFarm()` (warp rồi qua cửa, cần `DEBUG_WARP=1` trong server test). `send(page, "farm_action", payload)` dùng `window.__GAME__.send`; `snap(page)` đọc `me.money`, `farm.seeds`, `farm.workers`, `farm.plots` và `farm.vegetables`; đọc số lượng với `countOf`. Chuẩn bị tiền qua save JSON, không cần API admin hay phiên thứ hai.

## Plan
- [x] 1. [khó] `shared/src/farm.ts` → thêm predicate `isFarmSeedRetired(crop)` chỉ đúng với `lettuce`; cập nhật `canUseFarmShopCrop` và chú thích, giữ catalog/lookup. `server/src/shop/Farm.ts` → `applyFarmAction`: dùng quy tắc chung cho `buy_seed` và `hire_worker` loại `sow`, trả lỗi chứa “ngừng bán” / “ngừng tuyển” tương ứng trước khi trừ tiền; giữ nguyên luật cà rốt và không đổi `sow`, `runWorker` hay luật lưu dữ liệu.
- [x] 2. [vừa] `client/src/ui/FarmPanel.ts` → `constructor` và `updateShop`: dùng predicate chung để bỏ hẳn hàng mua hạt và nút thuê người gieo xà lách, đồng bộ vòng lặp cập nhật với các hàng đã tạo để không truy cập node thiếu. Giữ nguyên selector hiện tại của các giống khác, ô chọn hạt đã có và nhà kho.
- [x] 3. [vừa] `tests/farm.spec.ts` → thêm T67 T1 và cập nhật ca `T3: workers and the bird ...` theo T2 bên dưới (giữ các kiểm tra offline hiện có). Chạy `npm run typecheck` và `npx playwright test tests/farm.spec.ts`.
- [x] 4. [dễ] `README.md` → mục Vegetable garden: sửa đoạn tương thích để phân biệt xà lách ngừng bán/ngừng tuyển mới với cà rốt vẫn theo luật marker, giữ mô tả dùng nốt hạt cũ. Đối chiếu `AGENTS.md` về danh mục và cách chọn hạt; ghi kết quả kiểm docs vào trạng thái. Chạy `npm run typecheck`.

## Test cases
- [x] T1. Cửa hàng vườn cũ ngừng cung ứng xà lách — UI và server từ chối giao dịch mới — tests/farm.spec.ts
  - Setup: 1 host duy nhất, save JSON có $200, ô 0 đã mua và có chậu cũ `{ species: "lettuce", level: 2 }`, `storage.seeds.lettuce = 1`, chưa có nhân viên.
  - Steps: Vào Vườn → `.farm-tab[data-tab="shop"]`, kiểm `.farm-buy-seeds[data-species="lettuce"]`, `.farm-hire[data-task="sow"][data-species="lettuce"]` và nút mua `aloe`. Gửi lần lượt `{ action: "buy_seed", species: "lettuce", count: 1 }` và `{ action: "hire_worker", task: "sow", species: "lettuce" }` qua `farm_action`, chờ `#farm-msg` sau từng lệnh.
  - Assert: Hai nút xà lách có count 0 dù có marker và hạt dư; nút mua `aloe` hiện và bật. Hai lỗi lần lượt chứa “ngừng bán” và “ngừng tuyển”; sau mỗi lệnh ví vẫn $200, kho còn 1 hạt xà lách, không có người gieo.
- [x] T2. Vườn cũ dùng nốt hạt xà lách — không mất thu hoạch hoặc nhân đôi khi mở lại — tests/farm.spec.ts
  - Setup: Tái sử dụng `offlineFarmSave(base)` của ca `T3: workers and the bird ...`: 1 host mới, $200, chậu xà lách cấp 2, 1 hạt, đủ 4 người làm và chim, mốc 2 phút trước.
  - Steps: Vào vườn, chờ xử lý offline, kiểm nhà kho qua `.farm-tab[data-tab="store"]`, đóng rồi mở lại cùng vườn theo ca cũ. Bỏ kỳ vọng hàng mua hạt xà lách còn mở ở ca này (T1 kiểm riêng).
  - Assert: Kho từ 1 hạt thành 0 hạt và đúng 1 rau xà lách, `.farm-sell[data-species="lettuce"]` bật; ví vẫn $200, chậu cấp 2 và người gieo giữ `lettuce`; mở lại vẫn đúng 1 rau, không thu hoạch lặp. Giữ các assert cũ về chim, sâu và save.

## Trạng thái hiện tại
Lưu ý: Plan ngừng cung ứng hạt xà lách mới; vườn cũ vẫn dùng hết hạt đã mua và còn thấy hình cũ cho cây trồng từ số hạt đó.

Bước 1 xong: `shared/src/farm.ts` thêm `isFarmSeedRetired(crop)` (đúng chỉ với `lettuce`, T67) và `canUseFarmShopCrop = !isFarmSeedRetired(crop) && (!crop.legacy || hasLegacyPot)`; chú thích `legacy`/`canUseFarmShopCrop`/`FarmPotSave.legacySeedSpecies` nêu rõ marker không cứu giống đã ngừng hẳn; catalog/lookup giữ nguyên. `server/src/shop/Farm.ts` `applyFarmAction`: `buy_seed` và `hire_worker` (sow) vẫn qua `canUseFarmShopCrop` — xà lách bị chặn trước khi trừ tiền với lỗi "Đã ngừng bán hạt Xà lách" / "Đã ngừng tuyển người gieo Xà lách", cà rốt giữ đúng thông điệp marker cũ ("chỉ bán/thuê khi vườn còn chậu"); `sow`, `runWorker`, luật lưu dữ liệu không đổi.
Lưu ý: Bước 1 không có lệnh test trong plan nên chưa chạy Playwright; vì `canUseFarmShopCrop` giờ trả false với xà lách, ca hiện có "T3: workers and the bird…" trong tests/farm.spec.ts (assert `.farm-buy-seeds[data-species="lettuce"]` visible+enabled) sẽ đỏ cho tới khi bước 3 cập nhật ca đó theo T2 — đúng như plan đã định (bước 2 còn bỏ hẳn hàng này khỏi panel).

Bước 2 xong: FarmPanel `constructor` — vòng tạo hàng hạt và vòng tạo nút thuê đều lọc bằng `isFarmSeedRetired` (xà lách không có node nào: không tạo `.farm-buy-seeds[data-species="lettuce"]`, không tạo `.farm-hire[data-task="sow"][data-species="lettuce"]`, dù vườn có marker hay hạt dư); `updateShop` — vòng cập nhật hàng hạt `continue` theo cùng predicate nên không chạm node thiếu; vòng nút thuê chạy trên `this.hireBtns` (chỉ chứa nút đã tạo) nên an toàn sẵn. Ô chọn hạt `#farm-seed-select` (gieo hạt tồn kho, gồm xà lách dư) và nhà kho giữ nguyên; cà rốt vẫn theo luật marker cũ (hàng ẩn khi hết marker + hết hạt, title "Giống cũ, chỉ bán/thuê khi vườn còn chậu").
Selectors: `.farm-buy-seeds[data-species="lettuce"]` và `.farm-hire[data-task="sow"][data-species="lettuce"]` giờ count 0 (không sinh ra nữa, client/src/ui/FarmPanel.ts); các selector khác giữ nguyên — `.farm-buy-seeds[data-species]` cho 11 giống còn lại (10 mới + cà rốt), `.farm-hire[data-task]` (sow: 11 giống), `#farm-seed-select`, `.farm-buy-pot[data-species]`, `.farm-store-row[data-kind][data-species]`, `.farm-sell[data-species]`, `#farm-msg` (client/src/ui/FarmPanel.ts).

Bước 3 xong: `tests/farm.spec.ts` thêm ca `T67 T1: a retired lettuce seed and sower are gone from the shop, and direct replies refuse them` — save $200, ô 0 mua sẵn với chậu cũ `{ species: "lettuce", level: 2 }`, `storage.seeds.lettuce = 1`, không nhân viên; kiểm hàng hạt/thuê xà lách count 0, hàng `aloe` hiện+bật; gửi `buy_seed` và `hire_worker` (sow) trực tiếp, chờ `#farm-msg` chứa “ngừng bán” / “ngừng tuyển” và sau mỗi lệnh ví vẫn $200, còn 1 hạt xà lách, 0 nhân viên. Ca `T3: workers and the bird ...` cập nhật theo T2: bỏ kỳ vọng hàng mua hạt xà lách còn mở (giờ count 0, thêm `.farm-hire[data-task="sow"][data-species="lettuce"]` count 0), giữ nguyên các assert offline về kho 1 rau/0 hạt, chậu cấp 2, người gieo `lettuce`, chim/sâu, save và mở lại không lặp thu hoạch. Comment đầu file mô tả lại T3 theo luật mới.
Lưu ý: Bước 3 chỉ sửa test; không đổi UI/giao diện nên không thêm selector mới.

Bước 4 xong: README mục Vegetable garden sửa đoạn crop cũ — xà lách và cà rốt vẫn ngừng bán chậu, nhưng xà lách bị ngừng bán hạt/thuê người gieo mới hẳn (kể cả có chậu marker); hạt xà lách dư trong kho chung vẫn gieo được từ ô chọn hạt; cà rốt giữ luật marker (hạt/người gieo còn bán khi vườn còn chậu mang marker), panel ẩn giống cũ khi hết marker lẫn tồn kho, cây cũ vẫn giữ emoji trên chậu chung. Docs checked: `AGENTS.md` vẫn đúng về danh mục (`FarmPanel` liệt kê hạt còn trong kho chung, cà rốt/xà lách cũ không có sprite nên giữ emoji) nên không cần sửa.

Lưu ý: 2 test `tests/sit-chair.spec.ts` (T2, T60 T1) đỏ sẵn trên staging, không do T67.

## Test status
- Lần chạy cuối: `npm run typecheck` — PASS (bước 4; plan chỉ yêu cầu typecheck). Playwright gần nhất: `npx playwright test tests/farm.spec.ts` — PASS (5/5, 54.2s; bước 3, không chạy lại vì bước 4 chỉ sửa README).
- Kết quả từng test:
  - T1: PASS (`T67 T1: a retired lettuce seed and sower are gone from the shop...`) — hai nút xà lách count 0 dù có marker + hạt dư, `aloe` hiện và bật; `buy_seed` báo “ngừng bán”, `hire_worker` báo “ngừng tuyển”; ví vẫn $200, kho còn 1 hạt, 0 người gieo sau mỗi lệnh.
  - T2: PASS (ca `T3: workers and the bird ...`) — kho 1 hạt → 0 hạt và đúng 1 rau xà lách, `.farm-sell[data-species="lettuce"]` bật; ví $200, chậu cấp 2, người gieo `lettuce`; mở lại vẫn 1 rau, không lặp thu hoạch; giữ assert chim/sâu/save.
- Fail chi tiết:

## Verify
- Toàn bộ e2e: 105 PASS, 2 FAIL (`tests/sit-chair.spec.ts` T2 và T60 T1) — cũng đỏ y hệt trên `staging`, không liên quan T67.
- T1: PASS — ảnh `.agents/screenshots/task-67-cua-hang-vuon.png`: tab Cửa hàng chỉ có hạt nha đam và các giống còn bán, không có hàng xà lách.
- T2: PASS (ca `T3: workers and the bird ...`).
- `npm run typecheck`: PASS.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
