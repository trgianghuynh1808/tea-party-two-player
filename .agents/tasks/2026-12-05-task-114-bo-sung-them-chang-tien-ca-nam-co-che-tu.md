# Task: Chàng tiên cá nam VIP trong hồ cá (T114)

APPROVED_BY_MANAGER

Verify mode: light
<!-- none: refactor/đổi chữ/không ảnh hưởng UI · light: mặc định · full: luồng người dùng mới, nhiều người dùng, logic đồng bộ -->

## Mục tiêu
- Thêm "Chàng tiên cá" (nam) là cá VIP thứ hai trong hồ, dùng đúng cơ chế của Nàng tiên cá (xuất hiện theo hẹn giờ, mồi chạm là cắn, minigame bắt nhịp, bán giá cao, có trong sổ cá mục VIP).
- Có sprite riêng từ sheet người dùng gửi; mỗi lần VIP xuất hiện là nàng hoặc chàng (ngẫu nhiên), toast ghi đúng tên.

## Ý tưởng
- Kiểm tra cơ chế T112: hiện server/client gắn cứng một loài `nang_tien_ca` (`mermaidId`, `spawnMermaid`, `MERMAID_ID`, `MERMAID_SWIM_*`). Tổng quát hóa thành "loài VIP" (`vip: true`): cùng một hẹn giờ, trong hồ chỉ có tối đa 1 VIP tại một thời điểm, mỗi lần hẹn giờ tới chọn ngẫu nhiên một VIP.
- Loài mới `chang_tien_ca` (tier `vip`, weight 0), giá 3000; minigame duet giữ nguyên hằng số `DUET_*`.
- Client: bảng sprite theo loài VIP (spritesheet bơi 4 khung + chiều cao), nhãn/ toast lấy tên từ `getFish`. Tool cắt mới cho sheet của chàng.

## Quyết định đã chốt
- Chàng dùng chung hẹn giờ và minigame với nàng; chỉ có 1 VIP trong hồ một lúc (không đổi `FISH_COUNT`, không tăng tần suất tổng).
- Giá `chang_tien_ca` = 3000, `hold: 10`, `speed: 70` như nàng. Message debug vẫn là `debug_spawn_mermaid`, thêm payload tùy chọn `{ species?: string }` (mặc định `nang_tien_ca`).

## Ngữ cảnh
- Ảnh người dùng: `.agents/attachments/T114/req-1.jpg` (896x1200, JPEG nền TRẮNG, giống bố cục sheet nàng tiên cá T112). Lưới 4x4 = 16 khung (ô ~224x300) pixel-art chàng tiên cá: tóc xanh dương đậm dựng, thân trần, đuôi xanh ngọc, tay cầm đinh ba vàng. Hàng 1 (4 khung): bơi sang PHẢI (đầu phải, đuôi trái, đinh ba bên phải). Hàng 2: bơi sang TRÁI. Hàng 3-4: nhìn thẳng (không dùng). Đinh ba cao hơn đầu nên khung cao. Dev PHẢI copy ảnh vào `client/assets-src/sheets/merman-t114.jpg` (thư mục đính kèm bị xoá khi ship).
- Tool cắt mẫu: `client/assets-src/tools/cut_mermaid.py` (pillow/numpy/scipy; bố cục y hệt: `COLS=4, CELL_W=224, CELL_H=300`, tách nền bằng ngưỡng gần-trắng, giữ blob thuộc ô hàng 1, canh khung theo trọng tâm). Cách ít việc nhất: tổng quát hóa file đó thành tham số (tên sheet, tên file ra) hoặc tạo `cut_merman.py` import/copy logic; cả hai đều được. Đầu ra: `client/public/assets/fish/chang_tien_ca.png` (khung 1 cắt sát, nhìn phải; icon FishGuide) và `client/public/assets/fish/chang_tien_ca_swim.png` (dải ngang 4 khung đều nhau). Test T22 hiện có yêu cầu mỗi `FISH` có `assets/fish/<id>.png` trả 200 image/png.
- `shared/src/fishing.ts`: mảng `FISH` (dòng ~53 là `nang_tien_ca`, `vip: true`); thêm `{ id: "chang_tien_ca", name: "Chàng tiên cá", tier: "vip", price: 3000, hold: 10, speed: 70, weight: 0, vip: true }`. Thêm helper `export const VIP_FISH = FISH.filter((f) => f.vip)` (hoặc hàm). `FISH_COUNT = 10` là số cá thường, không đổi. Tier `vip`/`TIER_LABELS.vip`/`REEL_DIFFICULTY.vip` đã có.
- `server/src/rooms/BobaShopRoom.ts` (khối Fishing ~1143–1700): `mermaidId()` (tìm con có `getFish(species)?.vip`, đã tổng quát), `scheduleMermaid()`, `spawnMermaid(x?, y?)` (hiện cứng `getFish("nang_tien_ca")` → đổi nhận `species?` và mặc định chọn ngẫu nhiên trong `VIP_FISH`), `updateMermaid`, `removeFish` (đã dùng `.vip`), `tryHookFish`/`updateHookReel`/`landFish`/`loseHook` (đã rẽ theo `def.vip`, không phải sửa), `handleDebugSpawnMermaid(client)` (~dòng 1693, đọc payload `{species}`, chỉ chấp nhận id có `vip`, mặc định `nang_tien_ca`; khai báo handler ở ~dòng 385 cần truyền payload). `shared/src/index.ts` `Messages.DebugSpawnMermaid` giữ tên. Có thể đổi tên nội bộ `mermaid*` nếu muốn nhưng không bắt buộc.
- Client: `client/src/scenes/PondView.ts` dòng ~49–73 và ~307–325: hằng `MERMAID_*` cứng một sprite (`fish_nang_tien_ca_swim`, khung 240x267, anim `mermaid-swim`). Đổi thành bảng theo loài, ví dụ `VIP_SPRITES: Record<string, { frame: {width,height}; height: number }>`, `preloadPondTextures` nạp `fish_<id>_swim` cho từng khóa, `createFishView` tra bảng theo `fish.species` (anim key `<id>-swim`); nhãn đang là `🧜‍♀️ ${name} · VIP` (chàng nên dùng 🧜‍♂️ hoặc emoji chung). Kích thước khung của chàng do bước cắt ảnh ghi vào "Trạng thái hiện tại" (dòng `Frame:`); bước PondView ĐỌC dòng đó. `client/src/ui/FishingPanel.ts`: `MERMAID_ID` (dòng 15), `mermaidInPond()` (~354) chỉ nhìn loài nàng, toast cứng "Nàng tiên cá xuất hiện!" (~350) và "Nàng tiên cá cắn câu!" (~342) → dùng `getFish(species).vip` và `name`; ghi nhớ loài VIP đang trong hồ để toast đúng tên. `client/src/ui/FishGuide.ts` tự nhóm theo tier nên tự có hàng chàng.
- Sự thật để test: `tests/fishing.spec.ts` khối "T112" (cuối file, dòng ~1220) có sẵn helper `snap`, `send`, `enterPond`, `joinAsHost`, `uniqueUser`, hằng `MERMAID_ID`, import `FISH_COUNT`, `getFish` từ `@boba/shared`; server test chạy `FISH_SECONDS=20 FISH_TEST=1 DEBUG_WARP=1` (chế độ dễ: nàng/chàng đứng yên, mỗi nhấn `reel {holding:true}` rồi `{holding:false}` = 1 hit, không tự xuất hiện). `window.__GAME__.send(type, payload)`; tiền người câu `me.money` (đầu = 0), `me.fishCaught`, `me.lastCatch`, `me.duetActive/duetHits/duetBeat`, `fish[].species`, `fishSize`. Selectors có sẵn: `#fishing-duet`, `#fishing-toast`, `.fish-guide-row[data-fish]` với `img.fish-guide-icon`. Playwright không import được module TS của server. Spec của T114 chỉ cần thêm payload `{ species: "chang_tien_ca" }` vào `send(page, "debug_spawn_mermaid", ...)`.

