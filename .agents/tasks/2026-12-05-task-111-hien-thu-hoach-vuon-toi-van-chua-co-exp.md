# Task: T111 — thu hoạch trong vườn (nhân viên) cũng phải cộng EXP cho chủ vườn

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Khi nhân viên thu hoạch một cây chín, chủ vườn (host) nhận EXP của loài cây đó và `harvests` +1, cả khi đang online lẫn khi vườn được catch-up lúc mở phòng.

## Ý tưởng
- Nguyên nhân: từ T104 panel vườn không còn nút làm tay, chỉ nhân viên thu hoạch; mà EXP chỉ được cộng ở nhánh `harvest` bằng tay của `handleFarmAction`, nên người chơi không bao giờ thấy EXP.
- `advanceFarm` trả về danh sách loài do nhân viên thu hoạch; `SharedShop.tickFarm` cộng `recordProgress({ harvests: n, xp: tổng farmCropExp })` cho shop (chủ vườn). `recordProgress` đã phát event "progress" nên HUD tự cập nhật.
- Thu hoạch bằng tay (message `farm_action` harvest) giữ nguyên, vẫn cộng cho người làm.

## Quyết định đã chốt
-

## Ngữ cảnh
- `server/src/shop/Farm.ts`: `advanceFarm(save, now): void` (~dòng 236) → `earliestEvent(save, now)` (~254) tạo closure `run: () => runWorker(save, worker, at)` → `runWorker` (~362) → `doWorkerTask(save, task, plot, at)` (~331, `case "harvest": if (plot.crop?.phase === "ripe") harvestPlot(save, plot)`). `harvestPlot(save, plot): void` (~462) xoá `plot.crop`, nên phải đọc `plot.crop.species` TRƯỚC khi gọi nó. Chim (`runBird`) không thu hoạch.
- Cách làm gợi ý: `harvestPlot` trả `string | undefined` (loài vừa thu); `doWorkerTask` và `runWorker` trả/ghi loài vào một mảng `harvested: string[]` truyền từ `advanceFarm` qua `earliestEvent`; `advanceFarm` trả `string[]` (rỗng khi không có). Nhánh tay `applyFarmAction` `case "harvest"` (~dòng 150) bỏ qua giá trị trả về của `harvestPlot`, không đổi hành vi.
- `server/src/shop/SharedShop.ts`: `tickFarm(now)` (~249) gọi `advanceFarm(this.farm, now)`; `restore()` (~592) cũng gọi `tickFarm()` sau `apply(save)` (đã nạp `progress`) nên catch-up offline cũng được cộng, và mốc `processedAt` đảm bảo không cộng hai lần. `runFarmAction` (~227) gọi `tickFarm()` rồi `applyFarmAction`: không cần sửa riêng. Import `farmCropExp` từ `@boba/shared` (đã export, `shared/src/farm.ts:137`). `recordProgress(delta: Partial<ProgressSave>)` (~208) bỏ qua giá trị 0.
- Mirror sang `Player.xp` / `Player.harvests` đã có sẵn (`BobaShopRoom.watchWallet` / `mirrorProgress`), không cần sửa room.
- Sự thật để test (`tests/farm.spec.ts`, các helper cục bộ: `uniqueUser`, `snap`, `send`, `enterFarm`, `readProgress` (~dòng 1630), `aloe`, `emptyFarmSave`, `writeShopSave`, `joinAsHost` từ `tests/helpers.ts`): ghi save bằng `writeShopSave(user, { version: 1, money: 200, decorations: [], farm })`; cây chín giả lập `plot.crop = { species: aloe.id, phase: "ripe", phaseEndsAt: base - 1_000 }` cùng `owned: true, tilled: true, pot: { level: 1 }`. Thuê nhân viên: `send(page, "farm_action", { action: "hire_worker", appearance: "mushroom" })` ($150, kiểm tra lại `FARM_WORKER_HIRE_PRICE`). Lần kiểm tra đầu của nhân viên sau khi thuê sau 6 s, thu hoạch ở ~+10 s, nên chờ tới ~25 s. Một phiên là đủ; Playwright không import được module TS của server.
- Docs cần sửa: `README.md` dòng ~149-151 ("hired workers don't count") và `shared/src/progression.ts:9` (comment `HARVEST_EXP` "hired workers never count"); `AGENTS.md` không nhắc luật này (kiểm tra lại bằng grep "EXP").

