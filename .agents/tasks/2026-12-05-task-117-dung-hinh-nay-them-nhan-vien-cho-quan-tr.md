# Task: T117 — Nhân viên quán trà sữa (NPC pha nước nền, đặt lên bàn)

APPROVED_BY_MANAGER

Verify mode: full
<!-- none: refactor/đổi chữ/không ảnh hưởng UI · light: mặc định · full: luồng người dùng mới, nhiều người dùng, logic đồng bộ -->

## Mục tiêu
- Quán trà sữa luôn có sẵn 1 nhân viên NPC (không cần mua, không tốn tiền). Khi ca "Tiệm trà" đang chạy và có khách gọi, nhân viên tự lấy ly, rót phần NƯỚC (trà, sữa, nước ép), KHÔNG cho topping (trân châu, kem cheese, chanh dây), rồi đặt ly lên một "Bàn" (`counter_*`) trống để người chơi làm tiếp.
- Khi nhân viên sắp lấy thứ gì (ly, trà đen, sữa, cam...) thì trên đầu hiện bong bóng suy nghĩ có hình thứ đó, cả hai người chơi đều thấy.
- Nhân viên dùng đúng bộ hình người dùng gửi (4 hướng, có khung đi bộ).

## Ý tưởng
- Server mô phỏng nhân viên (schema `Staff` trong `BobaShopState`): chọn món còn thiếu từ các đơn đang chờ, đi theo lối giữa dãy máy và dãy bàn, "dùng" máy ảo (không chiếm máy thật), dừng trước topping đầu tiên của công thức rồi đặt ly lên bàn trống.
- Logic chọn món và danh sách topping nằm ở `shared/` (thuần, không phụ thuộc room); client chỉ vẽ nhân vật (nội suy vị trí) và bong bóng suy nghĩ theo `staff.want`.
- Ảnh gửi kèm là sheet 4x4 nền trắng: cắt thành sheet 3 cột (bước, đứng, bước) x 4 hướng như các nhân vật khác bằng script Python mới.

## Quyết định đã chốt
-

## Ngữ cảnh
**Ảnh người dùng gửi** (`.agents/attachments/T117/req-1.jpg`, 896x1200, nền trắng, pixel art, Dev mở bằng Read nếu cần; thư mục này bị xoá khi task ship nên PHẢI copy file vào `client/assets-src/characters/staff-original.jpg` trước khi dùng): một cô nhân viên tóc búi nâu, áo phông xanh nhạt, tạp dề trắng lấm màu, quần xanh đậm, tay cầm ly kem/cốc. Lưới 4 cột x 4 hàng:
- Hàng 1: 4 khung nhìn thẳng (xuống), gần giống nhau.
- Hàng 2: cột 1 nhìn thẳng; cột 2-4 quay sang PHẢI, đang bước đi.
- Hàng 3: cột 1 quay sang TRÁI (đứng); cột 2-4 quay trái, đang bước đi.
- Hàng 4: 4 khung nhìn từ sau (lên).
Không giống bố cục chuẩn của `build_walk_sheet.py` (hàng 0 = tư thế linh tinh), nên viết script riêng `build_staff_sheet.py` theo mẫu đó: tách nền trắng, cắt ô theo đường trống, ra sheet 3 cột: cột 0 bước, cột 1 đứng, cột 2 bước; hàng: down (hàng 1 của ảnh), left (hàng 3), right (hàng 2, cột 2-4), up (hàng 4). Thứ tự hàng đầu ra phải là down, left, right, up (như `DIRECTION_ROW`). Frame 40x72 (rộng hơn nếu cần), `feetRow` 71, `bodyHeight` 60, như `maid.png`. Ghi ra `client/public/assets/characters/staff.png`.

