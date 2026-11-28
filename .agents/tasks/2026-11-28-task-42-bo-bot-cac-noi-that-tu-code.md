# Task: Bỏ bớt các nội thất tự code

APPROVED_BY_USER

Verify mode: none
<!-- Chỉ xoá món khỏi catalog + ảnh + script vẽ, không đổi hành vi UI. -->

## Mục tiêu
- Bỏ 6 nội thất do script Python tự vẽ (không phải cắt từ sheet): `bath_vanity_sink`, `bath_bathtub`, `bath_mirror`, `piano_grand`, `vanity_piano_gold`, `tv_stand_wood`.
- Xoá ảnh, 2 script vẽ và ảnh preview đi kèm; danh mục "Đồ công nghệ" rỗng thì bỏ luôn; save cũ chứa kind đã xoá không lỗi.

## Ý tưởng
- Hiểu "tự code" = món có ảnh sinh từ `draw_bathroom_props.py` / `draw_gadget_props.py` (cần người duyệt xác nhận). `draw_yard_props.py`, `draw_build_tiles.py`, `build_*_views.py` là art của sân/ô xây/góc xoay, không đụng.
- Xoá khỏi `DECORATION_CATALOG` + PNG + script; bỏ category `gadgets` vì rỗng; cập nhật test.

## Quyết định đã chốt
-

## Ngữ cảnh
- `shared/src/decor.ts`: xoá `decor("piano_grand"...)` và `decor("vanity_piano_gold"...)` (~dòng 300-302, kèm comment "Drawn head-on by ...draw_gadget_props.py" ở dòng 300) trong category bedroom; xoá cả khối `...inCategory("gadgets", [...])` (~405-409) và dòng `{ id: "gadgets", ... }` trong `DECORATION_CATEGORIES` (~168); xoá 3 dòng bathroom `bath_vanity_sink`, `bath_bathtub` (~367-368) và `wallArt("bath_mirror", ...)` (~373); sửa comment dòng ~366 ("or drawn from code (draw_bathroom_props.py)") thành chỉ còn "cut from bathroom-sheet-1.png". Giữ `bath_mirror_framed`.
- Ảnh xoá (`git rm`): `client/public/assets/decor/bathroom/{bath_vanity_sink,bath_bathtub,bath_mirror}.png`, cả thư mục `client/public/assets/decor/gadgets/` (3 PNG), `client/assets-src/sheets/gadgets-preview.png`, `client/assets-src/sheets/gadgets-ref/` (thư mục ảnh tham chiếu, nếu không ai tham chiếu thì xoá), `client/assets-src/sheets/bathroom-preview.png` (preview do script bathroom vẽ; GIỮ `bathroom-preview-2.png`), scripts `client/assets-src/tools/draw_bathroom_props.py`, `draw_gadget_props.py`. Trước khi xoá preview/ref, `grep -rn` tên file để chắc không script khác dùng (`cut_bathroom.py` có thể vẽ preview riêng: kiểm tra).
- `AGENTS.md` dòng Codebase Map mục `client/assets-src/`: xoá đoạn "`draw_bathroom_props.py`, `draw_gadget_props.py` — head-on TV stand/piano sprites". Grep README.md "piano|gadget|Đồ công nghệ" và sửa nếu có.
- Test: `tests/decor-catalog.spec.ts`: thêm 6 kind vào `REMOVED_ITEMS` (image: `bathroom/bath_vanity_sink.png`, `bathroom/bath_bathtub.png`, `bathroom/bath_mirror.png`, `gadgets/piano_grand.png`, `gadgets/vanity_piano_gold.png`, `gadgets/tv_stand_wood.png`); dòng ~256 danh sách `["bath_mirror","bath_toilet_front","bath_bathtub"]` → chỉ còn `bath_toilet_front`; dòng ~258 `toHaveLength(13)` → 10; `BATHROOM_WALL_IMAGES` (~262) bỏ `"bath_mirror"`; `BATHROOM_2_WALL` (~227) giữ nguyên (không chứa bath_mirror, chỉ chứa mirror_framed). `tests/decor-no-tabletop.spec.ts` dòng 58-59: đổi `tv_stand_wood`/`piano_grand` thành `expect(...).toBeUndefined()` (hoặc xoá 2 dòng). Grep thêm `DECORATION_CATEGORIES`/`gadgets` trong tests nếu có test đếm category.
- Save cũ: `SharedShop` tự bỏ kind không còn trong catalog (cách T37/T41), không cần migration.

## Plan
- [x] 1. [vừa] `shared/src/decor.ts` → xoá 6 món, category `gadgets` và comment như Ngữ cảnh; `git rm` các PNG/thư mục ảnh/2 script/preview nêu trên. Chạy `npm run typecheck`.
- [x] 2. [vừa] `tests/decor-catalog.spec.ts` → sửa như Ngữ cảnh; `tests/decor-no-tabletop.spec.ts` sửa dòng 58-59. Chạy `npx playwright test tests/decor-catalog.spec.ts tests/decor-no-tabletop.spec.ts`.
- [x] 3. [dễ] `AGENTS.md` → bỏ đoạn nhắc 2 script vẽ; grep README.md, sửa nếu nhắc piano/đồ công nghệ, nếu không ghi "Docs checked" vào Trạng thái hiện tại. Chạy `npx playwright test` (cả bộ).

