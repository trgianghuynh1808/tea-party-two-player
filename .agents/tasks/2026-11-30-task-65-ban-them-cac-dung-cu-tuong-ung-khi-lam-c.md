# Task: T65 — Dụng cụ cầm tay khi làm vườn

APPROVED_BY_MANAGER

Verify mode: full

## Mục tiêu
- Khi người chơi sới đất, gieo hạt, tưới hoặc thu hoạch thành công, hiện lần lượt cuốc, xẻng nhỏ, bình tưới hoặc liềm trên tay đúng nhân vật; bắt sâu vẫn bằng tay.
- Dụng cụ pixel art nhỏ vừa tay, bám theo nhân vật khi di chuyển/đổi hướng và tự biến mất sau thao tác. Hai người trong cùng phòng thấy cùng hiệu ứng; thao tác bị từ chối, giao dịch trong panel và việc tự động không làm nhân vật cầm đồ.

## Ý tưởng
- Dùng bốn sprite rời trong bộ GARDENING TOOLS, thu nhỏ theo thân nhân vật và neo ở cán/tay cầm.
- Dựa vào sự kiện thành công từ server để hiện dụng cụ ngắn lúc thao tác; không thêm trang bị hay đổi cách làm vườn.

## Quyết định đã chốt
-

## Ngữ cảnh
- Nguồn cần copy vào cây game trước khi ship (thư mục đính kèm sẽ bị xoá): `.agents/attachments/T65/GARDENING TOOLS/Hoe.png` → `client/public/assets/farm/tools/hoe.png`; `.agents/attachments/T65/GARDENING TOOLS/Shovel.png` → `client/public/assets/farm/tools/shovel.png`; `.agents/attachments/T65/GARDENING TOOLS/Watering Can.png` → `client/public/assets/farm/tools/watering-can.png`; `.agents/attachments/T65/GARDENING TOOLS/Scythe.png` → `client/public/assets/farm/tools/scythe.png`. Cuốc/xẻng/liềm có đầu bạc ở trên phải, cán gỗ kéo xuống trái; bình xanh ngọc có quai trên, vòi hướng phải.
- Cùng thư mục `.agents/attachments/T65/GARDENING TOOLS/`: `Axe.png` là rìu lưỡi bè, `Hammer.png` là búa đầu khối, `Pickaxe.png` là cuốc chim cong, đều cán chéo; `farmtools.png` là poster nền vàng bày cả bảy món, không dùng làm sprite. Các bản phóng to tương ứng tại `.agents/attachments/T65/GARDENING TOOLS/Gardening Tools/`: `Axe x2 .png`, `Hammer2.png`, `Pickaxex2.png`, `Hoex2.png`, `Shovel x2 .png`, `Watering Can 2x.png`, `Scythex2.png`, không cần copy. `.agents/attachments/T65/tile_soil_tilled.png` là ô đất nâu có luống ngang, dành cho T66.
- `BobaShopRoom.handleFarmAction(client, payload)` đã kiểm tra `areaOf(player) === "farm"`, dùng `parseFarmAction` và `hostShop.runFarmAction(action, isHost)`. `result.ok` đôi khi đi cùng thông báo `InteractFailed` có nội dung kết quả nâng chậu; đừng dùng thông báo đó hay bản patch vườn để suy ra ai thao tác.
- `ShopScene.bindRoom` giữ `players` theo `sessionId`; `createPlayerView` đặt sprite trong `container` tại `FEET_Y`, thân cao `CHARACTER_BODY_PX = 60` (`characterArt.ts`). `update` chạy nội suy trước `animateWalk`; `view.direction` là hướng vẽ hiện tại. `FarmPanel` gửi `Messages.FarmAction`; plot được chọn mặc định là 0, nút có sẵn `#farm-till`, `#farm-sow`, `#farm-water`, `#farm-harvest`. Build/Decorate không bật trong vườn.
- `tests/farm.spec.ts` có `uniqueUser`, `snap`, `send`, `enterFarm`/`exitFarm` (warp + `use_door`, cấu hình test có `DEBUG_WARP=1`), `joinAsGuest`, `roomIdOf`. `writeShopSave` ghi JSON `server/data/shops/`, dùng `emptyFarmSave` từ `@boba/shared`, không import TS server. Guest mở `/?test=1&room=<roomId>` với `window.__GAME__.room.roomId` của host; ID nhân vật là `window.__GAME__.room.sessionId`.

