# Task: T97 — Thêm 2 nhân viên cho nông trại (dùng 2 nhân vật hiện có)

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Chủ vườn thuê thêm được tối đa 2 nhân viên ngoài 4 nhân viên theo việc hiện có; mỗi người thêm làm một việc do chủ chọn (kể cả việc đã có người làm).
- Hai nhân viên thêm dùng hai nhân vật hiện có, khác nhau: người thêm thứ nhất là hoa hướng dương, người thứ hai là nấm. Cả hai người chơi thấy giống nhau, lưu và nạp lại đúng.

## Ý tưởng
- Giữ nguyên luật "mỗi việc một nhân viên chính" (random nhân vật như cũ); thuê lại một việc đã có người = thuê thêm, tối đa 2 lần cho cả vườn, giá $150, nhân vật theo thứ tự (hướng dương, nấm).
- UI: thêm mục "Nhân viên thêm n/2" trong tab Cửa hàng: ô chọn việc + nút thuê. Không dùng class `.farm-hire` để không phá test T70.
- Hai nhân viên cùng việc không được nhắm cùng một ô: `pickWorkerPlot` bỏ qua ô mà nhân viên cùng việc khác đang có chuyến tới.

## Quyết định đã chốt
- Không thêm message hay field schema mới: thuê thêm vẫn là `hire_worker` với `task` đã có người; nhân viên thêm = nhân viên thứ hai trở đi của cùng việc; `appearance` được lưu sẵn trong save và mirror.
- Giới hạn cho cả vườn: `FARM_WORKER_EXTRA_MAX = 2` (không phải 2 mỗi việc).

## Ngữ cảnh
- `shared/src/farm.ts`: `FARM_WORKER_TASKS`, `FARM_WORKER_HIRE_PRICE = 150`, `FarmWorkerAppearance = "sunflower" | "mushroom"`, `FARM_WORKER_APPEARANCES`, `FarmWorkerSave { task, nextActAt, appearance, trip? }`, `parseFarmAction` (case `hire_worker` đã trả `{action, task}`, không cần đổi).
- `server/src/shop/Farm.ts` → `applyFarmAction` case `"hire_worker"` hiện: `if (save.workers.some(w => w.task === action.task)) return fail("Đã có nhân viên làm việc này")`, rồi push worker với `appearance: rng() < 0.5 ? "sunflower" : "mushroom"`. `pickWorkerPlot(save, task)` dùng `plots.find(...)` cho till/sow/water/harvest; `runWorker` gọi nó lúc rảnh. `earliestEvent` đặt `index: FARM_WORKER_TASKS.indexOf(worker.task)`, hai worker cùng việc vẫn chạy ổn theo thứ tự mảng.
- `server/src/persistence/ShopStore.ts` → `parseFarmSave`, vòng `data.workers` đang dùng `seenTasks` bỏ các việc trùng; phải đổi thành: worker đầu của mỗi việc là chính, worker trùng việc là "thêm", giữ tối đa `FARM_WORKER_EXTRA_MAX` theo thứ tự, bỏ phần dư. `appearance` hợp lệ được giữ như cũ.
- `BobaShopRoom.mirrorFarm` đã đẩy cả mảng `farm.workers` (không đổi). `FarmView.renderWorkers` khóa sprite theo index mảng nên hai worker cùng việc vẫn vẽ riêng; texture `farm-worker-sunflower` / `farm-worker-mushroom`.
- `client/src/ui/FarmPanel.ts`: mục `workers` (h3 "Nhân viên · $150/người") tạo `.farm-hire[data-task]` trong constructor và cập nhật trong vòng `for (const btn of this.hireBtns)` (~dòng 660); seed picker `#farm-seed-select` là mẫu cho ô chọn. Nút chỉ bật cho host (`host`) và đủ `money`.
- Tests: `tests/farm.spec.ts` có `snap(page)` (đọc `farm.workers`, `me.money`), `send(page, "farm_action", {...})`, `enterFarm`, `workerSprites(page)` (hook `window.__GAME__.farmWorkers()` trả `task`, `textureKey`, ...), `emptyFarmSave(base)`, `uniqueUser()`, `writeShopSave(user, { version: 1, money, decorations: [], farm })`, `joinAsHost`, `joinAsGuest(page, roomId, user)`, `roomIdOf`. Playwright không import TS từ server. T70 T1 đếm đúng 4 `.farm-hire`, nên nút mới phải dùng id/class khác. Chủ vườn cần tiền trong save; guest vào bằng `/?test=1&room=<roomId>`.

