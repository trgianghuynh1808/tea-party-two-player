# Task: T108 — mỗi loại cây có giá, thời gian lớn và EXP thu hoạch khác nhau

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Mỗi loại cây có giá hạt, giá bán, thời gian lớn và EXP thu hoạch riêng (cây đắt = lâu hơn, nhiều tiền và EXP hơn).
- Thu hoạch bằng tay cộng EXP theo loài cây vừa thu và báo "+N EXP" cho người thu.

## Ý tưởng
- Thêm `exp` và `growthFactor` (nhân thời gian lớn) vào `FarmCropDef`; điền số khác nhau cho 10 loài, nha đam giữ nguyên số cũ (5/12/5 EXP, ×1) để test cũ không vỡ.
- `waterPlot` / `advancePlotPhase` và thanh tiến độ ở client dùng thời gian theo loài; `harvest` trả loài vừa thu để room cộng `crop.exp` thay vì `HARVEST_EXP` cố định.
- Cửa hàng hạt và nhà kho hiện thêm thời gian lớn / EXP để người chơi so sánh.

## Quyết định đã chốt
-

## Ngữ cảnh
- Hiện tại: `shared/src/farm.ts` `FARM_CROPS` mọi loài mới đều `seedPrice 5, sellPrice 12`; `FARM_GROWTH_SECONDS = { seed: 5, sprout: 5, mature: 20 }` dùng chung; thu hoạch luôn +`HARVEST_EXP` (5, `shared/src/progression.ts`) ở `BobaShopRoom.handleFarmAction` (~dòng 1490, `shopOf(key).recordProgress({ harvests: 1, xp: HARVEST_EXP })`). Không có thông báo EXP nên người chơi không thấy.
- `FarmCropDef` thêm 2 trường bắt buộc: `exp: number` (> 0) và `growthFactor: number` (>= 1, nhân cả 3 phase seed/sprout/mature, chồng với `farmPotFactor`). Bảng số (giữ nguyên thứ tự `FARM_CROPS`, đừng sắp xếp lại vì worker sow và nâng chậu dựa vào thứ tự):

  | id | seedPrice | sellPrice | exp | growthFactor |
  |---|---|---|---|---|
  | aloe | 5 | 12 | 5 | 1 |
  | echeveria | 10 | 26 | 9 | 1.4 |
  | haworthia | 14 | 36 | 12 | 1.6 |
  | jade-plant | 42 | 110 | 30 | 2.6 |
  | small-succulent | 8 | 20 | 7 | 1.2 |
  | barrel-cactus | 24 | 64 | 19 | 2 |
  | saguaro-cactus | 70 | 190 | 48 | 3.5 |
  | bunny-ear-cactus | 32 | 84 | 24 | 2.3 |
  | christmas-cactus | 55 | 145 | 38 | 3 |
  | string-of-pearls | 18 | 48 | 15 | 1.8 |

  Hai cây cũ (lettuce, carrot, `legacy`) giữ giá, thêm `exp` 5 và 7, `growthFactor` 1.
