# Task: Nàng tiên cá VIP trong hồ cá (T112)

APPROVED_BY_MANAGER

Verify mode: full
<!-- none: refactor/đổi chữ/không ảnh hưởng UI · light: mặc định · full: luồng người dùng mới, nhiều người dùng, logic đồng bộ -->

## Mục tiêu
- Thêm "Nàng tiên cá" là cá VIP trong hồ: thỉnh thoảng xuất hiện một lúc rồi biến mất, câu được, bán giá rất cao vào ví người câu.
- Cách câu riêng: không dùng thanh vùng xanh mà là minigame "bắt nhịp" (nhấn Space/nút đúng lúc vòng sáng khớp) — không phụ thuộc cấp cần.
- Có sprite (từ sheet người dùng gửi), có trong sổ cá (mục VIP), thông báo khi nàng xuất hiện.

## Ý tưởng
- Loại cá mới `nang_tien_ca`, tier mới `vip`, không nằm trong random thường (weight 0, không tính vào `FISH_COUNT`); server hẹn giờ cho nàng xuất hiện 50–100 s một lần, ở lại 40 s rồi lặn mất. Mồi chạm nàng là cắn luôn (không roll theo cần).
- Khi cắn, thay thanh kéo bằng "bắt nhịp": 6 nhịp cách nhau 1.1 s, mỗi nhịp có cửa sổ ±0.3 s, đủ 4 nhịp trúng thì bắt được, trượt 3 nhịp thì nàng bỏ đi. Server chấm bằng cạnh nhấn của message `reel` hiện có (không thêm message mới ngoài debug).
- Client: vòng sáng thu nhỏ dần về vòng đích theo `duetBeatIn`, chớp xanh/đỏ mỗi nhịp, sprite 4 khung bơi, nhãn vàng "Nàng tiên cá · VIP".

## Quyết định đã chốt
-

