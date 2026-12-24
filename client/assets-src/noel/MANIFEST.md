# Hình Noel (T24) — bàn giao cho code

Dựng lại: `python3 client/assets-src/noel/build_noel.py` (ghi cả `client/src/noel/atlas.json`). Mọi đường dẫn dưới đây là `assets/noel/...`. Đặt filter NEAREST cho tất cả.
Toạ độ là toạ độ thế giới, trừ khi ghi "nông trại +" (cộng `FARM.x`) hoặc "ao +" (cộng `POND.x`) hoặc "nhà hàng +" (cộng `RESTAURANT.x`).
Vị trí từng vật đang dùng thật nằm ở `client/src/noel/noelLayout.ts`; bảng dưới là chỗ đặt mà hình được vẽ khớp theo.

## Atlas
Trong game, mọi hình nhỏ và nền tuyết sân lấy từ `atlas.png` (danh sách `ATLAS` trong script, vị trí ở `atlas.json`), để điện thoại
không phải đổi texture liên tục. File rời của chúng vẫn giữ: sảnh và hộp quà (HTML) dùng một số, còn lại để xem và sửa.
Ngoài atlas chỉ còn: `farm/*`, `pond-snow.png`, `hats/*`, `lobby-hills.png`.

## Nền
| file | cỡ | đặt | depth |
| --- | --- | --- | --- |
| `yard-snow.png` | 256x256, lát kín | lát đúng khung `OUTDOOR` bằng Blitter (không dùng TileSprite), origin 0 | -999 (ngay trên cỏ sân -1000) |
| `farm/background.png`, `farm/worker-house.png`, `farm/bird-nest.png`, `farm/land-owned-0..3.png`, `farm/land-wild-0..1.png` | y hệt cỡ file cùng tên trong `assets/farm/scene/` | đổi texture tại chỗ, giữ nguyên toạ độ/origin/depth | như cũ |
| `pond-snow.png` | 960x176 | ao + (0, 0), origin 0 | -995 (trên nền ao -1000, dưới vật trong ao -990) |
| `pond-bank.png` | 20x424 | bờ trái: ao + (0, 176); bờ phải lật ngang: ao + (940, 176); origin 0 | -994 |
| `street-ice.png` | 312x80 | sân, trước cổng ao: (-1656, 1364), origin 0 (khớp hình elip của `drawPondFront`) | 1320.5 (`POND_BUILDING.bottom + 0.5`) |
| `lobby-hills.png` | 480x130, lát ngang liền mạch | sảnh: nền dưới cùng của trang, sau thẻ; CSS `repeat-x center bottom`, `background-size: 960px 260px`, `image-rendering: pixelated` | sau thẻ sảnh |

Nền nông trại đã có sẵn hai kẹo gậy (nông trại + (14, 556) và (160, 536)); người tuyết và cây thông KHÔNG vẽ trong nền.

## Tuyết trên mái (origin 0, depth = `<BUILDING>.bottom + 0.5`)
| file | cỡ | đặt |
| --- | --- | --- |
| `roof-shop.png` | 440x34 | (20, 1028) |
| `roof-restaurant.png` | 604x34 | (-922, 1028) |
| `roof-pond.png` | 492x34 | (-1746, 1038) |
| `roof-farm.png` | 248x34 | (-294, 1038) |

## Có khung hình (spritesheet ngang)
| file | khung | số khung | ghi chú |
| --- | --- | --- | --- |
| `tree.png` | 96x120 | 4, 4 fps lặp | thông có đèn, origin (0.5, 1), depth = y chân. Thông lớn: scale 2. Thông nhỏ: scale 1 |
| `lights.png` | 72x32 | 4, 3 fps lặp | dây đèn, nối liền nhau mỗi 72 px, origin 0 |
| `garland.png` | 72x36 | 4, 3 fps lặp | dây lá thông có đèn và nơ, nối liền mỗi 72 px, origin 0 |
| `gifts.png` | 40x40 | 3 (đỏ, xanh lá, vàng) | hộp quà, origin (0.5, 1) |
| `snowflakes.png` | 9x9 | 4 (chấm nhỏ, chấm to, bông nhỏ, bông to) | tuyết rơi |

## Vật đơn (origin (0.5, 1), depth = y chân)
`snowman.png` 64x80, `gift-pile.png` 96x64, `candy-cane.png` 28x60, `pine-snow.png` 96x104 (thông phủ tuyết không đèn),
`wreath.png` 44x48 (origin 0.5), `stockings.png` 100x44 (origin (0.5, 0), treo tường).

## Nón
`hats/<id nhân vật>.png` (maid, young_master, schoolgirl, schoolboy, pink_girl, staff, chef): CÙNG lưới khung với sheet nhân vật
(cùng frameWidth/frameHeight/cột/hàng), chỉ có nón. Thêm một sprite cùng origin, cùng scale, cùng số khung, nằm ngay trên thân.
Khung = `sheet` của nhân vật (40x72; schoolgirl 52, staff 46, chef 48), 3 cột x 4 hàng.
`hat.png` 4 khung 40x32 (xuống, trái, phải, lên) cho nhân vật khác: neo là giữa vành nón: origin (0.5, 0.75), vành rộng 30 px.

## Sảnh (gợi ý, xem `.claude/screenshots/mock-lobby.png`, khung 1280x800)
Đồi `lobby-hills` ở đáy trang; `garland` lát ngang theo mép trên thẻ (thấp hơn mép 7 px, 6 đoạn); bên trái thẻ `tree` + `gift-pile`,
bên phải `snowman` + `candy-cane`, tất cả phóng 2 lần, chân cách đáy khoảng 40-60 px. Màn hẹp: chỉ giữ đồi và dây lá thông.
