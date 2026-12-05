# Task: T118 — Nhân viên nhà hàng (NPC pha nước uống trọn quy trình và giao tận nơi)

APPROVED_BY_MANAGER

Verify mode: full

## Mục tiêu
- Nhà hàng luôn có sẵn 1 nhân viên NPC (không cần mua), dùng bộ hình người dùng gửi (4 hướng, có khung đi bộ).
- Khi ca "Nhà hàng" đang chạy, nhân viên tự làm TOÀN BỘ quy trình các món nước (ly: nước cam ép, cà phê đen, latte): lấy ly, lấy nguyên liệu, dùng máy xay / máy cà phê, rồi tự mang ra giao cho khách (bàn khách ngồi hoặc quầy "Mang đi"), tiền tính như người chơi giao.
- Mỗi bước, trên đầu nhân viên hiện bong bóng suy nghĩ có hình thứ đang định lấy / làm, như nhân viên quán trà (T117), cả hai người chơi đều thấy.

## Ý tưởng
- Làm song song nhân viên T117: schema `state.chef` (cùng class `Staff`), class thuần `ChefBot` trên server, luật chọn việc và điểm đứng ở `shared/src/chef.ts`; `StaffView` được tổng quát hoá để vẽ cả hai nhân viên.
- Nhân viên dùng máy "ảo" (không chiếm máy thật, như T117), đi theo hành lang cố định, lấy đơn gấp nhất còn thiếu món ly rồi tự giao qua cùng đường chấm tiền của người chơi (`deliver` tách ra thành `serveOrder`).
- Ảnh gửi kèm cắt thành sheet 3 cột x 4 hướng bằng `build_chef_sheet.py` (mẫu `build_staff_sheet.py`).

## Quyết định đã chốt
- Hiểu "pha nước uống" = chỉ làm các món nước (ly, `DishDef.container === "glass"`); các món đĩa/tô vẫn do người chơi nấu.
- Nhân viên nhà hàng tách riêng khỏi nhân viên quán trà (`state.chef`), mỗi cái chỉ làm việc ở ca của quán mình.
- Món nhân viên làm ra mà khách đã được người chơi giao rồi: tìm đơn khác cùng món, không có thì bỏ ly đi (không đặt lên bàn).

## Ngữ cảnh
**Ảnh người dùng gửi** (`.agents/attachments/T118/req-1.jpg`, thư mục này bị xoá khi ship; Tech Lead ĐÃ copy sẵn vào `client/assets-src/characters/chef-original.jpg`, KHÔNG đụng tới `.agents/attachments/` nữa): sheet 4x4 nền trắng, pixel art, một nhân viên NAM đội mũ lưỡi trai vàng nhạt, tóc nâu, áo xanh bạc hà, tạp dề nâu, quần xanh, một tay cầm cây kem ốc quế, tay kia cầm dụng cụ. Hàng 1: 4 khung nhìn thẳng (xuống). Hàng 2: 4 khung quay sang PHẢI (cột 1 đứng, cột 2-4 bước). Hàng 3: 4 khung quay sang TRÁI (cột 1 đứng, cột 2-4 bước). Hàng 4: 4 khung nhìn từ sau (lên). Cùng bố cục với sheet T117 (`staff-original.jpg`).

**Mẫu đã có (T117, đọc nhanh rồi tái dùng, không viết lại)**: `shared/src/staff.ts` (hằng số, `staffStandPoint`), `server/src/shop/StaffBot.ts` (class thuần: `reset()`, `tick(dt, world)` trả hành động, `route`/`walk` Manhattan, `want`/`held`/`direction`), `BobaShopRoom.updateStaff` + `syncStaff` (dòng ~930-956, gọi trong `update`, reset ở `startShift` ~964 và `endShift` ~996), `client/src/scenes/StaffView.ts` (sprite, `CupView` cầm tay, bong bóng suy nghĩ, `renderInfo()`), `ShopScene.ts` (preload dòng ~344, filter NEAREST dòng ~378, `staffView` tạo dòng ~468, update ~590, `staffRenderInfo()` ~868), `client/src/testHook.ts` (`staffRender`), `client/assets-src/characters/build_staff_sheet.py` (có `FRAME_PICKS`, `FEET_ROW 71`, `BODY_H 60`), `tests/staff.spec.ts` (mẫu lấy mẫu `setInterval` 100 ms).

