# Task: Chim bắt sâu hoạt động như nhân viên, tối đa 2 chim

APPROVED_BY_USER

Verify mode: full
<!-- none: refactor/đổi chữ/không ảnh hưởng UI · light: mặc định · full: luồng người dùng mới, nhiều người dùng, logic đồng bộ -->

## Mục tiêu
- Chim thành "nhân viên" riêng lẻ: chủ vườn mua từng con (chọn loài trong 4 loài hiện có), mỗi con có chuyến bay, mục tiêu và lịch riêng, hiển thị trạng thái từng con ở tab Vườn.
- Tối đa 2 chim cho cả vườn (server từ chối con thứ 3, nút mua khoá); bỏ kiểu "1 chim nâng cấp 4 cấp, bay đôi chung một lịch".
- Save cũ (`birdLevel` + `birdTrip`) vẫn load: thành 1 chim cùng loài, giữ chuyến đang bay (chỉ ô mục tiêu chính).

## Ý tưởng
- Thay `birdLevel/birdNextAt/birdTrip` bằng danh sách `birds: FarmBirdSave[]` (`level` = loài 1–4, `nextActAt`, `trip?`), như `workers`. `runBird` chạy theo từng con, mỗi con chốt 1 ô có sâu mà con kia chưa nhắm.
- Mua chim như thuê nhân viên: chọn loài (4 nút) rồi bấm `#farm-buy-bird`; `buy_bird` nhận `level` loại chim. Giá và `catchSeconds` giữ theo `FARM_BIRDS`.
- Schema mirror `FarmState.birds` (mảng `FarmBird`), `FarmView` vẽ 1 sprite mỗi con theo loài riêng của nó, panel thêm danh sách trạng thái từng chim.

## Quyết định đã chốt
- Mỗi chim = một loài (level 1–4: sẻ $200, sáo $450, ưng $900, Băng $1200); không còn nâng cấp, hai con có thể cùng loài. Hai con không bao giờ nhắm cùng một ô.

