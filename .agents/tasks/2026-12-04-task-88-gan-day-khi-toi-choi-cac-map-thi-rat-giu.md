# Task: T88 · Giảm giật và đơ khi chơi qua các map

APPROVED_BY_MANAGER

Verify mode: full

## Mục tiêu
- Giảm công việc mỗi khung hình khi đi qua tiệm trà, nhà hàng, sân, hồ và vườn; có số đo trước/sau trên cùng kịch bản.
- Giữ phản hồi di chuyển và tương tác; hồ/vườn hiển thị đúng trạng thái hiện tại ngay khi vào lại.

## Ý tưởng
- Đo nhịp khung hình và số lần game cập nhật hồ/vườn khi hai khu này không nằm trên màn hình.
- Chỉ chạy hoạt ảnh hồ/vườn ở khu người chơi đang đứng; lấy lại trạng thái mới nhất khi quay về.
- Chạy lại các tình huống bán hàng, câu cá và nhân viên làm vườn để bắt hồi quy.

## Quyết định đã chốt
-

## Ngữ cảnh
- `client/src/scenes/ShopScene.ts`: một scene chứa mọi map. `update(_time, deltaMs)` hiện chạy `customers.update(dt)`, `pond.update(dt)`, `farmView.render(dt)` vô điều kiện, rồi mới `updateArea()`. `updateArea()` dùng `areaOf(local.container)`, đổi bounds camera và phát `AREA_EVENT`. T86 (`6645dac`) đã bỏ cập nhật HUD/đơn dư; không lặp lại.
- `client/src/scenes/PondView.ts`: `update(dt)` nội suy cá, cập nhật gợn nước và gọi `drawLines(dt)` (clear graphics, quét players, đồng bộ cần câu và hiệu ứng cắn câu). `fishViews` giữ `state` sống và tọa độ vẽ riêng; callbacks thêm/xóa cá chạy độc lập. Khi mở lại cần đồng bộ tọa độ và reset dự đoán móc câu (`hookYs`, `hookCasts`, `lastHookState`); cập nhật cần/dây theo snapshot, không phát lại hiệu ứng cắn câu đã xảy ra ngoài map.
- `client/src/scenes/FarmView.ts`: `render(dt)` gọi `renderPlot` cho 6 ô và `renderWorkers`; tiến độ cây và vị trí nhân viên lấy `Date.now()`/mốc tuyệt đối, `this.time` chỉ dùng cho hiệu ứng. Không cộng dồn delta lúc vắng mặt.
- Test: `tests/helpers.ts:joinAsHost(page, username)` mở `?test=1`; `g = window.__GAME__`, `g.state.players.get(g.room.sessionId)`, `g.send(type, payload)`, `g.pondRender()`, `g.farmWorkers()`. Playwright đã bật `DEBUG_WARP=1`; không cần seed tiền cho T1. Dùng `debug_warp` với spawn ngoài thảm và `farm.spec.ts:enterFarm/exitFarm` cho lượt qua cửa thật. `shared/src/world.ts` có `SHOP_ENTRY_SPAWN`, `RESTAURANT_ENTRY_SPAWN`, `POND_ENTRY_SPAWN`, `FARM_ENTER_ZONE`, `FARM_EXIT_ZONE`, `areaOf`. `tests/restaurant-layout.spec.ts` có sampler T86 và hai test tương tác khi ca đang chạy.

- **Môi trường (quan trọng):** Node mặc định là v20.9.0 làm server chết (Colyseus cần JSON import attributes). Mọi lệnh `npx playwright test` / `npm` phải chạy sau `eval "$(fnm env)" && fnm use 24.23.0` trong cùng một lệnh shell. Đừng tìm Node ở nơi khác.

