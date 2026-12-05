# Task: T123 · Nhân viên quán trà sữa làm tròn đơn + giao khách, menu đơn đánh dấu đơn NPC đang làm

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Nhân viên quán trà sữa làm trọn ly (cả topping) và tự giao cho khách (bàn hoặc quầy giao hàng), không đặt ly lên `counter_*` nữa.
- Đơn mà NPC (nhân viên trà sữa / đầu bếp nhà hàng) đang làm hiện dấu riêng trong menu Đơn hàng để người chơi biết, ở cả hai quán. Đầu bếp nhà hàng vẫn chỉ làm đồ uống ly thủy tinh rồi giao.

## Ý tưởng
- Nhân viên trà sữa: bỏ luật "chỉ rót phần nền"; chọn ly đủ công thức của đơn gấp nhất, "dùng" ảo từng máy (kể cả topping), rồi đi tới bàn hoặc quầy giao hàng, gọi `serveOrder("staff", ...)` giống `ChefBot`.
- Thêm `Order.staffMask` (bit i = ly i đang do NPC làm). Bot lộ ra `claim` (orderId + drinkId), room cập nhật mask mỗi tick.
- `OrdersPanel` thêm nhãn "Nhân viên đang làm" (trà sữa) / "Đầu bếp đang làm" (nhà hàng) trên khối ly có bit đó; ly đã giao thì gỡ nhãn.

## Quyết định đã chốt
- Nhân viên trà sữa làm mọi loại nước (kể cả topping); "đơn nhân viên làm" = ly NPC đang làm lúc đó (đánh dấu động), không phải loại cố định.
- Đầu bếp nhà hàng giữ nguyên luật (`isChefDish`: chỉ ly glass), chỉ thêm đánh dấu.

## Ngữ cảnh
- Hiện tại `shared/src/staff.ts`: `STAFF_TOPPINGS`, `staffCupFor(drinkId)` (cắt công thức trước topping đầu), `staffNextCup(pending, counterItems, working)`, `staffStandPoint(def)`, `STAFF_COUNTERS`; chỉ `StaffBot.ts` và `staff.ts` dùng chúng (grep xác nhận), nên xoá hoặc thay thoải mái, cập nhật `shared/src/index.ts` nếu nó re-export.
- `server/src/shop/StaffBot.ts`: `tick(dt, world: StaffWorld): StaffPlaceAction | null`; `startJob(cup)` dựng các `Stop` (kind "cup" | "ingredient" | "counter"); `route()` đi Manhattan dọc lane `STAFF_LANE_Y = 225`. Cần đổi:
  - `StaffWorld` = `{ working, orders: {id, tableId, timeLeft, pending: string[]}[], tables: Map<string,{x,y,height}> }` (giống `ChefWorld` trong `ChefBot.ts`).
  - Action mới `{ kind: "serve", tableId, drinkId }` (tableId "" = giao ở quầy).
  - Việc mới: lấy đơn gấp nhất (`timeLeft` nhỏ nhất, bỏ đơn có `tableId` mà bàn không còn trong `tables`), ly đầu tiên còn thiếu `getDrink(id)`; stops = lấy ly ở kệ → mỗi `drink.steps` một stop "ingredient" (dùng `MACHINES`, `seconds = max(processSeconds, STAFF_PAUSE_SECONDS)`) → stop "serve" (want `"serve"`, giữ ly trong tay là ly đầy đủ).
  - `aimServe` / `serve` y hệt `ChefBot.aimServe` / `serve` (đơn gấp nhất còn chờ ly này; nếu bị người chơi giao mất thì chọn đơn khác hoặc bỏ ly). Điểm đứng: quầy giao hàng (station `delivery_counter` x 850 y 450 w 180 h 95, đứng phía trên ~y 395, chọn x để không xuyên bàn bếp), bàn thì phía dưới mép bàn (copy `chefTableStandPoint`). Đặt hàm điểm đứng mới trong `shared/src/staff.ts`.
  - Lộ ra `claim: { orderId: string; drinkId: string } | null` (đặt khi `startJob`, cập nhật khi re-aim, null khi xong/huỷ/reset). Làm tương tự cho `ChefBot` (thêm `orderId` vào `ChefWorld.orders`, `claim`).