## Ngữ cảnh
- Ảnh người dùng: `.agents/attachments/T112/req-1.jpg` (896x1200, JPEG nền TRẮNG, không trong suốt). Là lưới 4x4 = 16 khung (mỗi ô ~224x300) pixel-art nàng tiên cá mũ phù thủy tím, đuôi tím, tay cầm cầu xoáy xanh. Hàng 1 (4 khung): bơi sang PHẢI (đầu bên phải, đuôi bên trái, tay phải cầm cầu). Hàng 2: bơi sang TRÁI (ảnh lật). Hàng 3-4: quay mặt thẳng, cầu ở tay phải / trái (không dùng bản này). Dev PHẢI copy ảnh vào `client/assets-src/sheets/mermaid-t112.jpg` (thư mục đính kèm bị xoá khi ship).
- Tool cắt tham khảo: `client/assets-src/tools/cut_fish.py` (pillow/numpy/scipy, venv `/tmp/sprite-venv`, đọc header trước khi chạy). Sheet này nền trắng nên tách nền bằng ngưỡng gần-trắng + flood fill từ viền. Kết quả: `client/public/assets/fish/nang_tien_ca.png` (khung hàng 1 cột 1, cắt sát, nhìn phải; dùng làm icon FishGuide và texture tĩnh) và `client/public/assets/fish/nang_tien_ca_swim.png` (dải ngang 4 khung hàng 1, mọi khung cùng kích thước ô, đã canh giữa theo trọng tâm để không giật). Test T22 hiện có (`tests/fishing.spec.ts`) yêu cầu mỗi `FISH` có `assets/fish/<id>.png` trả 200 image/png và một `.fish-guide-row[data-fish]` có `img.fish-guide-icon`.
- `shared/src/fishing.ts`: `FishTier`, `FISH_TIERS`, `TIER_LABELS`, `REEL_DIFFICULTY` là `Record<FishTier,…>` (thêm `vip`: tier label "VIP"); `RODS[].bite` mảng 5 phần tử theo `FISH_TIERS` → `biteChance` phải trả `rod.bite[index] ?? 0` cho `vip`. `PondView.TIER_LOOK` cũng là Record theo tier. `FishDef` thêm `vip?: true`. Thêm vào `FISH` cuối: `{ id: "nang_tien_ca", name: "Nàng tiên cá", tier: "vip", price: 2500, hold: 10, speed: 70, weight: 0, vip: true }`. `pickFishSpecies` bỏ qua `vip`. Hằng số mới (shared): `MERMAID_APPEAR_MIN=50`, `MERMAID_APPEAR_MAX=100` (s), `MERMAID_STAY=40`, `DUET_BEATS=6`, `DUET_FIRST_BEAT=1.5`, `DUET_BEAT_GAP=1.1`, `DUET_WINDOW=0.3`, `DUET_HITS_NEEDED=4`, `DUET_MAX_MISSES=3`, `DUET_LEAD=1.0` (client: vòng sáng bắt đầu thu nhỏ trước nhịp 1 s).
- `shared/src/schema.ts` `Player` (khối Fishing) thêm: `duetActive: boolean`, `duetBeatIn: number` (giây tới tâm nhịp kế tiếp, âm trong cửa sổ trễ; 0 ở chế độ easy), `duetBeat: number` (số nhịp đã chấm), `duetHits: number`, `duetSeq: number` (+1 mỗi nhịp được chấm), `duetLast: string` ("hit"|"miss"|""). `shared/src/index.ts`: thêm `Messages.DebugSpawnMermaid = "debug_spawn_mermaid"` (chỉ DEBUG_WARP=1, không payload).
- `server/src/rooms/BobaShopRoom.ts` (khối Fishing, ~dòng 1143–1450): `updateFishing(dt)` (bơi + gọi `updateHookDrop/Rise/Reel`), `spawnFish()`, `removeFish(id)`, `tryHookFish` (roll `biteChance` — nàng bỏ roll, luôn cắn; FISH_TEST cũng cắn), `startReelZone`, `updateHookReel` (ở đây rẽ nhánh sang `updateHookDuet` khi cá trên mồi là `vip`), `landFish` (bán `def.price` vào ví người câu, `recordCatch`, `bestCatch`; hiện còn `spawnFish()` thay cá — với nàng thì KHÔNG spawn thay), `loseHook` (`escapeSeq++`), `clearHook`, `endFishing` (dọn nàng + đặt lại hẹn giờ), `handleReel` (set `reelHolding`; thêm đếm cạnh nhấn lên `duetTaps` cho phiên đang duet, để nhấn-thả nhanh trong cùng tick không mất), `handleStartFishing` (đặt hẹn giờ ngẫu nhiên đầu phiên), `handleDebugReelMode` + `reelReal` (cờ test chế độ thật). Mẫu kiểu cũ: `FISH_TEST` = chế độ dễ (xem `startReelZone`).
- Quy tắc chấm (server): chế độ thật (không FISH_TEST, hoặc `reelReal`): đồng hồ `clock` từ lúc cắn; tâm nhịp i = `DUET_FIRST_BEAT + i*DUET_BEAT_GAP`; một nhấn trong ±`DUET_WINDOW` = hit; nhấn quá sớm bị bỏ qua (không phạt); qua tâm+window không nhấn = miss. `hits >= DUET_HITS_NEEDED` → `landFish`; `misses >= DUET_MAX_MISSES` → `loseHook`. Sau khi kết thúc (thắng hay thua) nàng bị `removeFish` (lặn mất) và hẹn giờ lần xuất hiện kế tiếp. Chế độ dễ (`FISH_TEST` và KHÔNG `reelReal`): mỗi nhấn = hit cho nhịp kế tiếp chưa chấm, không có miss do hết giờ, `duetBeatIn = 0`; an toàn 25 s (`REEL_TIMEOUT`). Trong `FISH_TEST` KHÔNG tự hẹn giờ xuất hiện (để các test cũ về `fishSize === FISH_COUNT` giữ nguyên) và nàng đứng yên (speed 0).
- `debug_spawn_mermaid` (chỉ DEBUG_WARP=1, khi `fishPhase === "fishing"`): sinh nàng tại `x = player.x`, `y = WATER.top + 10` để thả câu (`cast`) chạm ngay (mồi rơi từ `WATER.top`, `HOOK_RADIUS = 18`); cá thường spawn ở y >= WATER.top+40 nên không cắn trước. Bỏ qua nếu nàng đã có trong hồ.
- Client: `client/src/scenes/PondView.ts` (`preloadPondTextures` nạp ảnh `fish_<id>` theo `FISH` — nàng thêm `load.spritesheet` cho `nang_tien_ca_swim.png`; `createFishView` dựng container + label; `TIER_LOOK`; `FISH_FACING` mặc định 1 = nhìn phải, container tự lật theo `dir`). `client/src/ui/FishGuide.ts` nhóm theo `FISH_TIERS` nên tự có mục "VIP" khi `TIER_LABELS.vip` có (kiểm tra nơi nào còn liệt kê tier cố định). `client/src/ui/FishingPanel.ts`: `#fishing-reel` hiện thanh tiến độ/vùng xanh; khi `me.duetActive` ẩn phần đó và hiện khối `#fishing-duet`; toast `#fishing-toast` có `TOAST_MS`, `catchSeq`/`escapeSeq` đã có. Space đã gửi `Messages.Reel {holding}` theo cạnh (`ShopScene.handlePondAction`), nút `#fishing-hold` cũng vậy → không đổi `ShopScene`. CSS ở `client/src/style.css` (tìm `reel-zone`).
- Sự thật để test: `tests/fishing.spec.ts` đã có helper `snap`, `send`, `warp`, `enterPond`, `joinAsHost`, `uniqueUser` và `FISH` import từ `@boba/shared`; `snap` đọc `__GAME__.state` (schema thô) nên chỉ cần thêm field vào `PlayerSnap` (`duetActive, duetBeat, duetHits, duetLast, escapeSeq, catchSeq`) và `species` đã có trong `FishSnap`. `window.__GAME__.send(type, payload)`, `room.sessionId`. Server test chạy `FISH_SECONDS=20 FISH_TEST=1 DEBUG_WARP=1` (xem `playwright.config.ts`). `debug_reel_mode {real:true}` bật chế độ thật cho phiên của người gửi. Playwright không import được module TS của server. Tiền người câu = `me.money` (lúc đầu 0); giá nàng đọc từ `getFish("nang_tien_ca")!.price` (import từ `@boba/shared`).
- Selectors UI (ví dụ, chưa tồn tại): `#fishing-duet`, `#duet-ring`, `#duet-pulse`, `#duet-score`, `#duet-hint`. Bước test ĐỌC dòng "Selectors:" trong "Trạng thái hiện tại" (bước giao diện ghi lại khi xong).

