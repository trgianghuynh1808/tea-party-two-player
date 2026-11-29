# Task: T55 · Nút Bắt đầu câu nhảy chỗ khi nhấn

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Nút «Bắt đầu câu» tại ao giữ nguyên vùng bấm khi nhấn; một lần bấm mở phiên câu.

## Ý tưởng
- Giữ nút căn giữa ngay cả khi đang nhấn, dùng đổi độ sáng làm phản hồi thay vì dịch nút.
- Kiểm tra bằng thao tác nhấn rồi thả tại cùng một điểm trên màn hình nhỏ.

## Quyết định đã chốt
-

## Ngữ cảnh
- `client/src/style.css`: `.fishing-start` căn giữa bằng `left: 50%` và `transform: translateX(-50%)`; `.btn:active:not(:disabled)` có độ ưu tiên cao hơn và thay toàn bộ transform bằng `translateY(1px)`. Breakpoint gọn chỉ đổi `bottom`. Nút ở bảng chọn ca `#shift-fish-pick` dùng `.venue-pick`, không dùng `.btn`.
- `client/src/ui/FishingPanel.ts`: nút `.btn.fishing-start` có ID `#fishing-start`; `click` gửi `Messages.StartFishing`, rồi `update()` ẩn nút khi `fishPhase === "fishing"`.
- `tests/fishing.spec.ts`: dùng `joinAsHost(page, uniqueUser())`, `enterPond(page)` (đi qua cổng bằng `debug_warp`), `snap(page).fishPhase` (đọc `window.__GAME__.state.fishPhase`). Không cần cấp tiền hay phiên thứ hai.

## Plan
- [x] 1. [dễ] `client/src/style.css` → thêm rule `.fishing-start:active:not(:disabled)` giữ `translateX(-50%)` với độ ưu tiên ít nhất ngang rule chung và nằm sau nó; dùng `filter` cho phản hồi nhấn. Giữ nguyên vị trí desktop/compact và các nút khác. Chạy `npm run typecheck`.
- [x] 2. [vừa] `tests/fishing.spec.ts` → thêm `T55 T1` theo kịch bản dưới đây; chạy `npm run typecheck` và `npx playwright test tests/fishing.spec.ts -g "T55 T1"`. Verify light: mở ao ở viewport gọn, kiểm tra vùng bấm và lưu ảnh `.agents/screenshots/task-55-fishing-start.png` trước khi bấm.

## Test cases
- [x] T1. T55 Bắt đầu câu không nhảy chỗ — nhấn và thả tại cùng điểm mở phiên câu — tests/fishing.spec.ts
  - Setup: 1 host với tên duy nhất, viewport 800×480; dùng `enterPond(page)` lúc chưa có phiên câu.
  - Steps: Đợi `#fishing-start` hiện, lấy hộp nút và đặt chuột vào tâm; `page.mouse.down()`, đo lại khi vẫn giữ (đọc computed style để cập nhật style rồi đợi các CSS transition hiện có qua `getAnimations()`); `page.mouse.up()` tại đúng tọa độ cũ. Không dùng `send("start_fishing")` thay thao tác click.
  - Assert: Trước khi nhấn `fishPhase` chưa là `fishing`; khi giữ, hộp nút lệch tối đa 1 CSS px trên từng trục và điểm nhấn vẫn hit nút (`elementFromPoint`); sau khi thả, poll `fishPhase === "fishing"` và nút ẩn.

## Trạng thái hiện tại
- Bước 1 xong: thêm rule `.fishing-start:active:not(:disabled)` (cùng specificity với `.btn:active`, nằm sau) giữ `translateX(-50%)` và dùng `filter: brightness(0.9)` làm phản hồi nhấn; vị trí desktop/compact và các nút khác không đổi.
- Bước 2 xong: thêm `T55 T1` vào `tests/fishing.spec.ts` (viewport 800×480, nhấn/giữ/thả tại cùng một điểm, kiểm tra hộp nút lệch ≤ 1 CSS px, `elementFromPoint` vẫn trúng nút, thả thì mở phiên và ẩn nút). Verify light đã lưu ảnh trước khi nhấn tại `.agents/screenshots/task-55-fishing-start.png`.
- Docs checked: no change needed (chỉ sửa CSS + test, không đổi gameplay/control/protocol).

## Test status
- Lần chạy cuối: `npm run typecheck` (bước 2) → PASS; `npx playwright test tests/fishing.spec.ts -g "T55 T1"` → PASS (1 passed).
- Kết quả từng test:
  - T1: PASS
- Fail chi tiết:

## Verify
- T1 (nút không nhảy chỗ khi nhấn, thả thì mở phiên câu): PASS — `npx playwright test tests/fishing.spec.ts -g "T55 T1"` (1 passed). Sửa spec: đặt viewport 800×480 trước `joinAsHost` (đổi sau khi vào phòng làm hỏng bố cục, nút không hiện).
- Ảnh: `.agents/screenshots/task-55-fishing-start.png` (nút «Bắt đầu câu» căn giữa dưới ao) — PASS.
- `npm run typecheck`: PASS. Cả bộ e2e và cả `fishing.spec.ts` chạy quá 10 phút nên không chờ hết; chỉ chạy T55 T1.

VERIFY: PASS
## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
