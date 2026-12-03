# Task: Thanh nhân vật góc trái to hơn và có tên

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Nút hồ sơ ở góc trên-trái (avatar, Lv, thanh EXP) to và dễ đọc hơn.
- Hiện tên nhân vật (username) trên nút và trong popup hồ sơ.

## Ý tưởng
- Chỉ sửa client: `ProfilePanel` thêm span tên (từ `Player.name`), CSS phóng to avatar/chữ/thanh EXP.
- Nút xếp 2 dòng: tên (đậm) trên, "Lv N" + thanh EXP dưới; popup thêm tên ở đầu `.profile-meta`.
- Giữ `top: 60px` ở ao câu cá để không đè HUD câu cá.

## Quyết định đã chốt
-

## Ngữ cảnh
- `client/src/ui/ProfilePanel.ts`: `render()` đọc `me = this.room.state.players.get(this.room.sessionId)`; `me.name` là username (string). Nút: `btnAvatar`, `btnLevel`, `btnBar`; popup: `popAvatar`, `popLevel`, `popExp`, `popBar` trong `.profile-meta`.
- `client/src/style.css` ~dòng 1868-1930: `.profile-button` (avatar `--px: 1.6`, `.profile-level` 13px, `.profile-button .profile-bar` width 44px, height 6px), `.profile-button.pond { top: 60px }`.
- Tên dài (USERNAME_MAX) phải cắt bằng `text-overflow: ellipsis`, `max-width` ~120px.
- Test hiện có: `tests/farm.spec.ts` (T81, `openProfile`, `#profile-button`, `.profile-popup`); `window.__GAME__.room.sessionId`, `window.__GAME__.state.players.get(id).name`. Phiên: `/?test=1`, cách vào phòng xem helper trong `tests/helpers.ts` và test T81 trong `tests/farm.spec.ts`.

## Plan
- [x] 1. ~~[vừa] `client/src/ui/ProfilePanel.ts` → thêm `btnName` (`span.profile-name`, id `profile-name`) vào nút và `popName` (`strong.profile-name`) vào đầu `.profile-meta`; `render()` gán `me?.name ?? ""`. Đổi bố cục nút thành 2 dòng (tên / Lv + thanh). `client/src/style.css` → phóng to: avatar `--px` ~2.4, tên 15px đậm, Lv 14px, thanh EXP ~80px cao 8px, padding lớn hơn, ellipsis cho tên; kiểm tra `.pond` vẫn không đè HUD câu cá (chỉnh `top` nếu nút cao hơn). Chạy `npm run typecheck`.~~ (thay bằng bước 3–4)
- [x] 2. ~~[vừa] `tests/farm.spec.ts` → thêm test T1 bên dưới (tái dùng helper vào phòng như test T81). Chạy `npx playwright test tests/farm.spec.ts -g "T82"`.~~ (chạy sai thứ tự trước bước 3–4; thay bằng bước 5)
- [x] 3. [vừa] Fix: `client/src/ui/ProfilePanel.ts` → (bước 1 chưa làm gì, OpenCode kẹt không ra output; làm lại, nhỏ và rõ). Sửa đúng 5 chỗ: (a) thêm field `private readonly btnName: HTMLElement;` và `popName: HTMLElement;` (b) constructor: `this.btnName = el("span", "profile-name"); this.btnName.id = "profile-name"; const btnRow = el("span", "profile-row"); btnRow.append(this.btnLevel, btnBarWrap); const btnText = el("span", "profile-text"); btnText.append(this.btnName, btnRow); this.button.append(this.btnAvatar, btnText);` (thay dòng append cũ) (c) `this.popName = el("strong", "profile-name");` rồi `meta.append(this.popName, this.popLevel, this.popExp, popBarWrap)` (d) trong `render()` thêm `const name = me?.name ?? ""; this.btnName.textContent = name; this.popName.textContent = name;` (e) giữ nguyên phần còn lại. Chạy `npm run typecheck`.
- [x] 4. [vừa] Fix: `client/src/style.css` → trong khối Profile: `.profile-button` đổi `gap: 10px; padding: 6px 14px 6px 7px;`; `.profile-button .profile-avatar { --px: 2.4; }`; `.profile-button .profile-level { font-size: 14px; }`; `.profile-button .profile-bar { width: 80px; height: 8px; }`; thêm `.profile-text { display: flex; flex-direction: column; gap: 3px; min-width: 0; }`, `.profile-row { display: flex; align-items: center; gap: 8px; }`, `.profile-name { font-size: 15px; font-weight: 800; max-width: 120px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }`, `.profile-popup .profile-name { max-width: none; font-size: 18px; }`; `.profile-button.pond { top: 60px; }` giữ nguyên. Chạy `npm run typecheck`.
- [x] 5. [vừa] Fix: `tests/farm.spec.ts` → CHỈ làm sau khi bước 3–4 đã xong (UI có `.profile-name`). Thêm test `T82 T1: tên hiện trên nút và popup` theo mục Test cases T1 (tái dùng helper/`openProfile` của test T81 trong cùng file). Chạy `npx playwright test tests/farm.spec.ts -g "T82"`.