- Thêm trong `shared/src/farm.ts`: `farmGrowthSeconds(species: string | undefined, phase: "seed" | "sprout" | "mature"): number` (= `FARM_GROWTH_SECONDS[phase] * (getFarmCrop(species)?.growthFactor ?? 1)`, chưa nhân hệ số chậu) và đổi `farmPhaseSeconds(phase, potLevel, species?)` dùng nó. Hàm `farmCropExp(species)` trả `getFarmCrop(species)?.exp ?? HARVEST_EXP` (import `HARVEST_EXP` từ `./progression.js`, kiểm tra không vòng import).
- Server `server/src/shop/Farm.ts`: `waterPlot` và `advancePlotPhase` đang dùng `FARM_GROWTH_SECONDS.x * 1000 * farmPotFactor(...)` (dòng ~430-450) → đổi sang `farmGrowthSeconds(crop.species, phase) * 1000 * factor`. Deadline lưu tuyệt đối nên cây đang lớn giữ mốc cũ, chỉ phase sau dùng số mới.
- `FarmActionResult` (Farm.ts:49) thêm trường tuỳ chọn `harvested?: string` ở nhánh ok; `case "harvest"` trong `applyFarmAction` ghi loài trước khi `harvestPlot` xoá `plot.crop`. `SharedShop.runFarmAction` trả nguyên `result` nên không cần sửa. Worker thu hoạch (`doWorkerTask`) không cộng EXP, giữ nguyên.
- Room: `handleFarmAction` nhánh `action.action === "harvest"` dùng `farmCropExp(result.harvested)` làm `xp` và gửi `client.send(ServerEvents.InteractFailed, { reason: `Thu hoạch ${tên}: +${exp} EXP` })` (kênh này vừa là dòng kết quả `#farm-msg` ở FarmPanel, vừa hiện ở ShopScene).
- Client: `client/src/ui/FarmPanel.ts` dòng ~466 `farmPhaseSeconds(phase, level)` → thêm `plot.cropSpecies`; dòng ~235 và ~626-630 nhãn `+1 hạt ${crop.name} · $${crop.seedPrice}` thêm thời gian lớn tổng và EXP, vd `· ~42s · +9 EXP` (tính `Math.round((5+5+20) * growthFactor)` qua helper shared, ví dụ `farmCropGrowSeconds(crop)`); dòng ~780 nút bán giữ. `client/src/scenes/FarmView.ts` dòng ~723 cũng truyền `plot.cropSpecies`. Test có thể dựa vào selector `.farm-buy-seeds[data-species=...]` (đã tồn tại) và `#farm-msg`.
- Sự thật để test: `tests/farm.spec.ts` import được `FARM_CROPS`, `emptyFarmSave`... từ `@boba/shared` (thêm `getFarmCrop`, `farmCropExp`, `farmGrowthSeconds` vào import khi cần). Playwright không import được module TS của server. Ghi save bằng `writeShopSave(user, { version: 1, money, decorations: [], farm, progress })` rồi `joinAsHost`; phiên 2 vào bằng `joinAsGuest(guest, await roomIdOf(host), guestUser)`; vào vườn bằng `enterFarm(page)`; gửi `send(page, "farm_action", {...})`; đọc state bằng `snap(page)` (có `farm.plots[i].cropSpecies/cropPhase/phaseEndsAt`) và `readProgress(page).xp`. Cây chín giả lập: `plot.crop = { species, phase: "ripe", phaseEndsAt: base - 1_000 }` (phải là số dương trong quá khứ), cùng `owned: true, tilled: true, pot: { level: 1 }`. Mẫu: test `T81 T1` (~dòng 1627).
- Test cũ bị ảnh hưởng: `T1: one pot, two species` (~dòng 523) chờ echeveria chín với timeout 35_000 → echeveria giờ lớn ×1.4, đổi timeout thành `Math.ceil(30 * 1.4 * 1000) + 15_000` hoặc 90_000 và gọi `test.setTimeout(150_000)` nếu cần. Các test T81/T2 (aloe, $12, +5 EXP) không đổi vì aloe giữ số cũ. Các phép tính tiền khác dùng `aloe.seedPrice` / `echeveria.seedPrice` từ catalog nên tự khớp (200 - 150 - 5 - 10 vẫn dương).

## Plan
- [x] 1. [khó] `shared/src/farm.ts` → `FarmCropDef` + `FARM_CROPS`: thêm `exp`, `growthFactor` với bảng số trong Ngữ cảnh; thêm `farmGrowthSeconds`, `farmCropExp`, `farmCropGrowSeconds(crop)` (tổng 3 phase × hệ số); đổi `farmPhaseSeconds(phase, potLevel, species?)`. Chạy `npm run typecheck`.
- [x] 2. [vừa] `server/src/shop/Farm.ts` → `waterPlot`, `advancePlotPhase` dùng `farmGrowthSeconds(species, phase)`; `FarmActionResult` thêm `harvested?`, `case "harvest"` trả loài; `server/src/rooms/BobaShopRoom.ts` → `handleFarmAction`: xp = `farmCropExp(result.harvested)` và gửi dòng "Thu hoạch <tên>: +N EXP". Chạy `npm run typecheck`.
- [x] 3. [vừa] `client/src/ui/FarmPanel.ts` + `client/src/scenes/FarmView.ts`: truyền `plot.cropSpecies` vào `farmPhaseSeconds`; nhãn hạt ở cả hai chỗ (tạo và cập nhật) thêm `· ~Ns · +N EXP`. Chạy `npm run typecheck`.
- [x] 4. [vừa] `tests/farm.spec.ts` → viết T1, T2 dưới đây; sửa timeout của test `T1: one pot, two species` theo Ngữ cảnh. Chạy `npx playwright test tests/farm.spec.ts -g "T108"` rồi `npx playwright test tests/farm.spec.ts -g "T1: one pot, two species"`.
- [x] 5. [dễ] `README.md` (đoạn Garden ~dòng 175-178 và đoạn EXP ~dòng 149-151) và `AGENTS.md` (mục `farm.ts` trong Codebase Map): ghi mỗi loài có giá, thời gian lớn và EXP riêng, thu hoạch cộng EXP theo loài; bỏ câu "$5 a seed and $12 a harvested plant" và "+5" cố định.

## Test cases
- [x] T1. T108 T1: thu hoạch cộng EXP theo loài — kiểm tra EXP khác nhau và dòng thông báo — tests/farm.spec.ts
  - Setup: 1 phiên, user duy nhất; save host `money: 200` có plot 0 và 1 đã sới + chậu cấp 1, plot 0 = `aloe` chín, plot 1 = `saguaro-cactus` chín (`phaseEndsAt: base - 1_000`); vào vườn bằng `enterFarm`.
  - Steps: 1. `send(host, "farm_action", { action: "harvest", plot: 0 })` · 2. `send(..., plot: 1)`.
  - Assert: sau bước 1 `readProgress(host).xp` = `getFarmCrop("aloe").exp` (5) và `#farm-msg` chứa "+5 EXP"; sau bước 2 xp = 5 + `getFarmCrop("saguaro-cactus").exp` (53), `harvests` = 2, `#farm-msg` chứa "+48 EXP".
