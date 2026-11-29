# Task: T54 · Giữ trực tiếp trên thanh điều khiển khi kéo cá

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Giữ chuột hoặc ngón tay trên thanh có vùng xanh để con trỏ chạy sang phải; thả ra để nó chạy sang trái.
- Phân biệt rõ thanh điều khiển con trỏ với thanh tiến độ bắt cá; nút GIỮ và Space vẫn dùng được.

## Ý tưởng
- Cho thanh có vùng xanh nhận thao tác giữ/thả giống nút GIỮ; đổi kiểu viền hoặc nền khi đang giữ để người chơi thấy đã nhận thao tác.
- Ghi rõ hướng trái/phải trên thanh ngang và giải thích tiến độ chỉ tăng khi con trỏ nằm trong vùng xanh.

## Quyết định đã chốt
-

## Ngữ cảnh
- `client/src/ui/FishingPanel.ts`: `constructor` tạo `.reel-track` chứa `#reel-zone` và `#reel-marker`; hiện chỉ `#fishing-hold` gửi `Messages.Reel` với `{ holding }`. `update()` chạy mỗi 100 ms, đặt `#reel-marker.style.left` bằng phần trăm `reelPos` đã làm tròn; `#reel-progress .reel-fill` phản ánh `reelProgress` riêng. `setArea()` và `destroy()` là các điểm dọn vòng đời.
- `client/src/style.css`: `#fishing-panel` có `pointer-events: none`; chỉ nút trong `.fishing-reel` hiện bật lại pointer và có `touch-action: none`. Space được xử lý độc lập trong `ShopScene.handlePondAction`.
- `server/src/rooms/BobaShopRoom.ts` → `updateHookReel`: giữ tăng `reelPos`, thả giảm (0.6/giây, giới hạn 0–1); tiến độ tăng chỉ khi `abs(reelPos - zoneCenter) <= zoneWidth / 2`. Chế độ test mặc định phủ xanh cả thanh; `debug_reel_mode { real: true }` trước cú cắn cố định vùng ở 0–0.3 và con trỏ khởi đầu 0.5, không drift/jerk.
- `tests/fishing.spec.ts` có `uniqueUser()`, `enterPond(page)`, `castUntilBite(page)`, `send(page, type, payload?)` gọi `window.__GAME__.send`, và `snap(page)` đọc `window.__GAME__.state.players.get(window.__GAME__.room.sessionId)`; tái dùng setup của `T50 T2`. Không cần cấp tiền, phiên thứ hai hay import server.

## Plan
- [x] 1. [vừa] `client/src/ui/FishingPanel.ts` → `constructor`, `update`, `setArea`, `destroy`; `client/src/style.css` → `.reel-track`, `.fishing-reel button`: dùng chung xử lý giữ/thả cho `.reel-track` và `#fishing-hold`. Chỉ nhận một pointer chủ động trong lúc kéo cá, capture trên phần tử nhận press, nhả đúng pointer ở `pointerup`/`pointercancel`/`lostpointercapture` kể cả ngoài thanh; dọn capture và trạng thái khi hết kéo, rời ao hoặc hủy panel. Bật hit-testing và chặn cuộn/chọn chữ chỉ ở vùng giữ, có phản hồi thị giác khi giữ. Ghi hướng giữ → phải / thả → trái trong caption và lời nhắc, giữ chữ “Đang kéo”/“tuột” cho trạng thái hiện có; không đổi Space, luật kéo hay thanh tiến độ. Giữ các selector hiện hữu; ghi `Selectors:` trong Trạng thái hiện tại cho dấu hiệu nhấn nếu thêm mới. Chạy `npm run typecheck` và `npx playwright test`.
- [x] 2. [vừa] `tests/fishing.spec.ts` → thêm `T54 T1` theo kịch bản dưới đây; đọc dòng `Selectors:` trước khi dùng dấu hiệu mới. Chạy `npx playwright test tests/fishing.spec.ts -g "T54 T1"`, `npm run typecheck` và `npx playwright test`.
- [x] 3. [dễ] `README.md` → Fishing/Mobile/Controls: mô tả giữ trực tiếp trên thanh có vùng xanh, hướng con trỏ trái/phải và vai trò riêng của thanh tiến độ; khớp các nút thực tế trong `FishingPanel` và `ShopScene`.

## Test cases
- [x] T1. Giữ trên thanh ngang và thả ngoài thanh — kiểm tra luồng chuột tới server và vị trí con trỏ hiển thị — tests/fishing.spec.ts
  - Setup: Một host `joinAsHost(page, uniqueUser())`; `enterPond(page)`, `send(page, "start_fishing")`, đợi `fishPhase === "fishing"`, `send(page, "debug_reel_mode", { real: true })`, `castUntilBite(page)`; đợi `#fishing-reel` hiện và `zoneWidth ≈ 0.3`.
  - Steps: Dùng `page.mouse` giữ ở tâm `.reel-track` (không giữ nút, không gửi `reel` qua hook). Khi đạt mốc phải, di chuột ra ngoài thanh và nhả; poll trạng thái và `#reel-marker.style.left` sau mỗi pha.
  - Assert: Trong lúc giữ, `reelPos > 0.65`, marker vượt 65% và thanh có `out-zone`; sau khi nhả ngoài thanh, `reelPos < 0.25`, marker dưới 25% và thanh có `in-zone`. Dùng poll ngắn để bắt trạng thái trước khi cá thoát hoặc được bắt; dọn `mouse.up()` bằng `finally` nếu assert lúc giữ thất bại.