## Plan
- [x] 1. [khó] `shared/src/fishing.ts` (+ `shared/src/schema.ts`, `shared/src/index.ts`): thêm tier `vip` (FishTier, FISH_TIERS, TIER_LABELS, REEL_DIFFICULTY, `biteChance` dùng `?? 0`), `FishDef.vip`, loài `nang_tien_ca`, các hằng số `MERMAID_*`/`DUET_*`, `pickFishSpecies` bỏ qua vip; các field `duet*` trên `Player`; `Messages.DebugSpawnMermaid`. Chạy `npm run typecheck` (sửa các Record theo tier ở client nếu typecheck báo, ví dụ `PondView.TIER_LOOK` thêm `vip`).
- [x] 2. [khó] `server/src/rooms/BobaShopRoom.ts` → khối Fishing: hẹn giờ xuất hiện (`spawnMermaid`, bỏ qua khi `FISH_TEST`), nàng luôn cắn trong `tryHookFish`, `updateHookReel` rẽ sang `updateHookDuet` (chấm nhịp thật + chế độ dễ như Ngữ cảnh, cập nhật `duet*`), `handleReel` đếm cạnh nhấn, `landFish`/`loseHook`/`clearHook`/`endFishing`/`handleStartFishing` xử lý nàng (không spawn thay, lặn mất sau khi kết thúc, đặt lại hẹn giờ), message `debug_spawn_mermaid` trong khối DEBUG_WARP. Chạy `npm run typecheck`.
- [x] 3. [vừa] `client/assets-src/tools/cut_mermaid.py`: copy ảnh đính kèm vào `client/assets-src/sheets/mermaid-t112.jpg`, viết tool cắt (header giải thích cách chạy như `cut_fish.py`), chạy để tạo `client/public/assets/fish/nang_tien_ca.png` và `client/public/assets/fish/nang_tien_ca_swim.png` (nền trong suốt, 4 khung đều nhau). Mở ảnh kết quả kiểm tra bằng mắt: không còn viền trắng, khung không lệch.
- [x] 4. [vừa] `client/src/scenes/PondView.ts` (+ `client/src/ui/FishGuide.ts` nếu cần): nạp spritesheet nàng, `createFishView` vẽ sprite 4 khung lặp (anim bơi), cao ~64 px, quầng sáng nhẹ và nhãn vàng "🧜‍♀️ Nàng tiên cá · VIP"; `TIER_LOOK.vip`; FishGuide hiện mục VIP với icon `nang_tien_ca.png`. Chạy `npm run typecheck`.
- [x] 5. [vừa] `client/src/ui/FishingPanel.ts` (+ `client/src/style.css`): khối `#fishing-duet` (vòng đích `#duet-ring`, vòng sáng `#duet-pulse` thu nhỏ theo `duetBeatIn`/`DUET_LEAD`, `#duet-score` "Nhịp n/6 · Trúng h/4", `#duet-hint`, chớp xanh/đỏ khi `duetSeq` đổi theo `duetLast`), hiện khi `me.duetActive` (ẩn thanh tiến độ/vùng xanh), nút `#fishing-hold` đổi chữ "🎵 NHỊP!" khi duet; toast "🧜‍♀️ Nàng tiên cá xuất hiện! Thả câu trúng nàng rồi bắt nhịp" khi trong `state.fish` mới có loài `nang_tien_ca` (poll mỗi 100 ms). Khi xong GHI vào "Trạng thái hiện tại" một dòng `Selectors:` với id thật. Chạy `npm run typecheck`.
- [x] 6. [vừa] `tests/fishing.spec.ts`: thêm T1–T3 bên dưới, đặt tên test dạng `T112 T1: ...` (như `T30 T1:` hiện có) để `-g "T112"` lọc đúng (mở rộng `PlayerSnap`/`snap`, ĐỌC dòng `Selectors:` trong Trạng thái hiện tại). Chạy `npx playwright test tests/fishing.spec.ts -g "T112"`; đồng thời `npx playwright test tests/fishing.spec.ts -g "T22"` để chắc T22 vẫn qua với loài mới.
- [x] 7. [dễ] `README.md` (+ `AGENTS.md`): mô tả Nàng tiên cá VIP (xuất hiện, bắt nhịp, giá 2500, mục VIP trong sổ cá), thêm `debug_spawn_mermaid` vào phần debug nếu README/AGENTS có liệt kê `debug_warp`/`debug_reel_mode`, ghi `nang_tien_ca` + tool `cut_mermaid.py` vào Codebase Map. Ghi "Docs checked" vào Trạng thái hiện tại.

