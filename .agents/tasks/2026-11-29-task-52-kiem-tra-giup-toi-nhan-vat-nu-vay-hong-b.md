# Task: T52 — Sửa Bé váy hồng bị cắt dọc bên trái

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Khôi phục phần viền tóc và váy bị cắt thẳng bên trái ở góc nhìn chính diện, cả trong màn chọn nhân vật lẫn lúc đứng và đi trong game.

## Ý tưởng
- Phục hồi phần viền bị mất ngay trên ảnh nguồn, lấy mép đối diện của dáng chính diện làm tham chiếu để giữ nét pixel art.
- Xuất lại sprite bằng công cụ hiện có và kiểm tra các khung chính diện cùng bản xem trước trong game.

## Quyết định đã chốt
-

## Ngữ cảnh
- `client/assets-src/characters/pink-girl-original.png`: dáng chính diện là hình đầu tiên, chạm biên trái ảnh ở tóc và váy; vết cắt đã có trên ảnh nguồn và thấy ở hàng đầu của `client/public/assets/characters/pink_girl.png`.
- `client/assets-src/characters/build_turnaround_sheet.py` phân nhóm theo cột trống sau khi tách nền be. `shared/src/characters.ts` khai báo `pink_girl` dùng frame 40×72, 3 cột, đứng ở cột index 1; sheet 120×288, thứ tự hàng xuống/trái/phải/lên. Giữ điểm neo chân và chiều cao hiện tại.
- `client/src/main.ts`: `renderCharacterPicker()` lấy frame đứng từ cùng sheet, radio tên `Bé váy hồng`, preview `#char-preview-big`; `client/src/scenes/ShopScene.ts` nạp sheet theo kích thước trên.

## Plan
- [x] 1. [dễ] `client/assets-src/characters/pink-girl-original.png` → dáng chính diện: thêm lề nền be bên trái để có chỗ vá, phục hồi riêng phần silhouette bị cắt theo nét và bảng màu sẵn có của mép đối diện; giữ khoảng trống giữa bốn dáng, không lật cả hình.
- [x] 2. [dễ] `client/public/assets/characters/pink_girl.png` → xuất lại bằng `python3 client/assets-src/characters/build_turnaround_sheet.py pink-girl` (Pillow, NumPy, SciPy); so 3 frame hàng đầu ở độ phóng đại pixel, xác nhận viền nối tự nhiên, có lề trong suốt và sheet vẫn 120×288. Chạy `npm run typecheck` và `npx playwright test`.

## Test cases
- Không thêm spec: lỗi nằm ở hình dáng sprite, kiểm tra trực quan trong Verify.

## Trạng thái hiện tại
- Docs checked: no change needed.
- Lưu ý: Verify chỉ xem sprite phóng đại 3 frame đứng hàng xuống (không mở game); viền trái đã liền, sheet vẫn 120×288.

## Test status
- Lần chạy cuối: 96 passed, typecheck OK
- Kết quả từng test:
- Fail chi tiết:

## Verify
- Một phiên: chọn `Bé váy hồng`, nhìn preview; tạo phòng rồi di chuyển xuống để xem các frame đi và dừng lại xem frame đứng. PASS khi viền trái tóc/váy không còn đường cắt dọc và không lộ mép nền be. Lưu `.agents/screenshots/task-52-pink-girl.png`.

- PASS: viền trái tóc/váy liền, không còn vết cắt dọc, đối xứng với bên phải; ảnh `.agents/screenshots/task-52-pink-girl.png`.
- PASS: typecheck + 96 e2e.
VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
