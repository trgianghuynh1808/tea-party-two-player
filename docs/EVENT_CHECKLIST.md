# Danh sách việc khi làm sự kiện theo mùa

Đọc file này trước khi làm hoặc sửa một sự kiện (Noel, Tết, hoặc sự kiện mới). Làm **đủ mọi dòng**. Dòng nào không làm được thì ghi lý do vào mục "Còn thiếu" ở cuối và báo người dùng, không lặng lẽ bỏ.

Khi thêm một khu, toà nhà, loại người hay giao diện mới vào game, thêm một dòng vào bảng.

## 1. Khung của một sự kiện (luật và server)

| Việc | Noel / Tết làm ở đâu | Yêu cầu cho sự kiện mới |
| --- | --- | --- |
| Cấu hình, công tắc, mặc định | `shared/src/events.ts` (`EVENT_IDS`, `EVENT_PARTS`, `DEFAULT_EVENTS`) | Thêm id và các công tắc. Mỗi lúc chỉ một sự kiện bật (`onlyEvent`); mặc định là Tết, đổi mặc định thì hỏi người dùng |
| Lưu cấu hình, `GET /events`, quà tiền | `server/src/events/` | Lời chúc và số tiền quà. Chỉ Noel phát quà tiền một lần (`hasMoneyGift`); Tết đã bỏ theo yêu cầu người dùng, sự kiện mới thì hỏi trước |
| Portal quản trị | `server/portal/index.html`, `server/src/admin.ts` | Thêm vào `EVENTS`: tự có nút chọn (radio) và tab cài đặt; tên công tắc tiếng Việt, chụp ở màn hẹp |
| Bit trạng thái gửi cho client | `shared/src/noelExtras.ts` / `tetExtras.ts`, `server/src/noelExtras/eventState.ts`, `state.noelParts` / `tetParts` | Field mới đặt **cuối** `BobaShopState`, thêm vào `unit-tests/livestock-state.test.ts` |
| Client bản cũ | `JoinOptions` (`tet`, `eventGifts`) | Không gửi món/tin nhắn mà bản cũ không hiểu |

## 2. Hình trong game

"File" là nơi làm của Noel (`client/src/noel/`) và Tết (`client/src/tet/`). Toạ độ đặt hình: `noelLayout.ts` / `tetLayout.ts`.

