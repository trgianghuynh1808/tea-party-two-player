# Task: T93 · Dùng hình đính kèm cho chim bắt sâu bay từ nhà

APPROVED_BY_MANAGER

Verify mode: full

## Mục tiêu
- Dùng sprite chim lửa đính kèm cho chim bắt sâu hiện có trong vườn.
- Chim bay từ nhà nhân viên đến cây có sâu rồi về nhà, theo nhịp đi/về của nhân viên, nhưng bay thẳng trên cao thay vì men lối cỏ.
- Hai người thấy cùng chuyến bay; sâu chỉ được cộng vào kho một lần khi chim tới đúng ô còn sâu, kể cả khi mô phỏng bù thời gian offline.

## Ý tưởng
- Tách khung chim từ ảnh, làm nền trong suốt và dùng các tư thế cánh để tạo nhịp vỗ khi bay.
- Cho server lưu đích và các mốc chuyến bay; client dùng các mốc đó để vẽ đường bay và tự bắt kịp khi vào vườn giữa chuyến.

## Quyết định đã chốt
-

## Ngữ cảnh
- Ảnh `.agents/attachments/T93/req-1.jpg`: sheet nền trắng, 3 cột × 4 hàng, 12 tư thế pixel art của chim lửa đỏ tím/cam, có mào vàng và đuôi lửa; hai hàng trên nghiêng sang phải, hai hàng dưới gần chính diện, cánh và đuôi đổi tư thế. Copy đúng ảnh này vào `client/assets-src/farm-bird-t93.jpg` và tạo asset PNG chạy game trong `client/public/assets/farm/birds/`; thư mục đính kèm sẽ bị xoá khi ship.
- `shared/src/farm.ts`: `FARM_BIRDS` có 3 cấp giá 200/450/900, `catchSeconds` 12/8/5; mốc nhân viên đi 4s, làm 0,8s, về 5s. `FarmWorkerTripSave` có `plotId/departAt/workAt/returnAt`. Hiện `birdNextAt` là lịch kiểm tra/bắt tức thời; `runBird` chọn ô đầu tiên có `pest && crop`. `catchPlotPest` cộng `storage.pests[crop.species]`, bỏ sâu và đặt hồi sâu 4s.
- `SharedShop.tickFarm()` đã phát mirror/lưu khi fingerprint đổi; `advanceFarm` xử lý deadline tuyệt đối theo thứ tự phase → pest → worker → bird. `ShopStore.parseWorkerTrip` đã kiểm tra plot, thứ tự mốc và deadline tiếp theo, không loại chuyến chỉ vì đã quá hạn theo đồng hồ.
- `FarmView.ts`: `plotSpot(i)` và lớp vẽ sâu trong `renderPlot` cho điểm đích; `FARM_WORKER_HOME` là chân cửa nhà, `WORKER_ROUTES` là đường bộ không dùng cho chim. `ShopScene.update` chỉ render vườn khi đang hiển thị.
- `tests/farm.spec.ts`: dùng `uniqueUser`, `writeShopSave`, `joinAsHost`, `joinAsGuest(guest, await roomIdOf(host), user)` (`window.__GAME__.room.roomId`), `enterFarm` (warp/use_door), `snap` đọc `window.__GAME__.state.farm`, và `send` gọi `window.__GAME__.send`. Cấp tiền/fixture qua save JSON thay vì import server TS; tham khảo T84 T3 cho đọc save và T89 T1 cho lấy mẫu sprite theo deadline. Build/Decorate tắt trong vườn, không cần cho test này.

