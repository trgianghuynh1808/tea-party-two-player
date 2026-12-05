# Task: Bỏ chữ "Nhân viên", hạ bong bóng suy nghĩ xuống gần đầu

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Bỏ dòng chữ tên "Nhân viên" phía trên đầu cả hai NPC (nhân viên quán trà sữa và đầu bếp nhà hàng).
- Hạ bong bóng suy nghĩ xuống sát đầu nhân vật hơn (hiện cách đầu khoảng 30 px sau khi thu nhỏ).

## Ý tưởng
- Cả hai NPC dùng chung một class `StaffView` (mode "tea" | "chef"), nên chỉ sửa một file, một chỗ.
- Xoá text tên khỏi container; giảm `BUBBLE_CENTER_Y` để đuôi bong bóng (hai chấm tròn) chỉ cách đỉnh đầu khoảng 10 px.
- Thêm trường `bubbleTailGap` vào `renderInfo()` để test đo được khoảng cách này.

## Quyết định đã chốt
-

## Ngữ cảnh
- Chỉ sửa `client/src/scenes/StaffView.ts`. Không có chỗ nào khác vẽ chữ "Nhân viên" cho hai NPC (tên đến từ `STAFF_CHARACTER.name` / `CHEF_CHARACTER.name` trong `shared/src/characters.ts`, cả hai là "Nhân viên"; để nguyên, tên còn dùng chỗ khác).
- Trong constructor: biến cục bộ `name = scene.add.text(0, HEAD_Y - 8, character.name, ...)` được đưa vào `scene.add.container(..., [shadow, this.sprite, name, this.heldCup])`. Xoá cả text lẫn phần tử `name` trong mảng. Nếu `this.character` chỉ còn dùng cho sprite thì giữ nguyên.
- Hằng số: `BUBBLE_CENTER_Y = HEAD_Y - 96`, `BUBBLE_SCALE = 0.6`, `BUBBLE_H = 54`. Đuôi bong bóng: chấm nhỏ nhất ở `BUBBLE_CENTER_Y + BUBBLE_H/2 + 16`, bán kính 3, tức đáy đuôi (toạ độ cục bộ bubble) = `BUBBLE_CENTER_Y + BUBBLE_H/2 + 19`. Hằng số này nên tách ra `BUBBLE_TAIL_BOTTOM`.
- `update()` đặt `bubble.setPosition(c.x, c.y + HEAD_Y * (1 - BUBBLE_SCALE))`, nên đáy đuôi cách đỉnh đầu (c.y + HEAD_Y) đúng `BUBBLE_SCALE * (HEAD_Y - (BUBBLE_TAIL_BOTTOM))`. Với 96 hiện tại: 0.6 * 50 = 30 px. Đặt `BUBBLE_CENTER_Y = HEAD_Y - 66` cho khoảng ~12 px.
- `renderInfo(): StaffRenderInfo` thêm field `bubbleTailGap: number` = `(this.container.y + HEAD_Y) - (this.bubble.y + this.bubble.scaleY * BUBBLE_TAIL_BOTTOM)` (px phía trên đỉnh đầu; chỉ có ý nghĩa khi bong bóng đang hiện). Cập nhật interface `StaffRenderInfo`. Test spec tự khai báo type riêng (xem `tests/staff.spec.ts` dòng 10-12), nên thêm `bubbleTailGap: number` vào đó.
- Test facts: `window.__GAME__.staffRender()` / `chefRender()` trả `StaffRenderInfo | null`. Tests hiện có: `tests/staff.spec.ts` "T2: staff is present and shows a thought bubble" và `tests/chef.spec.ts` "T2: chef is present from the start and shows a thought bubble"; hai test này đã chờ `bubbleVisible === true` rồi đọc `render`, chỉ cần thêm assert vào đó.

## Plan
- [x] 1. [dễ] `client/src/scenes/StaffView.ts` → constructor, hằng số, `renderInfo`: xoá text tên "Nhân viên" (và phần tử `name` trong container), đặt `BUBBLE_CENTER_Y = HEAD_Y - 66`, thêm hằng `BUBBLE_TAIL_BOTTOM = BUBBLE_CENTER_Y + BUBBLE_H / 2 + 19`, thêm `bubbleTailGap` vào `StaffRenderInfo` và `renderInfo()`. Chạy `npm run typecheck`.
- [x] 2. [vừa] `tests/staff.spec.ts` và `tests/chef.spec.ts` → thêm `bubbleTailGap: number` vào type `RenderInfo` cục bộ và assert vào test T2 hiện có của mỗi file (xem Test cases). Chạy `npx playwright test tests/staff.spec.ts -g "T2"` rồi `npx playwright test tests/chef.spec.ts -g "T2"`.
- [x] 3. [dễ] `README.md` / `AGENTS.md`: kiểm tra có đoạn nào nhắc tên/nhãn trên đầu nhân viên hoặc khoảng cách bong bóng không; nếu không thì ghi "Docs checked: no change needed" vào Trạng thái hiện tại.

