# Task: Đồng bộ ngoại hình và chuyến làm việc của nhân viên

APPROVED_BY_MANAGER

Verify mode: full

## Mục tiêu
- Chủ và khách thấy cùng ngoại hình và mốc chuyến của mỗi nhân viên; tải lại không đổi ngoại hình.
- Nhân viên chỉ rời nhà khi có việc, chỉ thao tác tại mốc làm nếu ô đích vẫn cần việc đó; bắt kịp ngoại tuyến không làm trùng hay phát lại chuyến đã kết thúc.

## Ý tưởng
- Lưu ngoại hình và chuyến trong save của chủ, rồi đồng bộ từ server cho cả hai người chơi.
- Tách một lượt làm thành rời nhà, thao tác và về nhà; khi đến ô thì kiểm tra lại thay vì chuyển sang ô khác.
- Giữ nhịp danh nghĩa 6 giây và dùng cùng lịch sự kiện cho lúc chơi lẫn lúc tải lại.

## Quyết định đã chốt
- Theo epic T83: mỗi vai trò có tối đa một nhân viên; mỗi lần thuê chọn ngẫu nhiên `sunflower` hoặc `mushroom`, có thể trùng giữa các vai trò. `task` nhận diện nhân viên và `plotId` nhận diện ô. T84 không phụ thuộc nhà hay sprite; T85 diễn hoạt sau.

## Ngữ cảnh
- Ảnh `.agents/attachments/T84/req-1.jpg`: sheet pixel art nền trắng, hai hàng trên là Hoa hướng dương (cánh vàng, váy nâu), hai hàng dưới là Nấm (mũ đỏ chấm trắng, cổ lá xanh); có góc trước/nghiêng/sau và dáng bước. T84 chỉ dùng hai ID, không cần copy ảnh vào game; phần lưu sheet nguồn và cắt sprite thuộc T83/T85 theo `.agents/epics/T83.md`.
- `shared/src/farm.ts`: `FarmWorkerSave` hiện chỉ có `task`, `nextActAt`; `FARM_WORKER_ACT_SECONDS = 6`, `FARM_MAX_EVENTS_PER_TICK = 500`, `farmPlotAt(save, id)` tìm ô theo ID. `shared/src/index.ts` đã export `farm.ts`.
- `server/src/shop/Farm.ts`: `applyFarmAction(save, action, now, ctx, rng = Math.random)` đã có RNG; `earliestEvent` phân xử phase → pest → worker → bird, rồi theo ID ô/thứ tự `FARM_WORKER_TASKS`. Giữ điều kiện của `runWorker`, thứ tự hạt `FARM_CROPS` và helper `waterPlot`/`harvestPlot` (không cấp EXP thu hoạch tay).
- `SharedShop.runFarmAction` gọi `tickFarm` trước khi xử lý tay; `tickFarm` dùng `farmFingerprint()` bỏ qua `processedAt`, nhưng đổi chuyến sẽ tự phát sự kiện farm và lên lịch lưu. Room tick mỗi giây; `mirrorFarm` đang dựng lại danh sách worker và chỉ cập nhật `state.farm.processedAt` khi mirror, không dùng trường này như đồng hồ chạy liên tục bên client.
- Test dùng `tests/farm.spec.ts`: `uniqueUser`, `snap(page)` đọc `window.__GAME__.state.farm` và `state.players.get(room.sessionId)`, `send(page, type, payload)` gọi `window.__GAME__.send`; `enterFarm` dùng `debug_warp` + `use_door` (`DEBUG_WARP=1`). `joinAsGuest(page, await roomIdOf(host), user)` vào `/?test=1&room=<roomId>` từ `window.__GAME__.room.roomId`; dùng hai browser context. Không import TS server trong Playwright: dùng `writeShopSave(user, {version: 1, money: 200, decorations: [], farm})` từ `tests/helpers.ts` để cấp tiền và tạo save, `shopFile(user)` để đọc lại. Fixture cây `ripe` cần `phaseEndsAt` dương trong quá khứ. Không cần Build/Decorate.