- [x] T2. T108 T2: thời gian lớn khác nhau theo loài — nha đam lớn nhanh hơn xương rồng saguaro, nhãn hạt hiện giá trị mới — tests/farm.spec.ts
  - Setup: 1 phiên; save host `money: 300`, plot 0 và 1 đã mua, sới, có chậu cấp 1, hạt `aloe: 1` và `saguaro-cactus: 1` trong `farm.storage.seeds`.
  - Steps: 1. mở tab shop, đọc text `.farm-buy-seeds[data-species="saguaro-cactus"]` · 2. `sow` plot 0 = aloe, plot 1 = saguaro, rồi `water` cả hai, ghi `t0 = Date.now()` · 3. đọc `snap(host).farm.plots[i].phaseEndsAt`.
  - Assert: nhãn chứa `$70` và "+48 EXP"; `phaseEndsAt - t0` của plot 0 xấp xỉ `farmGrowthSeconds("aloe","seed") * 1000` (5000 ±1500), plot 1 xấp xỉ 17500 ±1500 (5 × 3.5) và lớn hơn plot 0.

## Trạng thái hiện tại
Bước 1 xong: `shared/src/farm.ts` có `exp`/`growthFactor` cho 12 loài, `farmGrowthSeconds`, `farmCropGrowSeconds`, `farmCropExp`, `farmPhaseSeconds(phase, potLevel, species?)`. `npm run typecheck` pass. Bước 2 xong: `Farm.ts` `waterPlot`/`advancePlotPhase` dùng `farmGrowthSeconds(species, phase)`, `FarmActionResult.harvested`, `BobaShopRoom.handleFarmAction` cộng `farmCropExp` và gửi "Thu hoạch <tên>: +N EXP". `npm run typecheck` pass. Bước 3 xong: `FarmPanel.ts` và `FarmView.ts` truyền `plot.cropSpecies` vào `farmPhaseSeconds`; helper `seedLabel(crop)` dùng cho cả lúc tạo và cập nhật nhãn hạt (`+1 hạt <tên> · $giá · ~Ns · +N EXP`). `npm run typecheck` pass; plan không nêu spec cho bước 2-3. Bước 4 xong: `tests/farm.spec.ts` có `T108 T1` (harvest cộng EXP theo loài, +5 rồi +48, `#farm-msg`) và `T108 T2` (nhãn saguaro `$70` / `+48 EXP`, `phaseEndsAt` seed của aloe ~5 s, saguaro ~17.5 s); thêm const `saguaro`, import `getFarmCrop` và `farmGrowthSeconds`; `T1: one pot, two species` đổi timeout ripe thành `Math.ceil(30 * 1.4 * 1000) + 15_000`. `npx playwright test tests/farm.spec.ts -g "T108"`: 2 passed; `-g "T1: one pot, two species"`: 1 passed (56 s). Bước 5 xong (docs, xem trên). Task đã làm đủ 5 bước.
Selectors: .farm-buy-seeds[data-species="<id>"] .farm-buy-label, #farm-msg, .farm-tab[data-tab="shop|garden|store"] (client/src/ui/FarmPanel.ts)
Selectors: .farm-buy-seeds[data-species], .farm-buy-label (client/src/ui/FarmPanel.ts), #farm-msg (FarmPanel).
Lưu ý: bước 2-3 chưa chạy spec nào (plan để test ở bước 4); test cũ `T1: one pot, two species` đã sửa timeout ở bước 4 và pass.
Lưu ý: T108 T2 kiểm tra nhãn hạt có `$giá` và `+N EXP` nhưng chưa assert phần `~Ns` của nhãn.
Lưu ý: bước 1 chưa nối vào server/client nên hành vi game chưa đổi (giá hạt/bán đã đổi theo bảng); `progression.ts` không import farm nên không vòng import.
Docs checked: bước 5 đã cập nhật README.md (mục Kinh nghiệm: EXP theo loài; mục Vườn: giá, thời gian lớn, EXP từng loài thay cho "$5 a seed and $12" và "+5") và AGENTS.md (mục `farm.ts` trong Codebase Map). Bước 5 không có spec nên chỉ chạy `npm run typecheck` (pass).

## Test status
- Lần chạy cuối: bước 5 chỉ chạy `npm run typecheck` (pass; plan không nêu spec cho bước 5). Trước đó bước 4 chạy `npx playwright test tests/farm.spec.ts -g "T108"` (2 passed) và `npx playwright test tests/farm.spec.ts -g "T1: one pot, two species"` (1 passed); `npm run typecheck` pass
- Kết quả từng test:
  - T1: PASS (T108 T1)
  - T2: PASS (T108 T2)
- Fail chi tiết:

## Verify
- T1 PASS, T2 PASS (`npx playwright test tests/farm.spec.ts -g "T108"`), `npm run typecheck` pass.
- Ảnh: `.agents/screenshots/task-108-seed-shop.png` — nhãn hạt hiện giá, thời gian lớn và EXP theo loài. PASS

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