| Nơi | Noel có gì | Tết có gì | Yêu cầu cho sự kiện mới |
| --- | --- | --- | --- |
| Sảnh: nền | `NoelLobby.ts`, `noel.css`: trời đêm, đồi thông, đèn nháy trên cùng, tuyết | `TetLobby.ts`, `tet.css`: nền đỏ, dây lồng đèn, pháo hoa, hoa rơi | Nền, đồ hai bên thẻ, hiệu ứng rơi; màn thấp không che thẻ |
| Sảnh: khung thẻ | Dây lá thông viền trên thẻ | Viền đỏ vàng, dây lồng đèn trên, dây pháo hai cạnh | Khung thẻ phải có trang trí |
| Khung màn chơi | Không có ngoài dây đèn trong cảnh | Nền đỏ, viền đỏ vàng quanh màn chơi, bảng bên, hộp thoại; dây lồng đèn trên mép màn (chỉ máy tính) | Viền/khung theo chủ đề, không che HUD, không làm đổi bố cục |
| Sân: tiệm trà | Dây đèn mái, vòng nguyệt quế, thông, người tuyết, quà, tuyết mái | Dây lồng đèn mái, hoành phi, câu đối, lì xì cửa sổ, dây pháo góc, đào, dê bông, thùng pháo | Mái, cửa, cửa sổ, sân trước |
| Sân: nhà hàng | Như tiệm, thêm kẹo gậy | Như tiệm, thêm hai cây mai, trống, đầu lân | Như trên |
| Sân: cổng vườn, cổng trại, cổng ao | Dây đèn, tuyết mái, thông, kẹo gậy, người tuyết, băng | Dây lồng đèn, dây pháo hai cột, quất | **Từng cổng một** |
| Sân: cổng Mini game | Chưa có | Băng rôn "Vui Xuân", lồng đèn, mai và đào (`miniGameGateDecor`) | Chỉ khi `hasMiniGames`; không sửa file mini game |
| Sân: nhà người chơi mua (mọi loại, tối đa 4) | Chưa có | Quanh cửa: hoành phi, câu đối, lồng đèn, mai/đào hai góc, cánh hoa; mờ theo nhà (`houseFrontDecor`) | Đặt theo `doorX` và chân nhà; cây chỉ nằm trên chân nhà, bỏ cây nào che câu đối; dòng "Bước lên thảm" không che biển; xem hết các loại nhà |
| Sân: nền đất | Phủ tuyết cỏ, đường, sân lát | Cánh hoa rụng trên sân lát; chợ Tết ba quầy đối diện nhà hàng | Mặt đất phải khác ngày thường; đồ đứng chỉ đặt chỗ không xây được |
| Trong nhà người chơi | Không có | Dây lồng đèn suốt tường sau, theo cỡ phòng (`houseRoomDecor`) | Không đè đồ người chơi treo (độ sâu tường) |
| Trong tiệm trà | Dây lá trên cùng, tất, nguyệt quế, thông, quà | Dây lồng đèn trên cùng, hoành phi, dây pháo, đầu lân, mai, dê, thùng pháo | Khung trên cùng + tường + hai góc |
| Trong nhà hàng | Dây lá, tất, nguyệt quế, thông, quà | Dây lồng đèn, hoành phi, mai, đào | Như trên |
| Vườn | Tuyết phủ cảnh (`farm/*.png`, `farmSnow.ts`), dây đèn dọc rào, người tuyết, thông | Dây lồng đèn dọc rào, quất, mai | Dọc hết hàng rào |
| Trại chăn nuôi | Tuyết nền, dây đèn dọc rào, thông, quà | Dây lồng đèn dọc rào, mai, quất, dê | Như trên |
| Ao cá | Tuyết, bờ băng, dây đèn, đồ trên cầu | Dây lồng đèn dọc rào, quất, dê, mai, đào trên cầu | Giữ trống lối ra, dòng hướng dẫn, ô HUD |
| Leo núi (mini game) | Không có | Không có | Không đụng |
| Trời: hiệu ứng rơi | `SnowFall.ts`; `noelHidesParticles` | `PetalFall.ts`, `Fireworks.ts`; `tetHidesParticles` | Ẩn hạt của mùa bị thay; không rơi trong nhà |
| Ban đêm | Đèn nháy sáng, quầng sáng | Quầng sáng quanh mọi lồng đèn, cả đèn vẽ sẵn trên ba quầy chợ (`LIGHTS_ON`); dây lồng đèn sáng nhẹ | Đèn phải sáng khi tối, kể cả đèn nằm trong hình; nhiều đèn cạnh nhau thì giảm độ sáng, kẻo cháy tường |
| Đồ hoạ nhẹ | `noelEffects.ts`, menu Đồ hoạ | `tetEffects.ts` | Mức nhẹ nhất bớt hạt và quầng sáng; tôn trọng `prefers-reduced-motion` |

## 3. Người

| Ai | Noel | Tết | Yêu cầu |
| --- | --- | --- | --- |
| Khách | Nón Noel | Khăn vấn + áo dài | `setNpcHatSource` (`main.ts`), `withNpcHat` (`fashion/npcLooks.ts`) |
| Nhân viên quán, đầu bếp, người làm trại | Nón Noel | Khăn vấn (giữ đồng phục) | Như trên |
| Nhân viên vườn | Nón Noel (`noelHats.ts`) | Nón lá (`tetHats.ts`) | `updateNoelHats(scene, art)` nhận hình nón khác |
| Đồ bán trong tủ đồ | 9 món riêng (`EVENT_ITEMS`, `shared/src/fashionCatalog.ts`) | 31 món riêng: 12 bộ (áo dài, áo tấc, Nhật Bình, bà ba, múa lân, Thần Tài), hài, guốc, khăn đóng, mấn, nón, đồ cài tóc, kiềng, cành hoa, lồng đèn... (`tools/clothes_tet.py`) | Dựng qua `client/assets-src/fashion/` (`CONTRACT.md`, mục riêng cho sự kiện), đủ hai dáng, mọi tư thế; thêm vào `FashionEvent`, `EVENT_ITEMS`, nhãn `EVENTS` ở `WardrobePanel.ts`; xuất bằng Pillow 12 rồi `--check`; khác rõ đồ bán quanh năm; không xoá/đổi id |

## 4. Món, đồ, quà, chữ

