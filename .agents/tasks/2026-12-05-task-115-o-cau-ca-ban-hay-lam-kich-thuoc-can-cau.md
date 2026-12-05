# Task: T115 Thu nhỏ cần câu ở hồ cá cho vừa nhân vật

APPROVED_BY_MANAGER

Verify mode: light
<!-- none: refactor/đổi chữ/không ảnh hưởng UI · light: mặc định · full: luồng người dùng mới, nhiều người dùng, logic đồng bộ -->

## Mục tiêu
- Cần câu vẽ ở hồ cá nhỏ lại, tỉ lệ hợp với nhân vật (thân nhân vật cao 60 px, cần câu hiện cao ~60 px và dài ~52 px nên trông quá to).
- Dây câu màu vẫn nối đúng từ đầu cần xuống phao, cần vẫn nằm trong tay nhân vật.

## Ý tưởng
- Chỉ đổi hằng số `ROD_SCALE` trong `PondView.ts` từ 0.4 xuống khoảng 0.25 (cần ~38x42 px, thấp hơn đầu nhân vật). Điểm nắm tay và điểm nối dây đều đã tính theo `ROD_SCALE` nên tự theo.
- Không đổi ảnh `rod.png`, không đổi server/shared.

## Quyết định đã chốt
-

## Ngữ cảnh
- `client/src/scenes/PondView.ts` dòng ~58-66: `ROD_TEXTURE = "rod"`, `ROD_HANDLE = {x:130,y:150}` (px trong rod.png, là origin), `ROD_LINE_ANCHOR = {x:1,y:139}`, `ROD_SCALE = 0.4` (ảnh gốc 151x169).
- Dùng ở `drawLines` (~dòng 390-408): `rod.setScale(ROD_SCALE)`, và đầu dây = `pos.x + (ROD_LINE_ANCHOR.x - ROD_HANDLE.x) * ROD_SCALE`, tương tự y. Không hard-code scale chỗ nào khác.
- Nhân vật cao `CHARACTER_BODY_PX = 60` (`client/src/scenes/characterArt.ts`).
- Test hiện có `tests/fishing.spec.ts` "T5: rod sprite shows while the hook is out" (dòng 483) đã kiểm tra cần hiện/ẩn qua `window.__GAME__.pondRod()`; chạy lại làm hồi quy, không cần viết test mới.

## Plan
- [x] 1. [dễ] `client/src/scenes/PondView.ts` → hằng số `ROD_SCALE`: đổi 0.4 thành 0.25 và sửa comment cho đúng ("sprite ~38x42 px, nhỏ hơn thân nhân vật 60 px"). Chạy `npm run typecheck` và `npx playwright test tests/fishing.spec.ts -g "T5: rod sprite"`.

## Test cases
- [x] T1. Hồi quy cần câu — cần vẫn hiện khi phao ở dưới nước và biến mất khi thu dây sau khi đổi kích thước — tests/fishing.spec.ts (spec có sẵn "T5: rod sprite shows while the hook is out", không viết mới)
  - Setup: như spec hiện có.
  - Steps: chạy lại spec có sẵn.
  - Assert: pass như cũ.

## Trạng thái hiện tại
- Bước 1 xong: `ROD_SCALE` 0.4 → 0.25 trong `client/src/scenes/PondView.ts`, sửa comment. `npm run typecheck` pass.
- Docs checked: no change needed (chỉ đổi hằng số hiển thị, không đổi hành vi/control/protocol).
- Kích thước cần đã được xem trực quan qua ảnh chụp hồ cá (đạt).

## Test status
- Lần chạy cuối: `npx playwright test tests/fishing.spec.ts -g "T5: rod sprite"` (bước 1)
- Kết quả từng test:
  - T1: PASS (spec có sẵn "T5: rod sprite shows while the hook is out", tests/fishing.spec.ts:483)
- Fail chi tiết: (không có)

## Verify
- T1 PASS: `npx playwright test tests/fishing.spec.ts -g "T5: rod sprite"` pass; `npm run typecheck` pass.
- Visual PASS: chụp hồ cá khi phao ở dưới nước (spec tạm, đã xóa): cần nhỏ hơn thân nhân vật, nằm trong tay, dây màu nối từ đầu cần xuống phao. Ảnh: `.agents/screenshots/task-115-rod-small.png`.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
