# Task: T122 Bong bóng suy nghĩ của nhân viên dời sang bên phải

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Bong bóng suy nghĩ của nhân viên quán trà và đầu bếp không nằm phía trên đầu nữa mà dời sang bên phải nhân vật, không che món đang cầm.
- Không còn chữ "Nhân viên" hiện trên đầu NPC (đã có sẵn từ T121, chỉ cần giữ nguyên).

## Ý tưởng
- Trong `StaffView.update`, đặt bong bóng lệch ngang sang phải đầu nhân vật (cách tâm ~44 px) thay vì ngay trên đầu, ngang tầm đầu để cái ly cầm trên đầu không bị che.
- Đuôi bong bóng (2 chấm tròn) chuyển sang góc trái dưới, chỉ về phía nhân vật; nếu bong bóng tràn mép phải của khung nhìn thì lật sang bên trái.
- Đổi `renderInfo` (bỏ `bubbleTailGap`, thêm `bubbleDx`/`bubbleDy`) và cập nhật 2 spec cũ.

## Quyết định đã chốt
-

## Ngữ cảnh
- Chữ "Nhân viên" trên đầu NPC đã bị xoá ở T121 (commit 2d1c7a6): `StaffView` hiện không tạo text tên nào. Chỉ giữ nguyên, không cần làm gì thêm. (Chữ "Nhân viên" trong toast giao món `ShopScene.ts` và panel nông trại là chuyện khác, không đụng.)
- File chính: `client/src/scenes/StaffView.ts` (một class cho cả NPC trà "tea" và đầu bếp "chef").
  - Ly đang cầm: `this.heldCup = new CupView(scene, 0, HEAD_Y - 18, HELD_CUP_HEIGHT)` (26 px cao, rộng ~21 px) nằm ngay trên đầu, trong `this.container`.
  - Bong bóng: `this.bubble` là container riêng (depth 9000), scale `BUBBLE_SCALE = 0.6`, mây vẽ bằng `cloud` graphics với tâm `BUBBLE_CENTER_Y = HEAD_Y - 66` (local), `BUBBLE_W = 84`, `BUBBLE_H = 54`; 2 chấm đuôi vẽ ở x = -4 / -1 dưới đáy mây. Nội dung (cup/image/emoji/text) đều đặt tại `y = BUBBLE_CENTER_Y`.
  - Vị trí hiện tại trong `update()`: `this.bubble.setPosition(c.x, c.y + HEAD_Y * (1 - BUBBLE_SCALE))` (container scale quanh gốc của nó nên phải bù). Với scale 0.6, điểm local (lx, ly) hiện ở màn hình `(bubble.x + 0.6*lx, bubble.y + 0.6*ly)`.
  - `renderInfo()` trả `StaffRenderInfo` có `bubbleTailGap` và `BUBBLE_TAIL_BOTTOM`; hằng này chỉ phục vụ chỉ số đó.
  - Hằng số `HEAD_Y`, `FEET_Y`, `CHARACTER_BODY_PX = 60` ở `client/src/scenes/characterArt.ts` (`HEAD_Y = FEET_Y - 60`, y local tính từ gốc container; nhân vật rộng ~40 px).
- Cách làm gợi ý: dựng mây + đuôi quanh gốc local (0, 0) (tâm mây ở `y = 0`, đuôi hướng xuống-trái), đổi `BUBBLE_CENTER_Y` thành 0 (mọi nội dung đã dùng `BUBBLE_CENTER_Y` nên đi theo). Trong `update()` đặt `bubble.x = c.x + side * BUBBLE_OFFSET_X`, `bubble.y = c.y + HEAD_Y + BUBBLE_OFFSET_Y`, vì tâm local là 0 nên không còn phải bù `(1 - BUBBLE_SCALE)`. `BUBBLE_OFFSET_X = 44` (nửa rộng bong bóng sau scale = 25, nửa ly = ~11 → cách ly > 8 px), `BUBBLE_OFFSET_Y = 4` (ngang tầm đầu). `side = 1` (phải); nếu `c.x + 44 + 25 > this.scene.cameras.main.worldView.right - 4` thì `side = -1` và `bubble.scaleX` âm không dùng được vì chữ bị lật: thay vào đó chỉ đổi chiều đuôi bằng cách vẽ sẵn 2 bộ chấm (trái/phải) và bật một bộ theo `side`.
- Test facts: `window.__GAME__.staffRender()` / `chefRender()` trả `StaffRenderInfo`; cần đổi sang `bubbleDx = bubble.x - container.x` và `bubbleDy = bubble.y - (container.y + HEAD_Y)`. Spec hiện có: `tests/staff.spec.ts` T2 và `tests/chef.spec.ts` T2 (dòng ~130, cuối test) đang khai báo type `bubbleTailGap` và assert `bubbleTailGap` trong [0, 16]; chúng dùng `joinAsHost`, `startShift(page, "shop")` rồi đợi `bubbleVisible === true`. Playwright không import được module TS của server/client, nên type `StaffRender` trong spec khai báo tay.
- Chạy spec: `npx playwright test tests/staff.spec.ts -g "T2"` và `npx playwright test tests/chef.spec.ts -g "T2"`.

## Plan
- [x] 1. [vừa] `client/src/scenes/StaffView.ts` → constructor, `update()`, `renderInfo()`, interface `StaffRenderInfo`: dời bong bóng sang phải đầu nhân vật (`BUBBLE_OFFSET_X`, `BUBBLE_OFFSET_Y`), vẽ mây quanh tâm local 0, đuôi chấm hướng về nhân vật (bộ trái/phải bật theo `side`), lật sang trái khi tràn mép phải khung nhìn; bỏ `BUBBLE_TAIL_BOTTOM` và `bubbleTailGap`, thêm `bubbleDx`, `bubbleDy`. Sửa comment của lớp cho khớp. Chạy `npm run typecheck`.
- [x] 2. [vừa] `tests/staff.spec.ts` và `tests/chef.spec.ts` → test T2: đổi type `bubbleTailGap` thành `bubbleDx`/`bubbleDy` và thay 2 dòng assert tail gap theo mục Test cases. Chạy `npx playwright test tests/staff.spec.ts -g "T2"` và `npx playwright test tests/chef.spec.ts -g "T2"`.
- [x] 3. [dễ] `README.md` và `AGENTS.md`: kiểm tra có chỗ nào mô tả bong bóng "phía trên đầu" hay `bubbleTailGap` thì sửa (`grep -n "bubble\|thought"`); nếu không có gì thì ghi "Docs checked: no change needed" vào Trạng thái hiện tại.

## Test cases
- [x] T1. Bong bóng NPC nằm bên phải, không che ly đang cầm — kiểm tra bong bóng lệch ngang khỏi đầu nhân vật — tests/staff.spec.ts, tests/chef.spec.ts
  - Setup: 1 phiên, `joinAsHost(page, "staff-vis-" + Date.now())` (đã có trong T2 hiện tại; chef spec tương tự), không cần tiền.
  - Steps: 1. Giữ nguyên các bước T2 hiện có (bắt đầu ca, đợi `staffRender()?.bubbleVisible === true`) · 2. Đọc `staffRender()` (chef: `chefRender()`).
  - Assert: `Math.abs(bubbleDx)` >= 40 (đủ xa để không đè lên ly rộng ~21 px trên đầu) và <= 60; `Math.abs(bubbleDy)` <= 20; giữ các assert cũ (`bubbleWant`, scale trong (0,1), vị trí gần state).

## Trạng thái hiện tại
- Bước 1 xong: `StaffView.ts` vẽ mây quanh tâm local 0 (`BUBBLE_CENTER_Y = 0`), bong bóng đặt tại `c.x + side*44`, `c.y + HEAD_Y + 4`; hai bộ chấm đuôi (trái/phải) bật theo `side`; lật sang trái khi tràn mép phải `worldView`; bỏ `BUBBLE_TAIL_BOTTOM`/`bubbleTailGap`, thêm `bubbleDx`/`bubbleDy` trong `renderInfo`. `npm run typecheck` pass.
- Bước 2 xong: `tests/staff.spec.ts` và `tests/chef.spec.ts` (test T2) đổi `bubbleTailGap` thành `bubbleDx`/`bubbleDy`; assert `|bubbleDx|` trong [40, 60] và `|bubbleDy|` <= 20. `npm run typecheck` pass; `npx playwright test tests/staff.spec.ts -g "T2"` PASS; `npx playwright test tests/chef.spec.ts -g "T2"` PASS.
- Bước 3 xong: README.md (mục Nhân viên và Nhân viên nhà hàng) đổi "over her head" / "shows" thành "beside her head"; AGENTS.md không mô tả vị trí bong bóng nên không đổi. `npm run typecheck` pass. Không có spec nào cho bước này.
- Lưu ý: test case T1 trong plan được viết trong hai spec với tên `T2` (đúng như bước 2 ghi). Lần chạy đầu của chef T2 timeout ở bước chờ lobby (helpers.ts:25) và lần chạy lại pass; chưa rõ nguyên nhân, có thể do cổng test vừa bị chiếm (xem dưới).
- Lưu ý: lần chạy đầu của staff T2 báo "Port 5174 is already in use" (webServer của Playwright không khởi động). Khi chạy lại, không còn tiến trình nào nghe 5174 hoặc 2568. Dev server của người dùng (2567, 5173) không bị đụng tới.

## Test status
- Lần chạy cuối: `npx playwright test tests/staff.spec.ts -g "T2"` PASS; `npx playwright test tests/chef.spec.ts -g "T2"` PASS (sau một lần timeout ở lobby).
- Kết quả từng test:
  - T1: PASS (viết trong tests/staff.spec.ts và tests/chef.spec.ts, tên test là "T2")
- Fail chi tiết:

## Verify
- T1 (spec): PASS — `npx playwright test tests/staff.spec.ts tests/chef.spec.ts -g "T2"` 2/2 pass (|bubbleDx| 40-60, |bubbleDy| <= 20).
- Mục tiêu bong bóng bên phải đầu: PASS — ảnh `.agents/screenshots/task-122-bubble-right.png` (bong bóng ngang tầm đầu, bên phải, đuôi hướng về nhân vật, không che ly). Không còn chữ "Nhân viên" trên đầu.
- `npm run typecheck`: PASS. Docs: README đã cập nhật, AGENTS.md không đổi.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
