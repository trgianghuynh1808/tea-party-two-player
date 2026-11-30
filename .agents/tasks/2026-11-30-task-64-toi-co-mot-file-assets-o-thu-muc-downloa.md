# Task: T64 — Sen đá, xương rồng và chậu cho vườn

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Thêm 10 giống có đủ giai đoạn từ bộ Succulents & Cacti vào vòng chơi mua chậu/hạt, trồng, thu hoạch và bán của vườn.
- Hiển thị chậu thật và hình cây theo giai đoạn, dùng đủ ba màu chậu; vườn cũ giữ nguyên cây, chậu, kho và nhân viên.

## Ý tưởng
- Kết xuất bộ mẫu 3D thành sprite 2D trong suốt để dùng trong vườn Phaser và làm hình xem trước ở cửa hàng.
- Dùng ảnh mầm, cây con, cây non, cây lớn tương ứng với bốn pha hiện có sau tưới; màu chậu đổi theo cấp I–III.
- Ưu tiên giống mới trong cửa hàng; xà lách và cà rốt chỉ còn được chăm và bán từ vườn đã có chúng.

## Quyết định đã chốt
- Dùng cây trong danh sách asset làm cây trồng; có thể bỏ xà lách/cà rốt khỏi danh mục mới vì không có mẫu tương ứng.

## Ngữ cảnh
- Nguồn tại `.agents/attachments/T64/Succulents & Cacti (Free!)/README.txt` và thư mục `GLB/` cùng cấp. GLB có chất liệu unlit, texture nhúng, hai node `<Variant>_Pot` (có đất, gốc ở đáy) và `<Variant>_Plant`; `Merged/GLB/` không tách được cây khỏi chậu. `Textures/Aloe_{Cream,Pink,Terracotta}_Texture.png` là bảng màu UV (kem sáng, hồng, đất nung cam nâu), không phải hình chậu để cắt dán. Điều khoản cho phép dùng trong game, không phát hành lại tệp asset nguồn.
- Tiền tố GLB theo nhóm mầm: `Sprout_Aloe` → `Aloe`, `Haworthia`; `Sprout_Crassula` → `Echeveria`, `JadePlant`, `Plant_Small` (Small Succulent); `Sprout_Cactus` → `BarrelCactus`, `SaguaroCactus`, `BunnyEarCactus`, `ChristmasCactus`; `Sprout_Senecio` → `StringOfPearls`. Mẫu `<Plant>_Seedling_<Color>`, `<Plant>_Young_<Color>`, `<Plant>_<Color>`; `SucculentTrio` không có chuỗi riêng, không bán như giống thứ 11.
- `shared/src/farm.ts`: `getFarmCrop(id)` được `server/src/persistence/ShopStore.ts` dùng khi đọc pot, crop, kho và nhân viên; bỏ ID khỏi lookup sẽ mất dữ liệu. Pha `sown` chờ tưới; `seed/sprout/mature` dài 5/5/12s ở chậu I, `ripe` thu được. Kho thu hoạch giữ field `vegetables`; xà lách của `shared/src/restaurant.ts` là nguyên liệu riêng.
- `FarmView` có sáu ô 160×110, lớp dưới nhân vật; `FarmPanel` tạo DOM trong constructor và cập nhật định kỳ (`updateShop` hiện gán lại `textContent`, sẽ xoá ảnh nếu không tách node nhãn). Test dùng `tests/farm.spec.ts`: `uniqueUser`, `writeShopSave` ghi JSON trước join để cấp tiền/state, `joinAsHost`, `enterFarm` (`debug_warp` tới cổng rồi `use_door`), `snap` đọc `window.__GAME__.state.farm.plots` (`potSpecies`, `potLevel`, `cropPhase`) và kho; `send` gọi `window.__GAME__.send`. Spec hai người có sẵn dùng `room.roomId` và `/?test=1&room=<roomId>`; không import TS của server vào Playwright.

## Plan
- [x] 1. [khó] `client/assets-src/tools/render_farm_plants.py` → `render_variant`: dùng trình render GLB offline (Blender CLI, chỉ dùng lúc tạo ảnh), chốt camera trực giao hơi chếch từ trên, nền alpha, lọc nearest và giữ chung tỉ lệ/điểm neo đáy. Xuất `client/public/assets/farm/<model>-<stage>-<color>.png` (kebab-case; stage `pot/sprout/seedling/young/grown`, color `cream/pink/terracotta`): 3 chậu rỗng mỗi giống bằng cách ẩn node cây của mẫu Seedling, 3 màu cho từng Seedling/Young/Grown và từng mẫu mầm dùng chung. Chỉ commit script và ảnh game đã render, không sao chép model, texture nguồn hay thêm engine 3D cho client; kiểm đủ ảnh, nền trong và chậu không bị cắt.
- [x] 2. [khó] `shared/src/farm.ts` → `FARM_CROPS`, `getFarmCrop`: thêm 10 ID ổn định `aloe`, `echeveria`, `haworthia`, `jade-plant`, `small-succulent`, `barrel-cactus`, `saguaro-cactus`, `bunny-ear-cactus`, `christmas-cactus`, `string-of-pearls`; tên Việt, sâu riêng, lấy bộ giá 5/12/20 (hạt/bán/chậu) làm mức khởi điểm cho cả 10. Đánh dấu `lettuce/carrot` là `legacy` nhưng giữ lookup, giá và ID cũ; thêm `canUseFarmShopCrop(crop, hasMatchingPot)` cho hạt/người gieo. `server/src/shop/Farm.ts` → `applyFarmAction`: từ chối mua mới chậu legacy; cho mua hạt/thuê người gieo loại cũ nếu có chậu cùng giống, giữ quyền bán/chăm/nâng chậu cũ và toàn bộ schema, thời gian, luật sâu/nhân viên. `tests/farm.spec.ts` → chuyển fixture các ca mua chậu mới hiện có từ lettuce sang aloe (ca offline legacy giữ lettuce) để suite vẫn chạy.
- [x] 3. [vừa] `client/src/scenes/farmArt.ts` → `farmArtUrl(species, phase, level)`, `preloadFarmTextures`: ánh xạ ID ↔ sprite (đặc biệt `small-succulent` ↔ `plant-small`); chậu I kem, II hồng, III đất nung; không có cây/chờ tưới → chậu rỗng, `seed/sprout/mature/ripe` → `sprout/seedling/young/grown`. `client/src/scenes/ShopScene.ts` → `preload` nạp mỗi ảnh một lần; `client/src/scenes/FarmView.ts` → `createPlotView/renderPlot/destroy` tái dùng một image/ô, ẩn khi chưa có chậu/ô chưa mua, giữ fallback emoji cho cây cũ, giữ nhãn, sâu, tiến độ và lớp dưới nhân vật. Thu hoạch trả ảnh về chậu rỗng.
- [x] 4. [vừa] `client/src/ui/FarmPanel.ts` → `constructor/updateShop/updateStore/updateActions`: xem trước ảnh chậu I và cây đã lớn ở hàng chậu/hạt, lọc mua chậu legacy và đồng bộ khả năng mua hạt/thuê theo `canUseFarmShopCrop`; dòng kho legacy chỉ hiện khi loài còn chậu hoặc tồn tương ứng, giữ các selector và luồng mua/bán. Đổi nhãn rau thành cây thu hoạch ở vườn; `client/src/style.css` → nhóm `.farm-section/.farm-row` giữ hàng dài gọn trong sidebar và không tràn ở màn hình hẹp. Ghi dòng `Selectors:` trong Trạng thái hiện tại cho thumbnail (ví dụ `.farm-buy-pot[data-species="aloe"] img`).
- [x] 5. [vừa] `tests/farm.spec.ts` → mở rộng ca trồng thủ công và ca offline hiện có theo T1/T2 bên dưới; giữ ca chủ/khách. Đọc `Selectors:` từ bước 4 để kiểm ảnh, không tự đoán selector. Chạy `npm run typecheck` và `npx playwright test tests/farm.spec.ts`.
- [x] 6. [vừa] `README.md` → mục Vegetable garden: cập nhật loài, màu cấp chậu, tương thích vườn cũ và bỏ mô tả quầy/khối đã bị gỡ; ghi nguồn Sinclarity và cách tạo sprite. `AGENTS.md` → Codebase Map: bổ sung script và đường dẫn sprite.

## Test cases
- [x] T1. Trồng nha đam từ danh mục mới — chậu/hạt mới và vòng thu hoạch — tests/farm.spec.ts
  - Setup: 1 host tên duy nhất, `writeShopSave` $200 không có `farm`, `joinAsHost` và `enterFarm`; mở rộng ca manual hiện có.
  - Steps: Mở `.farm-tab[data-tab="shop"]`, kiểm 10 lựa chọn chậu/hạt đang hiện và thumbnail nha đam theo dòng `Selectors:`; mua ô 1, chậu nha đam và 1 hạt; tại tab `garden` sới, gieo, tưới, poll theo pha như ca hiện có, thu hoạch vào kho rồi bán 1 cây.
  - Assert: Không có chậu mới hoặc hạt xà lách/cà rốt đang hiện; thumbnail có `complete` và `naturalWidth > 0`; tiền sau mua $135, `potSpecies=aloe`; hạt từ 1 về 0 khi gieo, pha đi `sown → seed → sprout → mature → ripe`; sau thu kho `vegetables.aloe=1`, chậu vẫn là `aloe`; bán làm kho về 0 và cộng đúng $12 vào số dư trước bán.
- [x] T2. Vườn cũ còn hoạt động — giữ chậu/nhân viên/kho xà lách — tests/farm.spec.ts
  - Setup: 1 host tên duy nhất, dùng `offlineFarmSave` của ca có sẵn (chậu lettuce, 1 hạt, 4 nhân viên và chim), ghi JSON với mốc đủ cũ để chạy catch-up.
  - Steps: Mở vườn, chờ `snap` thấy thu hoạch, mở Cửa hàng rồi Nhà kho; kiểm save ghi ra và mở lại như ca hiện có.
  - Assert: Chậu và người gieo vẫn là `lettuce`, kho đúng 1 xà lách thu hoạch, có nút bán xà lách; vẫn mua được hạt xà lách cho chậu cũ nhưng không mua chậu xà lách mới, mở lại không nhân đôi thu hoạch.

## Trạng thái hiện tại
Lưu ý: Đề xuất ghép ba màu chậu theo ba cấp hiện có, chưa thêm nút chọn màu riêng. Xà lách/cà rốt trong vườn cũ vẫn dùng hình cũ vì bộ này không có mẫu.

Bước 1 xong: 132 sprite tại `client/public/assets/farm/` — `<model>-<stage>-<color>.png`, model kebab từ tên GLB (`jade-plant`, `plant-small` cho Small Succulent, `sprout-aloe/sprout-crassula/sprout-cactus/sprout-senecio` cho mầm theo nhóm), stage `pot/sprout/seedling/young/grown`, color `cream/pink/terracotta` (md5 khác nhau từng màu, nền trong, không cắt mép — đã verify bằng `python3 client/assets-src/tools/render_farm_plants.py --verify`). Camera trực giao 30° từ mặt trước, `sensor_fit=VERTICAL` (AUTO làm lệch khung canvas ngang như christmas-cactus), mỗi giống một tỉ lệ px/m chung cho cả 4 stage, gốc chậu neo tại cùng một hàng pixel. Tạo lại ảnh cần Blender CLI 4.x: `blender --background --python client/assets-src/tools/render_farm_plants.py --`.
Lưu ý: Theo asset gốc, "young" của echeveria/haworthia/plant-small có chậu thon NHỎ hơn chậu "seedling" nên ảnh pha mature trông hơi nhỏ hơn pha sprout — trung thực với model nguồn, không phải lỗi render.
Lưu ý: string-of-pearls có dây rủ xuống dưới chậu nên canvas cao (48x124); target riêng 116px để chậu còn đọc được.
Lưu ý: Chưa render xà lách/cà rốt (bộ asset không có mẫu) — FarmView (bước 3) giữ fallback emoji cho giống cũ đúng plan.

Bước 2 xong: `FARM_CROPS` có 12 giống (10 giống mới đứng trước, lettuce/carrot `legacy: true` giữ nguyên ID/giá/lookup). `canUseFarmShopCrop(crop, hasMatchingPot)` xuất từ `@boba/shared`; server `applyFarmAction` từ chối `buy_pot` legacy (thông điệp "Chậu X là giống cũ, không còn bán mới"), `buy_seed`/`hire_worker` sow loại cũ chỉ được khi vườn còn chậu cùng giống (`hasPotOf`); sell/upgrade/chăm sóc và mô phỏng (advanceFarm) không đổi. Lưu ý cho bước 4: FarmPanel vẫn đang hiện nút mua chậu legacy (chưa lọc theo `canUseFarmShopCrop`/`legacy`) — server đã từ chối nên chỉ là vấn đề hiển thị, sẽ xử ở bước 4 như plan.
Selectors: `.farm-buy-pot[data-species]` / `.farm-buy-seeds[data-species]` / `.farm-sell[data-species]` / `.farm-store-row[data-species]` / `.farm-hire[data-task]` (client/src/ui/FarmPanel.ts) — giờ sinh cho cả 12 giống; test đang dùng `data-species="aloe"`.

Bước 3 xong: `client/src/scenes/farmArt.ts` mới — `farmArtKey/farmArtUrl(species, phase, level)` trả key/URL `assets/farm/<model>-<stage>-<color>.png` (`small-succulent` → `plant-small`; mầm dùng `sprout-<family>-sprout-<color>` theo nhóm; level 1/2/3 → `cream/pink/terracotta`; `""`/`sown` → `<model>-pot-<color>`); `preloadFarmTextures` nạp 132 ảnh một lần từ `ShopScene.preload`. `FarmView` mỗi ô một `Phaser.GameObjects.Image` tái dùng, neo đáy tại `at.y + 20` (depth -940, dưới nhân vật), `setTexture` khi key đổi, ẩn khi ô chưa mua/chưa có chậu; giống cũ (lettuce/carrot) không có key texture → giữ fallback emoji như plan. Bước 4 dùng `farmArtUrl(species, "", 1)` cho thumbnail chậu I và `farmArtUrl(species, "ripe", 1)` cho cây đã lớn (nhớ tách node nhãn vì `updateShop` set lại textContent).
Lưu ý: Bước 3 không có lệnh test trong plan nên chưa chạy Playwright — phần hiển thị Phaser sẽ được đối chiếu ở Verify (canvas) và bước 5 chỉ test DOM; nếu reviewer muốn chắc, mở `/?test=1` mua chậu aloe để xem bốn pha + ba màu chậu.

Bước 4 xong: FarmPanel — nút `.farm-buy-pot` chỉ còn 10 giống mới (legacy bị lọc khỏi shop, server cũng đã từ chối), mỗi nút có `<img class="farm-thumb">` (chậu I kem) + `<span class="farm-buy-label">`; nút `.farm-buy-seeds` có img cây grown cream (legacy `thumb.hidden=true`, chỉ chữ). Nhãn rewrite qua span nên không xoá ảnh. Hạt/thuê gieo theo `canUseFarmShopCrop(crop, hasPot)`: hàng hạt legacy ẩn hẳn khi vườn không còn chậu giống đó và không còn hạt tồn; còn hạt thì hiện nhưng disabled kèm title lý do. Dòng kho legacy ẩn khi không còn chậu và tồn của dòng đó = 0. Nhãn "rau" → "cây" (h3 "Cây thu hoạch chờ bán", title thu/bán). style.css: `.farm-buy-pot/.farm-buy-seeds` flex + `.farm-thumb` (object-fit contain, 28/32px) + `.farm-buy-label` wrap (min-width:0, line-height 1.2), `.farm-row .btn { min-width: 0 }` — hàng dài gọn, không tràn sidebar hẹp. Tên khu "Vườn rau" (YardView/main.ts) ngoài danh sách plan nên giữ nguyên.
Selectors: `.farm-buy-pot[data-species="aloe"] img` (thumbnail chậu I), `.farm-buy-seeds[data-species="aloe"] img` (thumbnail cây lớn), `.farm-buy-label`, `.farm-thumb` (client/src/ui/FarmPanel.ts + client/src/style.css); hàng hạt legacy ẩn dùng `.farm-buy-seeds[data-species="lettuce"]` (ẩn khi vườn trống), dòng kho legacy `.farm-store-row[data-kind="vegetables"][data-species="lettuce"]`; các selector cũ `.farm-sell/.farm-sell-all/.farm-store-row/.farm-hire/#farm-*` giữ nguyên.
Lưu ý: Bước 4 không có lệnh test trong plan nên chưa chạy Playwright; bước 5 sẽ chạy `npx playwright test tests/farm.spec.ts` và đối chiếu các selector trên. Spec hiện tại vẫn khớp: T1 dùng `.farm-buy-pot[data-species="aloe"]`/`.farm-buy-seeds[data-species="aloe"]`, T2 guest check disabled, T3 vườn legacy còn chậu nên hàng hạt xà lách vẫn hiện.

Bước 5 xong: `tests/farm.spec.ts` — ca manual "T1" mở rộng: mở tab shop kiểm đúng 10 `.farm-buy-pot` và 10 `.farm-buy-seeds:visible` (không có `.farm-buy-pot[data-species="lettuce"/"carrot"]`, hai hàng hạt legacy ẩn), kiểm ảnh thumbnail nha đam (`.farm-buy-pot[data-species="aloe"] img` và `.farm-buy-seeds[data-species="aloe"] img` có `complete` + `naturalWidth > 0`), giữ vòng mua $135 → thu hoạch → thêm bán 1 cây (kho về 0, cộng đúng `sellPrice` $12 từ số dư trước bán). Ca offline "T3" (phủ T64-T2) thêm: chậu và người gieo vẫn `lettuce`, tab shop thấy `.farm-buy-seeds[data-species="lettuce"]` visible+enabled nhưng không có `.farm-buy-pot[data-species="lettuce"]`, tab kho thấy `.farm-store-row[data-kind="vegetables"][data-species="lettuce"]` và `.farm-sell[data-species="lettuce"]` enabled. Ca chủ/khách "T2" giữ nguyên.
Lưu ý: T64-T2 được kiểm trong spec tên sẵn có "T3: workers and the bird keep going offline..."; tên ca giữ nguyên để không đổi lịch sử test.

Bước 6 xong: Docs — README.md mục Vegetable garden: bỏ câu "plus a shop counter and a warehouse block" (quầy/khối đã gỡ), liệt kê 10 giống mới ($20 chậu / $5 hạt / $12 cây), màu chậu theo cấp (I cream, II pink, III terracotta) và ảnh lớn dần theo pha (sprout → seedling → young → grown) + thumbnail ở shop, thêm đoạn tương thích vườn cũ (lettuce/carrot legacy: chậu ngừng bán nhưng chăm/nâng/thu/bán và mua hạt/người gieo vẫn được khi vườn còn chậu cùng giống, panel ẩn dòng khi không còn gì, giống cũ giữ emoji), ghi nguồn sprite Sinclarity (licence cho dùng trong game, không phát hành lại nguồn) + lệnh tạo lại (`blender --background --python client/assets-src/tools/render_farm_plants.py --`, kiểm bằng `--verify`) và đường dẫn `client/public/assets/farm/`. AGENTS.md Codebase Map: thêm `render_farm_plants.py` vào danh sách art tools kèm đường dẫn sprite, và `farmArt.ts` (`farmArtKey/farmArtUrl` → `assets/farm/<model>-<stage>-<colour>.png`, `preloadFarmTextures` 132 ảnh) vào dòng scenes. Đã grep README không còn tham chiếu quầy/khối; các mục khác (Mobile/Controls) vẫn đúng với vườn.
Lưu ý: README dòng đầu bullet "client/ — Vite + TypeScript + Phaser 3.90 (placeholder shapes, no assets yet)" đã lỗi thời từ trước T64 (game có nhiều art sẵn) nhưng nằm ngoài phạm vi bước 6 (chỉ mục Vegetable garden + Codebase Map) nên chưa sửa, để task docs khác xử lý.

## Test status
- Lần chạy cuối: `npm run typecheck` — PASS (bước 6; bước 6 chỉ docs nên plan không có lệnh test Playwright riêng, các spec farm lần cuối 3 passed ở bước 5 vẫn đứng). Lần trước: `npx playwright test tests/farm.spec.ts` — 3 passed (bước 5); `python3 client/assets-src/tools/render_farm_plants.py --verify` PASS (132/132 sprite: RGBA, nền trong, không cắt mép).
- Kết quả từng test:
  - T1 (T64-T1): PASS (farm.spec.ts "T1: manual loop" — 10 chậu/10 hàng hạt mới hiện, không có chậu/hạt xà lách-cà rốt mới, thumbnail nha đam `complete` + `naturalWidth > 0`, mua $135, vòng `sown → seed → sprout → mature → ripe`, kho `vegetables.aloe=1` và chậu vẫn aloe, bán cây cộng đúng $12 và kho về 0)
  - T2: PASS (farm.spec.ts "T2: host-only trading" — 2 trình duyệt, mua/bán aloe host-only; giữ nguyên)
  - T3 (T64-T2): PASS (farm.spec.ts "T3: workers and the bird keep going offline…" — chậu/người gieo vẫn lettuce, kho 1 xà lách và nút bán enabled, mua hạt xà lách cho chậu cũ enabled nhưng không có chậu xà lách mới, mở lại không nhân đôi thu hoạch)
- Fail chi tiết: không có.

## Verify
- `npm run typecheck`: PASS. Toàn bộ e2e: 104 passed, 1 flaky (`sit-chair T2`, không liên quan, chạy lại riêng thì PASS).
- T1/T2/T3 farm.spec.ts: PASS.
- Canvas: chậu rỗng, cây non, trưởng thành, hạt hiện sprite đúng; 3 màu chậu theo cấp (kem/hồng/đất nung) — `.agents/screenshots/task-64-farm-plants.png`.
- Sidebar hẹp (700px): thumbnail + nhãn gọn, không tràn — `.agents/screenshots/task-64-farm-shop-narrow.png`.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
