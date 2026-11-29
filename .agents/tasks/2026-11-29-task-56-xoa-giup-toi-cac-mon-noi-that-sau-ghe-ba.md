# Task: T56 — Xóa 9 món nội thất được liệt kê

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Bỏ đúng 9 món khỏi cả Trang trí và Xây dựng để không còn mua hoặc đặt mới; giữ các món khác, kể cả Tủ ngăn kéo gỗ.
- Gỡ ảnh riêng và mục cắt ảnh tương ứng để các ảnh đã bỏ không được tạo lại.

## Ý tưởng
- Gỡ các món khỏi danh mục chung để cả hai bảng trong game cập nhật cùng lúc.
- Dọn ảnh của đúng 9 món và kiểm tra các món tương tự vẫn còn.

## Quyết định đã chốt
-

## Ngữ cảnh
- `shared/src/decor.ts` → `DECORATION_CATALOG`, `getDecorationDef(kind)`. `shared/src/world.ts` tạo `BUILD_TILES` từ các món `layer === "object"`, với kind `decor_<kind>`; không cần sửa bảng Xây dựng riêng.
- PNG chính xác theo kind, dưới `client/public/assets/decor/`: `furniture/{armchair_cream,dining_chair_blue,sofa_blue,armchair_black,cabinet_low_white,lamp_shade_white}.png` và `bedroom/{dresser,bed_blue_lamp,nightstand_green_lamp}.png`. `dresser` là Tủ ngăn kéo; `dresser_farm` là Tủ ngăn kéo gỗ và phải giữ.
- `server/src/persistence/ShopStore.ts`: `parseShopSave` lọc nội thất qua `getDecorationDef`; `parseTiles` lọc ô sân qua `getBuildTile`. Đây là hành vi sẵn có khi gỡ loại nội thất khỏi danh mục.
- Kiểm tra giao diện theo `only-4-views T3` trong `tests/decor-catalog.spec.ts`: `joinAsHost(page, uniqueUser())` vào sân mặc định; `#decorate-btn` mở `#decor-panel` (mở các `details.decor-section`), `#build-btn` mở `#build-panel`; đọc nhãn chính xác ở `.decor-item .name` và `.build-item .name` trong panel tương ứng.

## Plan
- [x] 1. [khó] `shared/src/decor.ts` → `DECORATION_CATALOG`: bỏ 9 kind nêu trên và chỉnh comment liệt kê nguồn nếu không còn đúng. Xóa đúng 9 PNG tương ứng; dưới `client/assets-src/tools/`, bỏ riêng các mục xuất ảnh: `cut_furniture.py` (`armchair_cream`, `lamp_shade_white`), `cut_bedroom.py` (`dining_chair_blue`, `sofa_blue`, `cabinet_low_white`, `dresser`, `bed_blue_lamp`, `nightstand_green_lamp`), `cut_seating.py` (`armchair_black`). Giữ ảnh nguồn dùng chung. Đối chiếu `README.md` và `AGENTS.md`, ghi kết quả kiểm tra tài liệu vào trạng thái. Chạy `npm run typecheck`.
- [x] 2. [vừa] `tests/decor-catalog.spec.ts` → bỏ những kind đã gỡ khỏi `NEW_FURNITURE`, `T32_ITEMS`, `T33_ITEMS` và cập nhật các tên test liên quan; giữ assertions về các món còn lại. Thêm test `T56 T1` như bên dưới. Chạy `npm run typecheck` và `npx playwright test tests/decor-catalog.spec.ts`.

## Test cases
- [x] T1. T56 T1: Gỡ đúng 9 món — không còn loại nội thất trong cả hai danh mục, ảnh riêng đã gỡ, các món đối chứng còn — tests/decor-catalog.spec.ts
  - Setup: Test Node trong Playwright; dùng `getDecorationDef`, `getBuildTile` từ `@boba/shared` và `existsSync` có sẵn; không cần người dùng, tiền hoặc phiên trình duyệt.
  - Steps: Duyệt 9 cặp kind/đường dẫn PNG ở Ngữ cảnh; tra `getDecorationDef(kind)`, `getBuildTile("decor_" + kind)` và kiểm tra file. Tra tương tự với `dresser_farm` và `lamp_arc_brass` (lấy đường dẫn ảnh từ `def.image`).
  - Assert: Cả hai lookup trả `undefined` và PNG không tồn tại cho từng món bị gỡ; cả hai lookup có kết quả và PNG tồn tại cho hai món đối chứng.

