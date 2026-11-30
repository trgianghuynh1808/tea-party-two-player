# Task: T76 — Bỏ hạt giống xà lách còn trong kho vườn

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Loại hạt xà lách đã mua khỏi kho vườn cũ; không còn hiện trong Nhà kho, không thể mua hoặc gieo mới bằng tay hay bằng nhân viên.
- Giữ nguyên cây xà lách đã gieo, rau đã thu hoạch, sâu, chậu, ví và các giống khác; không đổi xà lách trong bếp.

## Ý tưởng
- Dọn hạt khi vườn cũ được mở, trước khi nhân viên chạy bù thời gian offline, rồi lưu lại kho đã dọn.
- Bỏ riêng dòng hạt xà lách trong Nhà kho; vẫn giữ rau và sâu xà lách theo luật hiện tại.
- Tái dùng hai ca kiểm thử vườn cũ để kiểm tra kho và khả năng thu hoạch cây đã gieo.

## Quyết định đã chốt
-

## Ngữ cảnh
- `shared/src/farm.ts`: `isFarmSeedRetired(crop)` hiện chỉ đúng với `lettuce`; giữ `getFarmCrop` và ID cũ cho cây/rau/sâu/chậu. `ShopStore.ts` → `parseFarmSave` đọc `storage.seeds` qua `parseFarmCounts` và giữ marker chậu kiểu `{species, level}`.
- `SharedShop.restore()` gọi `apply(save)` rồi `tickFarm()`. `tickFarm` chỉ gọi `scheduleSave()` khi fingerprint đổi ngoài `processedAt`, nên lần dọn kho cần tự lên lịch lưu, kể cả vườn không có nhân viên. `Farm.ts` đã từ chối mua hạt qua `canUseFarmShopCrop`; `applyFarmAction` (`sow`) và `runWorker` (`sow`) đều cần hạt trong `storage.seeds`.
- `FarmPanel` tạo hàng `seeds`/`pests` trong `constructor`; `updateStore` giữ hàng theo marker (`hasPot`) kể cả đếm 0. `#farm-seed-select` chỉ liệt kê tồn dương. Các tab/selector hiện có: `.farm-tab[data-tab="store"]`, `.farm-tab[data-tab="shop"]`, `.farm-store-row[data-kind][data-species]`, `#farm-msg`.
- `tests/farm.spec.ts`: `joinAsHost(page,user)` mở `/?test=1`, `enterFarm(page)` dùng `debug_warp` + `use_door`; `send(page,type,payload)` gọi `window.__GAME__.send`, `snap(page)` đọc `state.farm` và `state.players.get(room.sessionId)`. Dùng `writeShopSave(user, {...})`/`shopFile(user)` từ `tests/helpers.ts` để chuẩn bị/đọc JSON local, không import module server hay cần API cấp tiền.

## Plan
- [x] 1. [vừa] `server/src/shop/SharedShop.ts` → `restore`: sau `apply(save)` và trước `tickFarm()`, bỏ entry trong `this.farm.storage.seeds` cho giống thỏa `isFarmSeedRetired`; gọi `scheduleSave()` nếu thực sự có entry bị bỏ. Dùng đường lưu sẵn có, không dọn tài sản khác, không đổi logic clock/cây/nhân viên. Chạy `npm run typecheck`.
- [x] 2. [dễ] `client/src/ui/FarmPanel.ts` → `constructor`, `updateStore`: không tạo hàng `seeds` cho giống đã ngừng bằng `isFarmSeedRetired`; không truy cập hàng/count đã bỏ khi cập nhật, vẫn cập nhật rau/sâu và giữ luật cà rốt. Giữ selector hiện có; ghi dòng `Selectors:` vào Trạng thái hiện tại (nêu selector hàng không còn sinh ra). Chạy `npm run typecheck`.
- [x] 3. [vừa] `tests/farm.spec.ts` → đổi ca `T67 T1` và `T70 T2` thành `T76 T1` và `T76 T2` theo dưới, sửa fixture `offlineFarmSave` và comment đầu spec; đọc dòng `Selectors:` trước khi viết assertion UI. Chạy `npm run typecheck` và `npx playwright test tests/farm.spec.ts`.
- [x] 4. [dễ] `README.md` → mục Vegetable garden: thay mô tả dùng nốt hạt bằng quy tắc loại hạt tồn khi mở vườn, giữ cây cũ và ngoại lệ cà rốt; đối chiếu `AGENTS.md` phần FarmPanel/SharedShop và ghi kết quả kiểm docs vào trạng thái.

## Test cases
- [x] T1. Kho vườn cũ không còn hạt xà lách — dọn và lưu cả khi không có nhân viên; UI và thao tác trực tiếp khớp nhau — tests/farm.spec.ts
  - Setup: 1 host mới, JSON `$200`, ô 0 đã mua, đã sới, có chậu cũ `{species:"lettuce",level:2}`, chưa có cây/nhân viên; `storage.seeds = { lettuce: 3, aloe: 2 }`.
  - Steps: Vào vườn, kiểm `#farm-seed-select option`; mở Nhà kho rồi Cửa hàng, kiểm hàng hạt xà lách/nha đam. Trước khi gửi bất kỳ thao tác vườn nào, poll JSON `shopFile(user)` tới khi mất entry xà lách. Gửi `farm_action` với `{action:"buy_seed",species:"lettuce",count:1}` rồi `{action:"sow",plot:0,species:"lettuce"}`, chờ `#farm-msg` sau mỗi lệnh.
  - Assert: Picker có nha đam, không có xà lách; hàng kho `seeds/lettuce` count 0 dù còn marker, hàng `seeds/aloe` thấy số 2; shop không có nút mua xà lách, nút nha đam hiện và bật. State và JSON không có entry hạt xà lách, vẫn có 2 hạt nha đam; lỗi lần lượt chứa “ngừng bán” và “Hết hạt”; ví vẫn `$200`, ô 0 vẫn trống và chậu cấp 2 sau hai lệnh.