**Món nước (`shared/src/restaurant.ts`)**: `DISHES` có 3 món `container: "glass"`: `orange_juice` parts `["orange.blend"]` ($15), `black_coffee` `["coffee.brew"]` ($15), `latte` `["coffee.brew","milk"]` ($20, từ tiến độ ca 0.1). Item: `makeContainer("glass", parts)` (parts được sort) = `dishItem(dish)`; `matchDish(item)` trả lại món. Luồng người chơi: kệ ly `r_shelf_glass` lấy `"glass"`; thùng `r_crate_<food>` lấy `food:<id>`; máy `r_blend_1` / `r_brew_1` (`PROCESSES.blend.seconds 3`, `brew 3`) rồi múc vào ly; sữa cho thẳng từ thùng `r_crate_milk` vào ly. `parseFood(part)` → `{ food, steps }`; `part` không có bước (như "milk") thì thêm thẳng từ thùng, có bước thì: lấy từ thùng, dùng máy `steps[i]`, rồi ly nhận `part`.

**Toạ độ nhà hàng**: trạm dùng toạ độ thế giới (`RESTAURANT = {x:1400,y:0,w:1000,h:620}`, `at(x,y)` nội bộ). Tâm trạm (cục bộ, cộng `RESTAURANT.x/y`): thùng ở y 170 (x = 52 + 78*i; coffee x 910, milk x 754, orange x 832; cao 48), `r_blend_1` (940, 360), `r_brew_1` (940, 460) (84x60), `r_shelf_glass` (905, 575), `r_delivery` "Mang đi" (780, 565) 150x80, cột máy trái x 60 và 214 (từ y 260). Giữa phòng (x ~260..890, y ~230..520) trống = khu ăn. Đề xuất điểm đứng (cục bộ): thùng → (x, y+46) quay lên; máy phải → (x-72, y) quay phải; kệ ly → (x, y-62) quay xuống; quầy Mang đi → (780, 500) quay xuống; bàn khách → (table.x, table.y + cao/2 + 22) quay lên (`footprintOf(getDecorationDef(kind), rotation)` trong `shared/src/decor.ts`; bàn là `state.decorations` có `id === order.tableId`); nhà `CHEF_HOME` (780, 430). Đường đi: từ điểm A tới B qua hành lang dọc x = 860 (cục bộ): ngang tới 860 ở y của A, dọc tới y của B, ngang tới B (tránh đi xuyên cột máy phải). Nhân viên đi xuyên nội thất người chơi đặt (chấp nhận, như T117).

**Đơn**: `state.orders` mỗi phần tử có `id, drinks ("a,b"), servedMask, tableId ("" = mang đi), timeLeft`; `pendingDrinkIds(o.drinks, o.servedMask)`, `getMenuItem(id)`, `getDish(id)`. Phục vụ (`BobaShopRoom.deliver(client, player, drink, tableId)` ~2057): chọn đơn gấp nhất (`timeLeft` nhỏ nhất) của `tableId` còn chờ món, đặt bit `servedMask`, `servedCount++`, nếu đủ món thì `removeOrder` + `payOrder` (cộng `shiftEarnings`), rồi `broadcast(ServerEvents.Delivered, { by, ... })`. Tách phần lõi (không dính `client`/`player`) ra `serveOrder(by: string, drink: MenuItem, tableId: string)`; `deliver` gọi nó sau khi xoá `player.heldItem`; nhân viên gọi với `by = "staff"`. Client (`ShopScene.ts` ~526) đang hiện tên người giao qua `room.state.players.get(msg.by)?.name`: với `by === "staff"` phải ra "Nhân viên".