## Trạng thái hiện tại
- Bước 1 xong: `.reel-track` và `#fishing-hold` dùng chung xử lý giữ/thả qua `bindHold` (client/src/ui/FishingPanel.ts) — pointer đầu tiên nhấn sở hữu hold (một pointer chủ động, pointer sau bị bỏ qua), `setPointerCapture` trên phần tử nhận press, `pointerup`/`pointercancel`/`lostpointercapture` nhả đúng `pointerId` kể cả ngoài thanh; `clearHold()` dọn capture + trạng thái khi hết kéo (`update`), rời ao (`setArea`) hoặc hủy panel (`destroy`). CSS (client/src/style.css): `.reel-track` bật `pointer-events: auto` + `cursor: pointer` + `touch-action: none` + `user-select: none` + `-webkit-touch-callout: none` (chỉ vùng giữ nhận hit-test, như nút); class `.reel-held` trên phần tử đang giữ làm phản hồi thị giác (đổi nền thanh / đậm nút). Caption/hint ghi hướng: track label "🎯 Giữ thanh: con trỏ ▶ phải · thả: ◀ trái", progress label "🐟 Tiến độ kéo cá (chỉ tăng trong vùng xanh)", hint out-zone "⚠️ Cá đang tuột — giữ ▶ phải / thả ◀ trái" (giữ chữ "Đang kéo"/"tuột"), toast cá cắn "❗ Cá cắn câu! Giữ thanh để kéo ▶ phải, thả ◀ trái (trong vùng xanh)". Space, luật kéo server và thanh tiến độ không đổi; các selector hiện hữu giữ nguyên.
- Bước 2 xong: thêm `T54 T1` vào tests/fishing.spec.ts — host vào ao, `start_fishing`, `debug_reel_mode { real: true }`, `castUntilBite`; dùng `page.mouse` nhấn giữ tâm `.reel-track` (không qua nút/hook), poll `reelPos > 0.65` + `#reel-marker` > 65% + `.reel-track.out-zone`; kéo chuột ra ngoài thanh rồi thả, poll `reelPos < 0.25` + marker < 25% + `.reel-track.in-zone`; `finally` nhả chuột nếu assert lúc giữ fail.
- Bước 3 xong: README.md → Fishing (mô tả hai thanh riêng: **🐟 Tiến độ kéo cá (chỉ tăng trong vùng xanh)** vs **🎯 Giữ thanh: con trỏ ▶ phải · thả: ◀ trái**; giữ thanh/nút GIỮ/Space → con trỏ sang phải, thả → trái; thanh đổi màu khi giữ; hint giữ chữ "Đang kéo"/"tuột"), Mobile (thanh giữ hoặc nút GIỮ để kéo; nút hành động chỉ thả/thu câu, không kéo) và Controls (nhấn giữ thanh bằng chuột/cảm ứng). Khớp code `FishingPanel.ts` / `ShopScene.handlePondAction` (nút hành động không kéo cá).
- Selectors: `.reel-track` nhận giữ/thả như `#fishing-hold` (client/src/ui/FishingPanel.ts); class `.reel-held` trên phần tử đang được giữ — `.reel-track.reel-held`, `.fishing-reel button.reel-held` (gắn/gỡ ở client/src/ui/FishingPanel.ts, định nghĩa ở client/src/style.css).
- Lưu ý: Bước 2 chỉ chạy `npm run typecheck` và đúng lệnh test `npx playwright test tests/fishing.spec.ts -g "T54 T1"` (1/1 passed); chưa chạy lại toàn bộ suite `npx playwright test` theo yêu cầu tiết kiệm thời gian.
- Docs: Đã cập nhật README.md (Fishing/Mobile/Controls) và sửa câu cũ sai "(hoặc nút hành động)" khi kéo cá; AGENTS.md không có gì out of date.

## Test status
- Lần chạy cuối: `npm run typecheck` PASS (bước 3 không có lệnh test riêng, không chạy thêm test); lần test gần nhất `npx playwright test tests/fishing.spec.ts -g "T54 T1"` 1/1 passed (chưa chạy toàn bộ suite theo yêu cầu).
- Kết quả từng test:
  - T1: PASS (spec `T54 T1` trong tests/fishing.spec.ts)
- Fail chi tiết: không có.

## Verify
- Sau khi triển khai: ở viewport mobile ngang, giữ rồi thả ngay trên thanh; nhìn vị trí con trỏ, chữ hướng dẫn và vùng xanh. Lưu `.agents/screenshots/task-54-fishing-hold.png`.

- T1: PASS (toàn bộ suite 97/97 passed, typecheck PASS).
- Ảnh viewport ngang 844x390 khi giữ thanh: `.agents/screenshots/task-54-fishing-hold.png` — PASS (hai thanh tách rõ, chữ hướng ▶/◀, thanh đổi màu khi giữ, "Đang kéo").
VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
