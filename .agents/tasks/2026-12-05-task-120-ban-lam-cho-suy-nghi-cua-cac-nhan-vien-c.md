# Task: Thu nhỏ bong bóng suy nghĩ của nhân viên (quán trà sữa và nhà hàng)

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Bong bóng suy nghĩ của nhân viên quán trà sữa và đầu bếp nhà hàng nhỏ hơn, cân đối với kích thước nhân vật (cao 60 px).
- Nội dung trong bong bóng (ly, nguyên liệu, chữ "Bàn"/"Giao", emoji máy) vẫn rõ và nằm gọn trong đám mây.

## Ý tưởng
- Cả hai NPC dùng chung `StaffView`, nên chỉ cần một hằng `BUBBLE_SCALE` (khoảng 0.6) áp lên container `bubble`.
- Thu nhỏ quanh điểm đỉnh đầu, để bong bóng vẫn nằm ngay trên đầu nhân vật thay vì trôi lên cao.
- Thêm `bubbleScale` vào `StaffRenderInfo` để test đọc được.

## Quyết định đã chốt
-

## Ngữ cảnh
- Chỉ sửa `client/src/scenes/StaffView.ts`. Một class cho cả hai NPC (`mode` "tea" | "chef"). Nội dung bong bóng được vẽ trong toạ độ cục bộ có gốc ở chân nhân vật. Đám mây `BUBBLE_W` 84 x `BUBBLE_H` 54, tâm ở `BUBBLE_CENTER_Y = HEAD_Y - 96`.
- `update()` cuối hàm đặt `this.bubble.setPosition(c.x, c.y)`. Container Phaser scale quanh gốc (0,0) của nó. Để giữ điểm đầu `(0, HEAD_Y)` đứng yên khi scale `s`, đặt vị trí `(c.x, c.y + HEAD_Y * (1 - s))`. `HEAD_Y` âm nên bong bóng dịch xuống một chút.
- Gọi `this.bubble.setScale(BUBBLE_SCALE)` (sau khi tạo container, cạnh `setDepth`). `HEAD_Y` đã được import từ `./characterArt`.
- Thêm `bubbleScale: number` vào interface `StaffRenderInfo` và `renderInfo()` (`this.bubble.scaleX`). Interface này được dùng ở `client/src/testHook.ts` (`window.__GAME__.staffRender()` / `chefRender()`); các interface `RenderInfo` khai báo lại trong `tests/staff.spec.ts` và `tests/chef.spec.ts` chỉ có `bubbleVisible` / `bubbleWant` nên thêm field là an toàn.
- Sự thật để test: `tests/staff.spec.ts` T2 và `tests/chef.spec.ts` T2 đã có luồng chờ `bubbleVisible === true`. Cứ mở rộng assertion ở đó, đừng viết spec mới.

## Plan
- [x] 1. [dễ] `client/src/scenes/StaffView.ts` → hằng `BUBBLE_SCALE = 0.6`; trong constructor `this.bubble.setScale(BUBBLE_SCALE)`; trong `update()` đặt vị trí bong bóng `(c.x, c.y + HEAD_Y * (1 - BUBBLE_SCALE))`; thêm `bubbleScale` vào `StaffRenderInfo` và `renderInfo()`. Chạy `npm run typecheck`.
- [x] 2. [vừa] `tests/staff.spec.ts` và `tests/chef.spec.ts` → trong T2 của mỗi file, sau khi bong bóng hiện, thêm assertion `bubbleScale` < 1 và > 0 (khai báo thêm `bubbleScale: number` trong interface RenderInfo của file). Chạy `npx playwright test tests/staff.spec.ts -g "T2"` rồi `npx playwright test tests/chef.spec.ts -g "T2"`.

## Test cases
- [x] T1. Bong bóng nhỏ hơn mặc định — cả hai NPC dùng bong bóng đã thu nhỏ — tests/staff.spec.ts, tests/chef.spec.ts
  - Setup: dùng đúng setup sẵn có của T2 trong từng file (một người chơi, user duy nhất, ca làm đang chạy).
  - Steps: 1. chờ `__GAME__.staffRender()?.bubbleVisible === true` (chef: `chefRender()`) · 2. đọc render info.
  - Assert: `bubbleScale` lớn hơn 0 và nhỏ hơn 1 (ví dụ 0.6); các assertion cũ của T2 vẫn đúng.

## Trạng thái hiện tại
- Bước 1 xong: `BUBBLE_SCALE = 0.6` trong `StaffView.ts`, bong bóng neo theo đỉnh đầu, `bubbleScale` có trong `renderInfo()`. `npm run typecheck` PASS. Không có spec nào được chạy ở bước này (plan không nêu).
- Bước 2 xong: thêm `bubbleScale: number` vào `RenderInfo` và assertion `0 < bubbleScale < 1` trong T2 của `tests/staff.spec.ts` và `tests/chef.spec.ts` (không viết spec mới). `npx playwright test tests/staff.spec.ts -g "T2"` PASS; `npx playwright test tests/chef.spec.ts -g "T2"` PASS.
- Selectors: không có selector mới (bước chỉ thêm assertion).
- Lưu ý: bước 1 chưa kiểm tra hình ảnh trên trình duyệt; kích thước và vị trí bong bóng cần xem lại khi Verify.
- Lưu ý: T1 không có spec riêng; assertion của T1 nằm trong T2 của hai file (theo ghi chú "đừng viết spec mới"), nên tên test trong Playwright vẫn là T2.

## Test status
- Lần chạy cuối: bước 2 chạy `npm run typecheck` (PASS), `npx playwright test tests/staff.spec.ts -g "T2"` (PASS), `npx playwright test tests/chef.spec.ts -g "T2"` (PASS)
- Kết quả từng test:
  - T1: PASS (assertion `bubbleScale` nằm trong staff T2 và chef T2)
- Fail chi tiết:

## Verify
- T1 (bubbleScale 0 < s < 1 ở staff và chef): PASS (`npx playwright test tests/staff.spec.ts tests/chef.spec.ts -g "T2"`, 2 passed; `npm run typecheck` PASS).
- Giao diện quán trà sữa: PASS. Bong bóng (ly) nhỏ, nằm ngay trên đầu nhân viên, cân đối với nhân vật, nội dung rõ. `staffRender()` trả `bubbleScale: 0.6`. Ảnh: `.agents/screenshots/task-120-staff-bubble.png`.
- Bong bóng đầu bếp nhà hàng dùng chung `StaffView` nên chỉ kiểm bằng spec, không chụp riêng.
- Docs checked: no change needed.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