## Test cases
- [x] T1. Bắt nhịp thành công — nhấn đủ nhịp thì bắt được nàng, tiền vào ví — tests/fishing.spec.ts
  - Setup: 1 phiên, `joinAsHost(page, uniqueUser())`, `enterPond`, `send(start_fishing)`, đợi `fishPhase === "fishing"` (server FISH_TEST: chế độ dễ, nàng đứng yên).
  - Steps: 1. `send(debug_spawn_mermaid)` · 2. `send(cast)` · 3. đợi `me.hookState === "reel"` · 4. lặp 4 lần: `send(reel,{holding:true})`, `send(reel,{holding:false})`, đợi `me.duetBeat` tăng 1.
  - Assert: sau bước 1 `fish` có một con `species === "nang_tien_ca"` (và `fishSize === FISH_COUNT + 1`); sau bước 3 `me.duetActive === true` và `#fishing-duet` visible; sau 4 nhấn `me.duetHits === 4`; rồi `me.fishCaught === 1`, `me.money === getFish("nang_tien_ca")!.price`, `me.lastCatch === "nang_tien_ca"`, `hookState === ""`, `fish` không còn nàng (`fishSize === FISH_COUNT`), `#fishing-toast` chứa "Nàng tiên cá".
- [x] T2. Trượt nhịp — không nhấn thì nàng bỏ đi, không có tiền — tests/fishing.spec.ts
  - Setup: như T1 nhưng sau khi bắt đầu phiên gửi `send(debug_reel_mode,{real:true})` (chấm theo thời gian thật).
  - Steps: 1. `send(debug_spawn_mermaid)` · 2. `send(cast)` · 3. đợi `hookState === "reel"` · 4. KHÔNG nhấn gì, đợi tối đa 10 s.
  - Assert: `me.duetActive === true` lúc cắn; sau đó `me.escapeSeq` tăng thêm 1, `me.hookState === ""`, `me.fishCaught === 0`, `me.money === 0`, `fish` không còn nàng, `me.duetActive === false`.
