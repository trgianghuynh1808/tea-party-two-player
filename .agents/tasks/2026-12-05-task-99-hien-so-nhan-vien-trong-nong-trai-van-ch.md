# Task: T99 — Thêm 2 nhân viên thêm để nông trại 6 ô tự chạy được

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Chủ vườn thuê thêm được tối đa 4 nhân viên thêm (hiện 2), tức tối đa 8 nhân viên, đủ để 6 ô tự chạy trọn chu trình sới → gieo → tưới → thu hoạch.
- Vẫn có cảm giác nhân viên bận rộn: không giảm thời gian chuyến đi, không giảm giá, không tự thuê, chủ vườn tự chọn việc cho từng người thêm.

## Ý tưởng
- Chỉ nâng `FARM_WORKER_EXTRA_MAX` từ 2 lên 4 (giá $150 mỗi người như cũ); người thêm thứ 3 và 4 lặp lại nhân vật hướng dương, nấm theo thứ tự.
- Số liệu mô phỏng 10 phút (6 ô, chậu cấp 1, hạt dồi dào): 4, 6 hoặc 7 nhân viên đều chỉ ra ~47 rau vì việc chỉ có 1 người là nút cổ chai; 8 nhân viên (mỗi việc 2 người) ra ~72 rau (chậu cấp 3: ~96) và nhân viên vẫn đi làm ~60-80% thời gian. Vì vậy giới hạn 4 là mức vừa đủ, không dư.
- UI, `parseFarmSave`, `pickWorkerPlot` đã dùng hằng số hoặc đã tổng quát, nên gần như không phải sửa client.

## Quyết định đã chốt
- Giới hạn vẫn tính cho cả vườn (không phải mỗi việc): `FARM_WORKER_EXTRA_MAX = 4`.
- Không đổi `FARM_WORKER_HIRE_PRICE`, các thời gian chuyến đi, hay thứ tự ưu tiên ô.

## Ngữ cảnh
- `shared/src/farm.ts`: `FARM_WORKER_EXTRA_MAX = 2`, `FARM_WORKER_EXTRA_APPEARANCES = ["sunflower", "mushroom"]`, `farmExtraWorkerCount(workers)`. Chỉ có 2 nhân vật nhân viên nên người thêm thứ 3, 4 phải lặp lại.
- `server/src/shop/Farm.ts` → `applyFarmAction` case `"hire_worker"`: hiện `appearance: FARM_WORKER_EXTRA_APPEARANCES[extraCount]` (sẽ ra `undefined` khi `extraCount >= 2`, phải dùng `% length`) và thông báo cứng `"Đã đủ 2 nhân viên thêm"` (đổi thành dùng `FARM_WORKER_EXTRA_MAX`).
- `server/src/persistence/ShopStore.ts` → `parseFarmSave` đã dùng `FARM_WORKER_EXTRA_MAX` để cắt phần dư: không cần sửa. `client/src/ui/FarmPanel.ts` đã dùng hằng số cho tiêu đề `Nhân viên thêm n/MAX`, chữ nút và trạng thái disabled: không cần sửa.
- `tests/farm.spec.ts`: T97 T1 (dòng ~1325) và T97 T2 (~1386). Helpers: `snap(page)` (đọc `farm.workers`, `me.money`), `send(page, "farm_action", {...})`, `enterFarm`, `emptyFarmSave(base)`, `uniqueUser()`, `writeShopSave(user, { version: 1, money, decorations: [], farm })`, `joinAsHost`. Test T97 T1 hiện cứng `"Đã đủ 2 nhân viên thêm"`, `workers.length 4` và nút disabled sau 2 người thêm, phải viết lại theo mức 4. Selectors: `#farm-extra-task`, `#farm-hire-extra`, `h3` "Nhân viên thêm n/MAX". Playwright không import TS của server; `FARM_WORKER_EXTRA_MAX` import từ `@boba/shared` như đang làm.
- Tiền cho host: ghi `money` vào save JSON (T97 T1 dùng 1000; cần 8 × 150 = 1200 nên đặt `money: 2000`).

## Plan
- [x] 1. [khó] `shared/src/farm.ts` → đặt `FARM_WORKER_EXTRA_MAX = 4`, sửa comment của hằng số và của `FARM_WORKER_EXTRA_APPEARANCES` (lặp lại hướng dương, nấm theo thứ tự thuê); thêm `farmExtraAppearance(extraIndex: number): FarmWorkerAppearance` trả `FARM_WORKER_EXTRA_APPEARANCES[extraIndex % length]`. `server/src/shop/Farm.ts` → `applyFarmAction` case `hire_worker`: dùng `farmExtraAppearance(extraCount)` và thông báo lỗi `` `Đã đủ ${FARM_WORKER_EXTRA_MAX} nhân viên thêm` ``. Chạy `npm run typecheck`.
- [x] 2. [vừa] `tests/farm.spec.ts` → viết lại T97 T1 và sửa T97 T2 theo "Test cases" bên dưới (cập nhật chuỗi lỗi, tiền, số lượng). Chạy `npx playwright test tests/farm.spec.ts -g "T97 T1"`, rồi `-g "T97 T2"`, rồi `-g "T70 T1"`.
- [x] 3. [dễ] `README.md` (mục Nhân viên, dòng "Nhân viên thêm n/2", "at most 2 extras", câu về nhân vật) và `AGENTS.md` (dòng Garden rules: `FARM_WORKER_EXTRA_MAX = 2` → 4, nhân vật lặp lại theo thứ tự, `farmExtraAppearance`). Sửa mọi chỗ còn ghi 2 người thêm.