| Nơi | Noel / Tết | Yêu cầu |
| --- | --- | --- |
| Đồ uống ở tiệm, món ở nhà hàng | `shared/src/menu.ts`, `restaurant.ts` (`event`) | Ít nhất 2 đồ uống, 1-3 món, có hình ở đơn, trên tay và trong "Cách làm" |
| Nội thất bán trong sự kiện | `shared/src/decor.ts` (`event`), nhóm riêng ở bảng Trang trí / Xây | Đồ đã mua giữ lại khi hết sự kiện; có hình thumbnail |
| Quà rơi ngoài sân | `server/src/noelExtras/giftBoxes.ts`, `client/src/noel/GiftBoxes.ts` | Hình hộp, biểu tượng mũi chỉ, thông báo |
| Thẻ quà một lần | `client/src/ui/EventGift.ts`, CSS trong `style.css` | Hình, tiêu đề, màu. Chỉ cho sự kiện có `hasMoneyGift` (Noel) |
| Bản đồ: khung | Không đổi (Noel); viền đỏ vàng, dây lồng đèn trên mép (chỉ máy tính), `.map-card` / `.map-overlay` trong `tet.css` (Tết) | Khung theo chủ đề, không che nút và tên địa điểm |
| Bản đồ: nền từng khu | Ảnh ngày thường, không có đồ trang trí (`client/public/assets/map/`) | Không cần đổi theo sự kiện. Đổi hình gốc của một khu thì chạy lại `npx tsx client/assets-src/map/capture.ts`; khu hay toà nhà mới phải thêm vào `shared/src/mapPlaces.ts` |
| Bảng, hộp thoại | Không đổi (Noel); viền vàng đỏ (Tết) | Đọc rõ, không đè chữ |
| Con trỏ, âm thanh, thú cưng, hình ly | Chưa sự kiện nào đổi | Tuỳ chọn |
| Tài liệu | `README.md`, `AGENTS.md`, `docs/ARCHITECTURE.md`, `CREDITS.md` | Cập nhật trong cùng việc |

## 5. Quy trình tìm hình

1. Mỗi món cần hình: tìm **ít nhất 3 ứng viên** trên web, ghép một tấm so sánh, chọn cái đẹp nhất và hợp nét pixel của game.
2. **Không tự vẽ.** (Trừ quần áo trong tủ đồ: nhân vật ghép lớp theo mấy chục tư thế nên hình ngoài không lắp vào được, phải dựng bằng script thời trang và xem kỹ từng món.) Không tìm được hình đẹp thì ghi vào "Còn thiếu" và báo.
3. Đọc giấy phép trên trang nguồn; ghi URL, tác giả, điều khoản, có dùng AI hay không vào `preview/<sự kiện>/SOURCES.md` và `CREDITS.md`.
4. Repo công khai: không commit gói gốc hay hình cắt rời nếu giấy phép cấm phát tán. Chỉ commit hình game thực sự dùng, gộp một atlas bằng script (`client/assets-src/<sự kiện>/build_*.py`).
5. Chữ trên biển là chữ game viết (tiếng Việt đúng dấu) lên hình biển trống.

## 6. Quy trình chụp kiểm

1. Bật sự kiện trên server riêng (xem `tests/ownServer.ts`), không dùng server của người dùng.
2. Chụp và **tự xem** từng dòng ở bảng trên: máy tính 1280x720, điện thoại 844x390 và 390x844 (cảm ứng); ngày và đêm (`debug_weather`); mọi khu (`debug_warp`); mở ca cả tiệm và nhà hàng; mua vài loại nhà (`house_action`) và thuê nhân viên vườn (`farm_action`).
3. **Ảnh điện thoại phải xoay thẳng trước khi lưu hoặc đưa người dùng.** Giữ dọc thì game bị xoay 90 độ trong ảnh: xoay ngược chiều kim đồng hồ (`PIL.Image.Transpose.ROTATE_90`). Sảnh cũng vậy nếu chữ nằm ngang. Mở lại ảnh để chắc chữ đọc được theo chiều thường.
4. Lưu ảnh vào `preview/<sự kiện>-full/`.
5. So với ảnh sự kiện đầy đủ nhất đang có; bật tắt công tắc xem mọi thứ biến mất sạch.
6. Chạy `npm run typecheck`, `npm run test:unit`, spec của từng sự kiện (`tests/noel.spec.ts`, `tests/tet.spec.ts`).

## Còn thiếu (Tết, ghi ngày 01/01/2027)

- Cảnh vườn và ao không có bộ hình riêng như bản tuyết của Noel, chỉ có trang trí thêm.
- Dây lồng đèn trên mép màn chơi không hiện trên điện thoại (màn chơi chiếm hết chiều cao).
