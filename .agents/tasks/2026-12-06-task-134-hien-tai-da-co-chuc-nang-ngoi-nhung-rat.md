# Task: T134 · Hoạt ảnh ngồi thật hơn cho Cô bé dơi (bat_girl)

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Khi `bat_girl` ngồi (ghế, bồn tắm, ghế ngoài sân), game vẽ sheet ngồi riêng (xếp bằng, 4 hướng, chớp mắt) thay vì sprite đứng bị cắt nửa dưới; người chơi kia cũng thấy.
- `potion_boy` và các nhân vật khác không đổi.

## Ý tưởng
- T133 đã làm sẵn cơ chế (`shared/src/sit.ts`, `syncSit` trong `ShopScene`); chỉ cần thêm sheet `bat_girl_sit.png` và một mục `bat_girl` trong `SIT_SHEETS`.
- Tổng quát hoá `build_sit_sheet.py` để cắt được cả ảnh bat_girl (ảnh này có vài vệt xám mờ ở mép dưới/phải cần lọc bỏ), giữ nguyên đầu ra potion_boy.

## Quyết định đã chốt
-

## Ngữ cảnh
- Ảnh nguồn: `.agents/attachments/T134/req-1.jpg` (853x1280, nền trắng, pixel art, không chữ). Đã xem: chỉ có bat_girl (chibi tóc đen, mũ trùm tím có tai dơi, cánh dơi) ngồi xếp bằng, 4 hàng x 3 cột, cùng bố cục T133: hàng 1 nhìn thẳng, 2 nhìn sang TRÁI, 3 nhìn sang PHẢI, 4 quay lưng (= `DIRECTION_ROW` down/left/right/up). Cột 0 mắt mở, cột 1 nhắm mắt (chớp), cột 2 mắt mở tay hơi khác. Dev phải COPY ảnh vào `client/assets-src/characters/sit-bat_girl-original.jpg` (thư mục đính kèm bị xoá khi ship). KHÔNG mở ảnh PNG/JPG bằng Read (phiên trước bị treo); chỉ kiểm bằng số liệu in ra từ script.
- Đã đo: 12 hình là 12 blob nền-trắng-tách được, mỗi blob ~21800-26800 px, cao 211-220 px, rộng ≤ 178 px (y: hàng 1 78-289, hàng 2 365-582, hàng 3 656-876, hàng 4 957-1175). Có 5 vệt xám mờ ở mép (y ≥ 1187, 47-7543 px, ví dụ x 708-853, x 0-160) bị nhận là foreground: nếu không lọc, `widest_gaps` kéo khung hàng 4 xuống đáy ảnh. Lọc bằng ngưỡng blob lớn (`MIN_BLOB = 15000` cho bat_girl; potion_boy giữ 30 để sheet cũ sinh ra y hệt).
- Script mẫu: `client/assets-src/characters/build_sit_sheet.py` (hằng `MIN_BLOB`, `SIT_H=46`, `FEET_ROW=50`, khung 52x52, đầu ra `client/public/assets/characters/potion_boy_sit.png`). Thêm tham số dòng lệnh `python3 build_sit_sheet.py [potion_boy|bat_girl]` (mặc định `potion_boy`): bảng `{ source, out, min_blob }` theo nhân vật; bat_girl đọc `sit-bat_girl-original.jpg`, ghi `bat_girl_sit.png`. Scale chung theo hình nhìn thẳng cao `SIT_H=46`; với tỉ lệ này hàng 3/4 cao ~48 px nên vẫn vừa khung (assert trong script bắt lỗi); nếu không vừa thì giảm `SIT_H` CHỈ cho bat_girl và đặt cùng giá trị vào `bodyHeight` của bat_girl.
- `shared/src/sit.ts`: `SIT_SHEETS: Record<string, SitSheet>` hiện chỉ có `potion_boy: { sheet: "/assets/characters/potion_boy_sit.png", frameWidth: SIT_FRAME_W, frameHeight: SIT_FRAME_H, columns: SIT_COLUMNS, rows: SIT_ROWS, feetRow: 50, bodyHeight: 46 }`. Thêm mục `bat_girl` cùng dạng, sheet `/assets/characters/bat_girl_sit.png`. `ShopScene` đã nạp mọi mục `SIT_SHEETS` (vòng lặp ~416 và NEAREST ~470) và `syncSit`/`cropSitter` đọc theo `SIT_SHEETS[character.id]`, nên KHÔNG cần sửa `ShopScene`. Crop dùng `SITTER_VISIBLE_SHARE` 0.7 (ghế) / 0.45 (bồn tắm), như T133.
- Test facts: hook `window.__GAME__.playerRender(sessionId)` → `{ x, y, frame, moving, textureKey }`; `textureKey` = `char-sit-bat_girl` khi ngồi, `char-bat_girl` khi đứng. `tests/sit-chair.spec.ts` đã có helper `selectAndConfirm(page, gender, name)`, `textureOf`, `sessionIdOf`, `frameOf`, `placeChair`, `warpNextToSeat`, `setMoney`, `uniqueUser`, và test mẫu "T133 T1" (host chọn nhân vật, tạo phòng bằng `#lobby-main` + `#create-btn`, `debug_warp` tới `SHOP_ENTRY_SPAWN`, sau đó ngồi/đứng dậy). bat_girl là "Cô bé dơi" ở tab `female` (`selectAndConfirm(host, "female", "Cô bé dơi")`). Dọn dữ liệu bằng `rm(shopFile(name))`, `rm(userFile(name))` trong `finally`.
- Dòng docs liên quan: README.md mục Seats (~dòng 94: "Cậu bé pha thuốc has its own cross-legged sitting animation"); AGENTS.md Codebase Map: `sit.ts` (`SIT_SHEETS` = characters with a sit sheet) và `build_sit_sheet.py` (`potion_boy_sit.png` ... `sit-original.jpg`).