**Nhân vật**: `shared/src/characters.ts` có `CharacterDef` (`sheet`, `frameWidth`, `frameHeight`, `columns: 3`, `standColumn: 1`, `feetRow`, `bodyHeight`). Thêm `export const STAFF_CHARACTER: CharacterDef` (id `"staff"`), KHÔNG đưa vào `CHARACTERS`/`CUSTOMER_CHARACTERS` (nếu không sẽ lọt vào màn chọn nhân vật và khách). `client/src/scenes/characterArt.ts` có `characterKey(id)` = `char-${id}`, `DIRECTION_ROW`, `WALK_COLUMNS = [0,1,2,1]`, `WALK_FPS`, `FEET_Y`, `HEAD_Y`, `CHARACTER_BODY_PX`. `ShopScene.preload()` nạp spritesheet qua vòng `for (const c of CHARACTERS)`, `create()` đặt filter NEAREST cùng vòng đó: thêm riêng cho `STAFF_CHARACTER`. `characterOf(id)` chỉ tìm trong `CHARACTERS`, nên view nhân viên dùng thẳng `STAFF_CHARACTER`.

**Quầy (tọa độ là tâm, `shared/src/menu.ts` `STATIONS`)**: máy ở `y = WALL_BOTTOM + 25 = 145` (cao 60, rộng 96), x = 60, 162, 264, 366, 468, 570, 672, 774, 876 cho `black_tea, green_tea, pearl, cheese_foam, passion, milk, orange, watermelon, lemon` (id quầy = id nguyên liệu, `def.processSeconds` 1.5 / 1 / 0). Kệ ly `cup_shelf` (76, 290) và `cup_shelf_2` (884, 290) rộng 96. Bàn `counter_1..counter_5` tại x = 260 + i*100, y = 300, 58x58 (`StationType.Counter`, nhãn "Bàn"). Dải trống giữa máy (hết ở y~175) và bàn (bắt đầu y~271) quanh y = 225 là lối đi của nhân viên. Đề xuất điểm đứng: máy (x máy, y 195), kệ ly (`cup_shelf` x + 72, 290), bàn (x bàn, 250), nhà (330, 225). Đi theo kiểu Manhattan qua lối y = 225 để khỏi cắt qua bàn. Nhân viên đi xuyên đồ nội thất người chơi đặt (không va chạm), chấp nhận.

**Món/ly**: `makeCup(contents)` → `"cup:black_tea,milk"`, `EMPTY_CUP = "cup"`, `cupContents`, `DRINKS[].steps` (`IngredientId[]` có thứ tự), `INGREDIENTS[id].label/short/color`, `pendingOrderDrinkIds(state.orders)` (id món còn chờ của mọi đơn, dùng được trên ArraySchema). Topping = `pearl`, `cheese_foam`, `passion`. `staffCupFor(drinkId)` = `makeCup(steps trước topping đầu tiên)`: vd `milk_tea_pearl` → `cup:black_tea,milk`; `black_tea_cheese` → `cup:black_tea`; `green_milk_tea` → `cup:green_tea,milk`; `passion_green_tea` → `cup:green_tea`; `juice_orange` → `cup:orange` (đã là món hoàn chỉnh, người chơi đem đi giao luôn). Ly dở dang trên bàn là trạng thái hợp lệ (`isValidPartial`), người chơi nhặt rồi thêm topping ở máy như bình thường.

**Chọn việc** (hàm thuần trong `shared/src/staff.ts`): `staffNextCup(pendingDrinkIds: string[], counterItems: string[], working: string): string` = chuỗi ly cần làm tiếp hoặc `""`. Với mỗi key = `staffCupFor(drink)`: cầu = số món đang chờ có key đó, cung = số ly cùng chuỗi đang nằm trên bàn + 1 nếu `working === key`; chọn key đầu tiên (theo thứ tự đơn) có cầu > cung. Chỉ bắt đầu khi còn ít nhất 1 bàn trống.

**Server** (`server/src/rooms/BobaShopRoom.ts`): `update(dt)` gọi `updateMachines`, `updateOrders`...; thêm `updateStaff(dt)`. Chỉ làm việc khi `state.phase === GamePhase.Playing && state.venue === "shop"`; ngoài ra đứng yên ở nhà, `want = ""`, `held = ""`. `startShift(venue)` xoá hết quầy (`clearStation`) nên phải reset nhân viên (về nhà, tay trống); `endShift()` cũng reset. Nhân viên "dùng máy ảo": đứng tại điểm đứng, bong bóng = nguyên liệu, chờ `max(def.processSeconds, 0.8)` giây rồi thêm vào `held` (không đụng `station.item` của máy). Khi bàn đích vẫn trống lúc tới nơi thì đặt `station.item = held`, `station.progress = 0`, `station.overflow = 0` (giống `put_down`); nếu bàn đã bị người chơi chiếm thì chọn bàn trống khác, không có thì giữ ly chờ. Dùng cờ `phase` ở schema, `state.stations.get(id)`, `ALL_STATIONS`/`STATIONS` để tìm tọa độ. `FIRST_ORDER_DELAY_SECONDS = 2` nên đơn đầu tới sau ~2 giây; `SHIFT_SECONDS` env có thể ghi đè độ dài ca.

