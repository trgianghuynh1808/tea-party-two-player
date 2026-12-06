# Task: Sửa đường dẫn sprite Cõng/Bế/Ôm/Hôn (và các sheet hành động khác)

APPROVED_BY_USER

Verify mode: light
<!-- none: refactor/đổi chữ/không ảnh hưởng UI · light: mặc định · full: luồng người dùng mới, nhiều người dùng, logic đồng bộ -->

## Mục tiêu
- Sprite của Cõng, Bế, Ôm, Hôn tải đúng khi game chạy dưới đường dẫn con (GitHub Pages `/<repo>/`, `BASE_PATH`), không còn 404.
- Có một test chặn lỗi này quay lại cho mọi sheet hành động.

## Ý tưởng
- Nguyên nhân: các sheet hành động trong `shared/src` ghi đường dẫn tuyệt đối `"/assets/characters/x.png"`, trong khi `characters.ts` và phần còn lại của game dùng đường dẫn tương đối `"assets/..."` (Vite `base` = `BASE_PATH`, Phaser tải theo trang). Dưới `/<repo>/` thì `/assets/...` trỏ ra gốc domain và 404. Dev và Render (base `/`) vẫn chạy nên lỗi không lộ.
- Sửa: bỏ dấu `/` đầu ở cả 8 file (cõng, bế, ôm, hôn, và dance/sleep/tantrum/sit cùng lỗi), thêm quy ước vào AGENTS.md (docs trước đó không nhắc quy tắc này nên vẫn sai), thêm spec kiểm tra.

## Quyết định đã chốt
-

## Ngữ cảnh
- Dòng sai (đều dạng `sheet: "/assets/characters/<tên>.png"`): `shared/src/carry.ts` (2 dòng, ~36 và ~45), `shared/src/cradle.ts:33`, `shared/src/hug.ts:34`, `shared/src/kiss.ts:29`, `shared/src/dance.ts` (~23, ~31), `shared/src/sleep.ts` (~29, ~37), `shared/src/tantrum.ts` (~23, ~31), `shared/src/sit.ts` (~29, ~38).
- Dạng đúng đã có: `shared/src/characters.ts` `sheet: "assets/characters/maid.png"`; `ShopScene.preload` tải `this.load.spritesheet(key, X.sheet, ...)` và `this.load.image(FLOOR_TEXTURE, "assets/floor/wood.jpg")`. Chỗ client cần URL tuyệt đối thì tự ghép `${import.meta.env.BASE_URL}${path}` (ví dụ `main.ts:535`), vì vậy path trong shared phải KHÔNG có `/` đầu.
- `client/vite.config.ts`: `base: process.env.BASE_PATH || "/"`; `.github/workflows/deploy-pages.yml` đặt `BASE_PATH: /<repo>/`.
- Test: `tests/helpers.ts` đã import `usernameKey` từ `@boba/shared`, nên spec Node import được `DANCE_SHEETS`, `TANTRUM_SHEETS`, `SLEEP_SHEETS`, `SIT_SHEETS`, `CARRY_SHEETS` (Record theo id), và `CRADLE_SHEET`, `HUG_SHEET`, `KISS_SHEET` (một object) từ `@boba/shared`; mỗi sheet có field `.sheet`. File thật nằm ở `client/public/<sheet>` (tên file chính xác).
- Bẫy: không đổi `characters.ts` (đã đúng); đừng thêm `BASE_URL` vào shared (shared không biết Vite).

## Plan
- [x] 1. [dễ] `shared/src/carry.ts` (cùng `cradle.ts`, `hug.ts`, `kiss.ts`, `dance.ts`, `sleep.ts`, `tantrum.ts`, `sit.ts`): đổi mọi `sheet: "/assets/characters/..."` thành `"assets/characters/..."` (bỏ `/` đầu), không đổi gì khác. Chạy `npm run typecheck`.
- [x] 2. [dễ] `AGENTS.md` → mục Code Conventions: thêm một dòng "Asset URLs in `shared/` (sprite `sheet`, images) are relative (`assets/...`, no leading `/`): the client may be served under a sub-path (`BASE_PATH`, GitHub Pages); build absolute URLs on the client with `import.meta.env.BASE_URL`." Kiểm tra README.md và AGENTS.md còn câu nào nhắc đường dẫn `/assets/...` thì sửa (hiện chưa thấy); ghi "Docs checked" vào Trạng thái hiện tại.
- [x] 3. [vừa] `tests/sprite-paths.spec.ts` (mới): viết T1. Chạy `npx playwright test tests/sprite-paths.spec.ts -g "T1"`.