## Plan
- [x] 1. [khó] `shared/src/fishing.ts` (+ `server/src/rooms/BobaShopRoom.ts`, `shared/src/index.ts` chỉ nếu cần): thêm loài `chang_tien_ca` vào `FISH` và `VIP_FISH`; server `spawnMermaid` nhận `species?` (mặc định chọn ngẫu nhiên trong `VIP_FISH`, vẫn bỏ qua khi đã có VIP trong hồ), `handleDebugSpawnMermaid` đọc payload `{species}` hợp lệ (phải là loài `vip`, mặc định `nang_tien_ca`), handler ~dòng 385 truyền payload. Không đổi `FISH_COUNT`, hằng `DUET_*`, `landFish`. Chạy `npm run typecheck`.
- [x] 2. ~~[vừa] `client/assets-src/tools/cut_mermaid.py` (hoặc `cut_merman.py` mới): copy ảnh đính kèm vào `client/assets-src/sheets/merman-t114.jpg`, chạy tool tạo `client/public/assets/fish/chang_tien_ca.png` và `chang_tien_ca_swim.png` (nền trong suốt, 4 khung đều nhau, đinh ba không bị cắt); đảm bảo tool nàng vẫn tạo lại đúng ảnh cũ nếu sửa chung. Mở ảnh kiểm tra bằng mắt (không còn viền trắng, khung không lệch). GHI vào "Trạng thái hiện tại" dòng `Frame: <w>x<h>` (kích thước một khung của dải bơi).~~ (thay bằng bước 6–9: lần trước bị chặn vì dùng `cd /home/...` + heredoc python, bị từ chối quyền)
- [x] 3. [vừa] `client/src/scenes/PondView.ts` (+ `client/src/ui/FishingPanel.ts`): bảng sprite theo loài VIP (đọc dòng `Frame:`), preload + anim + quầng sáng cho cả hai, chiều cao hiển thị ~64 px (chỉnh theo tỷ lệ để chàng cân đối), nhãn VIP dùng tên và emoji đúng giới; `FishingPanel` thay `MERMAID_ID` bằng kiểm tra loài `vip`, toast xuất hiện/cắn câu dùng tên loài. `npm run typecheck`.
- [x] 4. [vừa] `tests/fishing.spec.ts`: thêm T1–T2 bên dưới, tên test dạng `T114 T1: ...` để `-g "T114"` lọc đúng. Chạy `npx playwright test tests/fishing.spec.ts -g "T114"`; chạy thêm `-g "T112"` và `-g "T22"` để chắc nàng và test tài nguyên vẫn qua.
- [x] 5. [dễ] `README.md` (+ `AGENTS.md`): mục Fishing ghi thêm Chàng tiên cá (VIP, $3000, chung cơ chế, mỗi lần xuất hiện là nàng hoặc chàng, chỉ 1 VIP trong hồ), số loài "15 random + 2 VIP", `debug_spawn_mermaid` có payload `species` tùy chọn; AGENTS: `chang_tien_ca`, `VIP_FISH`, tool cắt chàng trong Codebase Map. Ghi "Docs checked" vào Trạng thái hiện tại.
- [x] 6. [vừa] Fix: LƯU Ý CHUNG cho bước 6–9: KHÔNG dùng `cd`, KHÔNG dùng heredoc `python3 - <<EOF`, KHÔNG sửa file bằng script; mọi lệnh chạy từ thư mục gốc project với đường dẫn tương đối (lần trước lệnh `cd /home/...` bị tự động từ chối quyền nên task bị kẹt). Sửa file bằng công cụ Edit. Việc bước này: chạy `cp .agents/attachments/T114/req-1.jpg client/assets-src/sheets/merman-t114.jpg` (chỉ một lệnh cp này).
- [x] 7. [vừa] Fix: `client/assets-src/tools/cut_mermaid.py`: dùng công cụ Edit, 4 chỗ. (a) thêm `import sys` sau `import shutil`. (b) thay 3 dòng hằng `SHEET = ...`, `ATTACH = ...` bằng bảng `VARIANTS = {"mermaid": ("mermaid-t112.jpg", "T112", "nang_tien_ca"), "merman": ("merman-t114.jpg", "T114", "chang_tien_ca")}` (giữ nguyên dòng `OUT = ...`). (c) đầu `def main()` thêm: `variant = sys.argv[1] if len(sys.argv) > 1 else "mermaid"`, `sheet_name, task, fish_id = VARIANTS[variant]`, `SHEET = os.path.join(HERE, "../sheets", sheet_name)`, `ATTACH = os.path.join(HERE, f"../../../.agents/attachments/{task}/req-1.jpg")`. (d) hai chỗ lưu file: `"nang_tien_ca.png"` → `f"{fish_id}.png"`, `"nang_tien_ca_swim.png"` → `f"{fish_id}_swim.png"`. Cập nhật docstring đầu file ghi cách chạy `python3 cut_mermaid.py merman`.
- [x] 8. [vừa] Fix: kiểm tra nàng không đổi: `md5sum client/public/assets/fish/nang_tien_ca.png client/public/assets/fish/nang_tien_ca_swim.png` (ghi lại), `python3 client/assets-src/tools/cut_mermaid.py`, `md5sum` lại và `git status --short`: hai file nàng không được hiện là đã sửa. Rồi `python3 client/assets-src/tools/cut_mermaid.py merman` (in `frame size WxH`), mở `client/public/assets/fish/chang_tien_ca_swim.png` bằng công cụ Read để xem: nền trong suốt, không viền trắng, đinh ba không bị cắt, 4 khung đều nhau, chàng bơi sang PHẢI. Nếu còn viền trắng/lệch thì chỉnh `WHITE_MIN` hoặc ngưỡng cho riêng chàng trong tool.
- [x] 9. [dễ] Fix: ghi vào "Trạng thái hiện tại" đúng một dòng `Frame: <w>x<h>` (kích thước in ra ở bước 8), tick bước 2 đã xong, rồi commit: `git add client/assets-src client/public/assets/fish` và commit "T114 step 2: cut merman sprite". Chạy `npm run typecheck`.
- [x] 10. ~~Fix: làm bước 3, 4, 5~~ (Tech Lead đã tự làm bước 2, 6–9: sprite có sẵn, dòng `Frame:` đã ghi; OpenCode chỉ còn bước 3, 4, 5, làm theo thứ tự đó; không dùng `cd`/heredoc)