**Bot (`server/src/shop/ChefBot.ts`, class thuần như `StaffBot`)**: view `ChefWorld = { working: boolean; orders: { tableId: string; timeLeft: number; pending: string[] }[]; tables: Map<string, { x: number; y: number; height: number }> }`; hành động `{ kind: "serve"; tableId: string; dishId: string }` (room gọi `serveOrder("staff", dish, tableId)` ngay trong cùng tick). Chọn việc: duyệt đơn theo `timeLeft` tăng dần, lấy món đầu tiên có `getDish(id)?.container === "glass"` còn chờ (bàn khách mà không còn `tables` thì bỏ qua đơn đó). Stop theo thứ tự: ly (`want "glass"`), với từng part: nếu có bước thì thùng (`want "food:<id>"`) rồi máy ảo từng bước (`want "process:<proc>"`, chờ `PROCESSES[proc].seconds`, ly nhận `makeContainer("glass", [...parts, part])`), nếu không có bước thì thùng thêm thẳng vào ly (`want "food:<id>"`); cuối cùng giao (`want "serve"`, đi tới bàn / quầy Mang đi). Mỗi điểm dừng chờ tối thiểu `STAFF_PAUSE_SECONDS` (0.8). Tới nơi giao: nếu bàn đích còn chờ đúng món này thì trả `serve`; không thì tìm đơn khác còn chờ cùng món và đi tới đó; không có thì `held = ""`, huỷ job. `held` luôn là item hợp lệ (`"glass"`, `"glass:orange.blend"`...), hiển thị bằng `CupView.setItem`. `want` phải đặt ngay khi bắt đầu đi tới chỗ đó.

**Schema**: `Staff` (`x, y, direction, held, want`) giữ nguyên; thêm `@type(Staff) chef = new Staff();` vào `BobaShopState` (nhớ đặt vị trí ban đầu = `CHEF_HOME` ở `onCreate`, cạnh `state.staff.x = STAFF_HOME.x`, dòng ~428). Cập nhật comment `want` ở class `Staff` cho đúng cả hai nhân viên.

**Bong bóng (client)**: `CupView.setItem` đã vẽ cả đồ bếp: `want "glass"` → `CupView.setItem("glass")`; `"food:<id>"` → `CupView.setItem("food:<id>")`; `"process:<proc>"` → `PROCESSES[proc].icon` (emoji) + chữ `PROCESSES[proc].station`; `"serve"` → ly đang cầm + chữ "Giao". Ảnh máy xay/cà phê không có; dùng emoji là đủ.

**Test hook / debug**: `window.__GAME__.chefRender()` (mới, `{ x, y, textureKey, frame, bubbleVisible, bubbleWant }`, theo mẫu `staffRender`); `window.__GAME__.state` là `room.state` (đọc `state.chef.x/y/want/held`, `state.servedCount`, `state.shiftEarnings`, `state.orders[i].drinks`, `state.phase`); `window.__GAME__.send(type, payload)`. Khách ngẫu nhiên chỉ 28% là món ly nên test KHÔNG chờ may mắn: thêm tin test-only `Messages.DebugOrder = "debug_order"` (chỉ đăng ký khi `DEBUG_WARP=1`, cạnh `debug_warp` ~dòng 384; payload `DebugOrderMessage { drinks: string[] }` trong `shared/src/index.ts`): chỉ khi `phase === Playing`, tạo một `Order` mang đi (`tableId ""`, `seats ""`, `drinks` = các id hợp lệ theo `getMenuItem`, `duration/timeLeft` 120, `kind CustomerKind.Normal`, `looks` một id `CUSTOMER_CHARACTERS[0].id` cho mỗi món) rồi `state.orders.push`. Playwright không import được module TS của server. Host vào bằng `joinAsHost(page, \`chef-${Date.now()}\`)` (`tests/helpers.ts`), 1 phiên đủ; `send("start_shift", { venue: "restaurant" })`; máy chủ test có `DEBUG_WARP=1` sẵn (`playwright.config.ts`). Khách ngẫu nhiên vẫn tới (đơn đầu sau ~2 s) nhưng nhân viên chỉ làm món ly nên test chỉ cần tìm giá trị đã thấy. Một lượt latte mất khoảng 15-25 s: `test.setTimeout(90_000)`. Nhân viên quán trà (`state.staff`) vẫn đứng yên ở ca nhà hàng (`tests/staff.spec.ts` T3), không được phá.

**Docs**: `README.md` mục Gameplay (nhân viên quán trà đã có một dòng, thêm nhân viên nhà hàng); `AGENTS.md` Architecture (schema `Chef`/`ChefBot`, `debug_order`), Codebase Map (`shared/src/chef.ts`, `build_chef_sheet.py`, `StaffView` dùng chung).

