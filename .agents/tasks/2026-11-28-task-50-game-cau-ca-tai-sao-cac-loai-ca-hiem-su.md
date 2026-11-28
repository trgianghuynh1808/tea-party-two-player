# Task: Câu cá — dễ bắt cá hiếm/sử thi hơn, thanh kéo cá dễ hiểu hơn

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Cá hiếm / sử thi / huyền thoại bắt được trong tầm tay (giảm độ khó minigame kéo cá ở các tier cao, không đổi bảng xác suất cắn câu).
- Thanh kéo cá dễ hiểu: tách thanh "tiến độ" và thanh "căng dây", có hướng dẫn chữ, đổi màu khi con trỏ trong/ngoài vùng xanh.

## Ý tưởng
- Nguyên nhân khó: tier cao có vùng xanh hẹp (0.2–0.28), trôi nhanh, giật mỗi 2–3s, trong khi tiến độ tụt 0.15/s khi ra ngoài vùng. Nới `REEL_DIFFICULTY` và giảm `REEL_DECAY` trong `shared/src/fishing.ts`.
- Giao diện hiện gộp tiến độ + vùng xanh + con trỏ trên MỘT thanh nên khó hiểu → tách thành 2 thanh có nhãn + dòng gợi ý + trạng thái "Đang kéo / Cá đang tuột".

## Quyết định đã chốt
-

## Ngữ cảnh
- `shared/src/fishing.ts`: `REEL_DIFFICULTY: Record<FishTier, {zoneWidth, zoneSpeed, jerkEvery}>` hiện common .5/.15/6, uncommon .42/.2/5, rare .35/.25/4, epic .28/.3/3, mythic .2/.35/2; `REEL_DECAY = 0.15`; `REEL_POS_RISE/FALL = 0.6`; `REEL_TIMEOUT = 25`; `reelDifficulty(tier, rodLevel)` nở vùng 5%/cấp cần. Server dùng ở `BobaShopRoom.ts` `startReelZone` / `updateHookReel` / `updateReelZone` (không cần sửa server).
- Giá trị mới đề xuất (zoneWidth/zoneSpeed/jerkEvery): common .6/.10/8, uncommon .5/.14/7, rare .42/.18/6, epic .36/.22/5, mythic .3/.26/4; `REEL_DECAY = 0.1`. Cập nhật comment trong file cho khớp.
- Không test nào đang assert các số trên (T30 dùng `debug_reel_mode` với vùng cố định 0.3 → vẫn đúng).
- `client/src/ui/FishingPanel.ts`: constructor tạo `reelFill` (`.reel-fill`), `zoneEl` (`#reel-zone`), `markerEl` (`#reel-marker`), `trackEl` (`.reel-track`) rồi `reelEl.append(trackEl, holdBtn)`; `update()` (khoảng dòng 193–205) đặt `reelFill.style.width`, zone left/width, marker left; toast "Cá cắn câu!..." ở cuối `update()`. Id container `#fishing-reel`, nút `#fishing-hold`. Giữ nguyên các id/hành vi hold (Space, pointer) để test cũ không vỡ.
- CSS ở `client/src/style.css` (~dòng 1208–1285): `.fishing-reel`, `.reel-track`, `.reel-fill`, `#reel-zone`, `#reel-marker`, `.reel-jerk`.
- Thiết kế UI mới (trong `#fishing-reel`, từ trên xuống): (1) nhãn "🐟 Tiến độ kéo cá" + thanh tiến độ `#reel-progress` (chứa `.reel-fill`); (2) nhãn "🎯 Giữ con trỏ ▮ trong vùng xanh" + thanh căng dây `#reel-track` (cao ~26px, vùng xanh `#reel-zone` rõ + viền, con trỏ `#reel-marker` to hơn, đỏ/nâu); (3) dòng trạng thái `#reel-hint`: "✅ Đang kéo cá!" khi trong vùng, "⚠️ Cá đang tuột — giữ GIỮ để lên / thả để xuống" khi ngoài; (4) nút `#fishing-hold` cũ. Khi trong vùng thêm class `in-zone` lên `.reel-track` (viền xanh sáng) và `out-zone` khi ngoài (viền đỏ); tính bằng `Math.abs(reelPos - center) <= width/2` giống server. Sửa toast thành "❗ Cá cắn câu! Giữ nút để con trỏ lên, thả để xuống — giữ nó trong vùng xanh".
- Selectors: bước UI ghi lại dòng `Selectors:` trong "Trạng thái hiện tại"; bước test ĐỌC dòng đó (các id ở trên chỉ là ví dụ).
- Sự thật để test (`tests/fishing.spec.ts`, đã có helper `joinAsHost`, `enterPond`, `send`, `snap`, `castUntilBite`, `uniqueUser`; xem T30 T1 ở ~dòng 629 làm mẫu): `snap(page).me` có `hookState`, `reelProgress`, `reelPos`, `zoneCenter`, `zoneWidth`; server test chạy `FISH_TEST=1` (mọi cá là Cá rô, luôn cắn, vùng xanh phủ cả thanh). `send(page, "debug_reel_mode", { real: true })` trước khi cast → vùng cố định 0..0.3, con trỏ bắt đầu 0.5 (ngoài vùng). Playwright không import được module TS của server hay `shared`. Không cần tiền/phiên 2.