## Test cases
- [x] T1. Đường dẫn sheet hành động tương đối và file tồn tại — mọi sheet nhân vật/hành động không bắt đầu bằng `/` và trỏ tới file có thật — tests/sprite-paths.spec.ts
  - Setup: không cần trình duyệt hay server; test thuần Node dùng `import { test, expect } from "@playwright/test"`, `node:fs`, `node:path`, và import các hằng sheet từ `@boba/shared`.
  - Steps: 1. gom `.sheet` của `Object.values` của `CARRY_SHEETS`, `DANCE_SHEETS`, `SLEEP_SHEETS`, `TANTRUM_SHEETS`, `SIT_SHEETS` cùng `CRADLE_SHEET`, `HUG_SHEET`, `KISS_SHEET`, `CHARACTERS` (+ `STAFF_CHARACTER`, `CHEF_CHARACTER`). 2. với mỗi đường dẫn kiểm tra không bắt đầu bằng `/` và `fs.existsSync(path.join("client/public", p))`.
  - Assert: danh sách đường dẫn có ít nhất 15 phần tử; không có đường dẫn nào bắt đầu bằng `/`; mọi file tồn tại.

## Trạng thái hiện tại
- Bước 1 xong: bỏ `/` đầu ở 13 dòng `sheet` trong 8 file shared (carry x2, dance x2, sleep x2, tantrum x2, sit x2, hug, kiss, cradle). `grep '"/assets/' shared/src` còn 0 kết quả. `npm run typecheck` PASS. Không có spec ở bước này.
- Bước 2 xong: thêm quy ước relative asset URL vào mục Code Conventions của AGENTS.md. Docs checked: README.md không nhắc đường dẫn `/assets/` của sheet hành động; AGENTS.md không còn câu nào sai ngoài dòng đã thêm. `npm run typecheck` PASS. Không có spec ở bước này.
- Bước 3 xong: viết `tests/sprite-paths.spec.ts` (T1, Node thuần, không trình duyệt). Gom `.sheet` của CARRY/DANCE/SLEEP/TANTRUM/SIT_SHEETS, CRADLE/HUG/KISS_SHEET, CHARACTERS, STAFF/CHEF_CHARACTER; assert ≥15 đường dẫn, không có `/` đầu, file tồn tại trong `client/public`. `npm run typecheck` PASS. `npx playwright test tests/sprite-paths.spec.ts -g "T1"` PASS.
- Lưu ý: spec dùng `__dirname` (không `import.meta.url`) vì Playwright biên dịch spec sang CommonJS. Spec chỉ kiểm tra đường dẫn và file, không chứng minh 404 thực tế dưới `BASE_PATH`; chưa chạy build với `BASE_PATH=/<repo>/` để kiểm tra end-to-end.
- Selectors: không có (bước này không tạo/đổi giao diện).

## Test status
- Lần chạy cuối: `npx playwright test tests/sprite-paths.spec.ts -g "T1"` → 1 passed.
- Kết quả từng test:
  - T1: PASS (tests/sprite-paths.spec.ts)
- Fail chi tiết:

## Verify
- T1: PASS (`npx playwright test tests/sprite-paths.spec.ts -g "T1"`, 1 passed); `npm run typecheck` PASS.
- Diff đọc một lần: 13 dòng `sheet` bỏ `/` đầu ở 8 file shared; `grep '"/assets' shared client/src` còn 0; mọi chỗ client dùng `.sheet` đều qua Phaser load (tương đối theo trang) hoặc `BASE_URL` + path (main.ts:535).
- Không chụp ảnh: thay đổi không đổi giao diện.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
