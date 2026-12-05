# Task: T96 — Hai chim cùng bay bắt sâu trong vườn

APPROVED_BY_MANAGER

Verify mode: full

## Mục tiêu
- Khi tới lượt chim đi bắt sâu, có 1 ô nhiễm thì 1 con bay, có từ 2 ô nhiễm thì 2 con cùng bay tới hai ô khác nhau.
- Dùng lại chim lửa và chim băng, giữ giá và thứ tự nâng cấp; hai người chơi thấy cùng chuyến bay, sâu được cộng đúng một lần mỗi lượt bắt hợp lệ kể cả khi mở lại vườn.

## Ý tưởng
- Cho tối đa hai chim xuất phát từ nhà cùng lúc, mỗi con nhắm một ô có sâu; giữ nhịp bay và quay về hiện tại.
- Giữ chim băng là phần thưởng cấp IV: ở cấp này chim băng bay trước trong đội hình, và nếu cần con thứ hai thì có thêm chim lửa; các cấp trước vẫn dùng chim lửa.
- Lưu hai đích trong cùng chuyến và đồng bộ từ server để cả hai người chơi thấy đúng vị trí, kể cả khi vào vườn giữa chuyến.

## Quyết định đã chốt
-

## Ngữ cảnh
- `FarmSave.birdTrip` trong `shared/src/farm.ts` đang dùng `FarmWorkerTripSave` (`plotId`, `departAt`, `workAt`, `returnAt`); `birdNextAt` là mốc kế. `FarmState` trong `shared/src/schema.ts` và `BobaShopRoom.mirrorFarm(farm)` mirror đích/mốc; đích rỗng dùng `-1`. Có 6 ô, ID `0..5`.
- `server/src/shop/Farm.ts`: `earliestEvent` xếp phase → pest → worker → bird khi trùng giờ; `startFarmTrip(plotId, at)` đi 4s, lượn 0.8s, về 5s. `catchPlotPest(save, plot, at)` tự kiểm tra sâu/cây, cộng kho và đặt hồi sâu 4s. Nhịp kiểm tra cấp I–IV là `12/8/5/5s`; lúc về lên lịch tại `max(returnAt, departAt + interval)`.
- `server/src/persistence/ShopStore.ts`: `parseFarmSave` gọi `parseWorkerTrip(data, nextActAt)`; parser này kiểm tra đích, thứ tự mốc và `nextActAt` bằng `workAt` hoặc `returnAt` nhưng chỉ trả về 4 field gốc.
- `client/src/scenes/FarmView.ts`: `renderBird` nội suy bằng `Date.now()` từ trên `FARM_WORKER_HOME` tới trên ô; `ShopScene` gọi `hideBird()` khi rời vườn. `farmBirdArt.ts` đã preload `farm-bird-fire` và `farm-bird-ice`; `farmBirdTextureKey(level)` chọn băng cho IV.
- `tests/farm.spec.ts` đã có `snap`, `enterFarm`, `sampleBirdTrip`, fixture `emptyFarmSave`/`aloe.id` và các test T93/T94 về chuyến đơn. Dùng `uniqueUser()` và `writeShopSave()` từ `tests/helpers.ts` để nạp tiền/trạng thái JSON trước khi vào phòng (không import TS từ server); hai context gọi `joinAsHost(host, hostUser)` và `joinAsGuest(guest, await roomIdOf(host), guestUser)` (`/?test=1&room=<roomId>`; ID là `window.__GAME__.room.roomId`). Đọc sâu qua `window.__GAME__.state.farm.plots[id].pest` và `farm.pests.get(aloe.id)`; hook `farmBird()` hiện chỉ trả sprite chính hoặc `null`.