## Test cases
- [x] T1. Thuê thêm tối đa 4 người, nhân vật theo thứ tự lặp, người thứ 5 bị từ chối — giới hạn mới, giá, nhân vật, UI — tests/farm.spec.ts
  - Setup: user mới là host, 1 phiên; save `money: 2000`, 2 ô owned và tilled trong `emptyFarmSave`, không nhân viên.
  - Steps: 1. `joinAsHost`, `enterFarm`, mở tab shop · 2. `send hire_worker till` (người chính) · 3. chọn `till` trong `#farm-extra-task`, bấm `#farm-hire-extra` · 4. `send hire_worker water`, rồi chọn `water` và bấm `#farm-hire-extra` · 5. bấm `#farm-hire-extra` thêm hai lần nữa (till rồi water, đổi lựa chọn trước mỗi lần) · 6. `send hire_worker till` lần nữa.
  - Assert: sau mỗi lần thuê thêm tiêu đề `Nhân viên thêm k/4`, tiền giảm đúng 150 mỗi người; `appearance` của 4 người thêm theo thứ tự `sunflower`, `mushroom`, `sunflower`, `mushroom`; sau người thêm thứ 4 nút `#farm-hire-extra` disabled với chữ chứa "Đã đủ 4 người thêm"; bước 6 hiện `#farm-msg` chứa "Đã đủ 4 nhân viên thêm", tiền và `workers.length` (6) không đổi.
- [x] T2. Lưu và nạp lại 4 người thêm, nhiều người cùng việc không nhắm cùng ô — tương thích save, chống trùng đích — tests/farm.spec.ts
  - Setup: user mới host; save JSON có 3 ô owned, chưa tilled, không crop; `workers` gồm 3 worker `till` (appearance `sunflower`, `mushroom`, `sunflower`) và 3 worker `sow` (cũng 3 appearance như vậy), `nextActAt = base + 1_000`; `money: 0`.
  - Steps: 1. `joinAsHost`, `enterFarm` · 2. poll `snap(page).farm.workers` đến khi 3 worker `till` đều có `plotId >= 0` · 3. thoát phòng (`#leave-btn`), mở lại cùng user (`#create-btn`, `enterFarm`), đọc `farm.workers`.
  - Assert: bước 2 ba `plotId` của `till` khác nhau và là `[0, 1, 2]` sau khi sort; bước 3 vẫn đủ 6 worker (3 `till`, 3 `sow`) với appearance giữ nguyên (không bị cắt vì cap cũ 2 người thêm).

## Trạng thái hiện tại
- Bước 1 xong: `FARM_WORKER_EXTRA_MAX = 4`, thêm `farmExtraAppearance(extraIndex)` (shared/src/farm.ts); `hire_worker` trong server/src/shop/Farm.ts dùng hàm này và thông báo `Đã đủ ${FARM_WORKER_EXTRA_MAX} nhân viên thêm`. `npm run typecheck` PASS. Bước 1 không có spec để chạy.
- Bước 3 xong: README.md (mục Nhân viên: "Nhân viên thêm n/4", tối đa 4 người thêm, nhân vật lặp theo thứ tự) và AGENTS.md (Garden rules: `FARM_WORKER_EXTRA_MAX = 4`, `farmExtraAppearance(extraIndex)`). Đã rà soát không còn chỗ nào ghi 2 người thêm. `npm run typecheck` PASS. Bước này không có lệnh test riêng nên không chạy Playwright.
- Docs checked: README.md và AGENTS.md đã cập nhật theo bước 3.
- Bước 2 xong: viết lại T97 T1 (giới hạn 4 người thêm, nhân vật lặp sunflower/mushroom, người thứ 5 bị từ chối) và sửa T97 T2 (3 till + 3 sow, 4 người thêm, lưu/nạp lại 6 worker). `npm run typecheck` PASS; `-g "T97 T1"`, `-g "T97 T2"`, `-g "T70 T1"` đều PASS.
- Bước 2 không tạo UI mới (dùng selector sẵn có: `#farm-extra-task`, `#farm-hire-extra`, `#farm-msg`, `h3` "Nhân viên thêm"), nên không có dòng Selectors mới.
- Lưu ý: plan ghi "8 × 150 = 1200" nhưng các bước của Test case T1 chỉ thuê 6 người (2 chính + 4 thêm) = 900; spec giữ `money: 2000` theo plan và assert đúng 900 đã chi. Nếu muốn thử cả 8 người (4 chính + 4 thêm) cần thuê thêm 2 việc sow/harvest làm người chính.
- Lưu ý: `npm run typecheck` không kiểm tra `tests/` (chỉ server và client); spec được kiểm bằng Playwright.
- Chưa làm: bước 3 (README.md, AGENTS.md).

## Test status
- Lần chạy cuối: bước 2 — typecheck PASS; Playwright `-g "T97 T1"` PASS, `-g "T97 T2"` PASS, `-g "T70 T1"` PASS
- Kết quả từng test:
  - T1: PASS (spec viết lại, tests/farm.spec.ts)
  - T2: PASS (spec sửa, tests/farm.spec.ts)
- Fail chi tiết:

## Verify
- T1: PASS (spec T97 T1 chạy lại)
- T2: PASS (spec T97 T2 chạy lại)
- typecheck PASS; diff đọc xong, docs README/AGENTS đã cập nhật.
- Không chụp ảnh: thay đổi chỉ là hằng số và nhãn n/4, không đổi bố cục.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