## Plan
- [x] 1. [khó] `shared/src/chef.ts` (file mới) + `shared/src/index.ts` (thêm `export * from "./chef"`, `Messages.DebugOrder`, `DebugOrderMessage`) + `shared/src/characters.ts` (thêm `CHEF_CHARACTER`: id `"chef"`, name "Nhân viên", `sheet "assets/characters/chef.png"`, 3 cột, `standColumn 1`, `feetRow 71`, `bodyHeight 60`, `frameHeight 72`, `frameWidth` đúng sheet ở bước 3 (46 nếu không đổi), KHÔNG vào `CHARACTERS`) + `shared/src/schema.ts` (`BobaShopState.chef`, sửa comment `Staff.want`): hằng số `CHEF_SPEED` (110), `CHEF_HOME`, `CHEF_LANE_X`, hàm thuần `isChefDish(dish)` (container glass), `chefStandPoint(def)` (thùng/máy/kệ/quầy Mang đi theo Ngữ cảnh) và `chefTableStandPoint(table)`. Chạy `npm run typecheck`.
- [x] 2. [khó] `server/src/shop/ChefBot.ts` (file mới, theo mẫu `StaffBot.ts`, thuật toán trong Ngữ cảnh) + `server/src/rooms/BobaShopRoom.ts` (field `chef = new ChefBot()`; `state.chef` vị trí ban đầu ở `onCreate`; `updateChef(dt)` gọi trong `update` cạnh `updateStaff`, chỉ làm việc khi `phase === Playing && venue === "restaurant"`, dựng `ChefWorld` từ `state.orders` và `state.decorations` (`areaOf(d) === "restaurant"`); `syncChef`; reset ở `startShift` và `endShift`; tách `deliver` thành `serveOrder(by, drink, tableId)`; handler `debug_order` chỉ khi `DEBUG_WARP === "1"`). Chạy `npm run typecheck`.
- [x] 3. [vừa] `client/assets-src/characters/build_chef_sheet.py` (file mới: sao từ `build_staff_sheet.py`, đọc `chef-original.jpg`, ghi `../../public/assets/characters/chef.png`; `FRAME_PICKS` gợi ý: down `[(0,1),(0,0),(0,2)]`, right `[(1,1),(1,0),(1,3)]`, left `[(2,1),(2,0),(2,3)]`, up `[(3,1),(3,0),(3,2)]`, hàng đầu ra down, left, right, up): chạy `cd client/assets-src/characters && python3 build_chef_sheet.py`, mở `client/public/assets/characters/chef.png` bằng Read kiểm tra 4 hàng đúng hướng, chân thẳng hàng ở hàng 71, hai khung bước khác nhau; đổi cột trong `FRAME_PICKS` nếu lệch. Nếu `frameWidth` khác 46 thì sửa `CHEF_CHARACTER.frameWidth` ở `shared/src/characters.ts`. Chỉ dùng công cụ Edit/Write để sửa file, không dùng bash để ghi file. Commit cả `chef-original.jpg`, script và `chef.png`.
- [x] 4. [vừa] `client/src/scenes/StaffView.ts` + `client/src/scenes/ShopScene.ts` + `client/src/testHook.ts`: tổng quát `StaffView` (tham số: `Staff` state, `CharacterDef`, hàm `bubbleFor(want, held)` hoặc chế độ "tea"|"chef") để vẽ cả nhân viên quán trà (hành vi cũ giữ nguyên, `staffRender()` vẫn chạy) và nhân viên nhà hàng (bong bóng theo Ngữ cảnh); `ShopScene`: nạp spritesheet `CHEF_CHARACTER`, filter NEAREST, tạo `chefView` từ `room.state.chef`, `update`, `destroy`, `chefRenderInfo()`; toast giao món hiện "Nhân viên" khi `msg.by === "staff"`; `testHook.ts`: `chefRender()`. Chạy `npm run typecheck`. Khi xong ghi vào "Trạng thái hiện tại" dòng `Selectors: window.__GAME__.chefRender() → { x, y, textureKey, frame, bubbleVisible, bubbleWant }`.
- [x] 5. [vừa] `tests/chef.spec.ts` (file mới): viết T1-T3 theo mục Test cases, ĐỌC dòng `Selectors:` trong "Trạng thái hiện tại" cho hook client. Chạy `npx playwright test tests/chef.spec.ts` rồi `npx playwright test tests/staff.spec.ts` (chỉ hai spec này).
- [x] 6. [dễ] `README.md` + `AGENTS.md`: cập nhật theo mục Docs trong Ngữ cảnh, xoá chỗ không còn đúng; ghi "Docs checked" vào "Trạng thái hiện tại".

## Test cases
- [x] T1. Nhân viên làm trọn một ly latte và tự giao lấy tiền — kiểm tra luồng server — tests/chef.spec.ts
  - Setup: 1 phiên, host mới `chef-${Date.now()}`, `joinAsHost`; cài `setInterval(100)` trong trang ghi các giá trị khác nhau của `state.chef.want` và `state.chef.held`.
  - Steps: 1. `send("start_shift", { venue: "restaurant" })` · 2. chờ `state.phase === "playing"` (hoặc `state.orders.length > 0`) rồi `send("debug_order", { drinks: ["latte"] })` · 3. chờ (tối đa 70 s) `state.servedCount >= 1`.
  - Assert: `want` đã thấy đủ `"glass"`, `"food:coffee"`, `"process:brew"`, `"food:milk"`, `"serve"`; `held` đã thấy `"glass"`, `"glass:coffee.brew"` và `"glass:coffee.brew+milk"`; `state.shiftEarnings >= 20`; cuối cùng `state.chef.held === ""` và `want === ""` (quay về chờ khi không còn đơn ly).
- [x] T2. Nhân viên có sẵn và hiện bong bóng — kiểm tra hình vẽ client — tests/chef.spec.ts
  - Setup: 1 phiên, host mới `chef-vis-${Date.now()}`, chưa bắt đầu ca.
  - Steps: 1. đọc `window.__GAME__.chefRender()` ngay sau khi vào phòng · 2. start ca nhà hàng, `debug_order` `["orange_juice"]` · 3. chờ `chefRender().bubbleVisible === true`.
  - Assert: bước 1: `textureKey === "char-chef"`, `bubbleVisible === false`, `x`/`y` là số hữu hạn. Bước 3: `bubbleWant` bằng `state.chef.want` và khác `""`; `x`/`y` vẽ cách `state.chef.x/y` dưới 60 px.
- [x] T3. Nhân viên nhà hàng đứng yên ở ca quán trà — kiểm tra nhân viên chỉ làm cho nhà hàng — tests/chef.spec.ts
  - Setup: 1 phiên, host mới `chef-shop-${Date.now()}`.
  - Steps: 1. `send("start_shift", { venue: "shop" })` · 2. chờ `state.orders.length > 0` · 3. lấy mẫu 6 giây.
  - Assert: ở mọi mẫu `state.chef.want === ""` và `state.chef.held === ""`, `state.chef.x/y` không đổi so với lần đọc đầu.

