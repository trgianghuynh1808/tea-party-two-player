# Task: T70 — Nhân viên vườn theo công đoạn, không chia theo loại cây

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Cửa hàng chỉ có bốn vị trí nhân viên: Sới đất, Gieo hạt, Tưới nước, Thu hoạch; mỗi công đoạn thuê tối đa một người.
- Một nhân viên gieo dùng được nhiều giống từ kho chung; nhân viên đã thuê trong vườn cũ vẫn làm việc.

## Ý tưởng
- Gộp các nút thuê người gieo thành một nút và hiển thị tên công đoạn cả trong cửa hàng lẫn trên bản đồ.
- Người gieo tự lấy hạt còn trong kho, theo thứ tự danh mục hiện có; hết hạt hoặc không có ô phù hợp thì chờ lượt sau.
- Giữ người và lịch làm khi mở vườn cũ, kể cả vườn còn hạt xà lách; không mở bán lại hạt đã ngừng bán.

## Quyết định đã chốt
-

## Ngữ cảnh
- `shared/src/farm.ts`: `FARM_WORKER_TASKS` cũng là thứ tự khi nhiều công đoạn cùng đến hạn. Giá thuê `$150`, nhịp `6s`. `FARM_CROPS` xếp `aloe`, `echeveria`, rồi các giống khác, cuối là giống cũ. Gieo tay chọn từ mọi giống còn hạt (`FarmPanel.updateActions`); `canUseFarmShopCrop` là điều kiện bán hạt, không phải điều kiện dùng hạt đã có.
- `tests/farm.spec.ts` có `uniqueUser`, `joinAsHost`, `enterFarm`, `snap`, `send`, `offlineFarmSave`. `snap` đọc `window.__GAME__.state.farm` và `state.players.get(room.sessionId)`; `send` gọi `window.__GAME__.send(type, payload)`. Dùng `emptyFarmSave` từ shared và `writeShopSave`/`shopFile` từ `tests/helpers.ts` để dựng ví tiền và vườn trước khi vào phòng; không import server TS. Hai ca chỉ cần một phiên chủ vườn, `enterFarm` đã lo warp qua cổng.

## Plan
- [x] 1. [khó] `shared/src/farm.ts` → `FarmWorkerSave`, `FarmAction`, `parseFarmAction`: bỏ giống khỏi nhân viên và payload thuê; parser chỉ kiểm tra công đoạn và bỏ qua trường `species` dư của client cũ. Sửa mô tả quy tắc bán hạt. Bỏ `FarmWorker.species` trong `shared/src/schema.ts` và đồng bộ lại `BobaShopRoom.mirrorFarm` trong `server/src/rooms/BobaShopRoom.ts`. Trong `server/src/persistence/ShopStore.ts` → `parseFarmSave`, giữ công đoạn hợp lệ và `nextActAt` của người đã thuê dù bản lưu có hay không có giống cũ; không đổi dữ liệu chậu/hạt.
- [x] 2. [dễ] `server/src/shop/Farm.ts` → `applyFarmAction`, `runWorker`: thuê không cần giống, giữ kiểm tra chủ vườn, giá và trùng công đoạn. Mỗi lượt gieo lấy giống đầu tiên trong `FARM_CROPS` còn hạt, trừ đúng một hạt khi gieo vào ô đầu tiên đã mua, đã sới, có chậu và chưa có cây; không tự mua hạt, vẫn lên lịch lượt sau nếu thiếu hạt hoặc thiếu ô. Giữ nguyên mua hạt, gieo tay và các công đoạn còn lại.
- [x] 3. [vừa] `client/src/ui/FarmPanel.ts` → constructor + `updateShop`: một nút `.farm-hire[data-task]` hiện có cho mỗi công đoạn, bỏ `data-species`, dùng `FARM_WORKER_TASK_LABELS`; trạng thái thuê chỉ phụ thuộc chủ vườn, giá và đã thuê. Ghi lại selectors thực tế bằng dòng `Selectors:` trong `Trạng thái hiện tại`. `client/src/scenes/FarmView.ts` → `render`: nhãn người làm chỉ dùng tên công đoạn, bỏ tên giống khỏi nhãn nhưng giữ tên giống trên ô/chậu khi cần.
- [x] 4. [vừa] `tests/farm.spec.ts` → `snap`, test T67 và ca offline T3 cũ: bỏ `species` khỏi snapshot nhân viên, giữ regression chặn mua hạt xà lách nhưng bỏ kỳ vọng từ chối thuê người gieo riêng theo giống; thêm T70 T1 và chuyển ca offline hiện có thành T70 T2 theo mô tả dưới. Đọc dòng `Selectors:` trước khi viết assertion UI. Chạy `npm run typecheck` và `npx playwright test tests/farm.spec.ts`; ghi kết quả từng ca.
- [x] 5. [vừa] `README.md` → Gameplay phần vườn: mô tả một người mỗi công đoạn và cách dùng hạt trong kho. Soát `AGENTS.md` → Codebase Map phần `farm.ts`/`FarmPanel` và cập nhật mô tả thuê nếu cần.