- `BobaShopRoom.updateStaff` (~dòng 943) và `updateChef` (~972): dựng `orders` (id, tableId, timeLeft, `pendingDrinkIds(o.drinks, o.servedMask)`) và `tables` (bàn `areaOf(d) === "shop"`, y như chef dùng `"restaurant"`, kích thước `footprintOf(getDecorationDef(d.kind), d.rotation).height`). Action serve: `serveOrder("staff", getMenuItem(id), action.tableId)`. Bỏ code đặt ly lên counter. Sau mỗi tick gọi helper `syncStaffMask()`: với mọi order đặt `staffMask = 0`, rồi nếu `staff.claim` hoặc `chef.claim` có order tương ứng thì bật bit của ly đầu tiên chưa giao có `id === drinkId` (dùng `orderDrinkIds`, `isDrinkServed`). Reset ở `startShift`/`endShift` đã gọi `staff.reset()`/`chef.reset()`; mask nằm trên order nên order bị xoá là hết.
- `shared/src/schema.ts` class `Order`: thêm `@type("number") staffMask: number = 0;` (cạnh `servedMask`). `handleDebugOrder` tạo `Order` mới, mặc định 0 là đủ.
- Client `client/src/scenes/StaffView.ts` `updateBubble` (mode "tea"): want `"counter"` hiện chữ "Bàn" + ly; thay bằng want `"serve"` hiện ly + chữ "Giao" (copy nhánh `want === "serve"` của `updateChefBubble`); `content` key đã xử lý `serve`.
- Client `client/src/ui/OrdersPanel.ts` `addOrder`: mỗi ly là `.order-drink` (biến `items`), đã có listener `servedMask`. Thêm listener `$.listen(order, "staffMask", ...)` bật class `staff-making` và thêm/gỡ phần tử `<span class="staff-badge">` ("🧑‍🍳 Nhân viên đang làm" khi `room.state.venue === "shop"`, "🧑‍🍳 Đầu bếp đang làm" khi `"restaurant"`) trong `.title`; gọi một lần lúc tạo thẻ (Colyseus `listen` không bắn giá trị cũ nếu truyền `false`: dùng `$.listen(order, "staffMask", cb, true)` hoặc đọc `order.staffMask` ngay). Đồng thời `.served` che badge. CSS trong `client/src/style.css` cạnh `.order .title` (~dòng 613): `.order-drink.staff-making` viền/nền nhạt (ví dụ nền `#fff3cd`), `.staff-badge` chữ nhỏ.
- Cập nhật docs: `README.md` dòng 57-59 (mô tả Nhân viên và thêm một câu về nhãn đơn trong Đơn hàng cho cả nhân viên nhà hàng) và `AGENTS.md` mục Architecture "Tea-shop staff NPC" (+ `shared/src/staff.ts` trong Codebase Map, `OrdersPanel`, `Order.staffMask`).
- Sự thật để test: spec dùng `joinAsHost(page, user)` từ `tests/helpers.ts`, `window.__GAME__.send("start_shift", { venue: "shop" | "restaurant" })`, `window.__GAME__.send("debug_order", { drinks: [...] })` (DEBUG_WARP=1 đã bật trong config; tạo đơn mang đi `tableId ""`, 120 s, chỉ khi phase `playing`), `window.__GAME__.state.{orders[i].drinks, servedMask, staffMask, servedCount, staff.want, staff.held, chef.want, stations.get("counter_1").item}`. Quầy trà sữa: `counter_1`..`counter_5`; mô tả `startSampling` đã có trong `tests/staff.spec.ts`. Panel Đơn hàng: `#orders-panel .order-drink`. Ly trà sữa trân châu đầy đủ: `cup:black_tea,milk,pearl` (dùng `getDrink`/`matchDrink` từ `@boba/shared`). Máy trân châu có thời gian xử lý nên cả đơn mất ~10-20 s, đặt timeout test 90 s. Khi bắt đầu ca có thể có thêm đơn ngẫu nhiên, nên test không giả định thứ tự đơn: chỉ kiểm tra hành vi chung. Playwright không import được module TS của server.

