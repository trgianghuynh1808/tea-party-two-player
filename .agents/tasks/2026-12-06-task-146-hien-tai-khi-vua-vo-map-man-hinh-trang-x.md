# Task: T146 Giảm màn hình trắng lúc vừa vào map (loading overlay + tải nền)

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Lúc vào phòng không còn màn hình trắng/đứng im: hiện ngay lớp "Đang tải..." có thanh tiến độ, tắt khi cảnh đã dựng xong.
- Thời gian chờ trước khi chơi được ngắn hơn và không tăng theo số đồ nội thất trong catalog: chỉ tải trước phần cần để dựng khung hình đầu, phần còn lại tải nền sau đó.

## Ý tưởng
- `ShopScene.preload()` hiện tải ~500 ảnh (~10 MB, `decor/` ~7 MB, đa số là 4 hướng xoay của đồ catalog) trước khi hiện gì, trong lúc `#game` chỉ có nền kem. Thêm overlay DOM cho tiến độ loader ngay khi `startGame` chạy.
- Tách tải ảnh trang trí: preload chỉ những `kind` đang có trong `room.state.decorations` (và prop `decor` của `room.state.tiles`); phần còn lại của `DECORATION_CATALOG` tải nền sau `create()`, rồi dựng lại các món đang hiển thị dạng hình thay thế. `buildDecorVisual` và `propTexture` đã có sẵn nhánh fallback khi texture chưa có.
- Server: thêm `Cache-Control` cho ảnh tĩnh để lần vào sau không tải lại ~500 file.

## Quyết định đã chốt
-

## Ngữ cảnh
- Overlay: `client/index.html` (`#game-screen` > `.game-wrap#game-wrap` chứa `#game`), `client/src/style.css` (`.game-wrap` position relative, `[hidden]{display:none}` có sẵn ở dòng ~31), `client/src/main.ts` `startGame(room)` (~dòng 620: tạo `new Phaser.Game(...)` rồi `game.scene.add("ShopScene", ShopScene, true, data)`). Đã có `game.events` dùng chung (`AREA_EVENT`, `BUILD_MODE_EVENT`... export từ `ShopScene.ts`).
- Tiến độ: Phaser `this.load.on(Phaser.Loader.Events.PROGRESS, (p:number)=>...)` (0..1) trong `ShopScene.preload()`; phát lên `this.game.events` (ví dụ `LOAD_PROGRESS_EVENT`) để `main.ts` cập nhật thanh. Phát `SCENE_READY_EVENT` ở cuối `create()` (create dài tới ~dòng 700+, đặt ở cuối) để `main.ts` ẩn overlay. Overlay phải ẩn cả khi `startGame` được gọi lại (rời phòng, vào phòng khác): reset về hiện.
- `ShopScene.preload()` (~dòng 458-514) gọi `preloadDecorTextures(this)` (`DecorController.ts:41`, lặp `DECORATION_CATALOG`: `def.image` → key `decorTextureKey(kind)`, `def.views` → `decorTextureKey(kind, view)`), `preloadBuildTextures`, `preloadPondTextures`, `preloadFarmTextures`... `init(data)` chạy trước `preload` nên `this.room.state` đã dùng được (Colyseus join xong mới có state).
- Fallback đã có: `DecorController.buildDecorVisual` (dòng ~87-95) chọn view nếu `textures.exists` rồi mới tới `decorTextureKey(kind)`; nếu cả hai thiếu thì vẽ hình khối có nhãn (`hasArt=false`). `YardView.propTexture` (dòng ~56) trả `undefined` khi chưa có texture. `bedPillowPoint` cũng có guard `textures.exists`. Mọi nơi dùng `decorTextureKey` (grep) phải chịu được texture chưa có.
- Dựng lại sau khi tải nền: `DecorController.add(state)` (dựng một món), `renderRotation(view, rotation)` (dòng ~441, dựng lại visual), `setGhostRotation` (ghost kéo từ palette, chỉ dựng lại khi đổi xoay). Cần một hàm công khai như `DecorController.refreshArt()` dựng lại visual của mọi món đang có + ghost hiện tại, và `BuildController`/`YardView` tương đương nếu prop tile dùng art catalog (đọc `YardView.ts` để biết nơi dựng prop).
- Tải nền: `this.load.image(...)` sau `create()` không tự chạy; gọi `this.load.once(Phaser.Loader.Events.COMPLETE, cb)` rồi `this.load.start()`. Bỏ qua key đã tồn tại (`if (!this.textures.exists(key))`). Có thể chia lô nhỏ (vd. ưu tiên `def.image`, rồi các `views`).
- Server: `server/src/index.ts` dòng ~113 `if (serveClient) app.use(express.static(clientDist));`. Vite xuất file hash vào `dist/assets/` trùng thư mục với `client/public/assets/`; ảnh game không có hash trong tên nên chỉ dùng `max-age` ngắn (`public, max-age=3600`) cho `.png/.jpg/.webp`, không đặt `immutable`; `version.json`, `index.html` giữ nguyên (không cache dài).
- Test facts: Playwright không import được module server TS. Vào phòng 1 người: `joinAsHost(page, `t146-${Date.now()}`)` từ `tests/helpers.ts` (mở `/?test=1`, nhập tên, `#create-btn`, đợi `window.__GAME__`). `window.__GAME__` hiện có `state`, `send`, `tiles()`, `mapFrameStats()`... (`client/src/testHook.ts` dòng ~130; type `GameHook` ở đầu file); thêm hook mới `textureStats()` ở bước 3. Trang trí đặt bằng message `Messages.BuyDecoration` = `"buy_decoration"` payload `{ kind, x, y, rotation }` (người chơi cần tiền; cấp tiền bằng admin API `ADMIN_TOKEN=test-admin-token` hoặc ghi save bằng `writeShopSave` trong `tests/helpers.ts`, xem `tests/guest-decorate.spec.ts` / `tests/decor-catalog.spec.ts` để lấy đúng cách). Để làm chậm tải ảnh trong test dùng `page.route("**/assets/floor/wood.jpg", async r => { await new Promise(s => setTimeout(s, 1500)); await r.continue(); })` đặt trước `joinAsHost`.

