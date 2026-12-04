# Task: Hiển thị hai nhân vật đi làm và quay về nhà

APPROVED_BY_MANAGER

Verify mode: full

## Mục tiêu
- Chủ và khách thấy Hoa hướng dương hoặc Nấm đi từ cửa nhà đến cạnh đúng ô, dùng dụng cụ theo vai trò rồi về nhà và biến mất khi rảnh.
- Nhiều nhân viên có thể di chuyển cùng lúc, kể cả khi cùng ngoại hình; người vào giữa chuyến thấy ngay đúng chặng. Giữ nguyên luật nông trại và kết quả do server quyết định.

## Ý tưởng
- Tách hai bộ sprite trong suốt từ ảnh mẫu, giữ nét pixel và lật ngang khi đổi hướng.
- Dùng giờ của chuyến đã đồng bộ để vẽ vị trí mỗi khung hình; lúc đến ô, dùng lại hình cuốc, xẻng, bình tưới và liềm.
- Kiểm tra vòng đi–làm–về từ hai phiên, vào vườn giữa chuyến và hai nhân viên cùng ngoại hình làm song song.

## Quyết định đã chốt
- Theo epic T83: mỗi `task` tối đa một nhân viên; ngoại hình do server chọn khi thuê và lưu lại, có thể trùng giữa các vai trò. Không đổi luật thuê, quyền chủ/khách, nhịp danh nghĩa 6 giây hay bắt kịp ngoại tuyến.

## Ngữ cảnh
- `.agents/attachments/T85/req-1.jpg`: ảnh nền trắng, lưới 3 cột × 4 hàng, cánh vàng/váy nâu ở hai hàng trên và Nấm mũ đỏ đốm kem/cổ lá xanh ở hai hàng dưới. Với Hoa: trái là chính diện, giữa nhìn trái (hàng 2 có bước chân), phải là lưng. Với Nấm: trái chính diện, giữa hàng 3 gần chính diện, giữa hàng 4 nghiêng trái/bước chân, phải là lưng; không coi mọi cặp khung cùng cột là hai chân bước tương đương. Giữ các đốm kem và viền đậm khi bỏ nền. Bản nguồn tương ứng đã có tại `client/assets-src/farm-workers-t83.jpg`; dùng bản này, lưu các PNG runtime vào `client/public/assets/farm/workers/` trong repo vì thư mục đính kèm sẽ bị xóa khi ship. `client/assets-src/tools/cut_farm.py` là mẫu tách nền từ mép và resize nearest-neighbor.
- `client/src/scenes/FarmView.ts`: `render(dt = 0)` gọi `renderPlot` với `Date.now()` mỗi frame, `destroy()` được gọi lúc `ShopScene` shutdown. `plotSpot(i)` dùng tâm `{x: FARM.x + 250 + (i % 3)*220, y: 210 + floor(i/3)*170}`; ô 160×110, chân chậu lệch xuống 32 px và nhãn nằm dưới ô. `drawWorkerHome()` đã vẽ nhà tại depth `-900`; chân cửa là `FARM_WORKER_HOME = {x: FARM.x + 88, y: FARM.y + 210}` (`shared/src/world.ts`).
- `room.state.farm.workers` (`shared/src/schema.ts`) có `task`, `appearance`, `plotId`, `departAt`, `workAt`, `returnAt`, `nextActAt`; rảnh là `plotId=-1` và ba mốc bằng 0. `plotId` khớp `FarmPlot.id` (0–5), không phải nhãn ô (1–6). `server/src/shop/Farm.ts` đặt 2 giây từ rời nhà đến `workAt` và 2 giây từ đó đến `returnAt`, không có mốc riêng kết thúc trình diễn dụng cụ. Room tick nông trại mỗi giây; patch cập nhật ô có thể đến sau `workAt`. Worker có thể tới đích nhưng thao tác bị server bỏ qua nếu ô đã được xử lý.
- `client/src/scenes/ShopScene.ts` đã gọi `preloadFarmToolTextures(this)`; `farmToolTextureKey(action: FarmToolAction)` ở `farmToolArt.ts` trả `farm-tool-hoe`, `farm-tool-shovel`, `farm-tool-watering-can`, `farm-tool-scythe` cho till/sow/water/harvest. Có sẵn `FARM_TOOL_SECONDS = 0.8`, `FARM_TOOL_LONG_EDGE_PX = 24`. `client/src/testHook.ts` có mẫu đọc sprite thật qua `farmTool` → `ShopScene.farmToolInfo`; `main.ts` đã truyền `getShopScene` vào `installTestHook`.
- `tests/farm.spec.ts`: tái dùng `uniqueUser()`, `snap(page)`, `send(page, type, payload)`, `roomIdOf(host)` (`window.__GAME__.room.roomId`), `joinAsGuest`, `enterFarm`, `expectTripBeforeWork` và `TOOL_TEXTURE`. `enterFarm` gửi `debug_warp` tới `FARMS_GATE_CENTER` rồi `use_door`, chờ `#farm-panel` hiện; khách dùng `/?test=1&room=<roomId>` và context riêng. Nạp tiền/trạng thái bằng `emptyFarmSave(base)` và `writeShopSave` từ `tests/helpers.ts` trước `joinAsHost`; không import TS server từ Playwright. Worker trong save dùng `task`, `appearance`, `nextActAt`, bỏ `trip` khi rảnh; pot rỗng dùng `{level: 1}` và seed hợp lệ là `aloe`.

## Plan
- [x] 1. [vừa] `client/assets-src/tools/cut_farm_workers.py` → tạo công cụ cắt hai bộ PNG RGBA từ `client/assets-src/farm-workers-t83.jpg` vào `client/public/assets/farm/workers/{sunflower,mushroom}.png`. Tách nền trắng nối với mép từng crop, giữ chi tiết sáng/viền và bỏ quầng JPEG; dùng ô kích thước cố định, cùng tỷ lệ và chân neo nhất quán giữa khung. Giữ khung chính diện, lưng, nghiêng trái và tư thế bước có sẵn; dùng nhịp nhún rất nhẹ khi cặp khung gần trùng, không kéo dãn hình. `client/src/scenes/farmWorkerArt.ts` → định nghĩa kích thước/thứ tự khung và `preloadFarmWorkerTextures(scene)`; gọi trong `client/src/scenes/ShopScene.ts` → `preload()`.
- [x] 2. [khó] `client/src/scenes/FarmView.ts` → `render()`/`renderWorkers()`/`destroy()`: quản lý sprite và dụng cụ theo `task`, chọn texture từ `appearance`, dọn đối tượng khi worker biến mất và khi hủy view. Tính lại từ giờ tuyệt đối mỗi frame: trước `departAt` hoặc từ `returnAt` trở đi thì ẩn; đi từ chân cửa tới điểm đứng cạnh chậu trước `workAt`, dừng ngắn tại ô (tối đa `FARM_TOOL_SECONDS`, chừa thời gian về), rồi nội suy về đúng cửa trước khi ẩn. Hiện và nhúc nhích dụng cụ đúng vai trò chỉ trong nhịp đứng cạnh ô; không biến gesture thành kết quả công việc hay dựa vào patch ô để kích hoạt animation. Chọn hướng theo đoạn di chuyển, lật khung trái sang phải khi cần, lấy nhịp bước theo tiến độ chuyến. Chọn chân đứng và tỉ lệ sprite để không đè chậu hay nhãn tại đích; xử lý mốc/ô thiếu hoặc không hợp lệ bằng cách ẩn. Không tạo tween theo thời điểm nhận patch, không gửi hành động và không sửa schema/server. `README.md` → Vegetable garden và `AGENTS.md` → Codebase Map: thay mô tả chờ diễn hoạt bằng hành vi thực tế và ghi vị trí asset.
- [x] 3. [vừa] `client/src/testHook.ts` → thêm access test-only qua `installTestHook`, nối `client/src/scenes/ShopScene.ts` → `farmWorkerRenderInfo()` và `client/src/scenes/FarmView.ts` → snapshot các sprite đang hiện: `task`, tọa độ chân `x/y`, texture/frame và khóa texture dụng cụ hoặc `null`. Đọc từ sprite thực, không tính lại từ schema; ghi dòng `Selectors:` với chữ ký/field thật vào Trạng thái hiện tại (không có selector DOM mới).
- [x] 4. [vừa] `tests/farm.spec.ts` → thêm `T85 T1` và `T85 T2` dưới đây, đọc dòng `Selectors:` trước khi gọi hook mới. Poll theo mốc, dùng khoảng 25–60 ms trong nhịp dụng cụ và chừa biên cho patch; không ngủ theo thời lượng cố định. Chạy `npm run typecheck` và `npx playwright test tests/farm.spec.ts -g "T85"`; ở Verify chạy `npm run typecheck` và `npx playwright test`. Node cần ≥20.10; nếu shell còn 20.9 thì dùng bản 20.19.5 có sẵn nếu tìm thấy. Verify hai phiên trên URL của phòng, thử thêm khách vừa join room khi lượt đang chạy, soi viền pixel/điểm đứng; lưu ít nhất `.agents/screenshots/task-85-worker-at-plot.png`.