## Plan
- [x] 1. [khó] `shared/src/farm.ts` → thêm `FARM_WORKER_EXTRA_MAX = 2`, `FARM_WORKER_EXTRA_APPEARANCES: readonly FarmWorkerAppearance[] = ["sunflower", "mushroom"]` và `farmExtraWorkerCount(workers)` (số worker trùng việc = `workers.length` trừ số việc khác nhau). `server/src/shop/Farm.ts` → `applyFarmAction` case `hire_worker`: việc chưa có người thì thuê chính như cũ; việc đã có người thì thuê thêm nếu `farmExtraWorkerCount < FARM_WORKER_EXTRA_MAX` (đủ tiền, giá cũ, thông báo lỗi riêng "Đã đủ 2 nhân viên thêm"), `appearance = FARM_WORKER_EXTRA_APPEARANCES[extraCount]`. `pickWorkerPlot` thêm tham số worker hiện tại và bỏ qua ô đang là đích `trip.plotId` của worker khác cùng việc; cập nhật chỗ gọi trong `runWorker`. `server/src/persistence/ShopStore.ts` → `parseFarmSave`: cho phép worker trùng việc như mô tả ở Ngữ cảnh. Chạy `npm run typecheck`.
- [x] 2. [vừa] `client/src/ui/FarmPanel.ts` → trong mục `workers` thêm khối "Nhân viên thêm" gồm tiêu đề có `n/2`, `<select id="farm-extra-task">` (4 việc, nhãn `FARM_WORKER_TASK_LABELS`) và nút `#farm-hire-extra`, gửi `{ action: "hire_worker", task: <giá trị chọn> }`. Trong vòng cập nhật: nút vô hiệu khi không phải host, đủ 2 người thêm, thiếu tiền, hoặc việc được chọn chưa có nhân viên chính (khi đó dùng nút chính); chữ nút `Thuê thêm: <việc> · $150` hoặc `✓ Đã đủ 2 người thêm`; đặt `title` tiếng Việt. Không đổi `.farm-hire`. Chạy `npm run typecheck`.
- [x] 3. [vừa] `tests/farm.spec.ts` → thêm T97 T1 và T2 bên dưới. Dùng selector `#farm-extra-task` và `#farm-hire-extra` đúng như bước 2 (đọc dòng Selectors trong Trạng thái hiện tại nếu bước 2 đổi tên). Chạy `npx playwright test tests/farm.spec.ts -g "T97 T1"` rồi `-g "T97 T2"`, và `-g "T70 T1"` để chắc 4 nút `.farm-hire` còn nguyên.
- [x] 4. [dễ] `README.md` (mục Nhân viên trong phần vườn) và `AGENTS.md` (Architecture/Codebase Map, một câu: nhân viên thêm, giới hạn 2, nhân vật theo thứ tự, ô không trùng đích): sửa câu "at most one worker per task" cho đúng. Kiểm tra lại toàn bộ chỗ nói "một nhân viên mỗi việc".

## Test cases
- [x] T1. Thuê thêm 2 nhân viên, nhân vật theo thứ tự, người thứ 3 bị từ chối — luật thuê, giá, nhân vật, UI — tests/farm.spec.ts
  - Setup: user mới là host, 1 phiên; save `money: 1000`, 2 ô owned (tilled, chưa trồng) trong `emptyFarmSave`; không nhân viên.
  - Steps: 1. vào vườn (`enterFarm`) · 2. `send farm_action hire_worker till` (nhân viên chính) · 3. chọn `till` trong `#farm-extra-task`, bấm `#farm-hire-extra` · 4. chọn `water`, bấm lại (việc chưa có chính nên nút phải disabled) rồi `send hire_worker water` để thuê chính, sau đó bấm `#farm-hire-extra` lần nữa · 5. `send hire_worker till` lần nữa.
  - Assert: sau bước 3 `farm.workers.length` 2, worker[1].task `till`, appearance `sunflower`, tiền giảm đúng $150 mỗi lần thuê; sau bước 4 worker `water` chính + worker[3] thêm `water` appearance `mushroom`, nút `#farm-hire-extra` disabled với chữ chứa "Đã đủ 2 người thêm"; bước 5 không đổi tiền và `workers.length` vẫn 4.
- [x] T2. Hai nhân viên cùng việc không nhắm cùng ô, lưu và nạp lại đúng — chống trùng đích, tương thích save — tests/farm.spec.ts
  - Setup: user mới host; save JSON có 2 ô owned, chưa tilled, không crop; `workers` gồm hai worker `till` (appearance `sunflower` và `mushroom`), `nextActAt = now + 1_000`, `processedAt = now`; `money: 0`.
  - Steps: 1. `joinAsHost`, `enterFarm` · 2. poll `snap(host).farm.workers` đến khi cả hai có `plotId >= 0` · 3. thoát phòng và mở lại cùng user (như T84 mở lại), đọc `farm.workers`.
  - Assert: bước 2 hai `plotId` khác nhau (0 và 1); hai worker cùng việc `till` với hai appearance `sunflower`/`mushroom` đúng như đã lưu; bước 3 vẫn đủ 2 worker `till` với đúng appearance (không bị `seenTasks` cũ cắt mất).