## Plan
- [x] 1. [khó] `shared/src/farm.ts` → đổi `FarmSave.birdTrip` sang kiểu chuyến chim mở rộng từ `FarmWorkerTripSave` với `secondPlotId?`; `shared/src/schema.ts` → thêm `FarmState.birdSecondPlotId` mặc định `-1`; `server/src/rooms/BobaShopRoom.ts` → `mirrorFarm` đồng bộ/reset field mới. `server/src/shop/Farm.ts` → `runBird` chốt tối đa hai ô có cây và sâu theo thứ tự hiện tại ở mốc xuất phát, dùng chung mốc đi/bắt/về, gọi `catchPlotPest` cho từng đích đúng tại `workAt`, không đổi đích kể cả khi sâu biến mất và xóa cả chuyến khi về. Giữ lịch mua/nâng cấp và nhịp kiểm tra hiện có. `server/src/persistence/ShopStore.ts` → `parseFarmSave` giữ `secondPlotId` chỉ nếu đích chính hợp lệ và đích phụ là ID nguyên trong vườn, khác đích chính; save cũ vẫn là chuyến đơn.
- [x] 2. [vừa] `client/src/scenes/FarmView.ts` → constructor tạo hai sprite; `renderBird` nội suy riêng mỗi đích theo cùng mốc, sprite chính dùng `farmBirdTextureKey(farm.birdLevel)`, sprite phụ dùng `FARM_BIRD_TEXTURE_KEY` (lửa); giữ quy tắc đổi hình cấp IV giữa chuyến. `hideBird()` ẩn cả hai. Giữ `birdRenderInfo()` cho sprite chính và thêm `birdsRenderInfo()` trả mảng sprite đang thấy `{ plotId, x, y, frame, textureKey }` theo thứ tự chính/phụ. `client/src/scenes/ShopScene.ts` → thêm `farmBirdsRenderInfo()` theo mẫu `farmBirdRenderInfo()`; `client/src/testHook.ts` → thêm `GameTestHook.farmBirds()` (hoặc thêm vào interface đang chứa `farmBird`), trả `[]` nếu chưa có vườn.
- [x] 3. [vừa] `tests/farm.spec.ts` → thêm T96 T1/T2 bên dưới; dùng hook `farmBirds()` kiểm tra sprite thật, giữ nguyên các test chuyến đơn T93/T94. Chạy `npx playwright test tests/farm.spec.ts -g 'T9[346] T[12]:'`.
- [x] 4. [vừa] `README.md` → sửa đoạn chim trong phần vườn; `AGENTS.md` → cập nhật Architecture/Codebase Map về đích phụ, hai sprite và tương thích save. Chạy `npm run typecheck` sau mỗi bước.

## Test cases
- [x] T1. Hai chim cùng bay, hai máy thấy cùng đích — giới hạn hai đích, màu lửa/băng, kho tăng đúng tại lúc bắt — tests/farm.spec.ts
  - Setup: Hai user mới, hai context. Save host cấp IV, kho sâu trống, không nhân công; ô 3/4/5 có nha đam mature và sâu; đặt `birdNextAt` đủ xa để hai phiên vào vườn trước lúc bay, cả ba cây kết thúc mature tại `birdNextAt + 7_000` để không hồi sâu sau khi bắt.
  - Steps: Vào vườn bằng helper cho cả hai; poll mốc chuyến và `farmBirds()` trong đoạn giữa xuất phát và `workAt`; poll trạng thái sau `workAt` nhưng trước khi cây hết mature, rồi kiểm tra lại sau `returnAt`.
  - Assert: Hai máy cùng thấy đích chính/phụ `3/4` và cùng bộ mốc; hai sprite ở vị trí khác nhau, màu theo đích `3: farm-bird-ice`, `4: farm-bird-fire`. Trước `workAt` kho = 0, cả ba ô còn sâu; sau `workAt` kho = 2, ô 3/4 hết sâu, ô 5 vẫn còn. Sau `returnAt` cả hai không còn sprite, đích phụ = `-1`, kho vẫn = 2.