**Schema** (`shared/src/schema.ts`): thêm `export class Staff extends Schema { x, y: number; direction: string ("down"|"left"|"right"|"up"); held: string (item); want: string }` và `@type(Staff) staff = new Staff()` trong `BobaShopState`. `want` là `"cup"` (đang lấy ly), một `IngredientId` (đang lấy nguyên liệu đó), `"counter"` (đang đem ly ra bàn) hoặc `""` (không muốn gì). Phải đặt `want` ngay khi bắt đầu đi tới chỗ đó, để người chơi thấy trước. Vị trí ban đầu = nhà, `direction = "down"`.

**Client**: `ShopScene` có `PlayerView` (container + sprite + `CupView` cầm trên đầu, xem `createPlayerView`, `animateWalk`, `setCharacterFrame`). Viết `client/src/scenes/StaffView.ts` (class nhận `scene`, `room`; `update(dt)` mỗi khung): sprite `STAFF_CHARACTER` đứng/đi theo `state.staff` (nội suy mượt tới vị trí mới, snap nếu cách quá ~200 px; khung bước khi đang di chuyển, như `animateWalk`), `CupView` ly đang cầm (`setItem(state.staff.held)`), nhãn "Nhân viên" nhỏ, và bong bóng suy nghĩ: đám mây vẽ bằng `Phaser.GameObjects.Graphics` (elip lớn + 2 chấm nhỏ nối xuống đầu) phía trên đầu, bên trong là hình thứ nhân viên muốn: `"cup"` → `CupView` ly rỗng; nguyên liệu → icon máy nếu có (`STATION_ICONS` trong `ShopScene.ts` khai báo url icon của vài máy, ví dụ trà/sữa/chanh dây/kem cheese; muốn dùng thì export hoặc truyền texture key), nếu không có icon thì chấm tròn màu `INGREDIENTS[id].color` + chữ `INGREDIENTS[id].short`; `"counter"` → ly + chữ "Bàn". Ẩn bong bóng khi `want === ""`. Độ sâu vẽ (`setDepth`) theo `y` như người chơi để đứng trước/sau đồ vật đúng. Phải chỉ tạo `StaffView` một lần trong `create()` (sau khi room sẵn sàng) và gọi `update` trong vòng `update()` của scene; ShopScene tạo lại khi vào room mới nên nhớ `destroy` khi scene shutdown nếu các view khác cũng làm vậy.

**Test hook** (`client/src/testHook.ts`): kiểu `StationLabelScene` mô tả phần ShopScene hook đọc, rồi `GameTestHook` là object `window.__GAME__` (`?test=1`); thêm `staffRender(): { x, y, textureKey, frame, bubbleVisible, bubbleWant } | null` (đọc từ sprite/bong bóng thật đang vẽ, không phải từ schema), nối qua `ShopScene.staffRenderInfo()`, theo mẫu `farmWorkerRenderInfo`. Cho nên bước làm test phải ĐỌC dòng `Selectors` trong "Trạng thái hiện tại" (bước client sẽ ghi tên chính xác của hook).