## Plan
- [x] 1. [khó] `shared/src/fishing.ts` → `REEL_DIFFICULTY`, `REEL_DECAY`: nới độ khó theo giá trị ở Ngữ cảnh, sửa comment. Chạy `npm run typecheck`.
- [x] 2. [vừa] `client/src/ui/FishingPanel.ts` → constructor + `update()` và `client/src/style.css`: tách thanh tiến độ và thanh căng dây có nhãn, thêm `#reel-hint`, class `in-zone`/`out-zone`, đổi toast; giữ `#fishing-reel`, `#fishing-hold`, `#reel-zone`, `#reel-marker`. Ghi dòng `Selectors:` vào "Trạng thái hiện tại". Chạy `npm run typecheck`.
- [x] 3. [vừa] `tests/fishing.spec.ts`: thêm T1, T2 (mô tả ở Test cases, đọc dòng `Selectors:`). Chạy `npx playwright test tests/fishing.spec.ts -g "T50"`.
- [x] 4. [dễ] `README.md` (mục Gameplay/câu cá): nếu có mô tả thanh kéo cá thì sửa cho khớp UI mới; không thì ghi "Docs checked: no change needed" vào Trạng thái hiện tại.

## Test cases
- [x] T1. Thanh kéo cá hiển thị rõ — khi cá cắn, có thanh tiến độ, thanh căng dây và dòng gợi ý; trong vùng xanh hiện trạng thái "đang kéo" — tests/fishing.spec.ts (đặt tên `T50 T1: ...`)
  - Setup: 1 phiên, `joinAsHost(page, uniqueUser())`, `enterPond`, `send(page, "start_fishing")`, chờ `fishPhase === "fishing"`.
  - Steps: 1. `castUntilBite(page)` (FISH_TEST: vùng xanh phủ cả thanh). 2. Đọc các selector từ dòng `Selectors:`.
  - Assert: `#fishing-reel` visible; thanh tiến độ, thanh căng dây và `#reel-hint` đều visible; track có class `in-zone`; hint chứa chữ "Đang kéo".
- [x] T2. Ngoài vùng xanh báo cảnh báo — con trỏ ngoài vùng thì track `out-zone` và hint cảnh báo; không còn out-zone khi vào vùng — tests/fishing.spec.ts (`T50 T2: ...`)
  - Setup: như T1 nhưng gọi `send(page, "debug_reel_mode", { real: true })` trước `castUntilBite`.
  - Steps: 1. Sau khi `hookState === "reel"`, đọc ngay trạng thái UI (con trỏ ~0.5, vùng 0..0.3). 2. `send(page, "reel", { holding: false })` rồi chờ `snap.me.reelPos < 0.25`.
  - Assert: bước 1 track có class `out-zone` và hint chứa "tuột"; bước 2 (poll tới 5s) track chuyển sang `in-zone` và hint chứa "Đang kéo".

