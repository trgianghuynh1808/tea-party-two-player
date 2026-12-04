# Task: T90 — Thêm hai nhân vật người chơi từ ảnh đính kèm

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Thêm một nhân vật nam cầm bình thuốc và một nhân vật nữ mặc đồ dơi vào đúng tab của bộ chọn người chơi, giữ nguyên các lựa chọn và mặc định cũ.
- Cả hai có hình xem trước và hiển thị đúng khi vào phòng, với dáng đứng và hoạt ảnh đi đủ bốn hướng.

## Ý tưởng
- Tách từng dáng trong ảnh, bỏ nền trắng và chuẩn hóa thành hai bộ sprite theo khổ game đang dùng.
- Thêm hai lựa chọn vào danh mục người chơi hiện có, không đổi ngoại hình khách hàng hay nhân viên.
- Thử chọn từng nhân vật, tạo phòng và xem dáng đi trong game.

## Quyết định đã chốt
- Theo góp ý T90: cầm bình thuốc là nam; nhân vật còn lại là nữ; thêm vào bộ nhân vật người chơi.

## Ngữ cảnh
- Nguồn duy nhất: `.agents/attachments/T90/rev-220907-1.jpg` (896×1200, 4 cột × 6 hàng). Phải copy ảnh vào `client/assets-src/characters/t90-original.jpg` vì đính kèm sẽ bị dọn khi ship. Hàng 1–3 là nữ: tóc đen, mũ tai nhọn, cánh dơi tím đen, lần lượt trước/phải/sau. Hàng 4–6 là nam: tóc đen, áo choàng cổ cao tím đen, bình thuốc tím thấy rõ ở hàng nhìn trước; hàng 5 cột 1–2 quay trái, 3–4 quay phải; hàng 6 quay lưng, cột 4 có hình sao xám đè lên cổ áo. Hai cột đầu chủ yếu là dáng đứng; hai cột sau là dáng bước. Cắt theo ranh giới thật giữa các dáng, không chia ảnh thành các dải cao đều.
- `client/assets-src/characters/build_walk_sheet.py` là mẫu xử lý viền trắng, thu nhỏ và căn chân; không chạy thẳng trên ảnh này vì script đọc lưới 4×4 và giả định một hướng ngang. `client/src/scenes/characterArt.ts`: hàng `down, left, right, up`; `WALK_COLUMNS = [0, 1, 2, 1]`.
- `shared/src/characters.ts`: `charactersOf(gender)` lọc `CHARACTERS`, `defaultCharacterOf(gender)` lấy phần tử đầu; `shared/src/index.ts` đã re-export module. `client/src/main.ts`: `renderCharacterPicker()` và `applySprite()` tự dựng thẻ/preview theo danh mục, `selectCharacter()` lưu `boba.character`, `joinOptions()` gửi ID và giới tính. `ShopScene.preload()` nạp cả `CHARACTERS`; `BobaShopRoom.createPlayer()` dùng `getCharacter(options.character)` để ghi `player.character`. `createOrder()` hiện lấy ngoại hình khách từ chính `CHARACTERS`.
- Selector hiện có: `.gender-tab[data-gender="female"]` / `[data-gender="male"]`, `#char-picker` chứa radio có tên hiển thị, `#char-name`, `#char-preview-big`, `#create-btn`. Dùng trình tự nhập tên của `joinAsHost` trong `tests/helpers.ts` nhưng chọn nhân vật **trước** khi bấm tạo; hook đọc `window.__GAME__.state.players.get(window.__GAME__.room.sessionId)?.character`.

## Plan
- [x] 1. [vừa] `client/assets-src/characters/build_t90_walk_sheets.py` → `main()`: lưu `client/assets-src/characters/t90-original.jpg` và tạo script sinh `client/public/assets/characters/bat_girl.png` và `client/public/assets/characters/potion_boy.png`. Tách nền trắng JPEG giữ nét cánh, bình và hạt tím; dùng cột 2 làm dáng đứng, dùng các dáng bước của ảnh, phản chiếu hướng ngang còn thiếu (với nam giữ các dáng ngang có sẵn); không dùng ô sau có sao đè, nếu thiếu bước đối diện thì lật ô bước còn sạch. Xuất PNG trong suốt 4 hàng × 3 cột (`bước, đứng, bước`), frame cao 72 px, rộng vừa đủ để không cắt cánh/bình, điểm neo `feetRow: 71` (pixel chân cuối ở 70), tỷ lệ đồng nhất giữa các frame và thân khoảng 60 px. Ghi kích thước frame thực cho bước 2.
- [x] 2. [khó] `shared/src/characters.ts` → `CHARACTERS`, `CharacterDef`: giữ 5 mục hiện tại trong `CUSTOMER_CHARACTERS`, tạo `CHARACTERS` gồm nguyên thứ tự cũ rồi nối `bat_girl` (`female`, “Cô bé dơi”) và `potion_boy` (`male`, “Cậu bé pha thuốc”) với đường dẫn PNG, kích thước theo bước 1, `columns: 3`, `standColumn: 1`. Trong `server/src/rooms/BobaShopRoom.ts` → `createOrder()`, đổi nguồn ngoại hình khách sang `CUSTOMER_CHARACTERS`; giữ luồng chọn/hiển thị và vào phòng hiện có. Rà `README.md` và `AGENTS.md` theo Documentation Rules, ghi kết quả trong Trạng thái hiện tại nếu không cần cập nhật.
- [x] 3. [vừa] `tests/character-picker.spec.ts` → test `T1: chọn và chơi bằng hai nhân vật mới`: viết theo Test cases, chạy `npx playwright test tests/character-picker.spec.ts -g "T1"`.