## Test cases
- [x] T1. Bong bóng nhân viên quán trà sát đầu — `staffRender().bubbleTailGap` nằm trong [0, 16] px — tests/staff.spec.ts
  - Setup: dùng sẵn setup của test "T2: staff is present and shows a thought bubble" (không đổi).
  - Steps: sau khi `waitForFunction(... staffRender()?.bubbleVisible === true)`, đọc `staffRender()`.
  - Assert: `bubbleTailGap` >= 0 và <= 16 (trước khi sửa là ~30).
- [x] T2. Bong bóng đầu bếp sát đầu — như T1 với `chefRender()` — tests/chef.spec.ts
  - Setup: dùng sẵn setup của test "T2: chef is present from the start and shows a thought bubble".
  - Steps: sau khi `chefRender()?.bubbleVisible === true`, đọc `chefRender()`.
  - Assert: `bubbleTailGap` >= 0 và <= 16.

## Trạng thái hiện tại
- Bước 1 xong: đã xoá text tên khỏi container, `BUBBLE_CENTER_Y = HEAD_Y - 66`, thêm `BUBBLE_TAIL_BOTTOM` và `bubbleTailGap` trong `renderInfo()`. `npm run typecheck` pass (không chạy Playwright, bước 1 không nêu spec).
- Bước 2 xong: thêm `bubbleTailGap: number` vào type `StaffRender` (tests/staff.spec.ts) và `ChefRender` (tests/chef.spec.ts); thêm assert `bubbleTailGap` in [0, 16] vào cuối test T2 của mỗi file. `npm run typecheck` pass; `npx playwright test tests/staff.spec.ts -g "T2"` pass; `npx playwright test tests/chef.spec.ts -g "T2"` pass.
- Selectors: không có (bước này chỉ sửa test, không đổi giao diện).
- Bước 3 xong: Docs checked: no change needed. README.md (mục gameplay "Nhân viên" / "Nhân viên nhà hàng") và AGENTS.md (`StaffView`) không nhắc nhãn tên phía trên đầu hay khoảng cách bong bóng; `npm run typecheck` pass. Không có spec nào được nêu cho bước này nên không chạy Playwright.
- Lưu ý: (đã xem trên màn hình, chấp nhận được) với `BUBBLE_CENTER_Y = HEAD_Y - 66`, bong bóng (đáy mây và hai chấm đuôi) đè lên phần trên của cốc cầm trên tay (cốc ở `HEAD_Y - 18`). Plan không yêu cầu xử lý; cần người duyệt xem trên màn hình có chấp nhận được không.
- Lưu ý: test case T1/T2 trong mục "Test cases" được hiện thực bằng assert thêm vào test T2 có sẵn của mỗi file (không viết test mới), nên tên test trong Playwright vẫn là "T2: ...".

## Test status
- Lần chạy cuối: bước 2 (`npx playwright test tests/staff.spec.ts -g "T2"`, `npx playwright test tests/chef.spec.ts -g "T2"`); bước 3 chỉ chạy `npm run typecheck` (pass, không có spec)
- Kết quả từng test:
  - T1 (staff, assert trong "T2: staff is present and shows a thought bubble"): PASS
  - T2 (chef, assert trong "T2: chef is present from the start and shows a thought bubble"): PASS
- Fail chi tiết:

## Verify
- `npm run typecheck`: PASS.
- T1 (staff `bubbleTailGap` 12 px, trong [0, 16]): PASS (`npx playwright test tests/staff.spec.ts -g "T2"`).
- T2 (chef `bubbleTailGap` trong [0, 16]): PASS (`npx playwright test tests/chef.spec.ts -g "T2"`).
- Nhìn bằng mắt: chữ "Nhân viên" đã biến mất, bong bóng nằm sát đầu nhân viên; ảnh `.agents/screenshots/task-121-staff-bubble.png`. Bong bóng chồng nhẹ lên phần trên cốc cầm tay (chấp nhận được, ngắn gọn).

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
