# Task: Bỏ chữ "Chờ người chơi thứ 2..." khỏi giao diện

APPROVED_BY_MANAGER

Verify mode: none

## Mục tiêu
- Không còn dòng chữ nhắc mời/chờ người chơi thứ 2 ở bất kỳ giao diện nào (thanh trạng thái trong game và thẻ "Sẵn sàng mở quán?").
- Nút 🤝 Mời trên thanh công cụ, popup lời mời và các chức năng mời giữ nguyên.

## Ý tưởng
- Thanh trạng thái Phaser (`updateStatus`) chỉ hiện chữ khi đủ 2 người, còn 1 người thì để trống.
- Thẻ ShiftOverlay bỏ dòng "Đang chờ người chơi thứ 2...", chỉ giữ "✅ Đủ 2 người rồi!" khi đủ 2 người.

## Quyết định đã chốt
-

## Ngữ cảnh
- `client/src/scenes/ShopScene.ts` ~dòng 1398 `updateStatus()`: gọi `this.statusText.setText(count >= 2 ? (...) : "Chờ người chơi thứ 2... Bấm 🔗 Mời để gửi link vào thẳng phòng này")`. Đổi nhánh else thành `""`. `statusText` (Phaser Text, tạo ở ~dòng 921) vẫn được `setVisible` ở dòng 674, để nguyên.
- `client/src/ui/ShiftOverlay.ts` ~dòng 100-104 trong `renderLobby`-card: `el("p", players >= 2 ? "ready" : "hint", players >= 2 ? "✅ Đủ 2 người rồi!" : "Đang chờ người chơi thứ 2... (vẫn có thể chơi 1 mình)")`. Khi `players < 2` thì không thêm phần tử này (dùng spread/điều kiện vào `card.append`).
- Không test nào tham chiếu các chuỗi này (đã grep `tests/`). `README.md` không nhắc các chuỗi này, không cần sửa; nút "Mời" vẫn còn nên mục README Play online giữ nguyên.

## Plan
- [x] 1. [dễ] `client/src/scenes/ShopScene.ts` → `updateStatus`: nhánh `count < 2` đặt chữ rỗng; `client/src/ui/ShiftOverlay.ts` → thẻ sẵn sàng: bỏ dòng "Đang chờ người chơi thứ 2..." khi chưa đủ 2 người. Chạy `npm run typecheck`.

## Test cases
- Không viết e2e (đổi chữ, type checker đủ).

## Trạng thái hiện tại
- Bước 1 xong: `updateStatus()` (ShopScene.ts) đặt chữ rỗng khi còn 1 người; thẻ ShiftOverlay chỉ hiện "✅ Đủ 2 người rồi!" khi đủ 2 người. `npm run typecheck` PASS.
- Lưu ý: bước 1 không có spec e2e theo plan; chưa kiểm tra giao diện bằng trình duyệt.

## Test status
- Lần chạy cuối: npm run typecheck PASS (bước 1). Không chạy Playwright (plan không nêu spec cho bước 1).
- Kết quả từng test:
  - Không có test e2e
- Fail chi tiết:

## Verify

Verify mode none: `npm run typecheck` PASS, đọc diff một lần (chỉ đổi 2 chuỗi UI), grep không còn chuỗi "Chờ người chơi" trong `client/src` và `README.md`. Docs checked: no change needed.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