- [x] T2. Cây xà lách đã gieo vẫn thu hoạch offline — nhân viên không dùng hạt cũ, rau vẫn bán được, mở lại không nhân đôi — tests/farm.spec.ts
  - Setup: Dùng `offlineFarmSave(Date.now() - 120_000)` với 1 host mới, `$200`, 4 công đoạn (giữ `species` dư của worker cũ), chim cấp 3 và chậu marker cấp 2. Đặt sẵn cây xà lách `{species:"lettuce",phase:"sown",phaseEndsAt:0}` trên ô 0 đã sới; thêm ô 1 đã mua/sới, có chậu trống; kho chỉ có 3 hạt xà lách và chưa có rau.
  - Steps: Vào vườn, poll state đến lúc thu hoạch offline và poll JSON đã lưu như ca cũ; xem Nhà kho, rồi rời phòng và tạo lại cùng tên bằng `#leave-btn`/`#create-btn`.
  - Assert: Chỉ có đúng 1 rau xà lách (từ cây có sẵn), ô 1 không có cây, không còn entry hạt xà lách trong state/save. Giữ kiểm tra sâu, đủ 4 công đoạn, chim cấp 3, ví `$200`, marker/cấp chậu, `processedAt > base`; `.farm-sell[data-species="lettuce"]` bật. Mở lại không tăng rau/sâu hay làm hạt xuất hiện lại.

## Trạng thái hiện tại
Bước 1 xong: `SharedShop.restore()` gọi `purgeRetiredSeeds()` sau `apply(save)`, trước `tickFarm()`, và `scheduleSave()` khi có entry bị bỏ.
Bước 2 xong: `FarmPanel` không sinh hàng `seeds` cho giống đã ngừng và bỏ qua hàng đó khi `updateStore`; hàng rau/sâu và luật cà rốt giữ nguyên.
Bước 3 xong: đổi `T67 T1` → `T76 T1`, `T70 T2` → `T76 T2`, cập nhật `offlineFarmSave` (cây xà lách đã gieo, ô 1 trống có chậu, 3 hạt xà lách) và comment đầu spec. `npx playwright test tests/farm.spec.ts`: 6/6 PASS.
Bước 4 xong: README mục Vegetable garden mô tả việc bỏ hạt xà lách tồn khi mở vườn (không hoàn tiền; giữ cây/rau/sâu/chậu/ví) và ngoại lệ cà rốt. Docs checked: `AGENTS.md` phần FarmPanel/SharedShop vẫn đúng (chỉ nêu picker lấy từ kho hạt và tickFarm khi restore), không cần sửa.
Selectors: `#farm-seed-select`, `.farm-tab[data-tab="shop"]`, `.farm-tab[data-tab="store"]`, `.farm-store-row[data-kind][data-species]`, `#farm-msg`, `.farm-sell[data-species]` (client/src/ui/FarmPanel.ts); hàng `.farm-store-row[data-kind="seeds"][data-species="lettuce"]` không còn được sinh ra.
Lưu ý: Hạt tồn được bỏ khi mở vườn, không hoàn tiền; cây đã gieo và rau đã thu hoạch vẫn giữ.
Lưu ý: Test case T1 ghi "hàng kho `seeds/lettuce` count 0 dù còn marker" nhưng plan bước 2 yêu cầu không sinh hàng hạt xà lách; spec `T76 T1` kiểm hàng `.farm-store-row[data-kind="seeds"][data-species="lettuce"]` không tồn tại (`toHaveCount(0)`) thay vì count 0 — đây là chỗ lệch plan/Test case đã chọn theo code và mục tiêu "không còn hiện trong Nhà kho".

## Test status
- Lần chạy cuối: `npm run typecheck` PASS (bước 4); `npx playwright test tests/farm.spec.ts` 6 passed (1.2m, bước 3)
- Kết quả từng test:
  - T1 (T76 T1): PASS
  - T2 (T76 T2): PASS
- Fail chi tiết: không

## Verify
- `npm run typecheck`: PASS.
- Cả bộ e2e: 107 passed, 1 failed (`tests/sit-chair.spec.ts` T2, ghế/chỗ ngồi; diff T76 không đụng seating, lỗi lặp lại khi chạy riêng, không liên quan vườn).
- T1 (kho vườn cũ không còn hạt xà lách): PASS (spec).
- T2 (cây đã gieo vẫn thu hoạch offline, không nhân đôi): PASS (spec).
- Ảnh: không chụp; kịch bản cần save vườn cũ chỉ dựng được qua spec, spec đã kiểm DOM hàng kho/picker/shop.
- Lưu ý: `sit-chair T2` đang fail, không thuộc phạm vi T76.
VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