## Plan
- [x] 1. [khó] `client/src/scenes/ShopScene.ts` + `client/index.html` + `client/src/style.css` + `client/src/main.ts` → thêm `#game-loading` (trong `#game-wrap`, nền kem `#f6efe6`, chữ "Đang tải tiệm trà…", thanh tiến độ `#game-loading-bar`): `startGame` hiện nó (bỏ `hidden`, bar 0%); `ShopScene.preload` phát `LOAD_PROGRESS_EVENT` từ `load.on("progress")`; cuối `create()` phát `SCENE_READY_EVENT`; `main.ts` lắng nghe `game.events` để cập nhật bar và đặt `hidden` khi sẵn sàng (`aria-live="polite"`). Export hai hằng sự kiện cạnh `AREA_EVENT`. Ghi dòng `Selectors:` vào "Trạng thái hiện tại".
- [x] 2. [khó] `client/src/scenes/DecorController.ts` + `client/src/scenes/ShopScene.ts` + `client/src/scenes/YardView.ts` → thay `preloadDecorTextures(scene)` bằng `preloadDecorTextures(scene, kinds: Set<string>)` chỉ tải `kind` đang đặt trong `room.state.decorations` (cả `def.image` và mọi `def.views`) và `decor` của các tile prop trong `room.state.tiles` (đọc `YardView` để biết cách suy ra `def.decor` từ tile); thêm `loadRemainingDecorTextures(scene, onDone)` (tải nền sau `create()` bằng `this.load.start()`, bỏ qua key đã có, ưu tiên `def.image` rồi `views`); sau khi xong gọi `DecorController.refreshArt()` (dựng lại visual món đang có và ghost) và dựng lại prop của `YardView`/`BuildController` nếu art đã đổi. Khi `buy_decoration`/`add` hoặc `startPaletteDrag` gặp kind chưa có texture, tải riêng kind đó rồi dựng lại. Không đổi luật gameplay.
- [x] 3. [vừa] `client/src/testHook.ts` + `client/src/scenes/ShopScene.ts` → hook `textureStats(): { total: number; loaded: number; pending: boolean } | null` (`total` = số key decor trong `DECORATION_CATALOG` gồm views, `loaded` = số key đã `textures.exists`, `pending` = còn đang tải nền) và thêm vào type `GameHook`.
- [x] 4. [dễ] `server/src/index.ts` → `express.static(clientDist, { setHeaders })`: với đuôi `.png|.jpg|.jpeg|.webp` đặt `Cache-Control: public, max-age=3600`; file khác giữ mặc định. Không đụng route `/custom-decor`.
- [x] 5. [vừa] `tests/loading-overlay.spec.ts` → viết T1 và T2 (spec mới nhỏ, dùng `joinAsHost`). Đọc dòng `Selectors:` ở "Trạng thái hiện tại" cho selector overlay. Chạy: `npm run typecheck` rồi `npx playwright test tests/loading-overlay.spec.ts -g "T1"` và `-g "T2"`, thêm `npx playwright test tests/decor-catalog.spec.ts tests/guest-decorate.spec.ts` để chắc không vỡ trang trí.
- [x] 6. [dễ] `README.md`, `AGENTS.md` → cập nhật Architecture/Codebase Map: overlay tải, preload chỉ decor đang đặt + tải nền phần còn lại (`loadRemainingDecorTextures`, `textureStats`), cache ảnh tĩnh phía server; xoá câu nào không còn đúng.