## Plan
- [x] 1. [vừa] `client/src/scenes/ShopScene.ts` → `update`, `mapFrameStats()` và `client/src/testHook.ts` → `installTestHook`: thêm snapshot chỉ trong `?test=1` (`g.mapFrameStats()` → `{ area, pondUpdates, farmRenders } | null`); đếm ngay tại lệnh gọi thực, không thay đổi lịch update ở bước này.
- [x] 2. [vừa] `tests/farm.spec.ts` → thêm T88 T1 và sampler rAF theo từng map (học mẫu T86, hủy sampler trong `finally`). Chạy `npx playwright test tests/farm.spec.ts -g "T88 T1" --repeat-each=3` trước khi tối ưu; đính kèm số liệu từng đoạn ổn định (số mẫu, p95, max, số khoảng cách frame >50 ms, delta bộ đếm) trước khi assert lịch update để lấy baseline dù assertion ngoài map FAIL như dự kiến. Ghi baseline vào trạng thái task.
- [x] 3. [vừa] `client/src/scenes/ShopScene.ts` → `update`, `updateArea` và `client/src/scenes/PondView.ts` → `update`, `drawLines`, thêm `resumeFromState()`: xác định area sau input/cập nhật player, trước khi cập nhật view theo map; chỉ gọi `pond.update` ở pond và `farmView.render` ở farm. Đồng bộ lại hồ đúng một lần khi vào (kể cả lần đầu), vẽ ngay frame đầu với snapshot mới; vườn render ngay với giờ hiện tại. Giữ callbacks Colyseus, vòng input, nội suy người chơi, customer lifecycle, hint và phát `AREA_EVENT`; không đổi tick server hay cấu hình đồ họa.
- [x] 4. [vừa] `tests/farm.spec.ts` → chạy lại `npx playwright test tests/farm.spec.ts -g "T88 T1" --repeat-each=3` và đối chiếu baseline trên cùng trình duyệt, viewport, thời lượng từng đoạn. Chạy `npx playwright test tests/restaurant-layout.spec.ts -g "T86"`, `npx playwright test tests/fishing.spec.ts`, `npx playwright test tests/farm.spec.ts -g "T85"` và `npm run typecheck`. Ghi số liệu thực tế; không dùng FPS tuyệt đối làm điều kiện pass. Đối chiếu `README.md` và `AGENTS.md`; ghi kết quả đối chiếu hoặc sửa mô tả nếu không còn đúng.

## Test cases
- [x] T1. Đi qua các map và quay lại vườn — không cập nhật hoạt ảnh ngoài map, input và chuyển khu vẫn phản hồi — tests/farm.spec.ts
  - Setup: một host tên duy nhất, save mặc định, không cần khách hay tiền; thu `pageerror` từ trước khi join.
  - Steps: warp lần lượt tới `SHOP_ENTRY_SPAWN`, `RESTAURANT_ENTRY_SPAWN`, `POND_ENTRY_SPAWN`; chờ `mapFrameStats().area` khớp rồi lấy delta counter và nhịp rAF trong 2 giây ở mỗi khu. Ở hồ giữ `ArrowRight` tới khi `me.x` tăng ít nhất 30 px rồi nhả trong `finally` (thực hiện trước đoạn lấy mẫu). Dùng `enterFarm`, `exitFarm`, rồi `enterFarm` lại; lấy mẫu ở cả vườn và sân sau khi HUD ổn định.
  - Assert: area lần lượt `shop`, `restaurant`, `pond`, `farm`, `yard`, `farm`; ở hồ tăng `pondUpdates` nhưng `farmRenders` không đổi, ở vườn thì ngược lại, ba khu còn lại cả hai delta bằng 0. `#farm-panel` hiện/ẩn/hiện theo các lượt qua cửa, di chuyển đạt mốc trên và không có `pageerror`. Dùng timeout của poll để bắt mất phản hồi, không ràng buộc p95 theo máy chạy.