## Test cases
- [x] T1. Chủ thấy trọn vòng, khách vào vườn giữa chuyến — sprite đúng ngoại hình và vị trí theo giờ chuyến, cuốc hiện tại ô rồi cả hai ẩn ở nhà — tests/farm.spec.ts
  - Setup: hai username duy nhất, hai context; host save $200, vườn trống và worker `till`/`sunflower` rảnh (`nextActAt: base`). Host vào vườn, khách đã join cùng room và đứng ở cổng vào vườn.
  - Steps: xác nhận `till` rảnh và không có sprite; host `send(host, "farm_action", {action: "buy_plot", plot: 0})`. Bắt chuyến đi ô 0 trên cả hai schema; khi host đã thấy sprite đi được một đoạn và còn thời gian trước `workAt`, cho khách `enterFarm(guest)`. Poll hai snapshot song song qua nhịp làm, nhịp về và lúc hết chuyến.
  - Assert: sprite Hoa hướng dương của host tiến từ cửa về ô; ở mẫu đầu của khách trong vườn, sprite đã nằm giữa đường theo mốc của chính chuyến đó, không bắt đầu sát cửa. So tọa độ hai phiên với dung sai theo thời gian lấy mẫu; cả hai thấy cuốc `TOOL_TEXTURE.till` tại chân đứng cạnh ô, sau đó không còn cuốc khi sprite tiến về cửa. Sau `returnAt` không còn sprite hiển thị ở hai phiên.
- [x] T2. Hai vai trò trùng ngoại hình — hai sprite Nấm độc lập và dùng hai dụng cụ tại hai ô — tests/farm.spec.ts
  - Setup: một host duy nhất với $200; `emptyFarmSave(base)` có ô 0 đã mua chưa xới, ô 1 đã mua/xới có pot cấp 1 rỗng, `storage.seeds.aloe = 1`. Ghi `till` và `sow` đều `mushroom`, cùng `nextActAt` trong tương lai (ví dụ `base + 15_000`, đủ để mở phiên và vào vườn).
  - Steps: `joinAsHost` → `enterFarm`, poll snapshot thật và `snap(page)` khi hai chuyến bắt đầu, đến hai ô và kết thúc.
  - Assert: thấy cùng lúc đúng hai sprite Nấm gắn `till`/`sow`, chân đứng ở hai vị trí khác nhau cạnh ô đích 0/1, lần lượt dùng `TOOL_TEXTURE.till`/`TOOL_TEXTURE.sow`. Cả hai biến mất khi hai chuyến hết; không có sprite dùng chung bị ghi đè hoặc dụng cụ sót lại.

## Trạng thái hiện tại
- Bước 1 xong: `cut_farm_workers.py` cắt hai spritesheet RGBA (`sunflower.png`/`mushroom.png`, 171×128, ô 57×64, cột front/side/back × hàng stand/step, chân neo đáy ô, cùng tỷ lệ); `farmWorkerArt.ts` định nghĩa kích thước/thứ tự khung + `preloadFarmWorkerTextures`; đã gọi trong `ShopScene.preload()`. `npm run typecheck` PASS.
- Bước 2 xong: `FarmView.renderWorkers/renderWorker` vẽ mỗi worker theo giờ tuyệt đối (ẩn trước `departAt`/từ `returnAt`; đi cửa→điểm đứng cạnh ô trước `workAt`, dừng ≤ `FARM_TOOL_SECONDS` nhúc nhích dụng cụ theo `task`, rồi về cửa), chọn khung theo hướng di chuyển + lật khung side khi sang phải + nhịp bước `WORKER_STEP_MS`, ẩn khi mốc/ô không hợp lệ; không sửa schema/server, không gửi hành động. Đã cập nhật README (Vegetable garden) và AGENTS (Codebase Map). `npm run typecheck` PASS.
- Bước 3 xong: test hook `farmWorkers()` đọc từ sprite thật. `npm run typecheck` PASS.
- Selectors: `window.__GAME__.farmWorkers()` → `{ task, x, y, textureKey, frame, tool }[]` (client/src/testHook.ts → ShopScene.farmWorkerRenderInfo() → FarmView.workerRenderInfo(); `tool` là khóa texture dụng cụ hoặc null).
- Docs checked: README/AGENTS đã cập nhật ở bước 2.
- Lưu ý: `mobile-build-ui T1` fail sẵn trên code gốc, không liên quan. Điểm đứng worker là bên phải ô (`at.x + PLOT_W/2 + 10`, chân tại `at.y + PLANT_BASE_Y`), hướng nhìn trái về phía chậu; tỉ lệ `WORKER_SCALE = 0.85`.

## Test status
- Lần chạy cuối: T85 2/2 PASS; cả bộ e2e: chỉ `mobile-build-ui T1` fail (cũng fail trên code gốc, không liên quan)
- Kết quả từng test:
  - T1: PASS
  - T2: PASS
- Fail chi tiết:

## Verify
- Bug tìm thấy khi chạy test và đã sửa: `FarmView.renderWorkers` tạo view nhưng không lưu vào map nên sprite không bao giờ hiện (`client/src/scenes/FarmView.ts`).
- T1 PASS, T2 PASS (`npx playwright test tests/farm.spec.ts -g "T85"`, Node 20.19.5), `npm run typecheck` PASS.
- Ảnh: `.agents/screenshots/task-85-worker-at-plot.png` — Hoa hướng dương đứng cạnh Ô 1 cầm cuốc.
- Lưu ý: `mobile-build-ui T1` fail sẵn trên code gốc (không thuộc task này).

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
