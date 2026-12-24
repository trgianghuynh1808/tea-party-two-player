# Yêu cầu vẽ nhân vật và thời trang

Dùng khi muốn thêm hình do hoạ sĩ hoặc công cụ vẽ/AI làm, để cắt vào game được ngay. Hình mẫu để đính kèm: `nhan-vat-ve-moi.png`, `phoi-do-ve-moi.png`.

## 1. Khung hình (giống nhau cho MỌI món)

| Mục | Giá trị |
|---|---|
| Một khung trong game | 72 x 88 px |
| Khung nên vẽ | 576 x 704 px (gấp 8 lần, mỗi điểm ảnh = ô vuông 8 x 8) |
| Tờ đi | 3 cột x 4 hàng = 1728 x 2112 px |
| Cột | bước trái, đứng yên, bước phải |
| Hàng | nhìn trước, sang trái, sang phải, nhìn sau |
| Tâm người | x = 36 |
| Đáy bàn chân | y = 87 (tính từ trên, theo khung 72 x 88) |
| Cằm / đỉnh tóc | y khoảng 52 / 17 |
| Chỗ trống phía trên | dành cho mũ, tai thỏ |

- Đầu + tóc chiếm khoảng nửa chiều cao. Người cao khoảng 67 px. Thân nam rộng hơn thân nữ 1 đến 2 px.
- Khung bước: người nhún xuống 1 px. Mọi món phải nhún theo.
- Viền ngoài 1 px màu tối cùng tông (không đen tuyền). Mỗi mảng 3 tới 4 sắc, sáng từ trên bên trái. Không làm mờ, không răng cưa mềm.

## 2. Nền

- Tốt nhất: PNG nền trong suốt.
- Công cụ không làm được nền trong: nền hồng tím đều `#FF00FF`, không bóng đổ, không khung, không chữ, không hoa văn. Đừng dùng nền trắng vì áo trắng sẽ bị cắt mất.
- Không có dấu hiệu, chữ ký hay logo đè lên hình.

## 3. Cách tách lớp

Mỗi món là một tờ riêng, **chỉ có món đó**, đặt đúng vị trí như đang mặc. Phần bị che vẫn phải vẽ đủ. Thứ tự từ dưới lên:

1. `sau_lung`: cánh, ba lô, đuôi, phần tóc dài sau lưng (hàng nhìn trước)
2. `tay_chan_xa`: tay, chân phía xa (hàng nhìn nghiêng) và phần tay áo, ống quần, giày của chúng
3. `than`: thân + chân, mặc đồ mặc định
4. `tat`, `quan`, `giay`
5. `ao`, rồi `vay`, rồi `ao_khoac`
6. `tay_gan`: cánh tay + tay áo
7. `khan`, vòng cổ
8. `dau`: đầu trọc + tai + mặt (không có mắt)
9. `mat`: riêng mắt
10. `kinh`
11. `toc_truoc`
12. `tai`, `mu`, tai nghe

Riêng hàng nhìn sau: cánh, ba lô nằm trên tóc.

Món có phần nằm ở hai lớp (tóc dài, tay áo, cánh) thì giao hai tờ, ví dụ `toc_dai_truoc.png`, `toc_dai_sau.png`.

**Màu đổi được:** vẽ tóc và mắt bằng đúng 5 màu xám: `#2A2A2A` viền, `#6E6E6E` tối, `#9A9A9A` bóng, `#C4C4C4` chính, `#EDEDED` sáng. Game tự tô.

**Tên file:** `loai_ten_nu.png`, `loai_ten_nam.png` (nếu mặc chung được thì `loai_ten.png`). Không dấu, không khoảng trắng.

## 4. Động tác (nếu vẽ thêm)

| Động tác | Số khung | Khung |
|---|---|---|
| Ngồi | 4 hướng x 1 | 72 x 88 |
| Múa | 4 | 80 x 92 |
| Ngủ | 1 (nằm ngang, đầu bên phải, nhắm mắt) | 98 x 56 |
| Ăn vạ | 2 | 98 x 56 |
| Cõng | 3 | 88 x 116 |
| Bế | 3 | 104 x 96 |
| Ôm, hôn | 1 mỗi loại | 96 x 92 |

Với hình vẽ tay, **mỗi món phải vẽ lại cho từng động tác**. Bản vẽ bằng script không cần vì đồ tự theo khớp tay chân.

## 5. Mẫu câu lệnh cho công cụ AI

Công cụ AI thường không giữ đúng vị trí giữa các lần tạo. Vì vậy: tạo nhân vật gốc trước, rồi **luôn đính kèm tờ nhân vật gốc** khi tạo từng món.

**Nhân vật gốc nữ**
> Pixel art sprite sheet, cute chibi girl, big round head about half of total height, large sparkling eyes, small smile, pink blush, simple plain white tank top and grey-blue shorts, barefoot, no hair (smooth bald mannequin head). Grid 3 columns x 4 rows. Rows: facing front, facing left, facing right, facing back. Columns: left step, standing, right step. Same size and same position in every cell, feet on the same line. Dark 1-pixel outline, 4-tone cel shading, light from top left, crisp square pixels, no blur. Flat solid magenta #FF00FF background, no shadow, no text, no frame.

**Nhân vật gốc nam:** đổi `cute chibi girl` thành `cute chibi boy, slightly wider shoulders`, `tank top` thành `plain white t-shirt`.

**Tóc**
> Using the attached sprite sheet as the exact template, draw ONLY the hair: [long straight hair with full bangs]. Do not draw the head, face, body or clothes. Keep the same 3x4 grid, same position and scale so it overlays the template perfectly. Grey palette only: #2A2A2A #6E6E6E #9A9A9A #C4C4C4 #EDEDED. Same outline and shading style. Solid magenta #FF00FF background, no text.

**Áo, quần, váy, nguyên bộ**
> Using the attached sprite sheet as the exact template, draw ONLY this clothing item: [pink strawberry dress with puffy sleeves and a green belt]. Do not draw skin, head, hair or shoes. It must fit the body in each of the 12 cells and follow the arms and legs. Same grid, same position, same scale. Solid magenta #FF00FF background, no text.

**Giày:** thay phần trong ngoặc: `[white sneakers with pink laces, both feet]`.

**Mũ, kính, tai, nơ:** `[red beret worn on the head]`, thêm: `Remember the back view and the side view.`

**Cánh, ba lô:** `[small white angel wings attached to the back]`, thêm: `Front view: only the parts visible behind the body. Back view: complete wings.`

## 6. Kiểm trước khi giao

- [ ] Đủ 12 ô, cùng cỡ, không ô nào chạm mép
- [ ] Chồng lên nhân vật gốc khớp ở cả 12 ô
- [ ] Không có da, mặt, tóc lẫn trong tờ quần áo
- [ ] Nền trong suốt hoặc đúng `#FF00FF`
- [ ] Hình là của mình hoặc được phép công khai (repo công khai). Không chép nhân vật phim, game, truyện
- [ ] Thuê hoạ sĩ: ghi rõ bằng văn bản là được dùng, sửa và **công khai file hình** trong game
