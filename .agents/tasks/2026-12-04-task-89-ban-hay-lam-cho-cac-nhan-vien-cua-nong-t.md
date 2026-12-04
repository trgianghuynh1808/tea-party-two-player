# Task: T89 — Nhân viên nông trại đi chậm và tránh ruộng

APPROVED_BY_MANAGER

Verify mode: full

## Mục tiêu
- Nhân viên đi chậm hơn ở cả hai chiều, đặc biệt lúc quay về nhà sau khi làm việc.
- Chân nhân viên luôn đi trên lối cỏ, kể cả khi tới ô cuối dãy; hai người chơi vẫn thấy cùng một chuyến.

## Ý tưởng
- Dẫn nhân viên theo lối cỏ trên dãy đầu hoặc giữa hai dãy, rồi rẽ vào cạnh ô cần làm; lúc về đi ngược tuyến đó.
- Tách thời gian đi, thao tác và về để nhịp đi bộ chậm hơn mà vẫn thấy rõ lúc nhân viên làm việc cạnh ô.

## Quyết định đã chốt
-

## Ngữ cảnh
- `client/src/scenes/FarmView.ts`: `plotSpot(i)` x = `FARM.x + 250 + (i % 3) * 220`, y = `210 + floor(i / 3) * 170`; đất 160×110, dãy trên y=155..265, dãy dưới y=325..435. Nhãn dãy trên tới y=302. `workerStand(i)` nằm bên phải mép đất 10 px, thấp hơn tâm ô 32 px. `FARM_WORKER_HOME` là chân cửa `(FARM.x + 76, 138)`; `FarmView.render()` dùng `Date.now()`, `renderWorker()` hiện đi thẳng và chọn hướng qua `workerFacingFor(from, to)`. Sau nhịp dụng cụ 0,8 s, lượt về hiện chỉ còn 1,2 s.
- `server/src/shop/Farm.ts`: `runWorker(save, worker, at)` dùng `nextActAt` làm mốc tiếp theo cho `earliestEvent()`. Lúc làm chỉ xét lại đúng ô đã chọn qua `doWorkerTask()`; lúc về xóa `trip`. `shared/src/farm.ts` lưu `trip` với `plotId/departAt/workAt/returnAt`; save cũ có thể chứa mốc 2/4 s và phải tiếp tục dùng đúng mốc đã lưu. Room tick nông trại khoảng 1 s/lần, nên kiểm tra thời lượng bằng timestamp, chờ trạng thái qua poll.
- `tests/farm.spec.ts`: dùng `uniqueUser()`, `emptyFarmSave(base)`, `writeShopSave()` để tạo dữ liệu/tiền trực tiếp bằng JSON test (không import TS phía server), `joinAsHost()`, `enterFarm()`, `snap()` đọc `window.__GAME__.state.farm` và `workerSprites(page)` đọc `window.__GAME__.farmWorkers()` (`x/y` là chân sprite, `tool` là texture hoặc null). Khi Verify hai phiên, dùng 2 browser context và `joinAsGuest(guest, await roomIdOf(host), guestUser)` (hook `room.roomId`, URL `/?test=1&room=<roomId>`). Build/Decorate không bật ở farm và không cần cho task này.

## Plan
- [x] 1. [khó] `shared/src/farm.ts` → thay thời lượng đi chung bằng các hằng số chuyến: đi 4 s, thao tác 0,8 s, về 5 s, nghỉ ở nhà 2 s; giữ `FARM_WORKER_ACT_SECONDS = 6` cho lúc mới thuê hoặc không có việc. `server/src/shop/Farm.ts` → `runWorker()`: chuyến mới đặt `workAt = departAt + 4000`, `returnAt = workAt + 5800`, kết thúc chuyến đặt `nextActAt = returnAt + 2000`; giữ nguyên các mốc của chuyến đã lưu, logic làm đúng ô và catch-up.
- [x] 2. [vừa] `client/src/scenes/FarmView.ts` → `renderWorker()`: dựng và cache tuyến theo ô: chân cửa → `(home.x, laneY)` → `(stand.x, laneY)` → `workerStand(i)`; dùng `laneY = home.y` cho dãy trên, `315` cho dãy dưới, bỏ đoạn dài 0. Lượt về đảo tuyến; nội suy theo chiều dài cộng dồn để tốc độ đều, đổi hướng theo đoạn hiện tại. Giữ tư thế/dụng cụ lúc làm, dùng thời lượng thao tác của nhân viên từ shared và giới hạn theo cửa sổ `workAt..returnAt`; tiếp tục vẽ theo mốc tuyệt đối, không chạy tween theo lúc nhận patch. `client/src/scenes/farmWorkerArt.ts` → tăng `WORKER_STEP_MS` từ 125 lên 175 ms cho nhịp chân chậm hơn.
- [x] 3. [vừa] `tests/farm.spec.ts` → thêm T89 T1 bên cạnh T85; rà các poll cũ T70/T84/T85, chỉ nới cửa sổ chờ bị ảnh hưởng theo mốc mới (giữ nguyên các assert hành vi và fixture chuyến cũ T84). Chạy `npx playwright test tests/farm.spec.ts -g 'T(70|76|84|85|89) T'`.
- [x] 4. [vừa] `README.md` → Gameplay/nông trại; `AGENTS.md` → Architecture phần `advanceFarm` và Codebase Map phần `FarmView`: cập nhật lối cỏ, nhịp chuyến mới và phân biệt 6 s khi chưa có việc.

