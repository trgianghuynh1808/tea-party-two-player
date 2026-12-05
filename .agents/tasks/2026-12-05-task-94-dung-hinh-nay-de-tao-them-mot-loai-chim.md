# Task: T94 — Thêm Chim Băng bắt sâu cho vườn

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Thêm một loại chim bắt sâu dùng hình xanh băng đính kèm, mua được trong Cửa hàng vườn và không thay hình chim hiện tại ở các cấp cũ.
- Chim vỗ cánh bay từ nhà đến trên luống sâu, bắt sâu vào kho chung rồi bay về nhà, với cùng thời lượng đi/làm/về như nhân viên.

## Ý tưởng
- Thêm Chim Băng làm cấp kế tiếp trong danh mục mua chim hiện có của chủ vườn.
- Cắt các tư thế cánh từ ảnh thành sprite nền trong suốt; dùng lại hành trình bay của chim lửa và chọn sprite theo cấp.

## Quyết định đã chốt
-

## Ngữ cảnh
- Ảnh duy nhất `.agents/attachments/T94/req-1.jpg` (896×1200): lưới 3 cột × 4 hàng, chim pixel art nhìn sang phải, thân xanh cyan/băng, viền xanh đậm, lấp lánh xanh nhạt, nền trắng; hàng 1–2 có đủ cánh cao/ngang/hạ, hàng 3–4 chủ yếu là biến thể cánh giơ cao. Dev phải copy ảnh này vào `client/assets-src/farm-bird-t94.jpg` trước khi xử lý vì thư mục đính kèm sẽ bị xóa khi ship. Đối chiếu asset T93 tại `client/assets-src/farm-bird-t93.jpg` và `client/public/assets/farm/birds/fire-bird.png`.
- `shared/src/farm.ts`: `FARM_BIRDS` có cấp 1–3, `FARM_BIRD_MAX_LEVEL = FARM_BIRDS.length`. `FarmPanel` hỏi `getFarmBird(farm.birdLevel + 1)` để render `#farm-buy-bird`; `applyFarmAction` (`server/src/shop/Farm.ts`) mua cấp kế bằng `buy_bird`, còn `parseFarmSave` (`server/src/persistence/ShopStore.ts`) giới hạn cấp bằng chính hằng trên. Save chỉ có một `birdLevel` và một `birdTrip`.
- `runBird` dùng `startFarmTrip` chung với nhân viên: đi 4000 ms, dừng 800 ms, về 5000 ms. Mua lúc rảnh đặt `birdNextAt = now + catchSeconds * 1000`; mua giữa chuyến giữ các mốc. `FarmView.renderBird(farm, now)` hiện dùng một sprite, nội suy đường thẳng từ `FARM_WORKER_HOME.y - 22` tới `plotSpot.y - 64`, lật hướng khi về và ẩn ngoài chuyến. Spritesheet cũ 120×100, origin `(0.5, 0.57)`, 4 frame, được preload trong `ShopScene.preload()` qua `preloadFarmBirdTexture(scene)`.
- `tests/farm.spec.ts` (T93 T1) có sẵn `uniqueUser`, `joinAsHost`, `enterFarm`, `snap(page)`, `countOf`, và cách lấy mẫu trong browser theo mốc server; `tests/helpers.ts` có `writeShopSave` để cấp tiền/tạo farm bằng JSON trước khi vào room, không import server TS. `snap` trả `me.money`, `farm.birdLevel`, `birdPlotId`, `birdDepartAt`, `birdWorkAt`, `birdReturnAt`, `plots[5].pest`, `farm.pests`; `window.__GAME__.farmBird()` trả `{x,y,frame,textureKey}` hoặc `null`.

## Plan
- [x] 1. [khó] `shared/src/farm.ts` → `FarmBirdDef`, `FARM_BIRDS`: nối thêm cấp 4 `Chim Băng`, giá $1200, `catchSeconds: 5` như cấp 3 để không tăng nhịp bắt; giữ nguyên cấp 1–3 và dùng lại mua/lưu/chuyến hiện có. Chạy `npm run typecheck`.
- [x] 2. [vừa] `client/src/scenes/farmBirdArt.ts` → `preloadFarmBirdTexture`, `farmBirdTextureKey(level)` (mới); `client/src/scenes/FarmView.ts` → `renderBird`: copy ảnh nguồn như trên, cắt 4 tư thế cánh nhìn sang phải vào `client/public/assets/farm/birds/ice-bird.png` (frame 120×100, ngực cùng neo 60,57, xóa nền/viền trắng JPEG, giữ chi tiết băng; resize nearest). Preload thêm `farm-bird-ice` bằng hook hiện có; cấp 4 dùng texture mới, cấp 1–3 giữ `farm-bird-fire`. Khi đổi texture, vẫn áp frame vỗ cánh hiện tại; giữ một sprite, nguyên độ cao, depth, lật hướng và cách ẩn. Chạy `npm run typecheck`.
- [x] 3. [vừa] `tests/farm.spec.ts` → thêm `T94 T1` theo Test cases, tái dùng fixture và kỹ thuật lấy mẫu của T93 thay vì thêm hook. Chạy `npm run typecheck` và `npx playwright test tests/farm.spec.ts -g 'T94 T1|T93 T[12]'`.
- [x] 4. [dễ] `README.md` → Gameplay phần vườn; `AGENTS.md` → Architecture (`runBird`) và Codebase Map (`FarmView`): cập nhật danh mục và cách chọn hình chim theo cấp, giữ mô tả chung về hành trình. Chạy `npm run typecheck`.