## Test cases
- [x] T1. Tên hiện trên nút và popup — nút hồ sơ có tên người chơi — tests/farm.spec.ts
  - Setup: 1 phiên, username duy nhất (`uniqueUser()`), vào phòng như T81.
  - Steps: 1. đọc text `#profile-button .profile-name` · 2. `openProfile(page)` · 3. đọc `.profile-popup .profile-name`.
  - Assert: cả hai bằng username đã chọn (cũng bằng `__GAME__.state.players.get(sessionId).name`); nút cao hơn trước (boundingBox height > 40).

## Trạng thái hiện tại
- Bước 3: `ProfilePanel` thêm tên vào nút (`.profile-name` id `profile-name`) và popup (`strong.profile-name` ở đầu `.profile-meta`), bố cục 2 dòng (tên / Lv + thanh). `npm run typecheck` PASS. Đã commit `5ada90a`.
- Bước 4: `style.css` phóng to nút (avatar `--px: 2.4`, tên 15px đậm, Lv 14px, thanh 80x8px, padding lớn hơn, ellipsis 120px cho tên), popup tên 18px không cắt; `.pond top: 60px` giữ nguyên. `npm run typecheck` PASS. Đã commit `e923f91`.
- Selectors: `#profile-button`, `#profile-name` (nút), `.profile-popup .profile-name` (popup), `.profile-text`, `.profile-row` (client/src/ui/ProfilePanel.ts, client/src/style.css).
- Docs checked: no change needed (chỉ sửa UI client, không đổi protocol/hành vi/README).
- Bước 5: `tests/farm.spec.ts` thêm test `T82 T1: tên hiện trên nút và popup` (đọc `#profile-button .profile-name`, mở popup qua `openProfile`, đọc `.profile-popup .profile-name`; so với username và `__GAME__.state.players.get(sessionId).name`; nút cao > 40px). `npm run typecheck` PASS; `npx playwright test tests/farm.spec.ts -g "T82"` PASS (1 passed).
- Lưu ý: máy này mặc định Node v20.9.0 (thiếu `import ... with`), phải chạy test bằng nvm v20.19.5; đồng thời `node_modules` thiếu optional binding `@rolldown/binding-linux-x64-gnu` và chưa có Chromium của Playwright — đã cài lại dependency + `npx playwright install chromium` (chỉ đụng node_modules/cache, package-lock đã khôi phục).

## Test status
- Lần chạy cuối: `npx playwright test tests/farm.spec.ts -g "T82"` → 1 passed.
- Kết quả từng test:
  - T1: PASS
- Fail chi tiết:

## Verify
- Full e2e: 109 passed, 2 failed (fishing T50 T2 flaky - passes on rerun; sit-chair T2 fails on staging too, unrelated).
- T1: PASS (spec). Visual: nút hiện tên + Lv + thanh EXP to hơn, popup có tên đầu meta — `.agents/screenshots/task-82-profile-button.png`, `.agents/screenshots/task-82-profile-popup.png`.
VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