**Sự thật để test**:
- `window.__GAME__.state` là `room.state`; đọc `state.staff.x/y/want/held/direction`, `state.stations.get("counter_1").item`, `state.orders.length`, `state.phase`. `window.__GAME__.send("start_shift", { venue: "shop" })` chạy được từ bất kỳ client nào (đã dùng trong `tests/helpers.ts` `startRestaurantShift` với `venue: "restaurant"`). Host vào bằng `joinAsHost(page, \`staff-${Date.now()}\`)` trong `tests/helpers.ts`; cần 1 phiên là đủ.
- Playwright không import được module TS của server; không cần cấp tiền, nhân viên miễn phí.
- Test lấy mẫu trong trình duyệt: `page.evaluate` cài `setInterval(…, 100)` ghi lại tập các giá trị `state.staff.want` và `state.staff.held` rồi đọc lại sau; không dùng `page.waitForTimeout` dài.
- Mỗi lượt làm ly mất khoảng 10-20 giây; timeout mặc định của test là 60 s nên dùng `test.setTimeout(90_000)` nếu cần. Khách (đơn) đầu tới sau ~2 giây từ lúc bắt đầu ca. Không có đồ nội thất nên các đơn là mang đi (take-away), vẫn nằm trong `pendingOrderDrinkIds`.
- `Messages.StartShift` là `start_shift`; ca nhà hàng dùng `{ venue: "restaurant" }`.

## Plan
- [x] 1. [khó] `shared/src/staff.ts` (file mới) + `shared/src/index.ts` (thêm `export * from "./staff"`) + `shared/src/characters.ts` (thêm `STAFF_CHARACTER`, id `"staff"`, `sheet: "assets/characters/staff.png"`, 40x72, 3 cột, `standColumn 1`, `feetRow 71`, `bodyHeight 60`, không đưa vào `CHARACTERS`) + `shared/src/schema.ts` (class `Staff`, `BobaShopState.staff`): hằng số `STAFF_TOPPINGS`, `STAFF_SPEED` (~110 px/s), `STAFF_HOME`, `STAFF_LANE_Y`, `STAFF_PAUSE_SECONDS` (0.8), hàm thuần `isStaffTopping`, `staffCupFor(drinkId)`, `staffNextCup(...)`, `staffStandPoint(def)` (điểm đứng theo từng loại quầy, xem Ngữ cảnh). Chạy `npm run typecheck`.
- [x] 2. [khó] `server/src/shop/StaffBot.ts` (file mới, class thuần không phụ thuộc Colyseus: giữ job, `held`, `want`, vị trí, hướng; `tick(dt, view)` trả về hành động "đặt ly lên bàn X") + `server/src/rooms/BobaShopRoom.ts` (tạo `state.staff` ở `onCreate`; `updateStaff(dt)` trong `update`; reset ở `startShift` và `endShift`; chỉ làm việc khi `phase === Playing && venue === "shop"`; ghi `station.item` của bàn khi đặt ly). Theo đúng thuật toán trong Ngữ cảnh (chọn món qua `staffNextCup`, đi qua lối y = `STAFF_LANE_Y`, máy ảo). Chạy `npm run typecheck`.
- [x] 3. ~~[vừa] `client/assets-src/characters/build_staff_sheet.py` (file mới, mẫu `build_walk_sheet.py`) + `client/assets-src/characters/staff-original.jpg` (copy từ `.agents/attachments/T117/req-1.jpg`) → ghi `client/public/assets/characters/staff.png` (sheet 120x288, hàng down/left/right/up, 3 cột bước/đứng/bước; xem Ngữ cảnh cho ô nguồn). Chạy script, mở ảnh kết quả bằng Read để kiểm tra 4 hàng đúng hướng và chân thẳng hàng; sửa nếu sai. Ghi lệnh chạy ở đầu file script.~~ (thay bằng bước 7)
- [x] 4. ~~[vừa] `client/src/scenes/StaffView.ts` (file mới) + `client/src/scenes/ShopScene.ts` (nạp `STAFF_CHARACTER` trong `preload`, filter NEAREST trong `create`, tạo `StaffView`, gọi `update`, thêm `staffRenderInfo()`) + `client/src/testHook.ts` (hook `staffRender()`): vẽ nhân viên, ly đang cầm và bong bóng suy nghĩ theo `state.staff` như Ngữ cảnh. Chạy `npm run typecheck`. Khi xong ghi vào "Trạng thái hiện tại" một dòng `Selectors:` liệt kê tên hook và các field.~~ (`StaffView.ts` đã viết xong, chưa commit; phần nối vào ShopScene/testHook làm ở bước 8)
- [x] 5. [vừa] `tests/staff.spec.ts` (file mới): viết T1-T3 theo mục Test cases, ĐỌC dòng `Selectors:` trong "Trạng thái hiện tại" cho tên hook client. Chạy `npx playwright test tests/staff.spec.ts` (chỉ spec này).
- [x] 6. [dễ] `README.md` (mục Gameplay: nhân viên quán trà) + `AGENTS.md` (Architecture: schema `Staff`, `StaffBot`; Codebase Map: `shared/src/staff.ts`, `StaffView.ts`, `build_staff_sheet.py`): thêm các mô tả đúng với code đã viết, xoá chỗ không còn đúng. Ghi "Docs checked" vào "Trạng thái hiện tại".
- [x] 7. Fix: [vừa] `client/assets-src/characters/build_staff_sheet.py` (file mới, mẫu `build_walk_sheet.py`): lần trước OpenCode bị chặn quyền khi copy ảnh từ `.agents/attachments/` (ngoài thư mục làm việc). Ảnh nguồn ĐÃ được Tech Lead copy sẵn vào `client/assets-src/characters/staff-original.jpg` (chưa commit nếu nó còn untracked, hãy `git add` cùng bước này): KHÔNG đụng tới `.agents/attachments/` nữa. Tạo `build_staff_sheet.py` bằng cách copy `build_walk_sheet.py` rồi sửa: (a) docstring mô tả nguồn lạ (hàng 0 = 4 khung nhìn xuống, hàng 1 = khung 0 nhìn xuống rồi 3 khung đi sang PHẢI ở cột 1-3, hàng 2 = khung 0 đứng quay TRÁI rồi 3 khung đi TRÁI ở cột 1-3, hàng 3 = 4 khung nhìn sau) và lệnh chạy `cd client/assets-src/characters && python3 build_staff_sheet.py`; (b) bỏ `NAME = sys.argv[1]`, đọc `staff-original.jpg`, ghi `../../public/assets/characters/staff.png`; (c) thay `USE_COLS`/`walk_rows`/`frames` bằng bảng `FRAME_PICKS = {"down": [(0,1),(0,0),(0,2)], "left": [(2,1),(2,2),(2,3)], "right": [(1,1),(1,2),(1,3)], "up": [(3,1),(3,0),(3,2)]}` (hàng, cột nguồn của khung bước/đứng/bước; KHÔNG lật ảnh để ra hướng trái, dùng ảnh trái có sẵn) và `scale = BODY_H / max(chiều cao cao nhất của mọi ô được chọn)`, `frames = {d: [shrink(grid[r][c]) for r, c in picks] for d, picks in FRAME_PICKS.items()}`; (d) `FEET_ROW = 71`, `BODY_H = 60`, frame 40x72 (rộng hơn nếu cần). Chạy script, rồi mở `client/public/assets/characters/staff.png` bằng Read kiểm tra: 4 hàng đúng thứ tự down, left, right, up; hướng đúng; chân thẳng hàng ở hàng 71. Nếu một ô bước lệch khung thì đổi cột trong `FRAME_PICKS`. Không cần chạy Playwright. Commit cả ảnh nguồn, script và `staff.png`.
- [x] 8. Fix: [vừa] `client/src/scenes/ShopScene.ts` + `client/src/testHook.ts` + `client/src/scenes/StaffView.ts`: nối `StaffView` (đã viết xong, 198 dòng, untracked: đọc nhanh rồi KHÔNG viết lại) vào scene. Lần trước OpenCode bị từ chối quyền vì sửa file bằng script Python/heredoc trong bash: CHỈ dùng công cụ Edit (từng chỗ nhỏ), KHÔNG dùng bash để sửa file, KHÔNG dùng `python`/`sed`/`cat <<EOF`. Các chỗ sửa trong `ShopScene.ts`:
  (a) import (cạnh dòng `import { FarmView, ... } from "./FarmView";`): `import { StaffView, type StaffBubbleIcon, type StaffRenderInfo } from "./StaffView";` và thêm `STAFF_CHARACTER,` vào khối import từ `@boba/shared` (cạnh `CHARACTERS,`, dòng 5).
  (b) sau dòng `const stationIconKey = (id: string) => ...` thêm hàm: `const staffBubbleIcon = (id: string): StaffBubbleIcon | undefined => { const icon = STATION_ICONS[id]; if (!icon) return undefined; return icon.url ? { textureKey: stationIconKey(id), height: icon.height } : { emoji: icon.emoji, height: icon.height }; };`
  (c) field cạnh `private farmView?: FarmView;`: `private staffView?: StaffView;`.
  (d) `preload()`: sau vòng `for (const c of CHARACTERS) { this.load.spritesheet(...) }` thêm `this.load.spritesheet(characterKey(STAFF_CHARACTER.id), STAFF_CHARACTER.sheet, { frameWidth: STAFF_CHARACTER.frameWidth, frameHeight: STAFF_CHARACTER.frameHeight });`.
  (e) `create()`: dòng `for (const c of CHARACTERS) this.textures.get(...).setFilter(NEAREST)` đổi thành `for (const c of [...CHARACTERS, STAFF_CHARACTER])` cùng thân (nếu texture `char-staff` chưa tồn tại thì dùng `if (this.textures.exists(characterKey(c.id)))`).
  (f) trong handler shutdown (cạnh `this.farmView?.destroy();`) thêm `this.staffView?.destroy();`; sau `this.farmView = new FarmView(this, room);` thêm `this.staffView = new StaffView(this, room, staffBubbleIcon);`.
  (g) trong `update()` sau `this.customers?.update(dt);` thêm `this.staffView?.update(dt);`.
  (h) cạnh `farmWorkerRenderInfo()` thêm `staffRenderInfo(): StaffRenderInfo | null { return this.staffView?.renderInfo() ?? null; }`.
  Trong `testHook.ts`: import type `StaffRenderInfo` từ `./scenes/StaffView`; thêm `staffRenderInfo(): StaffRenderInfo | null;` vào `StationLabelScene`; thêm vào kiểu `GameTestHook` `staffRender(): StaffRenderInfo | null;` (kèm một dòng comment) và vào object hook `staffRender: () => getShopScene()?.staffRenderInfo() ?? null,` cạnh `farmWorkers`. Chạy `npm run typecheck`, sửa lỗi. Ghi vào "Trạng thái hiện tại" dòng `Selectors: window.__GAME__.staffRender() → { x, y, textureKey, frame, bubbleVisible, bubbleWant }`. Commit (nhớ `git add client/src/scenes/StaffView.ts`).