## Plan
- [x] 1. [khó] `shared/src/farm.ts` → `FarmSave`: thêm `birdTrip` tùy chọn dùng cùng cấu trúc mốc với worker; `shared/src/schema.ts` → `FarmState` và `server/src/rooms/BobaShopRoom.ts` → `mirrorFarm`: mirror `birdPlotId/birdDepartAt/birdWorkAt/birdReturnAt`, reset `-1/0/0/0` khi không có chuyến. `server/src/persistence/ShopStore.ts` → `parseFarmSave`: dùng lại bộ kiểm tra chuyến của worker với `birdNextAt`, chỉ giữ chuyến khi đã mua chim; save cũ/mất chuyến đọc như chim rảnh. `server/src/shop/Farm.ts` → `runBird`, nhánh `buy_bird` của `applyFarmAction`: đến lịch thì chốt ô đầu có sâu, không có ô thì kiểm tra lại sau `catchSeconds`; bay 4s, tại `workAt` chỉ gọi `catchPlotPest` cho ô đã chốt (hết sâu thì bỏ qua), giữ nhịp 0,8s tại đích rồi về 5s. `birdNextAt` lần lượt trỏ `workAt`, `returnAt`, rồi `max(returnAt, departAt + catchSeconds * 1000)`; không hủy chuyến đang bay khi nâng cấp, áp dụng cấp mới cho lịch sau chuyến. Giữ giá, cấp và kho hiện có. Chạy `npm run typecheck` và `npx playwright test tests/farm.spec.ts -g "T76 T2"`.
- [x] 2. [vừa] `client/src/scenes/farmBirdArt.ts` → `preloadFarmBirdTexture`: dùng `client/assets-src/farm-bird-t93.jpg` để tạo `client/public/assets/farm/birds/fire-bird.png` (khung đều, căn thân, nền alpha, giữ viền và đuôi lửa, lấy các khung cùng góc nhìn để vỗ cánh; hướng ngược dùng lật ngang). `client/src/scenes/ShopScene.ts` → `preload`, `farmBirdRenderInfo`; `client/src/scenes/FarmView.ts` → `render`, `renderBird`, `birdRenderInfo`, `destroy`: tái dùng một sprite, nội suy đoạn thẳng từ cửa đến phía trên cây và đảo đường về theo mốc server; cánh vỗ cả lúc lơ lửng ở đích, nâng sprite khỏi đường đất và xếp lớp trên cây. Ẩn ngoài chuyến, dọn khi hủy view, không thêm vòng lặp offscreen. `client/src/testHook.ts` → `window.__GAME__.farmBird()`: trả snapshot sprite thật `{x, y, frame, textureKey}` hoặc `null` nếu không hiển thị trong vườn. Chạy `npm run typecheck`.
- [x] 3. [vừa] `tests/farm.spec.ts` → `snap` và hai test `T93 T1`/`T93 T2`: thêm các mốc chim vào snapshot và kiểm các kịch bản bên dưới. Chạy `npm run typecheck` và `npx playwright test tests/farm.spec.ts -g "T93 T[12]"`.
- [x] 4. [vừa] `README.md` → Vegetable garden; `AGENTS.md` → Architecture và Codebase Map: cập nhật lịch bắt sâu, tuyến bay, mốc mirror và việc lưu/đọc chuyến. Chạy `npm run typecheck`.

## Test cases
- [x] T1. Hai người thấy chim bay và bắt sâu đúng lúc — cùng đích, vỗ cánh trên không, kho tăng một lần — tests/farm.spec.ts
  - Setup: Hai context tên riêng, host save 200 tiền, một chim cấp 1 chưa có chuyến, `birdNextAt` tương lai đủ để vào vườn (hoặc đặt lịch fixture và cho guest vào giữa chuyến); duy nhất ô 5 đã mua với pot cấp 1, aloe mature còn ít nhất 60s và `pest: true`; kho sâu rỗng, không có worker.
  - Steps: Host vào vườn và poll mốc chuyến; guest cùng phòng vào vườn, poll khi đang bay đi; lấy mẫu `farmBird()` theo `Date.now()` ở nửa giữa lượt đi, lúc đến, và lượt về; poll kho và mốc đến khi chuyến kết thúc.
  - Assert: Hai phiên cùng ô 5 và cùng mốc, đi 4.000 ms, từ đích về nhà gồm 800 + 5.000 ms. Trước `workAt`, sâu vẫn còn, kho 0; chim dùng texture mới, có từ hai frame trở lên và có tiến triển theo cả x/y trên tuyến thẳng tới trên ô 5 (dùng dung sai cho lấy mẫu/lơ lửng; không phải đoạn ngang lối cỏ). Sau `workAt`, kho aloe = 1 và sâu biến mất lúc bắt; trên đường về sprite tiến về cửa, từ `returnAt` sprite ẩn, mốc về sentinel và kho vẫn = 1 (không đòi sâu luôn biến mất vì có thể mọc lại).
- [x] T2. Chuyến đã bắt sâu được dọn khi mở lại — catch-up từ mốc về không cộng trùng — tests/farm.spec.ts
  - Setup: Một host tên riêng; ghi save chim cấp 1 với `departAt = base - 14s`, `workAt = departAt + 4s`, `returnAt = workAt + 5,8s`, `processedAt = workAt + 100ms`, `birdNextAt = returnAt`, chuyến trỏ ô 5, kho aloe = 1. Ô có aloe mature kết thúc ở `workAt + 1s`, `pest = false`, cooldown `workAt + 4s`; cây chín trước khi sâu có thể mọc lại.
  - Steps: Mở phòng vào vườn, poll mirror đã xử lý qua `returnAt`; poll file `shopFile(user)` sau save debounce; rời rồi mở lại bằng cùng tên.
  - Assert: Không còn chuyến sống hay sprite trên màn hình, mốc sentinel đúng, ô 5 ripe không sâu, kho aloe = 1 ở mirror lẫn save và vẫn = 1 sau mở lại; save không còn `birdTrip`.

## Trạng thái hiện tại
Đã hoàn thành bước 1: server lưu và đồng bộ ô đích cùng các mốc chuyến bay. Chim chỉ bắt sâu lúc tới ô đã chọn; nâng cấp giữa chuyến giữ nguyên lịch về.
Đã hoàn thành bước 2: chim lửa dùng bốn khung nền trong suốt, bay thẳng theo mốc server và vỗ cánh cả lúc lơ lửng ở đích.
Đã hoàn thành bước 3: snapshot test có đủ mốc chim; T93 T1 kiểm hai người cùng thấy chuyến bay và lần bắt sâu duy nhất, T93 T2 kiểm catch-up và mở lại không cộng trùng.
Đã hoàn thành bước 4: cập nhật `README.md` và `AGENTS.md` về lịch bắt sâu, tuyến bay, mốc đồng bộ và cách lưu/đọc chuyến chim.
Selectors: `window.__GAME__.farmBird()` (`client/src/testHook.ts`, bật bằng `?test=1`); texture `farm-bird-fire` (`client/src/scenes/farmBirdArt.ts`); sprite vẽ trên canvas (`client/src/scenes/FarmView.ts`), không có selector DOM riêng.
Lưu ý: T93 T1/T2 đã qua trên Chromium ở bước 3. Phiên Verify riêng (kiểm tình huống người chơi bắt sâu trước khi chim đến và lưu ảnh giữa chuyến) chưa thực hiện.
Lưu ý: Nhịp bay 4s đi + 0,8s bắt + 5s về giới hạn một chim ở tối thiểu 9,8s/chuyến; khi luôn có sâu, cấp 2 và 3 không thể bắt mỗi 8s/5s như cơ chế bắt tức thời cũ.

## Test status
- Lần chạy cuối (bước 4): `npm run typecheck` PASS; bước này không có lệnh Playwright.
- Bước 3: `npm run typecheck` PASS; `npx playwright test tests/farm.spec.ts -g "T93 T[12]"` PASS (2/2).
- Hồi quy offline (bước 1): `npx playwright test tests/farm.spec.ts -g "T76 T2"` PASS (1/1).
- Kết quả từng test:
  - T1: PASS
  - T2: PASS
- Fail chi tiết:

## Verify
- `npm run typecheck`: PASS.
- Cả bộ `npx playwright test`: 119 pass, 6 fail do tải (5,4 phút/file chậm); chạy lại từng test với `E2E_WORKERS=1` đều PASS (rotate-badge T1, T30 T1, T50 T2, guest-decorate T1, T59 T1, T93 T1/T2).
- T1 PASS: hai phiên cùng ô, cùng mốc, chim bay thẳng, bắt sâu một lần. Ảnh giữa chuyến: `.agents/screenshots/task-93-chim-bay.png` (chim lửa đang bay tới ô 6).
- T2 PASS: catch-up không cộng trùng.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