## Trạng thái hiện tại
- Bước 1 xong (commit 7ff3ad2): `shared/src/decor.ts` bỏ đúng 9 kind (armchair_cream, dining_chair_blue, sofa_blue, armchair_black, cabinet_low_white, lamp_shade_white, dresser, bed_blue_lamp, nightstand_green_lamp) khỏi `DECORATION_CATALOG`; comment nguồn chỉnh lại cho khớp phần còn (living room, T33, bỏ comment cut_furniture/req-2/bedroom-4 đã treo). `git rm` đúng 9 PNG (`furniture/` 6 món, `bedroom/` 3 món); `dresser_farm` + `lamp_arc_brass` còn nguyên trên đĩa. Tools: `cut_furniture.py` còn 3 tuple (docstring 4→3), `cut_seating.py` còn 8 (9→8), `cut_bedroom.py` bỏ 6 item + 2 mệnh đề stale trong docstring; scene `bedroom-4` bị bỏ hẳn vì cả 2 item của nó nằm trong số 9 (hệ quả trực tiếp của "bỏ các mục xuất ảnh", ngoài chữ "bỏ riêng" của plan); ảnh nguồn `sheets/*-original.png` và các sheet dùng chung giữ nguyên. BUILD_TILES tự cập nhật theo catalog, không phải sửa `world.ts`. `npm run typecheck` PASS (server + client). Docs checked: README.md không liệt kê món nội thất; AGENTS.md chỉ mô tả `cut_seating.py`/`cut_farm.py` theo đúng hiện trạng còn lại — no change needed.
- Bước 2 xong: `tests/decor-catalog.spec.ts` bỏ các kind đã gỡ khỏi `NEW_FURNITURE` (còn `lamp_arc_brass`, `globe`), `T32_ITEMS` (còn 13 item: bỏ sofa_blue, armchair_black, dining_chair_blue) và `T33_ITEMS` (còn 21 item: bỏ cabinet_low_white); cập nhật tên test T3/T32 T1/T33 T1 theo số còn lại. Thêm test `T56 T1` (Node, không cần browser): duyệt 9 cặp kind/PNG, khẳng định `getDecorationDef` và `getBuildTile("decor_<kind>")` trả `undefined` và file không tồn tại; đối chứng `dresser_farm` + `lamp_arc_brass` vẫn có cả hai lookup và PNG trong `client/public/<def.image>`. `npm run typecheck` PASS; `npx playwright test tests/decor-catalog.spec.ts` PASS 20/20.
- Lưu ý: Khi nạp lại tiệm, game lọc các món đã gỡ khỏi đồ đặt trong nhà và ô xây ngoài sân theo cơ chế đọc save hiện tại; không tự hoàn tiền.
- Lưu ý: Bước này chỉ sửa test, không đổi giao diện nên không cần dòng Selectors; T56 T1 là test Node thuần, không dùng selector.

## Test status
- Lần chạy cuối: bước 2 — `npm run typecheck` PASS; `npx playwright test tests/decor-catalog.spec.ts` PASS 20/20 (6.6s)
- Kết quả từng test:
  - T1: PASS (T56 T1)
- Fail chi tiết:

## Verify
- Full e2e suite: 99/99 PASS; `npm run typecheck` PASS.
- T1 (T56 T1): PASS — 9 món không còn trong cả hai danh mục, PNG đã xóa, `dresser_farm` + `lamp_arc_brass` còn.
- Giao diện: bảng Trang trí mở bình thường, danh mục tải đúng; ảnh `.agents/screenshots/task-56-decor-catalog.png` (canvas chưa vẽ xong lúc chụp, chỉ thấy bảng). Đối chiếu nhãn từng món do spec phủ.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