- [x] 9. Fix: lưu ý chung cho bước 5: Node mặc định hiện là 20.19.5 nên Playwright chạy được; nếu `node -v` ra 20.9.0 thì chạy `export PATH=$HOME/.nvm/versions/node/v20.19.5/bin:$PATH` trước. Nếu `browserType.launch: Executable doesn't exist`, chạy `npx playwright install chromium` một lần. Thứ tự làm: bước 7, rồi 8, rồi 5, rồi 6 (bước 5 cần `staff.png` và hook `staffRender`).

## Test cases
- [x] T1. Nhân viên pha nước nền, không topping, đặt lên bàn — kiểm tra server mô phỏng đúng luật — tests/staff.spec.ts
  - Setup: 1 phiên, host mới `staff-${Date.now()}`, `joinAsHost`, chưa mua gì.
  - Steps: 1. cài `setInterval(100)` trong trang ghi lại tập `want` và `held` của `state.staff` · 2. `send("start_shift", { venue: "shop" })` · 3. chờ `state.orders.length > 0` · 4. chờ (tối đa 60 s) có bàn `counter_1..counter_5` có `item` bắt đầu bằng `cup:`.
  - Assert: tập `want` đã gồm `"cup"` và ít nhất một nguyên liệu máy (`black_tea`, `green_tea`, `milk`, `orange`, `watermelon` hoặc `lemon`); không giá trị nào của `held` hay của ly trên bàn chứa `pearl`, `cheese_foam` hay `passion`; ly trên bàn là chuỗi `staffCupFor` hợp lệ (nội dung là tiền tố của một công thức trong menu).