## Test cases
- [x] T1. Chọn và chơi bằng hai nhân vật mới — kiểm tra đúng tab, hình xem trước và ID khi vào phòng — tests/character-picker.spec.ts
  - Setup: hai lượt độc lập trong hai browser context sạch, mỗi lượt một tên duy nhất ≤16 ký tự và tự tạo phòng một người; mở `/?test=1`, điền `#username-input` và submit `#name-form`. Không cần tiền hay save chuẩn bị sẵn.
  - Steps: Mỗi lượt mở tab giới tính còn lại rồi mở tab đích (nữ → `bat_girl`, nam → `potion_boy`), chọn radio theo tên trong `#char-picker`, giải mã ảnh từ URL `--sheet` trên `#char-preview-big`, bấm `#create-btn`, đợi state người chơi cục bộ qua hook.
  - Assert: Thẻ đích không xuất hiện ở tab còn lại và có đúng một thẻ ở tab đích. Sau khi chọn, radio có `aria-checked="true"`, `#char-name` khớp tên, ảnh đúng PNG tương ứng và giải mã được. Sau khi vào phòng, `character` của session hiện tại đúng `bat_girl` hoặc `potion_boy`.

## Trạng thái hiện tại
- Hoàn tất bước 1: đã lưu ảnh nguồn và script sinh hai sprite sheet PNG trong suốt. `bat_girl`: frame 50×72 px, sheet 150×288 px; `potion_boy`: frame 46×72 px, sheet 138×288 px. Cả hai có `feetRow: 71`, hàng `down, left, right, up` và cột `bước, đứng, bước`.
- Đã rà docs: bước 1 chỉ sinh asset, chưa đổi cách chạy hoặc hành vi trong game nên không cần cập nhật docs ở bước này.
- Hoàn tất bước 2: nối Cô bé dơi (Nữ) và Cậu bé pha thuốc (Nam) vào cuối danh mục người chơi. Nhân vật mặc định vẫn là Cô hầu gái và Cậu thiếu gia; khách chỉ dùng 5 ngoại hình cũ. Đã cập nhật hướng dẫn chọn nhân vật trong `README.md` và nguồn ngoại hình khách trong `AGENTS.md`.
- Hoàn tất bước 3: T1 chạy hai lượt độc lập trong hai browser context sạch, xác nhận mỗi nhân vật chỉ xuất hiện ở đúng tab, trạng thái chọn và tên đúng, PNG xem trước giải mã được, và ID nhân vật của session hiện tại đúng sau khi tạo phòng.
- Đã rà docs: bước 3 chỉ thêm test nên không cần cập nhật `README.md` hoặc `AGENTS.md`.
Selectors: `#username-input`, `#name-form`, `.gender-tab[data-gender="female"]`, `.gender-tab[data-gender="male"]`, `#char-picker`, `#char-preview-big`, `#char-name`, `#create-btn` (`client/index.html`); `#char-picker .char-option[role="radio"]` theo tên “Cô bé dơi” hoặc “Cậu bé pha thuốc”, trạng thái `[aria-checked="true"]` và biến ảnh `--sheet` (`client/src/main.ts`).
Lưu ý: T1 đã kiểm tra PNG xem trước và ID khi vào phòng; quan sát dáng đứng, đi bốn hướng và chất lượng cắt ảnh vẫn thuộc Verify light, chưa thực hiện trong bước 3.

## Test status
- Lần chạy cuối (bước 3): `npm run typecheck` — PASS (server và client); `npx playwright test tests/character-picker.spec.ts -g "T1"` — PASS (1 test).
- Kết quả từng test:
  - T1: PASS
- Fail chi tiết: không có.

## Verify
- Cả hai sheet: 4 hướng × 3 cột, nền trong suốt, không viền trắng, không cắt cánh/bình, chân đồng đều — PASS (`.agents/screenshots/task-90-sheets.png`).
- T1 (spec chọn tab, preview, ID khi vào phòng) — PASS; typecheck PASS.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa: 1 (predicate chờ hook cần chịu được `room.state` chưa được gán ở nhịp đầu)
- Model dùng: openai/gpt-5.6-sol