## Trạng thái hiện tại
- Bước 1 xong (commit 92241cc): `REEL_DIFFICULTY` đổi thành common .6/.10/8, uncommon .5/.14/7, rare .42/.18/6, epic .36/.22/5, mythic .3/.26/4; `REEL_DECAY = 0.1`; comment `REEL_DIFFICULTY` ghi rõ "softened so rare+ fish stay catchable". Không test nào assert các số này (T30 dùng `debug_reel_mode` vùng cố định 0.3). Bước không có lệnh test riêng nên chỉ chạy `npm run typecheck` — PASS.
- Bước 2 xong (commit 7205430): `#fishing-reel` giờ chứa (từ trên xuống) nhãn `.reel-label` "🐟 Tiến độ kéo cá" + `#reel-progress` (chứa `.reel-fill`), nhãn "🎯 Giữ con trỏ ▮ trong vùng xanh" + `.reel-track` (26px, chứa `#reel-zone` + `#reel-marker`; nhận class `in-zone` viền xanh / `out-zone` viền đỏ theo `|reelPos - center| <= width/2` như server), `#reel-hint` ("✅ Đang kéo cá!" / "⚠️ Cá đang tuột — giữ GIỮ để lên / thả để xuống"), nút `#fishing-hold` cũ giữ nguyên hành vi; toast đổi thành "❗ Cá cắn câu! Giữ nút để con trỏ lên, thả để xuống — giữ nó trong vùng xanh" (vẫn chứa "Cá cắn câu" nên test T28 không vỡ); `.reel-fill` chuyển sang nằm trong `#reel-progress`. Bước không có lệnh test riêng nên chỉ chạy `npm run typecheck` — PASS.
- Selectors: `#fishing-reel`, `#reel-progress`, `.reel-fill`, `.reel-track`, `.reel-track.in-zone`, `.reel-track.out-zone`, `#reel-zone`, `#reel-marker`, `#reel-hint`, `#fishing-hold`, `#fishing-toast` (client/src/ui/FishingPanel.ts, client/src/style.css).
- Bước 3 xong: thêm `T50 T1` (panel hiện `#reel-progress`, `.reel-track`, `#reel-hint`, track `in-zone` và hint "Đang kéo" khi vùng xanh phủ cả thanh) và `T50 T2` (dùng `debug_reel_mode { real: true }`, con trỏ 0.5 ngoài vùng 0..0.3 → track `out-zone` + hint "tuột"; thả GIỮ cho con trỏ tụt < 0.25 → track `in-zone` + hint "Đang kéo") vào cuối `tests/fishing.spec.ts`. Không đổi giao diện nên không thêm dòng `Selectors:` mới. `npm run typecheck` PASS và `npx playwright test tests/fishing.spec.ts -g "T50"` PASS (2/2).
- Bước 4 xong: cập nhật mục "Fishing pond" trong `README.md` cho khớp UI mới — mô tả thanh **🐟 Tiến độ kéo cá** và thanh **🎯 Giữ con trỏ ▮ trong vùng xanh**, dòng gợi ý ✅ Đang kéo cá! / ⚠️ Cá đang tuột, và thanh căng dây xanh khi trong vùng / đỏ khi ngoài. Các chỗ khác trong README (Mobile, Controls) vẫn đúng nên không sửa. Bước không có lệnh test riêng nên chỉ chạy `npm run typecheck` — PASS.

## Test status
- Lần chạy cuối: `npm run typecheck` PASS (bước 4 không có lệnh test cụ thể); lần chạy test gần nhất `npx playwright test tests/fishing.spec.ts -g "T50"` PASS (2/2, bước 3).
- Kết quả từng test:
  - T1: PASS (`T50 T1: the reel panel shows the progress bar, the tension bar and an in-zone hint`)
  - T2: PASS (`T50 T2: the pointer outside the safe zone turns the bar red and warns, the hint clears in-zone`)
- Fail chi tiết:

## Verify
- `npm run typecheck` PASS; toàn bộ e2e `npx playwright test`: 95/95 PASS.
- T1: PASS, T2: PASS (spec).
- Ảnh panel kéo cá (2 thanh có nhãn, hint "Đang kéo cá!", nút GIỮ): `.agents/screenshots/task-50-reel-panel.png` — PASS.
- Docs: README đã cập nhật.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
