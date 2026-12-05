# Task: T107 — giãn khoảng cách các nút "Đất & chậu" trong cửa hàng vườn

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Các nút Mua Ô / Chậu dùng chung / Nâng chậu trong mục "Đất & chậu" (tab Cửa hàng của `FarmPanel`) không còn dính sát nhau, có khoảng cách dọc rõ ràng.

## Ý tưởng
- Nguyên nhân: ba nút `.btn.small` là con trực tiếp của `.farm-section`, bị `.farm-section .btn { width: 100% }` kéo full chiều ngang nhưng không có margin dọc.
- Chỉ sửa CSS: thêm khoảng cách giữa các nút liền kề trong `.farm-section`, không đổi DOM, id hay logic.

## Quyết định đã chốt
-

## Ngữ cảnh
- `client/src/ui/FarmPanel.ts` (constructor, quanh dòng 200-218): `land` = `div.farm-section` chứa lần lượt `#farm-buy-plot`, `#farm-buy-pot` (có thumbnail, class `farm-buy-pot`), `#farm-upgrade`. Không cần sửa file này.
- `client/src/style.css` dòng ~896-910: `.farm-section { margin-top: 10px }`, `.farm-section .btn { width: 100% }`. `.farm-buy-pot` là `display:flex`, hai nút còn lại là inline-block, nên không có khoảng cách dọc.
- Các `.btn` trong `.farm-row` (hạt giống) đã có `gap`/`margin-bottom: 6px`: không đụng vào.
- Gợi ý sửa (chỉ nút liền kề trực tiếp trong section):
```css
.farm-section > .btn {
  display: block;
}
.farm-section > .btn + .btn {
  margin-top: 8px;
}
```
  (`.farm-buy-pot` đặt `display:flex` sau đó nên cần giữ flex: viết rule `display: block` trước `.farm-buy-pot`, hoặc đặt `.farm-section > .btn:not(.farm-buy-pot)`; chỉ cần margin là đủ nếu đã bỏ `display:block`.)
- Test: id nút `#farm-buy-plot`, `#farm-buy-pot`, `#farm-upgrade`; tab Cửa hàng nút `.farm-tab[data-tab="shop"]`; panel hiện khi người chơi ở khu `farm` (xem `tests/farm.spec.ts`).

## Plan
- [x] 1. [dễ] `client/src/style.css` → khối `.farm-section`: thêm rule giãn cách 8px giữa các `.btn` liền kề trực tiếp trong `.farm-section` (giữ `.farm-buy-pot` là flex, không đổi nút trong `.farm-row`); chạy `npm run typecheck`.

## Test cases
- Không viết spec mới: thay đổi chỉ là khoảng cách CSS, kiểm tra bằng ảnh chụp ở bước Verify (tab Cửa hàng, ba nút có khe hở rõ giữa nhau).

## Trạng thái hiện tại
- Bước 1 xong: thêm `.farm-section > .btn + .btn { margin-top: 8px; }` trong `client/src/style.css` (không đổi DOM; dùng margin thay vì `display:block`, nên `.farm-buy-pot` giữ nguyên flex). `npm run typecheck` PASS.
- Không có Selectors mới (chỉ CSS).
- Lưu ý: chưa kiểm tra hình ảnh trong trình duyệt; khoảng cách sẽ được xác nhận ở bước Verify (ảnh tab Cửa hàng).

## Test status
- Lần chạy cuối: `npm run typecheck` (bước 1) PASS
- Kết quả từng test:
  - Không có test case e2e (chỉ typecheck + ảnh Verify)
- Fail chi tiết:

## Verify
- Tab Cửa hàng, 3 nút Đất & chậu: khoảng cách đo được 8px giữa các nút liền kề (Mua Ô → Mua chậu → Nâng chậu), `.farm-buy-pot` vẫn flex: PASS. Ảnh: `.agents/screenshots/task-107-farm-shop-buttons.png`
- `npm run typecheck`: PASS (bước 1)

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
