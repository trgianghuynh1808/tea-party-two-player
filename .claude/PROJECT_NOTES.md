# Project notes (mọi agent đọc trước; ưu tiên hơn mặc định)

## Git
- Nhánh làm việc: `staging`; nhánh chính: `main`. Không commit thẳng lên `main`.
- Trước khi sửa code ở vòng đầu, coder kiểm tra nhánh. Nếu đang ở `main`: `git fetch`, `git switch staging`, `git merge --ff-only origin/main`. Lỗi (kể cả do file chưa commit) thì dừng và báo, không stash/reset/force.
- **Push `main` là deploy production** (server Render, client Vercel). Chỉ commit/push/merge sau khi người dùng nói "duyệt".
- Commit: Conventional Commits, tiếng Anh. Commit merge vào `main`: `Ship: <mô tả ngắn>`.

## Test
- **Làm song song, test xếp hàng (người dùng chốt 24/12/2026).** Nhiều worker được viết code cùng lúc, kể cả ở nhiều worktree, nhưng tối đa 2 lượt test cùng lúc trong dự án, tính cả mọi worktree; một worktree chỉ một lượt. Worker khác cần test thì xếp hàng đợi; trong lúc đợi làm việc không cần test (code, đọc diff, tài liệu, xem ảnh). Áp dụng cho mọi agent: coder, worker, reviewer, review-runner, agent đo hiệu năng.
- Đo hiệu năng và bài nhạy thời gian (walk-smooth, fishing T30) thì nên chạy một mình: đặt `RUNTESTS_SLOTS=1` trước lệnh runtests.py, lượt đó đợi mọi lượt khác xong và không cho lượt nào chen vào.
- Mọi test đều chạy qua `<cây chính>/.claude/hooks/runtests.py` (bản ở cây chính; lấy `<cây chính>` bằng `dirname "$(git rev-parse --path-format=absolute --git-common-dir)"`; đặt `CLAUDE_PROJECT_DIR=<worktree>`), để mọi worktree dùng chung một hàng đợi (các khoá `.git/runtests*.lock`; bản cũ trong worktree khác không theo đúng hàng đợi này). Không gọi thẳng `npx playwright test`, không lách khoá bằng cổng riêng.
- Mỗi lượt test nên dưới khoảng 20 phút; danh sách dài thì chia lượt để worker khác được chen vào. Planner không giao hai agent chạy test trong cùng một worktree.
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

## Ảnh review và sự kiện
- Ảnh chụp từ điện thoại giữ dọc bị game xoay 90 độ: **xoay thẳng lại trước khi lưu** vào `preview/` hoặc đưa người dùng (người dùng yêu cầu 01/01/2027). Mở ảnh kiểm chữ đọc được theo chiều thường.
- Làm hoặc sửa sự kiện theo mùa: đọc và làm đủ `docs/EVENT_CHECKLIST.md`.

## Khác
- Node: chạy `nvm use` trước mọi lệnh npm (`.nvmrc` ghim 24.24.0, cùng bản 24 với production; tối thiểu 22).
- Quy ước code và docs: `AGENTS.md`. Trước khi sửa một vùng, đọc phần tương ứng trong `docs/ARCHITECTURE.md`.

## Tồn đọng sau round mobile/vườn/EXP (12/2026)
- Chưa thử trên máy Android thật, chưa thử với save production/Upstash.
- Test hay rớt, code cũ cũng rớt: một số bài trong `fishing.spec`; `dance` T1 đếm khung theo giờ thật.
- Hàng rào vẫn có thể nhốt người đứng chỗ khác trong vườn; tên người chơi bị ô thời tiết che một phần ở mép phải bến ao; viền vàng quanh sofa đã xoay bị lệch.
- ~6,5 MB ảnh nội thất vẫn tải ngầm; `BobaShopRoom.ts` và `ShopScene.ts` quá dài, nên tách dần; `npm audit` có 18 cảnh báo qua Colyseus, đừng chạy `npm audit fix --force`.

## Tồn đọng sau round Noel/nhà/thời trang/trại (25/12/2026)
- Ship sau: xoá `client/public/assets/characters/` (22 hình nhân vật cũ, giữ cho client cũ) cùng `tests/sprite-paths.spec.ts`.
- Không quay server về bản trước thời trang hoặc trước trại: server cũ bỏ `wardrobe` / `livestock` ở lần lưu đầu, mất đồ đã mua. Có lỗi thì vá tiến; bắt buộc phải lùi thì sao lưu trước.
- Giá và tiền lời của trại mới tính bằng mô phỏng, chưa chỉnh theo người chơi thật. Chưa ai xác nhận độ mượt trên Android thật.
- Lỗi nhỏ: nhận lời mời đúng lúc server vừa cập nhật thì phải mời lại (`main.ts`).
- Trại: nhân viên làm xong khi chủ đứng ngoài trại rồi chủ rời phòng thì mất dòng tóm tắt (EXP, sản phẩm vẫn đủ). Hình nhà ngừng tải lại sau khoảng 80 s mất mạng.
- Docker của dự án khác tạo/xoá card mạng làm e2e rớt với `ERR_NETWORK_CHANGED`: xem trace, chạy lại riêng bài đó.

## Tồn đọng sau round UX máy xay cám (26/12/2026)
- Trên điện thoại, khi chưa mua máy, nhãn 3 dòng của máy xay che nửa dưới nhân viên đứng trước nhà và phần trên của máy (`LivestockView.ts`).
- Chưa xem giao diện máy xay với giá thật $1.500 (test chạy ở $150), chưa thử trên máy thật.

## Tồn đọng sau round mini game (31/12/2026, commit `9919d31`)
- Chưa thử trên điện thoại thật; độ trễ điều khiển (server tính vật lý, client vẽ trễ 80 ms) chưa ai cảm nhận trên mạng thật.
- Đi từ phía dưới lên cổng Mini game, dòng hướng dẫn bị mép trên khung hình cắt tới khi lại gần; trên điện thoại, thông báo "đã thoát trò chơi" che dòng hướng dẫn vài giây.
- `tests/livestock.spec.ts` T2 chập chờn khi chạy 2 worker chung với spec khác: chạy với `E2E_WORKERS=1`.