## Trạng thái hiện tại
- Bước 1 xong: `shared/src/farm.ts` thêm `FARM_WORKER_EXTRA_MAX`, `FARM_WORKER_EXTRA_APPEARANCES`, `farmExtraWorkerCount`; `Farm.ts` `hire_worker` thuê thêm (lỗi "Đã đủ 2 nhân viên thêm"), `pickWorkerPlot(save, worker)` bỏ ô đang là đích của worker cùng việc; `parseFarmSave` giữ worker trùng việc tối đa 2. `npm run typecheck` PASS. Bước 1 không nêu spec nên không chạy Playwright.
- Bước 2 xong: `FarmPanel.ts` thêm khối "Nhân viên thêm n/2" trong mục `workers` (tiêu đề, `<select id="farm-extra-task">` 4 việc, nút `#farm-hire-extra` gửi `hire_worker`). Nút disabled khi không phải host, đủ 2 người thêm, thiếu tiền hoặc việc chọn chưa có nhân viên chính; chữ `Thuê thêm: <việc> · $150` / `✓ Đã đủ 2 người thêm`. `.farm-hire` không đổi. `farmExtraWorkerCount` nhận `{ task: string }[]` để dùng được với schema client. `npm run typecheck` PASS; bước 2 không nêu spec nên không chạy Playwright.
- Selectors: #farm-extra-task, #farm-hire-extra (client/src/ui/FarmPanel.ts); tiêu đề "Nhân viên thêm n/2" là h3 trong cùng mục, không có id.
- Lưu ý: `shared/src/farm.ts` được sửa thêm ở bước 2 (kiểu tham số `farmExtraWorkerCount` từ `{ task: FarmWorkerTask }` thành `{ task: string }`) vì schema client lưu `task` là string; không nằm trong danh sách file của bước 2.
- Bước 3 xong: đã viết T97 T1 và T2 trong `tests/farm.spec.ts`; sửa assertion cũ ở T70 T1 ("hiring the same task again") cho khớp quy tắc T97 (thuê lại `sow` với $50 giờ báo "Không đủ tiền" thay vì "Đã có nhân viên"; vẫn kiểm tra tiền và số worker không đổi, 4 nút `.farm-hire` còn nguyên). `npm run typecheck` PASS; T97 T1, T97 T2, T70 T1 đều PASS.
- Lưu ý: T70 T1 được sửa một assertion (tests/farm.spec.ts) vì thuê lại việc đã có người nay là thuê thêm theo T97; không còn test nào kiểm tra thông báo "Đã có nhân viên".
- Bước 4 xong: `README.md` (mục Nhân viên: một việc có thể thuê thêm, tối đa 2 người thêm cả vườn, nhân vật thêm thứ tự sunflower rồi mushroom, ô không trùng đích) và `AGENTS.md` (Garden rules: thuê thêm, `FARM_WORKER_EXTRA_MAX`, `pickWorkerPlot(save, worker)`). `npm run typecheck` PASS. Bước 4 không nêu lệnh Playwright nên không chạy spec.
- Lưu ý: còn comment code cũ ghi "one per task" ở `client/src/ui/FarmPanel.ts:49` và "One hire per task (T70)" ở `shared/src/farm.ts:368`; bước 4 chỉ cho sửa docs nên chưa đổi. Nên sửa khi làm việc tiếp theo trên các file này.
- Selectors: #farm-extra-task, #farm-hire-extra (client/src/ui/FarmPanel.ts); tiêu đề "Nhân viên thêm n/2" là h3 trong cùng mục, không có id.

## Test status
- Lần chạy cuối: `npx playwright test tests/farm.spec.ts -g "T97 T1"` PASS; `-g "T97 T2"` PASS; `-g "T70 T1"` PASS.
- Kết quả từng test:
  - T1: PASS (T97 T1)
  - T2: PASS (T97 T2)
  - T70 T1 (regression, test cũ): PASS

## Verify

## Đã thử mà không được
- Bước 3, T70 T1 (lần chạy 1): assertion cũ "Đã có nhân viên" mâu thuẫn quy tắc T97. Đã sửa ở lần chạy sau thành "Không đủ tiền" (tests/farm.spec.ts) và pass.

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:

## Verify
- T1: PASS (spec `tests/farm.spec.ts -g "T97 T1"`)
- T2: PASS (spec `-g "T97 T2"`)
- T70 T1 regression: PASS
- `npm run typecheck`: PASS
- Ảnh chụp: không chụp, specs đã kiểm tra DOM của khối "Nhân viên thêm" (verify không mở trình duyệt riêng).

VERIFY: PASS
