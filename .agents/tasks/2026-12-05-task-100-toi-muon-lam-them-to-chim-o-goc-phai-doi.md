# Task: T100 Tổ chim ở góc phải vườn, chim bay ra từ đó

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Vẽ một tổ chim ở góc phải của vườn, đối diện nhà thợ (nhà ở góc trái trên).
- Chim (1 hoặc 2 con) bay ra từ tổ này tới ô bị sâu và bay về lại tổ, thay vì bay từ phía trên nhà thợ.

## Ý tưởng
- Thêm hằng số `FARM_BIRD_NEST` trong `shared/src/world.ts` (góc phải trên, cùng hàng với nhà); client và test cùng dùng.
- `FarmView` vẽ tổ (cành cây/cọc gỗ + tổ rơm bằng Phaser graphics, giống kiểu `drawWorkerHome`) và `renderBirdSprite` lấy `FARM_BIRD_NEST` làm điểm xuất phát/trở về.
- Chỉ đổi vị trí xuất phát hiển thị; thời gian chuyến bay, logic server và schema giữ nguyên. Thợ vẫn đi từ nhà.

## Quyết định đã chốt
-

## Ngữ cảnh
- `shared/src/world.ts` (~dòng 131-138): `FARM = { x: 4200, y: 0, width: 960, height: 600 }`, `FARM_WORKER_HOME = { x: FARM.x + 76, y: FARM.y + 138 }` (chân cửa nhà, góc trái trên). Tests đã import `FARM_WORKER_HOME` từ `@boba/shared`, nên constant mới cũng import được.
- `client/src/scenes/FarmView.ts`:
  - `const BIRD_HOME_Y = FARM_WORKER_HOME.y - 22;` (dòng ~57) và `renderBirdSprite` (dòng ~249) dùng `FARM_WORKER_HOME.x` + `BIRD_HOME_Y` làm điểm xuất phát: `setPosition(HOME.x + dx*progress, BIRD_HOME_Y + (target.y - BIRD_TARGET_LIFT - BIRD_HOME_Y)*progress)` với `dx = target.x - HOME.x`. Công thức `setFlipX(returning ? dx > 0 : dx < 0)` đã tổng quát: tổ nằm bên phải nên chim bay sang trái, không cần sửa.
  - `drawWorkerHome()` (dòng ~455) là mẫu vẽ bằng `this.scene.add.graphics().setDepth(HOME_DEPTH)` rồi `this.disposables.push(g)`; constructor gọi `drawGround(); drawWorkerHome(); drawExit();`.
  - `plotSpot(i)` = `x: FARM.x + 250 + (i%3)*220, y: 210 + floor(i/3)*170`; ô rộng 160 nên cột phải kết thúc ở `FARM.x + 770`, thợ đứng thêm tới ~`FARM.x + 780`. Góc phải trên `x ≈ FARM.x + 884` còn trống (hàng rào ở `FARM.x + 8 .. 952`).
- Vị trí đề xuất: `FARM_BIRD_NEST = { x: FARM.x + FARM.width - 76, y: FARM.y + 116 }` = tâm tổ = điểm chim cất cánh (tương đương `FARM_WORKER_HOME.y - 22` cũ, đối xứng với nhà qua trục dọc). Vẽ tổ sao cho miệng tổ nằm ở tâm này (ví dụ thân cây/cọc gỗ từ y=138 lên tới tâm, một vòng tổ rơm nâu + vài quả trứng nhỏ) và dưới sprite chim (chim có depth `HOME_DEPTH + 1`, vẽ tổ ở `HOME_DEPTH`).
- Sự thật để test (`tests/farm.spec.ts`): hai test `T93 T1` (dòng ~2127) và `T94 T1` (dòng ~2253) tính `const home = { x: FARM_WORKER_HOME.x, y: FARM_WORKER_HOME.y - 22 };` (dòng 2190 và 2283) rồi kiểm tra chim bay thẳng từ `home` (và assert x tăng > 50 ở T93, dòng ~2201, sẽ phải đảo chiều) tới `target = { x: FARM.x + 250 + 2*220, y: 210 + 170 - 64 }` (ô 5) trong 4 s, treo ở `target` 0.8 s, về trong 5.8 s (T94: 5 s). Các test đó đã có sẵn cách tạo trạng thái (mua chim, ô có sâu, `sampleBirdTrip`, `window.__GAME__.farmBirds()` / `snap`); chỉ cần đổi `home`. `T96 T1` chỉ so sánh vị trí hai chim với nhau nên không cần đổi.
- Playwright không import được module server TS; `@boba/shared` thì import được (đã dùng ở đầu `tests/farm.spec.ts`).
- Docs: `AGENTS.md` (mục `FarmView.ts`) đang ghi "`renderBird()` flies up to two sprites from above `FARM_WORKER_HOME`"; `README.md` mục Garden (quanh dòng 223-238) nói về chim, cần kiểm tra.