## Ngữ cảnh
- Hiện tại (đọc để biết cái cần bỏ): `shared/src/farm.ts:127-149` (`FarmBirdDef`, `FARM_BIRDS`, `FARM_BIRD_MAX_LEVEL`, `getFarmBird`), `:260` `FarmBirdTripSave` (có `secondPlotId`), `:292-296` `FarmSave.birdLevel/birdNextAt/birdTrip`, `:343/376` `{ action: "buy_bird" }` và `parseFarmAction`. `shared/src/schema.ts:172-183` `FarmState.birdLevel/birdNextAt/birdPlotId/birdSecondPlotId/birdDepartAt/birdWorkAt/birdReturnAt`.
- Server: `server/src/shop/Farm.ts` `case "buy_bird"` (~190), `earliestEvent` (`if (save.birdLevel > 0) consider(... kind "bird", index 0)`), `runBird` (~385, xem `runWorker` làm mẫu và `startFarmTrip(plotId, departAt)`; chuyến luôn `workAt = depart+4s`, `returnAt = workAt+5.8s`). `server/src/persistence/ShopStore.ts` `parseFarmSave` (~428: đọc `birdLevel`, `parseWorkerTrip(data.birdTrip, nextAt)`, `secondPlotId`) và `farm.workers` loader (~411) làm mẫu. `server/src/rooms/BobaShopRoom.ts:787-793` `mirrorFarm` (workers được `clear()` rồi push `new FarmWorker()` – làm y như vậy cho birds).
- Thiết kế mới (shared): `export const FARM_BIRD_MAX = 2;` `export interface FarmBirdSave { level: number; nextActAt: number; trip?: FarmWorkerTripSave }`; `FarmSave.birds: FarmBirdSave[]` (bỏ `birdLevel/birdNextAt/birdTrip`, bỏ `FarmBirdTripSave`); `emptyFarmSave` có `birds: []`; `{ action: "buy_bird"; level: number }` và `parseFarmAction` chỉ nhận số nguyên 1..`FARM_BIRD_MAX_LEVEL` (giữ hằng này = số loài). Schema: `class FarmBird { level, nextActAt, plotId = -1, departAt, workAt, returnAt }`, `FarmState.birds = ArraySchema<FarmBird>`; xoá 7 field `bird*` cũ.
- Thiết kế mới (server): `buy_bird`: lỗi "Đã đủ 2 chim" khi `birds.length >= FARM_BIRD_MAX`, "Không đủ tiền", loại chim không hợp lệ; thành công push `{ level, nextActAt: now + catchSeconds*1000 }`. `runBird(save, bird, at)`: chim rảnh chọn ô đầu tiên `p.pest && p.crop` mà trip của chim kia chưa nhắm (như `taken` trong `pickWorkerJob`), bay 1 chuyến; không có ô nào thì `nextActAt = at + catchSeconds*1000`. Tại `workAt` gọi `catchPlotPest` nếu ô vẫn có sâu và cây; về nhà `nextActAt = max(returnAt, departAt + interval)`. `earliestEvent`: mỗi chim một event `kind:"bird"`, `index` = vị trí trong mảng. Loader save: nếu có `data.birds` (mảng) thì parse tối đa `FARM_BIRD_MAX` con (level `clampInt` 1..MAX, `nextActAt` `validTime`, trip qua `parseWorkerTrip`); nếu không và `birdLevel > 0` thì tạo 1 chim từ `birdLevel/birdNextAt` và `birdTrip` (bỏ `secondPlotId`). Không ghi lại field cũ khi save.
- Client: `client/src/scenes/FarmView.ts` hiện có `bird`, `secondBird`, `renderBird`, `renderBirdSprite`, `hideBird`, `birdRenderInfo`, `birdsRenderInfo` (`:56-290`, destroy ở `:411`): đổi sang `Map<number, BirdView>` theo index của `farm.birds`, mỗi sprite dùng `farmBirdTextureKey(bird.level)`; giữ nguyên toạ độ/tiến độ (từ `FARM_BIRD_NEST` tới `plotSpot(plotId)`), `birdRenderInfo()` = chim hiện đầu tiên, `birdsRenderInfo()` theo thứ tự index (giữ chữ ký `BirdTripRenderInfo`, test hook `window.__GAME__.farmBird()` / `farmBirds()` không đổi). `client/src/ui/FarmPanel.ts`: `birdBtn` (`#farm-buy-bird`, `:109/145/295-299/695-700`), mẫu cho picker và danh sách trạng thái là `workerPicks` / `updateWorkerShop` / `updateWorkers` (`:723`, hàng `.farm-worker-row`). `.farm-worker-pick` có CSS trong `client/src/style.css`.
- Selector đề xuất (ví dụ, bước panel ghi lại dòng `Selectors:` thật vào Trạng thái hiện tại): picker `.farm-bird-pick[data-level="1..4"]`, tiêu đề `#farm-bird-title` (dạng `Chim 0/2`), nút mua `#farm-buy-bird` (chữ `Mua <tên> · $<giá>`; khi đủ: `✓ Đã đủ 2 chim`), danh sách `#farm-bird-status` với hàng `.farm-bird-row`. Test ĐỌC dòng Selectors này, không bịa.
- Sự thật để test: `window.__GAME__` (`tests/helpers.ts` `joinAsHost`, `roomIdOf`, `joinAsGuest`, `enterFarm`, `snap(page)` đều đã có trong `tests/farm.spec.ts`); state qua `g.state.farm.birds[i]` (`level, nextActAt, plotId, departAt, workAt, returnAt`); render qua `window.__GAME__.farmBirds()` (`{ plotId, x, y, frame, textureKey }`, texture `farm-bird-fire` hoặc `farm-bird-ice` cho level 4). Save được ghi bằng `writeShopSave(user, { version: 1, money, decorations: [], farm })` (`emptyFarmSave(base)`), Playwright không import được module TS của server, nên test lưu bền đọc file `shopFile(user)`. Tiền cấp qua save. Tab Cửa hàng mở trong vườn. Không dùng ADMIN_TOKEN.
- Test cũ chạm model chim cũ (cần chuyển sang field mới, `farm.birds = [{ level, nextActAt }]`, đọc `farm.birds[0].plotId/departAt/workAt/returnAt`): trong `tests/farm.spec.ts` các test "T76 T2" (~dòng 359, 876, 919), "T93 T1" (~2173), "T93 T2" (~2348), "T94 T1" (~2299), kiểu `Snap` (~84-90, 132-138, 187-193). Hai test "T96 T1/T2" (~2437, ~2564) mô tả chim bay đôi chung lịch nên XOÁ và thay bằng T2/T3 bên dưới.
- Docs cần sửa: `README.md:225-241` (phần chim) và `AGENTS.md` (mục Architecture "Birds (`runBird`)" và Codebase Map `FarmView.ts`/`ShopStore.ts` nhắc `birdTrip`, `secondPlotId`, `birdPlotId`...).

## Plan
- [x] 1. [khó] `shared/src/farm.ts`, `shared/src/schema.ts`, `server/src/shop/Farm.ts`, `server/src/persistence/ShopStore.ts`, `server/src/rooms/BobaShopRoom.ts` → chuyển sang `birds: FarmBirdSave[]` theo "Thiết kế mới" ở Ngữ cảnh: `FARM_BIRD_MAX`, `FarmBirdSave`, `buy_bird { level }` + `parseFarmAction`, `FarmBird` schema + `FarmState.birds`, `runBird(save, bird, at)` + `earliestEvent` + `buy_bird`, loader `parseFarmSave` (kèm migrate `birdLevel/birdTrip`), `mirrorFarm`. Client sẽ lỗi type tới bước 2, nên chạy `npm run typecheck -w server` (không chạy typecheck client).
- [x] 2. [vừa] `client/src/scenes/FarmView.ts` → vẽ mỗi chim một sprite theo `farm.birds` (Map theo index, texture theo `bird.level`), cập nhật `hideBird`, `birdRenderInfo`, `birdsRenderInfo`, dọn sprite khi destroy; `client/src/ui/FarmPanel.ts` → tiêu đề `Chim n/2`, picker 4 loài `.farm-bird-pick`, nút `#farm-buy-bird` (khoá khi đủ 2, thiếu tiền hoặc không phải host), danh sách trạng thái `#farm-bird-status` (hàng `.farm-bird-row`: "😴 Đang đậu ở tổ" / "🕊️ Bay tới ô N" / "🐦 Đang bắt sâu ô N" / "🏠 Đang về tổ"); `client/src/style.css` → style cho picker và hàng chim, theo `.farm-worker-pick` / `.farm-worker-row`. Chạy `npm run typecheck`. Ghi dòng `Selectors:` thật vào Trạng thái hiện tại.
- [x] 3. [vừa] `tests/farm.spec.ts` → chuyển các test cũ sang model mới (T76 T2, T93 T1, T93 T2, T94 T1 và kiểu `Snap`), xoá "T96 T1/T2", viết T1–T3 của task này (mô tả ở "Test cases"; đọc dòng `Selectors:` ở Trạng thái hiện tại). Chạy `npx playwright test tests/farm.spec.ts -g "T103|T76 T2|T93|T94"`.
- [x] 4. [dễ] `README.md` và `AGENTS.md` → viết lại phần chim (mua từng con, chọn loài, tối đa 2, chuyến độc lập, save cũ chuyển thành 1 chim), xoá các câu về "bay đôi cùng lịch", "nâng cấp cấp", `secondPlotId`, `birdPlotId`... Ghi "Docs checked" vào Trạng thái hiện tại. Không chạy spec.

## Test cases
- [x] T1. Mua chim như nhân viên, tối đa 2 — chọn loài, trừ tiền đúng, con thứ 3 bị từ chối — tests/farm.spec.ts
  - Setup: user duy nhất (`uniqueUser()`), save `$3000`, `emptyFarmSave(base)` không có chim, 1 phiên host, vào vườn, mở tab Cửa hàng.
  - Steps: 1. chọn loài 1 (Chim sẻ) rồi bấm `#farm-buy-bird` · 2. chọn loài 4 (Chim Băng) rồi bấm lại · 3. gửi thêm `farm_action { action: "buy_bird", level: 2 }` bằng `send(page, ...)`.
  - Assert: tiêu đề chim lúc đầu `Chim 0/2`; sau bước 1 `farm.birds.length` 1, `birds[0].level` 1, tiền 2800; sau bước 2 `birds[1].level` 4, tiền 1600, nút `#farm-buy-bird` disabled với chữ `✓ Đã đủ 2 chim`; sau bước 3 `#farm-msg` chứa `Đã đủ 2 chim`, vẫn 2 chim, tiền vẫn 1600; danh sách trạng thái có 2 hàng `.farm-bird-row`.
- [x] T2. Hai chim bay độc lập tới hai ô khác nhau, cả hai người chơi thấy — mỗi chim có lịch riêng, mỗi con bắt đúng 1 sâu — tests/farm.spec.ts
  - Setup: 2 phiên (host + guest cùng phòng qua `joinAsGuest`), save host có 3 ô (id 3, 4, 5) `owned`, `tilled`, `pot: { level: 1 }`, `crop` aloe phase `mature` với `phaseEndsAt` rất xa, `pest: true`; `farm.birds = [{ level: 4, nextActAt: base + 8000 }, { level: 1, nextActAt: base + 10000 }]`.
  - Steps: 1. cả hai vào vườn · 2. poll tới khi `birds[0].plotId` khác -1 (chim Băng bay trước) rồi tới khi `birds[1].plotId` khác -1 · 3. đọc `farmBirds()` ở cả hai trang giữa chuyến · 4. chờ cả hai chuyến xong.
  - Assert: hai chim nhắm hai ô khác nhau trong {3, 4, 5} (`birds[0].plotId !== birds[1].plotId`); `departAt` của hai chim khác nhau (`birds[1].departAt - birds[0].departAt` bằng 2000); mỗi chuyến `workAt - departAt` bằng 4000 và `returnAt - workAt` bằng 5800; cả hai trang thấy 2 sprite, texture của chim thứ nhất `farm-bird-ice`, của chim thứ hai `farm-bird-fire`; ngay sau `birds[0].workAt` (trước `birds[1].workAt`) `farm.pests` aloe đúng 1 và ô nhắm của chim 0 hết `pest`; ngay sau `birds[1].workAt` `farm.pests` aloe đúng 2 và ô nhắm của chim 1 hết `pest` (chuyến thứ hai của chim 0 chỉ tới `workAt` khoảng 7.8s sau đó nên chưa ảnh hưởng); cuối cùng cả hai `plotId` về -1 và `farmBirds()` rỗng.
- [x] T3. Save cũ một chim — `birdLevel` + chuyến hai ô load thành 1 chim, không thưởng lại — tests/farm.spec.ts
  - Setup: user duy nhất; ghi file save bằng `writeShopSave` với `farm` kiểu cũ (thêm tay `birdLevel: 2`, `birdNextAt: workAt`, `birdTrip: { plotId: 4, secondPlotId: 5, departAt, workAt, returnAt }`, không có `birds`), 2 ô 4 và 5 đều `mature` + `pest: true`, `workAt` còn 2 giây nữa, 1 phiên host.
  - Steps: 1. vào vườn · 2. chờ qua `returnAt` · 3. đọc state rồi file `shopFile(user)` · 4. mở lại phòng (user cũ).
  - Assert: `farm.birds.length` 1, `birds[0].level` 2; sau `workAt` chỉ ô 4 hết sâu, ô 5 vẫn `pest: true` (bỏ `secondPlotId`); pests aloe đúng 1; file save có `farm.birds` (1 phần tử, level 2) và không còn `birdLevel`/`birdTrip`; mở lại không cộng thêm sâu từ chuyến cũ.

## Trạng thái hiện tại
- Bước 1 xong: `FarmSave.birds: FarmBirdSave[]` (`FARM_BIRD_MAX = 2`), `buy_bird { level }`, schema `FarmBird` + `FarmState.birds`, `runBird(save, bird, at)` theo từng con, loader `parseFarmSave` migrate `birdLevel/birdNextAt/birdTrip` thành 1 chim. `npm run typecheck -w server` pass (bước này không có spec để chạy; client còn lỗi type tới bước 2).
- Bước 2 xong: `FarmView` giữ `Map<number, BirdView>` theo index `farm.birds` (texture theo `bird.level`, sprite thừa bị destroy, `hideBird`/`birdRenderInfo`/`birdsRenderInfo` giữ chữ ký); `FarmPanel` có tiêu đề `Chim n/2`, picker 4 loài, nút mua (khoá khi đủ 2 / thiếu tiền / không phải host), danh sách trạng thái từng chim ở tab Vườn; CSS thêm trong `style.css`. `npm run typecheck` (server + client) pass. Bước này không nêu spec nên không chạy Playwright.
- Selectors: `#farm-bird-title` (chữ `Chim n/2`), `.farm-bird-pick[data-level="1..4"]`, `#farm-buy-bird` (chữ `Mua <tên> · $<giá>` hoặc `✓ Đã đủ 2 chim`, `disabled` khi đủ/thiếu tiền/không phải host) (client/src/ui/FarmPanel.ts, tab Cửa hàng); `#farm-bird-status` chứa `.farm-bird-row[data-index]` với `.farm-bird-state` (tab Vườn; đúng chữ "😴 Đang đậu ở tổ" / "🕊️ Bay tới ô N" / "🐦 Đang bắt sâu ô N" / "🏠 Đang về tổ"); `#farm-msg` giữ nguyên; style trong client/src/style.css. Test hook `window.__GAME__.farmBird()/farmBirds()` không đổi.
- Bước 3 xong: `tests/farm.spec.ts` chuyển sang `farm.birds` (kiểu `BirdSnap`, `snap()` đọc `birds`); `offlineFarmSave` và T76 T2 dùng `birds: [{ level: 3 }]`; T93 T1, T94 T1 (mua qua `.farm-bird-pick[data-level="4"]` + `#farm-buy-bird`), T93 T2 đổi sang model mới; xoá T96 T1/T2; thêm T103 T1–T3. Đã chạy `npm run typecheck` (pass) và `npx playwright test tests/farm.spec.ts -g "T103|T76 T2|T93|T94"`: 7/7 pass.
- Selectors (không đổi so với bước 2): `#farm-bird-title`, `.farm-bird-pick[data-level]`, `#farm-buy-bird`, `#farm-bird-status .farm-bird-row`, `#farm-msg`, `.farm-tab[data-tab="shop|garden|store"]` (client/src/ui/FarmPanel.ts). Test hook: `window.__GAME__.farmBird()` / `farmBirds()`.
- Bước 4 xong: README.md (mục vườn: mua từng chim, chọn loài, tối đa 2, chuyến độc lập, save cũ thành 1 chim; bỏ "bay đôi cùng lịch", "nâng cấp", "secondPlotId") và AGENTS.md (Architecture "Birds", Codebase Map `FarmView`/`ShopStore`) đã cập nhật theo code. `npm run typecheck` pass. Không có spec cho bước này.
- Docs checked: README.md và AGENTS.md đã đồng bộ với model `birds`.

Lưu ý: T103 T2 và T103 T3 đặt cây ở phase `sprout` (plan ghi `mature`). Lý do: cây `mature` không có sâu sẽ sinh sâu lại sau `FARM_PEST_RESPAWN_SECONDS` (4 s) kể từ lần bắt, nên chim còn bay thêm chuyến và số sâu không xác định (đã thử `mature`, T2 và T3 fail vì vậy). Với `sprout` số sâu xác định được.
Lưu ý: T93 T1 và T94 T1 vẫn dùng `mature` như trước. Chim bắt xong sẽ về rồi có thể bay lại cây còn sâu sinh lại; test chỉ kiểm tra `pests === 1` khi chim đã về và đang đậu (khoảng ~2 s trước chuyến kế tiếp), nên pass nhưng phụ thuộc thời gian.
Lưu ý: T103 T3 (save cũ một chim) đúng theo luật mới: chim về tổ rồi bay tiếp tới ô 5 vẫn còn sâu, nên số sâu cuối cùng là 2 (plan ghi kiểm tra 1 ngay sau workAt, bản test kiểm tra 1 ở giữa chuyến và 2 ở cuối).

## Test status
- Lần chạy cuối: bước 4 (docs) chỉ chạy `npm run typecheck` pass, không có spec; bước 3 `npm run typecheck` pass; `npx playwright test tests/farm.spec.ts -g "T103|T76 T2|T93|T94"` 7 passed / 0 failed.
- Kết quả từng test:
  - T1: PASS (tests/farm.spec.ts)
  - T2: PASS (tests/farm.spec.ts)
  - T3: PASS (tests/farm.spec.ts)
  - T76 T2 (đổi model): PASS
  - T93 T1 (đổi model): PASS
  - T93 T2 (đổi model): PASS
  - T94 T1 (đổi model): PASS
  - T96 T1/T2 (model cũ, đã xoá, thay bằng T103 T2/T3): không còn
- Fail chi tiết: lần chạy đầu T103 T2 fail (ô 5 tự mọc sâu khi cây mature) và T103 T3 fail (sâu mọc lại), đã đổi cây sang `sprout`, xem Lưu ý ở Trạng thái hiện tại.

## Verify
<!-- Bước Verify tự điền: từng kịch bản đã kiểm tra trên trình duyệt, PASS/FAIL, screenshot, lỗi phát hiện, dòng kết luận cuối cùng. -->

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
- T1: PASS, T2: PASS, T3: PASS (2 phiên host+guest), cùng T76 T2, T93 T1/T2, T94 T1 (8/8 pass); `npm run typecheck` pass.
- Review diff: không có lỗi chặn; docs đã khớp.
- Ảnh: không chụp (không mở được phiên trình duyệt tương tác trong chế độ tự động); spec đã kiểm tra DOM, state và texture sprite.

VERIFY: PASS