## Test cases
- [x] T1. 6 nội thất tự vẽ đã bị xoá — kind không còn trong catalog, ảnh không còn trên đĩa, category `gadgets` không còn, bathroom còn 10 món — tests/decor-catalog.spec.ts
  - Setup: test thuần, không trình duyệt, dùng helper/import sẵn có trong file.
  - Steps: 1. Với 6 kind mới trong `REMOVED_ITEMS` gọi `getDecorationDef(kind)` và `existsSync("client/public/assets/decor/<image>")`. 2. Đếm `DECORATION_CATALOG` category bathroom; kiểm `DECORATION_CATEGORIES` không có id `gadgets`.
  - Assert: 6 kind → `undefined`, file không tồn tại; bathroom length 10; không có category `gadgets`; `bath_toilet_front`, `bath_mirror_framed` vẫn có.

## Trạng thái hiện tại
- Bước 1 xong: `shared/src/decor.ts` xoá 6 kind (`bath_vanity_sink`, `bath_bathtub`, `bath_mirror`, `piano_grand`, `vanity_piano_gold`, `tv_stand_wood`), xoá khối `inCategory("gadgets", ...)` và dòng `{ id: "gadgets" ... }` trong `DECORATION_CATEGORIES`; comment bathroom giờ chỉ còn "cut from the bathroom sheets (cut_bathroom.py)". `git rm` 14 file: 3 PNG bathroom, 3 PNG gadgets (hết thư mục `gadgets/`), `gadgets-preview.png`, 4 ảnh `gadgets-ref/` (hết thư mục), `bathroom-preview.png` (GIỮ `bathroom-preview-2.png` — `cut_bathroom.py` tự vẽ preview riêng, đã kiểm tra), 2 script `draw_bathroom_props.py` + `draw_gadget_props.py`. Grep 6 kind trong `shared/src client/src server/src` sạch (chỉ tests còn nhắc — bước 2 sẽ sửa). `npm run typecheck` PASS.
- Lưu ý: comment bathroom viết "cut from the bathroom sheets" thay vì đúng chữ "bathroom-sheet-1.png" như plan đích, vì 6/10 món còn lại (mirror_framed, wall_lamp, towel_rail, towel_hook, towel_shelf_wood, water_heater) được cắt từ bathroom-sheet-2.png (xem CUTS trong `cut_bathroom.py`) — chữ của plan đích sẽ sai sự thật.
- Lưu ý: bước 1 không có lệnh test riêng trong plan (chỉ `npm run typecheck`), nên chưa chạy playwright; tests/decor-catalog.spec.ts và tests/decor-no-tabletop.spec.ts vẫn đang kỳ vọng các kind cũ và sẽ fail tới bước 2.
- Bước 2 xong: `tests/decor-catalog.spec.ts` thêm 6 kind vào `REMOVED_ITEMS` (và đổi tiêu đề T2 "33" → "39" cho khớp số thực), bathroom-2 T1 chỉ còn `bath_toilet_front`, `toHaveLength(13)` → 10, `BATHROOM_WALL_IMAGES` bỏ `bath_mirror`; `tests/decor-no-tabletop.spec.ts` đổi `tv_stand_wood`/`piano_grand` sang `.toBeUndefined()` và sửa comment đầu file cho khớp. `npm run typecheck` PASS; `npx playwright test tests/decor-catalog.spec.ts tests/decor-no-tabletop.spec.ts` PASS 21/21.
- Lưu ý: ngoài đúng phạm vi Ngữ cảnh, đã đổi tiêu đề test T2 (33→39) và comment đầu `decor-no-tabletop.spec.ts` để không còn câu sai "TV stand, piano stays"; không đụng code game.
- Lưu ý: theo yêu cầu chỉ chạy đúng lệnh test của bước 2 (2 spec này), chưa chạy cả bộ `npx playwright test` — việc đó thuộc bước 3.
- Docs checked (bước 2, phạm vi test): không cần sửa README/AGENTS cho bước này; AGENTS.md để bước 3.
- Bước 3 xong: `AGENTS.md` Codebase Map mục `client/assets-src/` bỏ hẳn vế "`draw_bathroom_props.py`, `draw_gadget_props.py` — head-on TV stand/piano sprites". Grep `README.md` theo `piano|gadget|công nghệ|Kệ TV|Đồ công nghệ|draw_` không có kết quả → **Docs checked: README không cần sửa**. `npm run typecheck` PASS; `npx playwright test` (cả bộ) PASS 88/88.
- Lưu ý: `server/portal/index.html` (dòng ~432) vẫn còn option category `{ id: "gadgets", title: "📱 Đồ công nghệ" }` trong `CD_CATEGORIES`; đây là danh sách tĩnh riêng của portal, không nằm trong plan task 42, nhưng đồ custom gán category `gadgets` sẽ không có nhóm trong panel Trang trí (client đã bỏ category). Nên bỏ option này ở task sau nếu muốn sạch.
- Docs checked (bước 3): README không nhắc piano/gadget/công nghệ nên giữ nguyên; AGENTS.md đã sửa như trên.

## Test status
- Lần chạy cuối: `npm run typecheck` PASS; `npx playwright test` (cả bộ) PASS 88/88 (bước 3).
- Kết quả từng test:
  - T1: PASS (tests/decor-catalog.spec.ts — 6 kind undefined + ảnh không còn, bathroom 10 món, không còn category `gadgets`, `bath_toilet_front`/`bath_mirror_framed` vẫn có)
- Fail chi tiết: -

## Verify

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