## Test cases
- [x] T1. Overlay tải hiện rồi tắt — `#game-loading` hiện khi ảnh chưa tải xong và ẩn khi cảnh sẵn sàng — tests/loading-overlay.spec.ts
  - Setup: 1 phiên, tên duy nhất `t146-<ts>`; `page.route` trì hoãn `**/assets/floor/wood.jpg` 1500 ms.
  - Steps: 1. `page.goto("/?test=1")`, `submitPlayerName`, bấm `#create-btn` · 2. ngay sau đó kiểm tra `#game-loading` · 3. đợi `window.__GAME__` rồi đợi overlay ẩn.
  - Assert: bước 2 overlay visible (không `hidden`) khi `#game-screen` đã hiện; bước 3 overlay `toBeHidden()` trong 20 s và `__GAME__.state.players.size === 1`.
- [x] T2. Tải nền hoàn tất, món đã đặt không mất — sau khi vào phòng, `textureStats().pending` về false với `loaded === total`, và món đã đặt vẫn có art — tests/loading-overlay.spec.ts
  - Setup: 1 phiên host; ghi save có sẵn một vài tiền (theo `tests/guest-decorate.spec.ts`) và đặt 1 món nội thất có `rotation: "views"` (vd. `sofa_lilac`, xem `decor-catalog.spec.ts` lấy kind hợp lệ) bằng `send("buy_decoration", {kind,x,y,rotation:0})` trước khi vào lại phòng, hoặc đặt ngay sau khi vào.
  - Steps: 1. đợi `__GAME__` · 2. `expect.poll(() => __GAME__.textureStats())` đến khi `pending === false` · 3. `send("buy_decoration", { kind, x, y, rotation: 1 })` xoay sang hướng khác.
  - Assert: bước 2 `loaded === total` và `total > 0`; bước 3 không có `pageerror`/console error và `__GAME__.state.decorations.length` tăng lên.

## Trạng thái hiện tại
- Bước 1 xong: overlay `#game-loading` hiện trong `startGame`, `ShopScene.preload` phát `LOAD_PROGRESS_EVENT`, cuối `create()` phát `SCENE_READY_EVENT`, `main.ts` cập nhật thanh và ẩn overlay. Typecheck PASS. Bước 1 không nêu spec nào nên chưa chạy Playwright (T1/T2 ở bước 5).
- Bước 2 xong: `preloadDecorTextures(scene, kinds)` chỉ tải kind đang đặt (`usedDecorKinds(state)`: decorations + `decor` của tile prop); `loadRemainingDecorTextures(scene, onDone(finished))` tải nền sau `create()` (lô 1 ảnh `def.image`, lô 2 `views`, `onDone` gọi sau mỗi lô); `ensureDecorTextures(scene, kind, cb)` tải riêng một kind (dùng trong `DecorController.add`, `startPaletteDrag` và chọn công cụ xây prop trong `ShopScene`); `DecorController.refreshArt()` và `YardView.refreshProps()` dựng lại phần hiển thị sau khi tải. Typecheck PASS. Bước 2 không nêu spec nào nên chưa chạy Playwright (chạy ở bước 5).
- Bước 3 xong: hook `window.__GAME__.textureStats()` (`{ total, loaded, pending }`, null khi chưa có scene) trong `client/src/testHook.ts`, hàm `ShopScene.textureStats()` dùng `allDecorTextureKeys()` (`DecorController.ts`) và cờ `decorLoadPending` (true từ cuối `create()` đến khi lô nền cuối xong). Typecheck PASS; bước không nêu spec nào nên chưa chạy Playwright (T2 ở bước 5).
- Bước 4 xong: `server/src/index.ts` thêm `IMAGE_EXT` và `express.static(clientDist, { setHeaders })` đặt `Cache-Control: public, max-age=3600` cho `.png/.jpg/.jpeg/.webp`. Typecheck PASS; bước không nêu spec nên chưa chạy Playwright và chưa kiểm tra header trên server đang chạy.
- Bước 5 xong: `tests/loading-overlay.spec.ts` gồm T1 và T2 (đúng theo plan). T2 chờ `textureStats()` có `!pending && loaded === total` thay vì chỉ `pending === false`, vì `pending` còn false trước khi `create()` chạy lô tải nền (đo: t=0 `{loaded:0,pending:false}`, ~1 s sau `{loaded:187,pending:false}`). Typecheck PASS. Playwright: T1 PASS, T2 PASS (sau 1 lần sửa test); `tests/decor-catalog.spec.ts` + `tests/guest-decorate.spec.ts`: 25/25 PASS.
- Lưu ý: `textureStats().pending` là false trước khi `create()` chạy (cờ `decorLoadPending` khởi tạo false), nên hook này không đại diện cho "đang tải" lúc preload. Nếu cần, đặt cờ true từ `preload()` (ShopScene) để hook đúng ngay từ đầu; chưa sửa vì bước 5 chỉ viết test.
- Bước 6 xong: README.md (mục Decorating & saving: thêm dòng về màn hình tải và tải nền) và AGENTS.md (Architecture: mục Loading T146; Codebase Map: `main.ts`, `DecorController.ts`, `server/src/index.ts` cache ảnh). Typecheck PASS. Bước chỉ sửa docs nên không chạy Playwright.
- Lưu ý: README chỉ thêm 1 dòng về tải; phần "Run"/"Dev options" không đổi vì không có biến môi trường hay lệnh mới.
- Selectors: #game-loading, #game-loading-bar (client/index.html), style `.game-loading*` (client/src/style.css), logic ẩn/hiện (client/src/main.ts `startGame`)

## Test status
- Lần chạy cuối: bước 6 (chỉ docs): `npm run typecheck` PASS, không có spec nào được nêu. Trước đó bước 5: T1 PASS, T2 PASS, `decor-catalog` + `guest-decorate` 25/25 PASS.
- Kết quả từng test:
  - T1: PASS (tests/loading-overlay.spec.ts)
  - T2: PASS (tests/loading-overlay.spec.ts)
- Fail chi tiết:

## Verify
- `npm run typecheck`: PASS. `npx playwright test tests/loading-overlay.spec.ts`: T1 PASS, T2 PASS.
- Nhìn bằng trình duyệt (làm chậm `wood.jpg` 2,5 s): overlay "Đang tải tiệm trà…" với thanh tiến độ hiện khi ảnh chưa tải xong, rồi ẩn và cảnh dựng bình thường: PASS.
  - `.agents/screenshots/task-146-loading-overlay.png`, `.agents/screenshots/task-146-scene-ready.png`
- Review diff: không thấy lỗi chặn; docs (README, AGENTS) đã cập nhật.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