## Trạng thái hiện tại
- Bước 1 xong: `shared/src/chef.ts` (CHEF_SPEED/HOME/LANE_X, `isChefDish`, `chefStandPoint` và `chefTableStandPoint` trả `{x,y,face}`), `CHEF_CHARACTER`, `Messages.DebugOrder` + `DebugOrderMessage`, `state.chef`. Typecheck pass.
- Bước 2 xong: `server/src/shop/ChefBot.ts`, `BobaShopRoom` (`chef`, `updateChef`/`syncChef`, reset ở `startShift`/`endShift`, `serveOrder(by, drink, tableId)` tách từ `deliver`, handler `debug_order`). Typecheck pass; bước 2 không có spec riêng (T1-T3 viết ở bước 5, cần client bước 4). Đã chạy thử `ChefBot` bằng script tạm (đã xoá): latte mang đi mất ~22 s, `want` đi qua glass, food:coffee, process:brew, food:milk, serve; `held` qua glass, glass:coffee.brew, glass:coffee.brew+milk, rồi trả action serve.
- Bước 3 xong (Tech Lead làm nốt sau khi OpenCode bị chặn quyền `cd` ra ngoài workspace khi xem trước ảnh): `build_chef_sheet.py` + `chef.png` (144x288, khung 48x72, hàng: down, left, right, up; đã xem lại 4 hướng đúng), `CHEF_CHARACTER.frameWidth` đã sửa thành 48. Khung bước hướng trái dùng chung cột nguồn 3 (chấp nhận được).
- Fix 1: OpenCode dừng ở bước 3 vì lệnh bash `cd ../../public/...` bị từ chối quyền; bước 3 đã xong, làm tiếp bước 4-6. Không dùng `cd` ra ngoài thư mục project, không đọc ảnh ở nơi khác.
- Bước 4 xong: `StaffView` nhận `mode` ("tea" | "chef") + `CharacterDef` (tea giữ nguyên hành vi cũ; chef: `glass`/`food:<id>` vẽ bằng `CupView`, `process:<id>` emoji + tên máy, `serve` ly đang cầm + chữ "Giao"); `ShopScene` nạp sheet `CHEF_CHARACTER`, filter NEAREST, `chefView` (tạo/update/destroy), `chefRenderInfo()`, toast giao món ra "Nhân viên" khi `msg.by === "staff"`; `testHook.ts` thêm `chefRender()`. Typecheck pass; bước 4 không nêu spec nên không chạy Playwright.
- Selectors: window.__GAME__.chefRender() → { x, y, textureKey, frame, bubbleVisible, bubbleWant } (client/src/testHook.ts, client/src/scenes/StaffView.ts)
- Bước 5 xong: `tests/chef.spec.ts` (T1-T3) PASS; `tests/staff.spec.ts` (T1-T3) vẫn PASS. Chỉ chạy hai spec được nêu trong bước.
- Bước 6 xong: README (Gameplay: nhân viên nhà hàng; biến `debug_order`) và AGENTS.md (Architecture: `ChefBot`/`state.chef`/`debug_order`; Codebase Map: `chef.ts`, `build_chef_sheet.py`, `StaffView` dùng chung, `chefRender`; sửa dòng test hook "not exposed yet" cho đúng). Docs checked: đã cập nhật như trên. Typecheck pass; không có spec nào của bước này.
- Lưu ý: T1 chờ thêm đến khi không còn đơn món ly nào đang chờ rồi mới kiểm tra `want`/`held` trống. Lý do: khách ngẫu nhiên có thể gọi thêm món ly trong lúc test, khiến lần kiểm tra cuối bị lệch (đã gặp một lần khi chạy).
- Lưu ý: T1-T3 chạy được trên một lần chạy với máy chủ test; chưa chạy lặp lại nhiều lần để đo độ ổn định.
- Selectors: window.__GAME__.chefRender() → { x, y, textureKey, frame, bubbleVisible, bubbleWant } (client/src/testHook.ts, client/src/scenes/StaffView.ts); window.__GAME__.send("debug_order", { drinks }) (server/src/rooms/BobaShopRoom.ts, chỉ với DEBUG_WARP=1).

## Test status
- Lần chạy cuối: `npx playwright test tests/chef.spec.ts` (3 passed) và `npx playwright test tests/staff.spec.ts` (3 passed)
- Kết quả từng test:
  - T1: PASS
  - T2: PASS
  - T3: PASS
- Fail chi tiết:

## Verify
- Typecheck: PASS. `npx playwright test tests/chef.spec.ts tests/staff.spec.ts`: 6 passed (T1, T2, T3 của chef; staff T1-T3 không bị phá).
- Mục tiêu 1 (nhân viên có sẵn, hình 4 hướng): PASS, thấy nhân viên đội mũ vàng ở khu ăn ngay khi vào ca (`.agents/screenshots/task-118-chef-brew.png`).
- Mục tiêu 2 (làm trọn ly latte rồi tự giao, tiền tính như người chơi): PASS qua T1 (`want` đi qua glass, food:coffee, process:brew, food:milk, serve; `shiftEarnings >= 20`).
- Mục tiêu 3 (bong bóng suy nghĩ có hình): PASS, bong bóng "Máy cà phê" (`task-118-chef-brew.png`) và ly latte + chữ "Giao" (`task-118-chef-serve.png`).
- Review diff: không có lỗi chặn; `deliver` giữ hành vi cũ qua `serveOrder`; `debug_order` chỉ đăng ký khi DEBUG_WARP=1; docs đã cập nhật.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
