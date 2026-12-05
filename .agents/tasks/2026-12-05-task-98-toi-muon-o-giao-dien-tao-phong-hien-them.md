# Task: T98 · Hiện hình nhân vật ở giao diện tạo phòng (lobby)

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Ở màn lobby (nơi có nút "Tạo phòng"), hiện hình nhân vật đã chọn của người chơi cùng tên nhân vật.

## Ý tưởng
- Thêm một khối `.char-stage` (tái dùng CSS bục tròn + bóng của bộ chọn nhân vật) vào `#lobby-main`, ngay trên form tạo phòng.
- `showLobby()` gọi `applySprite()` với `selectedCharacter` (đã được `requestProfile` gán từ server) mỗi khi hiện lobby, nên người chơi cũ lẫn mới xác nhận xong đều thấy đúng nhân vật.
- Chỉ client, không đụng server/shared.

## Quyết định đã chốt
-

## Ngữ cảnh
- `client/index.html`: `#lobby-main` chứa `.hello`, `<h2 class="rooms-title">`, `#lobby-status`, `#room-list`, rồi `<form id="create-form">` (input `#room-name-input` + `#create-btn`). Bộ chọn nhân vật dùng `<div class="char-stage"><span id="char-preview-big" class="char-sprite spin"></span><span class="char-shadow"></span></div>` và `<p id="char-name" class="char-name">`.
- `client/src/main.ts`: `applySprite(el: HTMLElement, c: CharacterDef)` (khoảng dòng 502) đặt các biến CSS `--sheet`, `--fw`... cho `.char-sprite`; `let selectedCharacter` (dòng ~497) là nhân vật đã xác nhận khi `username` được set; `showLobby(error)` (dòng ~386) có nhánh `if (username) helloName.textContent = username;`. Các ref DOM khai báo gần dòng 69 (`const helloName = $<HTMLElement>("hello-name")`). Cú pháp: `$<T>(id)`.
- `client/src/style.css`: `.char-stage` (~161, 144x132px, nền tròn), `.char-stage .char-sprite` (absolute, `--px: 4.5`), `.char-shadow`, `.char-name`, `.create-form` (~471, flex); bản mobile thu nhỏ `.char-stage` ở ~2440. Dùng lại các class này, chỉ thêm tối thiểu (ví dụ modifier `.char-stage.lobby` nhỏ hơn, `margin` căn giữa) để lobby không dài ra quá nhiều; đừng sửa chung `.char-stage` làm hỏng bộ chọn.
- Không dùng `.pop` (animation dịch `translateX(-50%)`); `.spin` thì ổn.
- Sự thật để test: `tests/character-picker.spec.ts` có sẵn `characters` (bat_girl "Cô bé dơi" sheet `/assets/characters/bat_girl.png`, potion_boy "Cậu bé pha thuốc" `/assets/characters/potion_boy.png`), `selectAndConfirm(page, character)` (chọn + xác nhận, kết thúc khi `#lobby-main` hiện), và T1 đọc `--sheet` qua `getComputedStyle(el).getPropertyValue("--sheet")` rồi `new URL(...).pathname`. Một phiên là đủ, tên unique như `` `${prefix}-${Date.now().toString(36)}` ``. Mở bằng `page.goto("/?test=1")`, điền `#username-input`, `#name-form` nhấn Enter.

## Plan
- [x] 1. [vừa] `client/index.html` + `client/src/main.ts` + `client/src/style.css` → trong `#lobby-main` thêm trên `#create-form` khối `<div class="char-stage lobby" aria-hidden="true"><span id="lobby-char-preview" class="char-sprite spin"></span><span class="char-shadow"></span></div>` và `<p id="lobby-char-name" class="char-name"></p>`; trong `main.ts` khai báo 2 ref và trong `showLobby()` (nhánh `if (username)`) gọi `applySprite(lobbyCharPreview, selectedCharacter)` + gán `lobbyCharName.textContent = selectedCharacter.name`; trong `style.css` thêm style `.char-stage.lobby` gọn (kể cả bản mobile nếu cần). Chạy `npm run typecheck`. Khi xong ghi dòng `Selectors:` vào "Trạng thái hiện tại" (`#lobby-char-preview`, `#lobby-char-name`).
- [x] 2. [vừa] `tests/character-picker.spec.ts` → thêm test T3 theo mục Test cases (đọc dòng `Selectors:` trong "Trạng thái hiện tại"; selector trong test case chỉ là ví dụ). Chạy `npx playwright test tests/character-picker.spec.ts -g "T3"` và cập nhật "Test status".