- [x] T2. Nhân viên có sẵn và hiện bong bóng suy nghĩ — kiểm tra hình vẽ phía client — tests/staff.spec.ts
  - Setup: 1 phiên, host mới `staff-vis-${Date.now()}`, chưa bắt đầu ca.
  - Steps: 1. đọc `window.__GAME__.staffRender()` và `state.staff` ngay sau khi vào phòng · 2. `send("start_shift", { venue: "shop" })` · 3. chờ tới khi `staffRender().bubbleVisible === true`.
  - Assert: bước 1: `textureKey` là `char-staff`, `x`/`y` nằm trong 0..960 và 0..600, `bubbleVisible === false`. Bước 3: `bubbleWant` bằng `state.staff.want` và khác `""`, `x`/`y` vẽ cách `state.staff.x/y` dưới 60 px.
- [x] T3. Ca nhà hàng không có nhân viên làm việc — kiểm tra nhân viên chỉ làm cho tiệm trà — tests/staff.spec.ts
  - Setup: 1 phiên, host mới `staff-rest-${Date.now()}`.
  - Steps: 1. `send("start_shift", { venue: "restaurant" })` · 2. chờ `state.orders.length > 0` · 3. lấy mẫu 6 giây.
  - Assert: `state.staff.want === ""` và `state.staff.held === ""` ở mọi mẫu; không bàn `counter_1..counter_5` nào có `item` bắt đầu bằng `cup`.

## Trạng thái hiện tại
- Tech Lead đã làm nốt bước 7, 8, 5, 6 (OpenCode bị kẹt quyền): sheet `staff.png` (frame 46x72), `StaffView` nối vào `ShopScene`, hook, sửa spec, docs.
- Selectors: window.__GAME__.staffRender() → { x, y, textureKey, frame, bubbleVisible, bubbleWant }
- Docs checked: README.md (Gameplay) và AGENTS.md (Architecture, Codebase Map) đã cập nhật.
- Lưu ý: `staff.png` rộng frame 46px (không phải 40) vì ô hướng "đứng" cần chỗ; `STAFF_CHARACTER.frameWidth` = 46.
- Lưu ý: nhân viên không huỷ việc đang làm nếu khách rời đi giữa chừng (ly vẫn được đặt lên bàn); bàn bị người chơi chiếm lúc tới nơi thì đi sang bàn trống khác, hết bàn thì đứng chờ cầm ly.
- Lưu ý: nhân viên đi xuyên đồ nội thất người chơi đặt (không va chạm).

## Test status
- Lần chạy cuối: `npx playwright test tests/staff.spec.ts` (3 passed); `npm run typecheck` PASS.
- T1: PASS
- T2: PASS
- T3: PASS

## Verify
- T1 PASS (spec): nhân viên lấy ly, rót nước nền, không topping, đặt `cup:black_tea` lên bàn.
- T2 PASS (spec): `staffRender()` trả `char-staff`, bong bóng hiện khi có việc, khớp `state.staff.want`.
- T3 PASS (spec): ca nhà hàng, nhân viên đứng yên.
- Ảnh: `.agents/screenshots/task-117-staff-bubble.png` (bong bóng trà xanh, đang đi tới máy), `.agents/screenshots/task-117-staff-cup-on-counter.png` (ly đã đặt lên bàn, bong bóng "Bàn" khi vừa đặt). Sprite đúng hình, hướng đúng.
- Edge: 2 người chơi không kiểm thêm (nhân viên là trạng thái server, schema đồng bộ như mọi state khác).
VERIFY: PASS

## Đã thử mà không được
- Bước 5 (tests/staff.spec.ts): spec đã viết và commit; T1, T3 PASS, T2 FAIL vì `staffRender` hook chưa nối (ShopScene/testHook làm ở bước 8, ảnh `staff.png` ở bước 7). Theo yêu cầu "chỉ làm bước 5" nên không làm bước 7/8 thay; không phải lỗi test nên không có cách sửa trong phạm vi bước này. Không tick bước 5. Cần làm bước 7, 8 (kèm sửa 2 lỗi typecheck của StaffView.ts: `isIngredientId` không tồn tại trong shared, và chỉ mục `INGREDIENTS[id]` với id kiểu string), rồi chạy lại `npx playwright test tests/staff.spec.ts -g "T2"`.

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
