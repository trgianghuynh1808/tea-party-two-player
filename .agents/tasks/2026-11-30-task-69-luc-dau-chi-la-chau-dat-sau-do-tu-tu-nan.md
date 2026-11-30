# Task: T69 · Bắt đầu bằng chậu đất rồi nâng cấp dần

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Chậu mới mua là chậu đất nung cấp I; sau mỗi lần nâng cấp thành công, chậu đổi diện mạo theo cấp, kể cả khi đang trồng cây.
- Giữ chậu dùng chung cho mọi hạt và giữ cách nâng cấp hiện tại.

## Ý tưởng
- Dùng lại bộ sprite có sẵn: cấp I đất nung, cấp II hồng, cấp III kem.
- Dùng cùng thứ tự màu cho chậu trống, chậu có cây và ảnh xem trước trong cửa hàng.

## Quyết định đã chốt
-

## Ngữ cảnh
- `client/src/scenes/farmArt.ts`: `LEVEL_COLOR` đang là `['', 'cream', 'pink', 'terracotta']`. Cả `farmArtKey(species, phase, level)` và `farmPotArtKey(level)` tra bảng này; `farmPotArtUrl(1)` được `FarmPanel` dùng cho ảnh nút mua. `FarmView.renderPlot` chọn ảnh cây khi có sprite, còn chậu trống, vừa gieo hoặc cây cũ dùng `farmPotArtKey`. Ba biến thể PNG đã nằm trong `client/public/assets/farm/` và được preload.
- `server/src/shop/Farm.ts` → `applyFarmAction`: `buy_pot` đặt `level: 1`, `upgrade_pot` chỉ tăng một cấp khi thành công và tốn một sâu mỗi lượt. Không cần sửa server hay định dạng lưu.
- `tests/farm.spec.ts` có sẵn `uniqueUser()`, `joinAsHost`, `enterFarm`, `snap(page)` đọc `window.__GAME__.state.farm` và `send(page, type, payload)` gọi `window.__GAME__.send`. Tạo tiền bằng `writeShopSave` trong `tests/helpers.ts`; không cần phiên thứ hai.

## Plan
- [x] 1. [dễ] `client/src/scenes/farmArt.ts` → đổi `LEVEL_COLOR` theo thứ tự I `terracotta`, II `pink`, III `cream`; cập nhật chú thích thứ tự cấp tại chỗ, giữ nguyên danh sách preload và cách chọn sprite.
- [x] 2. [dễ] `README.md` → mục vườn: cập nhật mô tả màu theo cấp chậu. Kiểm tra bằng `npm run typecheck` và `npx playwright test tests/farm.spec.ts -g 'T1: one pot, two species'`.

## Test cases
- [x] T1. Một chậu dùng cho hai giống (spec có sẵn) — mua chậu cấp I, dùng lại chậu và nâng cấp theo luật cũ — tests/farm.spec.ts
  - Setup: Một host tên riêng, save chưa có vườn, tiền $200; vào vườn bằng `enterFarm`.
  - Steps: Mở tab Cửa hàng, kiểm tra ảnh trong `#farm-buy-pot`, bấm `#farm-buy-plot` rồi `#farm-buy-pot`; mua hai giống, sới và gieo echeveria; tưới, bắt sâu, bấm `#farm-upgrade`, thu hoạch rồi gieo aloe trên cùng ô.
  - Assert: Ảnh tải được; chậu mới cấp I và không mang mã giống; nâng chậu tốn một sâu và chỉ giữ nguyên hoặc tăng một cấp; sau thu hoạch vẫn dùng chậu đó để gieo aloe.

## Trạng thái hiện tại
- Bước 1 xong: `LEVEL_COLOR` đổi thành I terracotta, II pink, III cream; chú thích thứ tự cấp cập nhật theo. `npm run typecheck` PASS. Không đổi giao diện/selector.
- Bước 2 xong: README mục Vegetable garden mô tả chậu mới cấp I đất nung, nâng lên II hồng, III kem; cây đang trồng cùng màu cấp. `npm run typecheck` PASS; `npx playwright test tests/farm.spec.ts -g 'T1: one pot, two species'` PASS (27.5s). Không đổi giao diện/selector.
- Docs checked: README cập nhật xong; AGENTS.md không cần đổi (không đổi kiến trúc/protocol).
- Lưu ý: plan chỉ yêu cầu chạy T1 của farm.spec.ts; chưa chạy toàn bộ suite e2e hay verify browser (Verify phase để agent khác làm).
- Lưu ý: chưa kiểm tra trực quan cả ba cấp màu trong trình duyệt; T1 chỉ xác nhận logic mua dùng chung chậu và nâng cấp, không assert màu.

## Test status
- Lần chạy cuối: `npx playwright test tests/farm.spec.ts -g 'T1: one pot, two species'` → 1 passed (29.1s).
- Kết quả từng test: T1 PASS.
- Fail chi tiết: không.

## Verify
- Mở Cửa hàng, đối chiếu ảnh chậu mua với chậu đất nung cấp I trên vườn. Để kiểm tra cả ba cấp mà không phụ thuộc xác suất nâng, dùng save local tên riêng với ba ô đã mua có `pot: { level: 1|2|3 }` (mỗi ô một cấp; JSON qua mẫu `writeShopSave`/`emptyFarmSave()` trong spec). Kiểm tra màu I đất nung, II hồng, III kem; đối chiếu ít nhất một chậu có cây với màu của cấp đó. Lưu `.agents/screenshots/task-69-cap-chau.png`.

- PASS: ba ô có chậu cấp I/II/III hiển thị lần lượt đất nung, hồng (có cây nha đam cùng màu), kem. Ảnh `.agents/screenshots/task-69-cap-chau.png`.
- PASS: `npm run typecheck`; T1 PASS; cả bộ e2e 105 passed, 2 failed (`fishing T50 T2`, `sit-chair T2`) không liên quan diff (diff chỉ đổi bảng màu client + README); sit-chair T2 fail lặp lại khi chạy riêng.
- Lưu ý: `sit-chair.spec.ts` T2 fail (seatId rỗng) và `fishing.spec.ts` T50 T2 fail trên nhánh này; diff không chạm ghế/câu cá, nhiều khả năng đã lỗi/flaky từ trước.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