## Plan
- [x] 1. [khó] `shared/src/staff.ts` + `shared/src/schema.ts` → thêm `Order.staffMask`; trong `staff.ts` thay `STAFF_TOPPINGS`/`staffCupFor`/`staffNextCup`/`STAFF_COUNTERS`/`isStaffTopping` bằng điểm đứng giao hàng (`staffDeliveryStandPoint`, `staffTableStandPoint`), sửa header comment, dọn export trong `shared/src/index.ts` nếu cần. Chạy `npm run typecheck` sau bước 2 (bước này tự nó sẽ làm gãy StaffBot).
- [x] 2. [khó] `server/src/shop/StaffBot.ts` + `server/src/shop/ChefBot.ts` + `server/src/rooms/BobaShopRoom.ts` → viết lại `StaffBot` (làm trọn ly, giao bàn/quầy, `claim`), thêm `claim` + `orderId` cho `ChefBot`, `updateStaff`/`updateChef` dựng world mới và gọi `serveOrder("staff", ...)`, thêm `syncStaffMask()`. Chạy `npm run typecheck`.
- [x] 3. [vừa] `client/src/scenes/StaffView.ts` → bubble "tea" dùng want `"serve"` (ly + chữ "Giao") thay cho `"counter"`.
- [x] 4. [vừa] `client/src/ui/OrdersPanel.ts` + `client/src/style.css` → nhãn "đang làm" theo `staffMask` và `venue` như mục Ngữ cảnh. Sau khi xong, ghi vào "Trạng thái hiện tại" dòng `Selectors:` (ví dụ `.order-drink.staff-making`, `.staff-badge`) để bước test đọc. Chạy `npm run typecheck`.
- [x] 5. [vừa] `tests/staff.spec.ts` → viết lại T1 cũ (đặt ly lên counter) theo T1 mới bên dưới, thêm T2; sửa `T3` nếu cần. `tests/chef.spec.ts` → thêm T3. Đọc dòng `Selectors:` trong "Trạng thái hiện tại" trước khi viết. Chạy `npx playwright test tests/staff.spec.ts -g "T1|T2"` rồi `npx playwright test tests/chef.spec.ts -g "T3"` (và các test cũ của hai file nếu bị ảnh hưởng: `npx playwright test tests/staff.spec.ts tests/chef.spec.ts`).
- [x] 6. [dễ] `README.md` + `AGENTS.md` → cập nhật theo mục Ngữ cảnh (Nhân viên làm trọn ly và giao, nhãn đơn; xoá câu "chỉ rót phần nền"/"đặt lên quầy Bàn"; `staff.ts` trong Codebase Map; `Order.staffMask`; `OrdersPanel`). Ghi "Docs checked" vào Trạng thái hiện tại.

## Test cases
- [x] T1. Nhân viên làm trọn ly và giao thẳng — nhân viên trà sữa làm ly đủ công thức, giao đơn, không để ly lên quầy Bàn — tests/staff.spec.ts
  - Setup: 1 phiên, `joinAsHost(page, `staff-${Date.now()}`)`, bật sampler 100 ms như `startSampling` (ghi `staff.held`, `staff.want`, item của `counter_1..5`).
  - Steps: 1. `start_shift` venue `shop`. 2. `debug_order` `{drinks: ["milk_tea_pearl"]}`. 3. chờ `state.servedCount >= 1` (timeout 80 s).
  - Assert: `servedCount >= 1`; `seen.want` chứa `"cup"` và `"serve"`; trong `seen.held` có một ly mà `matchDrink(cupContents(item))` khác undefined (ly hoàn chỉnh, có thể chứa topping); mọi item đã thấy trên `counter_1..5` đều là `""` (không ly nào lên quầy Bàn).
- [x] T2. Menu đơn đánh dấu ly nhân viên đang làm — thẻ đơn trà sữa có nhãn "Nhân viên đang làm" khi NPC làm, gỡ khi giao xong — tests/staff.spec.ts
  - Setup: 1 phiên, `joinAsHost`, user duy nhất.
  - Steps: 1. `start_shift` `shop`. 2. `debug_order` `{drinks: ["juice_orange"]}`. 3. chờ `#orders-panel .order-drink.staff-making` xuất hiện (timeout 30 s). 4. chờ `servedCount >= 1`.
  - Assert: bước 3: phần tử có `.staff-badge` chứa chữ "Nhân viên"; `state.orders` có order với `staffMask !== 0`. Bước 4: không còn order nào mang nhãn cho ly đã giao (`#orders-panel .order-drink.served .staff-badge` không hiển thị).
- [x] T3. Menu đơn nhà hàng đánh dấu đầu bếp — nhãn "Đầu bếp đang làm" ở đơn nhà hàng — tests/chef.spec.ts
  - Setup: 1 phiên, `joinAsHost`, user duy nhất, dùng helper `startRestaurantShift` từ `tests/helpers.ts` nếu đã có.
  - Steps: 1. bắt đầu ca nhà hàng. 2. `debug_order` `{drinks: ["latte"]}`. 3. chờ `#orders-panel .order-drink.staff-making .staff-badge`.
  - Assert: badge chứa chữ "Đầu bếp"; sau khi `servedCount >= 1` đơn đó không còn nhãn (hoặc thẻ đã biến mất).

