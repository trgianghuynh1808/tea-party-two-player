# Task: Nhà kho — một nút "Bán hết", bỏ bán từng món (T109)

APPROVED_BY_MANAGER

Verify mode: light

## Mục tiêu
- Tab 🏚️ Nhà kho chỉ còn MỘT nút "Bán hết" bán toàn bộ rau đang có (mọi loại); bỏ nút "Bán 1" và nút "Bán hết" theo từng loại.
- Xác nhận xà lách (legacy) vẫn hiện trong nhà kho khi còn tồn và được tính vào "Bán hết".

## Ý tưởng
- `FarmPanel`: xoá các nút bán theo hàng (`sellBtns`, `sellAllBtns`), thêm một nút `#farm-sell-all` dưới danh sách rau; bấm thì gửi một `farm_action` `sell` cho từng loại còn hàng (không đổi giao thức/server).
- Nút hiện tổng tiền `Bán hết · +$X`, vô hiệu khi không phải chủ vườn hoặc kho rau trống.
- Cập nhật các test cũ dùng `.farm-sell`, thêm một test mới; sửa docs.

## Quyết định đã chốt
- Một nút duy nhất cho cả kho (không nút theo từng loại). Không đổi server/shared: server vẫn nhận `sell {species, count}` và vẫn host-only.

## Ngữ cảnh
- `client/src/ui/FarmPanel.ts`: trang kho dựng ở khoảng dòng 296-341 (`store`, `veg`, vòng `for (const crop of FARM_CROPS)` tạo `sell` `#farm-sell-${id}` và `sellAll` `#farm-sell-all-${id}`; map `sellBtns`/`sellAllBtns` khai báo dòng ~133-134). `wire(btn, () => payload)` gửi một message rồi `btn.blur()`; chỉ gửi được một payload mỗi lần bấm, nên nút mới tự lặp qua `FARM_CROPS`, đọc `this.room.state.farm.vegetables.get(id)` và gọi `send(...)` cho từng loại có `> 0` (xem hàm `send` cùng file).
- `updateStore(host, farm)` (~dòng 770) đặt `disabled/textContent/title` cho các nút bán: thay bằng tính `total = Σ veg * crop.sellPrice` và `any = Σ veg > 0`, cập nhật một nút. Hàng rau có `row.hidden = !keep && veg < 1` với `keep = !crop.legacy || this.hasPot(id)`: xà lách (`legacy: true`, `sellPrice: 12`) hiện khi còn tồn dù không có chậu; GIỮ logic này. Hàng rau vẫn có `.farm-store-row[data-kind="vegetables"][data-species]` và `.farm-count`.
- `client/src/style.css` ~dòng 1134-1160: `.farm-store-row[data-kind="vegetables"]` dạng grid 2 cột, luật `.btn` trong hàng chỉ để cho 2 nút cũ; xoá luật `.btn` đó và comment "two sell buttons", thêm kiểu cho `#farm-sell-all` (full width, margin-top).
- Server: `server/src/shop/Farm.ts` case `"sell"` trả `fail("Không đủ rau trong kho")` nếu thiếu; `parseFarmAction` yêu cầu `count` hợp lệ (dương), nên chỉ gửi loại có tồn. Không sửa.
- Test (`tests/farm.spec.ts`, helper có sẵn trong file: `snap(page)`, `send(page, "farm_action", {...})`, `enterFarm`, `countOf(map, id)`, `uniqueUser()`, hằng `lettuce`, `aloe`, `echeveria`; từ `tests/helpers.ts`: `joinAsHost`, `writeShopSave`). Dựng kho bằng `const farm = emptyFarmSave(Date.now()); farm.storage.vegetables = {...}; await writeShopSave(user, { version: 1, money: 100, decorations: [], farm })` TRƯỚC `joinAsHost(page, user)`, rồi `enterFarm(page)`. Tiền: `(await snap(page)).me.money`. Phiên khách: xem test "T2: guest sows..." (dùng `joinAsGuest(guest, await roomIdOf(host), guestUser)`). Playwright không import được module server TS.
- Chỗ test cũ đang dùng `.farm-sell` / `.farm-sell-all` cần sửa: dòng ~550 (bấm `.farm-sell[data-species=echeveria]` → bấm `#farm-sell-all`), ~629 và ~632 (khách: `#farm-sell-all` disabled; chủ bấm `#farm-sell-all`), ~934 (`.farm-sell[data-species=lettuce]` toBeEnabled → `#farm-sell-all` toBeEnabled). Các lệnh `send(... "sell" ...)` trực tiếp giữ nguyên.
- Docs: `README.md` dòng ~202 ("sells the harvest") và ~376 ("hire and sell in the ...") nên ghi rõ Nhà kho có một nút **Bán hết**; `AGENTS.md` dòng 33 (`FarmPanel` ... `warehouse`) thêm `#farm-sell-all`.

## Plan
- [x] 1. [vừa] `client/src/ui/FarmPanel.ts` → bỏ `sellBtns`/`sellAllBtns` và hai nút mỗi hàng, thêm nút `#farm-sell-all` (class `btn small`) dưới danh sách rau gửi một `sell` cho mỗi loại còn hàng; `updateStore` đặt chữ `Bán hết · +$<tổng>`, `disabled = !host || tổng rỗng`, `title` (chủ vườn mới được bán / kho rau trống). Sửa `client/src/style.css` như phần Ngữ cảnh. Chạy `npm run typecheck`.
- [x] 2. [vừa] `tests/farm.spec.ts` → sửa các chỗ `.farm-sell` ở Ngữ cảnh sang `#farm-sell-all`, thêm test "T109 T1" và ý T2 bên dưới, cập nhật comment đầu file (một dòng cho T109). Chạy lần lượt: `npx playwright test tests/farm.spec.ts -g "T109 T1"`, `-g "T1: one pot"` (dòng ~550), `-g "T2: guest sows"`, `-g "T76 T2"` (dòng ~934); luôn kèm đường dẫn `tests/farm.spec.ts`, không chạy cả bộ.
- [x] 3. [dễ] `README.md` → cập nhật dòng ~202 và ~376 nói Nhà kho có một nút **Bán hết** (không còn bán từng món); `AGENTS.md` → dòng 33 thêm `#farm-sell-all` cạnh `warehouse`. Ghi "Docs checked" vào Trạng thái hiện tại.

