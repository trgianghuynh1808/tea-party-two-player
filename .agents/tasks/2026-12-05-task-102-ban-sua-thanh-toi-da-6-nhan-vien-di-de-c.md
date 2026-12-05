# Task: Tối đa 6 nhân viên nông trại (đủ chăm 6 ô)

APPROVED_BY_MANAGER

Verify mode: none
<!-- none: refactor/đổi chữ/không ảnh hưởng UI · light: mặc định · full: luồng người dùng mới, nhiều người dùng, logic đồng bộ -->

## Mục tiêu
- Nâng số nhân viên tối đa của vườn từ 5 lên 6 để chăm đủ 6 ô (`FARM_PLOT_COUNT = 6`).

## Ý tưởng
- Chỉ đổi hằng số `FARM_WORKER_MAX` trong `shared/`; server (`Farm.ts`, `ShopStore.ts`) và client (`FarmPanel.ts`) đều đọc hằng số này nên tự theo.
- Cập nhật test T101 T1 (tên và chú thích còn ghi cứng "5/6") và README/AGENTS.md.

## Quyết định đã chốt
-

## Ngữ cảnh
- `shared/src/farm.ts:170`: `export const FARM_WORKER_MAX = 5;` đổi thành 6. Giá thuê `FARM_WORKER_HIRE_PRICE = 150`, nên 6 người = $900.
- Dùng hằng số (không sửa): `server/src/shop/Farm.ts:182` (từ chối "Đã đủ N nhân viên"), `server/src/persistence/ShopStore.ts:413` (cắt khi load save), `client/src/ui/FarmPanel.ts:706-714` (tiêu đề `Nhân viên n/MAX`, nút thuê). Save cũ có ít hơn hoặc bằng 5 nhân viên vẫn load bình thường.
- `tests/farm.spec.ts:1329` test "T101 T1" đã dùng `FARM_WORKER_MAX` và tiền 1000 (đủ cho 6 x 150 = 900). Chỉ tên test và chú thích còn ghi cứng: tên "thuê tối đa 5 nhân viên ... người thứ 6 bị từ chối", chú thích "the total reaches the cap of 5", "Three more hires", "The sixth hire". Sau khi đổi, vòng lặp `FARM_WORKER_MAX - 2` thuê thêm 4 người và lần thuê bị từ chối là người thứ 7.
- Docs: `README.md:199-201` ("up to **5 workers**", `Nhân viên n/5`) và `AGENTS.md:23` ("`FARM_WORKER_MAX = 5`").

## Plan
- [x] 1. [khó] `shared/src/farm.ts` → `FARM_WORKER_MAX`: đổi 5 thành 6 (chạm `shared/` nên nhãn khó, nhưng chỉ là một dòng); sửa chú thích nếu nhắc số 5. Chạy `npm run typecheck`.
- [x] 2. [vừa] `tests/farm.spec.ts` → test "T101 T1": đổi tên thành "thuê tối đa 6 nhân viên, chọn nhân vật trước khi thuê, người thứ 7 bị từ chối"; sửa chú thích còn ghi cứng (cap of 6, "Four more hires", "The seventh hire"). Không đổi logic, vì test dựa trên `FARM_WORKER_MAX`. Chạy `npx playwright test tests/farm.spec.ts -g "T101 T1"`.
- [x] 3. [dễ] `README.md` và `AGENTS.md` → sửa "5 workers"/`n/5` thành 6 và `FARM_WORKER_MAX = 6`. Ghi "Docs checked" vào Trạng thái hiện tại.

## Test cases
- [x] T1. Thuê tối đa 6 nhân viên — nút thuê bị khoá ở 6, lần thuê thứ 7 bị server từ chối, không mất tiền — tests/farm.spec.ts (test "T101 T1" đã có, chỉ đổi tên và chú thích)
  - Setup: user duy nhất (`uniqueUser()`), save $1000 với `emptyFarmSave`, 1 phiên host.
  - Steps: 1. mở tab Cửa hàng · 2. thuê 2 người qua nút (nấm, hướng dương) · 3. thuê thêm `FARM_WORKER_MAX - 2` người qua `send(page, "farm_action", ...)` · 4. gửi thêm một `hire_worker`.
  - Assert: tiêu đề `Nhân viên 0/6 · $150/người` lúc đầu; sau cùng `farm.workers.length` bằng 6, tiền = 1000 - 900 = 100, nút thuê disabled với chữ `✓ Đã đủ 6 nhân viên`; lần thuê thứ 7: `#farm-msg` chứa `Đã đủ 6 nhân viên`, vẫn 6 người, tiền vẫn 100.

## Trạng thái hiện tại
- Bước 1 xong: `FARM_WORKER_MAX` đổi 5 → 6 trong `shared/src/farm.ts`. `npm run typecheck` pass.
- Bước 2 xong: test "T101 T1" trong `tests/farm.spec.ts` đổi tên (6 nhân viên, người thứ 7 bị từ chối) và sửa chú thích (cap of 6, "Four more hires", "The seventh hire"). Logic không đổi. `npm run typecheck` pass; `npx playwright test tests/farm.spec.ts -g "T101 T1"` pass.
- Bước 3 xong: README.md (mục Nhân viên: "up to 6 workers", `Nhân viên n/6`; bản save cũ "keeping at most 6") và AGENTS.md (`FARM_WORKER_MAX = 6`) đã cập nhật. Docs checked: đã sửa README và AGENTS theo số 6. `npm run typecheck` pass. Bước 3 không ghi lệnh Playwright nên không chạy spec.
- Selectors: không đổi (chỉ sửa tên và chú thích test, và docs).
- Lưu ý: Bước 3 sửa docs ngay sau bước 2 mà không chạy lại test T101 T1; logic không đổi nên không cần chạy lại.

## Test status
- Lần chạy cuối: bước 3 chạy `npm run typecheck` (pass), không có lệnh Playwright. Lần Playwright trước (bước 2): `npx playwright test tests/farm.spec.ts -g "T101 T1"` (1 passed)
- Kết quả từng test:
  - T1: PASS (tests/farm.spec.ts:1329, đã đổi tên thành "thuê tối đa 6 nhân viên ... người thứ 7 bị từ chối")
- Fail chi tiết:

## Verify
- Verify mode none: typecheck PASS; diff đọc xong (hằng số 6, docs, tên test); T1 PASS (bước 2).

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