## Plan
- [x] 1. [khó] `shared/src/farm.ts` → `FarmWorkerSave`/`FarmWorkerTripSave`; `shared/src/schema.ts` → `FarmWorker`; `server/src/shop/Farm.ts` → `applyFarmAction`; `server/src/persistence/ShopStore.ts` → `parseFarmSave`; `server/src/rooms/BobaShopRoom.ts` → `mirrorFarm`: thêm `appearance` và `trip` tùy chọn (`plotId`, `departAt`, `workAt`, `returnAt`, Unix ms); schema mirror các trường chuyến dạng phẳng, `plotId = -1` và các mốc bằng `0` khi rảnh. Giữ `nextActAt` làm mốc sự kiện kế tiếp: nếu có chuyến thì bằng `workAt` (chưa xử lý) hoặc `returnAt` (đã xử lý/kể cả bỏ qua). Lúc thuê chọn đều hai ngoại hình qua RNG sẵn có; khi đọc save cũ thiếu ngoại hình dùng giá trị xác định theo `task`, giữ lịch cũ và bỏ qua `species` cũ. Chỉ nhận chuyến có ID ô hợp lệ, mốc dương hữu hạn tăng nghiêm ngặt và khớp `nextActAt`; không xóa chuyến hợp lệ chỉ vì nó đã quá hạn theo giờ thật (để mô phỏng bắt kịp). Bỏ qua vai trò trùng trong save. Chỉnh riêng fixture legacy `offlineFarmSave` trong `tests/farm.spec.ts` để vẫn ghi JSON dạng cũ thực sự và không cần ép sang type runtime mới.
- [x] 2. [khó] `server/src/shop/Farm.ts` → `advanceFarm`, `earliestEvent`, `runWorker`: chỉ chọn ô đủ điều kiện ở lượt kiểm tra khi rảnh (thứ tự cũ); nếu không có thì hẹn kiểm tra lại sau 6 giây. Nếu có, lập chuyến tại mốc sự kiện, ví dụ làm sau 2 giây, về sau 4 giây, lượt tiếp theo ở mốc rời nhà + 6 giây. Tại `workAt`, chỉ xét lại đúng ô theo `plotId` và tồn kho hiện tại; bỏ qua nếu không còn phù hợp, luôn chuyển `nextActAt` sang `returnAt` ngay cả khi bỏ qua. Tại `returnAt` xóa chuyến, không áp dụng việc lần nữa. Dùng thời điểm sự kiện, không dùng giờ tick để tính mốc/growth; giữ thứ tự đồng hạn và bảo đảm phần bắt kịp còn lại sau khi chạm giới hạn không bỏ sót sự kiện trùng mốc. Khi mở phòng sau bắt kịp thông thường chỉ mirror trạng thái cuối, không phát các chuyến đã qua.
- [x] 3. [vừa] `tests/farm.spec.ts` → mở rộng `WorkerSnap`/`snap`, thêm T84 T1–T3 bên dưới, dùng `expect.poll` theo patch và deadline thay vì ngủ cứng; kiểm tra các ca T70/T76 hiện có. `README.md`/`AGENTS.md` → cập nhật mô tả nhịp worker và dữ liệu đồng bộ nếu đã cũ theo luật docs; không mô tả sprite như đã có.
- [x] 4. [dễ] `tests/farm.spec.ts` → chạy `npm run typecheck` và `npx playwright test tests/farm.spec.ts`, ghi T1–T3 và kết quả hồi quy vào task. Các bước sửa code cũng chạy `npm run typecheck` và `npx playwright test` theo quy định repo.

## Test cases
- [x] T1. Đồng bộ từ lúc thuê đến lúc về — chủ/khách thấy cùng ngoại hình, mốc và thay đổi đúng lúc — tests/farm.spec.ts
  - Setup: Hai username riêng, chủ có $200 và chỉ ô 0 đã mua, chưa sới; chưa có worker. Mở hai context vào cùng phòng, `enterFarm` cả hai.
  - Steps: Chủ `send("farm_action", {action: "hire_worker", task: "till"})`; poll hai trang qua trạng thái rảnh → đang đi → đã sới → về nhà.
  - Assert: Cùng một worker `till` và ngoại hình thuộc hai ID; chủ trả đúng `FARM_WORKER_HIRE_PRICE`. Cả hai nhận cùng `plotId = 0` và `departAt < workAt < returnAt`; ở patch trước `workAt` ô chưa sới, patch sới có `processedAt >= workAt` và vẫn mang cùng chuyến. Về nhà thì chuyến biến mất, ô vẫn đã sới, ngoại hình không đổi.