## Plan
- [x] 1. [khó] `shared/src/index.ts` → thêm `ServerEvents.FarmToolUsed` và kiểu payload `{ sessionId, action }`, với `action` chỉ là `till | sow | water | harvest`. `server/src/rooms/BobaShopRoom.ts` → `handleFarmAction`: broadcast một lần cho phòng hiện tại (kể cả người gửi) chỉ sau `result.ok` với một trong bốn action; lấy `sessionId` từ `client`, giữ nguyên kết quả game, lưu trữ và thông báo cũ.
- [x] 2. [vừa] `client/src/scenes/ShopScene.ts` → `preload`, `bindRoom`, `createPlayerView`, `update`: copy bốn PNG tới các đích trong Ngữ cảnh, preload bằng hàm `preloadFarmToolTextures` và map action → texture trong `client/src/scenes/farmToolArt.ts`. Đặt ảnh trong container của từng `PlayerView`, neo tay cầm ngang thân (~20–26 px cạnh dài ở tỉ lệ thế giới, giữ tỉ lệ ảnh và cạnh pixel), lật/đổi vị trí theo hướng nhìn. Hiện khoảng 0,8 giây, thay dụng cụ và reset thời hạn khi nhận thao tác mới; ẩn khi rời vườn hoặc hết hạn, dọn theo vòng đời player/scene và huỷ listener khi shutdown. Không dùng `heldItem` chung với ly hay cần câu.
- [x] 3. [vừa] `client/src/testHook.ts` → `GameTestHook` / `installTestHook` và `client/src/scenes/ShopScene.ts` → `farmToolInfo(sessionId)`: thêm `window.__GAME__.farmTool(sessionId): { action, textureKey, displayWidth, displayHeight } | null`, đọc sprite thực sự đang hiện (null khi ẩn/không có scene/player); ghi bốn texture key thực tế vào Trạng thái hiện tại cho bước test.
- [x] 4. [vừa] `tests/farm.spec.ts` → thêm case `T65 T1` theo Test cases, đọc texture key trong Trạng thái hiện tại; chạy `npx playwright test tests/farm.spec.ts -g "T65 T1"`.
- [x] 5. [vừa] `README.md` → Vegetable garden: mô tả ngắn dụng cụ trên tay; `AGENTS.md` → Architecture / Codebase Map: bổ sung sự kiện và điểm render. Chạy `npm run typecheck` và `npx playwright test`.

## Test cases
- [x] T1. Dụng cụ đúng người và đúng lúc — hai phiên thấy thao tác hợp lệ, không hiện đồ khi bị từ chối — tests/farm.spec.ts
  - Setup: hai context với tên duy nhất; seed save host `{ version: 1, money: 200, decorations: [], farm }`, dùng `emptyFarmSave(Date.now())`, plot 0 đã mua, chưa sới, chậu `{ species: "aloe", level: 1 }`, kho `seeds.aloe = 1`; plot 1 đã mua/sới, chậu aloe cấp 1 và `crop: { species: "aloe", phase: "ripe", phaseEndsAt: 0 }`. Không có nhân công/chim. Host và guest vào cùng vườn qua helper.
  - Steps: guest gửi `farm_action` `sow` plot 0 trước khi sới; guest click `#farm-till`; guest click `#farm-sow` rồi `#farm-water` sau khi UI tương ứng enable; cuối cùng guest gửi `farm_action` `harvest` plot 1. Poll hai trang song song ngay sau từng thao tác, trong cửa sổ hiển thị, không sleep cố định; sau thu hoạch đợi hiệu ứng hết.
  - Assert: lần gieo bị từ chối có `#farm-msg` chứa `sới`, plot 0 chưa có cây, cả hai trang đều không thấy dụng cụ. Sau từng thao tác hợp lệ, hook ở cả hai trang thấy cùng dụng cụ đúng action/texture trên guest (cuốc/xẻng/bình/liềm theo thứ tự), cạnh dài 20–26 px (cho phép sai số làm tròn), host không cầm đồ. Plot 0 lần lượt `tilled = true`, `cropPhase = "sown"`, `cropPhase = "seed"`; plot 1 hết cây và kho `vegetables.aloe = 1` sau thu hoạch. Sau timeout cả hai trang trả `null` cho guest.

