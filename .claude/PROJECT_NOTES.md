# Project notes (mọi agent đọc trước; ưu tiên hơn mặc định)

## Git
- Nhánh làm việc: `staging`; nhánh chính: `main`. Không commit thẳng lên `main`.
- Trước khi sửa code ở vòng đầu, coder kiểm tra nhánh. Nếu đang ở `main`: `git fetch`, `git switch staging`, `git merge --ff-only origin/main`. Lỗi (kể cả do file chưa commit) thì dừng và báo, không stash/reset/force.
- **Push `main` là deploy production** (server Render, client Vercel). Chỉ commit/push/merge sau khi người dùng nói "duyệt".
- Commit: Conventional Commits, tiếng Anh. Commit merge vào `main`: `Ship: <mô tả ngắn>`.

## Test
- test_fast: `npm run test:unit` (logic thuần) hoặc `npx playwright test tests/<file>.spec.ts -g "<tên>"` (cần trình duyệt)
- test_full: `npm run typecheck && npm run test:unit`, cộng các spec Playwright của đúng tính năng vừa sửa.
- KHÔNG chạy cả bộ e2e (`npx playwright test` không kèm file).
- Playwright tự bật server riêng (2568/5174). Test fail thì đọc `test-results/results.json` trước.
- Nếu Playwright báo thiếu trình duyệt thì báo người dùng, không tự cài, không ghi là PASS.
- Spec từng fail/flaky từ trước (theo `.agents/tasks/`): fishing T27/T30/T50 T2, sit-chair T1/T2/T59/T60, farm T85 T1. Vẫn báo FAIL, và đối chiếu diff trước khi kết luận.

## Kiểm tra UI
- Dev server: http://localhost:5173/?test=1 (server game: 2567). Người dùng tự bật bằng `npm run dev`; không tắt server của họ.
- Vào game: nhập tên → chọn nhân vật → "Tạo phòng". Tính năng 2 người: hai phiên, người thứ hai bấm "Xin vào", chủ phòng "Đồng ý".
- `window.__GAME__` có `state`, `send`, các hàm render. Dùng username riêng mỗi lần, vì save ghi vào `server/data/`.

## Khác
- Quy ước code và docs: `AGENTS.md`. Trước khi sửa một vùng, đọc phần tương ứng trong `docs/ARCHITECTURE.md`.

## Tồn đọng sau round mobile/vườn/EXP (12/2026)
- Chưa thử trên máy Android thật, chưa thử với save production/Upstash.
- Cảm ứng: kéo món đã đặt rồi thả lên bảng có thể đặt ở vị trí kéo cuối thay vì huỷ (Xây và Trang trí như nhau; mới đọc code, chưa thử).
- Test hay rớt, code cũ cũng rớt: một số bài trong `fishing.spec`; `dance` T1 đếm khung theo giờ thật.
- Hàng rào vẫn có thể nhốt người đứng chỗ khác trong vườn; tên người chơi bị ô thời tiết che một phần ở mép phải bến ao; viền vàng quanh sofa đã xoay bị lệch.
- ~6,5 MB ảnh nội thất vẫn tải ngầm; `BobaShopRoom.ts` và `ShopScene.ts` quá dài, nên tách dần; `npm audit` có 18 cảnh báo qua Colyseus, đừng chạy `npm audit fix --force`.