- [x] T3. Sổ cá và tài nguyên — loài VIP có sprite, nằm trong mục VIP của sổ cá và không bị random vào hồ thường — tests/fishing.spec.ts
  - Setup: 1 phiên, vào hồ, `start_fishing`.
  - Steps: 1. GET `assets/fish/nang_tien_ca.png` và `assets/fish/nang_tien_ca_swim.png` (cùng cách T22: `page.request.get(new URL(..., page.url()).href)`) · 2. đọc danh sách `fish` ngay sau khi phiên bắt đầu · 3. đọc `.fish-guide-row[data-fish="nang_tien_ca"]`.
  - Assert: cả hai PNG status 200 `image/png`; `fishSize === FISH_COUNT` và không con nào `species === "nang_tien_ca"` (không tự xuất hiện); hàng sổ cá tồn tại, có `img.fish-guide-icon`, nằm dưới tiêu đề tier chứa chữ "VIP".

## Trạng thái hiện tại
Bước 1 xong: tier `vip`, loài `nang_tien_ca`, hằng số `MERMAID_*`/`DUET_*`, field `duet*` trên `Player`, `Messages.DebugSpawnMermaid`; `PondView.TIER_LOOK.vip` thêm để typecheck qua. `npm run typecheck` PASS. Bước 1 không nêu spec nên không chạy Playwright.
Bước 2 xong (`server/src/rooms/BobaShopRoom.ts`): hẹn giờ/`spawnMermaid`/`updateMermaid` (bỏ qua hẹn giờ khi FISH_TEST, nàng đứng yên), nàng luôn cắn, `startDuet`/`updateHookDuet` (chế độ thật + dễ), `handleReel` đếm cạnh nhấn, `landFish`/`loseHook`/`clearHook`/`endFishing`/`handleStartFishing` xử lý nàng, message `debug_spawn_mermaid`. `npm run typecheck` PASS. Bước 2 không nêu spec nên không chạy Playwright (spec T1–T3 ở bước 6).
Lưu ý: các field `duetHits/duetBeat/duetLast` được giữ nguyên sau khi kết thúc duet (chỉ `duetActive`/`duetBeatIn` bị reset) để test/toast đọc được kết quả; chúng được đặt lại khi duet mới bắt đầu.

Bước 3 xong: `client/assets-src/tools/cut_mermaid.py` (chạy `python3 client/assets-src/tools/cut_mermaid.py`, cần pillow/numpy/scipy), ảnh nguồn `client/assets-src/sheets/mermaid-t112.jpg`; tạo `client/public/assets/fish/nang_tien_ca.png` (227x242, hàng 1 khung 1, nhìn phải) và `nang_tien_ca_swim.png` (960x267, 4 khung 240x267 đã canh giữa theo trọng tâm). Đã xem ảnh trên nền xanh: không còn viền trắng, các khung không lệch. Frame lớn (240x267) nên PondView phải scale xuống ~64 px cao. `npm run typecheck` PASS; bước 3 không có spec.

Bước 4 xong (`client/src/scenes/PondView.ts`): nạp spritesheet `fish_nang_tien_ca_swim` (khung 240x267), `createFishView` dựng quầng sáng nhấp nháy + sprite 4 khung lặp (6 fps) cao 64 px, nhãn vàng "🧜‍♀️ Nàng tiên cá · VIP"; `TIER_LOOK.vip` đã có từ bước 1. `FishGuide.ts` không cần sửa (nhóm theo `FISH_TIERS`, nên tự có mục VIP với icon `nang_tien_ca.png`). `npm run typecheck` PASS; bước 4 không có spec (T3 ở bước 6).

Bước 5 xong (`client/src/ui/FishingPanel.ts`, `client/src/style.css`): khối duet thay thanh tiến độ/vùng xanh khi `me.duetActive`, vòng sáng thu nhỏ theo `duetBeatIn`/`DUET_LEAD`, chớp xanh/đỏ khi `duetSeq` đổi, nút giữ đổi chữ "🎵 NHỊP!", toast nàng xuất hiện (poll 100 ms) và toast cắn câu riêng cho nàng. `npm run typecheck` PASS; bước 5 không nêu spec nên không chạy Playwright (T1–T3 ở bước 6).
Selectors: #fishing-reel, #fishing-duet, #duet-ring, #duet-pulse, #duet-score, #duet-hint, #fishing-hold (chữ "🎵 NHỊP!" khi duet), #fishing-toast (client/src/ui/FishingPanel.ts; CSS `.fishing-duet`/`.duet-ring`/`.duet-pulse` trong client/src/style.css); ring thêm class `duet-hit`/`duet-miss` ~300 ms sau mỗi nhịp.
Lưu ý: giao diện duet và sprite nàng đã xem bằng mắt ở Verify; chưa có test tự động cho trường hợp nhấn trúng nhịp thật theo thời gian (chỉ chế độ dễ trong T1 và trượt nhịp thật trong T2).

