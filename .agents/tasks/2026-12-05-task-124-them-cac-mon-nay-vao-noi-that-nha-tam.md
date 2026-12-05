# Task: T124 · Thêm 5 món (bồn tắm, bồn rửa, bồn cầu nhìn từ trên) vào nội thất nhà tắm

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Thêm 5 món trong ảnh người dùng gửi vào danh mục "🛁 Phòng tắm" của panel trang trí: bồn tắm (trống), bồn tắm có nước, bồn rửa (trống), bồn rửa có nước, bồn cầu (nhìn từ trên).
- Mua, đặt, xoay/bán và xây (build mode) hoạt động như các món phòng tắm hiện có; ảnh hiển thị đúng, nền trong suốt.

## Ý tưởng
- Cắt 5 sprite pixel-art từ ảnh nguồn (nền trắng, đã là pixel-art) bằng một tool Python mới, phóng x4 kiểu nearest, ghi vào `client/public/assets/decor/bathroom/`.
- Thêm 5 dòng `decor(...)` (layer object, không xoay) vào nhóm `bathroom` trong `shared/src/decor.ts`; client và server tự nhận qua catalog.
- Cập nhật spec catalog hiện có (đếm món phòng tắm 10 → 15) và thêm 1 test cho 5 món mới.

## Quyết định đã chốt
-

## Ngữ cảnh
- Ảnh người dùng: `.agents/attachments/T124/req-1.jpg` (208x112, nền trắng, JPEG). Dev phải COPY nó vào `client/assets-src/sheets/bath-fixtures-t124.jpg` (thư mục đính kèm bị xoá khi ship) rồi cắt từ bản copy.
- Nội dung ảnh (pixel-art nhìn từ trên xuống, viền nâu nhạt, 2 hàng): hàng trên = bồn tắm trắng trống có vòi ở góc trái, bồn rửa trống có vòi nhỏ phía trên, bồn cầu nhìn từ trên (nắp két phía trên, bệ ngồi có nước xanh); hàng dưới = bồn tắm đầy nước xanh, bồn rửa có nước xanh chảy từ vòi. Không có bồn cầu thứ hai.
- Hộp (left, top, right, bottom) đã đo bằng tách vùng khác nền trắng (closing 2 vòng), thêm lề 3-4 px khi cắt:
  - `tub_empty` (15,16,80,48) · `tub_water` (15,64,80,96)
  - `sink_empty` (105,13,137,34) · `sink_water` (105,61,137,82)
  - `toilet_top` (165,16,187,60)
- Tool mới `client/assets-src/tools/cut_bath_fixtures.py` (mẫu: `cut_bathroom.py` hàm `cut`, nhưng nền trắng: pixel gần trắng nối với viền hộp → trong suốt, giữ phần trắng bên trong viền bằng `binary_fill_holes`; giữ blob lớn nhất; xem `cutout_white.py` về ngưỡng WHITE_MIN=238 / viền sáng 1 px). Ảnh đã là pixel-art nên KHÔNG resample/quantize lại: trim rồi phóng x4 `Image.NEAREST`, lưu `client/public/assets/decor/bathroom/<name>.png` (không cần viền outline thêm). Cần Pillow, NumPy, SciPy (`python3` hệ thống hoặc `.venv-art` nếu có). Vòi nước mảnh của bồn rửa không được bị cắt mất.
- Tên file/kind: `tub_empty`→`bath_tub_empty`, `tub_water`→`bath_tub_water`, `sink_empty`→`bath_sink_empty`, `sink_water`→`bath_sink_water`, `toilet_top`→`bath_toilet_top`. Đừng dùng lại kind đã xoá (`bath_tub_duck`, `bath_sink_wood`, `bath_toilet_cream`) vì có thể còn trong save cũ.
- `shared/src/decor.ts` (nhóm `inCategory("bathroom", [...])`, ~dòng 344): chữ ký `decor(kind, label, price, image, width, height, imageHeight, color?)`; `image` là `bathroom/<name>` (đường dẫn dưới `assets/decor/`). width/height = footprint sàn, imageHeight = chiều cao hiển thị (chiều rộng theo tỉ lệ). Gợi ý (≈ ×1.5 kích thước pixel gốc, chỉnh nếu nhìn lệch trong game; `bath_toilet_front` hiện cao 74):
  - `decor("bath_tub_empty", "Bồn tắm", 120, "bathroom/tub_empty", 94, 30, 48, 0xf2f2f2)`
  - `decor("bath_tub_water", "Bồn tắm đầy nước", 130, "bathroom/tub_water", 94, 30, 48, 0x4a90e2)`
  - `decor("bath_sink_empty", "Bồn rửa mặt", 70, "bathroom/sink_empty", 44, 16, 32, 0xf2f2f2)`
  - `decor("bath_sink_water", "Bồn rửa có nước", 80, "bathroom/sink_water", 44, 16, 32, 0x4a90e2)`
  - `decor("bath_toilet_top", "Bồn cầu (nhìn từ trên)", 75, "bathroom/toilet_top", 28, 24, 66, 0xf2f2f2)`
  Tất cả layer object, rotation "none" (một ảnh, không xoay). Build mode tự lấy mọi món `layer === "object"` nên không cần sửa `BuildController`.
