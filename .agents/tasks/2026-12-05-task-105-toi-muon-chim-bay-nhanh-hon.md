# Task: T105 Chim bay nhanh hơn

APPROVED_BY_USER

Verify mode: light

## Mục tiêu
- Chim ở nông trại bay nhanh hơn: chuyến bay đi và về ngắn lại (đi 4 s → 2 s, về 5 s → 2.5 s), thời gian lượn trên ô vẫn 0.8 s.
- Công nhân giữ nguyên tốc độ; chu kỳ bắt sâu của từng loài chim (12/8/5/5 s) không đổi; save đang bay dở vẫn chạy đúng mốc đã lưu.

## Ý tưởng
- Tách hằng số chuyến bay của chim khỏi công nhân trong `shared/src/farm.ts` (`FARM_BIRD_OUTBOUND_SECONDS = 2`, `FARM_BIRD_RETURN_SECONDS = 2.5`), `runBird` dùng hằng số mới.
- Client không cần sửa: `FarmView.renderBird` nội suy theo `departAt/workAt/returnAt` do server gửi.
- Cập nhật README, AGENTS.md và các spec đang assert 4 s / 5.8 s của chim.

## Quyết định đã chốt
-

## Ngữ cảnh
- "Bay nhanh hơn" được hiểu là tốc độ bay (thời gian chuyến đi/về), không phải chu kỳ bắt sâu `catchSeconds`. Chọn khoảng gấp đôi tốc độ cũ.
- `server/src/shop/Farm.ts`: `startFarmTrip(plotId, departAt)` dùng chung cho công nhân (`runWorker`) và chim (`runBird`); hiện dùng `FARM_WORKER_OUTBOUND_SECONDS = 4`, `FARM_WORKER_WORK_SECONDS = 0.8`, `FARM_WORKER_RETURN_SECONDS = 5` (đều trong `shared/src/farm.ts` ~dòng 178-181). Chim đang gọi `startFarmTrip(target.id, at)` trong `runBird`.
- Chim vẫn dùng `FARM_WORKER_WORK_SECONDS` (0.8 s) cho thời gian lượn (client `FarmView.ts`, `FarmPanel.ts` cũng dùng hằng này), nên chỉ thêm 2 hằng mới cho đi và về. Trip mới: `workAt - departAt = 2000`, `returnAt - workAt = 3300` (0.8 + 2.5).
- `runBird` đặt `nextActAt = max(returnAt, departAt + catchSeconds*1000)`: chuyến ngắn hơn không làm chim bắt sâu thường xuyên hơn, chu kỳ giữ nguyên. Công nhân: đừng đổi `startFarmTrip` cho họ.
- Trip đã lưu trong save (`parseWorkerTrip`) giữ nguyên mốc cũ, không cần migration; test offline `T93 T2` và `T103 T3` ghi trip 4000/5800 trực tiếp, để nguyên.
- Test (tests/farm.spec.ts): helper `sampleBirdTrip`, `snap`, `joinAsHost`/`joinAsGuest`, `enterFarm`, `writeShopSave`, `emptyFarmSave`, `uniqueUser` đã có. Các chỗ gắn cứng thời gian chuyến bay của chim: T93 T1 (~dòng 2216-2217), T94 T1 (~2317-2318 và hệ số `4_000`/`5_000` ở ~2328, mốc `s.at < work - 2_000` ở ~2335), T103 T2 (~2536-2537, comment "+10 s to +17.8 s" ở ~2518). Dòng 2050-2051 là của công nhân, không đụng.
- Cửa sổ lấy mẫu trong T93 T1 (`departAt + 500` → `workAt - 300`, `workAt + 1_300` → `returnAt - 300`) vẫn còn mẫu với chuyến mới (đi 2 s, về 2.5 s). Nếu `outbound`/`returning` bị flaky vì quá ngắn thì nới lề, đừng đổi mục tiêu.
- T103 T2: chim 1 xuất phát +8 s, chim 2 +10 s; hai chuyến chồng nhau từ +10 s đến +13.3 s. Nếu poll hai sprite hiện cùng lúc bị flaky, dời chim 2 về +9 s và đổi assert lệch `departAt` thành 1_000.

## Plan
- [x] 1. [khó] `shared/src/farm.ts`, `server/src/shop/Farm.ts` → thêm `FARM_BIRD_OUTBOUND_SECONDS = 2` và `FARM_BIRD_RETURN_SECONDS = 2.5` cạnh các hằng `FARM_WORKER_*`; tách `startFarmTrip` nhận tham số giây đi/về (hoặc thêm `startBirdTrip`), `runBird` dùng hằng chim, `runWorker` giữ hằng công nhân. Sau đó chạy `npm run typecheck`.
- [x] 2. [vừa] `tests/farm.spec.ts` → cập nhật T93 T1, T94 T1, T103 T2 theo chuyến bay mới (`workAt - departAt` = 2_000, `returnAt - workAt` = 3_300; hệ số tiến độ 2_000 và 2_500; mốc `work - 1_000`; sửa comment thời gian). Chạy `npx playwright test tests/farm.spec.ts -g "T93 T1|T94 T1|T103 T2"`, rồi kiểm tra hồi quy `npx playwright test tests/farm.spec.ts -g "T93 T2|T103 T3"`.
- [x] 3. [dễ] `README.md`, `AGENTS.md` → README (mục Birds, ~dòng 234) đổi "4s to the plot, 0.8s hovering above it, then 5s back to the nest" thành "2s to the plot, 0.8s ... then 2.5s back"; AGENTS.md (Architecture, mục Birds) đổi "4 s outbound / 0.8 s at the plot / 5 s return" thành "2 s / 0.8 s / 2.5 s" và nhắc chim dùng `FARM_BIRD_OUTBOUND_SECONDS` / `FARM_BIRD_RETURN_SECONDS`. Ghi "Docs checked" vào Trạng thái hiện tại.