## Trạng thái hiện tại
Lưu ý: Đã thấy công việc thừa ngoài khu đang chơi; chưa xác nhận đây là nguyên nhân của lần đơ trên thiết bị của bạn. So sánh số đo trước/sau và ghi rõ nếu chưa tái hiện được.
- Bước 1 hoàn tất: `g.mapFrameStats()` trả area hiện tại cùng bộ đếm tích lũy tại đúng lời gọi `pond.update` và `farmView.render`; lịch update chưa thay đổi.
- Bước 2 hoàn tất (Tech Lead chạy trên Node 24.23.0, 3 lượt `--repeat-each=3`): baseline mọi khu p95 ≈ 33.4 ms (~30 fps cap), max ≤ 50 ms, 0 khoảng >50 ms, ~81–91 mẫu/2s. Ở shop/restaurant/yard/pond/farm cả `pondUpdates` và `farmRenders` đều tăng ~88–98 mỗi 2 giây (đúng giả thuyết: chạy thừa ngoài map); T1 FAIL ở các assert lịch update như dự kiến.
- Bước 3 hoàn tất: area được xác định sau input/cập nhật player và trước các view theo map; hồ chỉ update ở `pond`, vườn chỉ render ở `farm`. Mỗi lần vào hồ (kể cả lần đầu), tọa độ cá và dự đoán móc được đồng bộ từ schema, trạng thái cắn hiện tại được ghi nhận để không phát lại hiệu ứng, và frame đầu vẽ snapshot với `dt = 0`.
- Lưu ý: Chưa chạy lại T1 sau tối ưu vì lệnh đó thuộc bước 4; bước 3 không quy định lệnh test riêng.
- Docs checked: test-only instrumentation, không cần đổi `README.md` hoặc `AGENTS.md`.
- Bước 4 chưa hoàn tất: T88 T1 PASS 3/3 và T86 PASS 2/2, nhưng `tests/fishing.spec.ts` FAIL lặp lại ở T50 T2 nên đã dừng trước T85, typecheck và đối chiếu docs theo quy tắc hai lần fail.
- Số đo sau tối ưu (Node 24.23.0, Chromium 1280x800, 3 lượt, mỗi khu 2 giây): shop 91–92 mẫu, restaurant 81–83, pond 82–83, farm lần một 87–89, yard 82–83, farm lần hai 88–90; mọi đoạn p95 ≈ 33.4 ms, max 33.4–33.5 ms, 0 khoảng >50 ms. Shop/restaurant/yard có delta `(pondUpdates, farmRenders) = (0, 0)`; pond `(89–90, 0)`; farm lần một `(0, 94–96)`; farm lần hai `(0, 95–97)`.
- Đối chiếu baseline: nhịp rAF gần như không đổi trên máy test (baseline p95 ≈ 33.4 ms, max ≤50 ms, 0 khoảng >50 ms), nhưng cập nhật thừa đã giảm từ cả hai counter cùng tăng ~88–98 ở mọi khu xuống chỉ view đang hiển thị tăng.
- Lưu ý: (lỗi có sẵn trên staging, không do T88) Regression `tests/fishing.spec.ts` T50 T2 fail ổn định 2 lần: `.reel-track` đạt `out-zone` nhưng `#reel-hint` vẫn là `✅ Đang kéo cá!` thay vì chứa `tuột`; chưa xác định có liên quan T88 hay là lỗi có sẵn vì bước 4 không cho sửa ngoài phạm vi và quy tắc yêu cầu dừng.
- Lưu ý: `tests/farm.spec.ts -g "T85"`, `npm run typecheck` và đối chiếu `README.md`/`AGENTS.md` chưa chạy vì đã dừng ngay sau lần fail thứ hai của fishing.

## Test status
- Lần chạy cuối: `npx playwright test tests/fishing.spec.ts` — FAIL 1, PASS 26 (lần chạy hoàn chỉnh thứ hai cho cùng lỗi).
- `npx playwright test tests/farm.spec.ts -g "T88 T1" --repeat-each=3` — PASS 3/3.
- `npx playwright test tests/restaurant-layout.spec.ts -g "T86"` — PASS 2/2.
- `npx playwright test tests/fishing.spec.ts` — FAIL 1, PASS 26 ở cả hai lần chạy hoàn chỉnh; lần gọi đầu tiên trước đó bị timeout công cụ ở 120 giây sau test 19/27 và không được tính là kết quả hoàn chỉnh.
- `npx playwright test tests/farm.spec.ts -g "T85"` — chưa chạy do quy tắc dừng.
- `npm run typecheck` — chưa chạy ở bước 4 do quy tắc dừng.
- Kết quả từng test:
  - T1: PASS 3/3 sau tối ưu
- Fail chi tiết: `tests/fishing.spec.ts:971` T50 T2, kỳ vọng `#reel-hint` chứa `tuột` nhưng nhận `✅ Đang kéo cá!` trong cả hai lần chạy hoàn chỉnh.

## Verify
- T1 (T88): PASS 3/3 + PASS trong full suite; pond/farm ngoài map không còn update.
- Full e2e: 115 PASS, 4 FAIL. Trên `staging` (không có T88): fishing T27, T30, T50 T2, sit-chair T2 FAIL y hệt; T85 T1 cũng FAIL trên staging; mobile-build T1 flaky. Tất cả là lỗi có sẵn.
- `npm run typecheck`: PASS. Docs: không cần đổi.
- Ảnh: `.agents/screenshots/task-88-map-transition.png`.

Lưu ý: Lỗi có sẵn trên staging cần task riêng: fishing T27/T30/T50 T2, sit-chair T2, farm T85 T1.

VERIFY: PASS

## Đã thử mà không được
- `npx playwright test tests/fishing.spec.ts` lần hoàn chỉnh 1: 26 PASS, T50 T2 FAIL tại `tests/fishing.spec.ts:987`; `.reel-track` đã có class `out-zone` nhưng `#reel-hint` không đổi sang cảnh báo `tuột` sau 10 giây.
- Chạy lại nguyên lệnh lần hoàn chỉnh 2, không sửa code/test: cùng 26 PASS và cùng T50 T2 FAIL với nội dung thực tế `✅ Đang kéo cá!`. Không sửa tiếp vì đây là lần fail thứ hai và file fishing/gameplay liên quan không nằm trong phạm vi sửa của bước 4.

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