- [x] T2. Chuyến đôi tiếp tục khi mở lại — bỏ qua đích đã hết sâu, không cộng lại khi vào phòng lần nữa — tests/farm.spec.ts
  - Setup: Một host mới; seed JSON cấp I, chuyến lưu đích chính 4/phụ 5, `departAt = now - 14_000`, `workAt = departAt + 4_000`, `returnAt = workAt + 5_800`, `birdNextAt = workAt`, `processedAt = departAt + 100`. Hai cây nha đam mature đến `workAt + 1_000`; ô 4 đã hết sâu do người chơi bắt (kho = 1, cooldown đến `workAt + 4_000`), ô 5 còn sâu.
  - Steps: Mở phòng/vườn và poll đến khi `processedAt >= returnAt`; chờ save JSON ghi nhận kho = 2 và không còn `birdTrip`; rời phòng rồi mở lại cùng user như T93 T2.
  - Assert: Sau catch-up và sau khi vào lại đều có kho = 2, hai ô hết sâu, đích chính/phụ `-1`, `farmBirds()` rỗng; chỉ đích 5 được cộng trong chuyến.

## Trạng thái hiện tại
Bước 1 hoàn tất: server chốt tối đa hai đích lúc xuất phát, xử lý cả hai tại `workAt` và xóa chuyến lúc về. `birdSecondPlotId` được đồng bộ về `-1` khi không có đích phụ; save cũ vẫn đọc được dưới dạng chuyến đơn.

Bước 2 hoàn tất: client hiển thị tối đa hai sprite, mỗi con bay đến đích riêng theo cùng bộ mốc. `farmBirds()` trả các sprite đang hiển thị theo thứ tự chính/phụ; `farmBird()` vẫn đọc sprite chính.

Bước 3 hoàn tất: T96 T1 kiểm tra hai context cùng thấy đích 3/4, chim băng/lửa ở hai vị trí khác nhau, chỉ hai sâu đầu được cộng tại `workAt` và cả hai sprite biến mất khi về. T96 T2 kiểm tra chuyến đôi lưu dở chỉ cộng đích còn sâu và không cộng lại sau khi mở phòng lần nữa.

Bước 4 hoàn tất: `README.md` mô tả chuyến một hoặc hai chim, màu theo cấp và cách mở lại chuyến đã lưu; `AGENTS.md` ghi rõ đích phụ, hai sprite và quy tắc đọc save cũ.

Selectors: `window.__GAME__.farmBirds()` và `window.__GAME__.farmBird()` (`client/src/testHook.ts`, bật bằng `?test=1`); `window.__GAME__.state.farm.{birdPlotId,birdSecondPlotId,birdDepartAt,birdWorkAt,birdReturnAt}` (`shared/src/schema.ts`). Sprite Phaser không có selector DOM riêng.

Lưu ý: Phương án giữ mốc mở khóa chim băng ở cấp IV; khi hai con cùng bay ở cấp IV sẽ là một băng và một lửa, không bốc thăm màu.

Lưu ý: Bước 4 chỉ cập nhật tài liệu; kết quả Playwright là từ bước 3. Mục Verify và ảnh chụp chưa được thực hiện.

## Test status
- Lần chạy cuối: Bước 4 — `npm run typecheck` PASS (server và client). Bước 4 không nêu spec Playwright nên không chạy Playwright.
- Playwright gần nhất: Bước 3 — `npx playwright test tests/farm.spec.ts -g 'T9[346] T[12]:'` PASS (5/5).
- Kết quả từng test:
  - T1: PASS — hai context cùng thấy đích 3/4 và sprite băng/lửa; kho tăng 0 → 2 tại lúc bắt, ô 5 giữ sâu, chuyến reset sau khi về.
  - T2: PASS — chuyến lưu đích 4/5 chỉ cộng sâu ở đích 5; kho giữ 2 và chuyến vẫn rỗng sau khi mở lại.
- Fail chi tiết: Không có.

## Verify
<!-- Chụp lúc cả hai chim đang bay với hai đích khác nhau ở cấp IV: .agents/screenshots/task-96-hai-chim.png. -->

- T1: PASS (spec, 2 context, sprite băng/lửa thật qua `farmBirds()`).
- T2: PASS (spec, catch-up và mở lại không cộng lại).
- `npm run typecheck` PASS; `npx playwright test tests/farm.spec.ts -g 'T9[346] T[12]:'` 5/5 PASS.
- Ảnh chụp: không chụp; sprite Phaser đã được spec kiểm tra bằng toạ độ/texture.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa: 1 (sửa type query trong spec sau lỗi parser trước khi test chạy)
- Model dùng:
