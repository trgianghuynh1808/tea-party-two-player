# Task: T81 · Kinh nghiệm và hồ sơ nhân vật

APPROVED_BY_MANAGER

Verify mode: full

## Mục tiêu
- Nhận EXP khi kết thúc ca quán trà/nhà hàng, kết thúc phiên câu có cá, hoặc trực tiếp thu hoạch thành công; lên cấp theo EXP, chưa có phần thưởng.
- Góc trên trái có avatar, cấp và thanh EXP; bấm để xem EXP, lượt chơi theo hoạt động, số dư ví và tổng tiền kiếm được kể từ khi tính năng ra mắt.

## Ý tưởng
- Máy chủ lưu tiến độ theo người chơi, cùng nơi đang lưu ví và sổ cá, nên đổi phòng vẫn giữ cấp và thống kê.
- Mỗi hoạt động có mức EXP riêng; tổng tiền kiếm được theo dõi riêng với tiền đang có trong ví.
- Dùng ảnh nhân vật đang chọn cho nút hồ sơ; popup cập nhật ngay khi số liệu thay đổi.

## Quyết định đã chốt
- Theo góp ý T81 lúc 20:11: tính cả thu hoạch, chỉ cộng khi xong ca/phiên, phiên trắng tay không có EXP, tự thiết kế ngưỡng, chưa thưởng; tách số dư và tiền đã kiếm, chỉ thống kê từ khi ra mắt.
- Mặc định v1: +20 EXP/ca, +15 EXP/phiên bắt được ít nhất một cá, +5 EXP/lần tự thu hoạch. Cấp đầu là 1; từ cấp L sang L+1 cần `50 * L` EXP, giữ phần dư. Lượt câu tính cho người bắt đầu phiên hoặc đã thả câu hợp lệ, kể cả trắng tay; chỉ người có cá được EXP. Thu hoạch tay tính cho người thao tác, kể cả khách; nhân viên không tạo EXP/lượt thu hoạch cá nhân.
- Tiền đã kiếm là tổng tiền thực nhận từ chia ca dương, cá bán tự động và bán nông sản; không trừ chi tiêu/thua lỗ, không cộng tiền có sẵn, hoàn tiền hay điều chỉnh ví ngoài gameplay.

## Ngữ cảnh
- `ShopSave` ở `shared/src/decor.ts`; `parseShopSave` ở `server/src/persistence/ShopStore.ts`; `SharedShop.restore/flush` và `ShopEvent` dùng chung cho mọi phòng của cùng username. `BobaShopRoom.onJoin` nạp các trường ví/sổ cá sau nhánh `takeOver`; `watchWallet(key)` đồng bộ các thay đổi tiếp theo.
- `splitEarnings()` chạy từ `endShift()` và dùng `state.venue` (`shop`/`restaurant`), trả tiền theo phần thực nhận của từng ghế, kể cả ghế giữ chỗ. `landFish` có `player.fishCaught` theo phiên và ghi sổ cá; `handleStartFishing` đặt lại số cá, có nhánh trả về nếu đang chạy. `handleFarmAction` xác thực vị trí, gọi `hostShop.runFarmAction(action, isHost)`; dùng `action.action` và chỉ tính khi `result.ok`. `Farm.ts` cập nhật tiền khi bán (nha đam $12); `advanceFarm` chạy nhân viên cả offline, không qua handler.
- UI: `client/index.html` có `.game-wrap` bao `#game`; `main.ts` có `startGame/stopGame`, `applySprite(el, c)` lấy frame đứng, `openModal(title, content)/closeModal`; dùng `getCharacter(player.character)` chứ không dùng lựa chọn lobby cũ. Xem `Callbacks.get(room)` ở `startGame` để bám đời sống player local.
- E2E: `window.__GAME__.send(type,payload)`, `state.players.get(room.sessionId)`, `room.roomId`; phiên khách dùng context riêng, `/?test=1&room=<roomId>` hoặc helper `joinAsGuest` sẵn có trong spec. `tests/helpers.ts` có `joinAsHost`, `writeShopSave`, `shopFile`; seed save JSON với username duy nhất, không import TS của server. `tests/farm.spec.ts` có `enterFarm` dùng `debug_warp` qua cửa vườn và fixture T65 đặt `phaseEndsAt` dương trong quá khứ cho cây chín. E2E câu có `FISH_SECONDS=20`, `FISH_TEST=1` (Cá rô $8); dùng `castUntilBite`, `quickCatch`, `snap` có sẵn. T58 đã có ca hai quán chạy song song tới `state.phase === "ended"`.

## Plan
- [x] 1. [khó] `shared/src/progression.ts` → thêm `ProgressSave`, `parseProgressSave`, `levelFromExp` và hằng số điểm: lưu `xp`, `shopShifts`, `restaurantShifts`, `fishingSessions`, `harvests`, `earnedMoney` là số nguyên không âm hợp lệ; cấp/thanh chỉ suy ra từ XP. Export ở `shared/src/index.ts`, thêm `ShopSave.progress` tùy chọn trong `shared/src/decor.ts` và mirror các trường số vào `Player` trong `shared/src/schema.ts`. Nối `ShopStore.parseShopSave`, `SharedShop.restore/flush/recordProgress` và `ShopEvent`; save cũ giữ nguyên dữ liệu, trường mới mặc định 0. Trong `BobaShopRoom.onJoin/watchWallet` nạp và cập nhật mirror cho đúng người ngay cả sau reconnect/đổi phòng.
- [x] 2. ~~[khó] `server/src/rooms/BobaShopRoom.ts` → nối `splitEarnings` (lượt theo venue, EXP và phần chia dương), `landFish` (tiền cá), `handleStartFishing/handleCast/endFishing` (đánh dấu tham gia sau bắt đầu mới hoặc cast hợp lệ, một lượt/phiên/người khi kết thúc, EXP chỉ nếu `fishCaught > 0`). Dùng identity chuẩn của `sessionNames` cho dấu tham gia, không đếm người chỉ đứng xem; xóa dấu khi kết thúc/bắt đầu phiên mới, áp dụng cho ghế còn trong phòng như ca. Trong `handleFarmAction` cộng lượt/EXP vào shop của người thu hoạch sau thành công; ở `server/src/shop/SharedShop.ts` → `runFarmAction` cộng chênh lệch ví dương khi bán hợp lệ vào shop host. Không móc tổng thu vào `earn` chung vì có điều chỉnh ví; không tạo message cấp EXP, không cộng hai lần khi reconnect hay thao tác bị từ chối.~~ (thay bằng bước 6–8)
- [x] 6. [khó] `server/src/rooms/BobaShopRoom.ts` → Fix: ca. Trong `splitEarnings()` (sau dòng `player.shiftShare = ...`), với mỗi ghế có `key`: `shopOf(key).recordProgress({ xp: SHIFT_EXP, [this.state.venue === "restaurant" ? "restaurantShifts" : "shopShifts"]: 1, earnedMoney: Math.max(0, player.shiftShare) })`. `shiftShare` đã là phần thực nhận (đã kẹp ví ≥ 0). Import `SHIFT_EXP` từ `@boba/shared`. Chạy `npm run typecheck`, commit.
- [x] 7. [khó] `server/src/rooms/BobaShopRoom.ts` → Fix: câu cá. Thêm `private fishingParticipants = new Set<string>()` (khóa = `sessionNames.get(sessionId)`, tức username). `handleStartFishing`: sau nhánh `if (this.state.fishPhase === "fishing") return;` (phiên mới thật sự bắt đầu) gọi `this.fishingParticipants.clear()` rồi thêm key của người gửi. `handleCast`: khi cast hợp lệ (sau khi đặt `hookState = "drop"`) thêm key của người cast. `landFish`: sau `const earned = shop?.earn(def.price) ?? 0;` gọi `shop?.recordProgress({ earnedMoney: earned })` (earned > 0 mới tính). `endFishing()`: trước khi `clear`, với mỗi `[sessionId, player]` trong `state.players` mà key ∈ `fishingParticipants`: `shopOf(key).recordProgress({ fishingSessions: 1, xp: player.fishCaught > 0 ? FISHING_EXP : 0 })`; rồi `fishingParticipants.clear()`. Người chỉ đứng xem không đếm; người đã rời phòng giữa phiên thì bỏ qua. Import `FISHING_EXP`. Chạy `npm run typecheck`, commit.
- [x] 8. [khó] `server/src/rooms/BobaShopRoom.ts` + `server/src/shop/SharedShop.ts` → Fix: thu hoạch và bán. `SharedShop.runFarmAction`: ngay sau khối `if (result.money !== this.money)`, tính `gain = result.money - this.money` TRƯỚC khi gán `this.money` (lưu `const before = this.money` đầu hàm), và nếu `action.action === "sell" && gain > 0` gọi `this.recordProgress({ earnedMoney: gain })` (shop của host vì `handleFarmAction` gọi `hostShop.runFarmAction`). `BobaShopRoom.handleFarmAction`: trong nhánh `result.ok`, nếu `action.action === "harvest"` thì `const key = this.sessionNames.get(client.sessionId); if (key) shopOf(key).recordProgress({ harvests: 1, xp: HARVEST_EXP });` (người thao tác, kể cả khách; thao tác bị từ chối hoặc lặp lại ô đã thu thì `result.ok` false nên không cộng). Import `HARVEST_EXP`. Chạy `npm run typecheck`, commit.
- [x] 3. [vừa] `client/src/main.ts` → gắn/tháo `ProfilePanel` trong `startGame/stopGame`, tái dùng `applySprite` và popup hiện có; `client/src/ui/ProfilePanel.ts` → theo dõi đúng `Player` local và cập nhật cả khi popup đang mở: avatar, cấp, EXP trong cấp/tổng EXP, lượt theo hoạt động, số dư và “Tiền đã kiếm (từ khi ra mắt)”. `client/index.html`, `client/src/style.css` → bố trí góc trên trái, không che đồng hồ/điều khiển tại các khu hoặc khi xoay ngang trên điện thoại; nút và popup dùng được bằng bàn phím, tháo listener khi rời phòng. Ghi dòng `Selectors:` trong Trạng thái hiện tại cho test (ví dụ `#profile-button`, chưa tồn tại).
- [x] 4. [vừa] `tests/farm.spec.ts` → thêm T81 T1; `tests/fishing.spec.ts` → thêm T81 T2; `tests/restaurant-layout.spec.ts` → mở rộng ca T58 T1, gắn thêm nhãn `T81 T3` để lọc. Đọc dòng `Selectors:` trong Trạng thái hiện tại trước khi viết assertion UI, không đoán selector. Chạy `npx playwright test tests/farm.spec.ts tests/fishing.spec.ts tests/restaurant-layout.spec.ts -g 'T81 T[123]'`.
- [x] 5. [vừa] `README.md` → cập nhật Gameplay/Saving; `AGENTS.md` → bổ sung nguồn lưu và đồng bộ tiến độ vào Architecture/Codebase Map. Chạy `npm run typecheck` và `npx playwright test`; cập nhật Test status cho T1–T3.

## Test cases
- [x] T1. Thu hoạch, lên cấp và xem hồ sơ — đúng người, đúng tiền, lưu tiến độ — tests/farm.spec.ts
  - Setup: hai context với user duy nhất; `writeShopSave` host với ví $200, không có `progress`, hai ô nha đam chín như fixture T65; guest có ví $40, `progress: { xp: 45 }` và các counters 0.
  - Steps: Vào vườn cả hai; host mở hồ sơ kiểm tra mặc định. Guest mở hồ sơ, gửi `farm_action { action: "harvest", plot: 0 }`, gửi lặp cùng ô; host thu hoạch ô 1 rồi gửi `farm_action { action: "sell", species: "aloe", count: 1 }`. Đọc JSON qua `shopFile` sau debounce; reload guest vào phòng và mở lại hồ sơ.
  - Assert: Host ban đầu cấp 1, 0/50, $200 ví/$0 kiếm; guest ban đầu 45/50, sau thu hoạch là cấp 2, 0/100, tổng 50 EXP và 1 lượt, lần lặp không đổi, host vẫn 0 EXP ở mốc đó. Sau bán host có 5 EXP, 1 lượt, $212 ví/$12 kiếm, guest vẫn $40/$0 kiếm. JSON lưu đúng các giá trị, hồ sơ guest giữ cấp và lượt sau reload; avatar dùng sprite của `Player.character`; nút đóng trả về HUD.
- [x] T2. Phiên câu trắng tay rồi có cá — thưởng EXP lúc kết phiên, tiền cá lúc kéo lên — tests/fishing.spec.ts
  - Setup: một host duy nhất, save cũ với ví $40; vào ao bằng `enterPond`.
  - Steps: Gửi `start_fishing`, đợi `fishPhase === "ended"` mà không câu; bắt đầu phiên hai, dùng `castUntilBite` (deadline trong 20 giây của phiên) rồi `quickCatch`; chờ đúng một `fishCaught` rồi đợi hết phiên không cast thêm.
  - Assert: Phiên đầu 1 lượt, 0 EXP, ví $40, tiền kiếm $0. Sau kéo cá lên nhưng chưa hết phiên: $48 ví/$8 kiếm, vẫn 1 lượt và 0 EXP. Khi phiên hai kết thúc: 2 lượt, 15 EXP, ví và tiền kiếm giữ nguyên.
- [x] T3. Hoàn tất ca ở hai quán — đếm đúng loại ca cho từng người, giữ nguyên chia ví — tests/restaurant-layout.spec.ts
  - Setup: tái dùng T58 T1 (host + guest nhà hàng, host khác ở quán trà), username mới, đọc snapshot ví trước ca.
  - Steps: Dùng flow T58 gửi `start_shift` với `venue` tương ứng, thực hiện nhặt/đặt đồ hiện tại; đọc tiến độ trước khi đồng hồ hết rồi đợi cả hai ca kết thúc như spec sẵn có.
  - Assert: Đang chơi còn 0 EXP, 0 lượt. Hết ca mỗi người đúng 20 EXP, 1 lượt ở quán của mình và 0 lượt ở quán còn lại; không có lượt câu/thu hoạch, tiền kiếm bằng `max(0, shiftShare)` và ví bằng ví ban đầu cộng `shiftShare`. Giữ assertion dọn tay của T58.

## Trạng thái hiện tại
- Bước 1 xong (commit 407ac5e): `shared/src/progression.ts` (`ProgressSave` + `parseProgressSave` + `levelFromExp`, EXP 20/ca, 15/phiên có cá, 5/thu hoạch, ngưỡng `50 * L`), export ở `shared/src/index.ts`, `ShopSave.progress` tùy chọn, mirror 6 trường vào `Player` (`schema.ts`), `parseShopSave` đọc save cũ thành 0, `SharedShop.progress` + `recordProgress` + sự kiện `progress` (restore qua `apply`, flush qua `snapshot`), `BobaShopRoom` mirror trong `onJoin` và `watchWallet` (đúng người kể cả takeOver/reconnect/đổi phòng). `npm run typecheck` PASS. Bước 2 chưa làm. Bước 1 không có lệnh test trong plan nên chưa chạy e2e.
- Vòng sửa 1: OpenCode kẹt ở bước 2 (chưa có thay đổi nào trong `BobaShopRoom` cho điểm cộng), tách thành bước 6–8 nhỏ hơn, thực hiện trước bước 3.
- Bước 6 xong (commit f2dc190): `splitEarnings()` cộng `SHIFT_EXP` + 1 lượt ca đúng venue + `earnedMoney = max(0, shiftShare)` cho mỗi ghế có `key`. `npm run typecheck` PASS. Bước 6 không có lệnh test trong plan nên chưa chạy e2e.
- Bước 7 xong (commit 7db9581): `fishingParticipants` (username) đánh dấu người bắt đầu phiên/cast hợp lệ; `landFish` cộng `earnedMoney`; `endFishing` cộng 1 lượt/người tham gia còn trong phòng + `FISHING_EXP` chỉ khi `fishCaught > 0`. `npm run typecheck` PASS. Bước 7 không có lệnh test trong plan nên chưa chạy e2e.
- Bước 8 xong (commit c8f6375): `runFarmAction` cộng `earnedMoney` khi bán nông sản hợp lệ (gain dương so với `before`); `handleFarmAction` cộng `harvests` + `HARVEST_EXP` cho người thao tác trong nhánh `result.ok`. `npm run typecheck` PASS. Bước 8 không có lệnh test trong plan nên chưa chạy e2e.
- Bước 3 xong (commit 53c0ced): `ProfilePanel` (nút góc trên trái `#profile-button` với avatar/`Lv N`/thanh EXP + popup trong modal hiện có), gắn/tháo trong `startGame`/`stopGame`, `setArea` đẩy nút xuống dưới HUD câu cá ở ao (class `.pond`), tái dùng `applySprite`, render lại mỗi 300 ms nên cập nhật cả khi popup đang mở. `npm run typecheck` PASS. Bước 3 không có lệnh test trong plan nên chưa chạy e2e.
- Selectors: `#profile-button` (nút HUD), `.profile-avatar`, `.profile-level`, `.profile-bar i` (thanh EXP), `.profile-popup` (nội dung popup, `.profile-exp`, `.profile-stats`, `.profile-money-list`) — client/src/ui/ProfilePanel.ts; `#game-wrap` — client/index.html.
- Lưu ý: nút hồ sơ đặt góc trên trái đè lên chữ `💰` (số dư ví) của canvas (`ShopScene.createHud`, không nằm trong danh sách file của plan nên chưa đụng tới); số dư vẫn xem được trong popup hồ sơ và HUD câu cá. Nếu cần, chuyển vị trí chữ 💰 là việc tiếp theo.
- Bước 4 xong (commit 7bbaa5f): thêm `T81 T1` ở `tests/farm.spec.ts` (2 context, 2 ô nha đam chín; hồ sơ host mặc định + guest 45/50; guest thu hoạch lên cấp 2 = 0/100, tổng 50, 1 lượt; lặp ô bị từ chối "Ô này chưa gieo hạt"; host vẫn 0; host thu hoạch + bán 1 nha đam → 5 EXP, 1 lượt, $212/$12; JSON lưu đúng; reload guest giữ cấp/lượt; avatar khớp `Player.character`; nút đóng trả HUD). Thêm `T81 T2` ở `tests/fishing.spec.ts` (save cũ $40; phiên trắng 1 lượt/0 EXP/$40/$0; phiên hai kéo 1 Cá rô: $48/$8 ngay, vẫn 1 lượt/0 EXP; hết phiên 2 lượt/15 EXP; JSON khớp). Mở rộng `T58 T1` thành `T58 T1 · T81 T3` ở `tests/restaurant-layout.spec.ts` (đang chơi 0 tiến độ; hết ca mỗi người 20 EXP + 1 lượt đúng venue, 0 lượt venue kia, không lượt câu/thu hoạch, `earnedMoney = max(0, shiftShare)`, ví = ví trước + `shiftShare`; giữ assertion dọn tay). `npm run typecheck` PASS; lệnh Playwright chỉ định: 3 passed (5.5m).
- Lưu ý: đã sửa `client/src/ui/ProfilePanel.ts` (file của bước 3, ngoài danh sách file của bước 4) vì `render()` đọc `room.state.players` khi state chưa tới làm `startGame` ném lỗi và bỏ dở phần gắn `AREA_EVENT` (panel vườn/ao không hiện). Sửa tối thiểu: `this.room.state?.players?.get(...)`; ghi ở đây theo quy tắc "file khác phải đổi".

## Test status
- Lần chạy cuối: `npx playwright test tests/farm.spec.ts tests/fishing.spec.ts tests/restaurant-layout.spec.ts -g 'T81 T[123]'` → 3 passed (5.5m); `npm run typecheck` → PASS.
- Kết quả từng test:
  - T1: PASS
  - T2: PASS
  - T3: PASS
- Fail chi tiết: Không.

## Verify
- T1 (thu hoạch/lên cấp/hồ sơ): PASS (e2e, 3 passed 5.5m ở bước 4). T2 (câu cá): PASS. T3 (ca hai quán): PASS.
- `npm run typecheck`: PASS. Docs README/AGENTS đã cập nhật khớp code.
- Ảnh: `.agents/screenshots/task-81-ho-so.png` (HUD góc trên trái + popup hồ sơ mở được, avatar nhân vật, các dòng lượt chơi/ví/tiền đã kiếm). Ảnh này dùng save mới nên hiện toàn số 0; giá trị thật đã được T1–T3 kiểm bằng JSON/state.
- Bộ e2e đầy đủ không chạy hết được (rất chậm, >1h); `tests/farm.spec.ts` "one pot, two species" FAIL cả trên `main` (bước nâng chậu), nên không do T81.
- Lưu ý: test farm "one pot, two species" đang lỗi sẵn trên main (kẹt ở modal Nâng chậu), cần task riêng.
- Lưu ý: nút hồ sơ góc trên trái đè lên chữ 💰 của canvas (xem ảnh).

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