## Plan
- [x] 1. [vừa] `server/src/shop/Farm.ts` + `server/src/shop/SharedShop.ts` → `harvestPlot` trả loài, `doWorkerTask` / `runWorker` / `earliestEvent` gom loài do nhân viên thu hoạch, `advanceFarm` trả `string[]`; `SharedShop.tickFarm` gọi `recordProgress({ harvests: danh sách.length, xp: tổng farmCropExp(loài) })` khi danh sách không rỗng. Chạy `npm run typecheck`.
- [x] 2. [vừa] `tests/farm.spec.ts` → viết T1 dưới đây (thêm vào cuối file, dùng `readProgress`). Chạy `npx playwright test tests/farm.spec.ts -g "T111"`.
- [x] 3. [dễ] `README.md` (đoạn EXP ~dòng 149-151: nhân viên thu hoạch cũng cộng EXP cho chủ vườn, bỏ câu "hired workers don't count") và comment `HARVEST_EXP` trong `shared/src/progression.ts` cho khớp. Chạy `npm run typecheck`.

## Test cases
- [x] T1. T111 T1: nhân viên thu hoạch cộng EXP cho chủ vườn — EXP và `harvests` tăng theo loài cây — tests/farm.spec.ts
  - Setup: 1 phiên, user duy nhất; save host `money: 200`, plot 0 đã mua, sới, chậu cấp 1, `aloe` chín (`phaseEndsAt: base - 1_000`), chưa có nhân viên, không có `progress`.
  - Steps: 1. `joinAsHost` + `enterFarm` · 2. `readProgress` ghi lại xp = 0 · 3. `send(page, "farm_action", { action: "hire_worker", appearance: "mushroom" })` · 4. chờ nhân viên thu hoạch (poll `snap(page).farm.plots[0].cropSpecies` về "" , timeout 30_000).
  - Assert: sau bước 4 `readProgress(page).xp` = `getFarmCrop("aloe").exp` (5) và `harvests` = 1; chờ thêm vài giây xp vẫn 5 (không cộng đôi).

## Trạng thái hiện tại
- Bước 1 xong: `harvestPlot` trả loài vừa thu; `doWorkerTask` / `runWorker` / `earliestEvent` gom vào mảng `harvested`; `advanceFarm` trả `string[]`; `SharedShop.tickFarm` gọi `recordProgress({ harvests, xp })` khi có thu hoạch. `npm run typecheck` pass. Bước 1 không có lệnh Playwright; test T1 ở bước 2.
- Bước 2 xong: thêm T1 `T111 T1` vào cuối `tests/farm.spec.ts` (hire 1 nhân viên, chờ `plots[0].cropSpecies` = "", xp = 5 và harvests = 1, giữ nguyên sau 3 s). `npm run typecheck` pass; `npx playwright test tests/farm.spec.ts -g "T111"` pass (1/1, 17.3 s).
- Bước 3 xong: README (đoạn EXP, dòng ~149-152) bỏ câu "hired workers don't count", ghi rằng harvest của nhân viên cộng EXP và số lần thu cho chủ vườn; comment `HARVEST_EXP` (`shared/src/progression.ts`) sửa thành giá trị dự phòng cho loài không rõ. `npm run typecheck` pass. Bước 3 không có spec Playwright nên không chạy test.
- Docs checked: README đã sửa (bước 3); AGENTS.md không nhắc luật EXP nên không đổi. Không có giao diện mới, không có dòng Selectors.
- Lưu ý: AGENTS.md không cần sửa cho task này; nếu muốn ghi luật "nhân viên thu hoạch cộng EXP cho chủ vườn" vào AGENTS.md thì việc đó là quyết định của người duyệt.

## Test status
- Lần chạy cuối: bước 2 `npm run typecheck` (pass) + `npx playwright test tests/farm.spec.ts -g "T111"` (pass)
- Kết quả từng test:
  - T1: PASS (`tests/farm.spec.ts`, `T111 T1`)
- Fail chi tiết:

## Verify

Verify mode light, thay đổi chỉ ở server/logic nên không chụp ảnh.
- `npm run typecheck`: PASS
- `npx playwright test tests/farm.spec.ts -g "T111"`: PASS (T1, xp = 5, harvests = 1, không cộng đôi)
- Review diff `staging...HEAD`: không có phát hiện chặn; docs (README, comment HARVEST_EXP) đã khớp.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
