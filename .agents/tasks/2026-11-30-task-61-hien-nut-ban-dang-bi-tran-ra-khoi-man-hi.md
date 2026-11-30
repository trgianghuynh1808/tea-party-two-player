# Task: Sửa nút bán rau bị tràn trong Nhà kho

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Trong tab Nhà kho, thấy trọn nút “Bán 1” và “Bán hết” của mỗi loại rau, không phải cuộn ngang kể cả ở chế độ compact.
- Tên rau, số lượng và trạng thái bật/tắt của nút vẫn rõ ràng; mục Hạt & sâu không đổi bố cục.

## Ý tưởng
- Đặt tên rau và số lượng ở dòng trên, hai nút bán ở dòng dưới để không tranh chỗ với tên rau.
- Chỉ sửa CSS của dòng rau; giữ nguyên thao tác bán và quyền của chủ vườn.

## Quyết định đã chốt
-

## Ngữ cảnh
- `.agents/attachments/T61/req-1.jpg`: sidebar đang mở **Nhà kho → Rau chờ bán**; Xà lách có 1 (nút “Bán 1 · +$12” bật), Cà rốt có 0 (nút “Bán 1 · +$20” mờ). Tên rau bị ép xuống nhiều dòng, mép phải nút bị cắt, không thấy nút “Bán hết” và có thanh cuộn ngang ở đáy sidebar.
- `client/src/ui/FarmPanel.ts`: constructor tạo `.farm-store-row[data-kind="vegetables"]` với các con theo thứ tự `.farm-store-name`, `.farm-count`, `.farm-sell`, `.farm-sell-all`. `updateStore(host, farm)` tắt cả hai nút nếu không phải chủ vườn hoặc hết rau. Dòng hạt/sâu dùng cùng class hàng nhưng khác `data-kind`.
- `client/src/style.css`: `.farm-section .btn` đặt `width: 100%`, còn `.farm-store-row .btn` đặt `flex: none`, nên hai nút không co trong hàng flex. `.side-panel` chỉ rộng 172px ở chế độ compact.
- `tests/farm.spec.ts`: T2 có fixture `emptyFarmSave(...)` + `writeShopSave(...)` cho chủ phòng với `storage.vegetables = { lettuce: 1 }`; dùng cùng cách chuẩn bị save JSON cho một user thử riêng khi Verify. `enterFarm(page)` dùng `window.__GAME__.send` gửi `debug_warp` tới tâm `FARM_ENTER_ZONE` rồi `use_door` (server thử nghiệm cần `DEBUG_WARP=1`). Tab kho là `.farm-tab[data-tab="store"]`.

## Plan
- [x] 1. [dễ] `client/src/style.css` → `.farm-store-row[data-kind="vegetables"]`: dùng grid hai cột co được (`minmax(0, 1fr)`), tên và số lượng ở dòng trên, hai nút ở dòng dưới; cho nhãn nút xuống dòng và chỉnh padding trong phạm vi này để vừa sidebar compact. Không che phần tràn bằng `overflow: hidden`. Chạy `npm run typecheck` và `npx playwright test`.

## Test cases
- Không thêm spec cho chỉnh CSS; bộ test hiện có kiểm tra hành vi bán. Kiểm tra bố cục trực tiếp trong Verify.

## Trạng thái hiện tại
- Bước 1 xong: `.farm-store-row[data-kind="vegetables"]` chuyển sang grid 2 cột (`minmax(0, 1fr) auto`); tên + số lượng ở dòng 1, hai nút "Bán 1"/"Bán hết" chia đôi dòng 2 (`width: 100%`, `min-width: 0`, `white-space: normal`, padding 6px 8px) nên không tràn sidebar compact. Dòng hạt & sâu vẫn dùng flex cũ.
- Selectors: `.farm-store-row[data-kind="vegetables"]` (client/src/style.css), `#farm-sell-<species>`, `#farm-sell-all-<species>`, `.farm-sell`, `.farm-sell-all` (client/src/ui/FarmPanel.ts).
- Docs checked: no change needed (chỉ chỉnh CSS bố cục, không đổi hành vi/protocol).
- Lưu ý: test `sit-chair T60 T1` fail 1 lần (direction "down" thay vì "up") khi chạy nhóm spec, nhưng PASS khi chạy lại riêng — flaky, không liên quan CSS này. `mobile-build-ui T1` là `test.fail()` (bug ⟳ đã biết), được tính pass.

## Test status
- Lần chạy cuối: `npm run typecheck` PASS; `npx playwright test` (full bị timeout 600s ở test 92/105) + chạy nốt các spec còn lại (sit-chair, tea-shop-art, test-ports, update-popup) và mobile-build-ui riêng.
- Kết quả từng test: farm T1/T2/T3 PASS; các spec đã chạy đều PASS trừ `sit-chair T60 T1` flaky (PASS khi chạy lại); `mobile-build-ui T1` là test.fail() đúng như thiết kế.
- Fail chi tiết: sit-chair T60 T1 (flaky, retry PASS); không có fail liên quan thay đổi này.

## Verify
<!-- Điền PASS/FAIL và kết luận sau khi kiểm tra. -->
- Kịch bản light: mở `/?test=1` với chủ phòng thử có 1 Xà lách và 0 Cà rốt, vào Vườn → Nhà kho ở viewport compact (ví dụ 800×450). Xác nhận cả hai nút của từng rau nằm trọn trong sidebar, tên/số lượng đọc được, nút Xà lách bật và nút Cà rốt tắt, sidebar không cuộn ngang; mục Hạt & sâu vẫn hiển thị như cũ. Lưu `.agents/screenshots/task-61-nha-kho.png`.

- PASS: viewport 800×450, Nhà kho: 2 nút của Xà lách (bật) và Cà rốt (tắt) nằm trọn trong sidebar (scrollWidth 172 = clientWidth 172, không cuộn ngang); tên/số lượng đọc được. Ảnh: `.agents/screenshots/task-61-nha-kho.png`. farm.spec T1–T3 PASS, typecheck PASS.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