## Test cases
- [x] T1. Mua Chim Băng và xem trọn một chuyến — cấp mới, sprite bay và bắt sâu hoạt động — tests/farm.spec.ts
  - Setup: Một host `uniqueUser()`, `emptyFarmSave(base)` với `birdLevel=3`, `birdNextAt=base+120_000`; luống 5 có nha đam `aloe` ở pha `mature`, `phaseEndsAt=base+120_000`, đã mở/xới/đặt chậu cấp 1 và có sâu; kho sâu trống. `writeShopSave` cấp $1200.
  - Steps: `joinAsHost` → `enterFarm` → mở `.farm-tab[data-tab="shop"]` → click `#farm-buy-bird` → theo dõi `snap(page)` tìm chuyến tới luống 5 → lấy mẫu `farmBird()` và trạng thái kho từ lượt đi, tại luống và lượt về theo mốc chuyến (theo T93 T1).
  - Assert: Trước click nút ghi Chim Băng/$1200; sau click cấp 4, ví $0, nút báo cấp cao nhất và bị khóa. Mốc chuyến chênh đúng 4000/5800 ms; sprite dùng `farm-bird-ice`, có ít nhất hai frame, di chuyển trên đoạn thẳng từ trên nhà đến trên luống rồi ngược lại. Trước `workAt` còn sâu và kho có 0; sau `workAt` (trước khi sâu tái sinh) sâu biến mất và kho có 1. Tới `returnAt`, chuyến cũ kết thúc, không cộng sâu lần hai; chấp nhận chuyến mới bắt đầu ngay nếu sâu đã tái sinh, không buộc sprite ẩn giữa hai chuyến.

## Trạng thái hiện tại
Bước 1: Đã thêm Chim Băng cấp 4 vào danh mục dùng chung, giá $1200, cùng nhịp bắt với cấp 3. Các cấp 1–3 và logic mua, lưu, bay giữ nguyên.
Bước 2: Đã lưu ảnh nguồn T94 và tạo spritesheet bốn tư thế nền trong suốt. Cấp 4 dùng `farm-bird-ice`, cấp 1–3 dùng `farm-bird-fire`; khi đổi texture giữa chuyến, sprite giữ frame vỗ cánh theo mốc hiện tại.
Selectors: #farm-buy-bird, .farm-tab[data-tab="shop"] (client/src/ui/FarmPanel.ts); sprite canvas đọc qua window.__GAME__.farmBird() (client/src/testHook.ts).
Bước 3: T94 T1 xác nhận mua Chim Băng giá $1200, nút mua bị khóa ở cấp 4, chim bay đến luống 5 và trở về theo đúng mốc, kho chỉ nhận một con sâu. T94 và T93 dùng chung hàm lấy mẫu trong trình duyệt.
Bước 4: README.md và AGENTS.md đã ghi danh mục bốn cấp, giá, nhịp kiểm tra sâu và cách chọn hình theo cấp; hành trình đi, dừng trên luống và về nhà giữ nguyên.
Docs checked: README/AGENTS đã cập nhật.

## Test status
- Lần chạy cuối: `npm run typecheck` — PASS (server và client); bước 4 không chỉ định spec Playwright.
- Kết quả từng test:
  - Bước 3: `npx playwright test tests/farm.spec.ts -g 'T94 T1|T93 T[12]'` — PASS (3/3: T94 T1, T93 T1 và T93 T2).
- T1: PASS
- Fail chi tiết:

## Verify
- T1 (mua Chim Băng, chuyến bay, bắt 1 sâu): PASS — chạy lại `npx playwright test tests/farm.spec.ts -g 'T94 T1|T93 T[12]'` 3/3.
- Hình: Chim Băng xanh băng đang bay trên vườn, nút shop khóa "cấp cao nhất (4)": `.agents/screenshots/task-94-ice-bird.png` PASS.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