## Test cases
- [x] T3 (được viết thành ID T4 trong spec, vì T3 đã là test "hồ sơ cũ" có sẵn). Lobby hiện đúng hình nhân vật — sau khi chọn/xác nhận và khi vào lại bằng cùng tên, khu tạo phòng hiển thị sheet + tên nhân vật đã chọn — tests/character-picker.spec.ts
  - Setup: 1 phiên, username unique `lob-${Date.now().toString(36)}`, nhân vật `characters[1]` (potion_boy).
  - Steps: 1. `goto("/?test=1")`, điền tên, Enter · 2. `selectAndConfirm(page, characters[1])` · 3. đọc `--sheet` của `#lobby-char-preview` (cách như T1) · 4. `page.reload()`, đợi `#lobby-main` hiện (cùng tên được nhớ trong localStorage).
  - Assert: sau bước 2 `#lobby-char-preview` visible, `#lobby-char-name` có text "Cậu bé pha thuốc"; sau bước 3 pathname = `/assets/characters/potion_boy.png`, ảnh decode được (width/height > 0), `#lobby-char-preview` nằm cùng khu với `#create-btn` (cả hai trong `#lobby-main`); sau bước 4 tên và sheet vẫn như cũ.

## Trạng thái hiện tại
- Bước 1 xong: khối `.char-stage.lobby` + `#lobby-char-name` thêm trong `#lobby-main` (trên `#create-form`); `showLobby()` gọi `applySprite` với `selectedCharacter` và gán tên. Style `.char-stage.lobby` (104x92, `--px: 3`) dùng cho cả desktop và mobile. `npm run typecheck` pass. Bước 1 không nêu spec Playwright nên không chạy test. Docs checked: no change needed (chỉ thêm hình nhân vật ở lobby, không đổi message/lệnh/điều khiển).
- Selectors: #lobby-char-preview, #lobby-char-name, .char-stage.lobby (client/index.html); style trong client/src/style.css; logic trong client/src/main.ts (`showLobby`).
- Bước 2 xong: thêm test T4 (tên trong spec, không phải T3) vào `tests/character-picker.spec.ts`. Lý do: T3 đã có sẵn cho test "hồ sơ cũ" nên không đặt trùng ID. Test cases ở trên đã ghi chú điều này. Chạy `npx playwright test tests/character-picker.spec.ts -g "T4"` → PASS. Typecheck pass.
- Selectors: #lobby-char-preview, #lobby-char-name (client/index.html, trong #lobby-main); `.char-stage.lobby` (client/src/style.css).
- Lưu ý: test-case ID T3 của task trùng với test T3 có sẵn trong spec; test lobby mới là T4. Cần cập nhật ID trong mục Test cases nếu muốn đồng bộ tuyệt đối.
- Lưu ý: bước 1 chưa được kiểm tra bằng trình duyệt ngoài T4 (T4 đã chạy và pass, bao gồm kiểm tra hiển thị sau khi tải lại).

## Test status
- Lần chạy cuối: `npx playwright test tests/character-picker.spec.ts -g "T4"` → 1 passed (chromium).
- Kết quả từng test:
  - T3 (task): được viết thành T4 trong spec → PASS
  - T4 (lobby hiện đúng hình nhân vật): PASS
- Fail chi tiết:

## Verify
- Spec `tests/character-picker.spec.ts` (T1–T4): PASS.
- Lobby hiện hình + tên nhân vật trên form tạo phòng: PASS (`.agents/screenshots/task-98-lobby-character.png`).

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