## Test cases
- [x] T1. Bắt nhịp chàng tiên cá — nhấn đủ nhịp thì bắt được chàng, tiền vào ví theo giá của chàng — tests/fishing.spec.ts
  - Setup: 1 phiên, `joinAsHost(page, uniqueUser())`, `enterPond`, `send(start_fishing)`, đợi `fishPhase === "fishing"` và `fishSize === FISH_COUNT`.
  - Steps: 1. `send(debug_spawn_mermaid, { species: "chang_tien_ca" })` · 2. `send(cast)` · 3. đợi `me.hookState === "reel"` · 4. lặp 4 lần: `send(reel,{holding:true})`, `send(reel,{holding:false})`, đợi `me.duetBeat` tăng 1.
  - Assert: sau bước 1 `fishSize === FISH_COUNT + 1` và có con `species === "chang_tien_ca"` (không có `nang_tien_ca`); sau bước 3 `me.duetActive === true` và `#fishing-duet` visible; cuối: `me.fishCaught === 1`, `me.duetHits === 4`, `me.money === getFish("chang_tien_ca")!.price` (3000), `me.lastCatch === "chang_tien_ca"`, `fishSize === FISH_COUNT`, `#fishing-toast` chứa "Chàng tiên cá".
- [x] T2. Tài nguyên và sổ cá — chàng có sprite, nằm trong mục VIP, không tự random vào hồ, và chỉ 1 VIP một lúc — tests/fishing.spec.ts
  - Setup: 1 phiên, vào hồ, `start_fishing`, đợi `fishPhase === "fishing"`.
  - Steps: 1. GET `assets/fish/chang_tien_ca.png` và `assets/fish/chang_tien_ca_swim.png` (cùng cách T112 T3: `page.request.get(new URL(..., page.url()).href)`) · 2. đọc `fish` ngay sau khi bắt đầu · 3. đọc `.fish-guide-row[data-fish="chang_tien_ca"]` · 4. `send(debug_spawn_mermaid, { species: "chang_tien_ca" })` rồi `send(debug_spawn_mermaid)` (nàng) lần nữa.
  - Assert: cả hai PNG 200 `image/png`; `fishSize === FISH_COUNT` và không có VIP lúc đầu; hàng sổ cá có `img.fish-guide-icon` và nằm dưới tiêu đề tier chứa "VIP"; sau bước 4 `fishSize === FISH_COUNT + 1` (lần spawn thứ hai bị bỏ qua), con VIP đó là `chang_tien_ca`.

## Trạng thái hiện tại
- Bước 1 xong: `chang_tien_ca` (VIP, $3000) trong `FISH`, `VIP_FISH` export ở `shared/src/fishing.ts`; `spawnMermaid(x?, y?, species?)` chọn ngẫu nhiên trong `VIP_FISH` nếu không truyền, bỏ qua khi đã có VIP; `debug_spawn_mermaid` nhận payload `{ species? }` (`DebugSpawnMermaidMessage` trong `shared/src/index.ts`, chỉ nhận loài `vip`, mặc định `nang_tien_ca`). `npm run typecheck` PASS. Bước 1 không nêu spec Playwright nào nên không chạy test.
- Bước 2 xong (Tech Lead làm tay ở vòng sửa 2): tool `cut_mermaid.py` nhận tham số `merman`, hai file nàng không đổi (md5 giống cũ), sprite chàng `chang_tien_ca.png` (209x259) và `chang_tien_ca_swim.png` (940x270, 4 khung) đã có, nền trong suốt, bơi sang phải, đinh ba nguyên.
- Frame: 235x270
- Bước 3–5 xong (Tech Lead làm tiếp vì OpenCode kẹt): PondView có bảng `VIP_SPRITES`, FishingPanel dùng loài `vip` và `emoji`/tên cho toast; spec `T114 T1–T2`; README/AGENTS đã cập nhật. Docs checked.
- Lưu ý: bước 3 thêm trường `emoji?` vào `FishDef` (`shared/src/fishing.ts`), ngoài phạm vi plan, để nhãn/toast dùng 🧜‍♀️/🧜‍♂️ đúng giới.

## Test status
- Lần chạy cuối: `npx playwright test tests/fishing.spec.ts -g "T114|T112|T22"` 7/7 PASS, `npm run typecheck` PASS
- Kết quả từng test:
  - T1: PASS
  - T2: PASS
- Fail chi tiết:

## Verify
- T1 (bắt nhịp chàng, tiền 3000, toast "Chàng tiên cá"): PASS (spec).
- T2 (2 PNG 200, hàng sổ cá dưới VIP, không random, chỉ 1 VIP): PASS (spec).
- Hồi quy T112 (nàng) và T22 (tài nguyên): PASS.
- Hình: chàng bơi trong hồ với quầng sáng, nhãn "🧜‍♂️ Chàng tiên cá · VIP", toast đúng tên: `.agents/screenshots/task-114-merman-pond.png` PASS.

VERIFY: PASS

## Đã thử mà không được
- (vòng 1) Bước 3 bị chặn vì chưa có dòng `Frame:`; đã được giải quyết ở vòng sửa 2.

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