## Test cases
- [x] T1. Bán hết cả kho (có xà lách) — nhà kho vẫn hiện xà lách và một nút bán hết mọi loại, bỏ nút theo món — tests/farm.spec.ts
  - Setup: 1 phiên, user `uniqueUser()`, kho seed `vegetables = { lettuce: 3, aloe: 2, echeveria: 1 }`, tiền 100, không có chậu nào (xà lách chỉ hiện nhờ còn tồn); `joinAsHost` rồi `enterFarm`.
  - Steps: 1. bấm tab `.farm-tab[data-tab="store"]` · 2. đọc hàng rau và nút · 3. bấm `#farm-sell-all` · 4. poll state.
  - Assert: hàng `.farm-store-row[data-kind="vegetables"][data-species="lettuce"] .farm-count` hiện "3" và hàng aloe "2"; `.farm-sell` và `.farm-sell-all` count 0; `#farm-sell-all` enabled, chứa chữ `+$` với tổng `3*12 + 2*aloe.sellPrice + echeveria.sellPrice` (lấy giá từ hằng, không hard-code); sau khi bấm: poll tiền = 100 + tổng, `countOf(vegetables, id)` của cả 3 loại = 0, `#farm-sell-all` disabled.
- [x] T2. Khách không bán được — nút `#farm-sell-all` bị vô hiệu với khách, chủ bấm bán được — tests/farm.spec.ts ("T2: guest sows..." đã có, chỉ sửa selector)
  - Setup: như test cũ (kho chủ có 1 aloe).
  - Steps: khách mở tab kho; chủ mở tab kho và bấm `#farm-sell-all`.
  - Assert: khách `#farm-sell-all` disabled; chủ nhận `aloe.sellPrice`, kho aloe = 0, ví khách vẫn 200.

## Trạng thái hiện tại
Bước 1 xong: `FarmPanel` bỏ `sellBtns`/`sellAllBtns` và hai nút mỗi hàng; thêm một nút `#farm-sell-all` (`btn small`) dưới danh sách rau, bấm gửi một `farm_action sell` cho mỗi loại còn hàng. `updateStore` đặt `Bán hết · +$<tổng>`, `disabled = !host || kho rau trống`, kèm `title`. Logic hiện hàng xà lách legacy giữ nguyên. `style.css`: xoá luật `.btn` trong hàng rau và comment "two sell buttons", thêm kiểu `#farm-sell-all`. `npm run typecheck` PASS.
Bước 3 xong (docs): README.md (mục vườn: Nhà kho có một nút **Bán hết · +$X**, không còn bán từng món; đoạn "Gameplay" về vườn đổi "sell with the single Bán hết button"; đoạn Controls trong vườn) và AGENTS.md dòng 33 thêm `#farm-sell-all`. Docs checked: đã cập nhật. `npm run typecheck` PASS; bước này không có spec.
Bước 2 xong: `tests/farm.spec.ts` đổi `.farm-sell` → `#farm-sell-all` ở 4 chỗ cũ ("T1: one pot", "T2: guest sows", "T76 T2"); thêm test "T109 T1" (kho có xà lách/aloe/echeveria, bấm `#farm-sell-all`, kiểm tiền và kho = 0); comment đầu file có dòng T109. `npm run typecheck` PASS; `-g "T109 T1"`, `-g "T1: one pot"`, `-g "T2: guest sows"`, `-g "T76 T2"` đều PASS. Bước 3 (docs) chưa làm.
Selectors: #farm-sell-all (client/src/ui/FarmPanel.ts, kiểu trong client/src/style.css); hàng rau `.farm-store-row[data-kind="vegetables"][data-species]` + `.farm-count` giữ nguyên; `.farm-sell`, `.farm-sell-all`, `#farm-sell-<id>`, `#farm-sell-all-<id>` đã bị xoá.
Selectors: #farm-sell-all (client/src/ui/FarmPanel.ts, kiểu trong client/src/style.css); hàng rau `.farm-store-row[data-kind="vegetables"][data-species]` + `.farm-count` giữ nguyên; `.farm-sell`, `.farm-sell-all`, `#farm-sell-<id>`, `#farm-sell-all-<id>` đã bị xoá.

## Test status
- Lần chạy cuối: bước 3 — chỉ `npm run typecheck` (PASS), không có spec cho docs. Bước 2 — `npm run typecheck` PASS; `npx playwright test tests/farm.spec.ts -g "T109 T1"` PASS; `-g "T1: one pot"` PASS; `-g "T2: guest sows"` PASS; `-g "T76 T2"` PASS
- Kết quả từng test:
  - T1: PASS (tests/farm.spec.ts "T109 T1")
  - T2: PASS (tests/farm.spec.ts "T2: guest sows...", selector đã đổi sang `#farm-sell-all`)
- Fail chi tiết:

## Verify
- T1 PASS, T2 PASS (specs re-run by Tech Lead, typecheck PASS).
- Không chụp ảnh: thay đổi chỉ là một nút, spec đã kiểm chữ/enable.

VERIFY: PASS

## Đã thử mà không được
-

## Số liệu
- Quota Claude:
- Quota Go:
- Số lần tự sửa:
- Model dùng:
