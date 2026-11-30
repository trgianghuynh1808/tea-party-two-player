# Task: T68 — Tách chậu và hạt giống trong vườn

APPROVED_BY_MANAGER

Verify mode: full

## Mục tiêu
- Cửa hàng bán chậu dùng chung ở mục riêng; người chơi mua hạt theo giống ở mục Hạt giống.
- Chủ và khách có thể chọn bất kỳ giống đang có hạt để gieo vào chậu đủ điều kiện; thu hoạch xong có thể gieo giống khác vào chính chậu đó.
- Giữ cấp chậu, cây đang trồng và kho của vườn đã lưu.

## Ý tưởng
- Thay các nút mua chậu theo cây bằng một nút mua chậu cho ô đang chọn.
- Khi gieo, chọn giống từ kho hạt chung; cây hiển thị theo giống đã gieo, tốc độ lớn vẫn theo cấp chậu.
- Giữ cách chăm cây hiện có và đọc được vườn lưu từ bản cũ.

## Quyết định đã chốt
-

## Ngữ cảnh
- `shared/src/farm.ts`: mọi chậu đang bán đều $20; `FARM_PLOT_PRICES[0]` là $40. `FarmPotSave.species` hiện bị dùng cho gieo, nâng cấp và mở bán hạt cũ. `FarmCropSave.species` đã độc lập; kho `seeds/vegetables/pests` đều dùng ID giống (sâu không dùng `pestId` làm khóa). Nâng tốn 1 sâu, xác suất 65%/35%, không tụt cấp.
- `server/src/rooms/BobaShopRoom.ts`: `handleFarmAction` kiểm tra người gửi ở vườn, gọi `parseFarmAction` rồi `runFarmAction`; chỉ hành động chăm cây thành công mới phát hiệu ứng dụng cụ. `mirrorFarm` hiện ghi `potSpecies`, `potLevel` (0 = chưa có chậu) và `cropSpecies` lên `FarmPlot` trong `shared/src/schema.ts`.
- `server/src/persistence/ShopStore.ts`: `parseFarmSave(data: unknown)` hiện chỉ nhận chậu có `species` hợp lệ; đọc cả JSON cũ `{species, level}` lẫn dạng mới tại đây. Xà lách/cà rốt là `legacy`; vườn mới hiện không bán hạt cũ, vườn có chậu cũ tương ứng vẫn mua được.
- `client/src/scenes/farmArt.ts`: PNG cây có sẵn chậu màu theo cấp (cream/pink/terracotta); có đủ `client/public/assets/farm/aloe-pot-{cream,pink,terracotta}.png` để dùng cho chậu trống chung. `FarmView.renderPlot` có nhánh emoji cho cây cũ không có ảnh; giữ nền đất T66 và không tải asset mới.
- `tests/farm.spec.ts` đã có `uniqueUser`, `enterFarm`, `snap`, `send`, `roomIdOf`, `joinAsGuest`; dùng `writeShopSave` / `joinAsHost` từ `tests/helpers.ts` để nạp ví và vườn bằng JSON trước khi vào phòng (không cần API cấp tiền hay import TS server). Hook: `window.__GAME__.send("farm_action", payload)`, `state.farm.plots/seeds/vegetables/pests`, `room.sessionId` và `room.roomId`; khách dùng context riêng vào `/?test=1&room=<roomId>`. Selector hiện có: `.farm-tab[data-tab="shop"|"garden"]` (chọn từng giá trị), `#farm-buy-plot`, `.farm-buy-seeds[data-species="aloe"]`, `#farm-till`, `#farm-sow`, `#farm-msg`, `.farm-plot[data-plot="0"]`.

## Plan
- [x] 1. [khó] `shared/src/farm.ts` → `FarmCropDef`, `FarmPotSave`, `FarmAction`, `parseFarmAction`: thay giá chậu theo giống bằng `FARM_POT_PRICE = 20`, chậu lưu `level` và `legacySeedSpecies?` chỉ để giữ quyền mua hạt/thuê người gieo giống cũ; `buy_pot` nhận `plot`, `sow` nhận `plot` và `species` hợp lệ. Trong `server/src/shop/Farm.ts` (`applyFarmAction`, `hasPotOf`, `runWorker`), gieo hạt đã chọn, kiểm tra ô đã mua/đã sới/có chậu/trống và còn hạt trước khi trừ đúng 1 hạt. Người gieo vẫn gieo giống đã thuê nhưng dùng được mọi chậu; không đổi cách thuê ở T68. Nâng chậu dùng 1 sâu sẵn có, ưu tiên giống cây đang trồng nếu có sâu tương ứng, sau đó theo thứ tự `FARM_CROPS`; chia sẻ bộ chọn sâu trong `shared/src/farm.ts` để giao diện báo đúng loại, giữ tỷ lệ cũ. Cập nhật `parseFarmSave` ở `server/src/persistence/ShopStore.ts` giữ nguyên cấp hợp lệ, chỉ chuyển `species` cũ thuộc nhóm `legacy` thành dấu tương thích và giữ cây/kho/người làm. Cập nhật `FarmPlot` trong `shared/src/schema.ts` và `mirrorFarm` trong `server/src/rooms/BobaShopRoom.ts`: dùng `potLevel > 0` để nhận diện chậu, đồng bộ riêng dấu tương thích, giữ nguyên quyền host/khách và hiệu ứng.
- [x] 2. [vừa] `client/src/ui/FarmPanel.ts` → `constructor`, `updateShop`, `updateActions`, `updatePlotCard`, `hasPot`, `updateStore`: một nút mua chậu trong mục Đất & chậu, mục Hạt giống vẫn riêng; thêm bộ chọn hạt còn trong kho cạnh Gieo hạt, giữ lựa chọn hợp lệ qua các lượt render 300 ms, dùng lựa chọn đó khi gửi gieo, vô hiệu hóa hợp lý khi không gieo được. Hiện riêng tên cây và cấp chậu; báo đúng chi phí nâng theo bước 1 và giữ quy tắc hiển thị giống cũ. Dùng `client/src/style.css` (`.farm-actions`, `.farm-buy-pot`) nếu cần để bộ chọn vừa panel hẹp. Ghi dòng `Selectors:` trong Trạng thái hiện tại cho nút chậu và bộ chọn giống (ví dụ `#farm-buy-pot`, `#farm-seed-select`; spec đọc dòng này, không giả định ID).
- [x] 3. [vừa] `client/src/scenes/FarmView.ts` → `renderPlot`, `client/src/scenes/farmArt.ts` → thêm `farmPotArtKey`/`farmPotArtUrl`: dùng cùng chậu trống theo cấp cho cảnh và thumbnail cửa hàng (nối helper URL vào `FarmPanel.constructor`); khi cây lớn lấy sprite theo `cropSpecies` và `potLevel`, giữ emoji cho giống thiếu sprite và hiện cùng nền chậu chung bên dưới. Cập nhật phần Garden trong `README.md` và mô tả `FarmView`/`farm.ts` trong `AGENTS.md` theo hành vi mới.
- [x] 4. [vừa] `tests/farm.spec.ts` → `PlotSnap`, `snap`, `offlineFarmSave` và các test hiện có: cập nhật T1–T3 theo thiết kế dưới đây, giữ kiểm tra hồi quy; cập nhật fixture và payload gieo trong test `T65 T1` để vẫn kiểm chứng dụng cụ trong hai phiên. Đọc dòng `Selectors:` trong Trạng thái hiện tại trước khi viết locator mới. Chạy `npm run typecheck` và `npx playwright test tests/farm.spec.ts`.

## Test cases
- [x] T1. Một chậu, hai giống — mua riêng, chọn hạt và trồng đổi giống sau thu hoạch — tests/farm.spec.ts
  - Setup: Mở một phiên host với `uniqueUser()` và `writeShopSave` ví $200, chưa có vườn.
  - Steps: Vào vườn, mở Cửa hàng, mua ô 0, mua chậu chung, mua một hạt `aloe` và một `echeveria`. Trước khi sới gửi `sow` cho `echeveria` qua `send`; sau khi sới thử gieo `haworthia` không có hạt. Chọn `echeveria` qua UI và gieo, tưới, bắt sâu, nâng chậu, thu hoạch; sới lại ô 0 và chọn gieo `aloe`.
  - Assert: Cửa hàng có một nút chậu và 10 giống hiện hành, thumbnail chậu/hạt tải được; mua xong ví $130, `potLevel = 1`, hai giống mỗi loại 1 hạt. Hai lần gieo sai không làm xuất hiện cây hay mất hạt. Gieo Echeveria đặt `cropSpecies = "echeveria"`, `cropPhase = "sown"`, hết hạt Echeveria nhưng còn 1 Aloe. Bắt sâu ghi đúng Echeveria, nâng trừ 1 sâu, giữ cấp hoặc tăng 1; thu được 1 Echeveria, chậu còn nguyên cấp vừa đạt. Gieo lại đặt `cropSpecies = "aloe"` và trừ hạt Aloe; giữ kiểm tra bán cây và rời vườn của test hiện có.
- [x] T2. Khách gieo vào chậu chung — quyền mua và đồng bộ hạt/cây — tests/farm.spec.ts
  - Setup: Hai context độc lập, host riêng có $200, khách riêng vào cùng phòng bằng `roomIdOf` và `joinAsGuest`.
  - Steps: Giữ kiểm tra khách bị từ chối mua bằng UI và `send`. Host mua ô 0, chậu và 1 hạt `haworthia`; khách sới, chọn Haworthia rồi gieo từ tab Vườn.
  - Assert: Khách không làm đổi ví chủ hoặc mua được chậu; hai phiên thấy cùng `potLevel = 1`, sau gieo cùng `cropSpecies = "haworthia"`, `cropPhase = "sown"`, số hạt Haworthia bằng 0.
- [x] T3. Vườn cũ vẫn hoạt động — giữ cấp chậu, tồn kho và mô phỏng offline qua nạp lại — tests/farm.spec.ts
  - Setup: Một host mới từ JSON `offlineFarmSave` của spec, ghi chậu kiểu cũ `{ species: "lettuce", level: 2 }` vào fixture JSON thô, 1 hạt xà lách, bốn người làm và chim cấp 3 với mốc đã qua.
  - Steps: Vào vườn, kiểm tra trạng thái catch-up, mở Cửa hàng kiểm tra hạt cũ vẫn mua được; đọc file đã lưu qua `shopFile` và mở lại như test hiện có.
  - Assert: Chậu vẫn cấp 2, nhận diện tương thích là `lettuce`, người gieo xà lách còn hoạt động; kho có đúng 1 xà lách thu hoạch và 0 hạt xà lách, hàng hạt xà lách vẫn bán được, mở lại không nhân đôi sản lượng. Giữ kiểm tra chim/kho sâu, căn mốc fixture nếu cấp 2 làm đổi thứ tự bắt sâu.

## Trạng thái hiện tại
Lưu ý: Các ảnh cây hiện có vẽ chậu liền với cây, nên dáng chậu trên ảnh có thể khác khi cây lớn; đó vẫn là cùng một chậu và cùng cấp trong trò chơi.

- Bước 1 xong (commit 6cc2e6c): `shared/src/farm.ts` bỏ `potPrice` khỏi `FarmCropDef`, thêm `FARM_POT_PRICE = 20` và `farmUpgradePestSpecies(cropSpecies, pests)` (bộ chọn sâu nâng chậu: sâu giống đang trồng ưu tiên, sau đó theo thứ tự `FARM_CROPS`; tỷ lệ 65%/35% giữ nguyên). `FarmPotSave = { level, legacySeedSpecies? }` — dấu tương thích chỉ đặt cho chậu cũ mang giống `legacy`, giữ quyền mua hạt/thuê người gieo giống đó. `FarmAction`/`parseFarmAction`: `buy_pot` chỉ nhận `plot`, `sow` nhận `plot` + `species` hợp lệ. `server/src/shop/Farm.ts`: `buy_pot` bán chậu chung $20 (mua ô → chưa có chậu → đủ tiền), `sow` kiểm ô đã mua/đã sới/trống/có chậu rồi trừ đúng 1 hạt đã chọn, `hasPotOf` tra dấu tương thích, `runWorker` gieo giống đã thuê vào chậu trống bất kỳ, `upgrade_pot` tiêu 1 sâu qua bộ chọn chung. `ShopStore.parseFarmSave` giữ nguyên cấp hợp lệ, chỉ đổi `species` cũ thuộc `legacy` thành `legacySeedSpecies` (đọc cả JSON cũ `{species, level}` lẫn dạng mới), giữ cây/kho/người làm. `schema.ts` giữ nguyên tên field `potSpecies` nhưng ý nghĩa mới là dấu tương thích ("" = chậu thường), `potLevel > 0` nhận diện chậu; `mirrorFarm` đồng bộ dấu riêng. Quyền host/khách và hiệu ứng dụng cụ giữ nguyên. `npm run typecheck` PASS (server + client).
Lưu ý: Ngoài plan, bước 1 phải sửa 4 dòng `crop.potPrice` → `FARM_POT_PRICE` trong `client/src/ui/FarmPanel.ts` vì bỏ `potPrice` khỏi `FarmCropDef` làm gãy typecheck client; chỉ thay giá hiển thị, các nút đó đã được bước 2 viết lại thành một nút chậu.

- Bước 2 xong (commit 8b5cc66): FarmPanel có một nút `#farm-buy-pot` ("Chậu dùng chung · $20", thumbnail tạm dùng ảnh chậu aloe trống — bước 3 sẽ nối helper `farmPotArtUrl`) thay cho 10 nút mua chậu theo giống; mục Hạt giống giữ nguyên từng hàng riêng. Tab Vườn thêm bộ chọn `#farm-seed-select` cạnh nút Gieo (grid: sới|tưới, chọn hạt|gieo, bắt sâu|thu hoạch, nâng chậu), option theo `FARM_CROPS` chỉ liệt kê giống còn ≥ 1 hạt (text `Tên · N hạt`, placeholder "Chưa có hạt giống" khi kho rỗng), lựa chọn lưu trong `seedPick` và giữ qua các lượt render 300 ms (chỉ rebuild option khi danh sách/số hạt đổi), nút Gieo gửi `{ action: "sow", plot, species: seedPick }` và disable hợp lý (chưa mua ô / chưa có chậu / chưa sới / đang có cây / hết hạt). `updatePlotCard` hiện riêng tên cây (`cropSpecies`) và cấp chậu (`Chậu I/II/III`, chậu legacy kèm tên giống cũ trong ngoặc từ dấu `potSpecies`). Nút Nâng chậu dùng `farmUpgradePestSpecies` nên title báo đúng loại sâu sẽ bị trừ (sâu giống đang trồng ưu tiên, sau đó theo `FARM_CROPS`). `hasPot`/hàng hạt/hàng kho giữ quy tắc hiển thị giống cũ qua dấu tương thích. `style.css` thêm `.farm-actions select` để bộ chọn vừa ô grid hẹp. `npm run typecheck` PASS (server + client).
Selectors: #farm-buy-pot (nút mua chậu chung), #farm-seed-select (bộ chọn hạt; option value là id giống, text "Tên · N hạt"), #farm-sow, #farm-till, #farm-water, #farm-catch, #farm-harvest, #farm-upgrade, #farm-msg, .farm-tab[data-tab="garden"|"shop"], .farm-buy-seeds[data-species], .farm-plot[data-plot] (client/src/ui/FarmPanel.ts)

- Bước 3 xong (commit e85d20e): `farmArt.ts` thêm `farmPotArtKey(level)`/`farmPotArtUrl(level)` — chậu trống chung `aloe-pot-{cream,pink,terracotta}` theo cấp (key đã nằm trong `FARM_ART_KEYS` nên không tải asset mới). `FarmView.renderPlot`: potTag hiển thị "🪴 Chậu I/II/III" theo `potLevel > 0` (chậu legacy kèm tên giống cũ của dấu), cây đang lớn lấy sprite theo `cropSpecies` + `potLevel`, ô trống/pha "sown" hiện chậu trống chung theo cấp, giống thiếu sprite (legacy) giữ emoji trên nền chậu chung. `FarmPanel.constructor` nối thumbnail nút chậu qua `farmPotArtUrl(1)`. Docs: README phần Vegetable garden viết lại theo hành vi mới (một nút chậu $20 dùng chung, mua hạt theo giống, gieo chọn hạt từ kho, nâng tốn 1 sâu bất kỳ — ưu tiên sâu giống đang trồng, marker tương thích của vườn cũ); AGENTS.md cập nhật mô tả FarmView/farmArt (`farmPotArtKey/farmPotArtUrl`, chậu = `potLevel > 0`, `potSpecies` chỉ là dấu legacy), FarmPanel (bộ chọn hạt + nút chậu chung) và bullet `farm.ts` (`sow` kèm species, `buy_pot` chỉ plot, `farmUpgradePestSpecies`); các phần khác của README/AGENTS (Mobile, Controls, Architecture) đã rà — vẫn đúng, không đổi. `npm run typecheck` PASS (server + client).

- Bước 4 xong: `tests/farm.spec.ts` cập nhật theo thiết kế T68. T1 mua ô + một nút `#farm-buy-pot` ($20) + 1 hạt aloe + 1 hạt echeveria, kiểm thumbnail chậu/hạt, hai lần gieo sai (trước sới, giống không có hạt) không đổi cây/hạt, chọn `echeveria` qua `#farm-seed-select` rồi gieo, bắt sâu/nâng chậu đúng Echeveria, thu hoạch giữ cấp chậu, bán Echeveria, sới lại và gieo `aloe` còn 1 hạt, thoát vườn. T2 host mua ô + chậu chung + 1 hạt haworthia, khách bị từ chối mua bằng UI và `send`, khách sới/chọn haworthia/gieo, hai phiên cùng thấy `potLevel = 1`, `cropSpecies = "haworthia"`, `cropPhase = "sown"`, hết hạt; giữ kiểm bán host-only. T3 fixture `offlineFarmSave` ghi chậu kiểu cũ `{ species: "lettuce", level: 2 }`, assert giữ cấp 2 + marker `lettuce` + người gieo xà lách hoạt động, kho đúng 1 xà lách/0 hạt, hàng hạt vẫn bán, mở lại không nhân đôi. T65 T1 đổi chậu sang `{ level: 1 }` và payload `sow` kèm `species: aloe.id`. `npm run typecheck` PASS; `npx playwright test tests/farm.spec.ts` PASS 4/4.
Lưu ý: Cả bộ e2e có test `sit-chair.spec.ts` fail không ổn định (không liên quan vườn, diff không đụng seating).
Lưu ý: Docs checked: bước 4 chỉ sửa spec nên không cần đổi README/AGENTS.
Lưu ý: T1 bán Echeveria trước rồi mới sới/gieo lại Aloe để giữ nguyên phần kiểm tra bán cây của spec cũ; thứ tự này không ảnh hưởng mục tiêu.

## Test status
- Lần chạy cuối: bước 4 — `npm run typecheck` PASS (server + client); `npx playwright test tests/farm.spec.ts` PASS 4/4.
- Kết quả từng test:
  - T1: PASS
  - T2: PASS
  - T3: PASS
- Fail chi tiết: không còn ở vườn; 4 test sit-chair flaky ngoài phạm vi task. T65 T1 (hồi quy, cùng spec) PASS.

## Verify
- `npm run typecheck`: PASS.
- Cả bộ e2e: 102 passed, 4 failed — cả 4 đều ở `tests/sit-chair.spec.ts` (ghế ngồi, không đụng vườn); chạy lại riêng file đó thì lúc 1 lúc 2 test fail, kết quả đổi theo lần chạy nên là flaky, diff của task không sửa seating. Toàn bộ `tests/farm.spec.ts` (T1–T3 + T65 T1) PASS.
- Cửa hàng vườn: một nút chậu chung $20 trong "Đất & chậu", mục Hạt giống riêng, ví $130 sau khi mua — PASS (`.agents/screenshots/task-68-cua-hang-vuon.png`).
- Chọn hạt: Echeveria gieo qua `#farm-seed-select`, ô hiện "Sen đá Echeveria · Chậu I", hết hạt Echeveria thì bộ chọn chuyển sang giống còn hạt — PASS (`.agents/screenshots/task-68-chon-hat.png`).
- Hai phiên (khách gieo vào chậu chung, đồng bộ) được T2 kiểm bằng spec.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa: 0 (typecheck PASS ngay lần chạy đầu sau mỗi bước 1–3)
- Model dùng: opencode-go/glm-5.3