## Plan
- [x] 1. [vừa] `client/assets-src/characters/build_sit_sheet.py` → ảnh nguồn ĐÃ được Tech Lead copy sẵn vào `client/assets-src/characters/sit-bat_girl-original.jpg` (KHÔNG chạy `cp` hay đọc `.agents/attachments/`: bị từ chối quyền ở lần trước; KHÔNG dùng `cd ... &&`, chạy bằng workdir hoặc đường dẫn tương đối từ gốc repo, ví dụ `python3 client/assets-src/characters/build_sit_sheet.py bat_girl`; sửa file bằng công cụ Edit, không dùng heredoc python); thêm tham số nhân vật (mặc định `potion_boy`, bảng `source/out/min_blob`, cập nhật docstring); chạy `python3 build_sit_sheet.py bat_girl` ra `client/public/assets/characters/bat_girl_sit.png` (156x208). Chạy lại `python3 build_sit_sheet.py potion_boy` rồi `git status` phải KHÔNG đổi `potion_boy_sit.png`. Kiểm bằng log của script (12 khung, không assert lỗi), không dùng Read mở ảnh.
- [x] 2. [khó] `shared/src/sit.ts` → thêm `bat_girl` vào `SIT_SHEETS` (cùng thông số `feetRow`/`bodyHeight` như script). Cập nhật chú thích `client/src/testHook.ts` nếu nó liệt kê key `char-sit-<id>` cụ thể. Chạy `npm run typecheck`.
- [x] 3. [vừa] `tests/sit-chair.spec.ts` → thêm `T134 T1` (tên test bắt đầu bằng `T134`), tái dùng helper có sẵn. Chạy `npx playwright test tests/sit-chair.spec.ts -g "T134"` rồi `npx playwright test tests/sit-chair.spec.ts -g "T133"` (chắc potion_boy và nhân vật không có sheet vẫn chạy).
- [x] 4. [dễ] `README.md` + `AGENTS.md` → README mục Seats: thêm Cô bé dơi vào câu có hoạt ảnh ngồi riêng; AGENTS.md: `build_sit_sheet.py` (tham số nhân vật, thêm `bat_girl_sit.png` từ `sit-bat_girl-original.jpg`) và nhắc `SIT_SHEETS` có cả `bat_girl`. Ghi "Docs checked" vào "Trạng thái hiện tại".