Bước 6 xong (`tests/fishing.spec.ts`, cuối file, khối "T112"): thêm `escapeSeq, catchSeq, duetActive, duetBeat, duetHits, duetLast` vào `PlayerSnap`/`snap`; viết T112 T1–T3 theo plan. `npm run typecheck` PASS. `npx playwright test tests/fishing.spec.ts -g "T112"` → 3 passed; `-g "T22"` → 2 passed.
Lưu ý: T112 T1–T3 kiểm tra logic và dữ liệu (state, ví, toast, sổ cá, PNG), chưa chụp ảnh/kiểm tra hình thức duet; phần đó để Verify.
Lưu ý: T112 T1 không warp trước cast (cast dùng `player.x`, spawn nàng ngay dưới người chơi); nếu test hỏng do vị trí người chơi thì xem `handleCast` trước.

Bước 7 xong (docs): `README.md` (mục Nàng tiên cá VIP trong "Fishing pond", phím NHỊP trong Controls, lệnh `debug_spawn_mermaid` và ghi chú FISH_TEST trong Dev options; số loài ghi rõ 15 thường + 1 VIP); `AGENTS.md` (debug_spawn_mermaid, luồng hẹn giờ/duet của nàng, `cut_mermaid.py` trong Codebase Map). Docs checked: đã cập nhật README và AGENTS theo code. Không có spec nên không chạy Playwright; `npm run typecheck` PASS.

## Test status
- Lần chạy cuối: `npx playwright test tests/fishing.spec.ts -g "T112"` → 3 passed (18.4 s); `-g "T22"` → 2 passed (bước 6). Bước 7 chỉ đổi tài liệu, không chạy lại test.
- Kết quả từng test:
  - T1: PASS (T112 T1: bắt nhịp thành công, ví +2500, toast "Nàng tiên cá")
  - T2: PASS (T112 T2: trượt nhịp, escapeSeq +1, không tiền)
  - T3: PASS (T112 T3: 2 PNG 200 image/png, không tự xuất hiện, hàng sổ cá VIP có icon)
- Fail chi tiết:

## Verify
<!-- Bước Verify tự điền: từng kịch bản đã kiểm tra trên trình duyệt, PASS/FAIL, screenshot, lỗi phát hiện, dòng kết luận cuối cùng. -->
- `npm run typecheck`: PASS. `npx playwright test tests/fishing.spec.ts -g "T112"`: 3 passed (T1, T2, T3). `-g "T22"`: 2 passed.
- Mục tiêu "nàng xuất hiện + sprite + nhãn VIP + thông báo": PASS. Trên server test (DEBUG_WARP, `debug_spawn_mermaid`) nàng hiện trong hồ với quầng sáng, sprite tím và nhãn vàng "Nàng tiên cá · VIP", toast "Nàng tiên cá xuất hiện!" hiện. Ảnh: `.agents/screenshots/task-112-mermaid-pond.png`.
- Mục tiêu "minigame bắt nhịp thay thanh vùng xanh": PASS. Sau khi thả câu trúng, `duetActive` true, thanh kéo ẩn, hiện vòng đích + vòng sáng đang thu nhỏ (`duetBeatIn` ~0.46 s), "Nhịp 1/6 · Trúng 0/4", hint và nút "🎵 NHỊP!" (chế độ thật qua `debug_reel_mode`). Ảnh: `.agents/screenshots/task-112-mermaid-duet.png`.
- Mục tiêu "sổ cá mục VIP": PASS theo T3 (hàng sổ cá có icon dưới tiêu đề VIP). Ảnh sổ cá hiển thị mục "Thường…Huyền thoại" trong khung nhìn (mục VIP nằm bên dưới phần cuộn, không chụp riêng).
- Đọc diff: không thấy lỗi chặn; docs README/AGENTS đã cập nhật.
- Không kiểm tra bằng mắt: nhấn nhịp thật theo thời gian đến khi bắt được (đã có T2 cho trượt nhịp chế độ thật; T1 cho đủ nhịp chế độ dễ).

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