## Test cases
- [x] T1. Bốn vị trí, một người gieo hai giống — kiểm tra thuê chung và tự gieo từ kho — tests/farm.spec.ts
  - Setup: `uniqueUser()`, một host, save `$200`, hai ô đầu đã mua có chậu cấp 1 nhưng chưa sới, kho không có hạt, chưa có người làm.
  - Steps: `joinAsHost` → `enterFarm` → tab `.farm-tab[data-tab="shop"]`; đếm và đọc nút thuê theo dòng `Selectors:` rồi nhấn Gieo hạt. Gửi lại `send(page, "farm_action", { action: "hire_worker", task: "sow" })`. Mua mỗi giống một hạt qua `.farm-buy-seeds[data-species]` (`aloe`, `echeveria`); gửi `farm_action` `{ action: "till", plot: 0 }` và tương tự ô 1; dùng `expect.poll` chờ hai lượt gieo (timeout khoảng 20s).
  - Assert: ban đầu đúng bốn nút, mỗi nhãn công đoạn xuất hiện một lần, không có `data-species`; sau khi thuê có đúng một `sow`, nút báo đã thuê và bị khóa, ví còn `$50`; lần thuê lặp hiện báo đã có nhân viên, không trừ thêm. Sau khi sới: ô 0 là `aloe`, ô 1 là `echeveria`, cả hai `sown`, hai số hạt đều 0, ví còn `$40` và vẫn chỉ một nhân viên.
- [x] T2. Người gieo cũ tiếp tục làm offline — giữ kết quả và không thu hoạch lặp khi mở lại — tests/farm.spec.ts
  - Setup: giữ fixture `offlineFarmSave(Date.now() - 120_000)` với bốn người, chim cấp 3, chậu xà lách kiểu cũ cấp 2 và một hạt xà lách; dựng bản ghi `{ task: "sow", species: "lettuce", nextActAt: base }` như dữ liệu JSON cũ (gán trường dư bằng `Object.assign` để không thêm lại vào type).
  - Steps: vào vườn, poll rau xà lách trong kho; kiểm tra JSON lưu bằng `shopFile(user)`; giữ các lượt kiểm tra tab cửa hàng/kho rồi thoát và tạo lại phòng cùng tên như ca offline hiện có.
  - Assert: kho có đúng 1 rau, 0 hạt và ít nhất 1 sâu xà lách, ví vẫn `$200`; đủ bốn công đoạn trong state/save, chậu cấp 2 giữ marker `lettuce`, không bán lại hạt; tab kho vẫn bán được rau đã thu; mở lại không tăng rau/sâu và `processedAt > base`.