## Trạng thái hiện tại
- Bước 1 xong: `shared/src/index.ts` thêm `ServerEvents.FarmToolUsed` ("farm_tool_used"), type `FarmToolAction` ("till" | "sow" | "water" | "harvest"), hằng `FARM_TOOL_ACTIONS`, guard `isFarmToolAction` và interface payload `FarmToolUsedEvent { sessionId, action }`. `server/src/rooms/BobaShopRoom.ts` `handleFarmAction` broadcast `FarmToolUsed` cho cả phòng (kể cả người gửi) chỉ khi `result.ok` và action tag thuộc bốn action tending; `sessionId` lấy từ `client.sessionId`, mọi kết quả game/message cũ giữ nguyên.
- Bước 2 xong: copy 4 PNG vào `client/public/assets/farm/tools/{hoe,shovel,watering-can,scythe}.png`. `client/src/scenes/farmToolArt.ts` (mới) map action → texture (`farmToolTextureKey`), hằng `FARM_TOOL_SECONDS = 0.8`, `FARM_TOOL_LONG_EDGE_PX = 24`, hàm `preloadFarmToolTextures`. `ShopScene`: preload 4 texture (NEAREST filter trong create), `PlayerView` thêm `farmTool`/`farmToolAction`/`farmToolUntil`, sprite ẩn trong container (giữa sprite và name, không đụng `heldItem`/cần câu), listener `ServerEvents.FarmToolUsed` trong `bindRoom` gọi `showFarmTool` (đổi texture + reset 0,8 s), `placeFarmTool` đặt/lật theo `view.direction` (bảng `FARM_TOOL_PLACEMENT`), `updateFarmTool` trong `update` ẩn khi hết hạn hoặc `areaOf !== "farm"`; listener được huỷ qua `Phaser.Scenes.Events.SHUTDOWN`, sprite bị destroy theo container của player. Bước 5 chưa làm.
- Bước 3 xong: `ShopScene.farmToolInfo(sessionId)` đọc sprite đang hiện (null khi ẩn/không có scene/player); `client/src/testHook.ts` mở rộng `StationLabelScene`/`GameTestHook`/`installTestHook` thêm `window.__GAME__.farmTool(sessionId) -> { action, textureKey, displayWidth, displayHeight } | null`. Bốn texture key thực tế cho bước test: till → `farm-tool-hoe`, sow → `farm-tool-shovel`, water → `farm-tool-watering-can`, harvest → `farm-tool-scythe` (kèm `FARM_TOOL_LONG_EDGE_PX = 24` → cạnh dài hiển thị 24 px, trong khoảng 20–26). Bước 5 chưa làm.
- Bước 4 xong: `tests/farm.spec.ts` thêm case `T65 T1` (hai context host/guest, seed save vườn plot 0 chưa sới + plot 1 ripe, chỉ guest thao tác). Helper `sessionIdOf`/`farmTool`/`expectFarmToolOn`/`expectNoFarmTool` poll song song hai trang ngay sau mỗi thao tác, đọc `window.__GAME__.farmTool` trong cửa sổ 0,8 s (không sleep cố định), kiểm tra action/texture key/cạnh dài 20–26 px và host không cầm đồ; sau thu hoạch đợi cả hai trang trả `null`. `npx playwright test tests/farm.spec.ts -g "T65 T1"` PASS. Bước 5 chưa làm.
- Selectors: `window.__GAME__.farmTool(sessionId)` (client/src/testHook.ts); texture keys `farm-tool-hoe` / `farm-tool-shovel` / `farm-tool-watering-can` / `farm-tool-scythe` (client/src/scenes/farmToolArt.ts); nút `#farm-till` / `#farm-sow` / `#farm-water` / `#farm-harvest`, `#farm-msg` (client/src/ui/FarmPanel.ts).
- Lưu ý: lệch Test cases ở setup plot 1 — `phaseEndsAt` dùng `base - 1000` thay vì `0`, vì `parseFarmSave` (server/src/persistence/ShopStore.ts:337) bỏ cây không phải `sown` khi `phaseEndsAt <= 0`, khiến cây ripe không được nạp và harvest bị từ chối. Hành vi game không đổi; đây chỉ là cách seed save trong test.
- Lưu ý: broadcast dùng `this.broadcast` nên cả người gửi cũng nhận event (đúng yêu cầu "kể cả người gửi"); các action khác (mua, thuê, bắt sâu, nâng chậu, bán) không phát event. Chưa kiểm tra trực quan vị trí/điểm neo tay (thuộc Verify phase).

## Test status
- Lần chạy cuối: `npm run typecheck` PASS (server + client) và `npx playwright test tests/farm.spec.ts -g "T65 T1"` PASS sau bước 4.
- Kết quả từng test:
  - T1: PASS (`tests/farm.spec.ts` → `T65 T1`)
- Fail chi tiết:

## Verify
- T1 (`npx playwright test tests/farm.spec.ts -g "T65 T1"`): PASS — hai phiên thấy cuốc/xẻng/bình/liềm đúng thứ tự trên guest, host không cầm đồ, thao tác bị từ chối không hiện gì.
- Ảnh: `.agents/screenshots/task-65-farm-tool.png` — bình tưới nằm ở tay phải nhân vật, vừa tay (24 px).
- `npm run typecheck`: PASS. Cả bộ e2e: 104 pass, 2-3 fail ở spec không liên quan (fishing T50 T2, mobile-build-ui T1, sit-chair T2); không có test farm nào fail.
- Lưu ý: cổng 5174 bị một vite cũ chiếm nên chạy e2e bằng cổng tạm (đã hoàn lại `tests/ports.ts`); các fail ngoài vườn chưa so với baseline staging.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