## Test cases
- [x] T1. Ô xa ở dãy dưới — tốc độ hai chiều, chân tránh cả sáu ô và về nhà đúng mốc — tests/farm.spec.ts
  - Setup: một host duy nhất, `emptyFarmSave(base)` với chỉ plot 5 owned, chưa sới; một worker `till` (sunflower) rảnh, `nextActAt = base + 15_000`; ghi save với $200 qua `writeShopSave()`.
  - Steps: `joinAsHost()` → `enterFarm()` → chờ `snap()` báo chuyến tới plot 5; lấy mẫu `workerSprites()` suốt chuyến (poll ngắn hoặc rAF), tách đi/làm/về theo các mốc và trạng thái dụng cụ; chờ sprite ẩn và chuyến được xóa.
  - Assert: `workAt − departAt = 4000`, `returnAt − workAt = 5800`; có mẫu đang đi ở cả hai chiều trên lối giữa hai dãy, và không mẫu chân nào nằm trong bất kỳ hình chữ nhật đất nào (tính theo tâm ô và nửa kích thước 80×55). Tại nhịp làm thấy cuốc và chân cạnh phải plot 5 (sai số ≤3 px); ô được sới trước lúc kết thúc chuyến. Trên lượt về vẫn thấy sprite đang đi, không cuốc, sau khi qua `workAt + 3800`; sau `returnAt` sprite ẩn, `plotId = -1`, `nextActAt = returnAt + 2000` (chờ patch trước lần kiểm tra tiếp theo).

## Trạng thái hiện tại
- Hoàn thành bước 1: server dùng thời lượng mới khi lập chuyến và giữ nguyên các mốc của chuyến đã lưu.
- Hoàn thành bước 2: client dùng tuyến lối cỏ theo từng ô và đảo tuyến lúc về; đổi hướng theo từng đoạn, đổi khung hình bước chân mỗi 175 ms và vẽ theo mốc chuyến đã đồng bộ.
- Hoàn thành bước 3: T89 T1 lấy mẫu toàn chuyến tới ô 5, kiểm tra hai lượt trên lối cỏ, không giẫm sáu ô đất, nhịp cuốc, mốc sới và nghỉ 2 giây sau khi về.
- Hoàn thành bước 4: cập nhật `README.md` và `AGENTS.md` về tuyến lối cỏ, các mốc đi/làm/về/nghỉ, lịch kiểm tra 6 giây khi mới thuê hoặc không có việc và cách giữ mốc chuyến đã lưu.
Selectors: Không đổi selector DOM; sprite trên canvas được đọc qua `window.__GAME__.farmWorkers()` (`client/src/testHook.ts`, `client/src/scenes/FarmView.ts`).
Lưu ý: Sau khi đi chậm hơn, một chuyến có việc kết thúc sau 9,8 giây và nhân viên nghỉ 2 giây mới tìm việc tiếp; lúc không có việc vẫn kiểm tra mỗi 6 giây.
Lưu ý: T89 T1 kiểm tra tuyến ô 5 với một host; T85 T1 kiểm tra hai phiên thấy cùng chuyến tới ô 0. Kiểm tra trực quan hai phiên ở ô dãy dưới vẫn để pha Verify.
Lưu ý: Bước 3 giữ nguyên fixture/assert T84; chỉ nới poll T70 từ 20 lên 35 giây cho hai chuyến và poll lượt về T85 T1 từ 5 lên 8 giây.

## Test status
- Bước 4: `npm run typecheck` — PASS (server và client). Bước tài liệu không chỉ định spec Playwright.
- Lần chạy Playwright gần nhất (bước 3): `npx playwright test tests/farm.spec.ts -g 'T(70|76|84|85|89) T'` — PASS (9/9).
- Kết quả từng test:
  - T1: PASS — `tests/farm.spec.ts` (T89 T1).
- Fail chi tiết:

## Verify
- typecheck: PASS. Full `npx playwright test` (node 20.19.5): 118 pass, 2 fishing tests (T27 sinking hook, T50 T2) failed once under load, then PASS when rerun alone on the branch and on staging (flaky, unrelated to farm).
- T1 (T89 farm worker path/timing): PASS. T85 two-session same trip: PASS.
- Screenshot: not taken (no browser session; the spec samples sprite positions against all plot rects instead).

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