## Trạng thái hiện tại
Bước 1 xong: `shared/src/staff.ts` (bỏ `STAFF_TOPPINGS`/`staffCupFor`/`staffNextCup`/`STAFF_COUNTERS`/`isStaffTopping`; thêm `staffDeliveryStandPoint` (780, 390), `staffTableStandPoint`, `StaffStand`), `Order.staffMask` trong `schema.ts`, sửa comment trong `shared/src/index.ts`.
Bước 2 xong: `StaffBot` viết lại (làm trọn ly kể cả topping, action `serve` `{tableId, drinkId}`, `claim`), `ChefBot` thêm `orderId` trong `ChefWorld.orders` + `claim`, `BobaShopRoom` có helper `npcWorld(venue)`, `updateStaff`/`updateChef` gọi `serveOrder("staff", ...)`, `syncStaffMask()` gọi sau cả hai trong `update`. `npm run typecheck` PASS.
Lưu ý: bước 1-2 không nêu spec nào để chạy, nên chưa chạy Playwright; `tests/staff.spec.ts` T1 cũ (đặt ly lên counter) sẽ fail cho tới bước 5 viết lại.
Bước 3 xong: `StaffView.updateBubble` (mode "tea") bỏ nhánh want `"counter"`, thêm `"serve"` (ly đang cầm + chữ "Giao"). `npm run typecheck` PASS; bước không nêu spec nên chưa chạy Playwright.
Bước 4 xong: `OrdersPanel` nhận `room` làm thuộc tính, listener `staffMask` (immediate) bật `.staff-making` và thêm/gỡ `.staff-badge` ("🧑‍🍳 Nhân viên đang làm" khi venue `shop`, "🧑‍🍳 Đầu bếp đang làm" khi `restaurant`); CSS ẩn badge ở `.order-drink.served`. `npm run typecheck` PASS; bước không nêu spec nên chưa chạy Playwright.
Selectors: `#orders-panel .order-drink.staff-making`, `.staff-badge`, `.order-drink.served` (client/src/ui/OrdersPanel.ts, client/src/style.css)
Lưu ý: nhãn lấy venue từ `room.state.venue` tại lúc `staffMask` đổi; chưa kiểm tra bằng trình duyệt (chờ bước 5).
Bước 5 xong: `tests/staff.spec.ts` T1 (viết lại: làm trọn ly, không ly nào lên counter), T2 (nhãn đơn "Nhân viên đang làm" rồi gỡ khi giao), T3 giữ nguyên (không làm việc trong ca nhà hàng); `tests/chef.spec.ts` T3 mới (nhãn "Đầu bếp đang làm"). `npx playwright test tests/staff.spec.ts -g "T1|T2"` 2 PASS; `npx playwright test tests/chef.spec.ts -g "T3"` 1 PASS. `npm run typecheck` PASS.
Lưu ý: test cũ "T2" (bubble nhân viên) trong staff.spec.ts và "T3" (chef đứng yên ở ca tiệm trà) trong chef.spec.ts đã đổi tên thành T4 để không trùng ID với test mới. Hai test T4 này KHÔNG được chạy ở bước 5 (lệnh được giao chỉ chạy T1|T2 và chef T3), nên chưa biết còn pass không; T1 cũ của staff (đặt ly lên counter) đã được thay hoàn toàn.
Selectors: không đổi (bước test, không thêm giao diện).
Bước 6 xong: README.md (mục Nhân viên và Nhân viên nhà hàng; thêm bullet nhãn "Nhân viên đang làm" / "Đầu bếp đang làm" trong Đơn hàng; bỏ "chỉ rót phần nền"/"đặt lên counter") và AGENTS.md (Architecture: `StaffBot` làm trọn ly, `serve`, `claim`, `syncStaffMask`/`Order.staffMask`; Codebase Map: `staff.ts` không còn `staffCupFor`/`staffNextCup`, `OrdersPanel` nhãn). Docs checked: đã cập nhật README và AGENTS theo code. `npm run typecheck` PASS; bước không ghi lệnh Playwright nên không chạy spec.
Lưu ý: README chưa nêu luật "Nhân viên chỉ làm đồ chưa có topping" vì không còn luật đó; nếu Tech Lead muốn README mô tả thêm chi tiết đường đi của nhân viên thì phải viết riêng.

## Test status
- Lần chạy cuối: `npx playwright test tests/staff.spec.ts -g "T1|T2"` và `npx playwright test tests/chef.spec.ts -g "T3"` (bước 5)
- Kết quả từng test:
  - T1: PASS (staff.spec.ts)
  - T2: PASS (staff.spec.ts)
  - T3: PASS (chef.spec.ts, nhãn đầu bếp)
  - Verify: `npx playwright test tests/staff.spec.ts tests/chef.spec.ts` 8/8 PASS (gồm các test cũ staff T3/T4, chef T1/T2/T4)
- Fail chi tiết: không có

## Verify
- `npm run typecheck`: PASS.
- `npx playwright test tests/staff.spec.ts tests/chef.spec.ts`: 8/8 PASS (T1 làm trọn ly không đặt lên counter, T2 nhãn nhân viên, T3 nhãn đầu bếp, cùng các test cũ).
- Ảnh: `.agents/screenshots/task-123-staff-order-badge.png` thẻ đơn "Trà sữa trân châu" có nhãn "Nhân viên đang làm" và nền nhấn, nhân viên đang đi lấy nguyên liệu: PASS.
- Review diff: không có lỗi chặn; docs README/AGENTS đã cập nhật.
VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