## Plan
- [x] 1. [khó] `shared/src/world.ts` → thêm `export const FARM_BIRD_NEST = { x: FARM.x + FARM.width - 76, y: FARM.y + 116 } as const;` cạnh `FARM_WORKER_HOME` kèm comment; rồi `client/src/scenes/FarmView.ts` → bỏ `BIRD_HOME_Y`, thêm `drawBirdNest()` (graphics, depth `HOME_DEPTH`, gọi trong constructor sau `drawWorkerHome()`), và cho `renderBirdSprite` dùng `FARM_BIRD_NEST.x/.y` làm điểm xuất phát/trở về (import từ `@boba/shared`). Sau đó chạy `npm run typecheck`.
- [x] 2. [vừa] `tests/farm.spec.ts` → trong `T93 T1` và `T94 T1` đổi `home` thành `{ x: FARM_BIRD_NEST.x, y: FARM_BIRD_NEST.y }` (thêm vào import `@boba/shared`); trong `T93 T1` đảo dấu assert `outbound.at(-1)!.bird!.x - outbound[0].bird!.x` > 50 thành `outbound[0].bird!.x - outbound.at(-1)!.bird!.x` (chim giờ bay sang trái); chạy `npx playwright test tests/farm.spec.ts -g "T93 T1"` và `npx playwright test tests/farm.spec.ts -g "T94 T1"`, cùng với `npm run typecheck`.
- [x] 3. [dễ] `AGENTS.md` và `README.md` → sửa câu "from above `FARM_WORKER_HOME`" thành chim bay ra từ tổ `FARM_BIRD_NEST` ở góc phải vườn (và thêm một câu ngắn vào mục Garden trong README nếu mục đó mô tả chim bay từ nhà thợ); ghi "Docs checked" vào Trạng thái hiện tại.

## Test cases
- [x] T1. Chim bay ra từ tổ — chim cất cánh từ tổ ở góc phải, bay thẳng tới ô có sâu và về lại tổ — tests/farm.spec.ts
  - Setup: dùng lại nguyên setup của hai test có sẵn `T93 T1` (fire bird, 2 phiên) và `T94 T1` (ice bird, 1 phiên); không viết test mới.
  - Steps: chỉ đổi `home` thành `FARM_BIRD_NEST` ở hai test đó (dòng ~2190 và ~2283); luồng bay giữ nguyên.
  - Assert: các mẫu `outbound` nằm trên đường thẳng từ `FARM_BIRD_NEST` tới `target` (sai số ≤ 3 px ở T93, < 12 px ở T94); `x` giảm dần khi bay đi (tổ nằm bên phải ô 5); các assert khác (texture, frame, treo 0.8 s tại `target`, bắt 1 con sâu) vẫn qua.

## Trạng thái hiện tại
- Bước 1 xong: thêm `FARM_BIRD_NEST` (`shared/src/world.ts`); `FarmView.ts` bỏ `BIRD_HOME_Y`, thêm `drawBirdNest()` (cọc gỗ + tổ rơm + 3 quả trứng, depth `HOME_DEPTH`) và chim xuất phát/trở về từ `FARM_BIRD_NEST`.
- Bước 2 xong: `T93 T1` và `T94 T1` (tests/farm.spec.ts) đổi `home` sang `FARM_BIRD_NEST`, import thêm `FARM_BIRD_NEST`; đảo chiều assert x ở T93 (chim outbound và returning). `npm run typecheck` pass; cả hai spec pass.
- Bước 3 xong: Docs checked: AGENTS.md (mục FarmView: chim bay từ `FARM_BIRD_NEST`; mục world.ts thêm `FARM_BIRD_NEST`) và README.md (mục Garden: tổ chim bên phải vườn, chim bay về tổ). `npm run typecheck` pass; bước này không có spec Playwright.
- Selectors: không có selector mới (bước docs).
- Lưu ý: ngoài assert outbound, plan chưa nêu assert `returning` (dòng ~2221 của T93) cũng phụ thuộc chiều x, nên mình đảo luôn (`returning.at(-1).x - returning[0].x > 50`). Cần người duyệt xác nhận đây là đúng ý plan.

## Test status
- Lần chạy cuối: bước 3 chỉ chạy `npm run typecheck` (PASS), không có spec Playwright. Trước đó bước 2 chạy `npx playwright test tests/farm.spec.ts -g "T93 T1"` (PASS) và `-g "T94 T1"` (PASS), cùng `npm run typecheck` (PASS)
- Kết quả từng test:
  - T1: PASS (dùng lại `T93 T1` và `T94 T1`, không viết test mới)
- Fail chi tiết:

## Verify
- T1 PASS: `T93 T1` và `T94 T1` pass; typecheck pass.
- Ảnh: `.agents/screenshots/task-100-bird-nest.png` (tổ chim góc phải trên vườn, PASS).
- Lưu ý: đảo assert chiều x của `returning` ở T93 là hợp lý (tổ bên phải).

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