## Test cases
- [x] T1. Hai người thấy chim bay chuyến ngắn hơn — chuyến chim 2 s đi, 3.3 s lượn + về, sprite bay đúng đường và bắt đúng 1 sâu — tests/farm.spec.ts (sửa test "T93 T1")
  - Setup: giữ nguyên setup hiện có của test (host + guest, chim level 1, 1 ô có sâu).
  - Steps: giữ nguyên các bước hiện có; chỉ đổi giá trị thời gian mong đợi.
  - Assert: `workAt - departAt === 2_000`, `returnAt - workAt === 3_300`; các mẫu outbound/hover/returning vẫn đúng như cũ; sâu chỉ được bắt 1 lần.
- [x] T2. Chim Băng mua xong bay chuyến ngắn — chuyến round trip theo hằng mới và vị trí sprite khớp tiến độ — tests/farm.spec.ts (sửa test "T94 T1")
  - Setup: giữ nguyên.
  - Steps: giữ nguyên; đổi `work - depart` và `end - work`, hệ số tiến độ `(at - depart) / 2_000` và `(end - at) / 2_500`, mốc `s.at < work - 1_000`.
  - Assert: `work - depart === 2_000`, `end - work === 3_300`, sprite lệch tối đa <12 px so với đường thẳng theo tiến độ, đã bắt 1 sâu.
- [x] T3. Hai chim vẫn bay độc lập — mỗi chim một chuyến ngắn, hai ô khác nhau, cả hai người cùng thấy — tests/farm.spec.ts (sửa test "T103 T2")
  - Setup: giữ nguyên (chim 1 level 4 lúc +8 s, chim 2 level 1 lúc +10 s).
  - Steps: giữ nguyên; đổi giá trị chuyến bay mong đợi.
  - Assert: mỗi chim `workAt - departAt === 2_000` và `returnAt - workAt === 3_300`; hai sprite cùng hiện trên cả hai trang; cuối cùng cả hai về tổ, 2 sâu trong kho.

## Trạng thái hiện tại
- Bước 1 xong: thêm `FARM_BIRD_OUTBOUND_SECONDS = 2` và `FARM_BIRD_RETURN_SECONDS = 2.5` (`shared/src/farm.ts`); `startFarmTrip` (`server/src/shop/Farm.ts`) nhận thêm tham số giây đi/về (mặc định là hằng công nhân), `runBird` truyền hằng chim, `runWorker` không đổi. `npm run typecheck` pass.
- Bước 2 xong: sửa T93 T1, T94 T1, T103 T2 sang chuyến 2_000 đi / 3_300 về (hệ số tiến độ 2_000 và 2_500, mốc `work - 1_000`, comment "+10 s to +13.3 s"). T93 T2 và T103 T3 giữ nguyên (ghi trip đã lưu trực tiếp, không đổi).
- Selectors: không đổi (chỉ sửa test; giao diện không đổi).
- Bước 3 xong: README.md (mục Birds) đổi chuyến thành 2s đi / 0.8s lượn / 2.5s về; AGENTS.md (Architecture, mục Birds) đổi thành 2 s / 0.8 s / 2.5 s và nhắc `FARM_BIRD_OUTBOUND_SECONDS` / `FARM_BIRD_RETURN_SECONDS`. `npm run typecheck` pass; bước này không có lệnh test nên không chạy Playwright.
- Docs checked: README.md và AGENTS.md đã cập nhật (mục Birds).
- Lưu ý: AGENTS.md dòng 23 vẫn ghi công nhân `workAt = departAt + 4000`, `returnAt = workAt + 5800` — đúng cho công nhân, không phải chim, nên giữ nguyên.

## Test status
- Lần chạy cuối: bước 3 chỉ `npm run typecheck` (pass, không có lệnh test); bước 2 trước đó: `npx playwright test tests/farm.spec.ts -g "T93 T1|T94 T1|T103 T2"` 3 passed; hồi quy `-g "T93 T2|T103 T3"` 2 passed
- Kết quả từng test:
  - T1: PASS (T93 T1)
  - T2: PASS (T94 T1 đã đổi theo hằng chuyến bay mới; mục tiêu T2 của plan)
  - T3: PASS (T103 T2)
- Fail chi tiết:

## Verify
- T1 (T93 T1), T2 (T94 T1), T3 (T103 T2): PASS; hồi quy T93 T2, T103 T3: PASS; typecheck pass.
- Không chụp ảnh: thay đổi chỉ là thời gian bay, spec đã kiểm tra vị trí sprite theo tiến độ.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