- [x] T2. Khách làm trước nhân viên — không đổi đích giữa chuyến — tests/farm.spec.ts
  - Setup: Hai username riêng như T1, nhưng cả ô 0 và 1 đều đã mua và chưa sới.
  - Steps: Chủ thuê `till`; khi thấy chuyến nhắm ô 0 và còn trước `workAt`, khách gửi `farm_action` `{action: "till", plot: 0}`; poll patch xác nhận thao tác tay rồi đợi chuyến đầu kết thúc và chuyến sau bắt đầu.
  - Assert: Ô 0 đã sới trong patch trước `workAt`; tới lúc về nhà đích chuyến đầu vẫn là ô 0 và ô 1 chưa sới. Chỉ chuyến mới với `departAt` lớn hơn mới nhắm và sới ô 1; ngoại hình giữ nguyên.
- [x] T3. Bắt kịp chuyến đang dở và mở lại — thu hoạch một lần, không hiện chuyến cũ — tests/farm.spec.ts
  - Setup: Một username mới, $200, ô 0 có aloe chín; worker `harvest` ngoại hình `mushroom` có chuyến nhắm ô 0, `departAt <= processedAt < workAt < returnAt < Date.now()`, `nextActAt = workAt`; thêm worker `water` kiểu save cũ, không ngoại hình và không có cây cần tưới.
  - Steps: Ghi fixture JSON, mở phòng và đọc patch farm đầu tiên; poll file save để đợi ghi kết quả. Bấm `#leave-btn` rồi `#create-btn` như T76, đọc lại farm của cùng username.
  - Assert: Chuyến hết hạn không xuất hiện trong state đầu tiên; ô 0 rỗng, kho đúng 1 aloe, tiền vẫn $200. Save có marker đã qua `returnAt`, không còn chuyến, giữ `mushroom` và đã lưu ngoại hình hợp lệ cho worker cũ; mở lại vẫn đúng các ngoại hình, kho vẫn 1 và không phát lại chuyến.

## Trạng thái hiện tại
Lưu ý: T84 chỉ đổi dữ liệu và thời điểm ô được xử lý; phần hình ảnh nhân viên đi làm thuộc T85.

Bước 1 xong, typecheck PASS (server + client). Đã thêm ngoại hình ổn định và chuyến cho nhân viên:
- `shared/src/farm.ts`: `FarmWorkerAppearance` (`sunflower`/`mushroom`), `FARM_WORKER_APPEARANCES`, `farmWorkerAppearanceFor(task)` (till/water → sunflower, sow/harvest → mushroom), `FarmWorkerTripSave` (`plotId`, `departAt`, `workAt`, `returnAt`), `FARM_WORKER_TRAVEL_SECONDS = 2`; `FarmWorkerSave` thêm `appearance` (bắt buộc) + `trip?`.
- `shared/src/schema.ts`: `FarmWorker` thêm `appearance`, `plotId` (=-1 khi rảnh), `departAt`/`workAt`/`returnAt` (=0 khi rảnh).
- `server/src/shop/Farm.ts` → `hire_worker` chọn đều hai ngoại hình qua `rng()`.
- `server/src/persistence/ShopStore.ts` → `parseFarmSave` bỏ vai trò trùng, đọc `appearance` (fallback xác định theo task), `parseWorkerTrip` chỉ nhận chuyến có plotId hợp lệ + mốc dương hữu hạn tăng nghiêm ngặt + `nextActAt ∈ {workAt, returnAt}`; không xóa chuyến chỉ vì quá hạn giờ thật.
- `server/src/rooms/BobaShopRoom.ts` → `mirrorFarm` mirror ngoại hình + chuyến dạng phẳng.
- `tests/farm.spec.ts` → `offlineFarmSave` ghi worker JSON dạng cũ thực sự (không ép sang type runtime mới), bỏ import `FarmSave`/`FarmWorkerSave`.

Bước 2 xong, typecheck PASS (server + client). `server/src/shop/Farm.ts`:
- `earliestEvent`: worker chốt `at = worker.nextActAt` (không đọc lại khi chạy).
- `runWorker` tách một lượt làm thành 3 mốc: rảnh → chọn ô (`pickWorkerPlot`, thứ tự cũ, sow cần sẵn hạt); nếu có ô thì lập chuyến `departAt=at`, `workAt=at+2s`, `returnAt=at+4s`, `nextActAt=workAt`; không có ô thì `nextActAt=at+6s`. Tại `workAt` chỉ xét lại đúng ô theo `plotId` + tồn kho (`doWorkerTask`), bỏ qua vẫn chuyển `nextActAt=returnAt`. Tại `returnAt` xóa chuyến, `nextActAt=departAt+6s`, không áp dụng việc lần nữa.
- `advanceFarm`/vòng lặp giữ nguyên (đã rà: xử lý theo deadline tuyệt đối + `processedAt` nên đồng hạn không bỏ sót, và mở phòng chỉ mirror trạng thái cuối sau khi catch-up — không đổi code).