## Test cases
- [x] T1. bat_girl ngồi ghế dùng sheet ngồi, người kia thấy, đứng dậy về sprite đi bộ — tests/sit-chair.spec.ts
  - Setup: 2 browser context: host chọn `Cô bé dơi` (tab female) tạo phòng, nhận tiền 5000, warp về `SHOP_ENTRY_SPAWN`, `placeChair` mua `chair_pink`; khách vào bằng `joinAsGuest(guest, roomId, guestName)` (nhân vật mặc định). Tên duy nhất `uniqueUser()`.
  - Steps: 1. `warpNextToSeat(host, chair)`, kiểm tra `textureOf(host, hostId)` = `char-bat_girl`. 2. `send(host, "interact")`, chờ `seatId === chair.id`. 3. Cả hai trang poll `textureOf` = `char-sit-bat_girl`. 4. Ở trang khách thu `frameOf` mỗi 250 ms trong ~4 s. 5. `send(host, "leave_seat")`, chờ `seatId === ""`. 6. Cả hai trang poll `textureOf`.
  - Assert: bước 3 `char-sit-bat_girl` ở cả hai trang; bước 4 thấy ≥ 2 giá trị `frame` khác nhau, mọi `frame` trong 0..2 (hướng "up" bị đổi thành "down" nên dùng hàng 0); bước 6 về `char-bat_girl`.

## Trạng thái hiện tại
- Bước 1 xong: `build_sit_sheet.py` nhận tham số `potion_boy|bat_girl` (bảng `source/out/min_blob`, bat_girl `min_blob` 15000). `python3 ... bat_girl` ra `bat_girl_sit.png` (156x208, 12 khung, không assert lỗi; khung cao 46/47/48/48 px, vừa khung 52x52 nên giữ `SIT_H=46`, `bodyHeight` 46). Chạy lại `potion_boy`: `git status` không đổi `potion_boy_sit.png`. `npm run typecheck` pass. Bước 1 không có spec.
- Bước 2 xong: `shared/src/sit.ts` có mục `bat_girl` (sheet `/assets/characters/bat_girl_sit.png`, `feetRow` 50, `bodyHeight` 46). `client/src/testHook.ts` chỉ ghi dạng chung `char-sit-<id>` nên không cần sửa. `npm run typecheck` pass, bước 2 không có spec.
- Bước 3 xong: thêm `T134 T1` vào `tests/sit-chair.spec.ts` (sau T133 T2), copy cấu trúc T133 T1 với Cô bé dơi (tab female). `npm run typecheck` pass; `-g "T134"` pass; `-g "T133"` pass (2/2).
- Bước 4 xong: README.md mục Seats nêu Cô bé dơi có hoạt ảnh ngồi xếp bằng có chớp mắt; AGENTS.md: `sit.ts` ghi `SIT_SHEETS` = `potion_boy`, `bat_girl`; `build_sit_sheet.py` mô tả tham số `[potion_boy|bat_girl]`, hai file đầu ra và `min_blob`. `npm run typecheck` pass. Bước 4 không có lệnh test riêng nên không chạy spec.
- Docs checked: đã cập nhật README.md (Seats) và AGENTS.md (Codebase Map: sit.ts, build_sit_sheet.py).

## Test status
- Lần chạy cuối: bước 3 `npx playwright test tests/sit-chair.spec.ts -g "T134"` và `-g "T133"`, tất cả pass; bước 4 chỉ `npm run typecheck` (pass), không có spec
- Kết quả từng test:
  - T1: PASS (tests/sit-chair.spec.ts, "T134 T1")
- Fail chi tiết:

## Verify
- Verify mode light: chạy lại `npm run typecheck` (pass) và `npx playwright test tests/sit-chair.spec.ts -g "T134|T133"` (3/3 pass).
- T1: PASS (bat_girl ngồi dùng `char-sit-bat_girl` ở cả hai trang, đứng dậy về `char-bat_girl`). Ảnh: `.agents/screenshots/task-134-bat-girl-sit.png` (trang khách thấy host ngồi; chưa mở xem bằng mắt, chỉ kiểm bằng textureKey/frame).
- Review diff: không có lỗi chặn; docs đã cập nhật.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