- Test (`tests/decor-catalog.spec.ts`, test thuần Node, không cần trình duyệt): đã có `pngSize(file)` (đọc IHDR), `decodePng(file)` trả `{ width, height, alphaAt(x,y) }` (dùng ở test "T33 T2"), `getDecorationDef`, `DECORATION_CATALOG`. Test "bathroom-2 T1" (~dòng 277) đang `toHaveLength(10)` cho nhóm bathroom → phải sửa thành 15, nếu không sẽ fail.
- Docs: `AGENTS.md` dòng 36 liệt kê các tool cắt ảnh trong `client/assets-src/tools/` → thêm `cut_bath_fixtures.py`. README không nhắc phòng tắm (không cần sửa trừ khi có danh sách món).

## Plan
- [x] 1. [vừa] `client/assets-src/tools/cut_bath_fixtures.py` → tạo tool, copy `.agents/attachments/T124/req-1.jpg` vào `client/assets-src/sheets/bath-fixtures-t124.jpg`, chạy tool để ra 5 PNG trong `client/public/assets/decor/bathroom/` (`tub_empty`, `tub_water`, `sink_empty`, `sink_water`, `toilet_top`). Mở từng PNG kiểm tra: góc trong suốt, vòi bồn rửa còn nguyên, nước xanh còn trong bồn.
- [x] 2. [dễ] `shared/src/decor.ts` → nhóm `bathroom`: thêm 5 dòng `decor(...)` như mục Ngữ cảnh, cập nhật comment đầu nhóm (nhắc `cut_bath_fixtures.py`). Chạy `npm run typecheck`.
- [x] 3. [vừa] `tests/decor-catalog.spec.ts` → sửa `toHaveLength(10)` thành 15 trong "bathroom-2 T1"; thêm test T1 bên dưới (đặt gần các test bathroom). Chạy `npx playwright test tests/decor-catalog.spec.ts -g "bathroom"`. Sau đó cập nhật `AGENTS.md` (Codebase Map, dòng tool) và ghi "Docs checked" trong Trạng thái hiện tại.

## Test cases
- [x] T1. 5 món phòng tắm mới có trong catalog với ảnh hợp lệ — kiểm tra kind, nhóm, layer, file ảnh, nền trong suốt — tests/decor-catalog.spec.ts
  - Setup: không cần server/trình duyệt (test thuần Node như "bathroom-2 T1"); không dữ liệu.
  - Steps: 1. với mỗi kind trong `["bath_tub_empty","bath_tub_water","bath_sink_empty","bath_sink_water","bath_toilet_top"]` gọi `getDecorationDef(kind)` · 2. đọc `client/public/${def.image}` bằng `decodePng` · 3. đếm món `category === "bathroom"`.
  - Assert: def tồn tại, `category === "bathroom"`, `layer === "object"`, `rotation ?? "none" === "none"`, price > 0, `image` bắt đầu bằng `assets/decor/bathroom/`; file có width/height > 0, ít nhất một góc ảnh có alpha < 32 và có pixel alpha 255; tổng món bathroom = 15; kind không trùng nhau.

## Trạng thái hiện tại
- Bước 1 xong: tool `client/assets-src/tools/cut_bath_fixtures.py`, ảnh nguồn đã copy vào `client/assets-src/sheets/bath-fixtures-t124.jpg`, 5 PNG ở `client/public/assets/decor/bathroom/` (tub_empty 260x128, tub_water 260x128, sink_empty 128x84, sink_water 128x84, toilet_top 88x176). Đã xem từng PNG: 4 góc trong suốt, vòi bồn rửa và vòi bồn tắm còn nguyên, nước xanh còn trong bồn. `npm run typecheck` pass.
- Bước 1 không có spec nào để chạy (spec là bước 3).
- Bước 2 xong: thêm 5 dòng `decor(...)` `bath_tub_empty`, `bath_tub_water`, `bath_sink_empty`, `bath_sink_water`, `bath_toilet_top` vào nhóm `bathroom` trong `shared/src/decor.ts`, cập nhật comment đầu nhóm. `npm run typecheck` pass. Bước 2 không có spec theo plan.
- Bước 3 xong: `tests/decor-catalog.spec.ts` sửa "bathroom-2 T1" `toHaveLength(10)` → 15; thêm test "bathroom-3 T1" (đặt sau "bathroom-images T1") kiểm 5 kind mới: def, nhóm bathroom, layer object, rotation none, price > 0, image dưới `assets/decor/bathroom/`, PNG có góc trong suốt và pixel đặc, kind không trùng, tổng bathroom = 15. `npx playwright test tests/decor-catalog.spec.ts -g "bathroom"` → 4 passed. `npm run typecheck` pass.
- Bước 3 docs: `AGENTS.md` dòng `client/assets-src/` thêm `cut_bath_fixtures.py` (kèm nguồn và thư mục đích). Docs checked: README không có danh sách món phòng tắm, không cần sửa.
- Selectors: không có (chỉ test thuần Node, không đổi giao diện).
- Lưu ý: test "bathroom-3 T1" chỉ kiểm file PNG và catalog, chưa kiểm hiển thị trong game/build mode (plan không yêu cầu; Verify mode light).

## Test status
- Lần chạy cuối: sau bước 3 `npm run typecheck` (pass) và `npx playwright test tests/decor-catalog.spec.ts -g "bathroom"` (4 passed).
- Kết quả từng test:
  - T1: PASS (test "bathroom-3 T1" trong tests/decor-catalog.spec.ts)
- Fail chi tiết:

## Verify
- T1: PASS (`npx playwright test tests/decor-catalog.spec.ts -g "bathroom"` → 4 passed; `npm run typecheck` pass).
- Ảnh 5 sprite trên nền màu (nền trong suốt, vòi còn nguyên, nước còn trong bồn): `.agents/screenshots/task-124-bath-fixtures.png`. Không mở game để xem in-game (Verify mode light).

VERIFY: PASS
## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