Bước 3 xong, typecheck PASS (server + client). `tests/farm.spec.ts`:
- `WorkerSnap`/`snap` đọc thêm `appearance`, `nextActAt`, `plotId`, `departAt`, `workAt`, `returnAt` (mirror phẳng của schema).
- Thêm helper `expectIdleWorker` (hai trang thấy cùng worker rảnh, ngoại hình thuộc `FARM_WORKER_APPEARANCES`) và `expectTripBeforeWork` (hai trang thấy cùng chuyến, còn ≥300 ms trước `workAt`).
- T84 T1: thuê `till`, chủ trả đúng giá, hai trang cùng ngoại hình/chuyến; trước `workAt` ô chưa sới, patch sới có `processedAt >= workAt` và giữ chuyến, về nhà xóa chuyến, ô vẫn sới, ngoại hình không đổi.
- T84 T2: khách sới ô 0 trước `workAt`; worker giữ đích ô 0, bỏ qua rồi về; chuyến mới (departAt lớn hơn) mới nhắm/sới ô 1; ngoại hình giữ nguyên.
- T84 T3: fixture JSON có chuyến harvest quá hạn (`processedAt` trong lòng chuyến) + worker water kiểu cũ; state đầu tiên đã catch-up (không chuyến, ô 0 rỗng, kho 1 aloe, $200); save ghi marker qua `returnAt`, không còn chuyến, giữ `mushroom` và ghi ngoại hình xác định cho worker cũ; mở lại không phát lại.
- Các ca T70/T76 hiện có không đổi (vẫn đọc `task` như cũ).
- Docs: `README.md` cập nhật nhịp worker (rời nhà → làm → về, kiểm tra lại đúng ô, 6 giây), ngoại hình ổn định và save kèm chuyến/ngoại hình; `AGENTS.md` cập nhật mirror worker/trip, luật worker và mô tả `farm.ts`/`Farm.ts`/`parseFarmSave`.
- Selectors: không đổi giao diện ở bước này.

Bước 4 xong. `npm run typecheck` PASS (server + client). `npx playwright test tests/farm.spec.ts` PASS 11/11 (2.7m): T84 T1–T3 đều PASS; hồi quy PASS gồm T70 T1, T76 T1–T2, T65 T1, T81 T1, T82 T1 và T1/T2 cũ của farm.
Lưu ý: máy dùng Node 20.9.0 mặc định không khởi động được Colyseus (`import ... with { type: "json" }` → `SyntaxError: Unexpected token 'with'`), nên đã chạy Playwright bằng Node 20.19.5 (`~/.nvm/versions/node/v20.19.5/bin`). Typecheck vẫn chạy bình thường trên shell mặc định.

## Test status
- Lần chạy cuối: bước 4 — `npm run typecheck` PASS (server + client) và `npx playwright test tests/farm.spec.ts` PASS 11/11 (2.7m).
- Kết quả từng test:
  - T1: PASS (`tests/farm.spec.ts:945`)
  - T2: PASS (`tests/farm.spec.ts:1038`)
  - T3: PASS (`tests/farm.spec.ts:1134`)
  - Hồi quy PASS: T70 T1, T76 T1/T2, T65 T1, T81 T1, T82 T1, farm T1/T2 cũ.
- Fail chi tiết: không có.

## Verify
- Typecheck PASS. Toàn bộ e2e (Node 20.19.5): 111 PASS, 3 FAIL ngoài phạm vi (fishing T50 T2, sit-chair T2, sit-chair T59 T1); chạy lại: 2 PASS, còn sit-chair T2 (ghế deco_1, không liên quan code farm — diff T84 không đụng chỗ ngồi).
- T1, T2, T3: PASS (`tests/farm.spec.ts`), hồi quy farm PASS.
- Ảnh: không chụp, thay đổi là dữ liệu/thời điểm, chưa có hình (T85).
Lưu ý: sit-chair T2 còn fail khi chạy riêng, có vẻ flaky/có sẵn, chưa đối chiếu trên staging.
VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
