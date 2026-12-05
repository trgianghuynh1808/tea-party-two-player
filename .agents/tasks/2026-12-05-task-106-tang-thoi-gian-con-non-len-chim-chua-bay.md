# Task: Tăng thời gian "cây còn non" (giai đoạn mature) để chim kịp bay tới bắt sâu

APPROVED_BY_MANAGER

Verify mode: none
<!-- none: refactor/đổi chữ/không ảnh hưởng UI · light: mặc định · full: luồng người dùng mới, nhiều người dùng, logic đồng bộ -->

## Mục tiêu
- Giai đoạn "Trưởng thành" (`mature`, art "young", lúc cây còn non và có sâu) kéo dài hơn để chim (bay 4 s + 0.8 s tới ô) không còn thấy sâu biến mất trước khi tới.

## Ý tưởng
- Chỉ đổi hằng số `FARM_GROWTH_SECONDS.mature` trong `shared/src/farm.ts` từ 12 lên 20 giây (chậu cấp II = 16 s, cấp III = 12 s; trước đây cấp III chỉ 7.2 s, ngắn hơn lúc bay 4.8 s cộng chờ).
- Server, client (thanh tiến trình) và README đều đọc hằng số này nên tự đồng bộ; chỉ sửa chữ "5/5/12s" trong README và test T1 đang chờ `ripe` tối đa 20 s.

## Quyết định đã chốt
-

## Ngữ cảnh
- `shared/src/farm.ts:79`: `export const FARM_GROWTH_SECONDS = { seed: 5, sprout: 5, mature: 12 } as const;` Thời gian từng pha = giây × `farmPotFactor(potLevel)` (1 / 0.8 / 0.6), dùng ở `server/src/shop/Farm.ts` (`waterPlot`/advance phase, ~dòng 429-448) và `farmPhaseSeconds` (client `FarmPanel.ts`, `FarmView.ts`).
- Sâu chỉ xuất hiện trong pha `mature` và biến mất khi pha kết thúc (`Farm.ts:447`); chim chọn ô có sâu rồi bay `FARM_WORKER_OUTBOUND_SECONDS` 4 s + 0.8 s tới ô, nên pha quá ngắn thì chim tới nơi sâu đã mất.
- Test hiện có phụ thuộc thời gian thật: `tests/farm.spec.ts` test "T1: one pot, two species ..." (dòng ~378, `test.setTimeout(150_000)`): dòng ~524 `expect.poll(... cropPhase, { timeout: 20_000 }).toBe("ripe")` chờ pha mature còn lại; với mature 20 s phải tăng timeout lên 35_000. Dòng ~464-465 (chờ mature rồi pest) không đổi. Các test khác dùng deadline tuyệt đối (`phaseEndsAt: base + ...`), không bị ảnh hưởng.
- Không thêm test mới (đổi hằng số, typecheck đủ); chỉ chạy lại T1 sau khi sửa timeout.

## Plan
- [x] 1. [khó] `shared/src/farm.ts` → `FARM_GROWTH_SECONDS`: đổi `mature: 12` thành `mature: 20`; `README.md` dòng ~178: đổi "(5/5/12s;" thành "(5/5/20s;"; `tests/farm.spec.ts` test T1 (dòng ~524): đổi `timeout: 20_000` của poll chờ `"ripe"` thành `35_000`. Chạy `npm run typecheck` rồi `npx playwright test tests/farm.spec.ts -g "T1: one pot"`.

## Test cases
- [x] T1. Cây vẫn lớn tới chín với pha mature dài hơn — test sẵn có "T1: one pot, two species" vẫn PASS sau khi tăng timeout — tests/farm.spec.ts
  - Setup: không đổi (test sẵn có, user duy nhất).
  - Steps: chạy `npx playwright test tests/farm.spec.ts -g "T1: one pot"`.
  - Assert: test PASS (pha mature ~20 s ở chậu cấp I, tới `ripe` trong timeout 35 s).

## Trạng thái hiện tại
Docs checked: AGENTS.md không nhắc 12 s nên không cần đổi; README chỉ sửa chữ "5/5/12s".
Bước 1 xong: `FARM_GROWTH_SECONDS.mature` = 20, README "5/5/20s", timeout poll `ripe` trong T1 = 35_000. Typecheck OK.

## Test status
- Lần chạy cuối: bước 1, `npx playwright test tests/farm.spec.ts -g "T1: one pot"`
- Kết quả từng test:
  - T1: PASS
- Fail chi tiết:

## Verify

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