## Trạng thái hiện tại
- Bước 1 xong, typecheck PASS (server + client). Đã bỏ giống khỏi worker/hire: `FarmWorkerSave` và `FarmAction.hire_worker` hết `species`, `parseFarmAction` chỉ kiểm tra task và bỏ qua trường `species` dư; `FarmWorker.species` bỏ khỏi schema và `mirrorFarm`; `parseFarmSave` giữ worker cũ có/không có `species` (không đổi dữ liệu chậu/hạt); các mô tả bán hạt (`legacy`, `isFarmSeedRetired`, `canUseFarmShopCrop`, `legacySeedSpecies`) không còn nói "thuê người gieo theo giống".
- Bước 2 xong, typecheck PASS. Không cần thêm thay đổi code: vì bỏ field type ở bước 1 buộc `server/src/shop/Farm.ts` phải sửa sớm, nên bước 2 chỉ rà lại và xác nhận khớp đúng văn bản — `hire_worker` không cần giống (giữ host-only, giá, trùng công đoạn), `runWorker` sow lấy giống đầu tiên trong `FARM_CROPS` còn hạt, gieo vào ô đầu tiên đã mua/đã sới/có chậu/chưa có cây, trừ đúng 1 hạt, không tự mua hạt, `nextActAt` luôn đặt lại ở cuối nên thiếu hạt/ô thì chờ lượt sau; `buy_seed`, gieo tay và các công đoạn khác giữ nguyên.
- Bước 3 xong, typecheck PASS. `FarmPanel` constructor giờ dựng đúng một nút `.farm-hire[data-task]` mỗi công đoạn (nhãn `FARM_WORKER_TASK_LABELS`, không `data-species`, payload chỉ `{ action: "hire_worker", task }`); `updateShop` đổi trạng thái nút chỉ theo chủ vườn / giá / đã thuê. `FarmView` nhãn người làm đã chỉ còn tên công đoạn (đổi sớm ở bước 1); tên giống trên ô/chậu (`renderPlot`) giữ nguyên.
- Bước 4 xong, typecheck PASS, `npx playwright test tests/farm.spec.ts` PASS 6/6. `snap` bỏ `species` khỏi `WorkerSnap`; T67 chỉ còn regression chặn mua hạt xà lách (bỏ kỳ vọng từ chối thuê sower theo giống); fixture `offlineFarmSave` gắn `species` dư bằng `Object.assign` (không thêm lại vào type) và ca offline cũ thành T70 T2 với kiểm tra đủ bốn công đoạn ở state/save; thêm T70 T1 kiểm tra bốn nút `.farm-hire[data-task]`, thuê một sower $150, thuê lặp bị từ chối, sower tự lấy aloe rồi echeveria từ kho sau khi sới hai ô.
- Bước 5 xong, typecheck PASS (bước không có lệnh test nên không chạy playwright). `README.md` phần vườn: bỏ câu "lettuce sowers retired"/"carrot sower stay buyable" (giữ nguyên regression hạt xà lách, carrot vẫn theo marker), thêm bullet Nhân viên — bốn vị trí Sới đất/Gieo hạt/Tưới nước/Thu hoạch $150, tối đa một người mỗi công đoạn, sower tự lấy giống đầu tiên còn trong kho theo thứ tự danh mục, hết hạt/ô thì chờ lượt sau, vườn cũ giữ người và lịch làm. `AGENTS.md` Codebase Map: bổ sung bốn nút `.farm-hire[data-task]` (một người mỗi công đoạn, sower tự lấy hạt từ kho) vào mô tả `FarmPanel`; các mục khác (`farm.ts`, schema, messages) đã khớp, không còn câu sai.
- Selectors: `.farm-hire[data-task]` (bốn nút `data-task="till"|"sow"|"water"|"harvest"`), `.farm-tab[data-tab="shop"]`, `.farm-buy-seeds[data-species]`, `.farm-plot[data-plot]`, `#farm-seed-select`, `#farm-msg`, `#farm-buy-plot`, `#farm-buy-pot`, `#farm-buy-bird`, `.farm-store-row[data-kind]` — đều trong `client/src/ui/FarmPanel.ts`.
- Lưu ý: bỏ field type làm code đang đọc nó không compile, nên bước 1 buộc phải đổi sớm hai phần thuộc văn bản bước 2/3: `server/src/shop/Farm.ts` (hire_worker hết chọn giống — giữ host-only/giá/trùng công đoạn; sower lấy giống đầu tiên trong `FARM_CROPS` còn hạt, gieo vào ô đầu tiên đã mua/đã sới/có chậu/chưa có cây, hết hạt hoặc hết ô thì chờ lượt sau, không tự mua hạt) và `client/src/scenes/FarmView.ts` (nhãn người làm chỉ còn tên công đoạn). Bước 2 rà lại Farm.ts và bước 3 rà lại FarmView — cả hai khớp đúng văn bản, không phải chỉnh thêm.
- Lưu ý: bước 4 đã sửa ca T67 cũ nên spec hết đỏ; các bước 1-3 không có lệnh test nên chưa chạy playwright.

## Test status
- Lần chạy cuối (bước 4): `npx playwright test tests/farm.spec.ts` — PASS 6/6; bước 5 không có lệnh test, chỉ chạy `npm run typecheck` — PASS.
- Kết quả từng test:
  - T1 (T70, bốn vị trí một sower hai giống): PASS
  - T2 (T70, sower cũ làm offline): PASS
- Fail chi tiết: —

## Verify
- Typecheck PASS. Cả bộ e2e: 106 pass, 2 fail ở `tests/sit-chair.spec.ts` (T2, T60 T1; không liên quan vườn, flaky: chạy lại riêng thì T60 pass, T2 vẫn lỗi lúc sit lần hai sau cooldown — file không nằm trong diff).
- T1 (T70): PASS; T2 (T70): PASS (`tests/farm.spec.ts` 6/6).
- Ảnh `.agents/screenshots/task-70-nhan-vien.png`: PASS — tab cửa hàng có đúng bốn nút Sới đất/Gieo hạt/Tưới nước/Thu hoạch, nút đã thuê hiện ✓ và nhãn công đoạn trên bản đồ không có tên giống.
- Lưu ý: hai ca sit-chair lỗi không nằm trong phạm vi T70 (không thể so với staging vì worktree không chạy được server).

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
